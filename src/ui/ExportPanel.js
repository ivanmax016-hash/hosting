import { exportTimeline, RESOLUTIONS } from '../engine/Exporter.js';

export class ExportPanel {
  constructor({ timeline, project }) {
    this.timeline = timeline;
    this.project = project;
    this.overlay = document.getElementById('export-overlay');
    this.grid = document.getElementById('resolution-grid');
    this.progressTrack = document.getElementById('export-progress-track');
    this.progressFill = document.getElementById('export-progress-fill');
    this.statusEl = document.getElementById('export-status');
    this.startBtn = document.getElementById('btn-export-start');
    this.cancelBtn = document.getElementById('btn-export-cancel');
    this.downloadLink = document.getElementById('export-download-link');
    this.openBtn = document.getElementById('btn-export');

    this.selectedHeight = 720;
    this._exporting = false;

    this._buildResolutionButtons();
    this._bindEvents();
  }

  _buildResolutionButtons() {
    this.grid.innerHTML = '';
    for (const res of RESOLUTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'resolution-btn';
      btn.textContent = res.label;
      if (res.height === this.selectedHeight) btn.classList.add('is-active');
      btn.addEventListener('click', () => {
        this.selectedHeight = res.height;
        this.grid.querySelectorAll('.resolution-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
      });
      this.grid.appendChild(btn);
    }
  }

  _bindEvents() {
    this.openBtn.addEventListener('click', () => this.open());
    this.cancelBtn.addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
    this.startBtn.addEventListener('click', () => this._startExport());
  }

  open() {
    this.overlay.hidden = false;
    this._resetUI();
  }

  close() {
    if (this._exporting) return; // don't let the modal close mid-export
    this.overlay.hidden = true;
  }

  _resetUI() {
    this.progressTrack.hidden = true;
    this.progressFill.style.width = '0%';
    this.statusEl.textContent = '';
    this.statusEl.classList.remove('is-error');
    this.downloadLink.style.display = 'none';
    this.startBtn.disabled = false;
    this.startBtn.textContent = 'Start Export';
  }

  async _startExport() {
    this._exporting = true;
    this.startBtn.disabled = true;
    this.downloadLink.style.display = 'none';
    this.progressTrack.hidden = false;
    this.progressFill.style.width = '0%';
    this.statusEl.classList.remove('is-error');

    try {
      const blob = await exportTimeline(this.timeline, this.project, {
        height: this.selectedHeight,
        onProgress: (p) => {
          this.progressFill.style.width = `${Math.round(p * 100)}%`;
        },
        onStatus: (msg) => {
          this.statusEl.textContent = msg;
        },
      });

      const url = URL.createObjectURL(blob);
      const safeName = (this.project.name || 'nyra-export').replace(/[^\w\-]+/g, '_');
      this.downloadLink.href = url;
      this.downloadLink.download = `${safeName}.mp4`;
      this.downloadLink.style.display = 'block';
      this.statusEl.textContent = `Done — ${(blob.size / (1024 * 1024)).toFixed(1)} MB`;
      this.startBtn.textContent = 'Export Again';
    } catch (err) {
      console.error('Export failed:', err);
      this.statusEl.textContent = `Export failed: ${err.message}`;
      this.statusEl.classList.add('is-error');
    } finally {
      this._exporting = false;
      this.startBtn.disabled = false;
    }
  }
}
