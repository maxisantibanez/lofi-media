import { clamp } from '../engine/fx/dspUtils';
import type { SynthTrackId } from '../types/fx';
import type { MelodyInstrumentId } from '../types/music';
import {
  FILTER_TYPES,
  LFO_MODES,
  LFO_SHAPES,
  LFO_SYNC_RATES,
  MACRO_TARGETS,
  MAX_MOD_ROUTES,
  MOD_DESTINATIONS,
  MOD_SOURCES,
  NOISE_MODES,
  NOISE_TYPES,
  SUB_SHAPES,
  TRACK_MAX_VOICES,
  WARP_MODES,
  WAVETABLE_IDS,
  type AdsrEnvelope,
  type LfoConfig,
  type MacroBinding,
  type ModRoute,
  type NoiseOscConfig,
  type OscillatorConfig,
  type SubOscConfig,
  type SynthFilterConfig,
  type SynthMacro,
  type SynthPatch,
  type SynthState,
  type SynthVoicingConfig,
} from '../types/synth';

function makeMacro(
  id: string,
  name: string,
  value: number,
  target: MacroBinding['target'],
  min: number,
  max: number,
): SynthMacro {
  return {
    id,
    name,
    value: clamp(value, 0, 1),
    bindings: [{ target, min, max }],
  };
}

function macroValueFor(actual: number, min: number, max: number): number {
  if (Math.abs(max - min) < 1e-6) return 0.5;
  return Number(clamp((actual - min) / (max - min), 0, 1).toFixed(4));
}

function makeStandardMacros(
  patch: Pick<
    SynthPatch,
    'filter' | 'analogDrift' | 'voicing' | 'oscA' | 'oscB' | 'noise' | 'env2' | 'lfo1'
  >,
  slots: {
    m2: { name: string; target: MacroBinding['target']; min: number; max: number; cur: number };
    m3: { name: string; target: MacroBinding['target']; min: number; max: number; cur: number };
  },
): readonly [SynthMacro, SynthMacro, SynthMacro, SynthMacro] {
  return [
    makeMacro(
      'macro-1',
      'TONE',
      macroValueFor(patch.filter.cutoffHz, 320, 11500),
      'cutoffHz',
      320,
      11500,
    ),
    makeMacro(
      'macro-2',
      slots.m2.name,
      macroValueFor(slots.m2.cur, slots.m2.min, slots.m2.max),
      slots.m2.target,
      slots.m2.min,
      slots.m2.max,
    ),
    makeMacro(
      'macro-3',
      slots.m3.name,
      macroValueFor(slots.m3.cur, slots.m3.min, slots.m3.max),
      slots.m3.target,
      slots.m3.min,
      slots.m3.max,
    ),
    makeMacro(
      'macro-4',
      'WIDTH',
      macroValueFor(patch.voicing.stereoWidth, 0, 1),
      'stereoWidth',
      0,
      1,
    ),
  ];
}

// ============================================================================
// 7 CHORD PRESETS (maxVoices: 8)
// ============================================================================

const FM_RHODES: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'rhodes' as const,
      wtPos: 0.35,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.85,
      warpMode: 'fm' as const,
      warpAmount: 0.24,
    },
    oscB: {
      enabled: true,
      wavetable: 'bell' as const,
      wtPos: 0.2,
      octave: 1,
      semitone: 0,
      fineCents: 4,
      level: 0.18,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.2 },
    noise: { enabled: false, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.08 },
    randomPhase: false,
    analogDrift: 0.22,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 3400,
      resonance: 1.1,
      drive: 0.14,
      keytrack: 0.35,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.012, decaySec: 0.95, sustain: 0.34, releaseSec: 0.9 },
    env2: { attackSec: 0.005, decaySec: 0.28, sustain: 0.05, releaseSec: 0.35 },
    lfo1: { shape: 'sine' as const, rateHz: 1.6, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.2 },
    lfo2: { shape: 'triangle' as const, rateHz: 3.5, syncRate: '1/4' as const, mode: 'trig' as const, riseSec: 0.1 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 8,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.48,
      stereoWidth: 0.32,
    },
  };
  return {
    id: 'fm-rhodes',
    name: 'FM Rhodes',
    track: 'chords',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.35 },
      { id: 'mod-2', source: 'lfo1', destination: 'finePitch', amount: 0.03 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'TINE', target: 'oscBLevel', min: 0, max: 0.6, cur: base.oscB.level },
      m3: { name: 'DRIFT', target: 'analogDrift', min: 0, max: 0.85, cur: base.analogDrift },
    }),
  };
})();

