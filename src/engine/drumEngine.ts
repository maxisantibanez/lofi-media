import { channels, type Channel, type Drums } from '../types/music';
import { createRng } from './humanizer';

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
  'Boom Bap Ghost': {
    KICK: '30000010001000003000001000100200',
    SNARE: '00003002000030000000300200203002',
    RIM: '00000000000000000000000000000010',
    CH: '10201020102010201020102010201200',
    OH: '00000000000000000000000000000010',
  },
  'Drunk Pocket': {
    KICK: '30010000001200013001000000100100',
    SNARE: '00003000020030020000300002003020',
    RIM: '00000020000000000010000200000000',
    CH: '10121021101210201012102110021012',
    OH: '00000000000000100000000000000000',
  },
  'Brush Shuffle': {
    KICK: '20000000200000002000000020000100',
    SNARE: '02003020020030200200302002003022',
    RIM: '00000000000000000000001000000000',
    CH: '10201120102011201020112010201020',
    OH: '00000000000000000000000000000100',
  },
  'Open Hook': {
    KICK: '30000100301000003000010030010010',
    SNARE: '00003000000030020000300000023010',
    RIM: '00100000001000000010000000100000',
    CH: '10201000102010001020100010200020',
    OH: '00000020000000200000002000000000',
  },
  'Rim Break': {
    KICK: '3000000000200000',
    SNARE: '0000000000000000',
    RIM: '0000300000003002',
    CH: '1000200010002000',
    OH: '0000000000000000',
  },
  'House Four': {
    KICK: '30001000300010003000100030001002',
    SNARE: '00003000000030000000300000003020',
    RIM: '00000010000000000000001000010000',
    CH: '10021002100210021002100210021202',
    OH: '00100010001000100010001000100010',
  },
  'Techno Drive': {
    KICK: '30003000300030003000300030003002',
    SNARE: '00001000000010000000100000001001',
    RIM: '00020010020001000002001002000100',
    CH: '21212121212121212121212121212122',
    OH: '00200020002000200020002000200020',
  },
  'Trap Hop': {
    KICK: '30000010003000003000001000300100',
    SNARE: '00000000300000000000000030000020',
    RIM: '00000000000000100000000000000000',
    CH: '10101010101011111010101012121111',
    OH: '00000000000000000000001000000000',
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

export const STEP_VELOCITY = [0, 0.8, 0.42, 1] as const;

const FILLS: readonly Partial<Record<Channel, string>>[] = [
  { KICK: '10000000', SNARE: '00102123' },
  { KICK: '10010000', SNARE: '00200313', RIM: '01001000' },
  { KICK: '30001010', SNARE: '02300203', OH: '00000010' },
  { KICK: '10000000', SNARE: '30303333' },
];

export const FILL_STEPS = 8;

/** One sixteenth of a fill that may start anywhere, not only halfway through a bar. */
export interface FillStep {
  readonly variant: number;
  /** Counts up to FILL_STEPS - 1, the last sixteenth of the fill. */
  readonly column: number;
}

export const pickFill = (seed: number, bar: number) =>
  Math.floor(createRng(seed + bar * 977 + 5)() * FILLS.length);

interface HitOptions {
  readonly bar?: number;
  /** True fills the second half of the bar. */
  readonly fill?: boolean | FillStep;
  readonly seed?: number;
}

export interface DrumHit {
  readonly channel: Channel;
  readonly velocity: number;
  readonly offsetSec: number;
}

/**
 * Hits of one sixteenth. `step` counts from the start of the section and `bar` from the
 * start of playback, so a pattern keeps changing from bar to bar yet stays reproducible.
 */
export function drumHits(
  drums: Drums,
  step: number,
  bpm: number,
  { bar = 0, fill = false, seed = 0 }: HitOptions = {},
): DrumHit[] {
  const inBar = step % 16;
  const variation = drums.variation ?? 0;
  const every = drums.fillEvery ?? 0;
  const periodic = every > 0 && bar % every === every - 1;
  const filling =
    typeof fill === 'object'
      ? fill
      : inBar >= 8 && (fill || periodic)
        ? { variant: pickFill(seed, bar), column: inBar - 8 }
        : null;
  const weak = inBar % 2 === 1;
  const ghostOdds: Record<Channel, number> = {
    KICK: weak ? 0.09 : 0.03,
    SNARE: weak ? 0.16 : 0,
    RIM: 0.04,
    CH: weak ? 0.22 : 0.1,
    OH: 0,
  };
  const rng = createRng(seed + bar * 977 + inBar * 6151);
  return channels.flatMap((channel) => {
    const [chance, touch] = [rng(), rng()];
    const row = drums.pattern[channel];
    let level = Number(
      filling
        ? (FILLS[filling.variant][channel]?.[filling.column] ?? 0)
        : row[step % row.length],
    );
    if (!filling && !level && /[13]/.test(row)) {
      if (chance < ghostOdds[channel] * variation) level = 2;
    } else if (!filling && level < 3 && channel !== 'SNARE' && inBar) {
      if (chance < 0.14 * variation) level = 0;
    }
    if (!level) return [];
    return [
      {
        channel,
        velocity: Math.min(
          1,
          STEP_VELOCITY[level] * (1 + (touch - 0.5) * 0.35 * variation),
        ),
        offsetSec: drumOffset(channel, step, bpm, drums),
      },
    ];
  });
}

export function mapDrumFile(name: string): Channel | undefined {
  const base = name.toLowerCase().replace(/\.[^.]+$/, '');
  if (/open|(?:^|[^a-z])oh(?![a-z])/.test(base)) return 'OH';
  if (/kick|(?:^|[^a-z])bd(?![a-z])/.test(base)) return 'KICK';
  if (/snare|(?:^|[^a-z])sd(?![a-z])/.test(base)) return 'SNARE';
  if (/rim|clap/.test(base)) return 'RIM';
  if (/hat|(?:^|[^a-z])(?:ch|hh)(?![a-z])/.test(base)) return 'CH';
}
