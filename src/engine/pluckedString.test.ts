import { expect, it } from 'vitest';
import { STRING_MODELS, renderString } from './pluckedString';
import { midiToFreq } from './synthMath';

/** Period of the wave after the attack, by autocorrelation with parabolic refinement. */
function pitch(samples: Float32Array, expected: number, rate: number) {
  const from = 2000;
  const size = 6000;
  const score = (lag: number) => {
    let sum = 0;
    for (let i = from; i < from + size; i++) sum += samples[i] * samples[i + lag];
    return sum;
  };
  const guess = Math.round(rate / expected);
  let best = guess;
  for (let lag = guess - 4; lag <= guess + 4; lag++)
    if (score(lag) > score(best)) best = lag;
  const [a, b, c] = [score(best - 1), score(best), score(best + 1)];
  return rate / (best + (a - c) / (2 * (a - 2 * b + c)));
}

it('renders strings in tune, bounded and dying away across the guitar range', () => {
  for (const model of Object.values(STRING_MODELS))
    for (const midi of [30, 45, 60, 72, 84]) {
      const out = renderString(model, midi, 0.5, 44100);
      const freq = midiToFreq(midi);
      const cents = 1200 * Math.log2(pitch(out, freq, 44100) / freq);
      expect(Math.abs(cents)).toBeLessThan(12);
      expect(out.every((v) => Math.abs(v) <= 1)).toBe(true);
      const energy = (a: number, b: number) =>
        out.slice(a, b).reduce((sum, v) => sum + v * v, 0) / (b - a);
      expect(energy(out.length - 4000, out.length)).toBeLessThan(
        energy(0, 4000) / 20,
      );
    }
});

it('keeps neighbouring notes at a similar level', () => {
  const rms = (samples: Float32Array) =>
    10 * Math.log10(samples.slice(0, 8000).reduce((sum, v) => sum + v * v, 0) / 8000);
  for (const model of Object.values(STRING_MODELS)) {
    const levels = [48, 51, 54, 57, 60, 63, 66, 69, 72, 75].map((midi) =>
      rms(renderString(model, midi, 0.5, 44100)),
    );
    for (let i = 1; i < levels.length; i++)
      expect(Math.abs(levels[i] - levels[i - 1])).toBeLessThan(2.5);
  }
});
