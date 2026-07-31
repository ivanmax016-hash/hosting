import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { segmentsToSRT } from '../ai/Captions.js';

// ffmpeg.wasm's actual encoder/decoder core is a separate, large (~30MB)
// WASM build that isn't bundled into this repo — it's fetched once from
// a CDN and cached as a blob URL for the rest of the session. Using the
// single-threaded core deliberately (not core-mt) so export works even
// if COOP/COEP headers aren't active on a given deployment — slower,
// but far more likely to just work everywhere.
const CORE_VERSION = '0.12.6';
const CORE_BASE = `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`;

export const RESOLUTIONS = [
  { label: '144p', height: 144 },
  { label: '240p', height: 240 },
  { label: '360p', height: 360 },
  { label: '480p', height: 480 },
  { label: '720p (HD)', height: 720 },
  { label: '1080p (Full HD)', height: 1080 },
];

let ffmpegInstance = null;
let loadPromise = null;

export async function getFFmpeg(onStatus) {
  if (ffmpegInstance) return ffmpegInstance;
  if (!loadPromise) {
    loadPromise = (async () => {
      onStatus?.('Loading export engine… (one-time download, ~30MB)');
      const ffmpeg = new FFmpeg();
      const coreURL = await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm');
      await ffmpeg.load({ coreURL, wasmURL });
      ffmpegInstance = ffmpeg;
      return ffmpeg;
    })();
  }
  return loadPromise;
}

