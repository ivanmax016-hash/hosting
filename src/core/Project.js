import { Timeline } from './Timeline.js';
import { projectStore, mediaStore } from '../utils/storage.js';
import { bus } from './EventBus.js';

const ACTIVE_KEY = 'nyra:activeProjectId';

export class Project {
  constructor(id, name = 'Untitled Project') {
    this.id = id;
    this.name = name;
    this.timeline = new Timeline();
    this.mediaRefs = []; // [{ id, name, duration, type }]
    this.thumbnailDataUrl = null;
    this._urlCache = new Map(); // sourceId -> object URL, so we only ever
    // create one blob URL per media item, whether it just got dropped in
    // this session or is being restored from IndexedDB after a reload.
  }

  async addMedia(file) {
    const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await mediaStore.put(id, file, { name: file.name, type: file.type });
    const ref = { id, name: file.name, type: file.type };
    this.mediaRefs.push(ref);
    // Cache the URL immediately using the File we already have in hand —
    // avoids an unnecessary IndexedDB round-trip right after writing it.
    this._urlCache.set(id, URL.createObjectURL(file));
    bus.emit('project:mediaAdded', ref);
    return ref;
  }

  // For media that didn't come from a file input — e.g. an AI-generated
  // thumbnail or voiceover clip. Same storage path as addMedia, just
  // accepting a Blob + explicit name/type instead of a File.
  async addGeneratedMedia(blob, name, type) {
    const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await mediaStore.put(id, blob, { name, type });
    const ref = { id, name, type };
    this.mediaRefs.push(ref);
    this._urlCache.set(id, URL.createObjectURL(blob));
    bus.emit('project:mediaAdded', ref);
    return ref;
  }

  // Resolves any clip's source to a playable blob URL, regardless of
  // whether it was just imported (cached) or is being reloaded from a
  // previous session (fetched from IndexedDB). This is THE single path
  // the preview player should use to load a clip — nothing else should
  // call URL.createObjectURL directly.
  async getMediaUrl(sourceId) {
    if (this._urlCache.has(sourceId)) return this._urlCache.get(sourceId);
    const record = await mediaStore.get(sourceId);
    if (!record) throw new Error(`Media not found for id ${sourceId} (it may have been cleared from browser storage)`);
    const url = URL.createObjectURL(record.blob);
    this._urlCache.set(sourceId, url);
    return url;
  }

  // Grabs a snapshot of whatever's currently drawn on the preview canvas
  // to use as this project's card thumbnail on the Home screen. Silent
  // no-op on failure — a missing thumbnail just falls back to a
  // placeholder card, never worth breaking a save over.
  captureThumbnail(canvasEl) {
    try {
      if (canvasEl && canvasEl.width > 0 && canvasEl.height > 0) {
        this.thumbnailDataUrl = canvasEl.toDataURL('image/jpeg', 0.6);
      }
    } catch (err) {
      console.warn('Thumbnail capture skipped:', err.message);
    }
  }

  async save() {
    await projectStore.save({
      id: this.id,
      name: this.name,
      timeline: this.timeline.toJSON(),
      mediaRefs: this.mediaRefs,
      thumbnailDataUrl: this.thumbnailDataUrl,
    });
    localStorage.setItem(ACTIVE_KEY, this.id);
    bus.emit('project:saved', this.id);
  }

  static async load(id) {
    const data = await projectStore.load(id);
    if (!data) return null;
    const project = new Project(data.id, data.name);
    project.timeline = Timeline.fromJSON(data.timeline);
    project.mediaRefs = data.mediaRefs || [];
    project.thumbnailDataUrl = data.thumbnailDataUrl || null;
    return project;
  }

  static createNew(name) {
    const id = `proj_${Date.now()}`;
    return new Project(id, name);
  }

  // The "active project" is whichever one the editor should resume into
  // on page load. Set on every save, and explicitly cleared when the
  // user navigates back to the Home screen.
  static getActiveId() {
    return localStorage.getItem(ACTIVE_KEY);
  }

  static setActiveId(id) {
    localStorage.setItem(ACTIVE_KEY, id);
  }

  static clearActive() {
    localStorage.removeItem(ACTIVE_KEY);
  }
}
