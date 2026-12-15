import type { FxRackState } from './fx';
import type { SynthState } from './synth';

export interface ChordSlot {
  readonly locked?: boolean;
  readonly compPattern?: 'hold' | 'push' | 'double' | 'syncopated';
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
  pattern: Record<Channel, string>;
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

export interface SerializedLabState {
  readonly customChordNotes?: PianoRollNote[] | null;
  readonly melody: Melody;
  readonly drums: Drums;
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
