import { Project } from './core/Project.js';
import { createClip } from './core/Timeline.js';
import { bus } from './core/EventBus.js';
import { ImportPanel } from './ui/ImportPanel.js';
import { PreviewPlayer } from './ui/PreviewPlayer.js';
import { TimelineView } from './ui/TimelineView.js';
import { SettingsPanel } from './ui/SettingsPanel.js';
import { InspectorPanel } from './ui/InspectorPanel.js';
import { ExportPanel } from './ui/ExportPanel.js';
import { HomeScreen } from './ui/HomeScreen.js';
import { autoEditClip } from './ai/AutoEdit.js';
import { aiConfig } from './ai/config.js';

async function main() {
  const activeId = Project.getActiveId();

  if (activeId) {
    const project = await Project.load(activeId);
    if (project) {
      document.getElementById('home-screen').hidden = true;
      document.getElementById('app').hidden = false;
      await bootstrapEditor(project);
      return;
    }
    // Pointer was stale (e.g. project got deleted from another tab) —
    // fall through to the Home screen instead of leaving a blank editor.
    Project.clearActive();
  }

  const home = new HomeScreen();
  await home.show();
}

async function bootstrapEditor(project) {
  const timeline = project.timeline;

  const importPanel = new ImportPanel({ project });
  const preview = new PreviewPlayer({ timeline });
  const timelineView = new TimelineView({ timeline });
  const settingsPanel = new SettingsPanel();
  const inspectorPanel = new InspectorPanel({ timeline, project, importPanel, preview });
  const exportPanel = new ExportPanel({ timeline, project });

  // Rehydrate the media pool sidebar for anything restored from a
  // previous session — without this, old clips still exist on the
  // timeline but their source no longer appears as a clickable item.
  for (const ref of project.mediaRefs) {
    importPanel.renderExisting(ref);
  }

  // Back to the project library. Clearing the active pointer means a
  // reload lands on Home instead of snapping straight back into this project.
  document.getElementById('btn-home').addEventListener('click', () => {
    Project.clearActive();
    window.location.reload();
  });

  // Load a clip into the preview by id, resolving its blob URL through
  // the project (works identically for a brand-new drop or a clip
  // restored from IndexedDB after a reload).
  async function loadClipIntoPreview(clipId) {
    const clip = timeline.getClipById(clipId);
    if (!clip) return;
    try {
      const url = await project.getMediaUrl(clip.sourceId);
      preview.loadClip(clip, url);
    } catch (err) {
      console.error('Could not load clip source:', err);
    }
  }

  // Clicking ANY clip already on the timeline should load it into the
  // preview — previously this only happened at the moment a clip was
  // first added, so existing clips looked permanently blank.
  bus.on('timeline:selection', (clipId) => {
    if (clipId) loadClipIntoPreview(clipId);
  });

  // When a media pool item is clicked, append it as a new clip on the
  // timeline, then preview it.
  bus.on('media:addToTimeline', async ({ ref }) => {
    try {
      const url = await project.getMediaUrl(ref.id);
      const isAudio = ref.type?.startsWith('audio/');
      const duration = await getMediaDuration(url, isAudio ? 'audio' : 'video');
      const trackIndex = isAudio ? 1 : 0; // audio always lands on the audio track, not the video track

      const clip = createClip({
        sourceId: ref.id,
        sourceIn: 0,
        sourceOut: duration,
        trackIndex,
        start: timeline.duration, // append after last clip
        name: ref.name,
      });

      timeline.addClip(trackIndex, clip);
      timeline.selectClip(clip.id); // triggers loadClipIntoPreview via the listener above
    } catch (err) {
      console.error('Could not add clip to timeline:', err);
      alert(`Couldn't add "${ref.name}" to the timeline: ${err.message}`);
    }
  });

  // Auto-Edit button: runs local (offline) scene-cut detection on the
  // currently selected clip, splits it at each detected cut, and — if a
  // Groq key is configured — asks Groq to label each resulting scene.
  const autoEditBtn = document.getElementById('btn-autoedit');
  const statusEl = document.getElementById('ai-status');
  autoEditBtn.addEventListener('click', async () => {
    const clip = timeline.getClipById(timeline.selectedClipId);
    if (!clip) {
      alert('Select a clip on the timeline first.');
      return;
    }
    if (clip.trackIndex !== 0) {
      alert('Auto-Edit works on video clips — select one from the video track.');
      return;
    }

    autoEditBtn.disabled = true;
    try {
      const result = await autoEditClip(timeline, project, clip, {
        labelWithGroq: aiConfig.hasGroqKey(),
        onProgress: ({ phase, progress }) => {
          const pct = Math.round(progress * 100);
          statusEl.textContent =
            phase === 'detecting' ? `Detecting scenes… ${pct}%`
            : phase === 'labeling' ? `Labeling scenes… ${pct}%`
            : '';
        },
      });
      statusEl.textContent = result.cutCount > 0
        ? `Found ${result.cutCount} cut${result.cutCount === 1 ? '' : 's'}`
        : 'No clear scene changes detected';
      setTimeout(() => { statusEl.textContent = ''; }, 4000);
    } catch (err) {
      console.error('Auto-Edit failed:', err);
      statusEl.textContent = '';
      alert(`Auto-Edit failed: ${err.message}`);
    } finally {
      autoEditBtn.disabled = false;
    }
  });

  // Autosave on any timeline change (debounced) — also grabs a thumbnail
  // from whatever's currently in the preview so the Home screen has a
  // real snapshot instead of a placeholder.
  let saveTimer = null;
  bus.on('timeline:changed', () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      project.captureThumbnail(preview.canvas);
      project.save();
    }, 800);
  });

  // On startup, if the restored project already has clips, load the
  // earliest one into preview instead of leaving it blank until the
  // user clicks something.
  const firstClip = timeline.getFirstClip();
  if (firstClip) {
    timeline.selectClip(firstClip.id);
  }

  window.__nyra = { project, timeline, preview, timelineView }; // debug hook
}

function getMediaDuration(objectUrl, kind = 'video') {
  return new Promise((resolve, reject) => {
    const el = document.createElement(kind); // 'video' or 'audio'
    const timeout = setTimeout(() => {
      reject(new Error('Timed out reading media metadata — file may be unsupported or corrupted'));
    }, 15000);
    el.onloadedmetadata = () => {
      clearTimeout(timeout);
      resolve(el.duration);
    };
    el.onerror = () => {
      clearTimeout(timeout);
      reject(new Error(`Browser could not read this ${kind} (unsupported format or corrupted file)`));
    };
    el.src = objectUrl;
  });
}

main();
