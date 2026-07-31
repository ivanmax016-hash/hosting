import { projectStore, mediaStore } from '../utils/storage.js';
import { Project } from '../core/Project.js';

export class HomeScreen {
  constructor() {
    this.container = document.getElementById('home-screen');
    this.appEl = document.getElementById('app');
    this.grid = document.getElementById('project-grid');
    this.newBtn = document.getElementById('btn-new-project');

    this.newBtn.addEventListener('click', () => this._createNew());
  }

  async show() {
    this.container.hidden = false;
    this.appEl.hidden = true;
    await this.render();
  }

  async _createNew() {
    const project = Project.createNew('Untitled Project');
    await project.save(); // also sets it as the active project
    window.location.reload(); // simplest clean handoff into the editor
  }

  async render() {
    const projects = await projectStore.list();
    projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    this.grid.innerHTML = '';

    if (projects.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'home-empty';
      empty.textContent = 'No projects yet — start your first cut above.';
      this.grid.appendChild(empty);
      return;
    }

    for (const p of projects) {
      this.grid.appendChild(this._buildCard(p));
    }
  }

  _buildCard(p) {
    const card = document.createElement('div');
    card.className = 'project-card';

    const thumb = document.createElement('div');
    thumb.className = p.thumbnailDataUrl ? 'project-thumb' : 'project-thumb project-thumb-empty';
    if (p.thumbnailDataUrl) {
      thumb.style.backgroundImage = `url(${p.thumbnailDataUrl})`;
    } else {
      thumb.innerHTML = '<span class="project-thumb-glyph">N</span>';
    }
    card.appendChild(thumb);

    const actions = document.createElement('div');
    actions.className = 'project-card-actions';

    const renameBtn = document.createElement('button');
    renameBtn.className = 'project-action-btn';
    renameBtn.title = 'Rename';
    renameBtn.textContent = '✎';
    renameBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const newName = prompt('Rename project', p.name || 'Untitled Project');
      if (!newName || !newName.trim()) return;
      await projectStore.save({ ...p, name: newName.trim() });
      this.render();
    });
    actions.appendChild(renameBtn);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'project-action-btn project-action-danger';
    deleteBtn.title = 'Delete';
    deleteBtn.textContent = '✕';
    deleteBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = confirm(`Delete "${p.name || 'Untitled Project'}"? This can't be undone.`);
      if (!ok) return;

      for (const ref of p.mediaRefs || []) {
        try { await mediaStore.delete(ref.id); } catch { /* already gone, ignore */ }
      }
      await projectStore.delete(p.id);
      if (Project.getActiveId() === p.id) Project.clearActive();
      this.render();
    });
    actions.appendChild(deleteBtn);

    card.appendChild(actions);

    const info = document.createElement('div');
    info.className = 'project-info';
    const clipCount = (p.timeline?.tracks || []).reduce((sum, t) => sum + (t.clips?.length || 0), 0);
    info.innerHTML = `
      <p class="project-name">${escapeHtml(p.name || 'Untitled Project')}</p>
      <p class="project-meta">${clipCount} clip${clipCount === 1 ? '' : 's'} · ${relativeTime(p.updatedAt)}</p>
    `;
    card.appendChild(info);

    card.addEventListener('click', () => {
      Project.setActiveId(p.id);
      window.location.reload();
    });

    return card;
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function relativeTime(ts) {
  if (!ts) return 'never edited';
  const diffMs = Date.now() - ts;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}
