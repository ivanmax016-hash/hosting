// IndexedDB wrapper. localStorage caps at ~5-10MB — nowhere near enough
// for video blobs — so all binary media + project state lives here instead.
// localStorage is reserved for tiny settings only (see Project.js).

const DB_NAME = 'nyra-studio';
const DB_VERSION = 1;
const STORE_MEDIA = 'media';     // raw video/audio blobs
const STORE_PROJECTS = 'projects'; // project JSON (tracks, clips, edits)

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(storeName, mode) {
  const db = await openDB();
  return db.transaction(storeName, mode).objectStore(storeName);
}

export const mediaStore = {
  async put(id, blob, meta = {}) {
    const store = await tx(STORE_MEDIA, 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.put({ id, blob, ...meta, createdAt: Date.now() });
      req.onsuccess = () => resolve(id);
      req.onerror = () => reject(req.error);
    });
  },
  async get(id) {
    const store = await tx(STORE_MEDIA, 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },
  async delete(id) {
    const store = await tx(STORE_MEDIA, 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  },
  async all() {
    const store = await tx(STORE_MEDIA, 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
};

export const projectStore = {
  async save(project) {
    const store = await tx(STORE_PROJECTS, 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.put({ ...project, updatedAt: Date.now() });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  },
  async load(id) {
    const store = await tx(STORE_PROJECTS, 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },
  async list() {
    const store = await tx(STORE_PROJECTS, 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async delete(id) {
    const store = await tx(STORE_PROJECTS, 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  },
};
