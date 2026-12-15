import * as Tone from 'tone';
import {
  clamp,
  createManagedPlugin,
  makeSoftClipCurve,
  rampParam,
} from '../dspUtils';
import type { FxDspNode } from '../types';

export function createSoftClipperPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin(
    'soft-clipper',
    initialParams,
    initialBpm,
    (ctx) => {
      const driveGain = new Tone.Gain(1);
      const initialDrive = clamp(initialParams.drive ?? 0.18, 0, 1);
      const initialSoftness = clamp(initialParams.softness ?? 0.55, 0, 1);
      const initialCeiling = clamp(initialParams.ceiling ?? -1, -12, -0.3);

      const shaper = new Tone.WaveShaper(
        makeSoftClipCurve(initialDrive, initialSoftness),
      );
      const limiter = new Tone.Limiter(initialCeiling);

      ctx.innerIn.chain(driveGain, shaper, limiter, ctx.innerOut);

      let lastDrive = initialDrive;
      let lastSoftness = initialSoftness;
      let telemetry = initialDrive;

      return {
        extraGains: [driveGain],
        disposables: [driveGain, shaper, limiter],
        update(params, _bpm, silenced) {
          const drive = clamp(params.drive ?? 0.18, 0, 1);
          const ceiling = clamp(params.ceiling ?? -1, -12, -0.3);
          const softness = clamp(params.softness ?? 0.55, 0, 1);

          telemetry = drive;
          if (
            Math.abs(drive - lastDrive) > 0.015 ||
            Math.abs(softness - lastSoftness) > 0.02
          ) {
            shaper.curve = makeSoftClipCurve(drive, softness);
            lastDrive = drive;
            lastSoftness = softness;
          }

          rampParam(limiter.threshold, ceiling, 0.03);
          if (silenced) return;
          driveGain.gain.rampTo(1 + drive * drive * 1.5, 0.03);
        },
        getTelemetry() {
          return telemetry;
        },
      };
    },
  );
}
