import {
  FX_CATEGORIES,
  type FxCategory,
  type FxInstance,
  type FxParamDef,
  type FxPluginMeta,
  type FxPluginType,
  type FxRackState,
} from '../../types/fx';
import type { FxParams } from '../../types/music';
import { clamp } from './dspUtils';
import { createBitcrusherPlugin } from './plugins/bitcrusher';
import { createDjFilterPlugin } from './plugins/djFilter';
import { createLofiReverbPlugin } from './plugins/lofiReverb';
import { createSaturatorPlugin } from './plugins/saturator';
import { createSidechainPlugin } from './plugins/sidechain';
import { createSoftClipperPlugin } from './plugins/softClipper';
import { createTapePlugin } from './plugins/tape';
import { createTapeDelayPlugin } from './plugins/tapeDelay';
import { createVinylNoisePlugin } from './plugins/vinylNoise';
import { createEqPlugin } from './plugins/eq';
import { createCompressorPlugin } from './plugins/compressor';
import { createTransientShaperPlugin } from './plugins/transientShaper';
import {
  createAutoFilterPlugin,
  createChorusPlugin,
  createPhaserPlugin,
  createTremoloPlugin,
} from './plugins/modulation';
import { createStereoImagerPlugin } from './plugins/stereoImager';
import type { FxDspNode } from './types';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const hz = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}Hz`;
const dbFmt = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}dB`;

const DELAY_SYNC_OPTIONS = [
  { value: 0, label: 'MS' },
  { value: 1, label: '1/8' },
  { value: 2, label: '1/8.' },
  { value: 3, label: '1/4' },
  { value: 4, label: '1/4.' },
] as const;

const SIDECHAIN_RATE_OPTIONS = [
  { value: 0, label: '1/2' },
  { value: 1, label: '1/4' },
  { value: 2, label: '1/8' },
] as const;

function buildDefaultParams(
  defs: FxPluginMeta['params'],
): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const def of defs) {
    out[def.key] = def.defaultValue;
  }
  return out;
}

const TAPE_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'wow',
    label: 'Wow',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.32,
    format: pct,
  },
  {
    key: 'flutter',
    label: 'Flutter',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.18,
    format: pct,
  },
  {
    key: 'tone',
    label: 'Tone',
    min: 400,
    max: 16000,
    step: 10,
    defaultValue: 2800,
    scale: 'log',
    format: hz,
  },
  {
    key: 'saturation',
    label: 'Sat',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.22,
    format: pct,
  },
  {
    key: 'mix',
    label: 'Mix',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 1,
    format: pct,
  },
];

const BITCRUSHER_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'bitDepth',
    label: 'Bits',
    min: 4,
    max: 16,
    step: 0.5,
    defaultValue: 10,
    format: (v) => `${v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)}b`,
  },
  {
    key: 'sampleRate',
    label: 'Rate',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.35,
    format: (v) => `${(44.1 * Math.pow(0.05, v)).toFixed(1)}k`,
  },
  {
    key: 'mix',
    label: 'Mix',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.85,
    format: pct,
  },
];

const SATURATOR_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'drive',
    label: 'Drive',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.42,
    format: pct,
  },
  {
    key: 'tone',
    label: 'Tone',
    min: 800,
    max: 18000,
    step: 10,
    defaultValue: 7500,
    scale: 'log',
    format: hz,
  },
  {
    key: 'output',
    label: 'Out',
    min: -12,
    max: 6,
    step: 0.5,
    defaultValue: 0,
    bipolar: true,
    format: dbFmt,
  },
  {
    key: 'mix',
    label: 'Mix',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 1,
    format: pct,
  },
];

const DJ_FILTER_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'cutoff',
    label: 'Cutoff',
    min: -1,
    max: 1,
    step: 0.01,
    defaultValue: 0,
    bipolar: true,
    large: true,
    format: (v) => {
      if (Math.abs(v) < 0.02) return 'CENTER';
      const amt = Math.round(Math.abs(v) * 100);
      return v < 0 ? `LPF ${amt}%` : `HPF ${amt}%`;
    },
  },
  {
    key: 'resonance',
    label: 'Reso',
    min: 0.5,
    max: 12,
    step: 0.1,
    defaultValue: 1.6,
    format: (v) => `Q ${v.toFixed(1)}`,
  },
];

const SIDECHAIN_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'rate',
    label: 'Rate',
    kind: 'select',
    min: 0,
    max: 2,
    step: 1,
    defaultValue: 1,
    options: SIDECHAIN_RATE_OPTIONS,
    format: (v) =>
      SIDECHAIN_RATE_OPTIONS[Math.round(clamp(v, 0, 2))]?.label ?? '1/4',
  },
  {
    key: 'depth',
    label: 'Depth',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.55,
    format: pct,
  },
  {
    key: 'shape',
    label: 'Shape',
    min: 0.5,
    max: 3.5,
    step: 0.05,
    defaultValue: 1.4,
    format: (v) => `${v.toFixed(2)}x`,
  },
];

