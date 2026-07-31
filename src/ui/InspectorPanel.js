import { bus } from '../core/EventBus.js';
import { pollinationsClient } from '../ai/PollinationsClient.js';
import { browserTTS } from '../ai/BrowserTTS.js';
import { aiConfig } from '../ai/config.js';
import { generateCaptionsForClip } from '../ai/Captions.js';
import { createClip, defaultEffects } from '../core/Timeline.js';
import { formatTimecode } from '../utils/time.js';

const RANGE_CONTROLS = [
  { id: 'fx-speed', key: 'speed', min: 0.25, max: 4, step: 0.05, format: (v) => `${v.toFixed(2)}x` },
  { id: 'fx-scalex', key: 'scaleX', min: 0.5, max: 2, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { id: 'fx-scaley', key: 'scaleY', min: 0.5, max: 2, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { id: 'fx-brightness', key: 'brightness', min: 0, max: 2, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { id: 'fx-contrast', key: 'contrast', min: 0, max: 2, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { id: 'fx-saturation', key: 'saturation', min: 0, max: 2, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { id: 'fx-blur', key: 'blur', min: 0, max: 10, step: 0.5, format: (v) => `${v}px` },
  { id: 'fx-fadein', key: 'fadeInSec', min: 0, max: 5, step: 0.1, format: (v) => `${v.toFixed(1)}s` },
  { id: 'fx-fadeout', key: 'fadeOutSec', min: 0, max: 5, step: 0.1, format: (v) => `${v.toFixed(1)}s` },
  { id: 'fx-volume', key: 'volume', min: 0, max: 2, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { id: 'fx-audiofadein', key: 'audioFadeInSec', min: 0, max: 5, step: 0.1, format: (v) => `${v.toFixed(1)}s` },
  { id: 'fx-audiofadeout', key: 'audioFadeOutSec', min: 0, max: 5, step: 0.1, format: (v) => `${v.toFixed(1)}s` },
];

const TOGGLE_CONTROLS = [
  { id: 'fx-reversed', key: 'reversed', label: 'Reverse Playback' },
  { id: 'fx-fliph', key: 'flipH', label: 'Flip Horizontal' },
  { id: 'fx-flipv', key: 'flipV', label: 'Flip Vertical' },
  { id: 'fx-grayscale', key: 'grayscale', label: 'Grayscale' },
  { id: 'fx-sepia', key: 'sepia', label: 'Sepia' },
  { id: 'fx-vignette', key: 'vignette', label: 'Vignette' },
  { id: 'fx-muted', key: 'muted', label: 'Mute Clip Audio' },
];

export class InspectorPanel {
  constructor({ timeline, project, importPanel, preview }) {
    this.timeline = timeline;
    this.project = project;
    this.importPanel = importPanel;
    this.preview = preview;
    this.container = document.getElementById('inspector-content');
    this._updateTimer = null;

    bus.on('timeline:selection', () => this.render());
    bus.on('timeline:changed', () => this.render());
    this.render();
  }

  // Cheap live preview redraw on every input, heavier canvas
  // resize/autosave debounced so dragging a slider doesn't spam either.
  _scheduleTimelineUpdate() {
    clearTimeout(this._updateTimer);
    this._updateTimer = setTimeout(() => {
      bus.emit('timeline:changed', this.timeline);
    }, 200);
  }

  render() {
    const clip = this.timeline.getClipById(this.timeline.selectedClipId);
    if (!clip) {
      this.container.className = 'inspector-empty';
      this.container.innerHTML = '<p>Select a clip to edit</p>';
      return;
    }
    const fx = clip.effects;

    this.container.className = '';
    this.container.innerHTML = `
      <p class="inspector-clip-name">${escapeHtml(clip.name)}</p>
      <p class="inspector-clip-meta">${formatTimecode(clip.duration)} · starts at ${formatTimecode(clip.start)}</p>

      <div class="inspector-section">
        <p class="inspector-section-title">Transform</p>
        ${sliderRow('fx-speed', 'Speed', fx.speed, 0.25, 4, 0.05, (v) => `${v.toFixed(2)}x`)}
        ${toggleRow('fx-reversed', 'Reverse Playback', fx.reversed)}
        <div class="fx-row">
          <div class="fx-row-label"><span>Rotation</span></div>
          <div class="rotation-picker">
            ${[0, 90, 180, 270].map((deg) => `<button type="button" class="rotation-btn${fx.rotation === deg ? ' is-active' : ''}" data-deg="${deg}">${deg}°</button>`).join('')}
          </div>
        </div>
        ${toggleRow('fx-fliph', 'Flip Horizontal', fx.flipH)}
        ${toggleRow('fx-flipv', 'Flip Vertical', fx.flipV)}
        ${sliderRow('fx-scalex', 'Stretch Width', fx.scaleX, 0.5, 2, 0.05, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('fx-scaley', 'Stretch Height', fx.scaleY, 0.5, 2, 0.05, (v) => `${Math.round(v * 100)}%`)}
      </div>

      <div class="inspector-section">
        <p class="inspector-section-title">Color</p>
        ${sliderRow('fx-brightness', 'Brightness', fx.brightness, 0, 2, 0.05, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('fx-contrast', 'Contrast', fx.contrast, 0, 2, 0.05, (v) => `${Math.round(v * 100)}%`)}
        ${sliderRow('fx-saturation', 'Saturation', fx.saturation, 0, 2, 0.05, (v) => `${Math.round(v * 100)}%`)}
        ${toggleRow('fx-grayscale', 'Grayscale', fx.grayscale)}
        ${toggleRow('fx-sepia', 'Sepia', fx.sepia)}
      </div>

      <div class="inspector-section">
        <p class="inspector-section-title">Effects</p>
        ${sliderRow('fx-blur', 'Blur', fx.blur, 0, 10, 0.5, (v) => `${v}px`)}
        ${toggleRow('fx-vignette', 'Vignette', fx.vignette)}
        ${sliderRow('fx-fadein', 'Fade In (video)', fx.fadeInSec, 0, 5, 0.1, (v) => `${v.toFixed(1)}s`)}
        ${sliderRow('fx-fadeout', 'Fade Out (video)', fx.fadeOutSec, 0, 5, 0.1, (v) => `${v.toFixed(1)}s`)}
      </div>

      <div class="inspector-section">
        <p class="inspector-section-title">Audio</p>
        ${sliderRow('fx-volume', 'Volume', fx.volume, 0, 2, 0.05, (v) => `${Math.round(v * 100)}%`)}
        ${toggleRow('fx-muted', 'Mute Clip Audio', fx.muted)}
        ${sliderRow('fx-audiofadein', 'Audio Fade In', fx.audioFadeInSec, 0, 5, 0.1, (v) => `${v.toFixed(1)}s`)}
        ${sliderRow('fx-audiofadeout', 'Audio Fade Out', fx.audioFadeOutSec, 0, 5, 0.1, (v) => `${v.toFixed(1)}s`)}
      </div>

      <div class="inspector-section" id="captions-section">
        <p class="inspector-section-title">AI Captions (Groq Whisper)</p>
        ${aiConfig.hasGroqKey() ? '' : '<p class="inspector-status">Needs a Groq key — add in ⚙ Settings</p>'}
        <p class="inspector-hint">Transcribes this clip's audio and burns timed captions into the preview + export.</p>
        ${clip.captions ? `<p class="inspector-status">${clip.captions.length} caption${clip.captions.length === 1 ? '' : 's'} on this clip</p>` : ''}
        <div class="inspector-btn-row">
          <button class="btn btn-ghost btn-sm" id="btn-gen-captions">${clip.captions ? 'Regenerate' : 'Generate Captions'}</button>
          ${clip.captions ? '<button class="btn btn-ghost btn-sm" id="btn-clear-captions">Clear</button>' : ''}
        </div>
        <p class="inspector-status" id="captions-status"></p>
      </div>

      <div class="inspector-section">
        <div class="inspector-btn-row">
          <button class="btn btn-ghost btn-sm" id="btn-duplicate-clip">⧉ Duplicate</button>
          <button class="btn btn-ghost btn-sm" id="btn-reset-effects">↺ Reset Effects</button>
        </div>
      </div>

      <div class="inspector-section" id="thumb-section">
        <p class="inspector-section-title">AI Thumbnail (Pollinations)</p>
        <input type="text" class="inspector-input" id="thumb-prompt" placeholder="e.g. neon cityscape at night" />
        <button class="btn btn-ghost btn-sm inspector-btn-full" id="btn-gen-thumb">Generate</button>
        <div id="thumb-result"></div>
      </div>

      <div class="inspector-section" id="voice-section">
        <p class="inspector-section-title">AI Voiceover (Pollinations)</p>
        ${aiConfig.hasPollinationsKey() ? '' : '<p class="inspector-status">Needs a free Pollinations key — add in ⚙ Settings</p>'}
        <input type="text" class="inspector-input" id="voice-text" placeholder="Text to speak" />
        <select class="inspector-input" id="voice-select">
          ${pollinationsClient.voices.map((v) => `<option value="${v}">${v}</option>`).join('')}
        </select>
        <button class="btn btn-ghost btn-sm inspector-btn-full" id="btn-gen-voice">Generate & Add to Timeline</button>
        <div id="voice-result"></div>
      </div>

      <div class="inspector-section" id="browser-voice-section">
        <p class="inspector-section-title">Free Voice Preview (Browser, no key)</p>
        <p class="inspector-hint">Plays instantly, $0 cost — but browsers can't save this as a file, so it can't be added to the timeline. Good for previewing a script before committing to a paid generation.</p>
        <select class="inspector-input" id="browser-voice-select">
          <option value="">Loading voices…</option>
        </select>
        <div class="inspector-speed-row">
          <span>Speed</span>
          <input type="range" id="browser-voice-speed" min="0.5" max="2" step="0.1" value="1" />
          <span id="browser-voice-speed-label">1.0x</span>
        </div>
        <div class="inspector-btn-row">
          <button class="btn btn-ghost btn-sm" id="btn-browser-speak">▶ Preview</button>
          <button class="btn btn-ghost btn-sm" id="btn-browser-stop">■ Stop</button>
        </div>
      </div>
    `;

    this._bindEffectsControls(clip);
    this._bindThumbnail(clip);
    this._bindVoiceover();
    this._bindBrowserVoice();
  }

  _bindEffectsControls(clip) {
    RANGE_CONTROLS.forEach(({ id, key, format }) => {
      const input = document.getElementById(id);
      const valEl = document.getElementById(`${id}-val`);
      if (!input) return;
      input.addEventListener('input', () => {
        const val = parseFloat(input.value);
        clip.effects[key] = val;
        if (valEl) valEl.textContent = format(val);
        this.preview?.refreshEffects();
        this._scheduleTimelineUpdate();
      });
    });

    TOGGLE_CONTROLS.forEach(({ id, key }) => {
      const input = document.getElementById(id);
      if (!input) return;
      input.addEventListener('change', () => {
        clip.effects[key] = input.checked;
        this.preview?.refreshEffects();
        this._scheduleTimelineUpdate();
      });
    });

    this.container.querySelectorAll('.rotation-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        clip.effects.rotation = parseInt(btn.dataset.deg, 10);
        this.container.querySelectorAll('.rotation-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.preview?.refreshEffects();
        this._scheduleTimelineUpdate();
      });
    });

    document.getElementById('btn-duplicate-clip').addEventListener('click', () => {
      const copy = this.timeline.duplicateClip(clip.id);
      if (copy) this.timeline.selectClip(copy.id);
    });

    document.getElementById('btn-reset-effects').addEventListener('click', () => {
      clip.effects = defaultEffects();
      bus.emit('timeline:changed', this.timeline);
      this.preview?.refreshEffects();
    });

    document.getElementById('btn-gen-captions').addEventListener('click', () => this._generateCaptions(clip));
    document.getElementById('btn-clear-captions')?.addEventListener('click', () => {
      clip.captions = null;
      bus.emit('timeline:changed', this.timeline);
    });
  }

  async _generateCaptions(clip) {
    const btn = document.getElementById('btn-gen-captions');
    const statusEl = document.getElementById('captions-status');
    btn.disabled = true;
    statusEl.classList.remove('is-error');

    try {
      const segments = await generateCaptionsForClip(clip, this.project, {
        onStatus: (msg) => { statusEl.textContent = msg; },
      });
      clip.captions = segments;
      bus.emit('timeline:changed', this.timeline); // re-renders this panel + persists
    } catch (err) {
      statusEl.textContent = `Failed: ${err.message}`;
      statusEl.classList.add('is-error');
      btn.disabled = false;
    }
  }

  _bindThumbnail(clip) {
    const promptInput = document.getElementById('thumb-prompt');
    const genBtn = document.getElementById('btn-gen-thumb');
    const resultEl = document.getElementById('thumb-result');

    genBtn.addEventListener('click', async () => {
      const prompt = promptInput.value.trim();
      if (!prompt) return;

      genBtn.disabled = true;
      resultEl.innerHTML = '<p class="inspector-status">Generating…</p>';

      try {
        const blob = await pollinationsClient.generateThumbnail(prompt);
        const url = URL.createObjectURL(blob);
        resultEl.innerHTML = `
          <img src="${url}" class="inspector-thumb-preview" alt="Generated thumbnail" />
          <button class="btn btn-ghost btn-sm inspector-btn-full" id="btn-save-thumb">Save to Media Pool</button>
        `;
        document.getElementById('btn-save-thumb').addEventListener('click', async () => {
          const ref = await this.project.addGeneratedMedia(blob, `thumbnail-${Date.now()}.jpg`, 'image/jpeg');
          this.importPanel.renderExisting(ref);
        });
      } catch (err) {
        resultEl.innerHTML = `<p class="inspector-status is-error">${escapeHtml(err.message)}</p>`;
      } finally {
        genBtn.disabled = false;
      }
    });
  }

  _bindVoiceover() {
    const textInput = document.getElementById('voice-text');
    const voiceSelect = document.getElementById('voice-select');
    const genBtn = document.getElementById('btn-gen-voice');
    const resultEl = document.getElementById('voice-result');

    genBtn.addEventListener('click', async () => {
      const text = textInput.value.trim();
      if (!text) return;

      genBtn.disabled = true;
      resultEl.innerHTML = '<p class="inspector-status">Generating…</p>';

      try {
        const blob = await pollinationsClient.generateVoiceover(text, { voice: voiceSelect.value });
        const url = URL.createObjectURL(blob);
        resultEl.innerHTML = `
          <audio controls src="${url}" style="width:100%; margin-top:6px;"></audio>
          <button class="btn btn-ghost btn-sm inspector-btn-full" id="btn-add-voice" style="margin-top:6px;">Add to Timeline</button>
        `;
        document.getElementById('btn-add-voice').addEventListener('click', async () => {
          const ref = await this.project.addGeneratedMedia(blob, `voiceover-${Date.now()}.mp3`, 'audio/mpeg');
          this.importPanel.renderExisting(ref);

          const audioEl = new Audio(url);
          await new Promise((resolve) => {
            audioEl.onloadedmetadata = resolve;
          });

          const clip = createClip({
            sourceId: ref.id,
            sourceIn: 0,
            sourceOut: audioEl.duration,
            trackIndex: 1, // audio track
            start: this.timeline.duration,
            name: ref.name,
          });
          this.timeline.addClip(1, clip);
        });
      } catch (err) {
        resultEl.innerHTML = `<p class="inspector-status is-error">${escapeHtml(err.message)}</p>`;
      } finally {
        genBtn.disabled = false;
      }
    });
  }

  _bindBrowserVoice() {
    const textInput = document.getElementById('voice-text'); // shared with the Pollinations section above
    const voiceSelect = document.getElementById('browser-voice-select');
    const speedSlider = document.getElementById('browser-voice-speed');
    const speedLabel = document.getElementById('browser-voice-speed-label');
    const speakBtn = document.getElementById('btn-browser-speak');
    const stopBtn = document.getElementById('btn-browser-stop');

    speedSlider.addEventListener('input', () => {
      speedLabel.textContent = `${Number(speedSlider.value).toFixed(1)}x`;
    });

    if (!browserTTS.isSupported()) {
      voiceSelect.innerHTML = '<option value="">Not supported in this browser</option>';
      speakBtn.disabled = true;
      stopBtn.disabled = true;
      return;
    }

    browserTTS.onVoicesReady((voices) => {
      if (voices.length === 0) {
        voiceSelect.innerHTML = '<option value="">No system voices found</option>';
        return;
      }
      voiceSelect.innerHTML = voices
        .map((v) => `<option value="${v.voiceURI}">${escapeHtml(v.name)} (${v.lang})</option>`)
        .join('');
    });

    speakBtn.addEventListener('click', () => {
      const text = textInput.value.trim();
      if (!text) return;
      try {
        browserTTS.speak(text, voiceSelect.value, { rate: Number(speedSlider.value) });
      } catch (err) {
        alert(err.message);
      }
    });

    stopBtn.addEventListener('click', () => browserTTS.stop());
  }
}

function sliderRow(id, label, value, min, max, step, format) {
  return `
    <div class="fx-row">
      <div class="fx-row-label"><span>${label}</span><span class="fx-row-value" id="${id}-val">${format(value)}</span></div>
      <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" />
    </div>
  `;
}

function toggleRow(id, label, checked) {
  return `
    <label class="fx-toggle">
      <input type="checkbox" id="${id}" ${checked ? 'checked' : ''} />
      <span>${label}</span>
    </label>
  `;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
