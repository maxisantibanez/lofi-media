import * as Tone from 'tone';
import { clamp, createManagedPlugin, rampParam } from '../dspUtils';
import type { FxDspNode } from '../types';

export function createDjFilterPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('dj-filter', initialParams, initialBpm, (ctx) => {
    const lp = new Tone.Filter({
      type: 'lowpass',
      frequency: 20000,
      Q: 0.7,
      rolloff: -12,
    });
    const hp = new Tone.Filter({
      type: 'highpass',
      frequency: 20,
      Q: 0.7,
      rolloff: -12,
    });

    ctx.innerIn.chain(lp, hp, ctx.innerOut);

    return {
      disposables: [lp, hp],
      update(params) {
        const cutoff = clamp(params.cutoff ?? 0, -1, 1);
        const resonance = clamp(params.resonance ?? 1.6, 0.5, 12);

        if (Math.abs(cutoff) < 0.02) {
          rampParam(lp.frequency, 20000, 0.03);
          rampParam(lp.Q, 0.7, 0.03);
          rampParam(hp.frequency, 20, 0.03);
          rampParam(hp.Q, 0.7, 0.03);
        } else if (cutoff < 0) {
          const depth = clamp(-cutoff, 0, 1);
          const lpFreq = 18000 * Math.pow(140 / 18000, depth);
          rampParam(lp.frequency, lpFreq, 0.03);
          rampParam(lp.Q, resonance, 0.03);
          rampParam(hp.frequency, 20, 0.03);
          rampParam(hp.Q, 0.7, 0.03);
        } else {
          const depth = clamp(cutoff, 0, 1);
          const hpFreq = 28 * Math.pow(8500 / 28, depth);
          rampParam(lp.frequency, 20000, 0.03);
          rampParam(lp.Q, 0.7, 0.03);
          rampParam(hp.frequency, hpFreq, 0.03);
          rampParam(hp.Q, resonance, 0.03);
        }
      },
    };
  });
}
