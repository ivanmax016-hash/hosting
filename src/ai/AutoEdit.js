import { detectScenes } from './SceneDetect.js';
import { groqClient } from './GroqClient.js';
import { aiConfig } from './config.js';
import { bus } from '../core/EventBus.js';

// Runs local (offline) scene detection on a clip, splits it at each
// detected cut point, and — only if a Groq key is configured — asks
// Groq to suggest a short label for each resulting scene. The cut
// detection itself never touches the network; Groq is purely optional
// polish on top.
export async function autoEditClip(timeline, project, clip, { onProgress, labelWithGroq = true } = {}) {
  const sourceUrl = await project.getMediaUrl(clip.sourceId);

  const localCuts = await detectScenes(sourceUrl, {
    onProgress: (p) => onProgress?.({ phase: 'detecting', progress: p }),
  });

  // Convert source-relative cut times into absolute timeline positions,
  // and only keep cuts that actually fall inside this clip's trimmed range.
  const absoluteCuts = localCuts
    .filter((t) => t > clip.sourceIn + 0.1 && t < clip.sourceOut - 0.1)
    .map((t) => clip.start + (t - clip.sourceIn));

  if (absoluteCuts.length === 0) {
    return { cutCount: 0, scenes: [] };
  }

  // Repeatedly split the "tail" piece so each cut lands correctly —
  // after splitClip, the right-hand half is what subsequent cuts apply to.
  let currentClipId = clip.id;
  const scenes = [];
  for (const cutTime of absoluteCuts) {
    const result = timeline.splitClip(currentClipId, cutTime);
    if (!result) continue;
    const [left, right] = result;
    scenes.push(left);
    currentClipId = right.id;
  }
  const finalPiece = timeline.getClipById(currentClipId);
  if (finalPiece) scenes.push(finalPiece);

  if (labelWithGroq && aiConfig.hasGroqKey()) {
    for (let i = 0; i < scenes.length; i++) {
      onProgress?.({ phase: 'labeling', progress: i / scenes.length });
      try {
        const label = await groqClient.labelScene({
          clipName: clip.name,
          sceneIndex: i + 1,
          startSec: scenes[i].start,
          durationSec: scenes[i].duration,
        });
        if (label) scenes[i].name = label;
      } catch (err) {
        // Non-fatal — keep the default name if Groq fails or has no key.
        console.warn('Scene labeling skipped:', err.message);
      }
    }
  }

  onProgress?.({ phase: 'done', progress: 1 });
  bus.emit('timeline:changed', timeline);
  return { cutCount: absoluteCuts.length, scenes };
}
