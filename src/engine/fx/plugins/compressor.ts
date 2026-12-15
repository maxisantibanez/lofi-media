import * as Tone from 'tone';
import { clamp, createManagedPlugin, dbToGain, rampParam } from '../dspUtils';
import type { FxDspNode } from '../types';

export function createCompressorPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('compressor', initialParams, initialBpm, (ctx) => {
    const dryGain = new Tone.Gain(0);
    const wetGain = new Tone.Gain(1);
    const makeupGain = new Tone.Gain(
      dbToGain(clamp(initialParams.makeup ?? 3, 0, 18)),
    );

    const comp = new Tone.Compressor({
      threshold: clamp(initialParams.threshold ?? -20, -48, 0),
      ratio: clamp(initialParams.ratio ?? 4, 1, 20),
      attack: clamp(initialParams.attack ?? 0.012, 0.001, 0.2),
      release: clamp(initialParams.release ?? 0.18, 0.03, 1),
      knee: 6,
    });

    ctx.innerIn.connect(dryGain);
    dryGain.connect(ctx.innerOut);
    ctx.innerIn.chain(comp, makeupGain, wetGain, ctx.innerOut);

    return {
      extraGains: [dryGain, wetGain, makeupGain],
      disposables: [dryGain, wetGain, makeupGain, comp],
      update(params, _bpm, silenced) {
        const threshold = clamp(params.threshold ?? -20, -48, 0);
        const ratio = clamp(params.ratio ?? 4, 1, 20);
        const attack = clamp(params.attack ?? 0.012, 0.001, 0.2);
        const release = clamp(params.release ?? 0.18, 0.03, 1);
        const makeup = clamp(params.makeup ?? 3, 0, 18);
        const mix = clamp(params.mix ?? 0.85, 0, 1);

        rampParam(comp.threshold, threshold, 0.03);
        rampParam(comp.ratio, ratio, 0.03);
        rampParam(comp.attack, attack, 0.03);
        rampParam(comp.release, release, 0.03);

        if (silenced) return;
        makeupGain.gain.rampTo(dbToGain(makeup), 0.03);
        dryGain.gain.rampTo(1 - mix, 0.03);
        wetGain.gain.rampTo(mix, 0.03);
      },
      getTelemetry() {
        if (ctx.isSilenced() || !ctx.isEnabled()) return 0;
        const red = Number.isFinite(comp.reduction) ? comp.reduction : 0;
        return clamp(-red / 24, 0, 1);
      },
    };
  });
}
