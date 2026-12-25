import { Note } from 'tonal';
import type { Bend, BendTuning, Track } from '../types/music';
import { createRng } from './humanizer';

type Interpolation = 'line' | 'arc' | 'step';
export interface BendShape {
  readonly id: string;
  readonly label: string;
  readonly kind: Interpolation;
  /** x runs 0..1 over one cycle, y runs -1..1 of the depth. */
  readonly points: readonly (readonly [number, number])[];
}

const evenly = (ys: number[]): [number, number][] =>
  ys.map((y, i) => [i / (ys.length - 1), y]);
const shape = (
  id: string,
  label: string,
  kind: Interpolation,
  points: BendShape['points'],
): BendShape => ({ id, label, kind, points });

export const BEND_SHAPES: readonly BendShape[] = [
  shape('flat', 'Flat', 'line', evenly([0, 0])),
  shape('rise', 'Rise', 'line', evenly([0, 1])),
  shape('rise-hold', 'Rise and hold', 'line', [[0, 0], [0.45, 1], [1, 1]]),
  shape('scoop', 'Scoop up to pitch', 'line', [[0, -1], [0.3, 0], [1, 0]]),
  shape('fall', 'Fall', 'line', evenly([0, -1])),
  shape('fall-hold', 'Fall and hold', 'line', [[0, 0], [0.45, -1], [1, -1]]),
  shape('drop-in', 'Drop down to pitch', 'line', [[0, 1], [0.3, 0], [1, 0]]),
  shape('saw-up', 'Ramp up', 'line', evenly([-1, 1])),
  shape('saw-down', 'Ramp down', 'line', evenly([1, -1])),
  shape('sine', 'Sine', 'arc', evenly([0, 1, 0, -1, 0])),
  shape('swell', 'Sine, half depth', 'arc', evenly([0, 0.5, 0, -0.5, 0])),
  shape('arch', 'Arch', 'arc', evenly([0, 1, 0])),
  shape('dip', 'Dip', 'arc', evenly([0, -1, 0])),
  shape('vibrato', 'Vibrato', 'arc', evenly([0, 0.4, 0, -0.4, 0, 0.4, 0, -0.4, 0, 0.4, 0, -0.4, 0])),
  shape('late-vibrato', 'Late vibrato', 'arc', evenly([0, 0, 0, 0, 0, 0.2, 0, -0.35, 0, 0.5, 0, -0.5, 0])),
  shape('square', 'Square', 'step', [[0, 1], [0.5, -1], [1, 0]]),
  shape('trill', 'Trill', 'step', [[0, 1], [0.25, 0], [0.5, 1], [0.75, 0], [1, 0]]),
  shape('gate', 'Alternate steps', 'step', [[0, 0], [0.25, 0.5], [0.5, 0], [0.75, -0.5], [1, 0]]),
  shape('stairs-up', 'Stairs up', 'step', [[0, 0], [0.25, 0.33], [0.5, 0.67], [0.75, 1], [1, 1]]),
  shape('stairs-down', 'Stairs down', 'step', [[0, 0], [0.25, -0.33], [0.5, -0.67], [0.75, -1], [1, -1]]),
  shape('spike', 'Spike and fall', 'line', [[0, 0], [0.12, 1], [1, 0]]),
  shape('wobble-out', 'Wobble, fading', 'arc', evenly([0, 1, 0, -0.7, 0, 0.4, 0, -0.2, 0])),
  shape('wobble-in', 'Wobble, growing', 'arc', evenly([0, 0.2, 0, -0.4, 0, 0.7, 0, -1, 0])),
  shape('tape-stop', 'Tape stop', 'arc', [[0, 0], [0.6, 0], [1, -1]]),
  shape('peak-dip', 'Peak then dip', 'line', evenly([0, 1, 0, -1, 0])),
  shape('dip-peak', 'Dip then peak', 'line', evenly([0, -1, 0, 1, 0])),
  shape('worn-tape', 'Worn tape', 'line', [[0, 0], [0.12, 0.4], [0.3, -0.5], [0.45, 0.2], [0.62, -0.9], [0.8, 0.35], [1, 0]]),
];

