import { Midi } from '@tonejs/midi';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_HUMANIZE, PRESETS } from '../data/presets';
import { extractSerializableState, useLabStore } from '../store/useLabStore';
import type {
  Bend,
  PianoRollNote,
  SerializedLabState,
} from '../types/music';
import { MAX_BEND_DEPTH, defaultBend, sampleBend } from './bend';
import { defaultDrums, patterns } from './drumEngine';
import { defaultMelody } from './melodyEngine';
import { fromSections, type Block, type SectionSong } from './arranger';
import { buildSongMidi, type MidiOptions } from './midiExporter';

/** A state whose song is described as a row of sections. */
const withSections = (
  state: SerializedLabState,
  old: SectionSong,
): SerializedLabState => {
  const { live, song } = fromSections(state, old);
  return { ...state, ...live, song };
};

/** The first preset with a plain groove, so each test turns on only what it checks. */
const lab = (patch: Partial<SerializedLabState> = {}): SerializedLabState => ({
  ...extractSerializableState(useLabStore.getState()),
  slots: PRESETS[0].slots,
  customChordNotes: null,
  melody: defaultMelody,
  drums: defaultDrums,
  bassStyle: 'sustain',
  bend: defaultBend,
  humanize: DEFAULT_HUMANIZE,
  key: 'C Major',
  bpm: 120,
  voiceLeading: true,
  ...patch,
});
const still = {
  ...DEFAULT_HUMANIZE,
  strumMs: 0,
  timingJitterMs: 0,
  swing: 0,
};
const parse = (
  state: SerializedLabState,
  mode: 'section' | 'song' = 'section',
  options?: MidiOptions,
) => new Midi(buildSongMidi(state, mode, options).toArray());
const block = (patch: Partial<Block> = {}): Block => ({
  id: 'block-1',
  sectionId: 'a',
  muted: [],
  fill: false,
  automation: {},
  ...patch,
});
const drawn = (
  startBeat: number,
  durationBeats: number,
  midi = 60,
): PianoRollNote => ({
  id: `${startBeat}:${midi}`,
  midi,
  startBeat,
  durationBeats,
  velocity: 0.7,
  voice: 'chords',
});
const bendOf = (patch: Partial<Bend>): Bend => ({
  ...defaultBend,
  tuning: 'free',
  enabled: true,
  ...patch,
});
const chordTracks = (file: Midi) =>
  file.tracks.filter((t) => t.name.startsWith('Chords'));
/** Semitones that a receiver holds at a tick. */
const heard = (track: Midi['tracks'][number], tick: number) =>
  (track.pitchBends.filter((p) => p.ticks <= tick).at(-1)?.value ?? 0) *
  MAX_BEND_DEPTH;

beforeEach(() => useLabStore.getState().loadPreset('late-night-walk'));

