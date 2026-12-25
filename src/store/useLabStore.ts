import { deflateSync, inflateSync } from 'fflate';
import { Note } from 'tonal';
import { create } from 'zustand';
import { createChain } from '../data/fxPresets';
import { readUserPatches } from './patchLibrary';
import { DEFAULT_FX, DEFAULT_HUMANIZE, PRESETS } from '../data/presets';
import {
  cloneSynthPatch,
  createDefaultSynthState,
  getSynthPreset,
  normalizeSynthPatch,
  SYNTH_PRESETS_BY_TRACK,
} from '../data/synthPresets';
import { DEFAULT_KIT, DRUM_KITS } from '../engine/drumKits';
import { defaultDrums, patterns } from '../engine/drumEngine';
import {
  FX_PLUGIN_LIST,
  createDefaultFxRack,
  createFxInstance,
  isFxPluginType,
  normalizeFxParam,
  normalizeFxParams,
} from '../engine/fx/fxRegistry';
import {
  clampKeyboardOctave,
  type KeyboardScaleMode,
} from '../engine/keyboardScale';
import { defaultMelody, reroll } from '../engine/melodyEngine';
import { AUTOMATION_KEY, parseFxKey } from '../engine/automation';
import {
  BEND_LENGTHS,
  BEND_RECIPES,
  BEND_SHAPES,
  MAX_BEND_DEPTH,
  defaultBend,
} from '../engine/bend';
import { containsBeat, melodyNotes } from '../engine/roll';
import {
  arrangeSong,
  fromSections,
  singleSection,
  type Block,
  type Section,
  type SectionContent,
  type SectionSong,
} from '../engine/arranger';
import {
  MAX_TRACKS,
  MAX_CLIPS,
  MAX_PATTERNS,
  MAX_SONG_BEATS,
  TRACK_KEYS,
  chordBeats,
  findTrack,
  mainTrack,
  tracksOf,
} from '../engine/song';
import {
  generateProgression,
  type GeneratorSettings,
} from '../engine/chordGenerator';
import { isMelodyInstrumentId } from '../engine/melodyInstruments';
import { resolveProgression } from '../engine/voiceLeading';
import {
  FX_BUS_IDS,
  type FxBusId,
  type FxInstance,
  type FxPluginType,
  type FxRackState,
  type SynthTrackId,
} from '../types/fx';
import {
  BASS_STYLES,
  COMP_PATTERNS,
  channels,
  tracks,
  type AutomationPoint,
  type BassStyle,
  type Bend,
  type ChordSlot,
  type Clip,
  type LiveContent,
  type Marker,
  type Pattern,
  type PianoRollNote,
  type Drums,
  type FxParams,
  type HumanizeParams,
  type MasterMix,
  type Melody,
  type MelodyInstrumentId,
  type Mixer,
  type Preset,
  type SerializedLabState,
  type Song,
  type Track,
  type TrackInfo,
} from '../types/music';
import {
  MAX_MOD_ROUTES,
  type MacroTarget,
  type ModRoute,
  type SynthPatch,
  type SynthState,
} from '../types/synth';

export const MIN_SLOTS = 1;
export const MAX_SLOTS = 16;
export const MIN_BPM = 50;
export const MAX_BPM = 160;
export const MAX_FX_PER_BUS = 10;
/** Notes one piano roll may hold in a saved project. */
export const MAX_NOTES = 4096;
/** Links are read into a buffer of this size, so a longer snapshot is never written. */
const MAX_LINK_JSON = 131072;

export const STUDIO_CHANNELS = [...FX_BUS_IDS, 'mix'] as const;
/** A track by its id, the master or the mixer. */
export type StudioChannel = string;
export type ChannelKind = (typeof STUDIO_CHANNELS)[number];
export type ChannelSubView = 'main' | 'roll' | 'synth' | 'bend' | 'feel' | 'fx';
export type PlayMode = 'section' | 'song';
export const CHANNEL_VIEWS: Record<ChannelKind, readonly ChannelSubView[]> = {
  chords: ['main', 'roll', 'bend', 'synth', 'fx'],
  bass: ['main', 'synth', 'fx'],
  melody: ['main', 'synth', 'fx'],
  drums: ['main', 'fx'],
  master: ['feel', 'fx'],
  mix: [],
};

/** Kind of a channel, or null once its track is gone. */
export const channelKind = (
  song: Pick<Song, 'tracks'>,
  channel: StudioChannel,
): ChannelKind | null =>
  channel === 'master' || channel === 'mix'
    ? channel
    : (findTrack(song, channel)?.kind ?? null);

/** Channels in the order of their number keys. */
export const shortcutChannels = (
  song: Pick<Song, 'tracks'>,
): readonly StudioChannel[] => [
  ...tracksOf(song).map((t) => t.id),
  'master',
  'mix',
];

/** The track of a kind that the editors work on: the selected one, or the first. */
export const trackFor = (
  { song, activeChannel }: Pick<LabState, 'song' | 'activeChannel'>,
  kind: Track,
): string =>
  channelKind(song, activeChannel) === kind
    ? activeChannel
    : (mainTrack(song, kind)?.id ?? kind);

/** The track that Pattern mode plays: the last one selected. */
export const patternTrack = ({
  song,
  activeChannel,
  lastTrack,
}: Pick<LabState, 'song' | 'activeChannel' | 'lastTrack'>):
  | TrackInfo
  | undefined =>
  findTrack(song, activeChannel) ??
  findTrack(song, lastTrack) ??
  tracksOf(song)[0];

export interface LiveNoteInfo {
  readonly note: string;
  readonly keycap: string;
  readonly degree: number;
}

export interface LabState extends SerializedLabState {
  snap: 1 | 0.5 | 0.25;
  playMode: PlayMode;
  selectedClipIds: readonly string[];
  /** Song position where playback starts, in beats. */
  cursorBeat: number;
  loop: { enabled: boolean; start: number; end: number };
  metronome: boolean;
  countIn: boolean;
  /** True while the count-in clicks and no music plays yet. */
  countingIn: boolean;
  /** Whether bend edits reach every section or only the one on screen. */
  bendScope: 'song' | 'section';
  setBendScope: (scope: 'song' | 'section') => void;
  setBend: (patch: Partial<Bend>) => void;
  setBassStyle: (style: BassStyle) => void;
  setDrumKit: (id: string, track?: string) => void;
  generate: (settings: GeneratorSettings) => void;
  setRoll: (track: 'chords' | 'bass' | 'melody', notes: PianoRollNote[] | null) => void;
  setMelody: (patch: Partial<Melody>) => void;
  reroll: () => void;
  setDrums: (patch: Partial<Drums>) => void;
  setMix: (track: string, patch: Partial<Mixer[string]>) => void;
  setMasterMix: (patch: Partial<MasterMix>) => void;
  activeChannel: StudioChannel;
  /** Track selected before the master or the mixer. */
  lastTrack: string;
  channelSubView: ChannelSubView;
  lastViews: Partial<Record<StudioChannel, ChannelSubView>>;
  setActiveChannel: (channel: StudioChannel, view?: ChannelSubView) => void;
  setChannelSubView: (view: ChannelSubView) => void;
  openBusFxRack: (bus: FxBusId) => void;
  openSynthEditor: (track: string) => void;
  addFx: (bus: FxBusId, type: FxPluginType) => void;
  removeFx: (bus: FxBusId, id: string) => void;
  toggleFx: (bus: FxBusId, id: string) => void;
  moveFx: (bus: FxBusId, id: string, direction: -1 | 1) => void;
  updateFxParam: (bus: FxBusId, id: string, key: string, value: number) => void;
  resetFxRack: (bus?: FxBusId) => void;
  loadChain: (bus: FxBusId, index: number) => void;
  loadSynthPreset: (track: string, presetId: string) => void;
  resetSynthPatch: (track: string) => void;
  updateSynthPatch: (
    track: string,
    updater:
      | Partial<Omit<SynthPatch, 'track'>>
      | ((prev: SynthPatch) => Partial<Omit<SynthPatch, 'track'>>),
  ) => void;
  addModRoute: (track: string) => void;
  updateModRoute: (
    track: string,
    routeId: string,
    patch: Partial<Omit<ModRoute, 'id'>>,
  ) => void;
  removeModRoute: (track: string, routeId: string) => void;
  setSynthMacro: (
    track: string,
    index: number,
    patch: { value?: number; name?: string },
  ) => void;
  keyboardPlayEnabled: boolean;
  keyboardScaleMode: KeyboardScaleMode;
  keyboardBaseOctave: number;
  keyboardRecordEnabled: boolean;
  activeLiveKeyCodes: readonly string[];
  lastLiveNote: LiveNoteInfo | null;
  activePadBank: 0 | 1;
  followBank: boolean;
  setKeyboardPlayEnabled: (enabled: boolean) => void;
  setKeyboardScaleMode: (mode: KeyboardScaleMode) => void;
  setKeyboardBaseOctave: (octave: number) => void;
  setKeyboardRecordEnabled: (enabled: boolean) => void;
  setLiveKeyActive: (
    code: string,
    active: boolean,
    info?: LiveNoteInfo,
  ) => void;
  clearLiveKeys: () => void;
  clearMelodyPhrases: () => void;
  recordLiveMelodyStep: (midi: number) => void;
  setActivePadBank: (bank: 0 | 1) => void;
  setFollowBank: (follow: boolean) => void;
  duplicateProgression: () => void;
  duplicatePad: (slotId: string) => void;
  /**
   * `song` counts from the start of the song. `beats` counts inside the open pattern of each
   * track and is missing while another one plays; `beat` is the one of the melody.
   */
  playhead: {
    drum: number;
    melody: number;
    beat?: number;
    song?: number;
    beats?: Partial<Record<Track, number>>;
  };
  /** Files loaded by the user, by `<track>:<channel>`. */
  sampleNames: Record<string, string>;
  readonly selectedSlotId: string;
  readonly activeSlotIndex: number;
  readonly isPlaying: boolean;

