import { bus } from '../core/EventBus.js';

const TRACK_HEIGHT = 56;
const TRACK_GAP = 4;

// Browsers hard-cap canvas element dimensions (commonly ~32,767px in
// Chromium-based browsers). A long video at a high zoom level can easily
// exceed that — e.g. a 20+ minute clip at 60px/sec needs ~80,000px —
// which causes the canvas to fail to render at all (shows as a broken
// element). We stay comfortably under every browser's limit here.
const MAX_CANVAS_WIDTH = 16000;

export class TimelineView {
  constructor({ timeline }) {
    this.timeline = timeline;
    this.canvas = document.getElementById('timeline-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.container = document.getElementById('timeline-container');
    this.zoomSlider = document.getElementById('timeline-zoom');
    this.splitBtn = document.getElementById('btn-split');
    this.deleteBtn = document.getElementById('btn-delete-clip');

    this.pxPerSecond = Number(this.zoomSlider.value); // raw zoom slider value
    this.scale = this.pxPerSecond; // actual px/sec used for drawing — may be clamped down

    this._bindEvents();
    this._resizeCanvas();
    this.render();

    // Redraw whenever timeline state changes.
    bus.on('timeline:changed', () => { this._resizeCanvas(); this.render(); });
    bus.on('timeline:playhead', () => this.render());
    bus.on('timeline:selection', () => this.render());
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this._resizeCanvas();
      this.render();
    });

    this.zoomSlider.addEventListener('input', () => {
      this.pxPerSecond = Number(this.zoomSlider.value);
      this._resizeCanvas();
      this.render();
    });

    this.canvas.addEventListener('mousedown', (e) => this._handleMouseDown(e));
    // Track on window, not just the canvas — a fast drag can easily
    // move the cursor outside the canvas bounds mid-gesture, and we
    // still want to keep tracking it until mouseup.
    window.addEventListener('mousemove', (e) => this._handleMouseMove(e));
    window.addEventListener('mouseup', (e) => this._handleMouseUp(e));

    this.splitBtn.addEventListener('click', () => {
      if (this.timeline.selectedClipId) {
        this.timeline.splitClip(this.timeline.selectedClipId, this.timeline.playhead);
      }
    });

    this.deleteBtn.addEventListener('click', () => {
      if (this.timeline.selectedClipId) {
        this.timeline.removeClip(this.timeline.selectedClipId);
      }
    });
  }

  _resizeCanvas() {
    const span = this.timeline.duration + 30;
    const naturalWidth = span * this.pxPerSecond;

    if (naturalWidth > MAX_CANVAS_WIDTH) {
      // Auto-scale down so the whole timeline still fits within the
      // safe canvas limit, instead of silently breaking on long videos.
      this.scale = MAX_CANVAS_WIDTH / span;
    } else {
      this.scale = this.pxPerSecond;
    }

    const totalWidth = Math.max(this.container.clientWidth, span * this.scale);
    this.canvas.width = Math.min(totalWidth, MAX_CANVAS_WIDTH);
    this.canvas.height = this.container.clientHeight;
  }

  _clipAt(x, y) {
    const trackIndex = Math.floor(y / (TRACK_HEIGHT + TRACK_GAP));
    const track = this.timeline.tracks[trackIndex];
    if (!track) return null;
    const time = x / this.scale;
    const clip = track.clips.find((c) => time >= c.start && time <= c.start + c.duration);
    return clip || null;
  }

  _handleMouseDown(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const clip = this._clipAt(x, y);

    if (clip) {
      // Don't commit to a drag yet — just remember where we started.
      // A tiny movement threshold in mousemove decides click vs. drag.
      this._drag = {
        clip,
        startMouseX: x,
        origStart: clip.start,
        moved: false,
      };
    } else {
      this.timeline.setPlayhead(x / this.scale);
    }
  }

  _handleMouseMove(e) {
    if (!this._drag) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const deltaX = x - this._drag.startMouseX;

    if (!this._drag.moved && Math.abs(deltaX) < 4) return; // still just a click, not a drag yet
    this._drag.moved = true;
    this.canvas.style.cursor = 'grabbing';

    const newStart = Math.max(0, this._drag.origStart + deltaX / this.scale);
    this._drag.clip.start = newStart;
    this.render(); // live feedback while dragging — no autosave/event spam per frame
  }

  _handleMouseUp() {
    if (!this._drag) return;
    const { clip, moved } = this._drag;
    this.canvas.style.cursor = 'grab';

    if (moved) {
      // Keep each track's clip list ordered by start time now that a
      // clip may have moved past its neighbors.
      const track = this.timeline.tracks[clip.trackIndex];
      track.clips.sort((a, b) => a.start - b.start);
      this.timeline.selectClip(clip.id);
      bus.emit('timeline:changed', this.timeline); // one event for the whole drag, not per-frame
    } else {
      // No real movement — treat as a plain click/select.
      this.timeline.selectClip(clip.id);
    }

    this._drag = null;
  }

  render() {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Background
    ctx.fillStyle = '#101216';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    this.timeline.tracks.forEach((track, trackIndex) => {
      const y = trackIndex * (TRACK_HEIGHT + TRACK_GAP);

      // Track lane background
      ctx.fillStyle = '#16181d';
      ctx.fillRect(0, y, canvas.width, TRACK_HEIGHT);

      track.clips.forEach((clip) => {
        const x = clip.start * this.scale;
        const w = Math.max(2, clip.duration * this.scale);
        const isSelected = clip.id === this.timeline.selectedClipId;

        // Clip body — noticeably lighter than the empty track lane so
        // clips are clearly visible as distinct blocks, not just a
        // subtle shade difference that disappears on most screens.
        ctx.fillStyle = isSelected ? '#4a3d24' : '#2a2e36';
        ctx.fillRect(x, y + 4, w, TRACK_HEIGHT - 8);

        // Top accent strip — extra visual anchor so a clip reads
        // as a "block" even at a glance.
        ctx.fillStyle = isSelected ? '#e6c98a' : '#454b56';
        ctx.fillRect(x, y + 4, w, 3);

        ctx.strokeStyle = isSelected ? '#e6c98a' : '#4a4f59';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.strokeRect(x, y + 4, w, TRACK_HEIGHT - 8);

        ctx.fillStyle = isSelected ? '#f3e6c9' : '#c7cbd3';
        ctx.font = '11px Inter, sans-serif';
        ctx.fillText(clip.name, x + 6, y + 24, Math.max(w - 12, 0));
      });
    });

    // Playhead
    const playheadX = this.timeline.playhead * this.scale;
    ctx.strokeStyle = '#cba765';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, canvas.height);
    ctx.stroke();
  }
}
