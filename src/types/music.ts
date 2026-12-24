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
export type Track = (typeof tracks)[number];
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
export type Mixer = Record<Track, ChannelStripMix>;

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

export interface SectionContent {
  readonly slots: readonly ChordSlot[];
  readonly customChordNotes?: PianoRollNote[] | null;
  readonly melody: Melody;
  readonly drums: Drums;
  readonly bassStyle: BassStyle;
  readonly bend: Bend;
}
/** The section being edited has no content here: it lives at the top level of the state. */
export interface SongSection {
  readonly id: string;
  readonly name: string;
  readonly content?: SectionContent;
}
export interface AutomationPoint {
  readonly beat: number;
  readonly value: number;
}
export interface SongBlock {
  readonly id: string;
  readonly sectionId: string;
  readonly muted: readonly Track[];
  readonly fill: boolean;
  /** Normalized values, with beats counted from the start of the block. */
  readonly automation: Readonly<Record<string, readonly AutomationPoint[]>>;
}
export interface Song {
  readonly activeId: string;
  readonly sections: readonly SongSection[];
  readonly blocks: readonly SongBlock[];
}

export interface SerializedLabState extends SectionContent {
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
