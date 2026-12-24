import type { WarpMode, WavetableId } from '../types/synth';
import { clamp } from './fx/dspUtils';

const HARMONIC_COUNT = 32;

interface HarmonicFrame {
  readonly real: Float32Array;
  readonly imag: Float32Array;
}

function makeFrame(
  fn: (k: number) => number | { re?: number; im: number },
): HarmonicFrame {
  const real = new Float32Array(HARMONIC_COUNT + 1);
  const imag = new Float32Array(HARMONIC_COUNT + 1);
  for (let k = 1; k <= HARMONIC_COUNT; k++) {
    const out = fn(k);
    if (typeof out === 'number') {
      imag[k] = out;
    } else {
      real[k] = out.re ?? 0;
      imag[k] = out.im;
    }
  }
  return { real, imag };
}

const WAVETABLE_FRAMES: Record<
  WavetableId,
  readonly [HarmonicFrame, HarmonicFrame]
> = {
  sine: [
    makeFrame((k) => (k === 1 ? 1 : 0)),
    makeFrame((k) => (k === 1 ? 0.92 : k === 2 ? 0.28 : k === 3 ? 0.14 : 0)),
  ],
  triangle: [
    makeFrame((k) =>
      k % 2 === 1 ? (k % 4 === 1 ? 1 : -1) / (k * k) : 0,
    ),
    makeFrame((k) => (k <= 16 ? (k % 2 === 1 ? 1 / (k * 1.45) : 0.18 / k) : 0)),
  ],
  saw: [
    makeFrame((k) => (k <= 8 ? 1 / (k * (1 + k * 0.08)) : 0)),
    makeFrame((k) => 1 / k),
  ],
  square: [
    makeFrame((k) => (k <= 9 && k % 2 === 1 ? 1 / k : 0)),
    makeFrame((k) => (k % 2 === 1 ? 1 / k : 0.12 / k)),
  ],
  rhodes: [
    makeFrame((k) =>
      k === 1 ? 1 : k === 2 ? 0.24 : k === 3 ? 0.12 : k === 4 ? 0.04 : 0,
    ),
    makeFrame((k) =>
      k === 1
        ? 0.92
        : k === 2
          ? 0.42
          : k === 3
            ? 0.28
            : k === 4
              ? 0.16
              : k === 6
                ? 0.1
                : k === 8
                  ? 0.06
                  : 0,
    ),
  ],
  organ: [
    makeFrame((k) =>
      k === 1 ? 0.9 : k === 2 ? 0.55 : k === 3 ? 0.35 : k === 4 ? 0.2 : 0,
    ),
    makeFrame((k) =>
      k === 1
        ? 0.85
        : k === 2
          ? 0.68
          : k === 3
            ? 0.52
            : k === 4
              ? 0.36
              : k === 6
                ? 0.28
                : k === 8
                  ? 0.18
                  : 0,
    ),
  ],
  bell: [
    makeFrame((k) =>
      k === 1
        ? { im: 0.9 }
        : k === 2
          ? { re: 0.2, im: 0.35 }
          : k === 3
            ? { re: -0.15, im: 0.18 }
            : 0,
    ),
    makeFrame((k) =>
      k === 1
        ? { im: 0.78 }
        : k === 2
          ? { re: 0.28, im: 0.45 }
          : k === 4
            ? { re: -0.25, im: 0.32 }
            : k === 7
              ? { re: 0.22, im: 0.24 }
              : k === 11
                ? { re: -0.14, im: 0.16 }
                : 0,
    ),
  ],
  vocal: [
    makeFrame((k) =>
      k <= 14 ? Math.exp(-Math.pow((k - 3) / 2.2, 2)) * 0.85 + 0.12 / k : 0,
    ),
    makeFrame((k) =>
      k <= 20
        ? (Math.exp(-Math.pow((k - 2) / 1.8, 2)) * 0.65 +
            Math.exp(-Math.pow((k - 7) / 2.5, 2)) * 0.52) /
          Math.sqrt(k * 0.35 + 0.65)
        : 0,
    ),
  ],
  digital: [
    makeFrame((k) => (k === 1 ? 0.9 : k === 3 ? 0.4 : k === 5 ? 0.3 : k === 9 ? 0.16 : 0)),
    makeFrame((k) => (k === 1 ? 0.7 : k % 5 === 1 || k % 7 === 2 ? 0.75 / Math.sqrt(k) : 0)),
  ],
  glass: [
    makeFrame((k) => (k === 1 ? 1 : k === 4 ? 0.22 : k === 9 ? 0.08 : 0)),
    makeFrame((k) => (k === 1 ? 0.8 : k === 4 ? 0.42 : k === 9 ? 0.26 : k === 16 ? 0.14 : k === 25 ? 0.07 : 0)),
  ],
  // Two formant peaks each: closed "oo" at the start, open "ah" at the end.
  choir: [
    makeFrame((k) => 0.9 / k ** 1.6 + 0.3 * Math.exp(-(((k - 2) / 0.9) ** 2))),
    makeFrame((k) => 0.55 / k ** 1.3 + 0.55 * Math.exp(-(((k - 3) / 1.1) ** 2)) + 0.3 * Math.exp(-(((k - 5.5) / 1.2) ** 2))),
  ],
  // Strings are rendered by the plucked-string model; these spectra draw their shape.
  nylon: [
    makeFrame((k) => Math.sin(k * Math.PI * 0.28) / k ** 2.2),
    makeFrame((k) => Math.sin(k * Math.PI * 0.28) / k ** 1.5),
  ],
  electric: [
    makeFrame((k) => Math.sin(k * Math.PI * 0.17) / k ** 1.7),
    makeFrame((k) => Math.sin(k * Math.PI * 0.17) / k ** 1.1),
  ],
  muted: [
    makeFrame((k) => Math.sin(k * Math.PI * 0.12) / k ** 2.4),
    makeFrame((k) => Math.sin(k * Math.PI * 0.12) / k ** 1.8),
  ],
};

