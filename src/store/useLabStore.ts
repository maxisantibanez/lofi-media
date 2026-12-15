import { create } from 'zustand';
import { DEFAULT_FX, DEFAULT_HUMANIZE, PRESETS } from '../data/presets';
import { defaultDrums } from '../engine/drumEngine';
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
import { defaultMelody, melodyPhrase, reroll } from '../engine/melodyEngine';
import { isMelodyInstrumentId } from '../engine/melodyInstruments';
import { resolveProgression } from '../engine/voiceLeading';
import {
  FX_BUS_IDS,
  type FxBusId,
  type FxInstance,
  type FxPluginType,
  type FxRackState,
  type PerformDeckMode,
  type StudioView,
  type SynthTrackId,
} from '../types/fx';
import {
  channels,
  tracks,
  type ChordSlot,
  type Drums,
  type FxParams,
  type HumanizeParams,
  type MasterMix,
  type Melody,
  type Mixer,
  type Preset,
  type SerializedLabState,
  type Track,
} from '../types/music';

export const MIN_SLOTS = 1;
export const MAX_SLOTS = 16;
export const MIN_BPM = 50;
export const MAX_BPM = 160;
export const MAX_FX_PER_BUS = 10;

export interface LiveNoteInfo {
  readonly note: string;
  readonly keycap: string;
  readonly degree: number;
}

export interface LabState extends SerializedLabState {
  setMelody: (patch: Partial<Melody>) => void;
  reroll: () => void;
  setDrums: (patch: Partial<Drums>) => void;
  setMix: (track: Track, patch: Partial<Mixer[Track]>) => void;
  setMasterMix: (patch: Partial<MasterMix>) => void;
  activeView: StudioView;
  performDeckMode: PerformDeckMode;
  selectedFxBus: FxBusId;
  selectedSynthTrack: SynthTrackId;
  setActiveView: (view: StudioView) => void;
  setPerformDeckMode: (mode: PerformDeckMode) => void;
  setSelectedFxBus: (bus: FxBusId) => void;
  setSelectedSynthTrack: (track: SynthTrackId) => void;
  openBusFxRack: (bus: FxBusId) => void;
  addFx: (bus: FxBusId, type: FxPluginType) => void;
  removeFx: (bus: FxBusId, id: string) => void;
  toggleFx: (bus: FxBusId, id: string) => void;
  moveFx: (bus: FxBusId, id: string, direction: -1 | 1) => void;
  updateFxParam: (
    bus: FxBusId,
    id: string,
    key: string,
    value: number,
  ) => void;
  resetFxRack: (bus?: FxBusId) => void;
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
  setLiveKeyActive: (code: string, active: boolean, info?: LiveNoteInfo) => void;
  clearLiveKeys: () => void;
  clearMelodyPhrases: () => void;
  recordLiveMelodyStep: (midi: number) => void;
  setActivePadBank: (bank: 0 | 1) => void;
  setFollowBank: (follow: boolean) => void;
  duplicateProgression: () => void;
  duplicatePad: (slotId: string) => void;
  playhead: { drum: number; melody: number };
  sampleNames: Partial<Record<(typeof channels)[number], string>>;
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
  const out = {} as Record<FxBusId, FxInstance[]>;
  for (const bus of FX_BUS_IDS) {
    out[bus] = (rack[bus] ?? []).map((inst) => ({
      id: inst.id,
      type: inst.type,
      enabled: inst.enabled,
      params: normalizeFxParams(inst.type, inst.params),
    }));
  }
  return out;
}

function cloneMix(mix: Mixer): Mixer {
  return {
    chords: { ...mix.chords },
    bass: { ...mix.bass },
    melody: { ...mix.melody },
    drums: { ...mix.drums },
  };
}

function presetToInitialState(preset: Preset): SerializedLabState {
  const fx: FxParams = { ...DEFAULT_FX, ...(preset.fx ?? {}) };
  return {
    melody: defaultMelody,
    drums: defaultDrums,
    mix: cloneMix(defaultMix),
    masterMix: { ...defaultMasterMix },
    fxRack: createDefaultFxRack(fx),
    bpm: preset.bpm,
    key: preset.key,
    activePresetId: preset.id,
    voiceLeading: true,
    slots: preset.slots.map((s) => ({ ...s })),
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
    drums: state.drums,
    mix: cloneMix(state.mix),
    masterMix: { ...state.masterMix },
    fxRack: cloneFxRack(state.fxRack),
    bpm: state.bpm,
    key: state.key,
    activePresetId: state.activePresetId,
    voiceLeading: state.voiceLeading,
    slots: state.slots.map((s) => ({ ...s })),
    humanize: { ...state.humanize },
    fx: { ...state.fx },
  };
}