// atempo only accepts 0.5–2.0 per instance — chain multiple to cover
// our full 0.25x–4x speed range.
function buildAtempoChain(speed) {
  const filters = [];
  let remaining = speed;
  while (remaining > 2.0) {
    filters.push('atempo=2.0');
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  filters.push(`atempo=${remaining.toFixed(3)}`);
  return filters;
}

function buildVideoFilters(clip, height, srtFile) {
  const fx = clip.effects;
  const filters = [];

  if (fx.reversed) filters.push('reverse');

  // setpts early so every filter after this (including fades) operates
  // on the ALREADY speed-adjusted timeline.
  if (fx.speed !== 1) filters.push(`setpts=PTS/${fx.speed}`);

  // Stretch relative to the source's own dimensions, before the final
  // resolution scale — this is what actually lets X/Y scale diverge
  // instead of always preserving aspect ratio.
  if (fx.scaleX !== 1 || fx.scaleY !== 1) {
    filters.push(`scale=iw*${fx.scaleX}:ih*${fx.scaleY}`);
  }

  if (fx.rotation === 90) filters.push('transpose=1');
  else if (fx.rotation === 180) filters.push('transpose=1,transpose=1');
  else if (fx.rotation === 270) filters.push('transpose=2');

  if (fx.flipH) filters.push('hflip');
  if (fx.flipV) filters.push('vflip');

  // ffmpeg's eq filter: brightness is ADDITIVE (-1..1, 0=neutral) while
  // our UI slider is CSS-style MULTIPLICATIVE (0-2, 1=neutral) — convert.
  const eqBrightness = fx.brightness - 1;
  const eqSaturation = fx.grayscale ? 0 : fx.saturation;
  if (fx.brightness !== 1 || fx.contrast !== 1 || eqSaturation !== 1) {
    filters.push(`eq=brightness=${eqBrightness.toFixed(2)}:contrast=${fx.contrast.toFixed(2)}:saturation=${eqSaturation.toFixed(2)}`);
  }

  if (fx.sepia) {
    filters.push('colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131:0');
  }

  if (fx.blur > 0) filters.push(`gblur=sigma=${fx.blur}`);
  if (fx.vignette) filters.push('vignette');

  // Final output resolution — always applied last so it's the true
  // exported size regardless of any stretch/rotation done above.
  filters.push(`scale=-2:${height}`);

  const effectiveDuration = clip.sourceDuration / fx.speed;
  if (fx.fadeInSec > 0) filters.push(`fade=t=in:st=0:d=${fx.fadeInSec}`);
  if (fx.fadeOutSec > 0) {
    const st = Math.max(0, effectiveDuration - fx.fadeOutSec);
    filters.push(`fade=t=out:st=${st.toFixed(2)}:d=${fx.fadeOutSec}`);
  }

  if (srtFile) {
    filters.push(`subtitles=${srtFile}:force_style='FontSize=20,PrimaryColour=&HFFFFFF&,OutlineColour=&H000000&,BorderStyle=1,Outline=1.5'`);
  }

  return filters.join(',');
}

function buildAudioFilters(clip) {
  const fx = clip.effects;
  const filters = [];

  if (fx.reversed) filters.push('areverse');
  if (fx.speed !== 1) filters.push(...buildAtempoChain(fx.speed));
  if (fx.volume !== 1) filters.push(`volume=${fx.volume}`);

  const effectiveDuration = clip.sourceDuration / fx.speed;
  if (fx.audioFadeInSec > 0) filters.push(`afade=t=in:st=0:d=${fx.audioFadeInSec}`);
  if (fx.audioFadeOutSec > 0) {
    const st = Math.max(0, effectiveDuration - fx.audioFadeOutSec);
    filters.push(`afade=t=out:st=${st.toFixed(2)}:d=${fx.audioFadeOutSec}`);
  }

  return filters.join(',');
}

// Exports the video track only, in order, trimmed to each clip's in/out
// points, with every per-clip effect (speed, transform, color, audio,
// captions) baked in, scaled to the requested resolution. Separate
// audio/music tracks aren't mixed into the render in this version.
export async function exportTimeline(timeline, project, { height = 720, onProgress, onStatus } = {}) {
  const videoTrack = timeline.tracks.find((t) => t.type === 'video');
  const clips = [...(videoTrack?.clips || [])].sort((a, b) => a.start - b.start);
  if (clips.length === 0) {
    throw new Error('No video clips on the timeline to export.');
  }

  const ffmpeg = await getFFmpeg(onStatus);

  const totalSteps = clips.length + (clips.length > 1 ? 1 : 0);
  let completedSteps = 0;
  const progressHandler = ({ progress }) => {
    const clamped = Math.min(Math.max(progress, 0), 1);
    onProgress?.((completedSteps + clamped) / totalSteps);
  };
  ffmpeg.on('progress', progressHandler);

  try {
    const writtenSources = new Set();
    const trimmedFiles = [];

    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      onStatus?.(`Processing clip ${i + 1} of ${clips.length}…`);

      const srcFile = `src_${clip.sourceId}`;
      if (!writtenSources.has(clip.sourceId)) {
        const url = await project.getMediaUrl(clip.sourceId);
        const data = await fetchFile(url);
        await ffmpeg.writeFile(srcFile, data);
        writtenSources.add(clip.sourceId);
      }

      let srtFile = null;
      if (clip.captions && clip.captions.length > 0) {
        srtFile = `captions_${i}.srt`;
        const srtContent = segmentsToSRT(clip.captions, clip.sourceIn, clip.effects.speed);
        await ffmpeg.writeFile(srtFile, srtContent);
      }

      const outFile = `clip_${i}.mp4`;
      const runExport = async (withSubtitles) => {
        const vf = buildVideoFilters(clip, height, withSubtitles ? srtFile : null);
        const af = buildAudioFilters(clip);
        const args = ['-i', srcFile, '-ss', String(clip.sourceIn), '-to', String(clip.sourceOut), '-vf', vf];
        if (clip.effects.muted) {
          args.push('-an');
        } else {
          args.push('-af', af || 'anull');
        }
        args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-y', outFile);
        await ffmpeg.exec(args);
      };

      try {
        await runExport(Boolean(srtFile));
      } catch (err) {
        if (srtFile) {
          // Caption burn-in can fail in edge cases (font/env quirks) —
          // fall back to exporting this clip without captions rather
          // than failing the whole export over it.
          console.warn(`Caption burn-in failed for clip ${i + 1}, exporting without captions:`, err.message);
          onStatus?.(`Clip ${i + 1}: captions failed, continuing without them…`);
          await runExport(false);
        } else {
          throw err;
        }
      }

      trimmedFiles.push(outFile);
      completedSteps++;
    }

    let outputFile;
    if (trimmedFiles.length === 1) {
      outputFile = trimmedFiles[0];
    } else {
      onStatus?.('Stitching clips together…');
      const listContent = trimmedFiles.map((f) => `file '${f}'`).join('\n');
      await ffmpeg.writeFile('concat.txt', listContent);
      await ffmpeg.exec(['-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', '-y', 'final.mp4']);
      outputFile = 'final.mp4';
      completedSteps++;
    }

    onStatus?.('Finalizing…');
    const data = await ffmpeg.readFile(outputFile);
    const blob = new Blob([data.buffer], { type: 'video/mp4' });
    onProgress?.(1);
    return blob;
  } finally {
    ffmpeg.off('progress', progressHandler);
  }
}
