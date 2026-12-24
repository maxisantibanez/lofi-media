import type { Bend } from '../types/music';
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

export const defaultBend: Bend = {
  enabled: false,
  mode: 'global',
  shape: 'sine',
  lengthBeats: 4,
  cycles: 1,
  depth: 1,
  chance: 1,
  random: 0,
};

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