const DUSTY_FELT_PIANO: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'triangle' as const,
      wtPos: 0.45,
      octave: 0,
      semitone: 0,
      fineCents: -3,
      level: 0.82,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: true,
      wavetable: 'rhodes' as const,
      wtPos: 0.18,
      octave: 0,
      semitone: 0,
      fineCents: 5,
      level: 0.34,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.2 },
    noise: { enabled: true, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.32 },
    randomPhase: true,
    analogDrift: 0.3,
    filter: {
      type: 'lowpass24' as const,
      cutoffHz: 1950,
      resonance: 0.85,
      drive: 0.1,
      keytrack: 0.4,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.018, decaySec: 1.15, sustain: 0.24, releaseSec: 0.85 },
    env2: { attackSec: 0.008, decaySec: 0.24, sustain: 0.08, releaseSec: 0.3 },
    lfo1: { shape: 'sine' as const, rateHz: 0.85, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.3 },
    lfo2: { shape: 'triangle' as const, rateHz: 2.2, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 8,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.42,
      stereoWidth: 0.24,
    },
  };
  return {
    id: 'dusty-felt-piano',
    name: 'Dusty Felt Piano',
    track: 'chords',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.28 },
      { id: 'mod-2', source: 'random', destination: 'pan', amount: 0.14 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'FELT', target: 'noiseLevel', min: 0, max: 0.75, cur: base.noise.level },
      m3: { name: 'DRIFT', target: 'analogDrift', min: 0, max: 0.85, cur: base.analogDrift },
    }),
  };
})();

const JUNO_TAPE_PAD: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'saw' as const,
      wtPos: 0.42,
      octave: 0,
      semitone: 0,
      fineCents: -9,
      level: 0.68,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: true,
      wavetable: 'square' as const,
      wtPos: 0.3,
      octave: 0,
      semitone: 0,
      fineCents: 9,
      level: 0.56,
      warpMode: 'pwm' as const,
      warpAmount: 0.44,
    },
    sub: { enabled: true, shape: 'triangle' as const, octave: -1 as const, level: 0.28 },
    noise: { enabled: true, type: 'tape-air' as const, mode: 'loop' as const, level: 0.08 },
    randomPhase: true,
    analogDrift: 0.44,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 2250,
      resonance: 1.4,
      drive: 0.18,
      keytrack: 0.25,
      routing: { a: true, b: true, sub: true, noise: false },
    },
    env1: { attackSec: 0.22, decaySec: 1.3, sustain: 0.72, releaseSec: 1.35 },
    env2: { attackSec: 0.35, decaySec: 1.4, sustain: 0.4, releaseSec: 0.9 },
    lfo1: { shape: 'triangle' as const, rateHz: 0.55, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.4 },
    lfo2: { shape: 'sine' as const, rateHz: 1.1, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0.25 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 8,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.3,
      stereoWidth: 0.78,
    },
  };
  return {
    id: 'juno-tape-pad',
    name: 'Juno Tape Pad',
    track: 'chords',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'lfo1', destination: 'cutoff', amount: 0.18 },
      { id: 'mod-2', source: 'env2', destination: 'wtPos', amount: 0.25 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'PWM', target: 'oscBWarp', min: 0, max: 0.95, cur: base.oscB.warpAmount },
      m3: { name: 'ATTACK', target: 'env1Attack', min: 0.01, max: 1.2, cur: base.env1.attackSec },
    }),
  };
})();

const WURLI_WARM: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'rhodes' as const,
      wtPos: 0.72,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.82,
      warpMode: 'fm' as const,
      warpAmount: 0.4,
    },
    oscB: {
      enabled: true,
      wavetable: 'square' as const,
      wtPos: 0.15,
      octave: 0,
      semitone: 0,
      fineCents: 3,
      level: 0.24,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.2 },
    noise: { enabled: false, type: 'pink' as const, mode: 'loop' as const, level: 0.05 },
    randomPhase: false,
    analogDrift: 0.26,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 3100,
      resonance: 1.65,
      drive: 0.38,
      keytrack: 0.45,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.008, decaySec: 0.78, sustain: 0.38, releaseSec: 0.65 },
    env2: { attackSec: 0.004, decaySec: 0.24, sustain: 0.12, releaseSec: 0.3 },
    lfo1: { shape: 'sine' as const, rateHz: 4.4, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.15 },
    lfo2: { shape: 'sine' as const, rateHz: 1.5, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 8,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.62,
      stereoWidth: 0.34,
    },
  };
  return {
    id: 'wurli-warm',
    name: 'Wurli Warm',
    track: 'chords',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'lfo1', destination: 'level', amount: 0.18 },
      { id: 'mod-2', source: 'env2', destination: 'cutoff', amount: 0.32 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'BITE', target: 'filterDrive', min: 0, max: 0.85, cur: base.filter.drive },
      m3: { name: 'TREM', target: 'lfo1Rate', min: 1.2, max: 8.5, cur: base.lfo1.rateHz },
    }),
  };
})();

const LOFI_ORGAN: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'organ' as const,
      wtPos: 0.42,
      octave: 0,
      semitone: 0,
      fineCents: -4,
      level: 0.78,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: true,
      wavetable: 'organ' as const,
      wtPos: 0.85,
      octave: 1,
      semitone: 0,
      fineCents: 6,
      level: 0.3,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: true, shape: 'sine' as const, octave: -1 as const, level: 0.32 },
    noise: { enabled: true, type: 'tape-air' as const, mode: 'loop' as const, level: 0.06 },
    randomPhase: true,
    analogDrift: 0.28,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 3900,
      resonance: 1.0,
      drive: 0.2,
      keytrack: 0.3,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.014, decaySec: 0.3, sustain: 0.88, releaseSec: 0.26 },
    env2: { attackSec: 0.01, decaySec: 0.18, sustain: 0.25, releaseSec: 0.2 },
    lfo1: { shape: 'sine' as const, rateHz: 5.2, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0.55 },
    lfo2: { shape: 'triangle' as const, rateHz: 2.0, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 8,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.2,
      stereoWidth: 0.52,
    },
  };
  return {
    id: 'lofi-organ',
    name: 'Lo-Fi Organ',
    track: 'chords',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'lfo1', destination: 'finePitch', amount: 0.08 },
      { id: 'mod-2', source: 'lfo1', destination: 'pan', amount: 0.15 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'DRAW', target: 'oscAWtPos', min: 0, max: 1, cur: base.oscA.wtPos },
      m3: { name: 'LESLIE', target: 'lfo1Rate', min: 1.5, max: 8.5, cur: base.lfo1.rateHz },
    }),
  };
})();

