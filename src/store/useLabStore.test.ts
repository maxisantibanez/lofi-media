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

  it('enforces 4 to 8 pad slots when adding or removing slots', () => {
    const store = useLabStore.getState();
    expect(useLabStore.getState().slots).toHaveLength(MIN_SLOTS);

    // Cannot remove below MIN_SLOTS (4)
    store.removeSlot('slot-1');
    expect(useLabStore.getState().slots).toHaveLength(MIN_SLOTS);

    // Add up to MAX_SLOTS (8)
    for (let i = 0; i < 6; i++) {
      store.addSlot();
    }
    expect(useLabStore.getState().slots).toHaveLength(MAX_SLOTS);

    // Remove one back down to 7
    const lastId = useLabStore.getState().slots[MAX_SLOTS - 1].id;
    store.removeSlot(lastId);
    expect(useLabStore.getState().slots).toHaveLength(MAX_SLOTS - 1);
  });
});
