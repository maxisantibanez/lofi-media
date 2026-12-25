export const FX_BUS_IDS = [
  'chords',
  'bass',
  'melody',
  'drums',
  'master',
] as const;

/** The built-in buses, or the id of an added track. */
export type FxBusId = string;

export const FX_CATEGORIES = [
  'LO-FI TEXTURE',
  'DYNAMICS',
  'FILTER & TONE',
  'MOD & SPACE',
  'MASTER',
] as const;

export type FxCategory = (typeof FX_CATEGORIES)[number];

export type FxPluginType =
  | 'tape'
  | 'bitcrusher'
  | 'vinyl-noise'
  | 'saturator'
  | 'sidechain'
  | 'compressor'
  | 'transient-shaper'
  | 'dj-filter'
  | 'eq'
  | 'auto-filter'
  | 'tape-delay'
  | 'lofi-reverb'
  | 'juno-chorus'
  | 'tremolo-autopan'
  | 'phaser'
  | 'soft-clipper'
  | 'stereo-imager';

export interface FxStereoTelemetry {
  readonly l: number;
  readonly r: number;
  readonly correlation: number;
  readonly width: number;
  readonly samplesL: Float32Array | null;
  readonly samplesR: Float32Array | null;
}

export type FxParamKind = 'knob' | 'select';

export interface FxParamOption {
  readonly value: number;
  readonly label: string;
}

export interface FxParamDef {
  readonly key: string;
  readonly label: string;
  readonly kind?: FxParamKind;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
  readonly scale?: 'linear' | 'log';
  readonly bipolar?: boolean;
  readonly large?: boolean;
  readonly options?: readonly FxParamOption[];
  readonly format: (value: number) => string;
}

export interface FxInstance {
  readonly id: string;
  readonly type: FxPluginType;
  readonly enabled: boolean;
  readonly params: Readonly<Record<string, number>>;
}

export type FxRackState = Record<FxBusId, readonly FxInstance[]>;

export interface FxPluginMeta {
  readonly type: FxPluginType;
  readonly name: string;
  readonly shortName: string;
  readonly category: FxCategory;
  readonly tagline: string;
  readonly params: readonly FxParamDef[];
  readonly defaultParams: Readonly<Record<string, number>>;
}

export type StudioView = 'perform' | 'synth' | 'fx' | 'mix';
export type PerformDeckMode = 'Chords' | 'Melody' | 'Drums';
/** Kind of track a sound is made for. */
export type SynthTrackId = 'chords' | 'melody' | 'bass';