const VHS_POLY: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'saw' as const,
      wtPos: 0.24,
      octave: 0,
      semitone: 0,
      fineCents: -7,
      level: 0.72,
      warpMode: 'pwm' as const,
      warpAmount: 0.28,
    },
    oscB: {
      enabled: true,
      wavetable: 'vocal' as const,
      wtPos: 0.45,
      octave: 0,
      semitone: 0,
      fineCents: 8,
      level: 0.42,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: true, shape: 'triangle' as const, octave: -1 as const, level: 0.22 },
    noise: { enabled: true, type: 'tape-air' as const, mode: 'loop' as const, level: 0.11 },
    randomPhase: true,
    analogDrift: 0.72,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 2100,
      resonance: 1.55,
      drive: 0.26,
      keytrack: 0.35,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.045, decaySec: 0.9, sustain: 0.62, releaseSec: 0.95 },
    env2: { attackSec: 0.03, decaySec: 0.65, sustain: 0.25, releaseSec: 0.55 },
    lfo1: { shape: 'sine' as const, rateHz: 1.35, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.1 },
    lfo2: { shape: 'random' as const, rateHz: 0.9, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 8,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.35,
      stereoWidth: 0.64,
    },
  };
  return {
    id: 'vhs-poly',
    name: 'VHS Poly',
    track: 'chords',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'lfo1', destination: 'finePitch', amount: 0.09 },
      { id: 'mod-2', source: 'env2', destination: 'cutoff', amount: 0.22 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'FORMANT', target: 'oscBWtPos', min: 0, max: 1, cur: base.oscB.wtPos },
      m3: { name: 'DRIFT', target: 'analogDrift', min: 0, max: 1, cur: base.analogDrift },
    }),
  };
})();

const NYLON_KEYS: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'triangle' as const,
      wtPos: 0.65,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.85,
      warpMode: 'fm' as const,
      warpAmount: 0.16,
    },
    oscB: {
      enabled: true,
      wavetable: 'sine' as const,
      wtPos: 0.4,
      octave: 1,
      semitone: 0,
      fineCents: 2,
      level: 0.22,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.15 },
    noise: { enabled: true, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.14 },
    randomPhase: false,
    analogDrift: 0.2,
    filter: {
      type: 'lowpass24' as const,
      cutoffHz: 1650,
      resonance: 1.25,
      drive: 0.12,
      keytrack: 0.45,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.004, decaySec: 0.58, sustain: 0.08, releaseSec: 0.48 },
    env2: { attackSec: 0.002, decaySec: 0.22, sustain: 0.02, releaseSec: 0.25 },
    lfo1: { shape: 'sine' as const, rateHz: 2.4, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0.2 },
    lfo2: { shape: 'triangle' as const, rateHz: 1.0, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 8,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.58,
      stereoWidth: 0.36,
    },
  };
  return {
    id: 'nylon-keys',
    name: 'Nylon Keys',
    track: 'chords',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.58 },
      { id: 'mod-2', source: 'velocity', destination: 'level', amount: 0.22 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'PLUCK', target: 'env2Decay', min: 0.08, max: 0.9, cur: base.env2.decaySec },
      m3: { name: 'DRIFT', target: 'analogDrift', min: 0, max: 0.85, cur: base.analogDrift },
    }),
  };
})();

export const CHORD_SYNTH_PRESETS: readonly SynthPatch[] = [
  FM_RHODES,
  DUSTY_FELT_PIANO,
  JUNO_TAPE_PAD,
  WURLI_WARM,
  LOFI_ORGAN,
  VHS_POLY,
  NYLON_KEYS,
];

// ============================================================================
// 6 MELODY PRESETS (maxVoices: 6)
// ============================================================================

const MELODY_LOFI_BELL: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'bell' as const,
      wtPos: 0.32,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.84,
      warpMode: 'fm' as const,
      warpAmount: 0.34,
    },
    oscB: {
      enabled: true,
      wavetable: 'sine' as const,
      wtPos: 0.1,
      octave: 1,
      semitone: 0,
      fineCents: 4,
      level: 0.22,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.1 },
    noise: { enabled: false, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.05 },
    randomPhase: false,
    analogDrift: 0.16,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 5600,
      resonance: 1.0,
      drive: 0.08,
      keytrack: 0.4,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.01, decaySec: 0.48, sustain: 0.1, releaseSec: 0.56 },
    env2: { attackSec: 0.005, decaySec: 0.23, sustain: 0.02, releaseSec: 0.2 },
    lfo1: { shape: 'sine' as const, rateHz: 2.5, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.2 },
    lfo2: { shape: 'triangle' as const, rateHz: 1.5, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 6,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.4,
      stereoWidth: 0.38,
    },
  };
  return {
    id: 'lofi-bell',
    name: 'Lo-Fi Bell',
    track: 'melody',
    ...base,
    modMatrix: [{ id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.28 }],
    macros: makeStandardMacros(base, {
      m2: { name: 'CHIME', target: 'oscAWarp', min: 0, max: 0.85, cur: base.oscA.warpAmount },
      m3: { name: 'DECAY', target: 'env1Release', min: 0.12, max: 1.8, cur: base.env1.releaseSec },
    }),
  };
})();

