import { createFxInstance } from '../engine/fx/fxRegistry';
import type { FxBusId, FxPluginType } from '../types/fx';

type Insert = readonly [FxPluginType, Record<string, number>];
export const chainPresets: ReadonlyArray<{
  name: string;
  inserts: readonly Insert[];
}> = [
  {
    name: 'Dusty SP-303 Master',
    inserts: [
      ['vinyl-noise', { volume: 0.17 }],
      ['compressor', { threshold: -17, ratio: 3, mix: 0.64 }],
      ['tape', { tone: 6500, wow: 0.12, mix: 0.58 }],
      ['soft-clipper', { drive: 0.08 }],
    ],
  },
  {
    name: 'Juno Warm Keys',
    inserts: [
      ['eq', { mode: 1, tilt: -0.18, hpf: 88 }],
      ['juno-chorus', { depth: 0.7, rate: 0.42 }],
      ['phaser', { rate: 0.15, feedback: 0.12 }],
      ['lofi-reverb', { mix: 0.21 }],
    ],
  },
  {
    name: 'Crispy Lo-Fi Drums',
    inserts: [
      ['transient-shaper', { attack: 0.28, sustain: -0.2 }],
      ['bitcrusher', { bitDepth: 12, sampleRate: 0.28, mix: 0.38 }],
      ['compressor', { attack: 0.022, release: 0.11, mix: 0.65 }],
    ],
  },
  {
    name: 'Dreamy Tape Melody',
    inserts: [
      ['auto-filter', { sync: 1, depth: 0.28, cutoff: 3800 }],
      ['tremolo-autopan', { mode: 1, sync: 2, depth: 0.32 }],
      ['tape-delay', { feedback: 0.41, mix: 0.24 }],
      ['lofi-reverb', { decay: 4.6, mix: 0.3 }],
    ],
  },
];

export function createChain(bus: FxBusId, index: number) {
  return chainPresets[index].inserts.map(([type, params], i) =>
    createFxInstance(type, `${bus}-${type}-${i + 1}`, params),
  );
}
