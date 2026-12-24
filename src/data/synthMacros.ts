import { clamp } from '../engine/fx/dspUtils';
import type { MacroBinding, SynthMacro, SynthPatch } from '../types/synth';

function makeMacro(
  id: string,
  name: string,
  value: number,
  target: MacroBinding['target'],
  min: number,
  max: number,
): SynthMacro {
  return {
    id,
    name,
    value: clamp(value, 0, 1),
    bindings: [{ target, min, max }],
  };
}

function macroValueFor(actual: number, min: number, max: number): number {
  if (Math.abs(max - min) < 1e-6) return 0.5;
  return Number(clamp((actual - min) / (max - min), 0, 1).toFixed(4));
}

export function makeStandardMacros(
  patch: Pick<
    SynthPatch,
    'filter' | 'analogDrift' | 'voicing' | 'oscA' | 'oscB' | 'noise' | 'env2' | 'lfo1'
  >,
  slots: {
    m2: { name: string; target: MacroBinding['target']; min: number; max: number; cur: number };
    m3: { name: string; target: MacroBinding['target']; min: number; max: number; cur: number };
  },
): readonly [SynthMacro, SynthMacro, SynthMacro, SynthMacro] {
  return [
    makeMacro(
      'macro-1',
      'TONE',
      macroValueFor(patch.filter.cutoffHz, 320, 11500),
      'cutoffHz',
      320,
      11500,
    ),
    makeMacro(
      'macro-2',
      slots.m2.name,
      macroValueFor(slots.m2.cur, slots.m2.min, slots.m2.max),
      slots.m2.target,
      slots.m2.min,
      slots.m2.max,
    ),
    makeMacro(
      'macro-3',
      slots.m3.name,
      macroValueFor(slots.m3.cur, slots.m3.min, slots.m3.max),
      slots.m3.target,
      slots.m3.min,
      slots.m3.max,
    ),
    makeMacro(
      'macro-4',
      'WIDTH',
      macroValueFor(patch.voicing.stereoWidth, 0, 1),
      'stereoWidth',
      0,
      1,
    ),
  ];
}