const MELODY_JAZZ_VIBES: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'sine' as const,
      wtPos: 0.2,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.82,
      warpMode: 'fm' as const,
      warpAmount: 0.18,
    },
    oscB: {
      enabled: true,
      wavetable: 'bell' as const,
      wtPos: 0.15,
      octave: 2,
      semitone: 0,
      fineCents: 2,
      level: 0.16,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.1 },
    noise: { enabled: false, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.05 },
    randomPhase: false,
    analogDrift: 0.14,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 4800,
      resonance: 0.9,
      drive: 0.06,
      keytrack: 0.35,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.008, decaySec: 1.15, sustain: 0.14, releaseSec: 1.35 },
    env2: { attackSec: 0.004, decaySec: 0.25, sustain: 0.02, releaseSec: 0.3 },
    lfo1: { shape: 'sine' as const, rateHz: 4.8, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.2 },
    lfo2: { shape: 'sine' as const, rateHz: 1.0, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 6,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.35,
      stereoWidth: 0.42,
    },
  };
  return {
    id: 'jazz-vibes',
    name: 'Jazz Vibes',
    track: 'melody',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'lfo1', destination: 'level', amount: 0.24 },
      { id: 'mod-2', source: 'env2', destination: 'cutoff', amount: 0.22 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'MOTOR', target: 'lfo1Rate', min: 1, max: 9, cur: base.lfo1.rateHz },
      m3: { name: 'RELEASE', target: 'env1Release', min: 0.25, max: 2.5, cur: base.env1.releaseSec },
    }),
  };
})();

const MELODY_TAPE_FLUTE: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'triangle' as const,
      wtPos: 0.18,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.85,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: false,
      wavetable: 'sine' as const,
      wtPos: 0.1,
      octave: 0,
      semitone: 0,
      fineCents: 3,
      level: 0.18,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.1 },
    noise: { enabled: true, type: 'tape-air' as const, mode: 'loop' as const, level: 0.16 },
    randomPhase: true,
    analogDrift: 0.32,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 2600,
      resonance: 1.05,
      drive: 0.12,
      keytrack: 0.4,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.075, decaySec: 0.35, sustain: 0.65, releaseSec: 0.5 },
    env2: { attackSec: 0.05, decaySec: 0.4, sustain: 0.2, releaseSec: 0.35 },
    lfo1: { shape: 'sine' as const, rateHz: 4.6, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0.32 },
    lfo2: { shape: 'triangle' as const, rateHz: 0.9, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 6,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.32,
      stereoWidth: 0.35,
    },
  };
  return {
    id: 'tape-flute',
    name: 'Tape Flute',
    track: 'melody',
    ...base,
    modMatrix: [{ id: 'mod-1', source: 'lfo1', destination: 'finePitch', amount: 0.08 }],
    macros: makeStandardMacros(base, {
      m2: { name: 'BREATH', target: 'noiseLevel', min: 0, max: 0.55, cur: base.noise.level },
      m3: { name: 'VIB', target: 'lfo1Rate', min: 2, max: 8, cur: base.lfo1.rateHz },
    }),
  };
})();

const MELODY_NYLON_PLUCK: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'triangle' as const,
      wtPos: 0.58,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.85,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: true,
      wavetable: 'rhodes' as const,
      wtPos: 0.3,
      octave: 1,
      semitone: 0,
      fineCents: 4,
      level: 0.24,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.1 },
    noise: { enabled: true, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.12 },
    randomPhase: false,
    analogDrift: 0.18,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 2400,
      resonance: 1.15,
      drive: 0.1,
      keytrack: 0.45,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.004, decaySec: 0.36, sustain: 0.06, releaseSec: 0.34 },
    env2: { attackSec: 0.002, decaySec: 0.18, sustain: 0.02, releaseSec: 0.18 },
    lfo1: { shape: 'sine' as const, rateHz: 2.0, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.1 },
    lfo2: { shape: 'triangle' as const, rateHz: 1.0, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 6,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.55,
      stereoWidth: 0.28,
    },
  };
  return {
    id: 'nylon-pluck',
    name: 'Nylon Pluck',
    track: 'melody',
    ...base,
    modMatrix: [{ id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.52 }],
    macros: makeStandardMacros(base, {
      m2: { name: 'PLUCK', target: 'env2Decay', min: 0.05, max: 0.75, cur: base.env2.decaySec },
      m3: { name: 'BODY', target: 'oscAWtPos', min: 0, max: 1, cur: base.oscA.wtPos },
    }),
  };
})();