const TAPE_DELAY_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'sync',
    label: 'Sync',
    kind: 'select',
    min: 0,
    max: 4,
    step: 1,
    defaultValue: 2,
    options: DELAY_SYNC_OPTIONS,
    format: (v) =>
      DELAY_SYNC_OPTIONS[Math.round(clamp(v, 0, 4))]?.label ?? '1/8.',
  },
  {
    key: 'time',
    label: 'Time',
    min: 60,
    max: 900,
    step: 5,
    defaultValue: 340,
    format: (v) => `${Math.round(v)}ms`,
  },
  {
    key: 'feedback',
    label: 'Fdbk',
    min: 0,
    max: 0.85,
    step: 0.01,
    defaultValue: 0.38,
    format: pct,
  },
  {
    key: 'tone',
    label: 'Tone',
    min: 600,
    max: 10000,
    step: 10,
    defaultValue: 2600,
    scale: 'log',
    format: hz,
  },
  {
    key: 'wow',
    label: 'Wow',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.28,
    format: pct,
  },
  {
    key: 'mix',
    label: 'Mix',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.32,
    format: pct,
  },
];

const LOFI_REVERB_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'decay',
    label: 'Decay',
    min: 0.3,
    max: 8,
    step: 0.1,
    defaultValue: 2.8,
    format: (v) => `${v.toFixed(1)}s`,
  },
  {
    key: 'damping',
    label: 'Damp',
    min: 600,
    max: 12000,
    step: 10,
    defaultValue: 3800,
    scale: 'log',
    format: hz,
  },
  {
    key: 'preDelay',
    label: 'Pre-Dly',
    min: 0,
    max: 0.15,
    step: 0.002,
    defaultValue: 0.03,
    format: (v) => `${Math.round(v * 1000)}ms`,
  },
  {
    key: 'mix',
    label: 'Mix',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.34,
    format: pct,
  },
];

const SOFT_CLIPPER_PARAMS: FxPluginMeta['params'] = [
  {
    key: 'drive',
    label: 'Drive',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.18,
    format: pct,
  },
  {
    key: 'ceiling',
    label: 'Ceiling',
    min: -12,
    max: -0.3,
    step: 0.1,
    defaultValue: -1,
    format: (v) => `${v.toFixed(1)}dB`,
  },
  {
    key: 'softness',
    label: 'Knee',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.55,
    format: pct,
  },
];

function knob(
  key: string,
  label: string,
  defaultValue: number,
  min = 0,
  max = 1,
  step = 0.01,
  format: FxParamDef['format'] = pct,
): FxParamDef {
  return {
    key,
    label,
    defaultValue,
    min,
    max,
    step,
    format,
    bipolar: min < 0 && max === -min,
  };
}
function choice(
  key: string,
  label: string,
  labels: string[],
  defaultValue = 0,
): FxParamDef {
  return {
    ...knob(
      key,
      label,
      defaultValue,
      0,
      labels.length - 1,
      1,
      (v) => labels[Math.round(v)],
    ),
    kind: 'select',
    options: labels.map((label, value) => ({ label, value })),
  };
}
function plugin(
  type: FxPluginType,
  name: string,
  shortName: string,
  category: FxCategory,
  tagline: string,
  params: FxParamDef[],
): FxPluginMeta {
  return {
    type,
    name,
    shortName,
    category,
    tagline,
    params,
    defaultParams: buildDefaultParams(params),
  };
}
const rate = knob(
  'rate',
  'Rate',
  0.6,
  0.05,
  12,
  0.05,
  (v) => `${v.toFixed(2)}Hz`,
);
const depth = knob('depth', 'Depth', 0.55);
const sync = choice('sync', 'Sync', ['Hz', '1m', '1/2', '1/4', '1/8']);
const ms = (v: number) => `${Math.round(v * 1000)}ms`;
const toneBand = (key: string, value: number) =>
  knob(key, key, value, -12, 12, 0.5, dbFmt);

