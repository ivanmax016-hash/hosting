import { aiConfig } from './config.js';

// Image generation: still genuinely free and keyless via the classic
// endpoint — Pollinations recommends a "referrer" string here (not a
// key) purely for identification/rate-limit purposes.
//
// Audio generation: Pollinations deprecated the old free openai-audio
// TTS model (the underlying Azure voice deployment was shut down on
// their end) — the old text.pollinations.ai audio endpoint now 404s.
// Audio now lives behind their new gen.pollinations.ai gateway, which
// requires an API key. A free key with a small weekly credit is
// available at https://enter.pollinations.ai — no payment required to
// get started, but it's no longer a zero-signup endpoint like images.

const IMAGE_BASE = 'https://image.pollinations.ai/prompt';
const AUDIO_BASE = 'https://gen.pollinations.ai/audio';

const VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

export const pollinationsClient = {
  voices: VOICES,

  // Returns a direct, usable image URL — can be set straight as an
  // <img src> or fetched separately if you need the raw bytes.
  buildImageUrl(prompt, { width = 1024, height = 576, model = 'flux', seed } = {}) {
    const referrer = aiConfig.getPollinationsReferrer();
    const params = new URLSearchParams({ width, height, model, referrer });
    if (seed !== undefined) params.set('seed', seed);
    return `${IMAGE_BASE}/${encodeURIComponent(prompt)}?${params.toString()}`;
  },

  // Fetches the generated image as a Blob (useful if you want to store
  // it in IndexedDB as a thumbnail rather than just linking the URL).
  async generateThumbnail(prompt, opts = {}) {
    const url = this.buildImageUrl(prompt, opts);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Thumbnail generation failed (${res.status})`);
    return res.blob();
  },

  buildAudioUrl(text, { voice = 'nova' } = {}) {
    const key = aiConfig.getPollinationsKey();
    const params = new URLSearchParams({ voice });
    if (key) params.set('key', key);
    return `${AUDIO_BASE}/${encodeURIComponent(text)}?${params.toString()}`;
  },

  // Fetches generated speech audio as a Blob — ready to store via
  // mediaStore and drop onto an audio track.
  async generateVoiceover(text, opts = {}) {
    if (!aiConfig.hasPollinationsKey()) {
      throw new Error(
        'Pollinations now requires a free API key for audio (image generation still doesn\u2019t). ' +
        'Get one at enter.pollinations.ai and add it in Settings.'
      );
    }
    const url = this.buildAudioUrl(text, opts);
    const res = await fetch(url);
    if (!res.ok) {
      // Surface Pollinations' actual error body instead of guessing —
      // "insufficient pollen" and "invalid key" look identical (401/402)
      // from the outside, but the response body says which one it is.
      const body = await res.text().catch(() => '');
      throw new Error(`Voiceover generation failed (${res.status}): ${body.slice(0, 200) || 'no details returned'}`);
    }
    return res.blob();
  },
};
