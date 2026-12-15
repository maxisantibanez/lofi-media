import * as Tone from 'tone';
import {
  clamp,
  createManagedPlugin,
  makeTanhCurve,
  rampParam,
} from '../dspUtils';
import type { FxDspNode } from '../types';

export function createTapePlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('tape', initialParams, initialBpm, (ctx) => {
    const dryGain = new Tone.Gain(0);
    const wetGain = new Tone.Gain(1);
    const preGain = new Tone.Gain(1);
    const saturation = clamp(initialParams.saturation ?? 0.22, 0, 1);
    const shaper = new Tone.WaveShaper(makeTanhCurve(saturation * 0.45, 0.06));
    const delay = new Tone.Delay(0.016, 0.08);
    const toneFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: clamp(initialParams.tone ?? 2800, 400, 16000),
      Q: 0.7,
      rolloff: -12,
    });

    const wowLfo = new Tone.LFO(0.55, -1, 1);
    const flutterLfo = new Tone.LFO(6.4, -1, 1);
    const wowDepthGain = new Tone.Gain(0);
    const flutterDepthGain = new Tone.Gain(0);

    wowLfo.connect(wowDepthGain);
    flutterLfo.connect(flutterDepthGain);
    wowDepthGain.connect(delay.delayTime as unknown as Tone.InputNode);
    flutterDepthGain.connect(delay.delayTime as unknown as Tone.InputNode);

    wowLfo.start();
    flutterLfo.start();

    ctx.innerIn.connect(dryGain);
    dryGain.connect(ctx.innerOut);

    ctx.innerIn.chain(preGain, shaper, delay, toneFilter, wetGain, ctx.innerOut);

    let lastSat = -1;
    let wowLevel = clamp(initialParams.wow ?? 0.32, 0, 1);
    let flutterLevel = clamp(initialParams.flutter ?? 0.18, 0, 1);

    return {
      extraGains: [dryGain, wetGain, preGain, wowDepthGain, flutterDepthGain],
      disposables: [
        dryGain,
        wetGain,
        preGain,
        shaper,
        delay,
        toneFilter,
        wowLfo,
        flutterLfo,
        wowDepthGain,
        flutterDepthGain,
      ],
      update(params, _bpm, silenced) {
        const wow = clamp(params.wow ?? 0.32, 0, 1);
        const flutter = clamp(params.flutter ?? 0.18, 0, 1);
        const tone = clamp(params.tone ?? 2800, 400, 16000);
        const sat = clamp(params.saturation ?? 0.22, 0, 1);
        const mix = clamp(params.mix ?? 1, 0, 1);

        wowLevel = wow;
        flutterLevel = flutter;
        rampParam(toneFilter.frequency, tone, 0.04);
        if (Math.abs(sat - lastSat) > 0.015) {
          shaper.curve = makeTanhCurve(sat * 0.48, 0.06);
          lastSat = sat;
        }

        if (silenced) return;
        dryGain.gain.rampTo(1 - mix, 0.03);
        wetGain.gain.rampTo(mix, 0.03);
        preGain.gain.rampTo(1 + sat * sat * 0.6, 0.03);
        wowDepthGain.gain.rampTo(wow * 0.002, 0.04);
        flutterDepthGain.gain.rampTo(flutter * 0.00025, 0.04);
      },
      getTelemetry() {
        return clamp(wowLevel + flutterLevel * 0.5, 0, 1);
      },
      onDispose() {
        try {
          wowLfo.stop();
        } catch {
          // ignore mock/context errors
        }
        try {
          flutterLfo.stop();
        } catch {
          // ignore mock/context errors
        }
      },
    };
  });
}