function interpolateSpectra(
  wavetable: WavetableId,
  wtPos: number,
  warpMode: WarpMode,
  warpAmount: number,
): HarmonicFrame {
  const [f0, f1] = WAVETABLE_FRAMES[wavetable] ?? WAVETABLE_FRAMES.sine;
  const pos = clamp(wtPos, 0, 1);
  const pwmAmt = warpMode === 'pwm' ? clamp(warpAmount, 0, 1) : 0;

  const real = new Float32Array(HARMONIC_COUNT + 1);
  const imag = new Float32Array(HARMONIC_COUNT + 1);

  for (let k = 1; k <= HARMONIC_COUNT; k++) {
    let re = f0.real[k] * (1 - pos) + f1.real[k] * pos;
    let im = f0.imag[k] * (1 - pos) + f1.imag[k] * pos;

    if (pwmAmt > 0.005) {
      const comb = Math.cos(k * Math.PI * 0.42 * pwmAmt);
      const scale = k === 1 ? Math.max(0.28, Math.abs(comb)) : comb;
      re *= scale;
      im *= scale;
    }

    real[k] = re;
    imag[k] = im;
  }

  return { real, imag };
}

const periodicWaveCache = new WeakMap<object, Map<string, PeriodicWave>>();

export function getWaveCacheKey(
  wavetable: WavetableId,
  wtPos: number,
  warpMode: WarpMode,
  warpAmount: number,
): string {
  const wtBucket = Math.round(clamp(wtPos, 0, 1) * 16);
  const pwmBucket =
    warpMode === 'pwm' ? Math.round(clamp(warpAmount, 0, 1) * 8) : 0;
  return `${wavetable}:${wtBucket}:${pwmBucket}`;
}

export function getCachedPeriodicWave(
  ctx: {
    createPeriodicWave?: (
      real: Float32Array,
      imag: Float32Array,
      constraints?: PeriodicWaveConstraints,
    ) => PeriodicWave;
  },
  wavetable: WavetableId,
  wtPos: number,
  warpMode: WarpMode,
  warpAmount: number,
): PeriodicWave | null {
  if (!ctx || typeof ctx.createPeriodicWave !== 'function') return null;

  let map = periodicWaveCache.get(ctx);
  if (!map) {
    map = new Map();
    periodicWaveCache.set(ctx, map);
  }

  const key = getWaveCacheKey(wavetable, wtPos, warpMode, warpAmount);
  const cached = map.get(key);
  if (cached) return cached;

  const { real, imag } = interpolateSpectra(
    wavetable,
    wtPos,
    warpMode,
    warpAmount,
  );
  const wave = ctx.createPeriodicWave(real, imag, {
    disableNormalization: false,
  });
  map.set(key, wave);
  return wave;
}

export function sampleWavetableWaveform(
  wavetable: WavetableId,
  wtPos: number,
  warpMode: WarpMode,
  warpAmount: number,
  samples = 64,
): number[] {
  const count = Math.max(16, samples);
  const { real, imag } = interpolateSpectra(
    wavetable,
    wtPos,
    warpMode,
    warpAmount,
  );
  const fmAmt = warpMode === 'fm' ? clamp(warpAmount, 0, 1) * 2.1 : 0;
  const out = new Array<number>(count).fill(0);

  let peak = 0.0001;
  for (let i = 0; i < count; i++) {
    const theta = (i / (count - 1)) * Math.PI * 2;
    const phaseMod = fmAmt > 0 ? fmAmt * Math.sin(theta * 2) : 0;
    let sum = 0;
    for (let k = 1; k <= HARMONIC_COUNT; k++) {
      const angle = k * (theta + phaseMod);
      if (real[k] !== 0) sum += real[k] * Math.cos(angle);
      if (imag[k] !== 0) sum += imag[k] * Math.sin(angle);
    }
    out[i] = sum;
    peak = Math.max(peak, Math.abs(sum));
  }

  return out.map((v) => clamp(v / peak, -1, 1));
}
