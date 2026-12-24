import { Midi } from '@tonejs/midi';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistory, redo, undo, useHistory } from '../store/history';
import {
  buildSong,
  duplicateBlock,
  makeVariation,
  moveBlock,
  removeBlock,
  selectBlock,
  setLane,
  toggleBlockTrack,
} from '../store/songActions';
import {
  deserializeLabState,
  extractSerializableState,
  readLabState,
  serializeLabState,
  useLabStore,
} from '../store/useLabStore';
import { automationAt } from './automation';
import {
  BEND_SHAPES,
  MAX_BEND_DEPTH,
  bendAt,
  defaultBend,
  sampleBend,
} from './bend';
import { defaultDrums, drumHits, patterns } from './drumEngine';
import { buildSongMidi } from './midiExporter';
import { chordNotes } from './roll';
import { compileTimeline, pickContent, placeBlocks, songLanes } from './song';
import { resolveProgression } from './voiceLeading';

const state = () => useLabStore.getState();
const order = () => state().song.blocks.map((b) => b.sectionId);

beforeEach(() => {
  state().loadPreset('late-night-walk');
  clearHistory();
});

describe('song form', () => {
  it('compiles blocks back to back and drops the tracks a block mutes', () => {
    const { ticks } = compileTimeline(state(), 'song');
    expect(ticks).toHaveLength(8 * 4 * 16);
    expect(ticks[16].slotIndex).toBe(1);
    const inBlock = (i: number) => ticks.filter((t) => t.blockIndex === i);
    const plays = (i: number, track: string) =>
      inBlock(i).some((t) => t.notes.some((n) => n.track === track));
    expect(plays(1, 'melody')).toBe(false);
    expect(plays(2, 'melody')).toBe(true);
    toggleBlockTrack('block-3', 'melody');
    const muted = compileTimeline(state(), 'song').ticks;
    expect(
      muted.some(
        (t) => t.blockIndex === 2 && t.notes.some((n) => n.track === 'melody'),
      ),
    ).toBe(false);
  });

  it('follows mixed pad lengths inside a section', () => {
    const [a, b, c] = state().slots;
    useLabStore.setState({
      slots: [
        { ...a, beats: 2 },
        { ...b, beats: 0.5 },
        { ...c, beats: 1.5 },
      ],
    });
    const { ticks } = compileTimeline(state(), 'section');
    expect(ticks.map((t) => t.slotIndex)).toEqual([
      ...Array(8).fill(0),
      ...Array(2).fill(1),
      ...Array(6).fill(2),
    ]);
  });

  it('keeps edits when switching sections and separates variations', () => {
    state().updateSlot('slot-1', { symbol: 'Dm9' });
    selectBlock('block-4');
    expect(state().song.activeId).toBe('chorus');
    expect(state().slots).toHaveLength(5);
    selectBlock('block-3');
    expect(state().slots[0].symbol).toBe('Dm9');
    makeVariation();
    state().updateSlot('slot-1', { symbol: 'Gm7' });
    selectBlock('block-2');
    expect(state().slots[0].symbol).toBe('Dm9');
    expect(state().song.sections.at(-1)?.name).toBe('Verse 2');
  });

  it('moves, repeats and removes blocks together with their automation', () => {
    setLane('vol:drums', [
      { beat: 0, value: 0.2 },
      { beat: 40, value: 0.9 },
    ]);
    moveBlock('block-3', 0);
    expect(songLanes(placeBlocks(state())).get('vol:drums')).toEqual([
      { beat: 8, value: 0.9 },
      { beat: 16, value: 0.2 },
    ]);
    duplicateBlock('block-3');
    expect(songLanes(placeBlocks(state())).get('vol:drums')).toHaveLength(3);
    removeBlock('block-3');
    expect(order()).toHaveLength(8);
    for (const { id } of [...state().song.blocks]) removeBlock(id);
    expect(order()).toHaveLength(1);
  });

  it('round-trips whole songs and opens files from before the arrangement', () => {
    state().setBend({ enabled: true, shape: 'scoop', heights: [-0.5, 0, 0] });
    setLane('fx:master:mix:master-lofi-reverb-2', [{ beat: 3, value: 0.4 }]);
    const snapshot = extractSerializableState(state());
    expect(deserializeLabState(serializeLabState(snapshot))).toEqual(snapshot);
    const { song, bend, bassStyle, ...old } = snapshot;
    const opened = readLabState(old)!;
    expect(opened.song.blocks).toHaveLength(1);
    expect(opened.bassStyle).toBe('sustain');
    for (const broken of [
      { ...song, activeId: 'missing' },
      { ...song, blocks: [] },
      { ...song, blocks: [{ ...song.blocks[0], sectionId: 'missing' }] },
      { ...song, sections: song.sections.map(({ id, name }) => ({ id, name })) },
    ])
      expect(readLabState({ ...snapshot, song: broken })).toBeNull();
  });

  it('undoes and redoes edits, but not moving between sections', () => {
    state().setBpm(100);
    selectBlock('block-4');
    undo();
    expect(state().bpm).toBe(82);
    expect(state().song.activeId).toBe('verse');
    expect(useHistory.getState()).toEqual({ canUndo: false, canRedo: true });
    redo();
    expect(state().bpm).toBe(100);
    buildSong();
    duplicateBlock('block-1');
    undo();
    expect(order()).toHaveLength(8);
  });
});

