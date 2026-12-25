import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_FX_PER_BUS,
  MAX_SLOTS,
  MIN_SLOTS,
  buildShareUrl,
  deserializeLabState,
  extractSerializableState,
  hydrateStoreFromUrl,
  serializeLabState,
  useLabStore,
} from './useLabStore';

describe('useLabStore', () => {
  beforeEach(() => {
    useLabStore.getState().loadPreset('late-night-walk');
    window.history.replaceState({}, '', '/');
  });

  it('remembers channel views, validates shortcuts and keeps focus out of shared music', () => {
    const store = useLabStore.getState();
    const snapshot = serializeLabState(store);
    store.openSynthEditor('melody');
    store.setActiveChannel('drums', 'synth');
    expect(useLabStore.getState().channelSubView).toBe('main');
    store.setChannelSubView('fx');
    store.setActiveChannel('bass', 'bend');
    expect(useLabStore.getState().channelSubView).toBe('main');
    store.setActiveChannel('master');
    expect(useLabStore.getState().channelSubView).toBe('feel');
    store.setActiveChannel('mix');
    store.setActiveChannel('melody');
    expect(useLabStore.getState().channelSubView).toBe('synth');
    store.setActiveChannel('drums');
    expect(useLabStore.getState().channelSubView).toBe('fx');
    expect(serializeLabState(useLabStore.getState())).toBe(snapshot);
  });

  it('round-trips serialized state via Base64 URL-safe encoding', () => {
    const store = useLabStore.getState();
    store.setBpm(94);
    store.setVoiceLeading(false);
    store.updateSlot('slot-2', { symbol: 'G/B', beats: 2, octaveOffset: 1 });
    store.toggleMuteSlot('slot-4');
    store.setHumanize({ strumMs: 22, swing: 0.25, seed: 4242 });
    store.setFx({ lpfCutoffHz: 1850, vinylNoise: 0.45 });

    const snapshot = extractSerializableState(useLabStore.getState());
    const encoded = serializeLabState(snapshot);
    expect(encoded).not.toContain('=');
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');

    const restored = deserializeLabState(encoded);
    expect(restored).toEqual(snapshot);
  });

  it('returns null for corrupt or invalid encoded payloads', () => {
    expect(deserializeLabState('')).toBeNull();
    expect(deserializeLabState('!!!not-base64!!!')).toBeNull();
    expect(deserializeLabState(serializeLabState(useLabStore.getState()).slice(0, 10))).toBeNull();
  });

  it('shares locked phrases, custom rhythms and monitor levels without local samples', () => {
    const store = useLabStore.getState();
    store.setMelody({
      enabled: true,
      lockedSlots: ['slot-2'],
      phrases: { 'slot-2': [null, 75, 86, null] },
    });
    store.setDrums({
      enabled: true,
      pattern: { ...store.drums.pattern, RIM: '0010001000100010'.repeat(2) },
    });
    store.setMix('bass', { muted: true, volume: 0.33 });
    const state = { ...useLabStore.getState(), sampleNames: { KICK: 'private.wav' } };
    const restored = deserializeLabState(serializeLabState(state));
    expect(restored).toEqual(extractSerializableState(state));
    expect(restored).not.toHaveProperty('sampleNames');
  });

  it('opens legacy projects without clips for the tracks they had off', () => {
    const legacy = JSON.stringify(extractSerializableState(useLabStore.getState()),
      (key, value) => ['drums', 'melody', 'mix', 'song'].includes(key) ? undefined : value);
    const restored = deserializeLabState(btoa(legacy));
    const { patterns, clips } = restored!.song;
    expect(
      clips.map((c) => patterns.find((p) => p.id === c.patternId)?.track),
    ).toEqual(['chords', 'bass']);
    expect(restored?.mix.chords.volume).toBe(1);
  });

  it('builds a share URL with ?p= and hydrates store from window.location.search', () => {
    const store = useLabStore.getState();
    store.loadPreset('midnight-loop');
    store.setBpm(91);

    const shareUrl = buildShareUrl(
      extractSerializableState(useLabStore.getState()),
      'https://harmonic.lab/',
    );
    const parsedUrl = new URL(shareUrl);
    expect(parsedUrl.searchParams.get('p')).toBeTruthy();

    // Switch away to a different preset before hydrating from URL
    store.loadPreset('late-night-walk');
    expect(useLabStore.getState().bpm).toBe(82);

    window.history.replaceState({}, '', `/?p=${parsedUrl.searchParams.get('p')}`);
    const hydrated = hydrateStoreFromUrl();
    expect(hydrated).toBe(true);
    expect(useLabStore.getState().bpm).toBe(91);
    expect(useLabStore.getState().slots[3].symbol).toBe('E7#9');
  });

  it('enforces 1 to 16 pad slots when adding or removing slots', () => {
    const store = useLabStore.getState();
    expect(useLabStore.getState().slots).toHaveLength(4);

    // Cannot remove below MIN_SLOTS (1)
    for (let i = 0; i < 6; i++) {
      const id = useLabStore.getState().slots[0].id;
      store.removeSlot(id);
    }
    expect(useLabStore.getState().slots).toHaveLength(MIN_SLOTS);

    // Add up to MAX_SLOTS (16)
    for (let i = 0; i < 20; i++) {
      store.addSlot();
    }
    expect(useLabStore.getState().slots).toHaveLength(MAX_SLOTS);

    // Remove one back down to 15
    const lastId = useLabStore.getState().slots[MAX_SLOTS - 1].id;
    store.removeSlot(lastId);
    expect(useLabStore.getState().slots).toHaveLength(MAX_SLOTS - 1);
  });

  it('duplicates progressions 4 -> 8 -> 16 with cloned phrases/locks and preserves instrument in ?p= share URLs', () => {
    const store = useLabStore.getState();
    store.setMelody({
      enabled: true,
      instrument: 'wurli-lead',
      phrases: { 'slot-1': [72, 74, null, 76, null, null, null, null] },
      lockedSlots: ['slot-1'],
    });

    store.duplicateProgression();
    expect(useLabStore.getState().slots).toHaveLength(8);
    const clonedSlotId = useLabStore.getState().slots[4].id;
    expect(useLabStore.getState().melody.phrases[clonedSlotId]).toEqual([
      72, 74, null, 76, null, null, null, null,
    ]);
    expect(useLabStore.getState().melody.lockedSlots).toContain(clonedSlotId);

    store.duplicateProgression();
    expect(useLabStore.getState().slots).toHaveLength(MAX_SLOTS);
    expect(useLabStore.getState().activePadBank).toBe(1);

    // Further duplication stops strictly at 16
    store.duplicateProgression();
    expect(useLabStore.getState().slots).toHaveLength(MAX_SLOTS);

    // Duplicate single pad when < 16
    store.removeSlot(useLabStore.getState().slots[15].id);
    expect(useLabStore.getState().slots).toHaveLength(15);
    store.duplicatePad('slot-1');
    expect(useLabStore.getState().slots).toHaveLength(MAX_SLOTS);

    // Round-trip ?p= URL with 16 pads and wurli-lead instrument
    const snapshot = extractSerializableState(useLabStore.getState());
    const restored = deserializeLabState(serializeLabState(snapshot));
    expect(restored?.slots).toHaveLength(16);
    expect(restored?.melody.instrument).toBe('wurli-lead');

    // Legacy payloads without melody.instrument fall back cleanly to lofi-bell
    const legacyJson = JSON.stringify(snapshot).replace(
      ',"instrument":"wurli-lead"',
      '',
    );
    const bytes = new TextEncoder().encode(legacyJson);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const legacyEncoded = btoa(bin)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const legacyRestored = deserializeLabState(legacyEncoded);
    expect(legacyRestored?.melody.instrument).toBe('lofi-bell');
  });

  it('manages per-bus FX chains, bypass/reorder, Master quick-FX sync, pan/solo, and legacy URLs', () => {
    const store = useLabStore.getState();

    // Default master chain starts with tape, lofi-reverb, soft-clipper
    expect(useLabStore.getState().fxRack.master.map((f) => f.type)).toEqual([
      'tape',
      'lofi-reverb',
      'soft-clipper',
    ]);
    expect(useLabStore.getState().fxRack.chords).toEqual([]);

    // Add, clamp param, reorder, toggle, remove on chords bus
    store.addFx('chords', 'bitcrusher');
    store.addFx('chords', 'dj-filter');
    store.addFx('chords', 'sidechain');
    let chain = useLabStore.getState().fxRack.chords;
    expect(chain.map((f) => f.type)).toEqual([
      'bitcrusher',
      'dj-filter',
      'sidechain',
    ]);

    store.updateFxParam('chords', chain[0].id, 'bitDepth', 2); // clamps to 4
    expect(useLabStore.getState().fxRack.chords[0].params.bitDepth).toBe(4);

    store.moveFx('chords', chain[2].id, -1);
    expect(useLabStore.getState().fxRack.chords.map((f) => f.type)).toEqual([
      'bitcrusher',
      'sidechain',
      'dj-filter',
    ]);

    store.toggleFx('chords', chain[1].id);
    expect(useLabStore.getState().fxRack.chords[2].enabled).toBe(false);

    store.removeFx('chords', chain[0].id);
    expect(useLabStore.getState().fxRack.chords.map((f) => f.type)).toEqual([
      'sidechain',
      'dj-filter',
    ]);

    // Enforce MAX_FX_PER_BUS limit
    for (let i = 0; i < 15; i++) store.addFx('bass', 'tape');
    expect(useLabStore.getState().fxRack.bass).toHaveLength(MAX_FX_PER_BUS);

    // Quick FX <-> Master Rack bidirectional sync
    store.setFx({ lpfCutoffHz: 1950, tapeWobble: 0.48, reverbWet: 0.62 });
    const masterAfterQuick = useLabStore.getState().fxRack.master;
    expect(masterAfterQuick[0].params.tone).toBe(1950);
    expect(masterAfterQuick[0].params.wow).toBe(0.48);
    expect(masterAfterQuick[1].params.mix).toBe(0.62);

    store.updateFxParam('master', masterAfterQuick[0].id, 'tone', 5200);
    expect(useLabStore.getState().fx.lpfCutoffHz).toBe(5200);

    // View jump + mixer pan/solo + master volume clamping
    store.openBusFxRack('melody');
    expect(useLabStore.getState().channelSubView).toBe('fx');
    expect(useLabStore.getState().activeChannel).toBe('melody');

    store.setMix('melody', { pan: -1.8, solo: true });
    expect(useLabStore.getState().mix.melody.pan).toBe(-1);
    expect(useLabStore.getState().mix.melody.solo).toBe(true);
    store.setMasterMix({ volume: 1.5, muted: true });
    expect(useLabStore.getState().masterMix).toEqual({
      volume: 1.25,
      muted: true,
    });

    // Share URL round-trip preserves multi-bus fxRack & mixer
    const snapshot = extractSerializableState(useLabStore.getState());
    const restored = deserializeLabState(serializeLabState(snapshot));
    expect(restored).toEqual(snapshot);

    // Legacy ?p= payloads without fxRack, masterMix, pan, or solo fall back cleanly
    const legacySnapshot = JSON.stringify(snapshot, (k, v) =>
      ['fxRack', 'masterMix', 'pan', 'solo'].includes(k) ? undefined : v,
    );
    const bytes = new TextEncoder().encode(legacySnapshot);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const legacyParam = btoa(bin)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const legacyDecoded = deserializeLabState(legacyParam);
    expect(legacyDecoded?.masterMix).toEqual({ volume: 1, muted: false });
    expect(legacyDecoded?.mix.melody.pan).toBe(0);
    expect(legacyDecoded?.mix.melody.solo).toBe(false);
    expect(legacyDecoded?.fxRack.master.map((f) => f.type)).toEqual([
      'tape',
      'lofi-reverb',
      'soft-clipper',
    ]);
    expect(legacyDecoded?.fxRack.chords).toEqual([]);

    // Reset bus clears track bus & restores master defaults
    store.resetFxRack('chords');
    expect(useLabStore.getState().fxRack.chords).toEqual([]);
    store.resetFxRack('master');
    expect(useLabStore.getState().fxRack.master.map((f) => f.type)).toEqual([
      'tape',
      'lofi-reverb',
      'soft-clipper',
    ]);
  });

  it('manages Serum-Lite SynthPatch presets, modMatrix, macros, melody sync, and ?p= serialization', () => {
    const store = useLabStore.getState();

    // Switching chord preset updates synths.chords
    store.loadSynthPreset('chords', 'juno-tape-pad');
    expect(useLabStore.getState().synths.chords.name).toBe('Juno Tape Pad');
    expect(useLabStore.getState().synths.chords.voicing.maxVoices).toBe(8);

    // Bi-directional melody instrument sync
    store.loadSynthPreset('melody', 'tape-flute');
    expect(useLabStore.getState().melody.instrument).toBe('tape-flute');
    store.setMelody({ instrument: 'wurli-lead' });
    expect(useLabStore.getState().synths.melody.id).toBe('wurli-lead');

    // Mod Matrix add/update/remove & cap at 8
    for (let i = 0; i < 10; i++) {
      store.addModRoute('chords');
    }
    expect(useLabStore.getState().synths.chords.modMatrix).toHaveLength(8);
    const firstModId = useLabStore.getState().synths.chords.modMatrix[0].id;
    store.updateModRoute('chords', firstModId, { amount: 2.5 }); // clamps to 1
    expect(
      useLabStore.getState().synths.chords.modMatrix[0].amount,
    ).toBe(1);
    store.removeModRoute('chords', firstModId);
    expect(useLabStore.getState().synths.chords.modMatrix).toHaveLength(7);

    // Macro update & rename + patch reset
    store.setSynthMacro('chords', 0, { value: 1.4, name: 'air' });
    const macro0 = useLabStore.getState().synths.chords.macros[0];
    expect(macro0.value).toBe(1);
    expect(macro0.name).toBe('AIR');

    store.resetSynthPatch('chords');
    expect(useLabStore.getState().synths.chords.macros[0].name).toBe('TONE');

    // URL round-trip preserves customized synth patches
    store.updateSynthPatch('bass', { analogDrift: 0.65 });
    const snapshot = extractSerializableState(useLabStore.getState());
    const restored = deserializeLabState(serializeLabState(snapshot));
    expect(restored?.synths.bass.analogDrift).toBe(0.65);

    // Legacy ?p= payload without synths restores factory defaults cleanly
    const legacyJson = JSON.stringify(snapshot, (k, v) =>
      k === 'synths' ? undefined : v,
    );
    const bytes = new TextEncoder().encode(legacyJson);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const legacyEncoded = btoa(bin)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const legacyRestored = deserializeLabState(legacyEncoded);
    expect(legacyRestored?.synths.chords.id).toBe('fm-rhodes');
    expect(legacyRestored?.synths.melody.id).toBe('wurli-lead');
    expect(legacyRestored?.synths.bass.voicing.mode).toBe('mono');
  });
});