const MELODY_VHS_SYNTH: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'saw' as const,
      wtPos: 0.6,
      octave: 0,
      semitone: 0,
      fineCents: -8,
      level: 0.72,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: true,
      wavetable: 'saw' as const,
      wtPos: 0.45,
      octave: 0,
      semitone: 0,
      fineCents: 9,
      level: 0.65,
      warpMode: 'pwm' as const,
      warpAmount: 0.3,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.2 },
    noise: { enabled: true, type: 'tape-air' as const, mode: 'loop' as const, level: 0.06 },
    randomPhase: true,
    analogDrift: 0.56,
    filter: {
      type: 'lowpass24' as const,
      cutoffHz: 2650,
      resonance: 1.6,
      drive: 0.24,
      keytrack: 0.35,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.024, decaySec: 0.45, sustain: 0.44, releaseSec: 0.55 },
    env2: { attackSec: 0.018, decaySec: 0.35, sustain: 0.28, releaseSec: 0.4 },
    lfo1: { shape: 'sine' as const, rateHz: 1.8, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.1 },
    lfo2: { shape: 'triangle' as const, rateHz: 2.8, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 6,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.45,
      stereoWidth: 0.54,
    },
  };
  return {
    id: 'vhs-synth',
    name: 'VHS Synth',
    track: 'melody',
    ...base,
    modMatrix: [
      { id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.42 },
      { id: 'mod-2', source: 'lfo1', destination: 'finePitch', amount: 0.07 },
    ],
    macros: makeStandardMacros(base, {
      m2: { name: 'DETUNE', target: 'oscBLevel', min: 0, max: 1, cur: base.oscB.level },
      m3: { name: 'DRIFT', target: 'analogDrift', min: 0, max: 1, cur: base.analogDrift },
    }),
  };
})();

const MELODY_WURLI_LEAD: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'rhodes' as const,
      wtPos: 0.62,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.84,
      warpMode: 'fm' as const,
      warpAmount: 0.32,
    },
    oscB: {
      enabled: true,
      wavetable: 'triangle' as const,
      wtPos: 0.5,
      octave: 0,
      semitone: 0,
      fineCents: 4,
      level: 0.25,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: false, shape: 'sine' as const, octave: -1 as const, level: 0.15 },
    noise: { enabled: false, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.06 },
    randomPhase: false,
    analogDrift: 0.2,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 3500,
      resonance: 1.35,
      drive: 0.28,
      keytrack: 0.42,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.008, decaySec: 0.65, sustain: 0.36, releaseSec: 0.6 },
    env2: { attackSec: 0.005, decaySec: 0.28, sustain: 0.08, releaseSec: 0.3 },
    lfo1: { shape: 'sine' as const, rateHz: 4.0, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0.2 },
    lfo2: { shape: 'triangle' as const, rateHz: 2.0, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'poly' as const,
      maxVoices: 6,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.55,
      stereoWidth: 0.26,
    },
  };
  return {
    id: 'wurli-lead',
    name: 'Wurli Lead',
    track: 'melody',
    ...base,
    modMatrix: [{ id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.3 }],
    macros: makeStandardMacros(base, {
      m2: { name: 'REED', target: 'filterDrive', min: 0, max: 0.85, cur: base.filter.drive },
      m3: { name: 'FM', target: 'oscAWarp', min: 0, max: 0.85, cur: base.oscA.warpAmount },
    }),
  };
})();

export const MELODY_SYNTH_PRESETS: readonly SynthPatch[] = [
  MELODY_LOFI_BELL,
  MELODY_JAZZ_VIBES,
  MELODY_TAPE_FLUTE,
  MELODY_NYLON_PLUCK,
  MELODY_VHS_SYNTH,
  MELODY_WURLI_LEAD,
];

// ============================================================================
// 3 BASS PRESETS (maxVoices: 1, mono)
// ============================================================================

const BASS_SUB_SINE: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'sine' as const,
      wtPos: 0.12,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.88,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: false,
      wavetable: 'triangle' as const,
      wtPos: 0.2,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.2,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: true, shape: 'sine' as const, octave: -1 as const, level: 0.48 },
    noise: { enabled: false, type: 'tape-air' as const, mode: 'loop' as const, level: 0.04 },
    randomPhase: false,
    analogDrift: 0.08,
    filter: {
      type: 'lowpass24' as const,
      cutoffHz: 420,
      resonance: 0.85,
      drive: 0.14,
      keytrack: 0.3,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.012, decaySec: 0.35, sustain: 0.72, releaseSec: 0.38 },
    env2: { attackSec: 0.008, decaySec: 0.22, sustain: 0.2, releaseSec: 0.25 },
    lfo1: { shape: 'sine' as const, rateHz: 1.0, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0 },
    lfo2: { shape: 'triangle' as const, rateHz: 2.0, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'mono' as const,
      maxVoices: 1,
      glideSec: 0.04,
      legato: true,
      velocityToCutoff: 0.22,
      stereoWidth: 0,
    },
  };
  return {
    id: 'sub-sine',
    name: 'Sub Sine',
    track: 'bass',
    ...base,
    modMatrix: [{ id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.18 }],
    macros: makeStandardMacros(base, {
      m2: { name: 'SUB', target: 'subLevel', min: 0, max: 1, cur: base.sub.level },
      m3: { name: 'SAT', target: 'filterDrive', min: 0, max: 0.8, cur: base.filter.drive },
    }),
  };
})();

