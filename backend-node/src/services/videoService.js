/** A polled / synchronously returned video_url must be http(s), so a relay FAILURE cannot surface an error message as result_url */
function resolveRemoteVideoUrl(videoUrl, fallbackError) {
  if (videoUrl && videoClient.isPlausibleHttpVideoUrl(videoUrl)) {
    return { ok: true, video_url: String(videoUrl).trim() };
  }
  if (videoUrl) {
    return { ok: false, error: (fallbackError || String(videoUrl)).slice(0, 500) };
  }
  return { ok: false, error: (fallbackError || 'Timed out or failed').slice(0, 500) };
}

/** Mark a video_generations row as failed; when there is no error_msg column only update status/updated_at */
function setVideoGenFailed(db, videoGenId, errorMsg, now) {
  try {
    db.prepare('UPDATE video_generations SET status = ?, error_msg = ?, updated_at = ? WHERE id = ?').run(
      'failed', (errorMsg || '').slice(0, 500), now, videoGenId
    );
  } catch (e) {
    if ((e.message || '').includes('error_msg')) {
      db.prepare('UPDATE video_generations SET status = ?, updated_at = ? WHERE id = ?').run('failed', now, videoGenId);
    } else throw e;
  }
  try {
    require('./freeCanvas/complete').noteFreeCanvasResult(db, {
      generation_id: videoGenId,
      kind: 'video',
      error: (errorMsg || '').slice(0, 500),
    });
  } catch (_) {}
}

function list(db, query) {
  let sql = 'FROM video_generations WHERE deleted_at IS NULL';
  const params = [];
  if (query.drama_id) {
    sql += ' AND drama_id = ?';
    params.push(query.drama_id);
  }
  if (query.storyboard_id) {
    sql += ' AND storyboard_id = ?';
    params.push(query.storyboard_id);
  }
  // Aligned with the Go frontend behaviour: when status=processing is requested, also include records that "just finished" (became completed/failed within 5 minutes),
  // so tasks do not vanish from the list after a polling refresh, with no Vue change needed
  if (query.status === 'processing') {
    sql += " AND (status = 'processing' OR (status IN ('completed','failed') AND updated_at >= datetime('now', '-5 minutes')))";
  } else if (query.status) {
    sql += ' AND status = ?';
    params.push(query.status);
  }
  const countRow = db.prepare('SELECT COUNT(*) as total ' + sql).get(...params);
  const total = countRow.total || 0;
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.page_size, 10) || 20));
  const offset = (page - 1) * pageSize;
  const rows = db.prepare('SELECT * ' + sql + ' ORDER BY created_at DESC LIMIT ? OFFSET ?').all(...params, pageSize, offset);
  return { items: rows.map(rowToItem), total, page, pageSize };
}

function hasProviderTaskId(r) {
  return !!(r && r.provider_task_id && String(r.provider_task_id).trim());
}

function rowToItem(r) {
  return {
    id: r.id,
    storyboard_id: r.storyboard_id,
    drama_id: r.drama_id,
    provider: r.provider,
    prompt: r.prompt,
    model: r.model,
    image_gen_id: r.image_gen_id,
    image_url: r.image_url,
    video_url: r.video_url,
    local_path: r.local_path,
    status: r.status,
    task_id: r.task_id,
    error_msg: r.error_msg,
    created_at: r.created_at,
    updated_at: r.updated_at,
    completed_at: r.completed_at,
    /** When a task failed but already has an upstream task ID, it can be "polled again" without exposing the raw provider_task_id */
    can_resume_poll: r.status === 'failed' && hasProviderTaskId(r),
  };
}

function getById(db, id) {
  const r = db.prepare('SELECT * FROM video_generations WHERE id = ? AND deleted_at IS NULL').get(Number(id));
  return r ? rowToItem(r) : null;
}

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { randomUUID } = require('crypto');
const videoClient = require('./videoClient');
const taskService = require('./taskService');
const { ipv4Request, formatNetError } = require('../utils/ipv4Http');
const storageLayout = require('./storageLayout');
const { getFfmpegPath, hasLocalFfmpeg } = require('../utils/ffmpegPath');

/** @returns {{ dir: string, relPrefix: string }} project subdirectory rules matching image uploads */
function resolveVideosDir(storagePath, projectSubdir) {
  const sub = projectSubdir && String(projectSubdir).trim();
  if (sub) {
    const relPrefix = `${sub.replace(/\\/g, '/')}/videos`;
    return { dir: path.join(storagePath, sub, 'videos'), relPrefix };
  }
  return { dir: path.join(storagePath, 'videos'), relPrefix: 'videos' };
}