describe('midiExporter', () => {
  it('exports exact sixteenth ticks, durations and velocities for manual chords and melody', () => {
    const slots = PRESETS[0].slots
      .slice(0, 2)
      .map((s, i) => ({ ...s, beats: i ? 0.5 : 3.5 }));
    const plain = parse(lab({ slots, humanize: still }));
    expect(plain.tracks[1].notes[1].ticks).toBe(3.5 * plain.header.ppq);
    const note = {
      id: 'a',
      midi: 63,
      velocity: 0.63,
      startBeat: 3.75,
      durationBeats: 0.25,
    };
    const file = parse(
      lab({
        slots,
        drums: { ...defaultDrums, enabled: true },
        melody: {
          ...defaultMelody,
          enabled: true,
          notes: [
            { ...note, midi: 72 },
            { ...note, id: 'b', midi: 76 },
          ],
        },
        customChordNotes: [note],
        bassNotes: [{ ...note, id: 'b', midi: 42 }],
      }),
    );
    expect(file.tracks.map((t) => t.channel)).toEqual([0, 1, 2, 9]);
    expect(
      file.tracks.slice(0, 3).map((t) => t.notes.map((n) => n.midi)),
    ).toEqual([[63], [42], [72, 76]]);
    for (const n of file.tracks.slice(0, 3).flatMap((t) => t.notes)) {
      expect(n.ticks).toBe(file.header.ppq * 3.75);
      expect(n.durationTicks).toBe(file.header.ppq / 4);
      expect(n.velocity).toBeCloseTo(0.63, 1);
    }
  });

  it('round-trips melody edits and the GM kit with swing and layback on channel 10', () => {
    const file = parse(
      lab({
        melody: {
          ...defaultMelody,
          enabled: true,
          phrases: { 'slot-1': [85, null, null, null, null, null, null, null] },
        },
        drums: {
          ...defaultDrums,
          enabled: true,
          pattern: patterns['Lazy Dilla'],
          drumSwing: 0.4,
          snareLaybackMs: 25,
        },
      }),
    );
    expect(file.tracks.map((t) => t.name)).toEqual([
      'Chords',
      'Bass',
      'Melody',
      'Drums',
    ]);
    expect(file.tracks[2].notes[0].midi).toBe(85);
    const kit = file.tracks[3];
    expect(kit.channel).toBe(9);
    expect(new Set(kit.notes.map((n) => n.midi))).toEqual(
      new Set([36, 37, 38, 42, 46]),
    );
    expect(kit.notes.find((n) => n.midi === 38)?.time).toBeCloseTo(0.525, 3);
    expect(kit.notes.filter((n) => n.midi === 36)[1].time).toBeCloseTo(
      0.425,
      3,
    );
    expect(kit.notes.at(-1)!.time).toBeGreaterThan(7);
  });

  it('exports a Format 1 MIDI with exactly 2 tracks, exact BPM, non-negative times, bounded velocities, and slash bass', () => {
    const preset = PRESETS[0]; // Late Night Walk: Fmaj7 -> C/E -> Am9 -> Em/G at 82 BPM
    const parsed = parse(
      withSections(
        lab({
        bpm: preset.bpm,
        humanize: {
          ...DEFAULT_HUMANIZE,
          timingJitterMs: 20,
          velocityVariance: 0.35,
          seed: 77,
        },
        }),
        // Melody and drums are off, so they get no clips.
        { activeId: 'a', sections: [{ id: 'a', name: 'A' }], blocks: [block()] },
      ),
      'song',
    );
    expect(parsed.tracks.map((t) => t.name)).toEqual(['Chords', 'Bass']);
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

  it('exports 16-pad progressions accurately across all 4 tracks including the final pad melody', () => {
    const parsed = parse(
      lab({
        slots: Array.from({ length: 16 }, (_, i) => ({
          ...PRESETS[0].slots[i % 4],
          id: `slot-${i + 1}`,
        })),
        melody: {
          ...defaultMelody,
          enabled: true,
          phrases: {
            'slot-16': [81, null, null, null, null, null, null, null],
          },
          lockedSlots: ['slot-16'],
        },
        drums: { ...defaultDrums, enabled: true },
      }),
    );
    expect(parsed.tracks).toHaveLength(4);
    expect(parsed.tracks[1].notes).toHaveLength(16);
    // At 120 BPM (0.5s/beat), pad 16 starts at beat 60 -> 30.0s
    const lastMelodyNote = parsed.tracks[2].notes.find(
      (n) => Math.abs(n.time - 30) < 0.05 && n.midi === 81,
    );
    expect(lastMelodyNote).toBeDefined();
    expect(parsed.tracks[3].notes.at(-1)!.time).toBeGreaterThan(31);
  });
});

describe('mixer filter', () => {
  const full = (mix: Partial<SerializedLabState['mix']> = {}) => {
    const state = lab({
      melody: { ...defaultMelody, enabled: true },
      drums: { ...defaultDrums, enabled: true },
    });
    return { ...state, mix: { ...state.mix, ...mix } };
  };
  const strip = { volume: 1, muted: false, pan: 0, solo: false };
  const names = (state: SerializedLabState, options?: MidiOptions) =>
    parse(state, 'section', options).tracks.map((t) => t.name);

  it('leaves out muted tracks and tracks silenced by a solo, only on request', () => {
    const all = ['Chords', 'Bass', 'Melody', 'Drums'];
    const muted = full({ chords: { ...strip, muted: true } });
    expect(names(muted)).toEqual(all);
    expect(names(muted, { audibleOnly: false })).toEqual(all);
    expect(names(muted, { audibleOnly: true })).toEqual(all.slice(1));
    const solo = full({
      bass: { ...strip, solo: true },
      drums: { ...strip, solo: true, muted: true },
    });
    expect(names(solo)).toEqual(all);
    expect(names(solo, { audibleOnly: true })).toEqual(['Bass']);
    expect(names(full(), { audibleOnly: true })).toEqual(all);
  });
});

describe('section markers', () => {
  it('writes only text that a byte-based file can hold', () => {
    const named = ['Café 🎵', 'Señal “ß” — 2', 'Žluťoučký', '🎵', '夜'];
    const file = parse(
      withSections(lab(), {
        activeId: 's0',
        sections: named.map((name, i) => ({
          id: `s${i}`,
          name,
          content: i ? lab() : undefined,
        })),
        blocks: named.map((_, i) =>
          block({ id: `block-${i + 1}`, sectionId: `s${i}` }),
        ),
      }),
      'song',
    );
    expect(
      file.header.meta.filter((m) => m.type === 'marker').map((m) => m.text),
    ).toEqual(['Café', 'Señal "ß" - 2', 'Zlutoucký', 'Part 4', 'Part 5']);
  });
});

describe('bend export', () => {
  const slots = [{ ...PRESETS[0].slots[0], beats: 16 }];
  const drawnState = (notes: PianoRollNote[], bend: Partial<Bend>) =>
    lab({
      slots,
      humanize: still,
      customChordNotes: notes,
      bend: bendOf(bend),
    });

  it('keeps the fastest curves and thins out repeated events', () => {
    const fast = parse(
      drawnState([drawn(0, 1)], { lengthBeats: 0.25, cycles: 4, depth: 2 }),
    ).tracks[0].pitchBends;
    const values = fast.map((p) => p.value * MAX_BEND_DEPTH);
    expect(Math.max(...values)).toBeGreaterThan(1.9);
    expect(Math.min(...values)).toBeLessThan(-1.9);
    const square = parse(
      drawnState([drawn(0, 4)], {
        mode: 'retrigger',
        shape: 'square',
        lengthBeats: 4,
        depth: 2,
      }),
    ).tracks[0].pitchBends;
    expect(square.map((p) => p.value > 0)).toEqual([true, false]);
    for (const list of [fast, square])
      list.slice(1).forEach((p, i) => {
        expect(p.ticks).toBeGreaterThan(list[i].ticks);
        expect(p.value).not.toBe(list[i].value);
      });
  });

  it.each(['global', 'retrigger', 'mpe'] as const)(
    'matches the sampled curve over time in %s',
    (mode) => {
      const bend = bendOf({ mode, lengthBeats: 2, depth: 3 });
      const starts = [0, 1, 5];
      const file = parse(
        drawnState(
          starts.map((s, i) => drawn(s, 2, 60 + i)),
          bend,
        ),
      );
      const { ppq } = file.header;
      starts.forEach((startBeat, i) => {
        const track = chordTracks(file).find((t) =>
          t.notes.some((n) => n.midi === 60 + i),
        )!;
        const curve = sampleBend(bend, {
          startBeat,
          durationBeats: 2,
          voice: 0,
          seed: still.seed,
        })!;
        expect(Math.max(...curve)).toBeGreaterThan(2.9);
        curve.slice(0, -2).forEach((semitones, j) => {
          const beat = startBeat + (j / (curve.length - 1)) * 2;
          const error = heard(track, Math.round(beat * ppq)) - semitones;
          expect(Math.abs(error)).toBeLessThan(0.01);
        });
      });
    },
  );

  it('gives overlapping MPE notes their own channel, whatever their attack', () => {
    const file = parse(
      drawnState([drawn(0, 2, 60), drawn(1, 2, 64), drawn(2, 2, 67)], {
        mode: 'mpe',
      }),
    );
    const byNote = Object.fromEntries(
      chordTracks(file).flatMap((t) => t.notes.map((n) => [n.midi, t.channel])),
    );
    expect(byNote[60]).not.toBe(byNote[64]);
    expect(byNote[64]).not.toBe(byNote[67]);
    // The first channel is free again by then.
    expect(byNote[67]).toBe(byNote[60]);
  });

  it('shares a channel per attack in Retrigger and a single one in Global', () => {
    const notes = [
      drawn(0, 2, 60),
      drawn(0, 3, 64),
      drawn(1, 2, 62),
      drawn(1, 1, 65),
      drawn(4, 1, 67),
    ];
    const groups = (mode: Bend['mode']) =>
      chordTracks(parse(drawnState(notes, { mode }))).map((t) =>
        t.notes.map((n) => n.midi).sort(),
      );
    expect(
      groups('retrigger').map((g) => g.filter((midi) => midi < 67)),
    ).toEqual([
      [60, 64],
      [62, 65],
    ]);
    expect(groups('global')).toEqual([[60, 62, 64, 65, 67]]);
  });

  it('reuses the channel that ends soonest when too many notes overlap', () => {
    const notes = Array.from({ length: 14 }, (_, i) =>
      drawn(i / 4, i === 5 ? 6 : 8, 60 + i),
    );
    const tracks = chordTracks(parse(drawnState(notes, { mode: 'mpe' })));
    const channels = tracks.map((t) => t.channel);
    expect(channels).toHaveLength(13);
    expect(new Set(channels).size).toBe(13);
    for (const reserved of [1, 2, 9]) expect(channels).not.toContain(reserved);
    expect(
      tracks.find((t) => t.notes.length === 2)!.notes.map((n) => n.midi),
    ).toEqual([65, 73]);
  });

  it('recentres a channel before an unbent note and declares every bend range', () => {
    const file = parse(
      withSections(
        lab({ bend: bendOf({ mode: 'mpe', shape: 'rise', depth: 5 }) }),
        {
          activeId: 'a',
          sections: [
            { id: 'a', name: 'Bent' },
            { id: 'b', name: 'Plain', content: lab() },
          ],
          blocks: ['a', 'b', 'a', 'b'].map((sectionId, i) =>
            block({ id: `block-${i + 1}`, sectionId }),
          ),
        },
      ),
      'song',
    );
    const { ppq } = file.header;
    let plain = 0;
    for (const track of chordTracks(file)) {
      for (const n of track.notes)
        if (Math.floor(n.ticks / ppq / 16) % 2) {
          plain++;
          expect(heard(track, n.ticks - 1)).toBe(0);
          expect(heard(track, n.ticks + n.durationTicks - 1)).toBe(0);
        }
      expect(track.pitchBends.length).toBeGreaterThan(0);
      expect(
        [101, 100, 6].map((cc) =>
          Math.round(track.controlChanges[cc][0].value * 127),
        ),
      ).toEqual([0, 0, MAX_BEND_DEPTH]);
    }
    expect(plain).toBeGreaterThan(8);
  });

  it('follows the depth lane while a note is held', () => {
    const file = parse(
      withSections(
        drawnState([drawn(4, 8)], { shape: 'square', lengthBeats: 32 }),
        {
          activeId: 'a',
          sections: [{ id: 'a', name: 'A' }],
          blocks: [
            block({
              automation: {
                'bend:depth': [
                  { beat: 4, value: 0 },
                  { beat: 12, value: 1 },
                ],
              },
            }),
          ],
        },
      ),
      'song',
    );
    const { ppq } = file.header;
    for (const [beat, depth] of [
      [4, 0],
      [6, 3],
      [8, 6],
      [10, 9],
    ])
      expect(heard(file.tracks[0], beat * ppq)).toBeCloseTo(depth, 1);
  });

  it('gives each note its own bend in key, and bass and melody theirs on tape', () => {
    const chord = [drawn(0, 4, 60), drawn(0, 4, 64)];
    const inKey = new Midi(
      buildSongMidi(
        drawnState(chord, { tuning: 'key', shape: 'rise-hold', glide: 0.05 }),
        'section',
      ).toArray(),
    );
    const { ppq } = inKey.header;
    // C goes up to D and E to F: two semitones and one.
    expect(
      chordTracks(inKey)
        .map((t) => [t.notes[0].midi, Math.round(heard(t, 3 * ppq))])
        .sort(),
    ).toEqual([
      [60, 2],
      [64, 1],
    ]);

    const tape = new Midi(
      buildSongMidi(
        {
          ...drawnState(chord, {
          tuning: 'tape',
          shape: 'rise-hold',
          depth: 2,
          }),
          bassNotes: [{ ...drawn(0, 4, 41), id: 'low', voice: 'bass' }],
        },
        'section',
      ).toArray(),
    );
    for (const name of ['Chords', 'Bass'])
      expect(heard(tape.tracks.find((t) => t.name === name)!, 3 * ppq)).toBeCloseTo(2, 1);
  });
});
