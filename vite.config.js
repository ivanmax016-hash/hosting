import { defineConfig } from 'vite';

// COOP/COEP headers are required in dev AND prod for SharedArrayBuffer,
// which ffmpeg.wasm's multi-threaded core needs. Without these, ffmpeg.wasm
// silently falls back to single-thread (slow) or fails to load entirely.
export default defineConfig({
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  build: {
    target: 'esnext',
  },
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
});