function authHeadersForVideoDownload(apiKey) {
  const key = apiKey != null ? String(apiKey).trim() : '';
  if (!key) return {};
  return { Authorization: key.startsWith('Bearer ') ? key : `Bearer ${key}` };
}

function looksLikeVideoBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  // ftyp.... / ISO BMFF, or a common webm header
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') return true;
  if (buf.slice(0, 4).toString('hex') === '1a45dfa3') return true;
  const head = buf.slice(0, 64).toString('utf8').toLowerCase();
  if (head.includes('<!doctype') || head.includes('<html') || head.includes('"error"')) return false;
  return buf.length > 64 * 1024;
}

/**
 * Fetch the finished video bytes: for authed downloads prefer IPv4 (avoiding the Windows IPv6 pitfall), retry on failure and fall back to fetch.
 * @returns {Promise<{ ok: true, buffer: Buffer } | { ok: false, status?: number, error?: string }>}
 */
async function fetchVideoBytes(videoUrl, headers, log, videoGenId) {
  const auth = Boolean(headers && headers.Authorization);
  const attempts = auth ? 3 : 1;
  let last = { ok: false, error: 'Download failed' };

  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await ipv4Request(videoUrl, { method: 'GET', headers, timeoutMs: 180000 });
      if (res.ok) {
        const buffer = res.buffer();
        if (!auth || looksLikeVideoBuffer(buffer) || buffer.length > 1024) {
          return { ok: true, buffer };
        }
        last = { ok: false, status: res.status, error: 'Response does not look like a video file' };
      } else {
        last = { ok: false, status: res.status, error: `HTTP ${res.status}` };
        log.warn('Download video failed', { status: res.status, videoGenId, auth, attempt: i });
        // 401/403 will not be fixed by switching clients; stop here
        if (res.status === 401 || res.status === 403) break;
      }
    } catch (e) {
      last = { ok: false, error: formatNetError(e) };
      log.warn('Download video error', { videoGenId, auth, attempt: i, error: last.error });
    }
    if (i < attempts) await new Promise((r) => setTimeout(r, 800 * i));
  }

  // Authed download: fall back to the global fetch when IPv4 is unstable (it follows redirects)
  if (auth) {
    try {
      const res = await fetch(videoUrl, { method: 'GET', headers });
      if (!res.ok) {
        last = { ok: false, status: res.status, error: `HTTP ${res.status}` };
        log.warn('Download video fetch fallback failed', { status: res.status, videoGenId });
        return last;
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      return { ok: true, buffer };
    } catch (e) {
      last = { ok: false, error: formatNetError(e) };
      log.warn('Download video fetch fallback error', { videoGenId, error: last.error });
    }
  }
  return last;
}

/**
 * Download a remote video_url to local storage
 * @param {object} [options]
 * @param {string} [options.apiKey] pass when an authed download is needed (e.g. cheap_seedance2)
 * @returns {Promise<string|null|{ error: string }>} path relative to the storage root; on failure an authed scenario may return an error
 */
async function downloadVideoToLocal(storagePath, videoUrl, videoGenId, log, projectSubdir = null, options = null) {
  if (!videoUrl || typeof videoUrl !== 'string') return null;
  const { dir, relPrefix } = resolveVideosDir(storagePath, projectSubdir);
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const ext = (videoUrl.split('?')[0].match(/\.(mp4|webm|mov)$/i) || [])[1] || 'mp4';
    const name = `vg_${videoGenId}_${randomUUID().slice(0, 8)}.${ext}`;
    const filePath = path.join(dir, name);
    const apiKey = options && options.apiKey != null ? String(options.apiKey).trim() : '';
    const headers = authHeadersForVideoDownload(apiKey);
    const got = await fetchVideoBytes(videoUrl, headers, log, videoGenId);
    if (!got.ok) {
      if (apiKey) return { error: got.error || `HTTP ${got.status || '?'}`, status: got.status };
      return null;
    }
    fs.writeFileSync(filePath, got.buffer);
    const relativePath = `${relPrefix}/${name}`.replace(/\\/g, '/');
    log.info('Video saved to local', { videoGenId, local_path: relativePath, projectSubdir: projectSubdir || '(root)' });
    return relativePath;
  } catch (e) {
    log.warn('Download video error', { videoGenId, error: formatNetError(e) });
    if (options && options.apiKey) return { error: formatNetError(e) };
    return null;
  }
}

