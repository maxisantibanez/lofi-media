import * as Tone from 'tone';
import { createManagedPlugin, rampParam } from '../dspUtils';

export function createStereoImagerPlugin(
  initial: Readonly<Record<string, number>>,
  bpm: number,
) {
  return createManagedPlugin('stereo-imager', initial, bpm, (ctx) => {
    const split = new Tone.MidSideSplit();
    const merge = new Tone.MidSideMerge();
    const side = new Tone.Gain(initial.width);
    const highpass = new Tone.Filter({
      type: 'highpass',
      frequency: initial.crossover,
      rolloff: -48,
      Q: 0.707,
    });
    const meter = new Tone.Analyser({
      type: 'waveform',
      size: 256,
      channels: 2,
    });
    ctx.innerIn.connect(split);
    split.mid.connect(merge.mid);
    split.side.chain(highpass, side, merge.side);
    merge.connect(meter);
    merge.connect(ctx.innerOut);
    return {
      // MidSideSplit has two named outputs and no default output. Tone's
      // generic disconnect() cannot resolve it; dispose the splitter directly.
      onDispose: () => split.dispose(),
      disposables: [merge, highpass, side, meter],
      extraGains: [side],
      update(p, _tempo, silent) {
        rampParam(highpass.frequency, p.crossover);
        if (!silent) side.gain.rampTo(p.width, 0.03);
      },
      getStereoTelemetry() {
        const samples = meter.getValue();
        const [left, right] = Array.isArray(samples)
          ? samples
          : [samples, samples];
        let ll = 0,
          rr = 0,
          lr = 0;
        for (let i = 0; i < left.length; i++) {
          ll += left[i] * left[i];
          rr += right[i] * right[i];
          lr += left[i] * right[i];
        }
        return {
          l: Math.sqrt(ll / left.length),
          r: Math.sqrt(rr / right.length),
          correlation: lr / (Math.sqrt(ll * rr) || 1),
          width: Math.sqrt(Math.max(0, ll + rr - 2 * lr) / (ll + rr || 1)),
          samplesL: left,
          samplesR: right,
        };
      },
    };
  });
}