export const BEND_LENGTHS: readonly { beats: number; label: string }[] = [
  { beats: 0.25, label: '1/16' },
  { beats: 0.5, label: '1/8' },
  { beats: 1, label: '1/4' },
  { beats: 2, label: '1/2' },
  { beats: 4, label: '1 bar' },
  { beats: 8, label: '2 bars' },
  { beats: 16, label: '4 bars' },
  { beats: 32, label: '8 bars' },
  { beats: 64, label: '16 bars' },
];
export const MAX_BEND_DEPTH = 12;

export const DEFAULT_GLIDE = 0.12;
export const defaultBend: Bend = {
  enabled: false,
  mode: 'global',
  shape: 'sine',
  lengthBeats: 4,
  cycles: 1,
  depth: 1,
  chance: 1,
  random: 0,
  tuning: 'key',
  glide: DEFAULT_GLIDE,
};

export const bendTuning = (bend: Bend): BendTuning => bend.tuning ?? 'key';
/** Tape is one machine for the whole band, so it always runs as a single curve. */
export const bendMode = (bend: Bend) =>
  bendTuning(bend) === 'tape' ? 'global' : bend.mode;
/** Largest useful depth: scale steps in key, semitones otherwise. */
export const maxDepth = (tuning: BendTuning) =>
  ({ key: 7, tape: 3, free: MAX_BEND_DEPTH })[tuning];

/** Share of the drawn height that sounds when a curve in key is too small for a step. */
const VIBRATO = 0.4;

export interface BendRecipe {
  readonly name: string;
  readonly hint: string;
  readonly bend: Bend;
}
const recipe = (name: string, hint: string, bend: Partial<Bend>): BendRecipe => ({
  name,
  hint,
  bend: { ...defaultBend, enabled: true, tuning: 'key', glide: DEFAULT_GLIDE, ...bend },
});
export const BEND_RECIPES: readonly BendRecipe[] = [
  recipe('Slide in', 'Each chord slides up into place from the scale step below', {
    mode: 'retrigger',
    shape: 'scoop',
    lengthBeats: 1,
  }),
  recipe('Drop in', 'Each chord settles down from the scale step above', {
    mode: 'retrigger',
    shape: 'drop-in',
    lengthBeats: 1,
    glide: 0.16,
  }),
  recipe('Dream voices', 'Upper notes wander to free notes of the key and return', {
    mode: 'mpe',
    shape: 'arch',
    lengthBeats: 4,
    chance: 0.75,
    glide: 0.28,
  }),
  recipe('Fall away', 'Long chords sink one scale step at the end', {
    mode: 'retrigger',
    shape: 'tape-stop',
    lengthBeats: 4,
    glide: 0.35,
  }),
  recipe('Float', 'Chords, bass and melody sway together, very slowly', {
    tuning: 'tape',
    lengthBeats: 8,
    depth: 0.15,
  }),
  recipe('Worn cassette', 'The whole band wavers like an old tape', {
    tuning: 'tape',
    shape: 'worn-tape',
    depth: 0.2,
    random: 0.4,
  }),
];

export const getBendShape = (id: string) =>
  BEND_SHAPES.find((s) => s.id === id) ?? BEND_SHAPES[0];

export function bendPoints(bend: Bend): [number, number][] {
  const { points } = getBendShape(bend.shape);
  return points.map(([x, y], i) => [x, bend.heights?.[i] ?? y]);
}

/** Height of one point after Random and Chance; stable for the same seed, pass and point. */
export function pointHeight(bend: Bend, y: number, seed: number, cycle: number, index: number) {
  if (!bend.random && bend.chance >= 1) return y;
  const rng = createRng(seed + cycle * 7919 + index * 104729);
  if (rng() >= bend.chance) return 0;
  return y * (1 - bend.random * rng());
}

