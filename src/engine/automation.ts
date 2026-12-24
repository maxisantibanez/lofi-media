import type { FxBusId } from '../types/fx';
import {
  tracks,
  type AutomationPoint,
  type SerializedLabState,
} from '../types/music';
import { MAX_BEND_DEPTH } from './bend';
import { FX_PLUGINS } from './fx/fxRegistry';

/** Lane keys: `vol:<bus>`, `pan:<track>`, `bend:depth` or `fx:<bus>:<param>:<instance id>`. */
export const AUTOMATION_KEY =
  /^(vol:(chords|bass|melody|drums|master)|pan:(chords|bass|melody|drums)|bend:depth|fx:(chords|bass|melody|drums|master):\w+:.{1,64})$/;

export interface AutomationTarget {
  readonly key: string;
  readonly group: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly scale?: 'linear' | 'log';
  readonly value: number;
  readonly format: (value: number) => string;
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

export function automationTargets(
  state: Pick<SerializedLabState, 'mix' | 'masterMix' | 'fxRack' | 'bend'>,
): AutomationTarget[] {
  const targets: AutomationTarget[] = tracks.map((track) => ({
    key: `vol:${track}`,
    group: 'Volume',
    label: `${track} volume`,
    min: 0,
    max: 1,
    value: state.mix[track].volume,
    format: percent,
  }));
  targets.push(
    {
      key: 'vol:master',
      group: 'Volume',
      label: 'master volume',
      min: 0,
      max: 1.25,
      value: state.masterMix.volume,
      format: percent,
    },
    ...tracks.map((track) => ({
      key: `pan:${track}`,
      group: 'Pan',
      label: `${track} pan`,
      min: -1,
      max: 1,
      value: state.mix[track].pan,
      format: (v: number) =>
        Math.abs(v) < 0.01
          ? 'C'
          : `${Math.round(Math.abs(v) * 100)}${v < 0 ? 'L' : 'R'}`,
    })),
    {
      key: 'bend:depth',
      group: 'Bend',
      label: 'chord bend depth',
      min: 0,
      max: MAX_BEND_DEPTH,
      value: state.bend.depth,
      format: (v) => `${v.toFixed(1)} st`,
    },
  );
  for (const [bus, chain] of Object.entries(state.fxRack)) {
    for (const inst of chain) {
      const meta = FX_PLUGINS[inst.type];
      for (const def of meta.params) {
        // Selects jump between modes, and a new reverb decay renders a new impulse.
        if (def.kind === 'select') continue;
        if (inst.type === 'lofi-reverb' && def.key !== 'mix') continue;
        targets.push({
          key: `fx:${bus}:${def.key}:${inst.id}`,
          group: `${bus} FX`,
          label: `${bus} ${meta.shortName} ${def.label}`,
          min: def.min,
          max: def.max,
          scale: def.scale,
          value: inst.params[def.key] ?? def.defaultValue,
          format: def.format,
        });
      }
    }
  }
  return targets;
}

type Range = Pick<AutomationTarget, 'min' | 'max' | 'scale'>;
export const fromNormal = ({ min, max, scale }: Range, n: number) =>
  scale === 'log' && min > 0
    ? min * Math.pow(max / min, n)
    : min + (max - min) * n;
export const toNormal = ({ min, max, scale }: Range, v: number) =>
  Math.min(
    1,
    Math.max(
      0,
      scale === 'log' && min > 0
        ? Math.log(v / min) / Math.log(max / min)
        : (v - min) / (max - min),
    ),
  );

/** Reads a lane of points sorted by beat; the ends hold their value. */
export function automationAt(
  points: readonly AutomationPoint[],
  beat: number,
): number {
  const next = points.findIndex((p) => p.beat > beat);
  if (next === 0) return points[0].value;
  if (next === -1) return points[points.length - 1].value;
  const from = points[next - 1];
  const to = points[next];
  return (
    from.value +
    ((to.value - from.value) * (beat - from.beat)) / (to.beat - from.beat)
  );
}

export function parseFxKey(key: string) {
  const [, bus, param, ...id] = key.split(':');
  return { bus: bus as FxBusId, param, id: id.join(':') };
}
