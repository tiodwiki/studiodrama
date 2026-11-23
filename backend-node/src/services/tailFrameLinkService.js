const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { getFfmpegPath, hasLocalFfmpeg } = require('../utils/ffmpegPath');

/**
 * Tail-frame link service: extract the last frame of the current storyboard's video and set it as the next storyboard's first frame
 */
function routes(db, cfg, log) {
  return {
    linkTailFrame: async (req, res) => {
      try {
        const storyboardId = parseInt(req.params.id, 10);
        const body = req.body || {};
        const dramaId = body.drama_id;

        if (!storyboardId || !dramaId) {
          return res.status(400).json({ error: 'Missing required parameters' });
        }

        // 1. Get the latest completed video of the current storyboard
        const video = db.prepare(`
          SELECT id, local_path, video_url FROM video_generations
          WHERE storyboard_id = ? AND status = 'completed' AND deleted_at IS NULL
          ORDER BY created_at DESC LIMIT 1
        `).get(storyboardId);

        if (!video || !video.local_path) {
          return res.status(400).json({ error: 'The current storyboard has no usable local video file' });
        }

        // 2. Find the next storyboard
        const currentSb = db.prepare('SELECT episode_id, storyboard_number FROM storyboards WHERE id = ?').get(storyboardId);
        if (!currentSb) {
          return res.status(404).json({ error: 'Storyboard does not exist' });
        }

        const nextSb = db.prepare(`
          SELECT id, storyboard_number FROM storyboards
          WHERE episode_id = ? AND storyboard_number > ? AND deleted_at IS NULL
          ORDER BY storyboard_number ASC LIMIT 1
        `).get(currentSb.episode_id, currentSb.storyboard_number || 0);

        if (!nextSb) {
          return res.status(400).json({ error: 'There is no next storyboard to link to' });
        }

        // 3. Check whether ffmpeg is available
        if (!hasLocalFfmpeg()) {
          return res.status(500).json({ error: 'ffmpeg is not installed on the server, cannot extract video frames' });
        }

        const ffmpeg = getFfmpegPath();

        // 4. Build the absolute video file path
        // local_path is usually a relative path, e.g. media/videos/xxx.mp4
        const rawStorage = cfg?.storage?.local_path || './data/storage';
        const storageBase = path.isAbsolute(rawStorage)
          ? rawStorage
          : path.join(process.cwd(), rawStorage);
        const videoAbsPath = path.isAbsolute(video.local_path)
          ? video.local_path
          : path.join(storageBase, video.local_path.replace(/^\/+/, ''));

        if (!fs.existsSync(videoAbsPath)) {
          return res.status(400).json({ error: 'Video file does not exist: ' + video.local_path });
        }

        // 5. Prepare the output image path
        const timestamp = Date.now();
        const outputFileName = `tailframe_${storyboardId}_to_${nextSb.id}_${timestamp}.jpg`;
        const imagesDir = path.join(storageBase, 'media', 'images');
        if (!fs.existsSync(imagesDir)) {
          fs.mkdirSync(imagesDir, { recursive: true });
        }
        const outputAbsPath = path.join(imagesDir, outputFileName);
        const outputRelPath = `media/images/${outputFileName}`;

        // 6. Extract the last frame with ffmpeg
        // Use -sseof -1 to seek to the last second, then take the first frame
        log.info('[Tail-frame link] Starting extraction', { from: video.local_path, to: outputRelPath });

        const result = spawnSync(ffmpeg, [
          '-sseof', '-1',
          '-i', videoAbsPath,
          '-update', '1',
          '-q:v', '2',
          '-frames:v', '1',
          '-y',
          outputAbsPath
        ], { encoding: 'utf8', timeout: 60000 });

        if (result.error || result.status !== 0) {
          log.error('[Tail-frame link] ffmpeg failed', { stderr: result.stderr?.slice(-500) });
          return res.status(500).json({ error: 'ffmpeg frame extraction failed: ' + (result.stderr || result.error?.message || 'Unknown error') });
        }

        if (!fs.existsSync(outputAbsPath)) {
          return res.status(500).json({ error: 'No file was produced after frame extraction' });
        }

        // 7. Get the image dimensions (optional, for the record)
        let width = null, height = null;
        try {
          const { getFfprobePath } = require('../utils/ffmpegPath');
          const ffprobe = getFfprobePath && getFfprobePath();
          if (ffprobe) {
            const probe = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', outputAbsPath], { encoding: 'utf8' });
            if (probe.stdout) {
              const [w, h] = probe.stdout.trim().split('x');
              width = w ? parseInt(w, 10) : null;
              height = h ? parseInt(h, 10) : null;
            }
          }
        } catch (_) { /* Ignore dimension probing errors */ }

        // 8. Create a record in the image_generations table
        const now = new Date().toISOString();
        const prompt = `Tail-frame link: last frame extracted from storyboard #${currentSb.storyboard_number ?? storyboardId} video`;

        const insert = db.prepare(`
          INSERT INTO image_generations (
            drama_id, episode_id, storyboard_id, prompt, provider, model, status,
            image_url, local_path, width, height,
            created_at, updated_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        // Assumes a files_base_url config exists
        const filesBase = cfg?.files?.base_url || '';
        const imageUrl = filesBase ? `${filesBase.replace(/\/$/, '')}/${outputRelPath}` : null;

        const info = insert.run(
          dramaId,
          currentSb.episode_id,
          nextSb.id,  // Link to the next storyboard
          prompt,
          'tail-frame',           // provider must not be NULL
          'tail-frame-extract',
          'completed',
          imageUrl,
          outputRelPath,
          width,
          height,
          now,
          now,
          now
        );

        const newImageId = info.lastInsertRowid;

        // 9. Update the next storyboard's first_frame_image_id
        // Fetch the current first frame first (for history, if needed)
        const nextSbCurrent = db.prepare('SELECT first_frame_image_id, image_url, local_path FROM storyboards WHERE id = ?').get(nextSb.id);

        db.prepare(`
          UPDATE storyboards
          SET first_frame_image_id = ?, image_url = ?, local_path = ?, updated_at = ?
          WHERE id = ?
        `).run(newImageId, imageUrl, outputRelPath, now, nextSb.id);

        log.info('[Tail-frame link] Done', {
          from_storyboard: storyboardId,
          to_storyboard: nextSb.id,
          new_image_id: newImageId,
          prev_first_frame_id: nextSbCurrent?.first_frame_image_id
        });

        res.json({
          success: true,
          message: 'Tail-frame link succeeded',
          next_storyboard_id: nextSb.id,
          new_first_frame_image_id: newImageId,
          image_url: imageUrl,
          local_path: outputRelPath
        });

      } catch (err) {
        log.error('storyboards link-tail-frame', { error: err.message, stack: err.stack });
        res.status(500).json({ error: err.message || 'Tail-frame link failed' });
      }
    }
  };
}

module.exports = routes;