import { bus } from '../core/EventBus.js';
import { formatTimecode } from '../utils/time.js';

// MVP preview: plays the active clip's source video into a hidden <video>
// element and draws each frame to canvas via requestAnimationFrame.
// Multi-clip compositing (transitions, overlays, text) moves into
// engine/Renderer.js once ffmpeg.wasm + real compositing is wired in —
// this keeps the render loop framework-free and swap-in-ready.
export class PreviewPlayer {
  constructor({ timeline }) {
    this.timeline = timeline;
    this.canvas = document.getElementById('preview-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.emptyLabel = document.getElementById('preview-empty');
    this.captionEl = document.getElementById('caption-overlay');

    this.videoEl = document.createElement('video');
    this.videoEl.muted = false;
    this.videoEl.style.display = 'none';
    document.body.appendChild(this.videoEl);

    this.playBtn = document.getElementById('btn-play');
    this.scrubber = document.getElementById('scrubber');
    this.timecodeEl = document.getElementById('timecode');
    this.durationEl = document.getElementById('duration');

    this.isPlaying = false;
    this.activeClip = null;
    this.rafId = null;

    this._bindEvents();
    this._loop();
  }

  loadClip(clip, objectUrl) {
    this.activeClip = clip;
    this.emptyLabel.textContent = 'Loading clip…';
    this.emptyLabel.style.display = 'block';
    if (this.captionEl) this.captionEl.textContent = '';

    this.videoEl.onerror = () => {
      // Fires if the browser can't decode this file (codec/container issue)
      // or the blob is corrupted — without this, the preview just stays
      // blank forever with no indication anything went wrong.
      this.emptyLabel.textContent = 'Couldn\u2019t load this clip (unsupported format or corrupted file)';
      this.emptyLabel.style.display = 'block';
      this.activeClip = null;
    };

    this.videoEl.onloadedmetadata = () => {
      this.videoEl.currentTime = clip.sourceIn;
      this._applyEffectsToElement();
      this._updateDurationLabel();
    };

    this.videoEl.onseeked = () => {
      // First real frame is ready — safe to reveal the canvas now.
      this.emptyLabel.style.display = 'none';
      this._drawFrame();
    };

    this.videoEl.src = objectUrl;
  }

  // Pushes the clip's current effects onto the actual <video> element —
  // things like playbackRate and volume are native element properties,
  // not canvas drawing concerns.
  _applyEffectsToElement() {
    if (!this.activeClip) return;
    const fx = this.activeClip.effects;
    this.videoEl.playbackRate = fx.speed || 1;
    this.videoEl.muted = fx.muted;
    // Native <video> volume only supports 0–1; true boost above 100%
    // only happens at export time via ffmpeg's volume filter.
    this.videoEl.volume = Math.min(Math.max(fx.volume, 0), 1);
  }

  // Call this any time effects change on the currently-loaded clip, so
  // the preview updates immediately without needing to reload the clip.
  refreshEffects() {
    this._applyEffectsToElement();
    this._drawFrame();
  }

  _bindEvents() {
    this.playBtn.addEventListener('click', () => this.togglePlay());

    this.scrubber.addEventListener('input', () => {
      const t = (this.scrubber.value / 1000) * this.timeline.duration;
      this.seek(t);
    });

    bus.on('timeline:changed', () => this._updateDurationLabel());
  }

  togglePlay() {
    if (!this.activeClip) return;
    this.isPlaying = !this.isPlaying;
    this.playBtn.textContent = this.isPlaying ? '❚❚' : '▶';
    if (this.isPlaying) this.videoEl.play();
    else this.videoEl.pause();
  }

  seek(seconds) {
    if (!this.activeClip) return;
    const fx = this.activeClip.effects;
    const clipLocal = Math.max(0, Math.min(seconds, this.activeClip.duration));
    // clipLocal is TIMELINE (speed-adjusted) time — convert to SOURCE
    // time before seeking the actual video element.
    this.videoEl.currentTime = this.activeClip.sourceIn + clipLocal * (fx.speed || 1);
    this.timeline.setPlayhead(seconds);
  }

  _updateDurationLabel() {
    this.durationEl.textContent = formatTimecode(this.timeline.duration || 0);
  }

  _buildFilterString(fx) {
    const parts = [
      `brightness(${fx.brightness})`,
      `contrast(${fx.contrast})`,
      `saturate(${fx.grayscale ? 0 : fx.saturation})`,
    ];
    if (fx.sepia) parts.push('sepia(1)');
    if (fx.blur > 0) parts.push(`blur(${fx.blur}px)`);
    return parts.join(' ');
  }

  _updateCaption() {
    if (!this.captionEl || !this.activeClip) return;
    const captions = this.activeClip.captions;
    if (!captions || captions.length === 0) {
      this.captionEl.textContent = '';
      return;
    }
    const t = this.videoEl.currentTime;
    const active = captions.find((c) => t >= c.start && t <= c.end);
    this.captionEl.textContent = active ? active.text : '';
  }

  _drawFrame() {
    if (!this.activeClip) return;
    const fx = this.activeClip.effects;
    const vw = this.videoEl.videoWidth || this.canvas.width || 1280;
    const vh = this.videoEl.videoHeight || this.canvas.height || 720;
    const rotated = fx.rotation === 90 || fx.rotation === 270;
    const outW = rotated ? vh : vw;
    const outH = rotated ? vw : vh;

    if (this.canvas.width !== outW) this.canvas.width = outW;
    if (this.canvas.height !== outH) this.canvas.height = outH;

    this.canvas.style.filter = this._buildFilterString(fx);

    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, outW, outH);
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((fx.rotation * Math.PI) / 180);
    ctx.scale((fx.flipH ? -1 : 1) * fx.scaleX, (fx.flipV ? -1 : 1) * fx.scaleY);
    ctx.drawImage(this.videoEl, -vw / 2, -vh / 2, vw, vh);
    ctx.restore();

    if (fx.vignette) this._drawVignette(outW, outH);
    this._updateCaption();
  }

  _drawVignette(w, h) {
    const ctx = this.ctx;
    const grad = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.75);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  _loop() {
    if (this.activeClip && !this.videoEl.paused) {
      const fx = this.activeClip.effects;
      this._drawFrame();
      // Convert SOURCE-relative currentTime back to TIMELINE (speed-
      // adjusted) local time for the scrubber/timecode/playhead.
      const localTime = (this.videoEl.currentTime - this.activeClip.sourceIn) / (fx.speed || 1);
      this.timeline.setPlayhead(localTime);
      this.timecodeEl.textContent = formatTimecode(localTime);
      if (this.timeline.duration > 0) {
        this.scrubber.value = Math.round((localTime / this.timeline.duration) * 1000);
      }
    }
    this.rafId = requestAnimationFrame(() => this._loop());
  }
}
