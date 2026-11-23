# FFmpeg Local Directory

Place the ffmpeg executables in this directory; the backend will use them first, **with no environment variable configuration needed**.

## Files to copy (Windows)

- `ffmpeg.exe`
- `ffprobe.exe` (if you need to probe duration and other info)

Copy them from the `bin` folder of the official FFmpeg build into this directory.

## One-click copy (optional)

If your ffmpeg is at `D:\Program Files\ffmpeg-8.0.1-essentials_build\bin`, run this from the **backend-node** directory:

```bash
node scripts/copy-ffmpeg.js "D:\Program Files\ffmpeg-8.0.1-essentials_build\bin"
```

This copies `ffmpeg.exe` and `ffprobe.exe` into this directory.

## Path priority

1. `ffmpeg` in this directory (`ffmpeg.exe` on Windows)
2. The `FFMPEG_PATH` environment variable (if set)
3. `ffmpeg` on the system PATH