export function serializeLabState(state: SerializedLabState): string {
  const payload = extractSerializableState(state);
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return toBase64Url(bytes);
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

function nextUniqueFxId(
  bus: FxBusId,
  type: FxPluginType,
  existing: readonly FxInstance[],
): string {
  const used = new Set(existing.map((item) => item.id));
  let counter = existing.length + 1;
  while (used.has(`${bus}-${type}-${counter}`)) {
    counter += 1;
  }
  return `${bus}-${type}-${counter}`;
}

function readFxRack(raw: unknown, fx: FxParams): FxRackState | null {
  if (raw === undefined) {
    return createDefaultFxRack(fx);
  }
  if (!isRecord(raw)) return null;

  const out = {} as Record<FxBusId, FxInstance[]>;
  for (const bus of FX_BUS_IDS) {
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
          : nextUniqueFxId(bus, item.type, list);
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

function readGroove(data: Record<string, unknown>, slots: ChordSlot[], fx: FxParams) {
  const m = data.melody ?? defaultMelody;
  const d = data.drums ?? defaultDrums;
  const levels = data.mix ?? defaultMix;
  if (
    !isRecord(m) ||
    !isRecord(d) ||
    !isRecord(levels) ||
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
  for (const { id } of slots) {
    if (!Object.hasOwn(m.phrases, id)) continue;
    const notes = m.phrases[id];
    if (
      !Array.isArray(notes) ||
      notes.length > 32 ||
      !notes.every(
        (n) => n === null || (Number.isInteger(n) && n >= 48 && n <= 96),
      )
    )
      return null;
    phrases[id] = notes;
  }
  const melody: Melody = {
    enabled: m.enabled,
    instrument,
    seed: m.seed >>> 0,
    density: clamp(m.density, 0, 1),
    style: m.style,
    phrases,
    lockedSlots: m.lockedSlots.filter((id) => Object.hasOwn(phrases, id)),
  };
  const pattern = { ...defaultDrums.pattern };
  for (const ch of channels) {
    const row = d.pattern[ch];
    if (typeof row !== 'string' || !/^[01]{16}$/.test(row)) return null;
    pattern[ch] = row;
  }
  const drums: Drums = {
    enabled: d.enabled,
    pattern,
    drumSwing: clamp(d.drumSwing, 0, 0.5),
    snareLaybackMs: clamp(d.snareLaybackMs, 0, 30),
  };
  const mix = cloneMix(defaultMix);
  for (const track of tracks) {
    const level = levels[track];
    if (
      !isRecord(level) ||
      typeof level.volume !== 'number' ||
      typeof level.muted !== 'boolean'
    )
      return null;
    if (level.pan !== undefined && typeof level.pan !== 'number') return null;
    if (level.solo !== undefined && typeof level.solo !== 'boolean') return null;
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

  const fxRack = readFxRack(data.fxRack, fx);
  if (!fxRack) return null;

  return { melody, drums, mix, masterMix, fxRack };
}

export function deserializeLabState(
  encoded: string,
): SerializedLabState | null {
  try {
    if (!encoded || encoded.length > 65536) return null;
    const bytes = fromBase64Url(encoded);
    const json = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed)) return null;

    if (
      typeof parsed.bpm !== 'number' ||
      typeof parsed.key !== 'string' ||
      typeof parsed.voiceLeading !== 'boolean' ||
      !Array.isArray(parsed.slots) ||
      !isRecord(parsed.humanize) ||
      !isRecord(parsed.fx)
    ) {
      return null;
    }

    if (parsed.slots.length < MIN_SLOTS || parsed.slots.length > MAX_SLOTS) {
      return null;
    }

    const slots: ChordSlot[] = [];
    for (let i = 0; i < parsed.slots.length; i++) {
      const rawSlot = parsed.slots[i];
      if (!isRecord(rawSlot)) return null;
      if (
        typeof rawSlot.id !== 'string' ||
        typeof rawSlot.symbol !== 'string' ||
        typeof rawSlot.beats !== 'number' ||
        typeof rawSlot.octaveOffset !== 'number' ||
        typeof rawSlot.muted !== 'boolean'
      ) {
        return null;
      }

      slots.push({
        id: rawSlot.id || `slot-${i + 1}`,
        symbol: rawSlot.symbol.trim() || 'Cmaj7',
        beats: clamp(rawSlot.beats, 1, 16),
        octaveOffset: clamp(Math.round(rawSlot.octaveOffset), -1, 1),
        muted: rawSlot.muted,
      });
    }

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

    const groove = readGroove(parsed, slots, cleanFx);
    if (!groove) return null;
    return {
      ...groove,
      bpm: Math.round(clamp(parsed.bpm, MIN_BPM, MAX_BPM)),
      key: parsed.key.slice(0, 32) || 'C Major',
      activePresetId:
        typeof parsed.activePresetId === 'string'
          ? parsed.activePresetId
          : null,
      voiceLeading: parsed.voiceLeading,
      slots,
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

export function buildShareUrl(
  state: SerializedLabState,
  baseUrl?: string,
): string {
  const encoded = serializeLabState(state);
  const originAndPath =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'http://localhost/');
  const url = new URL(originAndPath);
  url.searchParams.set('p', encoded);
  return url.toString();
}

const initialPreset = PRESETS[0];
const initialState = presetToInitialState(initialPreset);

export const useLabStore = create<LabState>((set) => ({
  ...initialState,
  sampleNames: {},
  playhead: { drum: -1, melody: -1 },
  activeView: 'perform',
  performDeckMode: 'Chords',
  selectedFxBus: 'master',
  selectedSynthTrack: 'chords',
  keyboardPlayEnabled: false,
  keyboardScaleMode: 'pentatonic',
  keyboardBaseOctave: 4,
  keyboardRecordEnabled: false,
  activeLiveKeyCodes: [],
  lastLiveNote: null,
  activePadBank: 0,
  followBank: true,
  setMelody: (patch) => set((s) => ({ melody: { ...s.melody, ...patch } })),
  reroll: () => set((s) => ({ melody: reroll(s.melody) })),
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
            pan:
              patch.pan !== undefined ? clamp(patch.pan, -1, 1) : prev.pan,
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
  setActiveView: (activeView) => set({ activeView }),
  setPerformDeckMode: (performDeckMode) => set({ performDeckMode }),
  setSelectedFxBus: (selectedFxBus) => set({ selectedFxBus }),
  setSelectedSynthTrack: (selectedSynthTrack) => set({ selectedSynthTrack }),
  openBusFxRack: (selectedFxBus) =>
    set({ selectedFxBus, activeView: 'fx' }),
  addFx: (bus, type) =>
    set((s) => {
      const current = s.fxRack[bus] ?? [];
      if (current.length >= MAX_FX_PER_BUS) return s;
      if (!FX_PLUGIN_LIST.some((p) => p.type === type)) return s;
      const id = nextUniqueFxId(bus, type, current);
      const nextInst = createFxInstance(type, id);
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
      return {
        fxRack: {
          ...s.fxRack,
          [bus]: filtered,
        },
      };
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
      if (!bus) {
        return { fxRack: defaults };
      }
      return {
        fxRack: {
          ...s.fxRack,
          [bus]: bus === 'master' ? defaults.master : [],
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
          lockedSlots: s.slots.map((slot) => slot.id),
        },
      };
    }),
  recordLiveMelodyStep: (midi) =>
    set((s) => {
      if (!s.keyboardRecordEnabled || !s.isPlaying) return s;
      const resolved = resolveProgression(s.slots, s.voiceLeading);
      const slotIndex = s.activeSlotIndex >= 0 ? s.activeSlotIndex : 0;
      const chord = resolved[slotIndex];
      if (!chord) return s;

      const currentPhrase = melodyPhrase(chord, s.key, s.melody);
      const rawStep = s.playhead.melody;
      const step =
        rawStep >= 0 && rawStep < currentPhrase.length ? rawStep : 0;
      const nextPhrase = currentPhrase.slice();
      nextPhrase[step] = midi;

      const lockedSlots = s.melody.lockedSlots.includes(chord.slotId)
        ? s.melody.lockedSlots
        : [...s.melody.lockedSlots, chord.slotId];

      return {
        melody: {
          ...s.melody,
          enabled: true,
          phrases: {
            ...s.melody.phrases,
            [chord.slotId]: nextPhrase,
          },
          lockedSlots,
        },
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
      return {
        activePresetId: null,
        slots: nextSlots,
        activePadBank: nextSlots.length > 8 ? 1 : 0,
        melody: {
          ...state.melody,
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

      return {
        activePresetId: null,
        slots: nextSlots,
        selectedSlotId: nextId,
        activePadBank: idx + 1 >= 8 ? 1 : state.activePadBank,
        melody: {
          ...state.melody,
          phrases: nextPhrases,
          lockedSlots: nextLocked,
        },
      };
    }),

  loadPreset: (presetId) => {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const next = presetToInitialState(preset);
    set({
      ...next,
      selectedSlotId: next.slots[0].id,
      activeSlotIndex: -1,
      activePadBank: 0,
    });
  },

  selectSlot: (slotId) => set({ selectedSlotId: slotId }),

  updateSlot: (slotId, patch) =>
    set((state) => ({
      activePresetId: null,
      slots: state.slots.map((slot) => {
        if (slot.id !== slotId) return slot;
        return {
          ...slot,
          ...patch,
          beats:
            patch.beats !== undefined ? clamp(patch.beats, 1, 16) : slot.beats,
          octaveOffset:
            patch.octaveOffset !== undefined
              ? clamp(Math.round(patch.octaveOffset), -1, 1)
              : slot.octaveOffset,
        };
      }),
    })),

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
      delete phrases[slotId];
      return {
        activePresetId: null,
        slots: nextSlots,
        activePadBank: nextSlots.length <= 8 ? 0 : state.activePadBank,
        melody: {
          ...state.melody,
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
    set({
      ...data,
      selectedSlotId: data.slots[0]?.id ?? 'slot-1',
      activeSlotIndex: -1,
      activePadBank: 0,
    }),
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
