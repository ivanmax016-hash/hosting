import { bus } from './EventBus.js';

// Every clip carries its own independent set of edits. Defaults are all
// "no-op" values so an untouched clip behaves exactly as before.
export function defaultEffects() {
  return {
    speed: 1,            // 0.25x–4x playback rate
    reversed: false,
    volume: 1,           // 0–2 (100% = 1); values above 1 are a true boost in export,
                          // but preview is capped at 1 since <video> can't exceed native volume
    muted: false,
    rotation: 0,          // 0 / 90 / 180 / 270
    flipH: false,
    flipV: false,
    scaleX: 1,            // independent X/Y stretch, 0.5–2
    scaleY: 1,
    brightness: 1,        // 0–2, 1 = unchanged
    contrast: 1,
    saturation: 1,
    grayscale: false,
    sepia: false,
    blur: 0,               // px, 0–10
    vignette: false,
    fadeInSec: 0,          // video fade from black
    fadeOutSec: 0,
    audioFadeInSec: 0,
    audioFadeOutSec: 0,
  };
}

// A Clip is a reference to a slice of a source media file placed on a track.
// sourceId points to a media blob stored in IndexedDB (see storage.js).
let clipCounter = 0;
export function createClip({ sourceId, sourceIn, sourceOut, trackIndex, start, name, effects, captions }) {
  return {
    id: `clip_${Date.now()}_${clipCounter++}`,
    sourceId,
    sourceIn,     // in-point within the source media (seconds)
    sourceOut,    // out-point within the source media (seconds)
    trackIndex,   // which track row it sits on
    start,        // start position on the overall timeline (seconds)
    name: name || 'Clip',
    effects: { ...defaultEffects(), ...(effects || {}) },
    captions: captions || null, // [{start, end, text}] in SOURCE-relative seconds, from AI Captions
    // Raw source span, unaffected by speed.
    get sourceDuration() { return this.sourceOut - this.sourceIn; },
    // How much space this clip actually occupies on the timeline —
    // speed changes this (2x speed = half the on-timeline duration).
    get duration() { return this.sourceDuration / (this.effects.speed || 1); },
  };
}

export class Timeline {
  constructor() {
    this.tracks = [
      { id: 'track_video_1', type: 'video', clips: [] },
      { id: 'track_audio_1', type: 'audio', clips: [] },
    ];
    this.playhead = 0; // seconds
    this.selectedClipId = null;
  }

  get duration() {
    let max = 0;
    for (const track of this.tracks) {
      for (const clip of track.clips) {
        max = Math.max(max, clip.start + clip.duration);
      }
    }
    return max;
  }

  addClip(trackIndex, clip) {
    clip.trackIndex = trackIndex;
    this.tracks[trackIndex].clips.push(clip);
    this.tracks[trackIndex].clips.sort((a, b) => a.start - b.start);
    bus.emit('timeline:changed', this);
  }

  removeClip(clipId) {
    for (const track of this.tracks) {
      track.clips = track.clips.filter((c) => c.id !== clipId);
    }
    if (this.selectedClipId === clipId) this.selectedClipId = null;
    bus.emit('timeline:changed', this);
  }

  duplicateClip(clipId) {
    const clip = this.getClipById(clipId);
    if (!clip) return null;
    const copy = createClip({
      sourceId: clip.sourceId,
      sourceIn: clip.sourceIn,
      sourceOut: clip.sourceOut,
      trackIndex: clip.trackIndex,
      start: clip.start + clip.duration, // place right after the original
      name: clip.name,
      effects: { ...clip.effects },
      captions: clip.captions ? clip.captions.map((c) => ({ ...c })) : null,
    });
    this.tracks[clip.trackIndex].clips.push(copy);
    this.tracks[clip.trackIndex].clips.sort((a, b) => a.start - b.start);
    bus.emit('timeline:changed', this);
    return copy;
  }

  splitClip(clipId, atTime) {
    for (const track of this.tracks) {
      const idx = track.clips.findIndex((c) => c.id === clipId);
      if (idx === -1) continue;
      const clip = track.clips[idx];
      if (atTime <= clip.start || atTime >= clip.start + clip.duration) return;

      // atTime is in TIMELINE (speed-adjusted) seconds — convert the
      // offset into SOURCE seconds before touching sourceIn/sourceOut.
      const timelineOffset = atTime - clip.start;
      const sourceOffset = timelineOffset * clip.effects.speed;
      const splitPoint = clip.sourceIn + sourceOffset;

      const left = createClip({
        sourceId: clip.sourceId,
        sourceIn: clip.sourceIn,
        sourceOut: splitPoint,
        trackIndex: clip.trackIndex,
        start: clip.start,
        name: clip.name,
        effects: { ...clip.effects },
      });
      const right = createClip({
        sourceId: clip.sourceId,
        sourceIn: splitPoint,
        sourceOut: clip.sourceOut,
        trackIndex: clip.trackIndex,
        start: atTime,
        name: clip.name,
        effects: { ...clip.effects },
      });
      track.clips.splice(idx, 1, left, right);
      bus.emit('timeline:changed', this);
      return [left, right];
    }
  }

  getClipById(clipId) {
    for (const track of this.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) return clip;
    }
    return null;
  }

  getFirstClip() {
    let earliest = null;
    for (const track of this.tracks) {
      for (const clip of track.clips) {
        if (!earliest || clip.start < earliest.start) earliest = clip;
      }
    }
    return earliest;
  }

  selectClip(clipId) {
    this.selectedClipId = clipId;
    bus.emit('timeline:selection', clipId);
  }

  setPlayhead(seconds) {
    this.playhead = Math.max(0, seconds);
    bus.emit('timeline:playhead', this.playhead);
  }

  toJSON() {
    return {
      tracks: this.tracks.map((t) => ({
        id: t.id,
        type: t.type,
        clips: t.clips.map(({ id, sourceId, sourceIn, sourceOut, trackIndex, start, name, effects, captions }) => ({
          id, sourceId, sourceIn, sourceOut, trackIndex, start, name, effects, captions,
        })),
      })),
    };
  }

  static fromJSON(data) {
    const timeline = new Timeline();
    timeline.tracks = data.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => createClip(c)),
    }));
    return timeline;
  }
}
