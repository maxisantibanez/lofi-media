export interface ChordSlot {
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

export interface SerializedLabState {
  readonly bpm: number;
  readonly key: string;
  readonly activePresetId: string | null;
  readonly voiceLeading: boolean;
  readonly slots: readonly ChordSlot[];
  readonly humanize: HumanizeParams;
  readonly fx: FxParams;
}