describe('groove', () => {
  it('writes bass lines from chord tones on the sixteenth grid', () => {
    const chords = resolveProgression(state().slots, true);
    for (const style of ['pulse', 'octaves', 'syncopated', 'walking'] as const) {
      const bass = chordNotes(chords, style).filter((n) => n.voice === 'bass');
      expect(bass.length).toBeGreaterThan(8);
      for (const n of bass) {
        expect(Number.isInteger(n.startBeat * 4)).toBe(true);
        expect(Number.isInteger(n.durationBeats * 4)).toBe(true);
      }
    }
  });

  it('varies the drums per bar, repeats them exactly and fills on demand', () => {
    const drums = {
      ...defaultDrums,
      pattern: patterns['Boom Bap Ghost'],
      variation: 1,
    };
    const bar = (n: number, fill = false) =>
      JSON.stringify(
        Array.from({ length: 16 }, (_, i) =>
          drumHits(drums, i, 82, { bar: n, fill, seed: 5 }),
        ),
      );
    expect(new Set([0, 1, 2, 3].map((n) => bar(n))).size).toBe(4);
    expect(bar(2)).toBe(bar(2));
    expect(bar(2, true)).not.toBe(bar(2));
    for (const pattern of Object.values(patterns))
      for (const row of Object.values(pattern))
        expect(row).toMatch(/^([0-3]{16}){1,4}$/);
  });
});

describe('block fills', () => {
  const silent = {
    ...defaultDrums,
    enabled: true,
    pattern: Object.fromEntries(
      Object.keys(defaultDrums.pattern).map((c) => [c, '0'.repeat(16)]),
    ) as typeof defaultDrums.pattern,
  };
  /** The second half of a 4/4 bar with a fill. */
  const wholeFill = (bar: number) =>
    Array.from({ length: 8 }, (_, i) =>
      drumHits(silent, 8 + i, 82, { bar, fill: true, seed: 5 }).map((h) => [
        h.channel,
        h.velocity,
      ]),
    );
  /** What one block plays per sixteenth over an empty pattern, so only fills sound. */
  const played = (lengths: number[], target: number) => {
    const [slot] = state().slots;
    const content = (beats: number) => ({
      ...pickContent(state()),
      slots: [{ ...slot, beats }],
      drums: silent,
      customChordNotes: null,
    });
    const song = {
      activeId: 's0',
      sections: lengths.map((beats, i) => ({
        id: `s${i}`,
        name: `S${i}`,
        content: i ? content(beats) : undefined,
      })),
      blocks: lengths.map((_, i) => ({
        id: `b${i}`,
        sectionId: `s${i}`,
        muted: [],
        fill: i === target,
        automation: {},
      })),
    };
    useLabStore.setState({
      ...content(lengths[0]),
      song,
      humanize: { ...state().humanize, seed: 5 },
    });
    return compileTimeline(state(), 'song').ticks.flatMap((tick, index) =>
      tick.blockIndex === target
        ? [
            drumHits(tick.drums!, tick.step, 82, {
              bar: Math.floor(index / 16),
              fill: tick.fill,
              seed: 5,
            }).map((h) => [h.channel, h.velocity]),
          ]
        : [],
    );
  };

  it.each([0.25, 1, 2, 4, 5, 6, 7, 8])(
    'ends the fill with the last sixteenth of a block of %s beats',
    (beats) => {
      const steps = played([beats], 0);
      const size = Math.min(8, beats * 4);
      expect(steps).toHaveLength(beats * 4);
      expect(steps.slice(-size)).toEqual(
        wholeFill(Math.ceil(beats / 4) - 1).slice(-size),
      );
      expect(steps.at(-1)).not.toEqual([]);
      expect(steps.slice(0, -size).every((hits) => !hits.length)).toBe(true);
    },
  );

  it('plays a single fill even when a bar line of the song crosses it', () => {
    const fills = [0, 1, 2, 3].map(wholeFill);
    for (const lead of [1, 2, 3, 5, 6, 7])
      expect(fills).toContainEqual(played([lead, 4], 1).slice(-8));
  });
});

