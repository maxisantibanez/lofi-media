import { describe, expect, it } from 'vitest';
import type { Bend } from '../types/music';
import { BEND_SHAPES, bendAt, defaultBend, sampleBend } from './bend';

const on = (patch: Partial<Bend>): Bend => ({
  ...defaultBend,
  enabled: true,
  ...patch,
});
const note = { startBeat: 0, durationBeats: 1, voice: 0, seed: 1 };
const range = (samples: Float32Array) => [
  Math.min(...samples),
  Math.max(...samples),
];

describe('bend sampling', () => {
  it('does not alias four sine cycles per sixteenth into silence', () => {
    const [low, high] = range(
      sampleBend(on({ lengthBeats: 0.25, cycles: 4, depth: 2 }), note)!,
    );
    expect(low).toBeLessThan(-1.9);
    expect(high).toBeGreaterThan(1.9);
  });

  it.each(BEND_SHAPES.map((s) => [s.id, s] as const))(
    'reaches both extremes of %s at slow and extreme speeds',
    (id, { points }) => {
      const heights = points.map(([, y]) => y);
      // The last point of a step shape has no width, so it is never heard.
      const heard = BEND_SHAPES.find((s) => s.id === id)!.kind === 'step'
        ? heights.slice(0, -1)
        : heights;
      for (const [lengthBeats, cycles] of [
        [4, 1],
        [0.25, 4],
        [0.25, 16],
      ]) {
        const [low, high] = range(
          sampleBend(on({ shape: id, lengthBeats, cycles }), {
            ...note,
            durationBeats: Math.max(1, lengthBeats),
          })!,
        );
        expect(Math.abs(low - Math.min(...heard))).toBeLessThan(0.1);
        expect(Math.abs(high - Math.max(...heard))).toBeLessThan(0.1);
      }
    },
  );

  it('spaces samples evenly over the note and caps their number', () => {
    const bend = on({ depth: 2 });
    const long = { ...note, durationBeats: 6 };
    const samples = sampleBend(bend, long)!;
    samples.forEach((value, i) =>
      expect(value).toBeCloseTo(
        bendAt(bend, (i / (samples.length - 1)) * 6, 1) * 2,
        5,
      ),
    );
    const fastest = on({ shape: 'vibrato', lengthBeats: 0.25, cycles: 16 });
    const capped = sampleBend(fastest, { ...note, durationBeats: 64 })!;
    expect(capped).toHaveLength(4096);
    expect(range(capped)[1]).toBeGreaterThan(0.35);
  });

  it('follows a depth that moves during the note', () => {
    const samples = sampleBend(
      on({ shape: 'square', lengthBeats: 4 }),
      note,
      (beat) => beat * 3,
    )!;
    expect(samples[0]).toBe(0);
    expect(samples[(samples.length - 1) / 2]).toBeCloseTo(1.5);
    expect(samples.at(-1)).toBeCloseTo(3);
  });
});
