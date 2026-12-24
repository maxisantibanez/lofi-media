import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PianoRollNote, SerializedLabState } from '../types/music';
import { compileTimeline } from '../engine/song';
import {
  MAX_PROJECT_SIZE,
  encodeProject,
  makeProject,
  parseProject,
  readProjects,
  saveProject,
} from './projects';
import {
  MAX_NOTES,
  SHARE_LIMIT,
  buildShareLink,
  buildShareUrl,
  deserializeLabState,
  extractSerializableState,
  readLabState,
  useLabStore,
} from './useLabStore';

const lab = () => useLabStore.getState();
const notes = (
  count: number,
  id: () => string = () => crypto.randomUUID(),
): PianoRollNote[] =>
  Array.from({ length: count }, (_, i) => ({
    id: id(),
    midi: 36 + (i % 60),
    startBeat: Math.floor(i / 60) / 4,
    durationBeats: 0.25,
    velocity: 0.7123456789,
  }));
const opened = (url: string) =>
  deserializeLabState(new URL(url).searchParams.get('p')!);

beforeEach(() => {
  localStorage.clear();
  lab().loadPreset('late-night-walk');
});

describe('share links', () => {
  /** Random phrases do not compress, so they push the link over the limit. */
  const longPhrases = (): SerializedLabState => {
    const state = extractSerializableState(lab());
    const slots = Array.from({ length: 16 }, (_, i) => ({
      ...state.slots[0],
      id: `slot-${i + 1}`,
    }));
    const phrases = () =>
      Object.fromEntries(
        slots.map((s) => [
          s.id,
          Array.from(
            { length: 32 },
            () => 48 + Math.floor(Math.random() * 49),
          ),
        ]),
      );
    return {
      ...state,
      slots,
      melody: { ...state.melody, phrases: phrases() },
      song: {
        ...state.song,
        sections: Array.from({ length: 16 }, (_, i) => {
          const s = state.song.sections[i];
          const content = state.song.sections.find((x) => x.content)!.content!;
          return s && !s.content
            ? s
            : {
                id: s?.id ?? `extra-${i}`,
                name: s?.name ?? `Extra ${i}`,
                content: {
                  ...content,
                  slots,
                  melody: { ...content.melody, phrases: phrases() },
                },
              };
        }),
      },
    };
  };

  it('links a normal project in full', () => {
    const { url, missing } = buildShareLink(lab());
    expect(missing).toEqual([]);
    expect(opened(url)).toEqual(extractSerializableState(lab()));
  });

  it('names what a reduced link leaves out and keeps the arrangement', () => {
    const state = longPhrases();
    const { url, missing } = buildShareLink(state);
    expect(url.length).toBeLessThanOrEqual(SHARE_LIMIT);
    expect(missing).toEqual(['synth sounds and effects', 'melody phrases']);
    const back = opened(url)!;
    expect(back.song.blocks).toEqual(state.song.blocks);
    expect(back.song.sections.map((s) => s.name)).toEqual(
      state.song.sections.map((s) => s.name),
    );
    expect(() => buildShareUrl(state)).toThrow('too large');
  });

  it('flags a snapshot over the reading limit as reduced', () => {
    const state = extractSerializableState(lab());
    // Very repetitive, so only the size of the JSON is over the limit.
    const [inst] = state.fxRack.master;
    const big = {
      ...state,
      fxRack: {
        ...state.fxRack,
        chords: Array.from({ length: 1500 }, (_, i) => ({
          ...inst,
          id: `x-${i}`,
        })),
      },
    };
    expect(JSON.stringify(big).length).toBeGreaterThan(131072);
    const { url, missing } = buildShareLink(big);
    expect(missing).toEqual(['synth sounds and effects']);
    expect(url).toContain('compact=1');
    expect(opened(url)?.song).toEqual(state.song);
  });

  it('refuses rather than dropping the arrangement', () => {
    lab().setRoll('melody', notes(2300));
    expect(lab().song.blocks.length).toBeGreaterThan(1);
    expect(() => buildShareLink(lab())).toThrow('too large');
  });
});