describe('chord bend', () => {
  it('keeps every shape in range and passes through all of its points', () => {
    expect(BEND_SHAPES).toHaveLength(27);
    expect(
      BEND_SHAPES.filter((s) => s.points.every(([, y]) => y === 0)),
    ).toHaveLength(1);
    for (const { id, points } of BEND_SHAPES) {
      const once = { ...defaultBend, shape: id, lengthBeats: 1 };
      for (const [x, y] of points.slice(0, -1))
        expect(bendAt(once, x, 1)).toBeCloseTo(y);
      expect(points[0][0]).toBe(0);
      expect(points.at(-1)![0]).toBe(1);
      for (let i = 0; i <= 32; i++)
        expect(
          Math.abs(bendAt({ ...defaultBend, shape: id }, i / 8, 1)),
        ).toBeLessThanOrEqual(1);
    }
  });

  it('runs on in Global, restarts in Retrigger and splits voices in MPE', () => {
    const bend = { ...defaultBend, enabled: true, depth: 2 };
    const note = { startBeat: 1, durationBeats: 1, voice: 0, seed: 3 };
    const first = (mode: 'global' | 'retrigger' | 'mpe', voice = 0) =>
      sampleBend({ ...bend, mode }, { ...note, voice })![0];
    expect(first('global')).toBeCloseTo(2);
    expect(first('retrigger')).toBeCloseTo(0);
    expect(first('mpe', 2)).not.toBeCloseTo(first('mpe', 1));
    expect(sampleBend({ ...bend, enabled: false }, note)).toBeNull();
    expect(
      sampleBend({ ...bend, chance: 0 }, note)!.every((n) => n === 0),
    ).toBe(true);
  });

  it('exports the bend, its range and the section markers', () => {
    state().setBend({
      enabled: true,
      tuning: 'free',
      shape: 'rise',
      mode: 'retrigger',
      lengthBeats: 4,
      depth: 3,
    });
    const single = new Midi(buildSongMidi(state(), 'section').toArray());
    const chords = single.tracks[0];
    const top = Math.max(...chords.pitchBends.map((p) => p.value));
    expect(top).toBeCloseTo(3 / MAX_BEND_DEPTH, 1);
    expect(Math.round(chords.controlChanges[6][0].value * 127)).toBe(
      MAX_BEND_DEPTH,
    );
    state().setBend({ mode: 'mpe' });
    const song = new Midi(buildSongMidi(state(), 'song').toArray());
    const channels = song.tracks.map((t) => t.channel);
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels).toContain(3);
    expect(
      song.header.meta.filter((m) => m.type === 'marker').map((m) => m.text),
    ).toEqual(placeBlocks(state()).map((b) => b.section.name));
  });
});

it('reads automation lanes between and beyond their points', () => {
  const lane = [
    { beat: 4, value: 0 },
    { beat: 8, value: 1 },
  ];
  expect([0, 4, 6, 8, 20].map((b) => automationAt(lane, b))).toEqual([
    0, 0, 0.5, 1, 1,
  ]);
});