export const FX_PLUGINS: Record<FxPluginType, FxPluginMeta> = {
  'vinyl-noise': plugin(
    'vinyl-noise',
    'Vinyl Noise',
    'NOISE',
    'LO-FI TEXTURE',
    'Surface & air',
    [
      choice('texture', 'Bed', ['Vinyl', 'Tape Hiss', 'Rain', 'Room']),
      choice('follow', 'Follow', ['Off', 'On'], 1),
      knob('volume', 'Volume', 0.3),
      knob('tone', 'Tone', 3200, 600, 14000, 50, hz),
    ],
  ),
  eq: plugin('eq', 'Tilt EQ', 'EQ', 'FILTER & TONE', 'Three-band contour', [
    choice('mode', 'Mode', ['3-Band', 'Tilt']),
    toneBand('low', 1.5),
    toneBand('mid', -1),
    toneBand('high', 1),
    knob('hpf', 'HPF', 30, 20, 400, 1, hz),
    knob('tilt', 'Tilt', 0, -1),
  ]),
  compressor: plugin(
    'compressor',
    'SP-303 Glue',
    'COMP',
    'DYNAMICS',
    'Parallel compressor',
    [
      knob('threshold', 'Thresh', -20, -48, 0, 0.5, dbFmt),
      knob('ratio', 'Ratio', 4, 1, 20, 0.5, (v) => `${v}:1`),
      knob('attack', 'Attack', 0.012, 0.001, 0.2, 0.001, ms),
      knob('release', 'Release', 0.18, 0.03, 1, 0.01, ms),
      knob('makeup', 'Makeup', 3, 0, 18, 0.5, dbFmt),
      knob('mix', 'Mix', 0.85),
    ],
  ),
  'transient-shaper': plugin(
    'transient-shaper',
    'Transient',
    'SHAPE',
    'DYNAMICS',
    'Attack / sustain',
    [knob('attack', 'Attack', 0, -1), knob('sustain', 'Sustain', 0, -1)],
  ),
  'auto-filter': plugin(
    'auto-filter',
    'Auto Filter',
    'AUTO',
    'FILTER & TONE',
    'Resonant sweep',
    [
      sync,
      { ...knob('cutoff', 'Cutoff', 1500, 80, 12000, 10, hz), scale: 'log' },
      knob('resonance', 'Reso', 2, 0.5, 12, 0.1, (v) => `Q ${v.toFixed(1)}`),
      rate,
      depth,
    ],
  ),
  'juno-chorus': plugin(
    'juno-chorus',
    'Juno Chorus',
    'JUNO',
    'MOD & SPACE',
    'Stereo ensemble',
    [
      choice('mode', 'Mode', ['I', 'II']),
      rate,
      depth,
      knob('mix', 'Mix', 0.42),
    ],
  ),
  'tremolo-autopan': plugin(
    'tremolo-autopan',
    'Trem / Pan',
    'PAN',
    'MOD & SPACE',
    'Stereo oscillator',
    [
      choice('mode', 'Mode', ['Tremolo', 'Auto-Pan']),
      sync,
      rate,
      depth,
      knob('phase', 'Phase', 0, 0, 180, 1, (v) => `${v}°`),
    ],
  ),
  phaser: plugin(
    'phaser',
    'Phaser',
    'PHASE',
    'MOD & SPACE',
    'All-pass cascade',
    [
      choice('stages', 'Stages', ['4', '6']),
      rate,
      depth,
      knob('feedback', 'Feedback', 0.3, 0, 0.85),
    ],
  ),
  'stereo-imager': plugin(
    'stereo-imager',
    'Stereo Imager',
    'IMAGE',
    'MASTER',
    'Mid / side matrix',
    [
      knob('width', 'Width', 1, 0, 2),
      knob('crossover', 'Mono bass', 110, 60, 250, 1, hz),
    ],
  ),
  tape: {
    type: 'tape',
    name: 'Cassette Tape',
    shortName: 'TAPE',
    category: 'LO-FI TEXTURE',
    tagline: 'Warm reel flutter & tone head',
    params: TAPE_PARAMS,
    defaultParams: buildDefaultParams(TAPE_PARAMS),
  },
  bitcrusher: {
    type: 'bitcrusher',
    name: 'SP-1200 Crusher',
    shortName: 'CRUSH',
    category: 'LO-FI TEXTURE',
    tagline: 'Retro 12-bit DAC decimation',
    params: BITCRUSHER_PARAMS,
    defaultParams: buildDefaultParams(BITCRUSHER_PARAMS),
  },
  saturator: {
    type: 'saturator',
    name: 'Tube Drive',
    shortName: 'TUBE',
    category: 'DYNAMICS',
    tagline: 'Asymmetric triode warmth',
    params: SATURATOR_PARAMS,
    defaultParams: buildDefaultParams(SATURATOR_PARAMS),
  },
  'dj-filter': {
    type: 'dj-filter',
    name: 'DJ Filter',
    shortName: 'DJ FLT',
    category: 'FILTER & TONE',
    tagline: 'Bipolar LPF ← → HPF sweep',
    params: DJ_FILTER_PARAMS,
    defaultParams: buildDefaultParams(DJ_FILTER_PARAMS),
  },
  sidechain: {
    type: 'sidechain',
    name: 'Duck Pump',
    shortName: 'PUMP',
    category: 'DYNAMICS',
    tagline: 'Tempo-locked sidechain duck',
    params: SIDECHAIN_PARAMS,
    defaultParams: buildDefaultParams(SIDECHAIN_PARAMS),
  },
  'tape-delay': {
    type: 'tape-delay',
    name: 'Tape Delay',
    shortName: 'DELAY',
    category: 'MOD & SPACE',
    tagline: 'Dub echo with analog wobble',
    params: TAPE_DELAY_PARAMS,
    defaultParams: buildDefaultParams(TAPE_DELAY_PARAMS),
  },
  'lofi-reverb': {
    type: 'lofi-reverb',
    name: 'Lo-Fi Reverb',
    shortName: 'VERB',
    category: 'MOD & SPACE',
    tagline: 'Warm damped spring chamber',
    params: LOFI_REVERB_PARAMS,
    defaultParams: buildDefaultParams(LOFI_REVERB_PARAMS),
  },
  'soft-clipper': {
    type: 'soft-clipper',
    name: 'Soft Clipper',
    shortName: 'CLIP',
    category: 'MASTER',
    tagline: 'Analog bus ceiling & punch',
    params: SOFT_CLIPPER_PARAMS,
    defaultParams: buildDefaultParams(SOFT_CLIPPER_PARAMS),
  },
};