/** Normalized resolution aligned with the image aspectRatioToSize (even pixel counts, for H.264) */
function targetVideoPixelsForAspect(aspectRatio) {
  const r = String(aspectRatio || '16:9').trim();
  const map = {
    '16:9': { w: 2560, h: 1440 },
    '9:16': { w: 1440, h: 2560 },
    '1:1': { w: 1920, h: 1920 },
    '4:3': { w: 1920, h: 1440 },
    '3:4': { w: 1440, h: 1920 },
    '3:2': { w: 2560, h: 1708 },
    '2:3': { w: 1708, h: 2560 },
    '21:9': { w: 2560, h: 1080 },
  };
  if (map[r]) return map[r];
  const m = r.match(/^(\d+)\s*:\s*(\d+)$/);
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    if (a > 0 && b > 0 && a !== b) {
      if (a > b) {
        const w = 2560;
        const h = Math.max(2, Math.round((w * b) / a / 2) * 2);
        return { w, h };
      }
      const h = 2560;
      const w = Math.max(2, Math.round((h * a) / b / 2) * 2);
      return { w, h };
    }
  }
  return { w: 1280, h: 720 };
}

/**
 * Use ffmpeg to scale the video and pad it with black bars to a fixed resolution, so playback does not jump when providers such as Grok return inconsistent actual pixels.
 */