  setBpm: (bpm: number) => void;
  setKey: (key: string) => void;
  setVoiceLeading: (enabled: boolean) => void;
  loadPreset: (presetId: string) => void;
  selectSlot: (slotId: string) => void;
  updateSlot: (slotId: string, patch: Partial<Omit<ChordSlot, 'id'>>) => void;
  addSlot: () => void;
  removeSlot: (slotId: string) => void;
  toggleMuteSlot: (slotId: string) => void;
  setHumanize: (patch: Partial<HumanizeParams>) => void;
  setFx: (patch: Partial<FxParams>) => void;
  reseedHumanize: () => void;
  setIsPlaying: (playing: boolean) => void;
  setActiveSlotIndex: (index: number) => void;
  hydrateFromSerialized: (data: SerializedLabState) => void;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function getMacroTargetFromPatch(
  patch: SynthPatch,
  target: MacroTarget,
): number {
  switch (target) {
    case 'cutoffHz':
      return patch.filter.cutoffHz;
    case 'resonance':
      return patch.filter.resonance;
    case 'filterDrive':
      return patch.filter.drive;
    case 'oscAWtPos':
      return patch.oscA.wtPos;
    case 'oscBWtPos':
      return patch.oscB.wtPos;
    case 'oscBLevel':
      return patch.oscB.level;
    case 'oscAWarp':
      return patch.oscA.warpAmount;
    case 'oscBWarp':
      return patch.oscB.warpAmount;
    case 'subLevel':
      return patch.sub.level;
    case 'noiseLevel':
      return patch.noise.level;
    case 'analogDrift':
      return patch.analogDrift;
    case 'stereoWidth':
      return patch.voicing.stereoWidth;
    case 'env1Attack':
      return patch.env1.attackSec;
    case 'env1Release':
      return patch.env1.releaseSec;
    case 'env2Decay':
      return patch.env2.decaySec;
    case 'lfo1Rate':
      return patch.lfo1.rateHz;
  }
}

function applyMacroTargetToPatch(
  patch: SynthPatch,
  target: MacroTarget,
  rawVal: number,
): SynthPatch {
  switch (target) {
    case 'cutoffHz':
      return {
        ...patch,
        filter: {
          ...patch.filter,
          cutoffHz: Math.round(clamp(rawVal, 40, 18000)),
        },
      };
    case 'resonance':
      return {
        ...patch,
        filter: {
          ...patch.filter,
          resonance: Number(clamp(rawVal, 0.3, 18).toFixed(2)),
        },
      };
    case 'filterDrive':
      return {
        ...patch,
        filter: { ...patch.filter, drive: clamp(rawVal, 0, 1) },
      };
    case 'oscAWtPos':
      return {
        ...patch,
        oscA: { ...patch.oscA, wtPos: clamp(rawVal, 0, 1) },
      };
    case 'oscBWtPos':
      return {
        ...patch,
        oscB: { ...patch.oscB, wtPos: clamp(rawVal, 0, 1) },
      };
    case 'oscBLevel':
      return {
        ...patch,
        oscB: { ...patch.oscB, level: clamp(rawVal, 0, 1) },
      };
    case 'oscAWarp':
      return {
        ...patch,
        oscA: { ...patch.oscA, warpAmount: clamp(rawVal, 0, 1) },
      };
    case 'oscBWarp':
      return {
        ...patch,
        oscB: { ...patch.oscB, warpAmount: clamp(rawVal, 0, 1) },
      };
    case 'subLevel':
      return {
        ...patch,
        sub: { ...patch.sub, level: clamp(rawVal, 0, 1) },
      };
    case 'noiseLevel':
      return {
        ...patch,
        noise: { ...patch.noise, level: clamp(rawVal, 0, 1) },
      };
    case 'analogDrift':
      return { ...patch, analogDrift: clamp(rawVal, 0, 1) };
    case 'stereoWidth':
      return {
        ...patch,
        voicing: { ...patch.voicing, stereoWidth: clamp(rawVal, 0, 1) },
      };
    case 'env1Attack':
      return {
        ...patch,
        env1: { ...patch.env1, attackSec: clamp(rawVal, 0.002, 4) },
      };
    case 'env1Release':
      return {
        ...patch,
        env1: { ...patch.env1, releaseSec: clamp(rawVal, 0.015, 6) },
      };
    case 'env2Decay':
      return {
        ...patch,
        env2: { ...patch.env2, decaySec: clamp(rawVal, 0.01, 6) },
      };
    case 'lfo1Rate':
      return {
        ...patch,
        lfo1: { ...patch.lfo1, rateHz: clamp(rawVal, 0.05, 24) },
      };
  }
}

function syncMacrosAfterDirectEdit(
  prevPatch: SynthPatch,
  nextPatch: SynthPatch,
): SynthPatch {
  const updatedMacros = nextPatch.macros.map((macro) => {
    if (macro.bindings.length !== 1) return macro;
    const binding = macro.bindings[0];
    const prevVal = getMacroTargetFromPatch(prevPatch, binding.target);
    const nextVal = getMacroTargetFromPatch(nextPatch, binding.target);
    if (Math.abs(nextVal - prevVal) <= 1e-6) return macro;

    const min = Math.min(binding.min, nextVal);
    const max = Math.max(binding.max, nextVal);
    const span = max - min;
    const nextMacroVal =
      Math.abs(span) > 1e-6 ? clamp((nextVal - min) / span, 0, 1) : macro.value;
    return {
      ...macro,
      value: Number(nextMacroVal.toFixed(4)),
      bindings: [{ ...binding, min, max }],
    };
  });
  return {
    ...nextPatch,
    macros: [
      updatedMacros[0],
      updatedMacros[1],
      updatedMacros[2],
      updatedMacros[3],
    ],
  };
}

export const defaultMasterMix: MasterMix = {
  volume: 1,
  muted: false,
};

export const defaultMix: Mixer = {
  chords: { volume: 1, muted: false, pan: 0, solo: false },
  bass: { volume: 1, muted: false, pan: 0, solo: false },
  melody: { volume: 0.75, muted: false, pan: 0, solo: false },
  drums: { volume: 0.85, muted: false, pan: 0, solo: false },
};

function cloneFxRack(rack: FxRackState): FxRackState {
  return mapValues(rack, (chain) =>
    chain.map((inst) => ({
      id: inst.id,
      type: inst.type,
      enabled: inst.enabled,
      params: normalizeFxParams(inst.type, inst.params),
    })),
  );
}

const mapValues = <T, U>(items: Readonly<Record<string, T>>, change: (item: T) => U) =>
  Object.fromEntries(
    Object.entries(items).map(([id, item]) => [id, change(item)]),
  );
const cloneSynths = (synths: SynthState): SynthState =>
  mapValues(synths, cloneSynthPatch);
const cloneMix = (mix: Mixer): Mixer => mapValues(mix, (strip) => ({ ...strip }));

const PRESET_COMPS = ['charleston', 'hold', 'syncopated', 'push'] as const;

function presetToInitialState(preset: Preset): SerializedLabState {
  const fx: FxParams = { ...DEFAULT_FX, ...(preset.fx ?? {}) };
  const verse: LiveContent = {
    melody: { ...defaultMelody, enabled: true, style: 'sparse' },
    customChordNotes: null,
    drums: {
      ...defaultDrums,
      enabled: true,
      pattern: patterns[preset.groove?.verse ?? 'Boom Bap'],
      variation: 0.35,
    },
    bassStyle: preset.groove?.bass ?? 'syncopated',
    bend: { ...BEND_RECIPES[0].bend, enabled: false },
    slots: preset.slots.map((s, i) => ({
      ...s,
      compPattern: PRESET_COMPS[i % PRESET_COMPS.length],
    })),
  };
  const { live, song } = arrangeSong(verse, preset.groove?.chorus);
  return {
    ...live,
    song,
    mix: cloneMix(defaultMix),
    drumKit: preset.drumKit ?? DEFAULT_KIT,
    masterMix: { ...defaultMasterMix },
    fxRack: createDefaultFxRack(fx),
    synths: preset.sounds
      ? {
          chords: getSynthPreset('chords', preset.sounds.chords),
          melody: getSynthPreset('melody', preset.sounds.melody),
          bass: getSynthPreset('bass', preset.sounds.bass),
        }
      : createDefaultSynthState(defaultMelody.instrument),
    bpm: preset.bpm,
    key: preset.key,
    activePresetId: preset.id,
    voiceLeading: true,
    humanize: { ...DEFAULT_HUMANIZE, ...(preset.humanize ?? {}) },
    fx,
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): Uint8Array {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function extractSerializableState(
  state: SerializedLabState,
): SerializedLabState {
  return {
    melody: state.melody,
    customChordNotes: state.customChordNotes ?? null,
    bassNotes: state.bassNotes ?? null,
    drums: state.drums,
    mix: cloneMix(state.mix),
    drumKit: state.drumKit,
    masterMix: { ...state.masterMix },
    fxRack: cloneFxRack(state.fxRack),
    synths: cloneSynths(state.synths),
    bpm: state.bpm,
    key: state.key,
    activePresetId: state.activePresetId,
    voiceLeading: state.voiceLeading,
    slots: state.slots.map((s) => ({ ...s })),
    humanize: { ...state.humanize },
    fx: { ...state.fx },
    bassStyle: state.bassStyle,
    bend: state.bend,
    song: state.song,
  };
}

export function serializeLabState(state: SerializedLabState): string {
  const payload = extractSerializableState(state);
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return toBase64Url(bytes);
}

function validNotes(value: unknown): value is PianoRollNote[] {
  if (!Array.isArray(value) || value.length > MAX_NOTES) return false;
  const ids = new Set<string>();
  return value.every((n) => {
    if (
      !n ||
      typeof n.id !== 'string' ||
      !n.id ||
      n.id.length > 160 ||
      ids.has(n.id)
    )
      return false;
    ids.add(n.id);
    return (
      Number.isInteger(n.midi) &&
      n.midi >= 0 &&
      n.midi <= 127 &&
      typeof n.startBeat === 'number' &&
      Number.isInteger(n.startBeat * 4) &&
      n.startBeat >= 0 &&
      n.startBeat < 256 &&
      typeof n.durationBeats === 'number' &&
      Number.isInteger(n.durationBeats * 4) &&
      n.durationBeats > 0 &&
      n.durationBeats <= 256 &&
      typeof n.velocity === 'number' &&
      n.velocity > 0 &&
      n.velocity <= 1 &&
      (n.voice === undefined || n.voice === 'chords' || n.voice === 'bass')
    );
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nextUniqueSlotId(used: Set<string>): string {
  let counter = 1;
  while (used.has(`slot-${counter}`)) {
    counter += 1;
  }
  const id = `slot-${counter}`;
  used.add(id);
  return id;
}

/** Random, because automation, undo steps and older files can still name a removed effect. */
export const freshFxId = (bus: FxBusId, type: FxPluginType) =>
  `${bus}-${type}-${crypto.randomUUID().slice(0, 8)}`;

/** Removes the automation of effects and tracks that are gone. */
export function dropStaleLanes(song: Song, rack: FxRackState): Song {
  const live = (key: string) => {
    const [type, id] = key.split(':');
    if (type === 'vol' || type === 'pan')
      return id === 'master' || !!findTrack(song, id);
    if (type !== 'fx') return true;
    const fx = parseFxKey(key);
    return !!rack[fx.bus]?.some((inst) => inst.id === fx.id);
  };
  const entries = Object.entries(song.automation);
  const kept = entries.filter(([key]) => live(key));
  return kept.length === entries.length
    ? song
    : { ...song, automation: Object.fromEntries(kept) };
}

function readFxRack(
  raw: unknown,
  fx: FxParams,
  all: readonly TrackInfo[],
): FxRackState | null {
  if (raw === undefined)
    return {
      ...Object.fromEntries(all.map(({ id }) => [id, []])),
      master: createDefaultFxRack(fx).master,
    };
  if (!isRecord(raw)) return null;

  const out = {} as Record<FxBusId, FxInstance[]>;
  for (const bus of [...all.map((t) => t.id), 'master']) {
    const rawList = raw[bus];
    if (rawList === undefined) {
      out[bus] = [];
      continue;
    }
    if (!Array.isArray(rawList)) return null;
    const list: FxInstance[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < Math.min(rawList.length, MAX_FX_PER_BUS); i++) {
      const item = rawList[i];
      if (!isRecord(item) || !isFxPluginType(item.type)) return null;
      const rawId =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : '';
      const id =
        rawId && !seenIds.has(rawId)
          ? rawId
          : freshFxId(bus, item.type);
      seenIds.add(id);
      const enabled =
        item.enabled === undefined
          ? true
          : typeof item.enabled === 'boolean'
            ? item.enabled
            : null;
      if (enabled === null) return null;
      list.push(
        createFxInstance(
          item.type,
          id,
          normalizeFxParams(item.type, item.params),
          enabled,
        ),
      );
    }
    out[bus] = list;
  }
  return out;
}

export const SOUND_KINDS = ['chords', 'melody', 'bass'] as const;

/** Any sound can play any kind of track, so the ones made for it only come first. */
export function findSound(id: string, kind: SynthTrackId): SynthPatch {
  for (const from of [kind, ...SOUND_KINDS.filter((k) => k !== kind)]) {
    const found = [
      ...readUserPatches(from),
      ...SYNTH_PRESETS_BY_TRACK[from],
    ].find((p) => p.id === id);
    if (found)
      return from === kind
        ? cloneSynthPatch(found)
        : normalizeSynthPatch(found, found, kind);
  }
  return getSynthPreset(kind, id);
}

function readSynthState(
  raw: unknown,
  melodyInstrument: MelodyInstrumentId,
  all: readonly TrackInfo[],
): SynthState | null {
  const sounds = createDefaultSynthState(melodyInstrument);
  const defaults: SynthState = {};
  for (const { id, kind } of all)
    if (kind !== 'drums') defaults[id] = cloneSynthPatch(sounds[kind]);
  if (raw === undefined) return defaults;
  if (!isRecord(raw)) return null;
  return Object.fromEntries(
    Object.entries(defaults).map(([id, patch]) => [
      id,
      raw[id] === undefined
        ? patch
        : normalizeSynthPatch(raw[id], patch, patch.track),
    ]),
  );
}

function readBend(raw: unknown): Bend | null {
  if (
    !isRecord(raw) ||
    typeof raw.enabled !== 'boolean' ||
    (raw.mode !== 'global' && raw.mode !== 'retrigger' && raw.mode !== 'mpe') ||
    typeof raw.cycles !== 'number' ||
    typeof raw.depth !== 'number' ||
    typeof raw.chance !== 'number' ||
    typeof raw.random !== 'number'
  )
    return null;
  const shape = BEND_SHAPES.find((s) => s.id === raw.shape);
  const length = BEND_LENGTHS.find((l) => l.beats === raw.lengthBeats);
  if (!shape || !length) return null;
  const { heights, tuning, glide } = raw;
  if (
    (tuning !== undefined &&
      tuning !== 'key' &&
      tuning !== 'tape' &&
      tuning !== 'free') ||
    (glide !== undefined && typeof glide !== 'number')
  )
    return null;
  if (
    heights !== undefined &&
    (!Array.isArray(heights) ||
      heights.length !== shape.points.length ||
      !heights.every((n) => typeof n === 'number' && Math.abs(n) <= 1))
  )
    return null;
  return {
    enabled: raw.enabled,
    mode: raw.mode,
    shape: shape.id,
    ...(tuning !== undefined ? { tuning } : {}),
    ...(glide !== undefined ? { glide: clamp(glide, 0.02, 0.6) } : {}),
    ...(heights !== undefined ? { heights } : {}),
    lengthBeats: length.beats,
    cycles: Math.round(clamp(raw.cycles, 1, 16)),
    depth: clamp(raw.depth, 0, MAX_BEND_DEPTH),
    chance: clamp(raw.chance, 0, 1),
    random: clamp(raw.random, 0, 1),
  };
}

const validId = (id: unknown): id is string =>
  typeof id === 'string' && !!id && id.length <= 64;

function readAutomation(raw: unknown): Song['automation'] | null {
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw);
  if (entries.length > 512) return null;
  const lanes: Record<string, AutomationPoint[]> = {};
  for (const [key, points] of entries) {
    if (
      !AUTOMATION_KEY.test(key) ||
      !Array.isArray(points) ||
      !points.length ||
      points.length > 32768
    )
      return null;
    let last = -1;
    for (const p of points) {
      if (
        !isRecord(p) ||
        typeof p.beat !== 'number' ||
        typeof p.value !== 'number' ||
        !(p.beat > last && p.beat >= 0 && p.beat < MAX_SONG_BEATS * 4) ||
        !(p.value >= 0 && p.value <= 1)
      )
        return null;
      last = p.beat;
    }
    lanes[key] = points.map(({ beat, value }) => ({ beat, value }));
  }
  return lanes;
}

/** Reads the rows of sections that songs were made of before they had clips. */
function readSections(raw: unknown): SectionSong | null {
  if (raw === undefined) return singleSection;
  if (
    !isRecord(raw) ||
    !validId(raw.activeId) ||
    !Array.isArray(raw.sections) ||
    !Array.isArray(raw.blocks) ||
    raw.sections.length > 16 ||
    !raw.blocks.length ||
    raw.blocks.length > 64
  )
    return null;
  const sections: Section[] = [];
  for (const s of raw.sections) {
    if (!isRecord(s) || !validId(s.id) || typeof s.name !== 'string')
      return null;
    if (sections.some((other) => other.id === s.id)) return null;
    const content = isRecord(s.content) ? readContent(s.content) : null;
    // Only the active section may, and must, take its content from the editor state.
    if ((s.id === raw.activeId) === !!content) return null;
    sections.push({
      id: s.id,
      name: s.name.trim().slice(0, 24) || 'Section',
      ...(content ? { content } : {}),
    });
  }
  if (!sections.some((s) => s.id === raw.activeId)) return null;
  const blocks: Block[] = [];
  for (const b of raw.blocks) {
    if (
      !isRecord(b) ||
      !validId(b.id) ||
      !validId(b.sectionId) ||
      blocks.some((other) => other.id === b.id) ||
      !sections.some((s) => s.id === b.sectionId) ||
      !Array.isArray(b.muted) ||
      new Set(b.muted).size !== b.muted.length ||
      !b.muted.every((t) => tracks.includes(t)) ||
      typeof b.fill !== 'boolean'
    )
      return null;
    const automation = readAutomation(b.automation);
    if (!automation) return null;
    blocks.push({
      id: b.id,
      sectionId: b.sectionId,
      muted: b.muted,
      fill: b.fill,
      automation,
    });
  }
  return { activeId: raw.activeId, sections, blocks };
}

/** Beats on the sixteenth grid that the timeline is compiled on. */
const onGrid = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isInteger(n * 4) && n >= min && n <= max;

function readPattern(raw: unknown, active: unknown): Pattern | null {
  if (
    !isRecord(raw) ||
    !validId(raw.id) ||
    typeof raw.name !== 'string' ||
    !tracks.includes(raw.track as Track) ||
    (raw.beats !== undefined && !onGrid(raw.beats, 0.25, 256))
  )
    return null;
  const track = raw.track as Track;
  const open = isRecord(active) && active[track] === raw.id;
  // Only the open pattern of a track may, and must, take its content from the live state.
  if (open === isRecord(raw.content)) return null;
  let content: Partial<LiveContent> | undefined;
  if (isRecord(raw.content)) {
    const all = readContent({ slots: PLACEHOLDER_SLOTS, ...raw.content });
    if (!all || (track === 'chords' && !raw.content.slots)) return null;
    content = Object.fromEntries(TRACK_KEYS[track].map((key) => [key, all[key]]));
  }
  return {
    id: raw.id,
    track,
    name: raw.name.trim().slice(0, 32) || 'Pattern',
    ...(raw.beats !== undefined ? { beats: raw.beats as number } : {}),
    ...(content ? { content } : {}),
  };
}
const PLACEHOLDER_SLOTS = [
  { id: 'slot-1', symbol: 'C', beats: 4, octaveOffset: 0, muted: false },
];

function readTracks(raw: unknown): TrackInfo[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_TRACKS) return null;
  const out: TrackInfo[] = [];
  for (const t of raw) {
    if (
      !isRecord(t) ||
      typeof t.id !== 'string' ||
      (t.id !== t.kind && !/^[a-z]+-[\w-]{1,40}$/.test(t.id)) ||
      out.some((other) => other.id === t.id) ||
      !tracks.includes(t.kind as Track) ||
      typeof t.name !== 'string' ||
      (t.kit !== undefined && !DRUM_KITS.some((k) => k.id === t.kit))
    )
      return null;
    out.push({
      id: t.id,
      kind: t.kind as Track,
      name: t.name.trim().slice(0, 24) || 'Track',
      ...(t.kit !== undefined ? { kit: t.kit as string } : {}),
    });
  }
  return out;
}

function readSong(raw: Record<string, unknown>): Song | null {
  const listed = raw.tracks === undefined ? undefined : readTracks(raw.tracks);
  if (listed === null) return null;
  if (
    !Array.isArray(raw.patterns) ||
    !Array.isArray(raw.clips) ||
    !Array.isArray(raw.markers) ||
    raw.patterns.length > MAX_PATTERNS ||
    raw.clips.length > MAX_CLIPS ||
    raw.markers.length > 256
  )
    return null;
  const patterns: Pattern[] = [];
  for (const item of raw.patterns) {
    const pattern = readPattern(item, raw.active);
    if (!pattern || patterns.some((p) => p.id === pattern.id)) return null;
    patterns.push(pattern);
  }
  const active = {} as Record<Track, string>;
  for (const track of tracks) {
    const open = patterns.filter((p) => p.track === track && !p.content);
    if (open.length !== 1) return null;
    active[track] = open[0].id;
  }
  const clips: Clip[] = [];
  const ends: Record<string, number> = {};
  const all = tracksOf({ tracks: listed });
  for (const c of raw.clips) {
    const pattern =
      isRecord(c) && patterns.find((p) => p.id === c.patternId);
    if (
      !isRecord(c) ||
      !pattern ||
      !validId(c.id) ||
      clips.some((other) => other.id === c.id) ||
      !onGrid(c.start, 0, MAX_SONG_BEATS) ||
      !onGrid(c.length, 0.25, MAX_SONG_BEATS) ||
      (c.offset !== undefined && !onGrid(c.offset, 0, 256)) ||
      c.track === pattern.track ||
      !all.some(
        (t) => t.id === (c.track ?? pattern.track) && t.kind === pattern.track,
      ) ||
      (c.muted !== undefined && typeof c.muted !== 'boolean') ||
      (c.fill !== undefined && typeof c.fill !== 'boolean')
    )
      return null;
    clips.push({
      id: c.id,
      patternId: pattern.id,
      ...(c.track !== undefined ? { track: c.track as string } : {}),
      start: c.start,
      length: c.length,
      ...(c.offset !== undefined ? { offset: c.offset } : {}),
      ...(c.muted !== undefined ? { muted: c.muted } : {}),
      ...(c.fill !== undefined ? { fill: c.fill } : {}),
    });
  }
  // A track plays one clip at a time.
  for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
    const track =
      clip.track ?? patterns.find((p) => p.id === clip.patternId)!.track;
    if (clip.start < (ends[track] ?? 0)) return null;
    ends[track] = clip.start + clip.length;
  }
  const markers: Marker[] = [];
  for (const m of raw.markers) {
    if (
      !isRecord(m) ||
      typeof m.name !== 'string' ||
      !onGrid(m.beat, 0, MAX_SONG_BEATS)
    )
      return null;
    markers.push({ beat: m.beat, name: m.name.trim().slice(0, 24) || 'Part' });
  }
  const automation = readAutomation(raw.automation);
  let opens: Record<string, string> | undefined;
  if (raw.opens !== undefined) {
    if (!isRecord(raw.opens)) return null;
    opens = {};
    for (const [id, patternId] of Object.entries(raw.opens)) {
      const kind = all.find((t) => t.id === id)?.kind;
      const pattern = patterns.find((p) => p.id === patternId);
      if (!kind || pattern?.track !== kind) return null;
      opens[id] = pattern.id;
    }
  }
  return (
    automation && {
      ...(listed ? { tracks: listed } : {}),
      ...(opens ? { opens } : {}),
      active,
      patterns,
      clips,
      markers,
      automation,
    }
  );
}

function readSlots(raw: unknown): ChordSlot[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length < MIN_SLOTS || raw.length > MAX_SLOTS) {
    return null;
  }

  const slots: ChordSlot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const rawSlot = raw[i];
    if (!isRecord(rawSlot)) return null;
    if (
      typeof rawSlot.id !== 'string' ||
      typeof rawSlot.symbol !== 'string' ||
      typeof rawSlot.beats !== 'number' ||
      typeof rawSlot.octaveOffset !== 'number' ||
      typeof rawSlot.muted !== 'boolean' ||
      (rawSlot.locked !== undefined && typeof rawSlot.locked !== 'boolean') ||
      (rawSlot.compPattern !== undefined &&
        (typeof rawSlot.compPattern !== 'string' ||
          !(COMP_PATTERNS as readonly string[]).includes(rawSlot.compPattern)))
    ) {
      return null;
    }

    slots.push({
      id: rawSlot.id || `slot-${i + 1}`,
      symbol: rawSlot.symbol.trim() || 'Cmaj7',
      beats: clamp(Math.round(rawSlot.beats * 4) / 4, 0.25, 16),
      ...(rawSlot.locked !== undefined ? { locked: rawSlot.locked } : {}),
      ...(rawSlot.compPattern !== undefined
        ? { compPattern: rawSlot.compPattern as ChordSlot['compPattern'] }
        : {}),
      octaveOffset: clamp(Math.round(rawSlot.octaveOffset), -1, 1),
      muted: rawSlot.muted,
    });
  }

  if (new Set(slots.map((s) => s.id)).size !== slots.length) return null;
  return slots;
}

/** Reads what a section owns; missing parts of older files fall back to the defaults. */
function readContent(data: Record<string, unknown>): SectionContent | null {
  const slots = readSlots(data.slots);
  if (!slots) return null;
  const m = data.melody ?? defaultMelody;
  const d = data.drums ?? defaultDrums;
  const bassStyle = (data.bassStyle ?? 'sustain') as BassStyle;
  const bend = readBend(data.bend ?? defaultBend);
  const customChordNotes = data.customChordNotes ?? null;
  const bassNotes = data.bassNotes ?? null;
  if (
    !bend ||
    !BASS_STYLES.includes(bassStyle) ||
    (customChordNotes !== null && !validNotes(customChordNotes)) ||
    (bassNotes !== null && !validNotes(bassNotes)) ||
    !isRecord(m) ||
    !isRecord(d) ||
    typeof m.enabled !== 'boolean' ||
    typeof m.seed !== 'number' ||
    typeof m.density !== 'number' ||
    !Array.isArray(m.lockedSlots) ||
    !isRecord(m.phrases) ||
    (m.style !== 'sparse' && m.style !== 'arp' && m.style !== 'pentatonic') ||
    typeof d.enabled !== 'boolean' ||
    typeof d.drumSwing !== 'number' ||
    typeof d.snareLaybackMs !== 'number' ||
    !isRecord(d.pattern)
  )
    return null;
  const instrument =
    m.instrument === undefined
      ? 'lofi-bell'
      : isMelodyInstrumentId(m.instrument)
        ? m.instrument
        : null;
  if (!instrument) return null;
  const phrases: Melody['phrases'] = Object.create(null);
  // A melody keeps the phrases of chords from other patterns it was played over.
  const phraseIds = Object.keys(m.phrases);
  if (phraseIds.length > 64) return null;
  for (const id of phraseIds) {
    const notes = m.phrases[id];
    if (
      !validId(id) ||
      !Array.isArray(notes) ||
      notes.length > 32 ||
      !notes.every(
        (n) => n === null || (Number.isInteger(n) && n >= 48 && n <= 96),
      )
    )
      return null;
    phrases[id] = notes;
  }
  if (m.notes !== undefined && !validNotes(m.notes)) return null;
  const melody: Melody = {
    ...(m.notes !== undefined ? { notes: m.notes } : {}),
    enabled: m.enabled,
    instrument,
    seed: m.seed >>> 0,
    density: clamp(m.density, 0, 1),
    style: m.style,
    phrases,
    lockedSlots: m.lockedSlots.filter(validId).slice(0, 64),
  };
  if (
    (d.variation !== undefined && typeof d.variation !== 'number') ||
    (d.fillEvery !== undefined && typeof d.fillEvery !== 'number')
  )
    return null;
  const pattern = { ...defaultDrums.pattern };
  for (const ch of channels) {
    const row = d.pattern[ch];
    if (typeof row !== 'string' || !/^([0-3]{16}){1,4}$/.test(row)) return null;
    pattern[ch] = row;
  }
  // The sequencer and the drum grid read every row at the same step.
  if (channels.some((ch) => pattern[ch].length !== pattern.KICK.length))
    return null;
  const drums: Drums = {
    enabled: d.enabled,
    pattern,
    drumSwing: clamp(d.drumSwing, 0, 0.5),
    snareLaybackMs: clamp(d.snareLaybackMs, 0, 30),
    ...(d.variation !== undefined
      ? { variation: clamp(d.variation, 0, 1) }
      : {}),
    ...(d.fillEvery !== undefined
      ? { fillEvery: Math.round(clamp(d.fillEvery, 0, 8)) }
      : {}),
  };
  return {
    slots,
    customChordNotes,
    bassNotes,
    melody,
    drums,
    bassStyle,
    bend,
  };
}

function readMixState(
  data: Record<string, unknown>,
  fx: FxParams,
  instrument: MelodyInstrumentId,
  all: readonly TrackInfo[],
) {
  const levels = data.mix ?? defaultMix;
  if (!isRecord(levels)) return null;
  const mix: Mixer = {};
  for (const { id: track } of all) {
    const level = levels[track];
    if (
      !isRecord(level) ||
      typeof level.volume !== 'number' ||
      typeof level.muted !== 'boolean'
    )
      return null;
    if (level.pan !== undefined && typeof level.pan !== 'number') return null;
    if (level.solo !== undefined && typeof level.solo !== 'boolean')
      return null;
    mix[track] = {
      volume: clamp(level.volume, 0, 1),
      muted: level.muted,
      pan: typeof level.pan === 'number' ? clamp(level.pan, -1, 1) : 0,
      solo: typeof level.solo === 'boolean' ? level.solo : false,
    };
  }

  let masterMix: MasterMix = { ...defaultMasterMix };
  if (data.masterMix !== undefined) {
    if (
      !isRecord(data.masterMix) ||
      typeof data.masterMix.volume !== 'number' ||
      typeof data.masterMix.muted !== 'boolean'
    ) {
      return null;
    }
    masterMix = {
      volume: clamp(data.masterMix.volume, 0, 1.25),
      muted: data.masterMix.muted,
    };
  }

  const fxRack = readFxRack(data.fxRack, fx, all);
  if (!fxRack) return null;

  const synths = readSynthState(data.synths, instrument, all);
  if (!synths) return null;

  return { mix, masterMix, fxRack, synths };
}

export function deserializeLabState(
  encoded: string,
): SerializedLabState | null {
  try {
    if (!encoded || encoded.length > 65536) return null;
    const bytes = encoded.startsWith('z.')
      ? inflateSync(fromBase64Url(encoded.slice(2)), {
          out: new Uint8Array(MAX_LINK_JSON),
        })
      : fromBase64Url(encoded);
    const json = new TextDecoder().decode(bytes);
    return readLabState(JSON.parse(json));
  } catch {
    return null;
  }
}

export function readLabState(parsed: unknown): SerializedLabState | null {
  try {
    if (!isRecord(parsed)) return null;

    if (
      typeof parsed.bpm !== 'number' ||
      typeof parsed.key !== 'string' ||
      typeof parsed.voiceLeading !== 'boolean' ||
      !isRecord(parsed.humanize) ||
      !isRecord(parsed.fx)
    ) {
      return null;
    }

    // Without a tonic the melody has no scale, and its notes no pitch.
    if (parsed.key && !Number.isFinite(Note.chroma(parsed.key.split(' ')[0])))
      return null;

    const h = parsed.humanize;
    const fx = parsed.fx;
    if (
      typeof h.strumMs !== 'number' ||
      typeof h.timingJitterMs !== 'number' ||
      typeof h.swing !== 'number' ||
      typeof h.velocityVariance !== 'number' ||
      typeof h.seed !== 'number' ||
      typeof fx.lpfCutoffHz !== 'number' ||
      typeof fx.tapeWobble !== 'number' ||
      typeof fx.vinylNoise !== 'number' ||
      typeof fx.reverbWet !== 'number'
    ) {
      return null;
    }

    const cleanFx: FxParams = {
      lpfCutoffHz: Math.round(clamp(fx.lpfCutoffHz, 400, 12000)),
      tapeWobble: clamp(fx.tapeWobble, 0, 1),
      vinylNoise: clamp(fx.vinylNoise, 0, 1),
      reverbWet: clamp(fx.reverbWet, 0, 1),
    };

    let content: LiveContent | null = readContent(parsed);
    if (!content) return null;
    let song: Song | null;
    if (isRecord(parsed.song) && Array.isArray(parsed.song.clips))
      song = readSong(parsed.song);
    else {
      const old = readSections(parsed.song);
      if (!old) return null;
      ({ live: content, song } = fromSections(content, old));
    }
    if (!song) return null;
    const mixState = readMixState(
      parsed,
      cleanFx,
      content.melody.instrument,
      tracksOf(song),
    );
    if (!mixState) return null;
    const drumKit = parsed.drumKit ?? DEFAULT_KIT;
    if (typeof drumKit !== 'string' || !DRUM_KITS.some((k) => k.id === drumKit))
      return null;
    return {
      ...content,
      ...mixState,
      drumKit,
      song,
      bpm: Math.round(clamp(parsed.bpm, MIN_BPM, MAX_BPM)),
      key: parsed.key.slice(0, 32) || 'C Major',
      activePresetId:
        typeof parsed.activePresetId === 'string'
          ? parsed.activePresetId
          : null,
      voiceLeading: parsed.voiceLeading,
      humanize: {
        strumMs: clamp(h.strumMs, 0, 30),
        timingJitterMs: clamp(h.timingJitterMs, 0, 25),
        swing: clamp(h.swing, 0, 0.5),
        velocityVariance: clamp(h.velocityVariance, 0, 0.35),
        seed: Math.round(clamp(h.seed, 1, 999999)),
      },
      fx: cleanFx,
    };
  } catch {
    return null;
  }
}

export const SHARE_LIMIT = 7500;
export interface ShareLink {
  readonly url: string;
  /** What did not fit, in words for the user. Empty when the link is complete. */
  readonly missing: readonly string[];
}

/** Links the project; when it is too long, sounds and then phrases stay out, never the song. */
export function buildShareLink(
  state: SerializedLabState,
  baseUrl?: string,
): ShareLink {
  const snapshot = extractSerializableState(state);
  const originAndPath =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'http://localhost/');
  const { synths, fxRack, ...rest } = snapshot;
  const plain = {
    ...rest,
    // The link opens with the default rack, so only its lanes still apply.
    song: dropStaleLanes(rest.song, createDefaultFxRack(rest.fx)),
  };
  const withoutPhrases = (melody: Melody): Melody => ({
    ...melody,
    phrases: {},
    lockedSlots: [],
  });
  const bare = {
    ...plain,
    melody: withoutPhrases(plain.melody),
    song: {
      ...plain.song,
      patterns: plain.song.patterns.map((p) =>
        p.content?.melody
          ? { ...p, content: { melody: withoutPhrases(p.content.melody) } }
          : p,
      ),
    },
  };
  const sounds = 'synth sounds and effects';
  for (const [data, missing] of [
    [snapshot, []],
    [plain, [sounds]],
    [bare, [sounds, 'melody phrases']],
  ] as const) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    if (bytes.length > MAX_LINK_JSON) continue;
    const encoded = 'z.' + toBase64Url(deflateSync(bytes));
    const url = new URL(originAndPath);
    url.searchParams.set('p', encoded);
    if (missing.length) url.searchParams.set('compact', '1');
    if (url.href.length <= SHARE_LIMIT && deserializeLabState(encoded))
      return { url: url.href, missing };
  }
  throw new Error('Project too large for a link. Export .hlab.json instead.');
}