describe('project files', () => {
  const reopen = (bytes: Uint8Array) =>
    parseProject(new TextDecoder().decode(bytes));
  /** Sixteen sections of sixteen bars, each with both rolls written by hand. */
  const full = (count: number, id?: () => string): SerializedLabState => {
    const state = extractSerializableState(lab());
    const content = {
      slots: Array.from({ length: 16 }, (_, i) => ({
        ...state.slots[0],
        id: `slot-${i + 1}`,
        beats: 16,
      })),
      customChordNotes: notes(count, id),
      melody: { ...state.melody, notes: notes(count, id) },
      drums: state.drums,
      bassStyle: state.bassStyle,
      bend: state.bend,
    };
    return {
      ...state,
      ...content,
      song: {
        activeId: 's0',
        sections: Array.from({ length: 16 }, (_, i) => ({
          id: `s${i}`,
          name: `Part ${i}`,
          ...(i ? { content } : {}),
        })),
        blocks: Array.from({ length: 64 }, (_, i) => ({
          ...state.song.blocks[0],
          id: `b${i}`,
          sectionId: `s${i % 16}`,
        })),
      },
    };
  };

  it('imports the exact bytes it exports with 2300 notes', () => {
    lab().setRoll('melody', notes(2300));
    const project = makeProject(lab(), 'Long take');
    expect(reopen(encodeProject(project))).toEqual(project);
  });

  it('imports the largest project the note limits allow', () => {
    // Ids of the greatest length bring the file near the limit.
    let n = 0;
    const id = () => String(n++).padStart(160, 'x');
    const bytes = encodeProject(makeProject(full(MAX_NOTES, id), 'Größte 音'));
    expect(bytes.length).toBeGreaterThan(MAX_PROJECT_SIZE * 0.9);
    expect(bytes.length).toBeLessThanOrEqual(MAX_PROJECT_SIZE);
    expect(reopen(bytes)?.name).toBe('Größte 音');
  }, 60000);

  it('fails with a clear message instead of writing an unreadable file', () => {
    let n = 0;
    // Two bytes per letter: the limit counts bytes, not characters.
    const longId = () => String(n++).padStart(160, 'é');
    expect(() => makeProject(full(MAX_NOTES, longId), 'Huge')).toThrow(
      'too large',
    );
    lab().setRoll('melody', notes(MAX_NOTES + 1));
    expect(() => makeProject(lab(), 'Busy')).toThrow(`${MAX_NOTES} notes`);
  }, 60000);

  it('accepts a point on every half beat of the longest block', () => {
    const state = full(1);
    const points = Array.from({ length: 512 }, (_, i) => ({
      beat: i / 2,
      value: 0.5,
    }));
    const [first, ...rest] = state.song.blocks;
    const automation = { 'vol:chords': points };
    const project = makeProject(
      {
        ...state,
        song: { ...state.song, blocks: [{ ...first, automation }, ...rest] },
      },
      'Lanes',
    );
    expect(project.state.song.blocks[0].automation).toEqual(automation);
  });

  it('keeps the saved project when the browser storage is full', () => {
    const project = makeProject(lab(), 'Kept');
    saveProject(0, project);
    const spy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
    expect(() => saveProject(0, { ...project, name: 'New' })).toThrow(
      DOMException,
    );
    spy.mockRestore();
    expect(readProjects()[0]?.name).toBe('Kept');
  });
});

describe('cross-field checks', () => {
  it('rejects drum rows of different lengths, live and inside sections', () => {
    const state = extractSerializableState(lab());
    const kick = state.drums.pattern.KICK;
    const drums = {
      ...state.drums,
      pattern: { ...state.drums.pattern, KICK: kick + kick },
    };
    expect(readLabState({ ...state, drums })).toBeNull();
    const sections = state.song.sections.map((s) =>
      s.content ? { ...s, content: { ...s.content, drums } } : s,
    );
    expect(
      readLabState({ ...state, song: { ...state.song, sections } }),
    ).toBeNull();
  });

  it('rejects a key without a tonic, which leaves the melody without pitches', () => {
    const state = extractSerializableState(lab());
    expect(readLabState({ ...state, key: 'H Major' })).toBeNull();
    expect(readLabState({ ...state, key: 'F# Minor' })?.key).toBe('F# Minor');
  });

  it('plays odd but valid files: late notes, unknown locks and chords', () => {
    const state = extractSerializableState(lab());
    const read = readLabState({
      ...state,
      slots: [
        { ...state.slots[0], symbol: '???', beats: 0.25 },
        { ...state.slots[1], symbol: '/', beats: 0.75 },
      ],
      customChordNotes: [
        { ...notes(1)[0], startBeat: 200, durationBeats: 256 },
      ],
      melody: {
        ...state.melody,
        lockedSlots: ['gone', 4, null],
        notes: undefined,
      },
    })!;
    expect(read.melody.lockedSlots).toEqual([]);
    for (const mode of ['section', 'song'] as const) {
      const { ticks } = compileTimeline(read, mode);
      expect(ticks.length).toBeGreaterThan(0);
      for (const { notes } of ticks)
        for (const n of notes)
          expect(Number.isFinite(n.midi) && Number.isFinite(n.offsetSec)).toBe(
            true,
          );
    }
  });
});
