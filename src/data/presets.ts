import type { ChordSlot, FxParams, HumanizeParams, Preset } from '../types/music';

export const DEFAULT_HUMANIZE: HumanizeParams = {
  strumMs: 14,
  timingJitterMs: 8,
  swing: 0.12,
  velocityVariance: 0.1,
  seed: 1974,
};

export const DEFAULT_FX: FxParams = {
  lpfCutoffHz: 3200,
  tapeWobble: 0.28,
  vinylNoise: 0.22,
  reverbWet: 0.3,
};

function makeSlots(symbols: readonly string[], beats = 4): readonly ChordSlot[] {
  return symbols.map((symbol, index) => ({
    id: `slot-${index + 1}`,
    symbol,
    beats,
    octaveOffset: 0,
    muted: false,
  }));
}

export const PRESETS: readonly Preset[] = [
  {
    id: 'late-night-walk',
    name: 'Late Night Walk',
    mood: 'Warm Lo-Fi Tape',
    bpm: 82,
    key: 'C Major',
    slots: makeSlots(['Fmaj7', 'C/E', 'Am9', 'Em/G']),
    humanize: { strumMs: 16, timingJitterMs: 8, swing: 0.14, velocityVariance: 0.1 },
    fx: { lpfCutoffHz: 2800, tapeWobble: 0.32, vinylNoise: 0.26, reverbWet: 0.34 },
  },
  {
    id: 'rainy-rhodes',
    name: 'Rainy Rhodes',
    mood: 'Melancholic Dusty Rhodes',
    bpm: 78,
    key: 'F Minor',
    slots: makeSlots(['Fm9', 'Bbm9', 'Eb13', 'Abmaj7']),
    humanize: { strumMs: 18, timingJitterMs: 10, swing: 0.18, velocityVariance: 0.12 },
    fx: { lpfCutoffHz: 2200, tapeWobble: 0.38, vinylNoise: 0.34, reverbWet: 0.42 },
  },
  {
    id: 'neo-soul-velvet',
    name: 'Neo-Soul Velvet',
    mood: 'Dilla Pocket / Extended Jazz',
    bpm: 86,
    key: 'D Minor',
    slots: makeSlots(['Dm9', 'G13', 'Cmaj9', 'A7alt']),
    humanize: { strumMs: 14, timingJitterMs: 9, swing: 0.22, velocityVariance: 0.11 },
    fx: { lpfCutoffHz: 3600, tapeWobble: 0.24, vinylNoise: 0.18, reverbWet: 0.28 },
  },
  {
    id: 'tokyo-subway',
    name: 'Tokyo Subway',
    mood: 'City Pop / Glassy',
    bpm: 84,
    key: 'G Major',
    slots: makeSlots(['Cmaj7', 'Bm7', 'Am9', 'Gmaj7']),
    humanize: { strumMs: 12, timingJitterMs: 6, swing: 0.08, velocityVariance: 0.09 },
    fx: { lpfCutoffHz: 4600, tapeWobble: 0.2, vinylNoise: 0.14, reverbWet: 0.32 },
  },
  {
    id: 'sunday-coffee',
    name: 'Sunday Coffee',
    mood: 'Mellow Acoustic Porch',
    bpm: 80,
    key: 'Eb Major',
    slots: makeSlots(['Abmaj7', 'Gm7', 'Fm9', 'Eb/G']),
    humanize: { strumMs: 15, timingJitterMs: 7, swing: 0.12, velocityVariance: 0.08 },
    fx: { lpfCutoffHz: 3100, tapeWobble: 0.25, vinylNoise: 0.2, reverbWet: 0.3 },
  },
  {
    id: 'midnight-loop',
    name: 'Midnight Loop',
    mood: 'Smoky Minor Cadence',
    bpm: 88,
    key: 'A Minor',
    slots: makeSlots(['Am9', 'Fmaj7', 'Dm9', 'E7#9']),
    humanize: { strumMs: 13, timingJitterMs: 9, swing: 0.16, velocityVariance: 0.12 },
    fx: { lpfCutoffHz: 2600, tapeWobble: 0.34, vinylNoise: 0.28, reverbWet: 0.36 },
  },
];