const BASS_WARM_ANALOG: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'triangle' as const,
      wtPos: 0.55,
      octave: 0,
      semitone: 0,
      fineCents: 0,
      level: 0.82,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    oscB: {
      enabled: true,
      wavetable: 'saw' as const,
      wtPos: 0.28,
      octave: 0,
      semitone: 0,
      fineCents: 5,
      level: 0.42,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: true, shape: 'sine' as const, octave: -1 as const, level: 0.36 },
    noise: { enabled: false, type: 'tape-air' as const, mode: 'loop' as const, level: 0.05 },
    randomPhase: false,
    analogDrift: 0.18,
    filter: {
      type: 'lowpass24' as const,
      cutoffHz: 520,
      resonance: 1.5,
      drive: 0.26,
      keytrack: 0.35,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.015, decaySec: 0.35, sustain: 0.65, releaseSec: 0.45 },
    env2: { attackSec: 0.01, decaySec: 0.25, sustain: 0.35, releaseSec: 0.3 },
    lfo1: { shape: 'sine' as const, rateHz: 1.2, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0 },
    lfo2: { shape: 'triangle' as const, rateHz: 2.0, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'mono' as const,
      maxVoices: 1,
      glideSec: 0.03,
      legato: true,
      velocityToCutoff: 0.36,
      stereoWidth: 0.08,
    },
  };
  return {
    id: 'warm-analog',
    name: 'Warm Analog',
    track: 'bass',
    ...base,
    modMatrix: [{ id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.45 }],
    macros: makeStandardMacros(base, {
      m2: { name: 'DRIVE', target: 'filterDrive', min: 0, max: 0.85, cur: base.filter.drive },
      m3: { name: 'SAW', target: 'oscBLevel', min: 0, max: 0.9, cur: base.oscB.level },
    }),
  };
})();

const BASS_TAPE_PLUCK: SynthPatch = (() => {
  const base = {
    oscA: {
      enabled: true,
      wavetable: 'saw' as const,
      wtPos: 0.18,
      octave: 0,
      semitone: 0,
      fineCents: -4,
      level: 0.78,
      warpMode: 'pwm' as const,
      warpAmount: 0.2,
    },
    oscB: {
      enabled: true,
      wavetable: 'triangle' as const,
      wtPos: 0.35,
      octave: 0,
      semitone: 0,
      fineCents: 4,
      level: 0.46,
      warpMode: 'none' as const,
      warpAmount: 0,
    },
    sub: { enabled: true, shape: 'triangle' as const, octave: -1 as const, level: 0.3 },
    noise: { enabled: true, type: 'key-click' as const, mode: 'one-shot' as const, level: 0.08 },
    randomPhase: true,
    analogDrift: 0.28,
    filter: {
      type: 'lowpass24' as const,
      cutoffHz: 460,
      resonance: 1.9,
      drive: 0.32,
      keytrack: 0.4,
      routing: { a: true, b: true, sub: true, noise: true },
    },
    env1: { attackSec: 0.005, decaySec: 0.42, sustain: 0.28, releaseSec: 0.26 },
    env2: { attackSec: 0.002, decaySec: 0.17, sustain: 0.05, releaseSec: 0.18 },
    lfo1: { shape: 'sine' as const, rateHz: 0.8, syncRate: 'free' as const, mode: 'free' as const, riseSec: 0 },
    lfo2: { shape: 'triangle' as const, rateHz: 2.0, syncRate: 'free' as const, mode: 'trig' as const, riseSec: 0 },
    voicing: {
      mode: 'mono' as const,
      maxVoices: 1,
      glideSec: 0.02,
      legato: false,
      velocityToCutoff: 0.48,
      stereoWidth: 0.1,
    },
  };
  return {
    id: 'tape-pluck',
    name: 'Tape Pluck',
    track: 'bass',
    ...base,
    modMatrix: [{ id: 'mod-1', source: 'env2', destination: 'cutoff', amount: 0.56 }],
    macros: makeStandardMacros(base, {
      m2: { name: 'SNAP', target: 'env2Decay', min: 0.06, max: 0.6, cur: base.env2.decaySec },
      m3: { name: 'DRIFT', target: 'analogDrift', min: 0, max: 0.8, cur: base.analogDrift },
    }),
  };
})();

export const BASS_SYNTH_PRESETS: readonly SynthPatch[] = [
  BASS_SUB_SINE,
  BASS_WARM_ANALOG,
  BASS_TAPE_PLUCK,
];

export const SYNTH_PRESETS_BY_TRACK: Record<SynthTrackId, readonly SynthPatch[]> = {
  chords: CHORD_SYNTH_PRESETS,
  melody: MELODY_SYNTH_PRESETS,
  bass: BASS_SYNTH_PRESETS,
};

export const ALL_SYNTH_PRESETS: readonly SynthPatch[] = [
  ...CHORD_SYNTH_PRESETS,
  ...MELODY_SYNTH_PRESETS,
  ...BASS_SYNTH_PRESETS,
];

