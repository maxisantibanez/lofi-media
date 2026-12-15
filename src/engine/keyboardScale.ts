import { Note } from 'tonal';

export type KeyboardScaleMode = 'pentatonic' | 'diatonic' | 'blues';

export const MIN_LIVE_MIDI = 48;
export const MAX_LIVE_MIDI = 96;
export const MIN_KEYBOARD_OCTAVE = 3;
export const MAX_KEYBOARD_OCTAVE = 5;

export interface ScaleKeyMapping {
  readonly code: string;
  readonly keycap: string;
  readonly row: 0 | 1 | 2;
  readonly note: string;
  readonly midi: number;
  readonly degree: number;
  readonly isRoot: boolean;
  readonly isGuide: boolean;
}

export interface KeyboardScaleLayout {
  readonly bottomRow: readonly ScaleKeyMapping[];
  readonly middleRow: readonly ScaleKeyMapping[];
  readonly topRow: readonly ScaleKeyMapping[];
  readonly all: readonly ScaleKeyMapping[];
  readonly byCode: ReadonlyMap<string, ScaleKeyMapping>;
}

const BOTTOM_KEYS: ReadonlyArray<{ code: string; keycap: string }> = [
  { code: 'KeyZ', keycap: 'Z' },
  { code: 'KeyX', keycap: 'X' },
  { code: 'KeyC', keycap: 'C' },
  { code: 'KeyV', keycap: 'V' },
  { code: 'KeyB', keycap: 'B' },
  { code: 'KeyN', keycap: 'N' },
  { code: 'KeyM', keycap: 'M' },
  { code: 'Comma', keycap: ',' },
  { code: 'Period', keycap: '.' },
];

const MIDDLE_KEYS: ReadonlyArray<{ code: string; keycap: string }> = [
  { code: 'KeyA', keycap: 'A' },
  { code: 'KeyS', keycap: 'S' },
  { code: 'KeyD', keycap: 'D' },
  { code: 'KeyF', keycap: 'F' },
  { code: 'KeyG', keycap: 'G' },
  { code: 'KeyH', keycap: 'H' },
  { code: 'KeyJ', keycap: 'J' },
  { code: 'KeyK', keycap: 'K' },
  { code: 'KeyL', keycap: 'L' },
];

const TOP_KEYS: ReadonlyArray<{ code: string; keycap: string }> = [
  { code: 'KeyQ', keycap: 'Q' },
  { code: 'KeyW', keycap: 'W' },
  { code: 'KeyE', keycap: 'E' },
  { code: 'KeyR', keycap: 'R' },
  { code: 'KeyT', keycap: 'T' },
  { code: 'KeyY', keycap: 'Y' },
  { code: 'KeyU', keycap: 'U' },
  { code: 'KeyI', keycap: 'I' },
  { code: 'KeyO', keycap: 'O' },
  { code: 'KeyP', keycap: 'P' },
];

export function clampKeyboardOctave(octave: number): number {
  if (!Number.isFinite(octave)) return 4;
  return Math.min(
    MAX_KEYBOARD_OCTAVE,
    Math.max(MIN_KEYBOARD_OCTAVE, Math.round(octave)),
  );
}

function parseKey(key: string): { rootChroma: number; isMinor: boolean } {
  const [tonic = 'C', mode = 'Major'] = key.trim().split(/\s+/);
  const rootChroma = Note.chroma(tonic) ?? 0;
  const isMinor = mode.toLowerCase().startsWith('min');
  return { rootChroma, isMinor };
}

export function getScaleIntervals(
  key: string,
  mode: KeyboardScaleMode,
): readonly number[] {
  const { isMinor } = parseKey(key);
  switch (mode) {
    case 'pentatonic':
      return isMinor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    case 'diatonic':
      return isMinor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    case 'blues':
      return isMinor ? [0, 3, 5, 6, 7, 10] : [0, 2, 3, 4, 7, 9];
  }
}

function foldMidiToLiveRange(rawMidi: number): number {
  let midi = rawMidi;
  while (midi < MIN_LIVE_MIDI) midi += 12;
  while (midi > MAX_LIVE_MIDI) midi -= 12;
  return midi;
}

