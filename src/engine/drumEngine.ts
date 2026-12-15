import type { Channel, Drums } from '../types/music';

export const gm: Record<Channel, number> = {
  KICK: 36,
  SNARE: 38,
  RIM: 37,
  CH: 42,
  OH: 46,
};
export const patterns: Record<string, Drums['pattern']> = {
  'Boom Bap': {
    KICK: '1000001010100000',
    SNARE: '0000100000001000',
    RIM: '0000000000000001',
    CH: '1010101010101000',
    OH: '0000000000000010',
  },
  'Lazy Dilla': {
    KICK: '1001000100100100',
    SNARE: '0000100000001000',
    RIM: '0000001000010000',
    CH: '1011010010110100',
    OH: '0000001000000010',
  },
  'Halftime Chill': {
    KICK: '1000001000000100',
    SNARE: '0000000010000000',
    RIM: '0000100000000010',
    CH: '1010100010101000',
    OH: '0000000100000000',
  },
  'Neo-Soul': {
    KICK: '1000010001100010',
    SNARE: '0000100000001000',
    RIM: '0010000100010000',
    CH: '1011101010111001',
    OH: '0000000000000010',
  },
};
export const defaultDrums: Drums = {
  enabled: false,
  drumSwing: 0.18,
  snareLaybackMs: 12,
  pattern: patterns['Boom Bap'],
};

export function drumOffset(
  channel: Channel,
  step: number,
  bpm: number,
  drums: Drums,
) {
  return (
    (step % 2 ? (drums.drumSwing * 15) / bpm : 0) +
    (channel === 'SNARE' ? drums.snareLaybackMs / 1000 : 0)
  );
}

export function mapDrumFile(name: string): Channel | undefined {
  const base = name.toLowerCase().replace(/\.[^.]+$/, '');
  if (/open|(?:^|[^a-z])oh(?![a-z])/.test(base)) return 'OH';
  if (/kick|(?:^|[^a-z])bd(?![a-z])/.test(base)) return 'KICK';
  if (/snare|(?:^|[^a-z])sd(?![a-z])/.test(base)) return 'SNARE';
  if (/rim|clap/.test(base)) return 'RIM';
  if (/hat|(?:^|[^a-z])(?:ch|hh)(?![a-z])/.test(base)) return 'CH';
}