/** A link to the complete project, or an error when it does not fit. */
export function buildShareUrl(
  state: SerializedLabState,
  baseUrl?: string,
): string {
  const { url, missing } = buildShareLink(state, baseUrl);
  if (missing.length)
    throw new Error('Project too large for a link. Export .hlab.json instead.');
  return url;
}

function remapRolls(
  state: LabState,
  slots: readonly ChordSlot[],
  clones = new Map<string, string>(),
) {
  const old = resolveProgression(state.slots, false);
  function remap(notes: PianoRollNote[]) {
    let start = 0;
    return slots.flatMap((slot) => {
      const source = old.find(
        (c) => c.slotId === (clones.get(slot.id) ?? slot.id),
      );
      const moved = source
        ? notes
            .filter(
              (n) =>
                containsBeat(source, n.startBeat) &&
                n.startBeat - source.startBeat < slot.beats,
            )
            .map((n) => ({
              ...n,
              id: clones.has(slot.id) ? crypto.randomUUID() : n.id,
              startBeat: start + n.startBeat - source.startBeat,
            }))
        : [];
      start += slot.beats;
      return moved;
    });
  }
  // Bass and melody follow the chords only while they are as long as them. Otherwise they
  // are loops of their own, which a change of chords must not cut.
  const before = chordBeats(state.slots);
  const after = chordBeats(slots);
  const follows = (track: 'bass' | 'melody') =>
    state.song.patterns.find((p) => p.id === state.song.active[track])?.beats ===
    before;
  const bass = state.bassNotes && follows('bass');
  const melody = state.melody.notes && follows('melody');
  return {
    customChordNotes: state.customChordNotes
      ? remap(state.customChordNotes)
      : null,
    bassNotes: bass ? remap(state.bassNotes!) : (state.bassNotes ?? null),
    notes: melody ? remap(state.melody.notes!) : state.melody.notes,
    song:
      after !== before && (bass || melody)
        ? {
            ...state.song,
            patterns: state.song.patterns.map((p) =>
              (bass && p.id === state.song.active.bass) ||
              (melody && p.id === state.song.active.melody)
                ? { ...p, beats: Math.min(256, after) }
                : p,
            ),
          }
        : state.song,
  };
}