/** Bend in units of depth at a position counted in beats from the start of the curve. */
export function bendAt(
  bend: Bend,
  beat: number,
  seed: number,
  points = bendPoints(bend),
): number {
  const shape = getBendShape(bend.shape);
  // One-shot modes rest on the last point; Global keeps running over the whole phrase.
  const pass =
    bend.mode === 'global'
      ? beat / bend.lengthBeats
      : Math.min(1 - 1e-9, beat / bend.lengthBeats);
  const position = Math.max(0, pass) * bend.cycles;
  const cycle = Math.floor(position);
  const x = position - cycle;
  let i = 0;
  while (i < points.length - 2 && x >= points[i + 1][0]) i++;
  const from = pointHeight(bend, points[i][1], seed, cycle, i);
  if (shape.kind === 'step') return from;
  const to = pointHeight(bend, points[i + 1][1], seed, cycle, i + 1);
  const t = (x - points[i][0]) / (points[i + 1][0] - points[i][0]);
  if (shape.kind === 'line') return from + (to - from) * t;
  // Quarter waves: leave the centre line fast and settle on the peak.
  return Math.abs(to) >= Math.abs(from)
    ? from + (to - from) * Math.sin((t * Math.PI) / 2)
    : to + (from - to) * Math.cos((t * Math.PI) / 2);
}

export interface BendNote {
  /** Position of the note in the song, for the Global mode. */
  readonly startBeat: number;
  readonly durationBeats: number;
  readonly voice: number;
  readonly seed: number;
}

const MAX_SAMPLES = 4096;

/** Enough samples to draw the shortest segment of the shape, however fast it repeats. */
function samplesPerBeat(bend: Bend, points: readonly [number, number][]) {
  const shortest = Math.min(
    ...points.slice(1).map(([x], i) => x - points[i][0]),
  );
  const perCycle = Math.max(32, 8 / shortest);
  return Math.max(60, (perCycle * bend.cycles) / bend.lengthBeats);
}

/** Samples the bend of a note in semitones, evenly from start to end. `depth` may follow a lane, by beat within the note. */
export function sampleBend(
  bend: Bend,
  note: BendNote,
  depth: number | ((beat: number) => number) = bend.depth,
): Float32Array<ArrayBuffer> | null {
  if (!bend.enabled || (typeof depth === 'number' && depth <= 0)) return null;
  const points = bendPoints(bend);
  const depthAt = typeof depth === 'number' ? () => depth : depth;
  const count = Math.max(
    2,
    Math.min(
      MAX_SAMPLES,
      Math.ceil(note.durationBeats * samplesPerBeat(bend, points)) + 1,
    ),
  );
  const { mode } = bend;
  const seed =
    mode === 'global'
      ? note.seed
      : note.seed + Math.round(note.startBeat * 4) * 31 + (mode === 'mpe' ? note.voice * 6151 : 0);
  // MPE voices also start staggered, so a chord spreads even with Random at zero.
  const offset =
    mode === 'global'
      ? note.startBeat
      : mode === 'mpe'
        ? (note.voice * bend.lengthBeats) / bend.cycles / 12
        : 0;
  return Float32Array.from(
    { length: count },
    (_, i) => {
      const beat = (i / (count - 1)) * note.durationBeats;
      return bendAt(bend, offset + beat, seed, points) * depthAt(beat);
    },
  );
}

