import * as Tone from 'tone';
import { clamp, createManagedPlugin, setGainAt } from '../dspUtils';
import type { FxDspNode } from '../types';

const RATE_STEPS = [8, 4, 2] as const;

export function createSidechainPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('sidechain', initialParams, initialBpm, (ctx) => {
    const duckGain = new Tone.Gain(1);
    ctx.innerIn.chain(duckGain, ctx.innerOut);

    let depth = clamp(initialParams.depth ?? 0.55, 0, 1);
    let shape = clamp(initialParams.shape ?? 1.4, 0.5, 3.5);
    let rateIndex = Math.round(clamp(initialParams.rate ?? 1, 0, 2));
    let lastTriggerMs = 0;
    let lastCycleMs = 500;

    return {
      extraGains: [duckGain],
      disposables: [duckGain],
      update(params, _bpm, silenced) {
        depth = clamp(params.depth ?? 0.55, 0, 1);
        shape = clamp(params.shape ?? 1.4, 0.5, 3.5);
        rateIndex = Math.round(clamp(params.rate ?? 1, 0, 2));
        if (!silenced && depth < 0.005) {
          duckGain.gain.rampTo(1, 0.02);
        }
      },
      onTransportStep(stepIndex, time, bpm) {
        if (depth < 0.005) return;
        const stepInterval = RATE_STEPS[rateIndex] ?? 4;
        if (stepIndex % stepInterval !== 0) return;

        const safeBpm = clamp(bpm || 82, 40, 200);
        const cycleSec = (60 / safeBpm) * (stepInterval / 4);
        const recoverySec = cycleSec * 0.92;
        const floor = Math.max(0.02, 1 - depth * 0.96);

        duckGain.gain.cancelScheduledValues(time);
        duckGain.gain.setValueAtTime(floor, time);
        const segments = 8;
        for (let i = 1; i <= segments; i++) {
          const t = i / segments;
          const level = floor + (1 - floor) * Math.pow(t, shape);
          duckGain.gain.linearRampToValueAtTime(
            clamp(level, 0.02, 1),
            time + t * recoverySec,
          );
        }

        lastTriggerMs =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        lastCycleMs = Math.max(120, cycleSec * 1000);
      },
      getTelemetry() {
        if (depth < 0.005) return 0;
        const now =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        const elapsed = Math.max(0, now - lastTriggerMs);
        if (elapsed >= lastCycleMs) return 0;
        const progress = clamp(elapsed / lastCycleMs, 0, 1);
        return clamp(depth * (1 - Math.pow(progress, shape)), 0, 1);
      },
      onRestore() {
        setGainAt(duckGain, 1);
      },
    };
  });
}
