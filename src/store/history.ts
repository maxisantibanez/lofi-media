import { create } from 'zustand';
import { sectionBeats, sectionContent } from '../engine/song';
import type { SerializedLabState } from '../types/music';
import { bendScopeOf, useLabStore, type LabState } from './useLabStore';

const KEYS = [
  'slots',
  'customChordNotes',
  'melody',
  'drums',
  'drumKit',
  'bassStyle',
  'bend',
  'song',
  'mix',
  'masterMix',
  'fxRack',
  'fx',
  'synths',
  'bpm',
  'key',
  'voiceLeading',
  'humanize',
  'activePresetId',
] as const satisfies readonly (keyof SerializedLabState)[];
type Snapshot = Pick<LabState, (typeof KEYS)[number]>;

const LIMIT = 100;
/** Moves of the same knob or fader within this time are one step. */
const MERGE_MS = 300;
/** Pause that separates two edits while typing a chord symbol. */
const TYPING_MS = 1000;

export const useHistory = create(() => ({ canUndo: false, canRedo: false }));

let past: Snapshot[] = [];
let future: Snapshot[] = [];
let gesture = { paths: new Set<string>(), time: 0 };
let paused = false;

const snapshot = (state: LabState) =>
  Object.fromEntries(KEYS.map((key) => [key, state[key]])) as Snapshot;
const publish = () =>
  useHistory.setState({ canUndo: !!past.length, canRedo: !!future.length });

/** Lists the values that differ, by path. Returns whether all of them are plain numbers. */
function collectChanges(
  a: unknown,
  b: unknown,
  path: string,
  out: Set<string>,
): boolean {
  if (Object.is(a, b)) return true;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const from = a as Record<string, unknown>;
    const to = b as Record<string, unknown>;
    let numeric = true;
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)]))
      if (!collectChanges(from[key], to[key], `${path}.${key}`, out))
        numeric = false;
    return numeric;
  }
  out.add(path);
  return typeof a === 'number' && typeof b === 'number';
}

// Arrangement and note edits arrive one at a time, never as a stream.
const DISCRETE = /^(song|customChordNotes|melody\.notes)(\.|$)/;
const TYPED = /^(slots\.\d+\.symbol|activePresetId)$/;
const SHARED_BEND = /^song\.sections\.\d+\.content\.bend/;
const belongs = (path: string, gesturePaths: ReadonlySet<string>) =>
  gesturePaths.has(path) ||
  // The first move of a bend point creates the whole list of heights.
  (path.startsWith('bend.heights.') && gesturePaths.has('bend.heights'));

useLabStore.subscribe((state, previous) => {
  if (paused) return;
  const changed = new Set<string>();
  let numeric = true;
  for (const key of KEYS)
    if (!collectChanges(previous[key], state[key], key, changed))
      numeric = false;
  if (!changed.size) return;
  const time = Date.now();
  // A bend shared by the whole song changes in every section at once.
  // Copying it to the other sections, without moving it, stays an edit of the song.
  const shared = state.bend !== previous.bend;
  const paths = [
    ...new Set(
      [...changed].map((p) => (shared ? p.replace(SHARED_BEND, 'bend') : p)),
    ),
  ];
  const discrete = paths.some((path) => DISCRETE.test(path));
  const typing = paths.every((path) => TYPED.test(path));
  // One knob can move several values, such as a macro, and some of them stop at their limits.
  const continues =
    (numeric || typing) &&
    !discrete &&
    past.length > 0 &&
    time - gesture.time <= (typing ? TYPING_MS : MERGE_MS) &&
    paths.some((path) => belongs(path, gesture.paths));
  if (!continues) past = [...past.slice(1 - LIMIT), snapshot(previous)];
  // Bend moves and typed symbols start with a change that is not a number.
  const opens =
    !discrete &&
    (numeric ||
      typing || paths.every((path) => path.startsWith('bend.')));
  gesture = {
    paths: new Set([
      ...(continues ? gesture.paths : []),
      ...(opens ? paths : []),
    ]),
    time,
  };
  future = [];
  publish();
});

/** Runs a change that is navigation rather than an edit. */
export function withoutHistory(change: () => void) {
  paused = true;
  try {
    change();
  } finally {
    paused = false;
  }
}

/** Playback positions are not undone, but they have to stay inside the restored song. */
function clampPosition(target: Snapshot, { cursorBeat, loop }: LabState) {
  const total = target.song.blocks.reduce(
    (sum, b) => sum + sectionBeats(sectionContent(target, b.sectionId)),
    0,
  );
  const end = Math.min(loop.end, total);
  return {
    cursorBeat: cursorBeat < total ? cursorBeat : Math.max(0, total - 1),
    loop: loop.start < end ? { ...loop, end } : { ...loop, start: 0, end: 0 },
  };
}

function restore(target: Snapshot) {
  withoutHistory(() =>
    useLabStore.setState((s) => ({
      ...target,
      ...clampPosition(target, s),
      bendScope: s.bendScope === 'song' ? bendScopeOf(target) : s.bendScope,
      selectedSlotId: target.slots.some((slot) => slot.id === s.selectedSlotId)
        ? s.selectedSlotId
        : target.slots[0].id,
      activePadBank: target.slots.length > 8 ? s.activePadBank : 0,
      selectedBlockId: target.song.blocks.some(
        (b) => b.id === s.selectedBlockId && b.sectionId === target.song.activeId,
      )
        ? s.selectedBlockId
        : (
            target.song.blocks.find(
              (b) => b.sectionId === target.song.activeId,
            ) ?? target.song.blocks[0]
          ).id,
    })),
  );
  gesture = { paths: new Set(), time: 0 };
  publish();
}

export function undo() {
  const target = past.pop();
  if (!target) return;
  future.push(snapshot(useLabStore.getState()));
  restore(target);
}

export function redo() {
  const target = future.pop();
  if (!target) return;
  past.push(snapshot(useLabStore.getState()));
  restore(target);
}

export function clearHistory() {
  past = [];
  future = [];
  gesture = { paths: new Set(), time: 0 };
  publish();
}
