import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { DEFAULT_HUMANIZE, PRESETS } from '../data/presets';
import { exportMidiBytes } from './midiExporter';
import { resolveProgression } from './voiceLeading';

describe('midiExporter', () => {
  it('exports a Format 1 MIDI with exactly 2 tracks, exact BPM, non-negative times, bounded velocities, and slash bass', () => {
    const preset = PRESETS[0]; // Late Night Walk: Fmaj7 -> C/E -> Am9 -> Em/G at 82 BPM
    const resolved = resolveProgression(preset.slots, true);
    const bytes = exportMidiBytes(resolved, preset.bpm, {
      ...DEFAULT_HUMANIZE,
      timingJitterMs: 20,
      velocityVariance: 0.35,
      seed: 77,
    });

    const parsed = new Midi(bytes);

    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[0].name).toBe('Chords');
    expect(parsed.tracks[1].name).toBe('Bass');

    expect(parsed.header.tempos.length).toBeGreaterThanOrEqual(1);
    expect(Math.round(parsed.header.tempos[0].bpm)).toBe(preset.bpm);

    expect(parsed.tracks[0].notes.length).toBeGreaterThan(0);
    expect(parsed.tracks[1].notes).toHaveLength(preset.slots.length);

    for (const track of parsed.tracks) {
      for (const note of track.notes) {
        expect(note.time).toBeGreaterThanOrEqual(0);
        expect(note.duration).toBeGreaterThan(0);
        expect(note.velocity).toBeGreaterThanOrEqual(0.25);
        expect(note.velocity).toBeLessThanOrEqual(1.0);
      }
    }

    // Slot 2 in Late Night Walk is C/E -> Bass track must contain E2 (MIDI 40)
    const secondBassNote = parsed.tracks[1].notes[1];
    expect(secondBassNote.midi).toBe(40);
    expect(secondBassNote.name).toBe('E2');
  });
});