export const FX_PLUGIN_LIST: readonly FxPluginMeta[] =
  Object.values(FX_PLUGINS);

export const FX_PLUGINS_BY_CATEGORY: ReadonlyArray<{
  readonly category: FxCategory;
  readonly plugins: readonly FxPluginMeta[];
}> = FX_CATEGORIES.map((category) => ({
  category,
  plugins: FX_PLUGIN_LIST.filter((p) => p.category === category),
}));

export function isFxPluginType(value: unknown): value is FxPluginType {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(FX_PLUGINS, value)
  );
}

export function normalizeFxParam(
  type: FxPluginType,
  key: string,
  value: unknown,
): number {
  const meta = FX_PLUGINS[type];
  const def = meta.params.find((p) => p.key === key);
  if (!def) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return def.defaultValue;
  }
  const clamped = clamp(value, def.min, def.max);
  if (def.kind === 'select') {
    return Math.round(clamped);
  }
  return Number(clamped.toFixed(4));
}

export function normalizeFxParams(
  type: FxPluginType,
  raw: unknown,
): Record<string, number> {
  const meta = FX_PLUGINS[type];
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const result: Record<string, number> = {};
  for (const def of meta.params) {
    result[def.key] = normalizeFxParam(type, def.key, source[def.key]);
  }
  return result;
}

export function createFxInstance(
  type: FxPluginType,
  id: string,
  paramOverrides?: Readonly<Record<string, number>>,
  enabled = true,
): FxInstance {
  return {
    id,
    type,
    enabled,
    params: normalizeFxParams(type, paramOverrides),
  };
}

export function createDefaultFxRack(fx?: Partial<FxParams>): FxRackState {
  const tone = fx?.lpfCutoffHz ?? 2800;
  const wow = fx?.tapeWobble ?? 0.32;
  const reverbWet = fx?.reverbWet ?? 0.34;
  return {
    chords: [],
    bass: [],
    melody: [],
    drums: [],
    master: [
      createFxInstance('tape', 'master-tape-1', {
        tone,
        wow,
        flutter: 0.18,
        saturation: 0.22,
        mix: 1,
      }),
      createFxInstance('lofi-reverb', 'master-lofi-reverb-2', {
        decay: 2.8,
        damping: 3800,
        preDelay: 0.03,
        mix: reverbWet,
      }),
      createFxInstance('soft-clipper', 'master-soft-clipper-3', {
        drive: 0.18,
        ceiling: -1,
        softness: 0.55,
      }),
    ],
  };
}

const FX_BUILDERS: Record<
  FxPluginType,
  (params: Readonly<Record<string, number>>, bpm: number) => FxDspNode
> = {
  'vinyl-noise': createVinylNoisePlugin,
  eq: createEqPlugin,
  compressor: createCompressorPlugin,
  'transient-shaper': createTransientShaperPlugin,
  'auto-filter': createAutoFilterPlugin,
  'juno-chorus': createChorusPlugin,
  'tremolo-autopan': createTremoloPlugin,
  phaser: createPhaserPlugin,
  'stereo-imager': createStereoImagerPlugin,
  tape: createTapePlugin,
  bitcrusher: createBitcrusherPlugin,
  saturator: createSaturatorPlugin,
  'dj-filter': createDjFilterPlugin,
  sidechain: createSidechainPlugin,
  'tape-delay': createTapeDelayPlugin,
  'lofi-reverb': createLofiReverbPlugin,
  'soft-clipper': createSoftClipperPlugin,
};

export function createFxNode(
  type: FxPluginType,
  params: Readonly<Record<string, number>>,
  bpm: number,
): FxDspNode {
  return FX_BUILDERS[type](params, bpm);
}