function mapRow(
  keys: ReadonlyArray<{ code: string; keycap: string }>,
  row: 0 | 1 | 2,
  rowOctave: number,
  rootChroma: number,
  intervals: readonly number[],
): ScaleKeyMapping[] {
  return keys.map(({ code, keycap }, i) => {
    const degreeIdx = i % intervals.length;
    const octaveShift = Math.floor(i / intervals.length);
    const rawMidi =
      (rowOctave + 1 + octaveShift) * 12 + rootChroma + intervals[degreeIdx];
    const midi = foldMidiToLiveRange(rawMidi);
    const degree = degreeIdx + 1;
    return {
      code,
      keycap,
      row,
      note: Note.fromMidi(midi),
      midi,
      degree,
      isRoot: degree === 1,
      isGuide: degree === 1 || degree === 3 || degree === 5,
    };
  });
}

export function getScaleNotes(
  key: string,
  mode: KeyboardScaleMode,
  baseOctave: number,
  count: number,
): ScaleKeyMapping[] {
  const { rootChroma } = parseKey(key);
  const intervals = getScaleIntervals(key, mode);
  const safeBase = clampKeyboardOctave(baseOctave);
  const allPhysical = [...BOTTOM_KEYS, ...MIDDLE_KEYS, ...TOP_KEYS];
  const safeCount = Math.max(0, Math.floor(count));

  const out: ScaleKeyMapping[] = [];
  for (let i = 0; i < safeCount; i++) {
    const physical = allPhysical[i % allPhysical.length];
    const row: 0 | 1 | 2 =
      i < BOTTOM_KEYS.length
        ? 0
        : i < BOTTOM_KEYS.length + MIDDLE_KEYS.length
          ? 1
          : 2;
    const degreeIdx = i % intervals.length;
    const octaveShift = Math.floor(i / intervals.length);
    const rawMidi =
      (safeBase + 1 + octaveShift) * 12 + rootChroma + intervals[degreeIdx];
    const midi = foldMidiToLiveRange(rawMidi);
    const degree = degreeIdx + 1;

    out.push({
      code: physical.code,
      keycap: physical.keycap,
      row,
      note: Note.fromMidi(midi),
      midi,
      degree,
      isRoot: degree === 1,
      isGuide: degree === 1 || degree === 3 || degree === 5,
    });
  }
  return out;
}

export function buildKeyboardScaleMap(
  key: string,
  mode: KeyboardScaleMode,
  baseOctave: number,
): KeyboardScaleLayout {
  const { rootChroma } = parseKey(key);
  const intervals = getScaleIntervals(key, mode);
  const safeBase = clampKeyboardOctave(baseOctave);

  const bottomRow = mapRow(BOTTOM_KEYS, 0, safeBase, rootChroma, intervals);
  const middleRow = mapRow(
    MIDDLE_KEYS,
    1,
    safeBase + 1,
    rootChroma,
    intervals,
  );
  const topRow = mapRow(TOP_KEYS, 2, safeBase + 2, rootChroma, intervals);
  const all = [...bottomRow, ...middleRow, ...topRow];
  const byCode = new Map<string, ScaleKeyMapping>();
  for (const item of all) {
    byCode.set(item.code, item);
  }

  return { bottomRow, middleRow, topRow, all, byCode };
}

/**
 * Tracks active pressed key codes -> original triggered note name so releases
 * always silence the exact note triggered even if octave or scale changes mid-hold.
 */
export class ActiveKeyTracker {
  private held = new Map<string, string>();

  press(code: string, note: string): boolean {
    if (this.held.has(code)) return false;
    this.held.set(code, note);
    return true;
  }

  release(code: string): string | undefined {
    const note = this.held.get(code);
    if (note !== undefined) {
      this.held.delete(code);
    }
    return note;
  }

  releaseAll(): string[] {
    const notes = Array.from(this.held.values());
    this.held.clear();
    return notes;
  }

  getActiveCodes(): string[] {
    return Array.from(this.held.keys());
  }

  get size(): number {
    return this.held.size;
  }
}
