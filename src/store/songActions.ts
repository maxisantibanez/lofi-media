import {
  MAX_BLOCKS,
  MAX_SECTIONS,
  arrangeSong,
  pickContent,
  placeBlocks,
} from '../engine/song';
import type {
  AutomationPoint,
  Song,
  SongBlock,
  Track,
} from '../types/music';
import { withoutHistory } from './history';
import { useLabStore, type LabState } from './useLabStore';

const { getState, setState } = useLabStore;

const freshId = (prefix: string, items: readonly { id: string }[]) => {
  let n = items.length + 1;
  while (items.some((item) => item.id === `${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
};

const insertAt = <T>(items: readonly T[], at: number, item: T): T[] => [
  ...items.slice(0, at),
  item,
  ...items.slice(at),
];

const updateSong = (change: (song: Song, state: LabState) => Partial<Song>) =>
  setState((s) => ({ song: { ...s.song, ...change(s.song, s) } }));

const updateBlock = (
  id: string,
  change: (block: SongBlock) => Partial<SongBlock>,
) =>
  updateSong((song) => ({
    blocks: song.blocks.map((b) => (b.id === id ? { ...b, ...change(b) } : b)),
  }));

/** Stores the live section back in the song and brings another one to the editors. */
function activate(s: LabState, song: Song, id: string): Partial<LabState> {
  if (id === song.activeId) return { song };
  const content = song.sections.find((section) => section.id === id)!.content!;
  return {
    ...content,
    // The instrument belongs to the project's synth, not to the section.
    melody: { ...content.melody, instrument: s.melody.instrument },
    song: {
      ...song,
      activeId: id,
      sections: song.sections.map((section) =>
        section.id === id
          ? { id, name: section.name }
          : section.id === song.activeId
            ? { ...section, content: pickContent(s) }
            : section,
      ),
    },
    selectedSlotId: content.slots[0].id,
    activeSlotIndex: -1,
    activePadBank: 0,
  };
}

export function selectBlock(id: string) {
  const block = getState().song.blocks.find((b) => b.id === id);
  if (!block) return;
  withoutHistory(() =>
    setState((s) => ({
      ...activate(s, s.song, block.sectionId),
      selectedBlockId: id,
    })),
  );
}

export function toggleBlockTrack(id: string, track: Track) {
  updateBlock(id, ({ muted }) => ({
    muted: muted.includes(track)
      ? muted.filter((t) => t !== track)
      : [...muted, track],
  }));
}

export const toggleBlockFill = (id: string) =>
  updateBlock(id, ({ fill }) => ({ fill: !fill }));

export const renameSection = (id: string, name: string) =>
  updateSong((song) => ({
    sections: song.sections.map((s) =>
      s.id === id ? { ...s, name: name.trim().slice(0, 24) || s.name } : s,
    ),
  }));

/** Repeats a block right after itself, with its mutes and automation. */
export function duplicateBlock(id: string) {
  setState((s) => {
    const { blocks } = s.song;
    const index = blocks.findIndex((b) => b.id === id);
    if (index < 0 || blocks.length >= MAX_BLOCKS) return s;
    const copy = { ...blocks[index], id: freshId('block', blocks) };
    return {
      song: { ...s.song, blocks: insertAt(blocks, index + 1, copy) },
      selectedBlockId: copy.id,
    };
  });
}

export function removeBlock(id: string) {
  setState((s) => {
    const { blocks } = s.song;
    const index = blocks.findIndex((b) => b.id === id);
    if (index < 0 || blocks.length < 2) return s;
    const rest = blocks.filter((b) => b.id !== id);
    const next = rest[Math.min(index, rest.length - 1)];
    const song = { ...s.song, blocks: rest };
    return { ...activate(s, song, next.sectionId), selectedBlockId: next.id };
  });
}

export const moveBlock = (id: string, to: number) =>
  updateSong(({ blocks }) => {
    const from = blocks.findIndex((b) => b.id === id);
    const target = Math.max(0, Math.min(blocks.length - 1, to));
    if (from < 0 || from === target) return {};
    const rest = blocks.filter((b) => b.id !== id);
    return { blocks: insertAt(rest, target, blocks[from]) };
  });

export function placeSection(sectionId: string) {
  setState((s) => {
    const { blocks } = s.song;
    if (blocks.length >= MAX_BLOCKS) return s;
    const at = blocks.findIndex((b) => b.id === s.selectedBlockId) + 1;
    const block: SongBlock = {
      id: freshId('block', blocks),
      sectionId,
      muted: [],
      fill: false,
      automation: {},
    };
    const song = { ...s.song, blocks: insertAt(blocks, at, block) };
    return { ...activate(s, song, sectionId), selectedBlockId: block.id };
  });
}

/** Copies the edited section into an independent one, in place of the selected block. */
export function makeVariation() {
  setState((s) => {
    const { activeId, blocks, sections } = s.song;
    if (sections.length >= MAX_SECTIONS) return s;
    const id = freshId('section', sections);
    const source = sections.find((section) => section.id === activeId)!;
    const base = source.name.replace(/ \d+$/, '').slice(0, 21);
    let n = 2;
    while (sections.some((section) => section.name === `${base} ${n}`)) n++;
    const song = {
      ...s.song,
      sections: [
        ...sections,
        { id, name: `${base} ${n}`, content: pickContent(s) },
      ],
      blocks: blocks.map((b) =>
        b.id === s.selectedBlockId ? { ...b, sectionId: id } : b,
      ),
    };
    return activate(s, song, id);
  });
}

/** Deletes a section that no block uses. */
export const removeSection = (id: string) =>
  updateSong((song) =>
    id === song.activeId || song.blocks.some((b) => b.sectionId === id)
      ? {}
      : { sections: song.sections.filter((s) => s.id !== id) },
  );

export function buildSong() {
  setState((s) => {
    const verse = pickContent(s);
    const song = arrangeSong(verse);
    return {
      song,
      selectedBlockId: song.blocks.find((b) => b.sectionId === song.activeId)!.id,
      cursorBeat: 0,
      loop: { ...s.loop, start: 0, end: 0 },
      playMode: 'song',
    };
  });
}

/** Writes a whole lane, given in song beats, back into the blocks it runs over. */
export function setLane(key: string, points: readonly AutomationPoint[]) {
  setState((s) => ({
    song: {
      ...s.song,
      blocks: placeBlocks(s).map(({ block, start, beats }) => {
        const inside = points
          .filter((p) => p.beat >= start && p.beat < start + beats)
          .map((p) => ({ beat: p.beat - start, value: p.value }))
          .sort((a, b) => a.beat - b.beat);
        const { [key]: _old, ...others } = block.automation;
        return {
          ...block,
          automation: inside.length ? { ...others, [key]: inside } : others,
        };
      }),
    },
  }));
}
