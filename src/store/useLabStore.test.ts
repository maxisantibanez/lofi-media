import { beforeEach, describe, expect, it } from 'vitest';
import {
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
      pattern: { ...store.drums.pattern, RIM: '0010001000100010' },
    });
    store.setMix('bass', { muted: true, volume: 0.33 });
    const state = { ...useLabStore.getState(), sampleNames: { KICK: 'private.wav' } };
    const restored = deserializeLabState(serializeLabState(state));
    expect(restored).toEqual(extractSerializableState(state));
    expect(restored).not.toHaveProperty('sampleNames');
  });

  it('opens legacy projects with both additional tracks disabled', () => {
    const legacy = JSON.stringify(extractSerializableState(useLabStore.getState()),
      (key, value) => ['drums', 'melody', 'mix'].includes(key) ? undefined : value);
    const restored = deserializeLabState(btoa(legacy));
    expect(restored?.melody.enabled).toBe(false);
    expect(restored?.drums.enabled).toBe(false);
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
});