export function cloneSynthPatch(patch: SynthPatch): SynthPatch {
  return {
    ...patch,
    oscA: { ...patch.oscA },
    oscB: { ...patch.oscB },
    sub: { ...patch.sub },
    noise: { ...patch.noise },
    filter: {
      ...patch.filter,
      routing: { ...patch.filter.routing },
    },
    env1: { ...patch.env1 },
    env2: { ...patch.env2 },
    lfo1: { ...patch.lfo1 },
    lfo2: { ...patch.lfo2 },
    modMatrix: patch.modMatrix.map((m) => ({ ...m })),
    macros: [
      {
        ...patch.macros[0],
        bindings: patch.macros[0].bindings.map((b) => ({ ...b })),
      },
      {
        ...patch.macros[1],
        bindings: patch.macros[1].bindings.map((b) => ({ ...b })),
      },
      {
        ...patch.macros[2],
        bindings: patch.macros[2].bindings.map((b) => ({ ...b })),
      },
      {
        ...patch.macros[3],
        bindings: patch.macros[3].bindings.map((b) => ({ ...b })),
      },
    ],
    voicing: { ...patch.voicing },
  };
}

export function getSynthPreset(
  track: SynthTrackId,
  presetId: string,
): SynthPatch {
  const list = SYNTH_PRESETS_BY_TRACK[track];
  const found = list.find((p) => p.id === presetId) ?? list[0];
  return cloneSynthPatch(found);
}

export function createDefaultSynthState(
  melodyInstrument: MelodyInstrumentId = 'lofi-bell',
): SynthState {
  return {
    chords: cloneSynthPatch(CHORD_SYNTH_PRESETS[0]),
    melody: getSynthPreset('melody', melodyInstrument),
    bass: cloneSynthPatch(BASS_SYNTH_PRESETS[1]),
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pickEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof raw === 'string' && allowed.includes(raw as T)
    ? (raw as T)
    : fallback;
}

function num(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return clamp(raw, min, max);
}

function normalizeOsc(
  raw: unknown,
  fallback: OscillatorConfig,
): OscillatorConfig {
  if (!isRecord(raw)) return { ...fallback };
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    wavetable: pickEnum(raw.wavetable, WAVETABLE_IDS, fallback.wavetable),
    wtPos: num(raw.wtPos, fallback.wtPos, 0, 1),
    octave: Math.round(num(raw.octave, fallback.octave, -2, 2)),
    semitone: Math.round(num(raw.semitone, fallback.semitone, -12, 12)),
    fineCents: Math.round(num(raw.fineCents, fallback.fineCents, -50, 50)),
    level: num(raw.level, fallback.level, 0, 1),
    warpMode: pickEnum(raw.warpMode, WARP_MODES, fallback.warpMode),
    warpAmount: num(raw.warpAmount, fallback.warpAmount, 0, 1),
  };
}

function normalizeSub(raw: unknown, fallback: SubOscConfig): SubOscConfig {
  if (!isRecord(raw)) return { ...fallback };
  const octRaw = Math.round(num(raw.octave, fallback.octave, -2, 0));
  const octave: -2 | -1 | 0 = octRaw === -2 ? -2 : octRaw === 0 ? 0 : -1;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    shape: pickEnum(raw.shape, SUB_SHAPES, fallback.shape),
    octave,
    level: num(raw.level, fallback.level, 0, 1),
  };
}

function normalizeNoise(
  raw: unknown,
  fallback: NoiseOscConfig,
): NoiseOscConfig {
  if (!isRecord(raw)) return { ...fallback };
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    type: pickEnum(raw.type, NOISE_TYPES, fallback.type),
    mode: pickEnum(raw.mode, NOISE_MODES, fallback.mode),
    level: num(raw.level, fallback.level, 0, 1),
  };
}

function normalizeFilter(
  raw: unknown,
  fallback: SynthFilterConfig,
): SynthFilterConfig {
  if (!isRecord(raw)) return { ...fallback, routing: { ...fallback.routing } };
  const rt = isRecord(raw.routing) ? raw.routing : {};
  return {
    type: pickEnum(raw.type, FILTER_TYPES, fallback.type),
    cutoffHz: Math.round(num(raw.cutoffHz, fallback.cutoffHz, 40, 18000)),
    resonance: Number(num(raw.resonance, fallback.resonance, 0.3, 18).toFixed(2)),
    drive: num(raw.drive, fallback.drive, 0, 1),
    keytrack: num(raw.keytrack, fallback.keytrack, 0, 1),
    routing: {
      a: typeof rt.a === 'boolean' ? rt.a : fallback.routing.a,
      b: typeof rt.b === 'boolean' ? rt.b : fallback.routing.b,
      sub: typeof rt.sub === 'boolean' ? rt.sub : fallback.routing.sub,
      noise: typeof rt.noise === 'boolean' ? rt.noise : fallback.routing.noise,
    },
  };
}

function normalizeEnv(raw: unknown, fallback: AdsrEnvelope): AdsrEnvelope {
  if (!isRecord(raw)) return { ...fallback };
  return {
    attackSec: num(raw.attackSec, fallback.attackSec, 0.002, 4),
    decaySec: num(raw.decaySec, fallback.decaySec, 0.01, 6),
    sustain: num(raw.sustain, fallback.sustain, 0, 1),
    releaseSec: num(raw.releaseSec, fallback.releaseSec, 0.015, 6),
  };
}

