import type { FxRackState } from './fx';
import type { SynthState } from './synth';

export const COMP_PATTERNS = [
  'hold',
  'push',
  'double',
  'syncopated',
  'charleston',
  'offbeat',
  'broken',
] as const;
export type CompPattern = (typeof COMP_PATTERNS)[number];

export const BASS_STYLES = [
  'sustain',
  'pulse',
  'octaves',
  'syncopated',
  'walking',
] as const;
export type BassStyle = (typeof BASS_STYLES)[number];

export interface ChordSlot {
  readonly locked?: boolean;
  readonly compPattern?: CompPattern;
  readonly id: string;
  readonly symbol: string;
  readonly beats: number;
  readonly octaveOffset: number;
  readonly muted: boolean;
}

export interface HumanizeParams {
  readonly strumMs: number;
  readonly timingJitterMs: number;
  readonly swing: number;
  readonly velocityVariance: number;
  readonly seed: number;
}

export interface FxParams {
  readonly lpfCutoffHz: number;
  readonly tapeWobble: number;
  readonly vinylNoise: number;
  readonly reverbWet: number;
}

export interface ResolvedChord {
  readonly compPattern?: ChordSlot['compPattern'];
  readonly slotId: string;
  readonly symbol: string;
  readonly root: string;
  readonly bassNote: string;
  readonly bassMidi: number;
  readonly voicingNotes: readonly string[];
  readonly voicingMidis: readonly number[];
  readonly startBeat: number;
  readonly durationBeats: number;
  readonly muted: boolean;
  /** Place in its own pattern, which seeds the generated melody wherever the chord lands. */
  readonly patternBeat?: number;
}

export interface HumanizedNoteEvent {
  readonly midi: number;
  readonly note: string;
  readonly timeSec: number;
  readonly durationSec: number;
  readonly velocity: number;
  readonly offsetSec: number;
  readonly slotIndex: number;
  readonly slotId: string;
  readonly track: 'chords' | 'bass';
}

export interface Preset {
  readonly id: string;
  readonly name: string;
  readonly mood: string;
  readonly bpm: number;
  readonly key: string;
  readonly slots: readonly ChordSlot[];
  readonly humanize?: Partial<HumanizeParams>;
  readonly fx?: Partial<FxParams>;
  readonly groove?: {
    readonly verse: string;
    readonly chorus: string;
    readonly bass: BassStyle;
  };
  readonly drumKit?: string;
  readonly sounds?: {
    readonly chords: string;
    readonly melody: string;
    readonly bass: string;
  };
}

export type MelodyInstrumentId =
  | 'lofi-bell'
  | 'jazz-vibes'
  | 'tape-flute'
  | 'nylon-pluck'
  | 'vhs-synth'
  | 'wurli-lead';

export interface PianoRollNote {
  id: string;
  midi: number;
  startBeat: number;
  durationBeats: number;
  velocity: number;
  voice?: 'chords' | 'bass';
}

export interface Melody {
  notes?: PianoRollNote[];
  enabled: boolean;
  instrument: MelodyInstrumentId;
  density: number;
  style: 'sparse' | 'pentatonic' | 'arp';
  seed: number;
  lockedSlots: string[];
  phrases: Record<string, (number | null)[]>;
}

export const channels = ['KICK', 'SNARE', 'RIM', 'CH', 'OH'] as const;
export type Channel = (typeof channels)[number];
export interface Drums {
  enabled: boolean;
  drumSwing: number;
  snareLaybackMs: number;
  /** One digit per sixteenth: 0 rest, 1 hit, 2 ghost, 3 accent. Whole bars, up to four. */
  pattern: Record<Channel, string>;
  variation?: number;
  fillEvery?: number;
}
export const tracks = ['chords', 'bass', 'melody', 'drums'] as const;
/** What a track plays, and so which patterns and editors it takes. */
export type Track = (typeof tracks)[number];
/** The four tracks of a default song have their kind as id. */
export interface TrackInfo {
  readonly id: string;
  readonly kind: Track;
  readonly name: string;
  /** Drum tracks only; the default one plays the kit of the project. */
  readonly kit?: string;
}
export interface ChannelStripMix {
  volume: number;
  muted: boolean;
  pan: number;
  solo: boolean;
}
export interface MasterMix {
  volume: number;
  muted: boolean;
}
/** By track id. */
export type Mixer = Record<string, ChannelStripMix>;

export type BendMode = 'global' | 'retrigger' | 'mpe';
/**
 * Where the pitch may go. `key`: chord notes glide between notes of the key.
 * `tape`: chords, bass and melody drift together. `free`: chords follow the bare curve.
 */
export type BendTuning = 'key' | 'tape' | 'free';
export interface Bend {
  enabled: boolean;
  mode: BendMode;
  /** Missing in older files, which open as `key`. */
  tuning?: BendTuning;
  /** Seconds to reach the next note in `key`. */
  glide?: number;
  shape: string;
  /** Replaces the heights of the shape's points after a manual edit. */
  heights?: number[];
  lengthBeats: number;
  cycles: number;
  /** Semitones reached by a point at full height. */
  depth: number;
  chance: number;
  random: number;
}

/** What the editors work on: the open pattern of every track. */
export interface LiveContent {
  readonly slots: readonly ChordSlot[];
  readonly customChordNotes?: PianoRollNote[] | null;
  readonly bend: Bend;
  readonly bassStyle: BassStyle;
  /** Hand-drawn bass line; without it the bass follows the chords. */
  readonly bassNotes?: PianoRollNote[] | null;
  readonly melody: Melody;
  readonly drums: Drums;
}
/** The open pattern of a track has no content here: it lives at the top level of the state. */
export interface Pattern {
  readonly id: string;
  readonly track: Track;
  readonly name: string;
  /** Loop length of hand-drawn bass and melody notes. */
  readonly beats?: number;
  readonly content?: Partial<LiveContent>;
}
export interface Clip {
  readonly id: string;
  readonly patternId: string;
  /** Id of the track it plays on; without it, the default track of its pattern. */
  readonly track?: string;
  readonly start: number;
  readonly length: number;
  /** Beats of the pattern skipped at the start; the pattern repeats to fill the clip. */
  readonly offset?: number;
  readonly muted?: boolean;
  /** Ends a drum clip with a fill. */
  readonly fill?: boolean;
}
export interface Marker {
  readonly beat: number;
  readonly name: string;
}
export interface AutomationPoint {
  readonly beat: number;
  readonly value: number;
}
export interface Song {
  /** From top to bottom; without it, the four default ones. */
  readonly tracks?: readonly TrackInfo[];
  /** Pattern each track works on, once there are several of a kind. */
  readonly opens?: Readonly<Record<string, string>>;
  /** Pattern of each kind that the editors show, whose content is the live one. */
  readonly active: Readonly<Record<Track, string>>;
  readonly patterns: readonly Pattern[];
  readonly clips: readonly Clip[];
  readonly markers: readonly Marker[];
  /** Normalized values in song beats. */
  readonly automation: Readonly<Record<string, readonly AutomationPoint[]>>;
}

export interface SerializedLabState extends LiveContent {
  readonly song: Song;
  readonly drumKit: string;
  readonly mix: Mixer;
  readonly masterMix: MasterMix;
  readonly fxRack: FxRackState;
  readonly synths: SynthState;
  readonly bpm: number;
  readonly key: string;
  readonly activePresetId: string | null;
  readonly voiceLeading: boolean;
  readonly slots: readonly ChordSlot[];
  readonly humanize: HumanizeParams;
  readonly fx: FxParams;
}
