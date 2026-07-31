import { bus } from '../core/EventBus.js';

export class ImportPanel {
  constructor({ project }) {
    this.project = project;
    this.dropzone = document.getElementById('import-dropzone');
    this.fileInput = document.getElementById('file-input');
    this.audioFileInput = document.getElementById('file-input-audio');
    this.importBtn = document.getElementById('btn-import');
    this.importAudioBtn = document.getElementById('btn-import-audio');
    this.mediaList = document.getElementById('media-list');

    this._bindEvents();
  }

  _bindEvents() {
    this.importBtn.addEventListener('click', () => this.fileInput.click());
    this.dropzone.addEventListener('click', () => this.fileInput.click());

    this.fileInput.addEventListener('change', (e) => {
      this._handleFiles(e.target.files);
      this.fileInput.value = '';
    });

    this.importAudioBtn.addEventListener('click', () => this.audioFileInput.click());
    this.audioFileInput.addEventListener('change', (e) => {
      this._handleFiles(e.target.files);
      this.audioFileInput.value = '';
    });

    ['dragover', 'dragenter'].forEach((evt) =>
      this.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        this.dropzone.classList.add('drag-active');
      })
    );
    ['dragleave', 'drop'].forEach((evt) =>
      this.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        this.dropzone.classList.remove('drag-active');
      })
    );
    this.dropzone.addEventListener('drop', (e) => {
      this._handleFiles(e.dataTransfer.files);
    });
  }

  _handleFiles(fileList) {
    // Don't await anything here — render feedback for every file
    // instantly, then let each import resolve (or fail) in the background.
    for (const file of fileList) {
      if (!file.type.startsWith('video/') && !file.type.startsWith('audio/')) continue;
      this._importFile(file);
    }
  }

  async _importFile(file) {
    const { item, status, fill } = this._renderPendingItem(file);

    // Hard timeout guard: if the IndexedDB write stalls after the read
    // finishes (rare, but possible on low storage/quota issues), don't
    // leave the item stuck silently forever.
    const hardTimeout = setTimeout(() => {
      status.textContent = 'Taking longer than expected — still saving…';
      status.classList.add('media-status-warn');
    }, 15000);

    try {
      // Real progress, driven by actual bytes read from disk — not a
      // fake timer. FileReader fires genuine progress events for this.
      await this._readWithProgress(file, (pct) => {
        status.textContent = `Importing… ${pct}%`;
        fill.style.width = `${pct}%`;
      });

      status.textContent = 'Saving…';
      fill.style.width = '100%';

      const ref = await this.project.addMedia(file);
      clearTimeout(hardTimeout);
      this._finalizeItem(item, status, fill, ref);
    } catch (err) {
      clearTimeout(hardTimeout);
      console.error('Media import failed:', err);
      status.textContent = 'Import failed: ' + (err?.message || 'unknown error');
      status.classList.add('media-status-error');
      item.classList.add('media-item-error');
      fill.remove();
    }
  }

  // Reads the file purely to get real, byte-accurate progress feedback
  // in the UI. The actual storage step (project.addMedia) still passes
  // the original File through to IndexedDB afterward.
  _readWithProgress(file, onProgress) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = (e) => {
        if (e.lengthComputable) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      reader.onload = () => {
        onProgress(100);
        resolve();
      };
      reader.onerror = () => reject(new Error('Could not read this file'));
      reader.readAsArrayBuffer(file);
    });
  }

  _renderPendingItem(file) {
    const item = document.createElement('div');
    item.className = 'media-item media-item-pending';

    const row = document.createElement('div');
    row.className = 'media-item-row';

    const label = document.createElement('span');
    const displayName = file.name.length > 22 ? file.name.slice(0, 20) + '…' : file.name;
    label.textContent = displayName;
    row.appendChild(label);

    const status = document.createElement('span');
    status.className = 'media-status';
    status.textContent = 'Importing… 0%';
    row.appendChild(status);
    item.appendChild(row);

    const track = document.createElement('div');
    track.className = 'media-progress-track';
    const fill = document.createElement('div');
    fill.className = 'media-progress-fill';
    track.appendChild(fill);
    item.appendChild(track);

    this.mediaList.appendChild(item);
    return { item, status, fill };
  }

  _finalizeItem(item, status, fill, ref) {
    item.classList.remove('media-item-pending');
    item.dataset.mediaId = ref.id;
    item.draggable = true;
    status.remove();
    fill.parentElement?.remove(); // remove the progress track entirely once done

    // Emit ref only — the preview/timeline code resolves the actual
    // playable URL via project.getMediaUrl(ref.id), whether that media
    // was just dropped in or is being reused from a prior session.
    item.addEventListener('click', () => {
      bus.emit('media:addToTimeline', { ref });
    });
  }

  // Called once at startup for every media item that already existed in
  // a restored project — without this, previously imported clips vanish
  // from the sidebar on reload even though their source is still stored
  // and their clips are still sitting on the timeline.
  renderExisting(ref) {
    const item = document.createElement('div');
    item.className = 'media-item';
    item.dataset.mediaId = ref.id;
    item.draggable = true;

    const label = document.createElement('span');
    const displayName = ref.name.length > 22 ? ref.name.slice(0, 20) + '…' : ref.name;
    label.textContent = displayName;
    item.appendChild(label);

    item.addEventListener('click', () => {
      bus.emit('media:addToTimeline', { ref });
    });

    this.mediaList.appendChild(item);
  }
}