const scaleOf = (key: string) => {
  const [tonic, mode] = key.split(' ');
  const root = Note.chroma(tonic) ?? 0;
  return (mode === 'Minor' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map(
    (step) => (root + step) % 12,
  );
};

/** Semitones from a note to the one `steps` places away in the scale. */
export function scaleOffset(midi: number, steps: number, scale: readonly number[]) {
  const direction = Math.sign(steps);
  let at = midi;
  for (let left = Math.abs(steps); left > 0; ) {
    at += direction;
    if (scale.includes(((at % 12) + 12) % 12)) left--;
  }
  return at - midi;
}

/**
 * Turns a curve measured in steps into notes that are held and joined by short glides.
 * Following the curve itself would leave the chord between two notes most of the time.
 */
function holdAndGlide(
  steps: Float32Array,
  glide: number,
  offsetOf: (step: number) => number,
) {
  const targets = Array.from(steps, (v) => offsetOf(Math.round(v)));
  const out = new Float32Array(steps.length);
  let from = targets[0];
  let start = -Infinity;
  let length = 1;
  for (let i = 0; i < out.length; i++) {
    if (i && targets[i] !== targets[i - 1]) {
      let next = i + 1;
      while (next < targets.length && targets[next] === targets[i]) next++;
      from = out[i - 1];
      start = i;
      // Always arrive, and stay a while, before the next move.
      length = Math.max(1, Math.min(glide, (next - i) * 0.6));
    }
    const t = Math.min(1, (i - start) / length);
    out[i] = from + (targets[i] - from) * (0.5 - 0.5 * Math.cos(Math.PI * t));
  }
  return out;
}

export interface BendContext {
  readonly track: Track;
  readonly midi: number;
  /** All chord notes struck together with this one. */
  readonly chord: readonly number[];
  readonly voice: number;
  readonly songBeat: number;
  readonly sectionBeat: number;
  readonly durationBeats: number;
  readonly key: string;
  readonly bpm: number;
  readonly seed: number;
  /** Depth lane, by beat within the note. */
  readonly depth?: (beat: number) => number;
}

/** The bend a note really plays, in semitones. Sound, preview and MIDI all use this one. */
export function noteBend(
  bend: Bend,
  c: BendContext,
): Float32Array<ArrayBuffer> | null {
  const tuning = bendTuning(bend);
  if (c.track === 'drums' || (c.track !== 'chords' && tuning !== 'tape')) return null;
  const mode = bendMode(bend);
  const limit = maxDepth(tuning);
  const { depth } = c;
  const curve = sampleBend(
    { ...bend, mode },
    {
      startBeat: mode === 'global' ? c.songBeat : c.sectionBeat,
      durationBeats: c.durationBeats,
      voice: tuning === 'tape' ? 0 : c.voice,
      seed: c.seed,
    },
    depth ? (beat) => Math.min(limit, depth(beat)) : Math.min(limit, bend.depth),
  );
  if (!curve || tuning !== 'key') return curve;

  // A curve too small to reach a neighbour becomes a gentle vibrato around the note.
  if (!curve.some((v) => Math.abs(v) >= 0.5)) return curve.map((v) => v * VIBRATO);
  const scale = scaleOf(c.key);
  const others = c.chord.filter((midi) => midi !== c.midi);
  const offsetOf = (step: number) => {
    if (mode !== 'mpe') return scaleOffset(c.midi, step, scale);
    // Voices move alone here: the lowest one anchors the chord, and the rest only go
    // where they neither double another note nor rub against it at a semitone.
    if (c.midi === Math.min(...c.chord)) return 0;
    for (let n = step; n; n -= Math.sign(n)) {
      const offset = scaleOffset(c.midi, n, scale);
      if (others.every((midi) => Math.abs(midi - c.midi - offset) > 1)) return offset;
    }
    return 0;
  };
  const perBeat = (curve.length - 1) / c.durationBeats;
  const glide = ((bend.glide ?? DEFAULT_GLIDE) * c.bpm * perBeat) / 60;
  return holdAndGlide(curve, glide, offsetOf) as Float32Array<ArrayBuffer>;
}

/** Heights to draw over one length of the curve, in units of depth. */
export function drawnBend(bend: Bend, seed: number, bpm: number): number[] {
  const raw = sampleBend(
    { ...bend, enabled: true, mode: bendMode(bend) },
    { startBeat: 0, durationBeats: bend.lengthBeats, voice: 0, seed },
    1,
  )!;
  // The next pass starts where this one ends; draw the end of this one instead.
  const curve = raw.slice(0, -1);
  if (bendTuning(bend) !== 'key' || bend.depth <= 0) return [...curve];
  const steps = curve.map((v) => v * bend.depth);
  if (!steps.some((v) => Math.abs(v) >= 0.5))
    return Array.from(curve, (v) => v * VIBRATO);
  const perBeat = curve.length / bend.lengthBeats;
  const glide = ((bend.glide ?? DEFAULT_GLIDE) * bpm * perBeat) / 60;
  return Array.from(holdAndGlide(steps, glide, (n) => n), (v) => v / bend.depth);
}
