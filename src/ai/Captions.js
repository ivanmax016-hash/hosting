import { fetchFile } from '@ffmpeg/util';
import { getFFmpeg } from '../engine/Exporter.js';
import { aiConfig } from './config.js';

const ENDPOINT = 'https://api.groq.com/openai/v1/audio/transcriptions';

// Generates timestamped captions for a single clip:
// 1. Extracts just that clip's trimmed audio range via ffmpeg.wasm
//    (keeps the upload small — Groq caps files at 25MB — and keeps
//    captions scoped to exactly this clip instead of the whole source).
// 2. Sends the audio to Groq's Whisper transcription endpoint.
// 3. Shifts returned segment times by the clip's sourceIn, so they're
//    stored SOURCE-relative — consistent with sourceIn/sourceOut
//    everywhere else in the app.
export async function generateCaptionsForClip(clip, project, { onStatus } = {}) {
  const apiKey = aiConfig.getGroqKey();
  if (!apiKey) {
    throw new Error('No Groq API key set. Add one in \u2699 Settings to use AI Captions.');
  }

  onStatus?.('Loading engine…');
  const ffmpeg = await getFFmpeg(onStatus);

  onStatus?.('Extracting audio…');
  const url = await project.getMediaUrl(clip.sourceId);
  const data = await fetchFile(url);
  const srcFile = `caption_src_${clip.sourceId}`;
  await ffmpeg.writeFile(srcFile, data);

  const audioFile = 'caption_audio.m4a';
  await ffmpeg.exec([
    '-i', srcFile,
    '-ss', String(clip.sourceIn),
    '-to', String(clip.sourceOut),
    '-vn', '-acodec', 'aac', '-b:a', '96k',
    '-y', audioFile,
  ]);

  const audioData = await ffmpeg.readFile(audioFile);
  const audioBlob = new Blob([audioData.buffer], { type: 'audio/mp4' });

  onStatus?.('Transcribing with Groq…');
  const form = new FormData();
  form.append('file', audioBlob, 'clip.m4a');
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Caption generation failed (${res.status}): ${body.slice(0, 200) || 'no details returned'}`);
  }

  const result = await res.json();
  const segments = (result.segments || []).map((s) => ({
    start: s.start + clip.sourceIn,
    end: s.end + clip.sourceIn,
    text: s.text.trim(),
  }));

  if (segments.length === 0) {
    throw new Error('No speech detected in this clip.');
  }

  return segments;
}

// Converts SOURCE-relative caption segments into an SRT file, shifted
// back to be relative to the trimmed export clip (0-based) and scaled
// by speed — used when burning captions into the final export via
// ffmpeg's subtitles filter, which sees the ALREADY speed-adjusted
// timeline (setpts runs before the subtitles filter in the chain).
export function segmentsToSRT(segments, clipSourceIn, speed = 1) {
  return segments
    .map((seg, i) => {
      const start = Math.max(0, (seg.start - clipSourceIn) / speed);
      const end = Math.max(0, (seg.end - clipSourceIn) / speed);
      return `${i + 1}\n${toSRTTime(start)} --> ${toSRTTime(end)}\n${seg.text}\n`;
    })
    .join('\n');
}

function toSRTTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds - Math.floor(seconds)) * 1000);
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}
