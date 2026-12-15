import * as Tone from 'tone';
import { clamp, createManagedPlugin, rampParam } from '../dspUtils';
import type { FxDspNode } from '../types';

export function computeEqCurve(
  params: Readonly<Record<string, number>>,
  points = 48,
): number[] {
  const mode = Math.round(clamp(params.mode ?? 0, 0, 1));
  const hpf = clamp(params.hpf ?? 30, 20, 400);
  const low = clamp(params.low ?? 1.5, -12, 12);
  const mid = clamp(params.mid ?? -1, -12, 12);
  const high = clamp(params.high ?? 1, -12, 12);
  const tilt = clamp(params.tilt ?? 0, -1, 1);

  const count = Math.max(12, points);
  const out = new Array<number>(count);

  for (let i = 0; i < count; i++) {
    const f = 30 * Math.pow(18000 / 30, i / (count - 1));
    let db = 0;

    if (hpf > 24) {
      db -= 10 * Math.log10(1 + Math.pow(hpf / f, 4));
    }

    if (mode === 0) {
      db += low / (1 + Math.pow(f / 180, 2));
      const oct = Math.log2(f / 1000);
      db += mid * Math.exp(-(oct * oct) / 0.85);
      db += high / (1 + Math.pow(4200 / f, 2));
    } else {
      db += (-tilt * 9) / (1 + Math.pow(f / 650, 1.5));
      db += (tilt * 9) / (1 + Math.pow(1100 / f, 1.5));
    }

    out[i] = clamp(db, -15, 15);
  }

  return out;
}

export function createEqPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('eq', initialParams, initialBpm, (ctx) => {
    const hpf = new Tone.Filter({
      type: 'highpass',
      frequency: clamp(initialParams.hpf ?? 30, 20, 400),
      Q: 0.7,
      rolloff: -12,
    });
    const lowShelf = new Tone.Filter({
      type: 'lowshelf',
      frequency: 180,
      gain: clamp(initialParams.low ?? 1.5, -12, 12),
    });
    const midPeak = new Tone.Filter({
      type: 'peaking',
      frequency: 1000,
      Q: 0.85,
      gain: clamp(initialParams.mid ?? -1, -12, 12),
    });
    const highShelf = new Tone.Filter({
      type: 'highshelf',
      frequency: 4200,
      gain: clamp(initialParams.high ?? 1, -12, 12),
    });
    const tiltLow = new Tone.Filter({
      type: 'lowshelf',
      frequency: 650,
      gain: 0,
    });
    const tiltHigh = new Tone.Filter({
      type: 'highshelf',
      frequency: 1100,
      gain: 0,
    });

    ctx.innerIn.chain(
      hpf,
      lowShelf,
      midPeak,
      highShelf,
      tiltLow,
      tiltHigh,
      ctx.innerOut,
    );

    return {
      disposables: [hpf, lowShelf, midPeak, highShelf, tiltLow, tiltHigh],
      update(params) {
        const mode = Math.round(clamp(params.mode ?? 0, 0, 1));
        const hpfHz = clamp(params.hpf ?? 30, 20, 400);
        const low = clamp(params.low ?? 1.5, -12, 12);
        const mid = clamp(params.mid ?? -1, -12, 12);
        const high = clamp(params.high ?? 1, -12, 12);
        const tilt = clamp(params.tilt ?? 0, -1, 1);

        rampParam(hpf.frequency, hpfHz, 0.03);
        if (mode === 0) {
          rampParam(lowShelf.gain, low, 0.03);
          rampParam(midPeak.gain, mid, 0.03);
          rampParam(highShelf.gain, high, 0.03);
          rampParam(tiltLow.gain, 0, 0.03);
          rampParam(tiltHigh.gain, 0, 0.03);
        } else {
          rampParam(lowShelf.gain, 0, 0.03);
          rampParam(midPeak.gain, 0, 0.03);
          rampParam(highShelf.gain, 0, 0.03);
          rampParam(tiltLow.gain, tilt * -9, 0.03);
          rampParam(tiltHigh.gain, tilt * 9, 0.03);
        }
      },
    };
  });
}
