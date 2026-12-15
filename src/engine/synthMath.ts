import { Note } from 'tonal';
import type {
  LfoConfig,
  LfoShape,
  ModDestination,
  ModRoute,
  ModSource,
  NoiseType,
  SynthFilterType,
  SynthPatch,
} from '../types/synth';
import { clamp } from './fx/dspUtils';

export interface EffectiveSynthParams {
  readonly cutoffHz: number;
  readonly resonance: number;
  readonly filterDrive: number;
  readonly oscAWtPos: number;
  readonly oscBWtPos: number;
  readonly oscBLevel: number;
  readonly oscAWarp: number;
  readonly oscBWarp: number;
  readonly subLevel: number;
  readonly noiseLevel: number;
  readonly analogDrift: number;
  readonly stereoWidth: number;
  readonly env1Attack: number;
  readonly env1Release: number;
  readonly env2Decay: number;
  readonly lfo1Rate: number;
}

export function resolveMacros(patch: SynthPatch): EffectiveSynthParams {
  let cutoffHz = patch.filter.cutoffHz;
  let resonance = patch.filter.resonance;
  let filterDrive = patch.filter.drive;
  let oscAWtPos = patch.oscA.wtPos;
  let oscBWtPos = patch.oscB.wtPos;
  let oscBLevel = patch.oscB.level;
  let oscAWarp = patch.oscA.warpAmount;
  let oscBWarp = patch.oscB.warpAmount;
  let subLevel = patch.sub.level;
  let noiseLevel = patch.noise.level;
  let analogDrift = patch.analogDrift;
  let stereoWidth = patch.voicing.stereoWidth;
  let env1Attack = patch.env1.attackSec;
  let env1Release = patch.env1.releaseSec;
  let env2Decay = patch.env2.decaySec;
  let lfo1Rate = patch.lfo1.rateHz;

  for (const macro of patch.macros) {
    const val = clamp(macro.value, 0, 1);
    for (const binding of macro.bindings) {
      const mapped = binding.min + (binding.max - binding.min) * val;
      switch (binding.target) {
        case 'cutoffHz':
          cutoffHz = mapped;
          break;
        case 'resonance':
          resonance = mapped;
          break;
        case 'filterDrive':
          filterDrive = mapped;
          break;
        case 'oscAWtPos':
          oscAWtPos = mapped;
          break;
        case 'oscBWtPos':
          oscBWtPos = mapped;
          break;
        case 'oscBLevel':
          oscBLevel = mapped;
          break;
        case 'oscAWarp':
          oscAWarp = mapped;
          break;
        case 'oscBWarp':
          oscBWarp = mapped;
          break;
        case 'subLevel':
          subLevel = mapped;
          break;
        case 'noiseLevel':
          noiseLevel = mapped;
          break;
        case 'analogDrift':
          analogDrift = mapped;
          break;
        case 'stereoWidth':
          stereoWidth = mapped;
          break;
        case 'env1Attack':
          env1Attack = mapped;
          break;
        case 'env1Release':
          env1Release = mapped;
          break;
        case 'env2Decay':
          env2Decay = mapped;
          break;
        case 'lfo1Rate':
          lfo1Rate = mapped;
          break;
      }
    }
  }

  return {
    cutoffHz: clamp(cutoffHz, 40, 18000),
    resonance: clamp(resonance, 0.3, 18),
    filterDrive: clamp(filterDrive, 0, 1),
    oscAWtPos: clamp(oscAWtPos, 0, 1),
    oscBWtPos: clamp(oscBWtPos, 0, 1),
    oscBLevel: clamp(oscBLevel, 0, 1),
    oscAWarp: clamp(oscAWarp, 0, 1),
    oscBWarp: clamp(oscBWarp, 0, 1),
    subLevel: clamp(subLevel, 0, 1),
    noiseLevel: clamp(noiseLevel, 0, 1),
    analogDrift: clamp(analogDrift, 0, 1),
    stereoWidth: clamp(stereoWidth, 0, 1),
    env1Attack: clamp(env1Attack, 0.002, 4),
    env1Release: clamp(env1Release, 0.015, 6),
    env2Decay: clamp(env2Decay, 0.01, 6),
    lfo1Rate: clamp(lfo1Rate, 0.05, 24),
  };
}

export interface ModDestinationOffsets {
  readonly cutoffOctaves: number;
  readonly wtPos: number;
  readonly finePitchCents: number;
  readonly pan: number;
  readonly level: number;
  readonly warp: number;
}

export function computeModOffsets(
  routes: readonly ModRoute[],
  sourceValues: Partial<Record<ModSource, number>>,
): ModDestinationOffsets {
  const sums: Record<ModDestination, number> = {
    cutoff: 0,
    wtPos: 0,
    finePitch: 0,
    pan: 0,
    level: 0,
    warp: 0,
  };

  for (const route of routes) {
    const src = clamp(sourceValues[route.source] ?? 0, -1, 1);
    const amt = clamp(route.amount, -1, 1);
    sums[route.destination] += src * amt;
  }

  return {
    cutoffOctaves: clamp(sums.cutoff * 3.5, -4, 4),
    wtPos: clamp(sums.wtPos, -1, 1),
    finePitchCents: clamp(sums.finePitch * 240, -1200, 1200),
    pan: clamp(sums.pan, -1, 1),
    level: clamp(sums.level, -1, 1),
    warp: clamp(sums.warp, -1, 1),
  };
}

