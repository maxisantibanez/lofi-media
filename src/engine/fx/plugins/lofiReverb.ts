import * as Tone from 'tone';
import { clamp, createManagedPlugin, rampParam } from '../dspUtils';
import type { FxDspNode } from '../types';

export function createLofiReverbPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin(
    'lofi-reverb',
    initialParams,
    initialBpm,
    (ctx) => {
      const dryGain = new Tone.Gain(1);
      const wetGain = new Tone.Gain(0);

      const initialDecay = clamp(initialParams.decay ?? 2.8, 0.3, 8);
      const initialPreDelay = clamp(initialParams.preDelay ?? 0.03, 0, 0.15);

      const reverb = new Tone.Reverb({
        decay: initialDecay,
        preDelay: initialPreDelay,
        wet: 1,
      });
      if (reverb.ready && typeof reverb.ready.catch === 'function') {
        void reverb.ready.catch(() => {});
      }

      const dampingFilter = new Tone.Filter({
        type: 'lowpass',
        frequency: clamp(initialParams.damping ?? 3800, 600, 12000),
        Q: 0.6,
        rolloff: -12,
      });

      ctx.innerIn.connect(dryGain);
      dryGain.connect(ctx.innerOut);
      ctx.innerIn.chain(reverb, dampingFilter, wetGain, ctx.innerOut);

      let appliedDecay = initialDecay;
      let appliedPreDelay = initialPreDelay;
      let pendingDecay = initialDecay;
      let pendingPreDelay = initialPreDelay;
      let irTimer: ReturnType<typeof setTimeout> | null = null;
      let disposed = false;

      const scheduleIrUpdate = () => {
        if (irTimer) clearTimeout(irTimer);
        irTimer = setTimeout(() => {
          irTimer = null;
          if (disposed) return;
          if (Math.abs(pendingDecay - appliedDecay) >= 0.05) {
            reverb.decay = pendingDecay;
            appliedDecay = pendingDecay;
          }
          if (Math.abs(pendingPreDelay - appliedPreDelay) >= 0.004) {
            reverb.preDelay = pendingPreDelay;
            appliedPreDelay = pendingPreDelay;
          }
          if (reverb.ready && typeof reverb.ready.catch === 'function') {
            void reverb.ready.catch(() => {});
          }
        }, 120);
      };

      return {
        extraGains: [dryGain, wetGain],
        disposables: [dryGain, wetGain, reverb, dampingFilter],
        update(params, _bpm, silenced) {
          const decay = clamp(params.decay ?? 2.8, 0.3, 8);
          const damping = clamp(params.damping ?? 3800, 600, 12000);
          const preDelay = clamp(params.preDelay ?? 0.03, 0, 0.15);
          const mix = clamp(params.mix ?? 0.34, 0, 1);

          rampParam(dampingFilter.frequency, damping, 0.04);

          if (
            Math.abs(decay - appliedDecay) >= 0.05 ||
            Math.abs(preDelay - appliedPreDelay) >= 0.004
          ) {
            pendingDecay = decay;
            pendingPreDelay = preDelay;
            scheduleIrUpdate();
          }

          if (silenced) return;
          dryGain.gain.rampTo(1 - mix * 0.5, 0.04);
          wetGain.gain.rampTo(mix, 0.04);
        },
        onDispose() {
          disposed = true;
          if (irTimer) {
            clearTimeout(irTimer);
            irTimer = null;
          }
        },
      };
    },
  );
}
