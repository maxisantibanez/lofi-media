import * as Tone from 'tone';
import { createManagedPlugin, lfoSyncToHz, rampParam } from '../dspUtils';

type Params = Readonly<Record<string, number>>;

export function createAutoFilterPlugin(initial: Params, bpm: number) {
  return createManagedPlugin(
    'auto-filter',
    initial,
    bpm,
    ({ innerIn, innerOut }) => {
      const filter = new Tone.Filter({
        type: 'lowpass',
        frequency: initial.cutoff,
      });
      const lfo = new Tone.LFO(initial.rate, -1, 1).start();
      const amount = new Tone.Gain(0);
      innerIn.chain(filter, innerOut);
      lfo.connect(amount);
      amount.connect(filter.detune);
      return {
        disposables: [filter, lfo, amount],
        extraGains: [amount],
        update(p, tempo, silent) {
          rampParam(filter.frequency, p.cutoff);
          rampParam(filter.Q, p.resonance);
          rampParam(lfo.frequency, lfoSyncToHz(p.sync, p.rate, tempo));
          if (!silent) amount.gain.rampTo(p.depth * 2400, 0.03);
        },
      };
    },
  );
}

export function createChorusPlugin(initial: Params, bpm: number) {
  return createManagedPlugin(
    'juno-chorus',
    initial,
    bpm,
    ({ innerIn, innerOut }) => {
      const chorus = new Tone.Chorus({
        delayTime: 7,
        spread: 180,
        feedback: 0.08,
      }).start();
      innerIn.chain(chorus, innerOut);
      return {
        disposables: [chorus],
        update(p) {
          rampParam(chorus.frequency, p.rate * (p.mode ? 1.8 : 1));
          chorus.depth = p.depth;
          rampParam(chorus.wet, p.mix);
        },
      };
    },
  );
}

export function createTremoloPlugin(initial: Params, bpm: number) {
  return createManagedPlugin(
    'tremolo-autopan',
    initial,
    bpm,
    ({ innerIn, innerOut }) => {
      // Opposing stereo gain envelopes move even a mono source across the field.
      const trem = new Tone.Tremolo().start();
      innerIn.chain(trem, innerOut);
      return {
        disposables: [trem],
        update(p, tempo) {
          rampParam(trem.frequency, lfoSyncToHz(p.sync, p.rate, tempo));
          rampParam(trem.depth, p.depth);
          trem.spread = p.mode ? 180 - p.phase : p.phase;
        },
      };
    },
  );
}

export function createPhaserPlugin(initial: Params, bpm: number) {
  return createManagedPlugin(
    'phaser',
    initial,
    bpm,
    ({ innerIn, innerOut }) => {
      const stages = Array.from(
        { length: 6 },
        () => new Tone.Filter({ type: 'allpass', frequency: 700, Q: 0.65 }),
      );
      const lfo = new Tone.LFO(initial.rate, -1, 1).start();
      const depth = new Tone.Gain(0);
      lfo.connect(depth);
      for (const stage of stages) depth.connect(stage.detune);
      const dry = new Tone.Gain(0.5),
        four = new Tone.Gain(0),
        six = new Tone.Gain(0);
      const feedback = new Tone.Gain(0),
        delay = new Tone.Delay(0.003);
      innerIn.chain(dry, innerOut);
      innerIn.chain(...stages);
      stages[3].chain(four, innerOut);
      stages[5].chain(six, innerOut);
      four.connect(feedback);
      six.connect(feedback);
      feedback.chain(delay, stages[0]);
      const gains = [dry, four, six, feedback, depth];
      return {
        disposables: [...stages, ...gains, lfo, delay],
        extraGains: gains,
        update(p, _tempo, silent) {
          rampParam(lfo.frequency, p.rate);
          if (silent) return;
          dry.gain.rampTo(0.5, 0.03);
          four.gain.rampTo(p.stages ? 0 : 0.5, 0.03);
          six.gain.rampTo(p.stages ? 0.5 : 0, 0.03);
          depth.gain.rampTo(p.depth * 2600, 0.03);
          feedback.gain.rampTo(2 * p.feedback, 0.03);
        },
      };
    },
  );
}