export function lfoRateToHz(
  lfo: LfoConfig,
  bpm: number,
  overrideRateHz?: number,
): number {
  const safeBpm = clamp(bpm || 82, 40, 200);
  const beatHz = safeBpm / 60;
  switch (lfo.syncRate) {
    case '1/8':
      return beatHz * 2;
    case '1/4':
      return beatHz;
    case '1/2':
      return beatHz * 0.5;
    case '1m':
      return beatHz * 0.25;
    case 'free':
    default:
      return clamp(overrideRateHz ?? lfo.rateHz, 0.05, 24);
  }
}

export function sampleLfoCurve(shape: LfoShape, points = 48): number[] {
  const count = Math.max(12, points);
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    switch (shape) {
      case 'sine':
        out[i] = Math.sin(t * Math.PI * 2);
        break;
      case 'triangle':
        out[i] = 1 - 4 * Math.abs(((t + 0.75) % 1) - 0.5);
        break;
      case 'ramp':
        out[i] = 1 - 2 * t;
        break;
      case 'random': {
        const step = Math.floor(t * 6);
        const pseudo = Math.sin(step * 12.9898 + 1.23) * 43758.5453;
        out[i] = (pseudo - Math.floor(pseudo)) * 2 - 1;
        break;
      }
    }
  }
  return out;
}

export function computeFilterResponseCurve(
  type: SynthFilterType,
  cutoffHz: number,
  resonance: number,
  points = 56,
): number[] {
  const fc = clamp(cutoffHz, 40, 18000);
  const q = clamp(resonance, 0.3, 18);
  const count = Math.max(16, points);
  const out = new Array<number>(count);

  for (let i = 0; i < count; i++) {
    const f = 30 * Math.pow(18000 / 30, i / (count - 1));
    const ratio = f / fc;
    let mag: number;

    if (type === 'lowpass12' || type === 'lowpass24') {
      const denom = Math.sqrt(
        Math.pow(1 - ratio * ratio, 2) + Math.pow(ratio / q, 2),
      );
      const singlePole = 1 / Math.max(0.05, denom);
      mag = type === 'lowpass24' ? Math.pow(singlePole, 1.65) : singlePole;
    } else if (type === 'highpass') {
      const denom = Math.sqrt(
        Math.pow(1 - ratio * ratio, 2) + Math.pow(ratio / q, 2),
      );
      mag = (ratio * ratio) / Math.max(0.05, denom);
    } else {
      const denom = Math.sqrt(
        Math.pow(1 - ratio * ratio, 2) + Math.pow(ratio / q, 2),
      );
      mag = (ratio / Math.max(0.7, q * 0.55)) / Math.max(0.05, denom);
    }

    const dbLike = clamp(0.68 + 0.28 * Math.log10(Math.max(0.001, mag)), 0, 1);
    out[i] = dbLike;
  }

  return out;
}

export function noteToMidi(note: string | number): number {
  if (typeof note === 'number') {
    if (!Number.isFinite(note)) return 60;
    if (note > 127) {
      return clamp(Math.round(69 + 12 * Math.log2(note / 440)), 12, 115);
    }
    return clamp(Math.round(note), 12, 115);
  }
  const parsed = Note.midi(note);
  if (typeof parsed === 'number' && Number.isFinite(parsed)) {
    return clamp(parsed, 12, 115);
  }
  return 60;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const noiseBufferCache = new WeakMap<object, Map<NoiseType, AudioBuffer>>();

export function getCachedNoiseBuffer(
  ctx: {
    sampleRate?: number;
    createBuffer?: (
      channels: number,
      length: number,
      sampleRate: number,
    ) => AudioBuffer;
  },
  type: NoiseType,
): AudioBuffer | null {
  if (!ctx || typeof ctx.createBuffer !== 'function') return null;

  let map = noiseBufferCache.get(ctx);
  if (!map) {
    map = new Map();
    noiseBufferCache.set(ctx, map);
  }
  const existing = map.get(type);
  if (existing) return existing;

  const sampleRate = Math.max(22050, ctx.sampleRate ?? 44100);
  const length =
    type === 'key-click' ? Math.round(sampleRate * 0.024) : sampleRate * 2;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let lp = 0;
  let seed = 0x517cc1b7;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < length; i++) {
    const white = nextRand();
    if (type === 'white') {
      data[i] = white * 0.45;
    } else if (type === 'pink') {
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = clamp((b0 + b1 + b2 + white * 0.1848) * 0.11, -1, 1);
    } else if (type === 'tape-air') {
      lp = lp * 0.84 + white * 0.16;
      data[i] = clamp((white - lp) * 0.35 + lp * 0.22, -1, 1);
    } else {
      const t = i / length;
      const env = Math.exp(-t * 14);
      const thump = Math.sin(t * Math.PI * 10);
      lp = lp * 0.68 + white * 0.32;
      data[i] = clamp((lp * 0.65 + thump * 0.45) * env, -1, 1);
    }
  }

  map.set(type, buffer);
  return buffer;
}