/** Notes drawn over a generated line start out as long as the chords that generated it. */
const withLength = (s: LabState, track: 'bass' | 'melody') => ({
  ...s.song,
  patterns: s.song.patterns.map((p) =>
    p.id === s.song.active[track] ? { ...p, beats: chordBeats(s.slots) } : p,
  ),
});

const shareBend = (song: Song, bend: Bend): Song => ({
  ...song,
  patterns: song.patterns.map((p) =>
    p.track === 'chords' && p.content
      ? { ...p, content: { ...p.content, bend } }
      : p,
  ),
});

/** Patterns that already differ must not be overwritten by the next edit. */
export const bendScopeOf = ({ song, bend }: Pick<SerializedLabState, 'song' | 'bend'>) => {
  const same = JSON.stringify(bend);
  return song.patterns.every(
    ({ track, content }) =>
      track !== 'chords' || !content || JSON.stringify(content.bend) === same,
  )
    ? ('song' as const)
    : ('section' as const);
};

/** The channel on screen, or a similar track once its own is gone. */
export const keepChannel = (s: LabState, song: Song): Partial<LabState> => {
  if (channelKind(song, s.activeChannel)) return {};
  const kind = findTrack(s.song, s.activeChannel)?.kind;
  const next = (kind && mainTrack(song, kind)) ?? tracksOf(song)[0];
  return next
    ? { activeChannel: next.id, channelSubView: 'main' }
    : { activeChannel: 'master', channelSubView: 'feel' };
};

