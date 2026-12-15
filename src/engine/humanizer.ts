import type { HumanizedNoteEvent, HumanizeParams, ResolvedChord } from '../types/music';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Deterministic Mulberry32 PRNG for reproducible humanization across live playback and MIDI export.
 */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeSwingSeconds(startBeat: number, beatSec: number, swing: number): number {
  const clampedSwing = clamp(swing, 0, 1);
  if (Math.abs((startBeat % 1) - 0.5) < 1e-6) {
    return clampedSwing * beatSec * 0.5;
  }
  if (Math.abs((startBeat % 2) - 1) < 1e-6) {
    return clampedSwing * beatSec * 0.15;
  }
  return 0;
}

export function humanizeChord(
  chord: ResolvedChord,
  slotIndex: number,
  bpm: number,
  params: HumanizeParams,
): HumanizedNoteEvent[] {
  if (chord.muted) {
    return [];
  }

  const safeBpm = Math.max(1, bpm);
  const rng = createRng((params.seed | 0) + slotIndex * 7919);
  const beatSec = 60 / safeBpm;
  const swingSec = computeSwingSeconds(chord.startBeat, beatSec, params.swing);
  const baseTimeSec = chord.startBeat * beatSec + swingSec;
  const baseDurSec = Math.max(0.12, chord.durationBeats * beatSec);

  const clampedStrumMs = clamp(params.strumMs, 0, 30);
  const maxJitterMs = Math.max(0, params.timingJitterMs);
  const velVar = clamp(params.velocityVariance, 0, 0.75);

  const pairedNotes = chord.voicingMidis
    .map((midi, idx) => ({
      midi,
      note: chord.voicingNotes[idx] ?? '',
    }))
    .sort((a, b) => a.midi - b.midi);

  const events: HumanizedNoteEvent[] = [];
  const noteCount = pairedNotes.length;

  for (let i = 0; i < noteCount; i++) {
    const item = pairedNotes[i];
    const strumSec = noteCount > 1 ? ((i / (noteCount - 1)) * clampedStrumMs) / 1000 : 0;
    const jitterSec = ((rng() * 2 - 1) * maxJitterMs) / 1000;
    const timeSec = Math.max(0, baseTimeSec + strumSec + jitterSec);
    const offsetSec = Math.max(0, strumSec + jitterSec + swingSec);
    const velocity = clamp(0.72 + (rng() * 2 - 1) * velVar, 0.25, 1.0);
    const durationSec = Math.max(0.08, baseDurSec - strumSec - 0.02);

    events.push({
      midi: item.midi,
      note: item.note,
      timeSec,
      durationSec,
      velocity,
      offsetSec,
      slotIndex,
      slotId: chord.slotId,
      track: 'chords',
    });
  }

  const bassJitterSec = ((rng() * 2 - 1) * maxJitterMs * 0.6) / 1000;
  const bassTimeSec = Math.max(0, baseTimeSec + bassJitterSec);
  const bassOffsetSec = Math.max(0, bassJitterSec + swingSec);
  const bassVelocity = clamp(0.82 + (rng() * 2 - 1) * velVar, 0.25, 1.0);
  const bassDurationSec = Math.max(0.1, baseDurSec - 0.03);

  events.push({
    midi: chord.bassMidi,
    note: chord.bassNote,
    timeSec: bassTimeSec,
    durationSec: bassDurationSec,
    velocity: bassVelocity,
    offsetSec: bassOffsetSec,
    slotIndex,
    slotId: chord.slotId,
    track: 'bass',
  });

  return events;
}

export function humanizeProgression(
  chords: readonly ResolvedChord[],
  bpm: number,
  params: HumanizeParams,
): HumanizedNoteEvent[] {
  const allEvents: HumanizedNoteEvent[] = [];
  for (let i = 0; i < chords.length; i++) {
    const slotEvents = humanizeChord(chords[i], i, bpm, params);
    for (const ev of slotEvents) {
      allEvents.push(ev);
    }
  }
  return allEvents.sort((a, b) => a.timeSec - b.timeSec || a.midi - b.midi);
}