function normalizeVideoFileToTargetPixels(absPath, tw, th, log, videoGenId) {
  if (!absPath || !tw || !th || !fs.existsSync(absPath)) return false;
  if (!hasLocalFfmpeg()) {
    log.info('[Video] ffmpeg not found, skipping aspect-ratio normalization', { videoGenId });
    return false;
  }
  const ffmpeg = getFfmpegPath();
  const vf = `scale=${tw}:${th}:force_original_aspect_ratio=decrease,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2:black`;
  const tmpOut = absPath + '.norm-' + randomUUID().slice(0, 8) + (path.extname(absPath) || '.mp4');
  const baseArgs = ['-y', '-i', absPath, '-vf', vf, '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  let r = spawnSync(ffmpeg, [...baseArgs, '-c:a', 'copy', tmpOut], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) {
    r = spawnSync(ffmpeg, [...baseArgs, '-an', tmpOut], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  }
  if (r.status !== 0) {
    log.warn('[Video] Aspect-ratio normalization failed (keeping the original file)', {
      videoGenId,
      stderr: (r.stderr || '').slice(-500),
    });
    try {
      fs.unlinkSync(tmpOut);
    } catch (_) {}
    return false;
  }
  try {
    fs.unlinkSync(absPath);
    fs.renameSync(tmpOut, absPath);
    log.info('[Video] Aspect ratio unified', { videoGenId, w: tw, h: th });
    return true;
  } catch (e) {
    log.warn('[Video] Failed to replace the normalized file', { videoGenId, error: e.message });
    try {
      fs.unlinkSync(tmpOut);
    } catch (_) {}
    return false;
  }
}

function maybeNormalizeVideoAfterDownload(storagePath, localPath, row, videoGenId, log) {
  if (!localPath) return;
  const abs = path.join(storagePath, localPath);
  const dim = targetVideoPixelsForAspect(row.aspect_ratio);
  normalizeVideoFileToTargetPixels(abs, dim.w, dim.h, log, videoGenId);
}

/** Prevent duplicate polling for the same videoGenId (including restart recovery) */
const activeVideoPolls = new Set();

function resolveStoragePath(cfg) {
  return path.isAbsolute(cfg.storage?.local_path)
    ? cfg.storage.local_path
    : path.join(process.cwd(), cfg.storage?.local_path || './data/storage');
}

async function finalizeSuccessfulVideo(db, log, videoGenId, row, rowForAspect, videoUrl, logLabel, aiConfig = null) {
  const now = new Date().toISOString();
  let localPath = null;
  let downloadDetail = null;
  // Re-fetch the config by model, so the provider is not left as chatfire from creation time and the polling chain does not lose the api_key
  let config = aiConfig;
  if (!config || !config.api_key || !config.provider) {
    config = videoClient.getDefaultVideoConfig(db, row.model) || config || null;
  }
  const requireAuthDownload = videoClient.needsAuthenticatedVideoDownload(
    config,
    row?.provider,
    videoUrl
  );
  if (requireAuthDownload && !(config && config.api_key)) {
    const errMsg = 'Authed download of the finished video failed (no video model API Key found, please check AI Config)';
    log.warn('cheap_seedance2 auth download missing api_key', { videoGenId, video_url: videoUrl });
    try {
      db.prepare(
        'UPDATE video_generations SET video_url = ?, updated_at = ? WHERE id = ?'
      ).run(videoUrl, now, videoGenId);
    } catch (_) {}
    setVideoGenFailed(db, videoGenId, errMsg, now);
    if (row.task_id) taskService.updateTaskError(db, row.task_id, errMsg);
    return { ok: false, error: errMsg };
  }
  const downloadOpts = requireAuthDownload ? { apiKey: config.api_key } : null;
  try {
    const cfg = require('../config').loadConfig();
    const storagePath = resolveStoragePath(cfg);
    const projectSubdir = storageLayout.getProjectStorageSubdir(db, row.drama_id);
    const downloaded = await downloadVideoToLocal(
      storagePath,
      videoUrl,
      videoGenId,
      log,
      projectSubdir,
      downloadOpts
    );
    if (downloaded && typeof downloaded === 'object' && downloaded.error) {
      downloadDetail = downloaded.error;
      localPath = null;
    } else {
      localPath = downloaded || null;
      maybeNormalizeVideoAfterDownload(storagePath, localPath, rowForAspect, videoGenId, log);
    }
  } catch (_) {}

  // Cheap Seedance 2 / ohmybb content: the finished video URL needs auth; when the local download fails it must not be marked playable
  if (requireAuthDownload && !localPath) {
    const errMsg = downloadDetail
      ? `Authed download of the finished video failed (${downloadDetail}; please check the API Key, or retry polling later)`
      : 'Authed download of the finished video failed (please check the API Key, or retry polling later)';
    log.warn('cheap_seedance2 auth download failed', { videoGenId, video_url: videoUrl, detail: downloadDetail });
    // Keep video_url so "poll again" can fetch it with auth once more
    try {
      db.prepare(
        'UPDATE video_generations SET video_url = ?, updated_at = ? WHERE id = ?'
      ).run(videoUrl, now, videoGenId);
    } catch (_) {}
    setVideoGenFailed(db, videoGenId, errMsg, now);
    if (row.task_id) taskService.updateTaskError(db, row.task_id, errMsg);
    return { ok: false, error: errMsg };
  }

  try {
    db.prepare(
      'UPDATE video_generations SET status = ?, video_url = ?, local_path = ?, completed_at = ?, updated_at = ? WHERE id = ?'
    ).run('completed', videoUrl, localPath, now, now, videoGenId);
  } catch (e) {
    if ((e.message || '').includes('completed_at')) {
      db.prepare(
        'UPDATE video_generations SET status = ?, video_url = ?, local_path = ?, updated_at = ? WHERE id = ?'
      ).run('completed', videoUrl, localPath, now, videoGenId);
    } else throw e;
  }
  try {
    const publicUrl = localPath ? '/static/' + String(localPath).replace(/^\//, '') : videoUrl;
    require('./freeCanvas/complete').noteFreeCanvasResult(db, {
      generation_id: videoGenId,
      kind: 'video',
      url: publicUrl,
      local_path: localPath || '',
    });
  } catch (_) {}
  if (row.storyboard_id) {
    try {
      db.prepare('UPDATE storyboards SET video_url = ?, local_path = ?, updated_at = ? WHERE id = ?').run(
        videoUrl, localPath, now, row.storyboard_id
      );
      log.info('Updated storyboard video' + (logLabel ? ` (${logLabel})` : ''), {
        storyboard_id: row.storyboard_id,
        video_url: videoUrl,
      });
    } catch (_) {}
  }
  if (row.task_id) {
    taskService.updateTaskResult(db, row.task_id, {
      video_generation_id: videoGenId,
      video_url: videoUrl,
      status: 'completed',
    });
  }
  log.info('Video generation completed' + (logLabel ? ` (${logLabel})` : ''), {
    id: videoGenId,
    video_url: videoUrl,
    local_path: localPath,
  });
  return { ok: true, local_path: localPath };
}

async function pollProviderTaskAndFinalize(db, log, videoGenId, row, rowForAspect, providerTaskId, config) {
  const cfg = require('../config').loadConfig();
  const POLL_INTERVAL_MS = 10000;
  const { resolveVideoGenerationTimeoutMinutes } = require('../config/videoGeneration');
  const generationTimeoutMinutes = resolveVideoGenerationTimeoutMinutes(cfg);
  const pollMaxAttempts = Math.max(
    1,
    Math.ceil((generationTimeoutMinutes * 60 * 1000) / POLL_INTERVAL_MS)
  );
  const pollResult = await videoClient.pollVideoTask(
    db,
    log,
    videoGenId,
    providerTaskId,
    config,
    pollMaxAttempts,
    POLL_INTERVAL_MS
  );
  const now = new Date().toISOString();
  const polledVideo = resolveRemoteVideoUrl(pollResult.video_url, pollResult.error);
  if (polledVideo.ok) {
    await finalizeSuccessfulVideo(db, log, videoGenId, row, rowForAspect, polledVideo.video_url, 'after poll', config);
  } else {
    setVideoGenFailed(db, videoGenId, polledVideo.error, now);
    if (row.task_id) taskService.updateTaskError(db, row.task_id, polledVideo.error);
    log.error('Video generation failed (after poll)', { id: videoGenId, error: polledVideo.error });
  }
}

/**
 * Resume polling a provider async task (provider_task_id must already be persisted; the caller must set the record to processing first)
 */
async function resumePollForVideoGeneration(db, log, videoGenId) {
  if (activeVideoPolls.has(videoGenId)) {
    log.info('Video poll already active, skip resume', { videoGenId });
    return;
  }
  const row = db.prepare('SELECT * FROM video_generations WHERE id = ? AND deleted_at IS NULL').get(Number(videoGenId));
  if (!row || row.status !== 'processing') return;
  const providerTaskId = row.provider_task_id && String(row.provider_task_id).trim();
  if (!providerTaskId) return;

  const config = videoClient.getDefaultVideoConfig(db, row.model);
  if (!config) {
    const now = new Date().toISOString();
    setVideoGenFailed(db, videoGenId, 'No video model configured', now);
    if (row.task_id) taskService.updateTaskError(db, row.task_id, 'No video model configured');
    return;
  }

  activeVideoPolls.add(videoGenId);
  log.info('Resuming video generation poll', {
    videoGenId,
    provider_task_id: providerTaskId,
  });
  try {
    let aspectForVideo = row.aspect_ratio;
    if (aspectForVideo) {
      const n = videoClient.normalizeAspectRatioForApi(aspectForVideo);
      if (n) aspectForVideo = n;
    }
    const rowForAspect = { ...row, aspect_ratio: aspectForVideo || row.aspect_ratio };
    await pollProviderTaskAndFinalize(db, log, videoGenId, row, rowForAspect, providerTaskId, config);
  } catch (err) {
    const now = new Date().toISOString();
    setVideoGenFailed(db, videoGenId, err.message, now);
    if (row.task_id) taskService.updateTaskError(db, row.task_id, err.message);
    log.error('Video generation resume poll error', { id: videoGenId, error: err.message });
  } finally {
    activeVideoPolls.delete(videoGenId);
  }
}

/**
 * Failed record "poll again": reuse provider_task_id to poll again instead of resubmitting the upstream task.
 * @returns {{ ok: true, item: object } | { ok: false, status: number, error: string }}
 */
function resumeFailedVideoPoll(db, log, videoGenId) {
  const id = Number(videoGenId);
  const row = db.prepare('SELECT * FROM video_generations WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!row) return { ok: false, status: 404, error: 'Record does not exist' };
  if (row.status === 'processing' && hasProviderTaskId(row)) {
    if (!activeVideoPolls.has(id)) {
      setImmediate(() => {
        resumePollForVideoGeneration(db, log, id).catch((e) => {
          log.error('resumeFailedVideoPoll reattach unhandled', { videoGenId: id, error: e.message });
        });
      });
    }
    return { ok: true, item: getById(db, id) };
  }
  if (row.status !== 'failed') {
    return { ok: false, status: 400, error: 'Only failed video tasks can be polled again' };
  }
  if (!hasProviderTaskId(row)) {
    return { ok: false, status: 400, error: 'Missing provider task ID, cannot poll again; please regenerate' };
  }

  const now = new Date().toISOString();
  try {
    db.prepare(
      'UPDATE video_generations SET status = ?, error_msg = ?, updated_at = ? WHERE id = ?'
    ).run('processing', '', now, id);
  } catch (e) {
    if ((e.message || '').includes('error_msg')) {
      db.prepare('UPDATE video_generations SET status = ?, updated_at = ? WHERE id = ?').run(
        'processing',
        now,
        id
      );
    } else throw e;
  }

  let taskId = row.task_id;
  if (!taskId) {
    const task = taskService.createTask(db, log, 'video_generation', String(row.drama_id || ''));
    taskId = task.id;
    db.prepare('UPDATE video_generations SET task_id = ?, updated_at = ? WHERE id = ?').run(taskId, now, id);
  }
  taskService.updateTaskStatus(db, taskId, 'processing', 10, 'Polling the upstream task again...');
  try {
    db.prepare('UPDATE async_tasks SET error = NULL WHERE id = ?').run(taskId);
  } catch (_) {}

  log.info('Resume failed video poll requested', {
    videoGenId: id,
    provider_task_id: String(row.provider_task_id).trim(),
    task_id: taskId,
  });
  setImmediate(() => {
    resumePollForVideoGeneration(db, log, id).catch((e) => {
      log.error('resumeFailedVideoPoll unhandled', { videoGenId: id, error: e.message });
    });
  });
  return { ok: true, item: getById(db, id) };
}

/** On startup, resume processing video tasks; ones without a provider_task_id count as interrupted */
function resumeProcessingVideoGenerations(db, log) {
  const stuck = db
    .prepare(
      `SELECT id, task_id FROM video_generations
       WHERE status = 'processing' AND deleted_at IS NULL
         AND (provider_task_id IS NULL OR TRIM(provider_task_id) = '')`
    )
    .all();
  const stuckMsg = 'Polling cannot be resumed after the service restart (missing provider task ID), please regenerate';
  for (const s of stuck) {
    const now = new Date().toISOString();
    setVideoGenFailed(db, s.id, stuckMsg, now);
    if (s.task_id) taskService.updateTaskError(db, s.task_id, stuckMsg);
    log.warn('Marked interrupted video generation as failed', { videoGenId: s.id });
  }

  const resumable = db
    .prepare(
      `SELECT id FROM video_generations
       WHERE status = 'processing' AND deleted_at IS NULL
         AND provider_task_id IS NOT NULL AND TRIM(provider_task_id) != ''`
    )
    .all();
  if (resumable.length) {
    log.info('Resuming video generation polls', { count: resumable.length });
  }
  for (const r of resumable) {
    setImmediate(() => {
      resumePollForVideoGeneration(db, log, r.id).catch((e) => {
        log.error('resumePollForVideoGeneration unhandled', { videoGenId: r.id, error: e.message });
      });
    });
  }
}

async function processVideoGeneration(db, log, videoGenId) {
  if (activeVideoPolls.has(videoGenId)) {
    log.info('Video generation already in progress, skip duplicate', { videoGenId });
    return;
  }
  activeVideoPolls.add(videoGenId);
  log.info('processVideoGeneration started', { videoGenId });
  const row = db.prepare('SELECT * FROM video_generations WHERE id = ? AND deleted_at IS NULL').get(Number(videoGenId));
  if (!row) {
    activeVideoPolls.delete(videoGenId);
    log.error('Video generation not found', { id: videoGenId });
    return;
  }
  const now = new Date().toISOString();
  try {
    db.prepare('UPDATE video_generations SET status = ?, updated_at = ? WHERE id = ?').run('processing', now, videoGenId);
    const loadConfig = require('../config').loadConfig;
    const cfg = loadConfig();
    const filesBaseUrl = (cfg.storage && cfg.storage.base_url) ? String(cfg.storage.base_url).replace(/\/$/, '') : '';
    const storageLocalPath = path.isAbsolute(cfg.storage?.local_path)
      ? cfg.storage.local_path
      : path.join(process.cwd(), cfg.storage?.local_path || './data/storage');
    const config = videoClient.getDefaultVideoConfig(db, row.model);
    if (!config) {
      setVideoGenFailed(db, videoGenId, 'No video model configured', now);
      if (row.task_id) taskService.updateTaskError(db, row.task_id, 'No video model configured');
      return;
    }
    let reference_urls = null;
    if (row.reference_image_urls) {
      try {
        reference_urls = JSON.parse(row.reference_image_urls);
        if (!Array.isArray(reference_urls)) reference_urls = null;
      } catch (_) {}
    }
    // Prefer the storyboard's own shot duration (storyboard.duration), then video_generations.duration
    let effectiveDuration = row.duration || null;
    if (row.storyboard_id) {
      const sb = db.prepare('SELECT duration FROM storyboards WHERE id = ?').get(row.storyboard_id);
      if (sb && sb.duration > 0) {
        effectiveDuration = sb.duration;
        log.info('Using the storyboard shot duration', { storyboard_id: row.storyboard_id, duration: effectiveDuration, video_gen_id: videoGenId });
      }
    }
    let aspectForVideo = row.aspect_ratio;
    if (aspectForVideo) {
      const n = videoClient.normalizeAspectRatioForApi(aspectForVideo);
      if (n) aspectForVideo = n;
    }
    if (!aspectForVideo && row.drama_id) {
      try {
        const dramaRow = db.prepare('SELECT metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(row.drama_id);
        if (dramaRow && dramaRow.metadata) {
          const meta =
            typeof dramaRow.metadata === 'string' ? JSON.parse(dramaRow.metadata) : dramaRow.metadata;
          if (meta && meta.aspect_ratio) {
            aspectForVideo = videoClient.normalizeAspectRatioForApi(meta.aspect_ratio);
          }
        }
      } catch (_) {}
    }
    const rowForAspect = { ...row, aspect_ratio: aspectForVideo || row.aspect_ratio };
    const hasOmniRefs = !!(reference_urls && reference_urls.length > 0);
    // Each DashScope model branch reads frames / reference images without overlap (kf2v/i2v read frames only, vace/r2v read reference images only),
    // In classic mode the reference image list is the storyboard main image itself; a non-empty list must not drop the first/last frame.
    // Protocol detection matches videoClient.resolveVideoProtocol/inferVideoProtocol (an explicit api_protocol wins).
    const explicitProtocol = String(config.api_protocol || '').trim().toLowerCase();
    const dashscopeFrames = explicitProtocol
      ? explicitProtocol === 'dashscope'
      : String(config.provider || '').trim().toLowerCase() === 'dashscope';
    if (row.task_id && hasOmniRefs) {
      taskService.updateTaskStatus(
        db,
        row.task_id,
        'processing',
        5,
        `Uploading ${reference_urls.length} reference images to the image host...`
      );
    }
    const result = await videoClient.callVideoApi(db, log, {
      prompt: row.prompt,
      model: row.model,
      duration: effectiveDuration,
      aspect_ratio: rowForAspect.aspect_ratio,
      resolution: row.resolution,
      seed: row.seed,
      camera_fixed: row.camera_fixed,
      watermark: row.watermark,
      provider: row.provider,
      drama_id: row.drama_id,
      storyboard_id: row.storyboard_id || undefined,
      image_url: (hasOmniRefs && !dashscopeFrames) ? undefined : row.image_url,
      first_frame_url: (hasOmniRefs && !dashscopeFrames) ? undefined : row.first_frame_url,
      last_frame_url: (hasOmniRefs && !dashscopeFrames) ? undefined : row.last_frame_url,
      reference_urls,
      files_base_url: filesBaseUrl,
      storage_local_path: storageLocalPath,
      video_gen_id: videoGenId,
    });
    const now2 = new Date().toISOString();
    if (result.error) {
      setVideoGenFailed(db, videoGenId, result.error, now2);
      if (row.task_id) taskService.updateTaskError(db, row.task_id, result.error);
      log.error('Video generation failed', { id: videoGenId, error: result.error });
      return;
    }
    const directVideo = resolveRemoteVideoUrl(result.video_url, result.error);
    if (directVideo.ok) {
      await finalizeSuccessfulVideo(db, log, videoGenId, row, rowForAspect, directVideo.video_url, '', config);
      return;
    }
    if (result.video_url) {
      setVideoGenFailed(db, videoGenId, directVideo.error, now2);
      if (row.task_id) taskService.updateTaskError(db, row.task_id, directVideo.error);
      log.error('Video generation failed', { id: videoGenId, error: directVideo.error });
      return;
    }
    if (result.task_id) {
      db.prepare(
        'UPDATE video_generations SET status = ?, provider_task_id = ?, updated_at = ? WHERE id = ?'
      ).run('processing', result.task_id, now2, videoGenId);
      await pollProviderTaskAndFinalize(db, log, videoGenId, row, rowForAspect, result.task_id, config);
      return;
    }
    setVideoGenFailed(db, videoGenId, 'No task_id or video_url returned', now2);
    if (row.task_id) taskService.updateTaskError(db, row.task_id, 'No task_id or video_url returned');
  } catch (err) {
    const now2 = new Date().toISOString();
    setVideoGenFailed(db, videoGenId, err.message, now2);
    if (row && row.task_id) taskService.updateTaskError(db, row.task_id, err.message);
    log.error('Video generation error', { id: videoGenId, error: err.message });
  } finally {
    activeVideoPolls.delete(videoGenId);
  }
}

function createGeneration(db, log, body) {
  const task = taskService.createTask(db, log, 'video_generation', String(body.drama_id || ''));
  const now = new Date().toISOString();
  const dramaId = Number(body.drama_id) || 0;
  const storyboardId = body.storyboard_id != null ? Number(body.storyboard_id) : null;
  let prompt = body.prompt || '';
  const style = (body.style || '').toString().trim();
  if (style) {
    const baseLower = String(prompt || '').toLowerCase();
    const styleLower = style.toLowerCase();
    if (!baseLower.includes(styleLower)) {
      prompt = prompt ? `${prompt}. Style: ${style}` : `Style: ${style}`;
    }
  }
  const model = body.model ?? null;
  // Resolve the real provider by model, so the default chatfire value does not skew later auth decisions
  const matched = videoClient.getDefaultVideoConfig(db, model || undefined);
  const provider = body.provider || matched?.provider || 'chatfire';
  const resolvedModel = model || matched?.default_model || null;
  const duration = body.duration ?? null;
  let aspectRatio = null;
  if (body.aspect_ratio != null && String(body.aspect_ratio).trim() !== '') {
    aspectRatio = videoClient.normalizeAspectRatioForApi(body.aspect_ratio);
  }
  if (!aspectRatio && dramaId) {
    try {
      const dramaRow = db.prepare('SELECT metadata FROM dramas WHERE id = ? AND deleted_at IS NULL').get(dramaId);
      if (dramaRow && dramaRow.metadata) {
        const meta = typeof dramaRow.metadata === 'string' ? JSON.parse(dramaRow.metadata) : dramaRow.metadata;
        if (meta && meta.aspect_ratio) aspectRatio = videoClient.normalizeAspectRatioForApi(meta.aspect_ratio);
      }
    } catch (_) {}
  }
  const resolution = body.resolution ?? null;
  const seed = body.seed != null ? Number(body.seed) : null;
  const cameraFixed = body.camera_fixed != null ? (body.camera_fixed ? 1 : 0) : null;
  const watermark = body.watermark != null ? (body.watermark ? 1 : 0) : 0;
  const imageUrl = body.image_url ?? null;
  const firstFrameUrl = body.first_frame_url ?? body.first_frame_local_path ?? null;
  const lastFrameUrl = body.last_frame_url ?? body.last_frame_local_path ?? null;
  const refImagesJson = body.reference_image_urls && Array.isArray(body.reference_image_urls)
    ? JSON.stringify(body.reference_image_urls.slice(0, 10))
    : null;
  db.prepare(
    `INSERT INTO video_generations (drama_id, storyboard_id, provider, prompt, model, duration, aspect_ratio, resolution, seed, camera_fixed, watermark, image_url, first_frame_url, last_frame_url, reference_image_urls, status, task_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?, ?, ?)`
  ).run(dramaId, storyboardId, provider, prompt, resolvedModel, duration, aspectRatio, resolution, seed, cameraFixed, watermark, imageUrl, firstFrameUrl, lastFrameUrl, refImagesJson, task.id, now, now);
  const videoGenId = db.prepare('SELECT last_insert_rowid() as id').get().id;
  setImmediate(() => {
    processVideoGeneration(db, log, videoGenId);
  });
  return getById(db, videoGenId) || { id: videoGenId, task_id: task.id, status: 'processing' };
}

function deleteById(db, log, id) {
  const now = new Date().toISOString();
  const result = db.prepare('UPDATE video_generations SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(now, Number(id));
  return result.changes > 0;
}

module.exports = {
  list,
  getById,
  createGeneration,
  deleteById,
  processVideoGeneration,
  resumeProcessingVideoGenerations,
  resumeFailedVideoPoll,
  resumePollForVideoGeneration,
};
