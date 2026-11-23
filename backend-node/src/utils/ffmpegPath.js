/**
 * Resolve the ffmpeg / ffprobe executable paths. Lookup priority:
 * 1. FFMPEG_PATH / FFPROBE_PATH environment variables
 * 2. process.cwd()/tools/ffmpeg/  <- in a packaged build cwd is the app data backend dir; users can place ffmpeg here
 * 3. a tools/ffmpeg/ directory next to the app executable  <- users can place ffmpeg in tools/ffmpeg next to the executable
 * 4. the directory next to the app executable (ffmpeg placed directly beside it)
 * 5. the backend-node/tools/ffmpeg/ source directory (during development)
 * 6. ffmpeg on the system PATH (fallback)
 */
const path = require('path');
const fs = require('fs');

const isWin = process.platform === 'win32';
const ffmpegName = isWin ? 'ffmpeg.exe' : 'ffmpeg';
const ffprobeName = isWin ? 'ffprobe.exe' : 'ffprobe';

/** backend-node root directory (valid during source development; only a fallback in packaged builds) */
const backendRoot = path.resolve(__dirname, '..', '..');
const toolsFfmpegDir = path.join(backendRoot, 'tools', 'ffmpeg');

/**
 * Return all candidate lookup paths (in priority order, excluding environment variables).
 * In a packaged build process.cwd() is the app data backend dir; process.execPath is the actual executable path.
 */
function getCandidatePaths(name) {
  const candidates = [];
  // cwd/tools/ffmpeg — in a packaged build this is the app data backend/tools/ffmpeg dir, where users can place ffmpeg
  candidates.push(path.join(process.cwd(), 'tools', 'ffmpeg', name));
  // tools/ffmpeg next to the executable — users can place ffmpeg in the tools/ffmpeg directory beside the executable
  try {
    const exeDir = path.dirname(process.execPath);
    candidates.push(path.join(exeDir, 'tools', 'ffmpeg', name));
    // directly next to the executable
    candidates.push(path.join(exeDir, name));
  } catch (_) {}
  // source directory (during development)
  candidates.push(path.join(toolsFfmpegDir, name));
  return candidates;
}

function resolveFfmpegBin(name) {
  const fromEnv = process.env[name === ffmpegName ? 'FFMPEG_PATH' : 'FFPROBE_PATH'];
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  for (const p of getCandidatePaths(name)) {
    if (fs.existsSync(p)) return p;
  }
  return name; // Fallback: rely on the system PATH
}

/**
 * Return the ffmpeg executable path (for spawn/exec).
 */
function getFfmpegPath() {
  return resolveFfmpegBin(ffmpegName);
}

/**
 * Return the ffprobe executable path.
 */
function getFfprobePath() {
  return resolveFfmpegBin(ffprobeName);
}

/**
 * Whether a local ffmpeg can be found (true when any candidate path, environment variable, or system PATH entry exists).
 */
function hasLocalFfmpeg() {
  const fromEnv = process.env.FFMPEG_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return true;
  if (getCandidatePaths(ffmpegName).some((p) => fs.existsSync(p))) return true;
  
  // Check whether ffmpeg is on the system PATH
  try {
    const { spawnSync } = require('child_process');
    const res = spawnSync(ffmpegName, ['-version']);
    if (res.status === 0) return true;
  } catch (_) {}
  
  return false;
}

module.exports = {
  getFfmpegPath,
  getFfprobePath,
  hasLocalFfmpeg,
  toolsFfmpegDir,
};