function normalizeLfo(raw: unknown, fallback: LfoConfig): LfoConfig {
  if (!isRecord(raw)) return { ...fallback };
  return {
    shape: pickEnum(raw.shape, LFO_SHAPES, fallback.shape),
    rateHz: num(raw.rateHz, fallback.rateHz, 0.05, 24),
    syncRate: pickEnum(raw.syncRate, LFO_SYNC_RATES, fallback.syncRate),
    mode: pickEnum(raw.mode, LFO_MODES, fallback.mode),
    riseSec: num(raw.riseSec, fallback.riseSec, 0, 2),
  };
}

function normalizeModMatrix(
  raw: unknown,
  fallback: readonly ModRoute[],
): readonly ModRoute[] {
  if (!Array.isArray(raw)) return fallback.map((r) => ({ ...r }));
  const out: ModRoute[] = [];
  for (let i = 0; i < Math.min(raw.length, MAX_MOD_ROUTES); i++) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 32)
        : `mod-${i + 1}`;
    out.push({
      id,
      source: pickEnum(item.source, MOD_SOURCES, 'env2'),
      destination: pickEnum(item.destination, MOD_DESTINATIONS, 'cutoff'),
      amount: Number(num(item.amount, 0.25, -1, 1).toFixed(3)),
    });
  }
  return out;
}

function normalizeMacros(
  raw: unknown,
  fallback: readonly [SynthMacro, SynthMacro, SynthMacro, SynthMacro],
): readonly [SynthMacro, SynthMacro, SynthMacro, SynthMacro] {
  const arr = Array.isArray(raw) ? raw : [];
  const tuple = fallback.map((fb, idx) => {
    const item = arr[idx];
    if (!isRecord(item)) {
      return { ...fb, bindings: fb.bindings.map((b) => ({ ...b })) };
    }
    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 12).toUpperCase()
        : fb.name;
    const bindings: MacroBinding[] = Array.isArray(item.bindings)
      ? item.bindings
          .filter((b): b is Record<string, unknown> => isRecord(b))
          .slice(0, 4)
          .map((b, bIdx) => {
            const fbBind = fb.bindings[bIdx] ?? fb.bindings[0];
            return {
              target: pickEnum(b.target, MACRO_TARGETS, fbBind?.target ?? 'cutoffHz'),
              min: typeof b.min === 'number' && Number.isFinite(b.min) ? b.min : (fbBind?.min ?? 0),
              max: typeof b.max === 'number' && Number.isFinite(b.max) ? b.max : (fbBind?.max ?? 1),
            };
          })
      : fb.bindings.map((b) => ({ ...b }));
    return {
      id: fb.id,
      name,
      value: num(item.value, fb.value, 0, 1),
      bindings:
        bindings.length > 0
          ? bindings
          : fb.bindings.map((b) => ({ ...b })),
    };
  });
  return [tuple[0], tuple[1], tuple[2], tuple[3]];
}

function normalizeVoicing(
  raw: unknown,
  fallback: SynthVoicingConfig,
  track: SynthTrackId,
): SynthVoicingConfig {
  const maxCap = TRACK_MAX_VOICES[track];
  if (!isRecord(raw)) {
    return { ...fallback, maxVoices: clamp(fallback.maxVoices, 1, maxCap) };
  }
  const mode =
    track === 'bass'
      ? raw.mode === 'poly'
        ? 'poly'
        : 'mono'
      : raw.mode === 'mono'
        ? 'mono'
        : 'poly';
  return {
    mode,
    maxVoices: Math.round(num(raw.maxVoices, fallback.maxVoices, 1, maxCap)),
    glideSec: num(raw.glideSec, fallback.glideSec, 0, 0.5),
    legato: typeof raw.legato === 'boolean' ? raw.legato : fallback.legato,
    velocityToCutoff: num(raw.velocityToCutoff, fallback.velocityToCutoff, 0, 1),
    stereoWidth: num(raw.stereoWidth, fallback.stereoWidth, 0, 1),
  };
}

export function normalizeSynthPatch(
  raw: unknown,
  fallback: SynthPatch,
  track: SynthTrackId,
): SynthPatch {
  if (!isRecord(raw)) return cloneSynthPatch(fallback);
  const presetMatch =
    typeof raw.id === 'string'
      ? SYNTH_PRESETS_BY_TRACK[track].find((p) => p.id === raw.id)
      : undefined;
  const base = presetMatch ?? fallback;
  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 40)
        : base.id,
    name:
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim().slice(0, 32)
        : base.name,
    track,
    oscA: normalizeOsc(raw.oscA, base.oscA),
    oscB: normalizeOsc(raw.oscB, base.oscB),
    sub: normalizeSub(raw.sub, base.sub),
    noise: normalizeNoise(raw.noise, base.noise),
    randomPhase:
      typeof raw.randomPhase === 'boolean' ? raw.randomPhase : base.randomPhase,
    analogDrift: num(raw.analogDrift, base.analogDrift, 0, 1),
    filter: normalizeFilter(raw.filter, base.filter),
    env1: normalizeEnv(raw.env1, base.env1),
    env2: normalizeEnv(raw.env2, base.env2),
    lfo1: normalizeLfo(raw.lfo1, base.lfo1),
    lfo2: normalizeLfo(raw.lfo2, base.lfo2),
    modMatrix: normalizeModMatrix(raw.modMatrix, base.modMatrix),
    macros: normalizeMacros(raw.macros, base.macros),
    voicing: normalizeVoicing(raw.voicing, base.voicing, track),
  };
}
