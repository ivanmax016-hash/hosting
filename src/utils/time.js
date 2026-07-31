// Time <-> frame helpers. Keep all timing math in one place so
// rounding behaves consistently across Timeline, Preview, and Exporter.

export const DEFAULT_FPS = 30;

export function secondsToFrames(seconds, fps = DEFAULT_FPS) {
  return Math.round(seconds * fps);
}

export function framesToSeconds(frames, fps = DEFAULT_FPS) {
  return frames / fps;
}

export function formatTimecode(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
