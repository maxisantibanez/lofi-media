import * as Tone from 'tone';
import {
  clamp,
  createManagedPlugin,
  delaySyncToSeconds,
  rampParam,
} from '../dspUtils';
import type { FxDspNode } from '../types';

export function createTapeDelayPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('tape-delay', initialParams, initialBpm, (ctx) => {
    const dryGain = new Tone.Gain(1);
    const wetGain = new Tone.Gain(0);

    const initialDelaySec = delaySyncToSeconds(
      initialParams.sync ?? 2,
      initialParams.time ?? 340,
      initialBpm,
    );
    const fbDelay = new Tone.FeedbackDelay({
      delayTime: initialDelaySec,
      feedback: clamp(initialParams.feedback ?? 0.38, 0, 0.85),
      maxDelay: 1.2,
      wet: 1,
    });
    const toneFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: clamp(initialParams.tone ?? 2600, 600, 10000),
      Q: 0.7,
      rolloff: -12,
    });
    const modDelay = new Tone.Delay(0.008, 0.04);
    const wowLfo = new Tone.LFO(0.65, -1, 1);
    const wowDepthGain = new Tone.Gain(0);

    wowLfo.connect(wowDepthGain);
    wowDepthGain.connect(modDelay.delayTime as unknown as Tone.InputNode);
    wowLfo.start();

    ctx.innerIn.connect(dryGain);
    dryGain.connect(ctx.innerOut);

    ctx.innerIn.chain(fbDelay, toneFilter, modDelay, wetGain, ctx.innerOut);

    return {
      extraGains: [dryGain, wetGain, wowDepthGain],
      disposables: [
        dryGain,
        wetGain,
        wowDepthGain,
        fbDelay,
        toneFilter,
        modDelay,
        wowLfo,
      ],
      update(params, bpm, silenced) {
        const delaySec = delaySyncToSeconds(
          params.sync ?? 2,
          params.time ?? 340,
          bpm,
        );
        const feedback = clamp(params.feedback ?? 0.38, 0, 0.85);
        const tone = clamp(params.tone ?? 2600, 600, 10000);
        const wow = clamp(params.wow ?? 0.28, 0, 1);
        const mix = clamp(params.mix ?? 0.32, 0, 1);

        rampParam(fbDelay.delayTime, delaySec, 0.05);
        rampParam(fbDelay.feedback, feedback, 0.03);
        rampParam(toneFilter.frequency, tone, 0.03);

        if (silenced) return;
        dryGain.gain.rampTo(1 - mix * 0.45, 0.03);
        wetGain.gain.rampTo(mix, 0.03);
        wowDepthGain.gain.rampTo(wow * 0.0028, 0.04);
      },
      onDispose() {
        try {
          wowLfo.stop();
        } catch {
          // ignore mock/context errors
        }
      },
    };
  });
}