/** Editor state that has to follow a replaced project. */
export const focusReset = (
  state: Pick<SerializedLabState, 'song' | 'slots' | 'bend'>,
) => ({
  bendScope: bendScopeOf(state),
  selectedSlotId: state.slots[0].id,
  activeSlotIndex: -1,
  activePadBank: 0 as const,
  selectedClipIds: [] as readonly string[],
  cursorBeat: 0,
  loop: { enabled: true, start: 0, end: 0 },
});

const initialPreset = PRESETS[0];
const initialState = presetToInitialState(initialPreset);

export const useLabStore = create<LabState>((set, get) => ({
  ...initialState,
  snap: 0.25,
  playMode: 'song',
  selectedClipIds: [],
  cursorBeat: 0,
  loop: { enabled: true, start: 0, end: 0 },
  metronome: false,
  countIn: false,
  countingIn: false,
  bendScope: 'song',
  setBendScope: (bendScope) =>
    set((s) => ({
      bendScope,
      ...(bendScope === 'song' ? { song: shareBend(s.song, s.bend) } : {}),
    })),
  setBend: (patch) =>
    set((s) => {
      const bend = { ...s.bend, ...patch };
      return s.bendScope === 'song'
        ? { bend, song: shareBend(s.song, bend) }
        : { bend };
    }),
  setBassStyle: (bassStyle) => set({ bassStyle }),
  setDrumKit: (kit, track = 'drums') =>
    set((s) =>
      track === 'drums'
        ? { drumKit: kit }
        : {
            song: {
              ...s.song,
              tracks: s.song.tracks?.map((t) =>
                t.id === track ? { ...t, kit } : t,
              ),
            },
          },
    ),
  setRoll: (track, notes) =>
    set((s) =>
      track === 'chords'
        ? { customChordNotes: notes }
        : track === 'bass'
          ? {
              bassNotes: notes,
              ...(notes && !s.bassNotes ? { song: withLength(s, 'bass') } : {}),
            }
          : {
              melody: { ...s.melody, notes: notes ?? undefined },
              ...(notes && !s.melody.notes
                ? { song: withLength(s, 'melody') }
                : {}),
            },
    ),
  generate: (settings) =>
    set((s) => {
      const slots = generateProgression(s.key, settings, s.slots);
      const { notes, bassNotes, song } = remapRolls(s, slots);
      const ids = new Set(slots.map((c) => c.id));
      return {
        slots,
        selectedSlotId: slots[0].id,
        activePadBank: 0,
        activePresetId: null,
        customChordNotes: null,
        bassNotes,
        song,
        melody: {
          ...s.melody,
          notes,
          lockedSlots: s.melody.lockedSlots.filter((id) => ids.has(id)),
          phrases: Object.fromEntries(
            Object.entries(s.melody.phrases).filter(([id]) => ids.has(id)),
          ),
        },
      };
    }),
  sampleNames: {},
  playhead: { drum: -1, melody: -1 },
  activeChannel: 'chords',
  lastTrack: 'chords',
  channelSubView: 'main',
  lastViews: {},
  keyboardPlayEnabled: false,
  keyboardScaleMode: 'pentatonic',
  keyboardBaseOctave: 4,
  keyboardRecordEnabled: false,
  activeLiveKeyCodes: [],
  lastLiveNote: null,
  activePadBank: 0,
  followBank: true,
  setMelody: (patch) =>
    set((s) => {
      const nextMelody = { ...s.melody, ...patch };
      const nextSynths =
        patch.instrument !== undefined &&
        patch.instrument !== s.melody.instrument &&
        s.synths.melody
          ? {
              ...s.synths,
              melody: getSynthPreset('melody', patch.instrument),
            }
          : s.synths;
      return {
        melody: nextMelody,
        synths: nextSynths,
      };
    }),
  reroll: () =>
    set((s) => {
      const melody = reroll(s.melody);
      const chords = resolveProgression(s.slots, s.voiceLeading);
      const locked = (n: PianoRollNote) =>
        chords.some(
          (c) =>
            melody.lockedSlots.includes(c.slotId) &&
            containsBeat(c, n.startBeat),
        );
      const fresh = melodyNotes(chords, s.key, { ...melody, notes: undefined });
      const notes =
        melody.notes && melody.lockedSlots.length
          ? [
              ...melody.notes.filter(locked),
              ...fresh
                .filter((n) => !locked(n))
                .map((n) => ({ ...n, id: crypto.randomUUID() })),
            ]
          : undefined;
      return { melody: { ...melody, notes } };
    }),
  setDrums: (patch) => set((s) => ({ drums: { ...s.drums, ...patch } })),
  setMix: (track, patch) =>
    set((s) => {
      const prev = s.mix[track];
      return {
        mix: {
          ...s.mix,
          [track]: {
            ...prev,
            ...patch,
            volume:
              patch.volume !== undefined
                ? clamp(patch.volume, 0, 1)
                : prev.volume,
            pan: patch.pan !== undefined ? clamp(patch.pan, -1, 1) : prev.pan,
          },
        },
      };
    }),
  setMasterMix: (patch) =>
    set((s) => ({
      masterMix: {
        ...s.masterMix,
        ...patch,
        volume:
          patch.volume !== undefined
            ? clamp(patch.volume, 0, 1.25)
            : s.masterMix.volume,
      },
    })),
  setActiveChannel: (activeChannel, view) =>
    set((s) => {
      const kind = channelKind(s.song, activeChannel);
      if (!kind) return s;
      const valid = CHANNEL_VIEWS[kind];
      const requested = view ?? s.lastViews[activeChannel];
      const channelSubView =
        requested && valid.includes(requested)
          ? requested
          : (valid[0] ?? 'main');
      if (
        activeChannel === s.activeChannel &&
        channelSubView === s.channelSubView
      )
        return s;
      return {
        activeChannel,
        ...(kind === 'master' || kind === 'mix'
          ? {}
          : { lastTrack: activeChannel }),
        channelSubView,
        lastViews: { ...s.lastViews, [activeChannel]: channelSubView },
      };
    }),
  setChannelSubView: (view) =>
    get().setActiveChannel(get().activeChannel, view),
  openBusFxRack: (bus) => get().setActiveChannel(bus, 'fx'),
  openSynthEditor: (track) => get().setActiveChannel(track, 'synth'),
  addFx: (bus, type) =>
    set((s) => {
      const current = s.fxRack[bus] ?? [];
      if (current.length >= MAX_FX_PER_BUS) return s;
      if (!FX_PLUGIN_LIST.some((p) => p.type === type)) return s;
      const nextInst = createFxInstance(type, freshFxId(bus, type));
      return {
        fxRack: {
          ...s.fxRack,
          [bus]: [...current, nextInst],
        },
      };
    }),
  removeFx: (bus, id) =>
    set((s) => {
      const current = s.fxRack[bus] ?? [];
      const filtered = current.filter((inst) => inst.id !== id);
      if (filtered.length === current.length) return s;
      const fxRack = { ...s.fxRack, [bus]: filtered };
      return { fxRack, song: dropStaleLanes(s.song, fxRack) };
    }),
  toggleFx: (bus, id) =>
    set((s) => {
      const current = s.fxRack[bus] ?? [];
      return {
        fxRack: {
          ...s.fxRack,
          [bus]: current.map((inst) =>
            inst.id === id ? { ...inst, enabled: !inst.enabled } : inst,
          ),
        },
      };
    }),
  moveFx: (bus, id, direction) =>
    set((s) => {
      const current = s.fxRack[bus] ?? [];
      const idx = current.findIndex((inst) => inst.id === id);
      if (idx === -1) return s;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= current.length) return s;
      const next = current.slice();
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return {
        fxRack: {
          ...s.fxRack,
          [bus]: next,
        },
      };
    }),
  updateFxParam: (bus, id, key, value) =>
    set((s) => {
      const current = s.fxRack[bus] ?? [];
      const idx = current.findIndex((inst) => inst.id === id);
      if (idx === -1) return s;
      const inst = current[idx];
      const normalized = normalizeFxParam(inst.type, key, value);
      const updatedList = current.map((item, i) =>
        i === idx
          ? {
              ...item,
              params: {
                ...item.params,
                [key]: normalized,
              },
            }
          : item,
      );

      let nextFx = s.fx;
      if (bus === 'master') {
        const isFirstOfType =
          current.findIndex((item) => item.type === inst.type) === idx;
        if (isFirstOfType) {
          if (inst.type === 'tape' && key === 'tone') {
            nextFx = {
              ...nextFx,
              lpfCutoffHz: Math.round(clamp(normalized, 400, 12000)),
            };
          } else if (inst.type === 'tape' && key === 'wow') {
            nextFx = { ...nextFx, tapeWobble: clamp(normalized, 0, 1) };
          } else if (inst.type === 'lofi-reverb' && key === 'mix') {
            nextFx = { ...nextFx, reverbWet: clamp(normalized, 0, 1) };
          }
        }
      }

      return {
        fx: nextFx,
        fxRack: {
          ...s.fxRack,
          [bus]: updatedList,
        },
      };
    }),
  resetFxRack: (bus) =>
    set((s) => {
      const defaults = createDefaultFxRack(s.fx);
      // A default effect that is still in the rack keeps its id, and so its automation.
      const master = defaults.master.map((inst) =>
        s.fxRack.master.some((old) => old.id === inst.id && old.type === inst.type)
          ? inst
          : { ...inst, id: freshFxId('master', inst.type) },
      );
      const fxRack = bus
        ? { ...s.fxRack, [bus]: bus === 'master' ? master : [] }
        : { ...mapValues(s.fxRack, () => []), ...defaults, master };
      return { fxRack, song: dropStaleLanes(s.song, fxRack) };
    }),
  loadChain: (bus, index) =>
    set((s) => {
      const inserts = createChain(bus, index).map((inst) => ({
        ...inst,
        id: freshFxId(bus, inst.type),
      }));
      const fxRack = { ...s.fxRack, [bus]: inserts };
      const tape = inserts.find((i) => i.type === 'tape');
      const verb = inserts.find((i) => i.type === 'lofi-reverb');
      return {
        fxRack,
        song: dropStaleLanes(s.song, fxRack),
        fx:
          bus !== 'master'
            ? s.fx
            : {
                ...s.fx,
                lpfCutoffHz: tape?.params.tone ?? s.fx.lpfCutoffHz,
                tapeWobble: tape?.params.wow ?? s.fx.tapeWobble,
                reverbWet: verb?.params.mix ?? s.fx.reverbWet,
              },
      };
    }),
  loadSynthPreset: (track, presetId) =>
    set((s) => {
      const nextPatch = findSound(presetId, s.synths[track].track);
      const nextMelody =
        track === 'melody' && isMelodyInstrumentId(nextPatch.id)
          ? { ...s.melody, instrument: nextPatch.id }
          : s.melody;
      return {
        melody: nextMelody,
        synths: {
          ...s.synths,
          [track]: nextPatch,
        },
      };
    }),
  resetSynthPatch: (track) =>
    set((s) => {
      const { id: currentId, track: kind } = s.synths[track];
      return {
        synths: {
          ...s.synths,
          [track]:
            findSound(currentId, kind),
        },
      };
    }),
  updateSynthPatch: (track, updater) =>
    set((s) => {
      const prevPatch = s.synths[track];
      const partial =
        typeof updater === 'function' ? updater(prevPatch) : updater;
      const merged: SynthPatch = {
        ...prevPatch,
        ...partial,
        track: prevPatch.track,
      };
      const normalized = normalizeSynthPatch(merged, prevPatch, merged.track);
      const synced = syncMacrosAfterDirectEdit(prevPatch, normalized);
      return {
        synths: {
          ...s.synths,
          [track]: synced,
        },
      };
    }),
  addModRoute: (track) =>
    set((s) => {
      const prevPatch = s.synths[track];
      if (prevPatch.modMatrix.length >= MAX_MOD_ROUTES) return s;
      const usedIds = new Set(prevPatch.modMatrix.map((r) => r.id));
      let counter = prevPatch.modMatrix.length + 1;
      while (usedIds.has(`mod-${counter}`)) counter++;
      const nextRoute: ModRoute = {
        id: `mod-${counter}`,
        source: 'env2',
        destination: 'cutoff',
        amount: 0.25,
      };
      return {
        synths: {
          ...s.synths,
          [track]: {
            ...prevPatch,
            modMatrix: [...prevPatch.modMatrix, nextRoute],
          },
        },
      };
    }),
  updateModRoute: (track, routeId, patch) =>
    set((s) => {
      const prevPatch = s.synths[track];
      const nextMatrix = prevPatch.modMatrix.map((r) =>
        r.id === routeId
          ? {
              ...r,
              ...patch,
              amount:
                patch.amount !== undefined
                  ? Number(clamp(patch.amount, -1, 1).toFixed(3))
                  : r.amount,
            }
          : r,
      );
      return {
        synths: {
          ...s.synths,
          [track]: {
            ...prevPatch,
            modMatrix: nextMatrix,
          },
        },
      };
    }),
  removeModRoute: (track, routeId) =>
    set((s) => {
      const prevPatch = s.synths[track];
      const filtered = prevPatch.modMatrix.filter((r) => r.id !== routeId);
      if (filtered.length === prevPatch.modMatrix.length) return s;
      return {
        synths: {
          ...s.synths,
          [track]: {
            ...prevPatch,
            modMatrix: filtered,
          },
        },
      };
    }),
  setSynthMacro: (track, index, patch) =>
    set((s) => {
      if (index < 0 || index > 3) return s;
      let nextPatch = s.synths[track];
      const prevMacro = nextPatch.macros[index];
      const nextValue =
        patch.value !== undefined ? clamp(patch.value, 0, 1) : prevMacro.value;
      const nextName =
        patch.name !== undefined
          ? patch.name.slice(0, 12).toUpperCase() || prevMacro.name
          : prevMacro.name;

      const updatedMacro = {
        ...prevMacro,
        name: nextName,
        value: Number(nextValue.toFixed(4)),
      };
      const nextMacros = [
        nextPatch.macros[0],
        nextPatch.macros[1],
        nextPatch.macros[2],
        nextPatch.macros[3],
      ] as [
        SynthPatch['macros'][0],
        SynthPatch['macros'][1],
        SynthPatch['macros'][2],
        SynthPatch['macros'][3],
      ];
      nextMacros[index] = updatedMacro;
      nextPatch = { ...nextPatch, macros: nextMacros };

      if (patch.value !== undefined) {
        for (const binding of updatedMacro.bindings) {
          const mapped = binding.min + (binding.max - binding.min) * nextValue;
          nextPatch = applyMacroTargetToPatch(
            nextPatch,
            binding.target,
            mapped,
          );
        }
      }

      return {
        synths: {
          ...s.synths,
          [track]: nextPatch,
        },
      };
    }),
  setKeyboardPlayEnabled: (keyboardPlayEnabled) => set({ keyboardPlayEnabled }),
  setKeyboardScaleMode: (keyboardScaleMode) => set({ keyboardScaleMode }),
  setKeyboardBaseOctave: (octave) =>
    set({ keyboardBaseOctave: clampKeyboardOctave(octave) }),
  setKeyboardRecordEnabled: (keyboardRecordEnabled) =>
    set({ keyboardRecordEnabled }),
  setLiveKeyActive: (code, active, info) =>
    set((s) => {
      const exists = s.activeLiveKeyCodes.includes(code);
      const activeLiveKeyCodes = active
        ? exists
          ? s.activeLiveKeyCodes
          : [...s.activeLiveKeyCodes, code]
        : s.activeLiveKeyCodes.filter((c) => c !== code);
      return {
        activeLiveKeyCodes,
        lastLiveNote: info ?? s.lastLiveNote,
      };
    }),
  clearLiveKeys: () => set({ activeLiveKeyCodes: [] }),
  clearMelodyPhrases: () =>
    set((s) => {
      const phrases: Melody['phrases'] = {};
      for (const slot of s.slots) {
        phrases[slot.id] = Array<number | null>(
          Math.max(1, Math.round(slot.beats * 2)),
        ).fill(null);
      }
      return {
        melody: {
          ...s.melody,
          phrases,
          notes: [],
          lockedSlots: [],
        },
        ...(s.melody.notes ? {} : { song: withLength(s, 'melody') }),
      };
    }),
  recordLiveMelodyStep: (midi) =>
    set((s) => {
      if (!s.keyboardRecordEnabled || !s.isPlaying || s.countingIn) return s;
      // While the song plays another melody there is no position to record at.
      if (s.playMode === 'song' && s.playhead.beat === undefined) return s;
      const resolved = resolveProgression(s.slots, s.voiceLeading);
      const slotIndex = s.activeSlotIndex >= 0 ? s.activeSlotIndex : 0;
      const chord = resolved[slotIndex];
      if (!chord) return s;

      const beat =
        s.playhead.beat ?? chord.startBeat + Math.max(0, s.playhead.melody) / 2;
      const startBeat = Math.floor(beat / s.snap) * s.snap;
      const target = resolved.find((c) => containsBeat(c, startBeat));
      if (!target && !s.melody.notes) return s;
      const notes = melodyNotes(resolved, s.key, s.melody).filter(
        (n) => n.startBeat !== startBeat || n.midi !== midi,
      );
      notes.push({
        id: crypto.randomUUID(),
        startBeat,
        durationBeats: s.snap,
        midi,
        velocity: 0.78,
      });

      return {
        melody: {
          ...s.melody,
          notes,
          lockedSlots: target
            ? [...new Set([...s.melody.lockedSlots, target.slotId])]
            : s.melody.lockedSlots,
        },
        ...(s.melody.notes ? {} : { song: withLength(s, 'melody') }),
      };
    }),
  selectedSlotId: initialState.slots[0].id,
  activeSlotIndex: -1,
  isPlaying: false,

  setBpm: (bpm) =>
    set({
      bpm: Math.round(clamp(bpm, MIN_BPM, MAX_BPM)),
    }),

  setKey: (key) => set({ key }),

  setVoiceLeading: (voiceLeading) => set({ voiceLeading }),

  setActivePadBank: (activePadBank) => set({ activePadBank }),

  setFollowBank: (followBank) => set({ followBank }),

  duplicateProgression: () =>
    set((state) => {
      if (state.slots.length >= MAX_SLOTS) return state;
      const room = MAX_SLOTS - state.slots.length;
      const sources = state.slots.slice(0, room);
      const usedIds = new Set(state.slots.map((s) => s.id));
      const nextPhrases: Melody['phrases'] = { ...state.melody.phrases };
      const nextLocked = [...state.melody.lockedSlots];
      const appended: ChordSlot[] = [];

      for (const src of sources) {
        const nextId = nextUniqueSlotId(usedIds);
        appended.push({ ...src, id: nextId });
        if (Object.hasOwn(state.melody.phrases, src.id)) {
          nextPhrases[nextId] = state.melody.phrases[src.id].slice();
        }
        if (state.melody.lockedSlots.includes(src.id)) {
          nextLocked.push(nextId);
        }
      }

      const nextSlots = [...state.slots, ...appended];
      const roll = remapRolls(
        state,
        nextSlots,
        new Map(appended.map((slot, i) => [slot.id, sources[i].id])),
      );
      return {
        customChordNotes: roll.customChordNotes,
        bassNotes: roll.bassNotes,
        song: roll.song,
        activePresetId: null,
        slots: nextSlots,
        activePadBank: nextSlots.length > 8 ? 1 : 0,
        melody: {
          ...state.melody,
          notes: roll.notes,
          phrases: nextPhrases,
          lockedSlots: nextLocked,
        },
      };
    }),

  duplicatePad: (slotId) =>
    set((state) => {
      if (state.slots.length >= MAX_SLOTS) return state;
      const idx = state.slots.findIndex((s) => s.id === slotId);
      if (idx === -1) return state;

      const src = state.slots[idx];
      const usedIds = new Set(state.slots.map((s) => s.id));
      const nextId = nextUniqueSlotId(usedIds);
      const clonedSlot: ChordSlot = { ...src, id: nextId };
      const nextSlots = [
        ...state.slots.slice(0, idx + 1),
        clonedSlot,
        ...state.slots.slice(idx + 1),
      ];

      const nextPhrases = { ...state.melody.phrases };
      if (Object.hasOwn(state.melody.phrases, src.id)) {
        nextPhrases[nextId] = state.melody.phrases[src.id].slice();
      }
      const nextLocked = state.melody.lockedSlots.includes(src.id)
        ? [...state.melody.lockedSlots, nextId]
        : state.melody.lockedSlots;
      const roll = remapRolls(state, nextSlots, new Map([[nextId, src.id]]));

      return {
        customChordNotes: roll.customChordNotes,
        bassNotes: roll.bassNotes,
        song: roll.song,
        activePresetId: null,
        slots: nextSlots,
        selectedSlotId: nextId,
        activePadBank: idx + 1 >= 8 ? 1 : state.activePadBank,
        melody: {
          ...state.melody,
          notes: roll.notes,
          phrases: nextPhrases,
          lockedSlots: nextLocked,
        },
      };
    }),

  loadPreset: (presetId) => {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const next = presetToInitialState(preset);
    set((s) => ({
      ...next,
      ...focusReset(next),
      ...keepChannel(s, next.song),
    }));
  },

  selectSlot: (slotId) => set({ selectedSlotId: slotId }),

  updateSlot: (slotId, patch) =>
    set((state) => {
      const slots = state.slots.map((slot) => {
        if (slot.id !== slotId) return slot;
        return {
          ...slot,
          ...patch,
          beats:
            patch.beats !== undefined
              ? clamp(Math.round(patch.beats * 4) / 4, 0.25, 16)
              : slot.beats,
          octaveOffset:
            patch.octaveOffset !== undefined
              ? clamp(Math.round(patch.octaveOffset), -1, 1)
              : slot.octaveOffset,
        };
      });
      if (patch.beats === undefined) return { activePresetId: null, slots };
      const roll = remapRolls(state, slots);
      return {
        activePresetId: null,
        slots,
        customChordNotes: roll.customChordNotes,
        bassNotes: roll.bassNotes,
        song: roll.song,
        melody: { ...state.melody, notes: roll.notes },
      };
    }),

  addSlot: () =>
    set((state) => {
      if (state.slots.length >= MAX_SLOTS) return state;
      const existingIds = new Set(state.slots.map((s) => s.id));
      const nextId = nextUniqueSlotId(existingIds);
      const last = state.slots[state.slots.length - 1];
      const newSlot: ChordSlot = {
        id: nextId,
        symbol: last?.symbol ?? 'Cmaj7',
        beats: last?.beats ?? 4,
        octaveOffset: 0,
        muted: false,
      };
      const nextSlots = [...state.slots, newSlot];
      return {
        activePresetId: null,
        slots: nextSlots,
        selectedSlotId: newSlot.id,
        activePadBank: nextSlots.length > 8 ? 1 : 0,
      };
    }),

  removeSlot: (slotId) =>
    set((state) => {
      if (state.slots.length <= MIN_SLOTS) return state;
      const nextSlots = state.slots.filter((s) => s.id !== slotId);
      if (nextSlots.length === state.slots.length) return state;
      const selectedStillExists = nextSlots.some(
        (s) => s.id === state.selectedSlotId,
      );
      const phrases = { ...state.melody.phrases };
      const roll = remapRolls(state, nextSlots);
      delete phrases[slotId];
      return {
        activePresetId: null,
        slots: nextSlots,
        activePadBank: nextSlots.length <= 8 ? 0 : state.activePadBank,
        customChordNotes: roll.customChordNotes,
        bassNotes: roll.bassNotes,
        song: roll.song,
        melody: {
          ...state.melody,
          notes: roll.notes,
          phrases,
          lockedSlots: state.melody.lockedSlots.filter((id) => id !== slotId),
        },
        selectedSlotId: selectedStillExists
          ? state.selectedSlotId
          : nextSlots[0].id,
      };
    }),

  toggleMuteSlot: (slotId) =>
    set((state) => ({
      slots: state.slots.map((s) =>
        s.id === slotId ? { ...s, muted: !s.muted } : s,
      ),
    })),

  setHumanize: (patch) =>
    set((state) => ({
      humanize: {
        ...state.humanize,
        ...patch,
        strumMs:
          patch.strumMs !== undefined
            ? clamp(patch.strumMs, 0, 30)
            : state.humanize.strumMs,
        timingJitterMs:
          patch.timingJitterMs !== undefined
            ? clamp(patch.timingJitterMs, 0, 25)
            : state.humanize.timingJitterMs,
        swing:
          patch.swing !== undefined
            ? clamp(patch.swing, 0, 0.5)
            : state.humanize.swing,
        velocityVariance:
          patch.velocityVariance !== undefined
            ? clamp(patch.velocityVariance, 0, 0.35)
            : state.humanize.velocityVariance,
      },
    })),

  setFx: (patch) =>
    set((state) => {
      const nextFx: FxParams = {
        ...state.fx,
        ...patch,
        lpfCutoffHz:
          patch.lpfCutoffHz !== undefined
            ? Math.round(clamp(patch.lpfCutoffHz, 400, 12000))
            : state.fx.lpfCutoffHz,
        tapeWobble:
          patch.tapeWobble !== undefined
            ? clamp(patch.tapeWobble, 0, 1)
            : state.fx.tapeWobble,
        vinylNoise:
          patch.vinylNoise !== undefined
            ? clamp(patch.vinylNoise, 0, 1)
            : state.fx.vinylNoise,
        reverbWet:
          patch.reverbWet !== undefined
            ? clamp(patch.reverbWet, 0, 1)
            : state.fx.reverbWet,
      };

      let updatedFirstTape = false;
      let updatedFirstReverb = false;
      const nextMaster = state.fxRack.master.map((inst) => {
        if (inst.type === 'tape' && !updatedFirstTape) {
          updatedFirstTape = true;
          return {
            ...inst,
            params: {
              ...inst.params,
              tone:
                patch.lpfCutoffHz !== undefined
                  ? nextFx.lpfCutoffHz
                  : inst.params.tone,
              wow:
                patch.tapeWobble !== undefined
                  ? nextFx.tapeWobble
                  : inst.params.wow,
            },
          };
        }
        if (inst.type === 'lofi-reverb' && !updatedFirstReverb) {
          updatedFirstReverb = true;
          return {
            ...inst,
            params: {
              ...inst.params,
              mix:
                patch.reverbWet !== undefined
                  ? nextFx.reverbWet
                  : inst.params.mix,
            },
          };
        }
        return inst;
      });

      return {
        fx: nextFx,
        fxRack: {
          ...state.fxRack,
          master: nextMaster,
        },
      };
    }),

  reseedHumanize: () =>
    set((state) => ({
      humanize: {
        ...state.humanize,
        seed: Math.floor(1000 + Math.random() * 8999),
      },
    })),

  setIsPlaying: (isPlaying) => set({ isPlaying }),

  setActiveSlotIndex: (activeSlotIndex) => set({ activeSlotIndex }),

  hydrateFromSerialized: (data) =>
    set((s) => ({
      ...data,
      customChordNotes: data.customChordNotes ?? null,
      bassNotes: data.bassNotes ?? null,
      ...focusReset(data),
      ...keepChannel(s, data.song),
    })),
}));

export function hydrateStoreFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const encoded = params.get('p');
  if (!encoded) return false;
  const decoded = deserializeLabState(encoded);
  if (!decoded) return false;
  useLabStore.getState().hydrateFromSerialized(decoded);
  return true;
}
