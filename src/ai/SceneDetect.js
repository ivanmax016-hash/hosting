// Fully local scene-cut detection — no network call, no API key needed.
// Works by sampling frames at a fixed interval, downscaling them onto a
// tiny offscreen canvas, and measuring how much the average pixel value
// shifts between samples. A big jump usually means a hard cut/scene
// change. This is a heuristic, not ML-grade shot detection — but it's
// genuinely offline and matches the "local-first" architecture.

const SAMPLE_SIZE = 32; // tiny canvas — speed over precision, we only need a rough signal

export async function detectScenes(
  sourceUrl,
  { sampleIntervalSec = 0.5, threshold = 18, onProgress } = {}
) {
  const video = document.createElement('video');
  video.muted = true;
  video.src = sourceUrl;
  video.playsInline = true;

  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  await new Promise((resolve, reject) => {
    video.onloadedmetadata = resolve;
    video.onerror = () => reject(new Error('Could not read video for scene detection'));
  });

  const duration = video.duration;
  const cuts = [];
  let prevFrame = null;

  const seekTo = (t) =>
    new Promise((resolve) => {
      video.onseeked = resolve;
      video.currentTime = Math.min(t, duration - 0.05);
    });

  for (let t = 0; t < duration; t += sampleIntervalSec) {
    await seekTo(t);
    ctx.drawImage(video, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const frame = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;

    if (prevFrame) {
      let diff = 0;
      for (let i = 0; i < frame.length; i += 4) {
        // Cheap luminance approximation, averaged across all sampled pixels.
        const lumaNow = frame[i] * 0.299 + frame[i + 1] * 0.587 + frame[i + 2] * 0.114;
        const lumaPrev = prevFrame[i] * 0.299 + prevFrame[i + 1] * 0.587 + prevFrame[i + 2] * 0.114;
        diff += Math.abs(lumaNow - lumaPrev);
      }
      const avgDiff = diff / (frame.length / 4);
      if (avgDiff > threshold && t > 0.5) {
        // Avoid flagging cuts within half a second of each other.
        const last = cuts[cuts.length - 1];
        if (last === undefined || t - last > 0.5) cuts.push(Number(t.toFixed(2)));
      }
    }
    prevFrame = frame;

    if (onProgress) onProgress(Math.min(t / duration, 1));
  }

  if (onProgress) onProgress(1);
  return cuts;
}
