import * as Tone from 'tone';
import {
  clamp,
  createManagedPlugin,
  dbToGain,
  makeTanhCurve,
  rampParam,
} from '../dspUtils';
import type { FxDspNode } from '../types';

export function createSaturatorPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('saturator', initialParams, initialBpm, (ctx) => {
    const dryGain = new Tone.Gain(0);
    const wetGain = new Tone.Gain(1);
    const driveGain = new Tone.Gain(1);
    const trimGain = new Tone.Gain(1);
    const initialDrive = clamp(initialParams.drive ?? 0.42, 0, 1);
    const shaper = new Tone.WaveShaper(makeTanhCurve(initialDrive, 0.22));
    const toneFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: clamp(initialParams.tone ?? 7500, 800, 18000),
      Q: 0.7,
      rolloff: -12,
    });

    ctx.innerIn.connect(dryGain);
    dryGain.connect(ctx.innerOut);

    ctx.innerIn.chain(
      driveGain,
      shaper,
      toneFilter,
      trimGain,
      wetGain,
      ctx.innerOut,
    );

    let lastDrive = initialDrive;
    let heat = initialDrive * clamp(initialParams.mix ?? 1, 0, 1);

    return {
      extraGains: [dryGain, wetGain, driveGain, trimGain],
      disposables: [dryGain, wetGain, driveGain, trimGain, shaper, toneFilter],
      update(params, _bpm, silenced) {
        const drive = clamp(params.drive ?? 0.42, 0, 1);
        const tone = clamp(params.tone ?? 7500, 800, 18000);
        const outputDb = clamp(params.output ?? 0, -12, 6);
        const mix = clamp(params.mix ?? 1, 0, 1);

        heat = clamp(drive * mix, 0, 1);
        if (Math.abs(drive - lastDrive) > 0.015) {
          shaper.curve = makeTanhCurve(drive, 0.22);
          lastDrive = drive;
        }
        rampParam(toneFilter.frequency, tone, 0.03);

        if (silenced) return;
        dryGain.gain.rampTo(1 - mix, 0.03);
        wetGain.gain.rampTo(mix, 0.03);
        driveGain.gain.rampTo(1 + drive * 4.5, 0.03);
        const makeup = (1 / (1 + drive * 1.45)) * dbToGain(outputDb);
        trimGain.gain.rampTo(makeup, 0.03);
      },
      getTelemetry() {
        return heat;
      },
    };
  });
}
