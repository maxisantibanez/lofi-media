import type { SynthTrackId } from './fx';

export const WAVETABLE_IDS = [
  'sine',
  'triangle',
  'saw',
  'square',
  'rhodes',
  'organ',
  'bell',
  'vocal',
  'digital',
  'glass',
  'choir',
  'nylon',
  'electric',
  'muted',
] as const;
export type WavetableId = (typeof WAVETABLE_IDS)[number];

export const WARP_MODES = ['none', 'pwm', 'fm'] as const;
export type WarpMode = (typeof WARP_MODES)[number];

export const SUB_SHAPES = ['sine', 'triangle'] as const;
export type SubShape = (typeof SUB_SHAPES)[number];

export const NOISE_TYPES = ['white', 'pink', 'tape-air', 'key-click'] as const;
export type NoiseType = (typeof NOISE_TYPES)[number];

export const NOISE_MODES = ['loop', 'one-shot'] as const;
export type NoiseMode = (typeof NOISE_MODES)[number];

export const FILTER_TYPES = [
  'lowpass12',
  'lowpass24',
  'highpass',
  'bandpass',
] as const;
export type SynthFilterType = (typeof FILTER_TYPES)[number];

export const LFO_SHAPES = ['sine', 'triangle', 'ramp', 'random'] as const;
export type LfoShape = (typeof LFO_SHAPES)[number];

export const LFO_SYNC_RATES = ['free', '1/4', '1/8', '1/2', '1m'] as const;
export type LfoSyncRate = (typeof LFO_SYNC_RATES)[number];

export const LFO_MODES = ['free', 'trig', 'env'] as const;
export type LfoMode = (typeof LFO_MODES)[number];

export const MOD_SOURCES = [
  'env2',
  'lfo1',
  'lfo2',
  'velocity',
  'keytrack',
  'random',
] as const;
export type ModSource = (typeof MOD_SOURCES)[number];

export const MOD_DESTINATIONS = [
  'cutoff',
  'wtPos',
  'finePitch',
  'pan',
  'level',
  'warp',
] as const;
export type ModDestination = (typeof MOD_DESTINATIONS)[number];

export const MAX_MOD_ROUTES = 8;

export const MACRO_TARGETS = [
  'cutoffHz',
  'resonance',
  'filterDrive',
  'oscAWtPos',
  'oscBWtPos',
  'oscBLevel',
  'oscAWarp',
  'oscBWarp',
  'subLevel',
  'noiseLevel',
  'analogDrift',
  'stereoWidth',
  'env1Attack',
  'env1Release',
  'env2Decay',
  'lfo1Rate',
] as const;
export type MacroTarget = (typeof MACRO_TARGETS)[number];

export interface OscillatorConfig {
  readonly enabled: boolean;
  readonly wavetable: WavetableId;
  readonly wtPos: number;
  readonly octave: number;
  readonly semitone: number;
  readonly fineCents: number;
  readonly level: number;
  readonly warpMode: WarpMode;
  readonly warpAmount: number;
}

export interface SubOscConfig {
  readonly enabled: boolean;
  readonly shape: SubShape;
  readonly octave: -2 | -1 | 0;
  readonly level: number;
}

export interface NoiseOscConfig {
  readonly enabled: boolean;
  readonly type: NoiseType;
  readonly mode: NoiseMode;
  readonly level: number;
}

export interface SynthFilterRouting {
  readonly a: boolean;
  readonly b: boolean;
  readonly sub: boolean;
  readonly noise: boolean;
}

export interface SynthFilterConfig {
  readonly type: SynthFilterType;
  readonly cutoffHz: number;
  readonly resonance: number;
  readonly drive: number;
  readonly keytrack: number;
  readonly routing: SynthFilterRouting;
}

export interface AdsrEnvelope {
  readonly attackSec: number;
  readonly decaySec: number;
  readonly sustain: number;
  readonly releaseSec: number;
}

export interface LfoConfig {
  readonly shape: LfoShape;
  readonly rateHz: number;
  readonly syncRate: LfoSyncRate;
  readonly mode: LfoMode;
  readonly riseSec: number;
}

export interface ModRoute {
  readonly id: string;
  readonly source: ModSource;
  readonly destination: ModDestination;
  readonly amount: number;
}

export interface MacroBinding {
  readonly target: MacroTarget;
  readonly min: number;
  readonly max: number;
}

export interface SynthMacro {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly bindings: readonly MacroBinding[];
}

export interface SynthVoicingConfig {
  readonly mode: 'poly' | 'mono';
  readonly maxVoices: number;
  readonly glideSec: number;
  readonly legato: boolean;
  readonly velocityToCutoff: number;
  readonly stereoWidth: number;
}

export interface SynthPatch {
  readonly id: string;
  readonly name: string;
  readonly track: SynthTrackId;
  readonly oscA: OscillatorConfig;
  readonly oscB: OscillatorConfig;
  readonly sub: SubOscConfig;
  readonly noise: NoiseOscConfig;
  readonly randomPhase: boolean;
  readonly analogDrift: number;
  readonly filter: SynthFilterConfig;
  readonly env1: AdsrEnvelope;
  readonly env2: AdsrEnvelope;
  readonly lfo1: LfoConfig;
  readonly lfo2: LfoConfig;
  readonly modMatrix: readonly ModRoute[];
  readonly macros: readonly [SynthMacro, SynthMacro, SynthMacro, SynthMacro];
  readonly voicing: SynthVoicingConfig;
}

/** By track id. */
export type SynthState = Record<string, SynthPatch>;

export const TRACK_MAX_VOICES: Record<SynthTrackId, number> = {
  chords: 8,
  melody: 6,
  bass: 1,
};
