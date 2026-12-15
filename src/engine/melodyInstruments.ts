import * as Tone from 'tone';
import type { MelodyInstrumentId } from '../types/music';

export interface MelodyInstrumentPreset {
  readonly id: MelodyInstrumentId;
  readonly label: string;
  readonly description: string;
}

export const MELODY_INSTRUMENTS: readonly MelodyInstrumentPreset[] = [
  {
    id: 'lofi-bell',
    label: 'Lo-Fi Bell',
    description: 'Warm FM bell / kalimba',
  },
  {
    id: 'jazz-vibes',
    label: 'Jazz Vibes',
    description: 'Warm vibraphone with soft tremolo',
  },
  {
    id: 'tape-flute',
    label: 'Tape Flute',
    description: 'Soft breathy tape-warbled flute',
  },
  {
    id: 'nylon-pluck',
    label: 'Nylon Pluck',
    description: 'Warm damped nylon guitar pluck',
  },
  {
    id: 'vhs-synth',
    label: 'VHS Synth',
    description: 'Detuned analog lead with warm filter',
  },
  {
    id: 'wurli-lead',
    label: 'Wurli Lead',
    description: 'Mid-warm Wurlitzer reed keyboard',
  },
];

export function isMelodyInstrumentId(
  value: unknown,
): value is MelodyInstrumentId {
  return (
    typeof value === 'string' &&
    MELODY_INSTRUMENTS.some((item) => item.id === value)
  );
}

export interface MelodyVoiceRig {
  readonly id: MelodyInstrumentId;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly synth: Tone.PolySynth<any>;
  dispose: () => void;
}

export function createMelodyInstrument(
  id: MelodyInstrumentId,
  output: Tone.Gain,
): MelodyVoiceRig {
  const disposables: Array<{ dispose: () => void }> = [];

  switch (id) {
    case 'jazz-vibes': {
      const synth = new Tone.PolySynth({
        maxPolyphony: 12,
        voice: Tone.FMSynth,
        options: {
          volume: -11,
          harmonicity: 4,
          modulationIndex: 0.9,
          oscillator: { type: 'sine' },
          envelope: {
            attack: 0.008,
            decay: 1.2,
            sustain: 0.14,
            release: 1.4,
          },
          modulation: { type: 'sine' },
          modulationEnvelope: {
            attack: 0.004,
            decay: 0.25,
            sustain: 0.02,
            release: 0.3,
          },
        },
      });
      const tremolo = new Tone.Tremolo({ frequency: 4.8, depth: 0.35 }).start();
      const delay = new Tone.FeedbackDelay({
        delayTime: '8n.',
        feedback: 0.16,
        wet: 0.12,
      });
      synth.chain(tremolo, delay, output);
      disposables.push(synth, tremolo, delay);
      return {
        id,
        synth,
        dispose: () => disposables.forEach((n) => n.dispose()),
      };
    }

    case 'tape-flute': {
      const synth = new Tone.PolySynth({
        maxPolyphony: 12,
        voice: Tone.Synth,
        options: {
          volume: -11,
          oscillator: { type: 'triangle' },
          envelope: {
            attack: 0.075,
            decay: 0.35,
            sustain: 0.62,
            release: 0.5,
          },
        },
      });
      const filter = new Tone.Filter(2400, 'lowpass');
      const vibrato = new Tone.Vibrato({ frequency: 4.6, depth: 0.08 });
      const delay = new Tone.FeedbackDelay({
        delayTime: '8n.',
        feedback: 0.18,
        wet: 0.15,
      });
      synth.chain(filter, vibrato, delay, output);
      disposables.push(synth, filter, vibrato, delay);
      return {
        id,
        synth,
        dispose: () => disposables.forEach((n) => n.dispose()),
      };
    }

    case 'nylon-pluck': {
      const synth = new Tone.PolySynth({
        maxPolyphony: 12,
        voice: Tone.AMSynth,
        options: {
          volume: -10,
          harmonicity: 2,
          oscillator: { type: 'triangle' },
          envelope: {
            attack: 0.004,
            decay: 0.34,
            sustain: 0.04,
            release: 0.32,
          },
          modulation: { type: 'sine' },
          modulationEnvelope: {
            attack: 0.002,
            decay: 0.14,
            sustain: 0.02,
            release: 0.15,
          },
        },
      });
      const filter = new Tone.Filter(2900, 'lowpass');
      const delay = new Tone.FeedbackDelay({
        delayTime: '8n.',
        feedback: 0.15,
        wet: 0.12,
      });
      synth.chain(filter, delay, output);
      disposables.push(synth, filter, delay);
      return {
        id,
        synth,
        dispose: () => disposables.forEach((n) => n.dispose()),
      };
    }

    case 'vhs-synth': {
      const synth = new Tone.PolySynth({
        maxPolyphony: 12,
        voice: Tone.MonoSynth,
        options: {
          volume: -14,
          oscillator: {
            type: 'fatsawtooth',
            count: 2,
            spread: 16,
          },
          filter: {
            Q: 1.4,
            type: 'lowpass',
            rolloff: -24,
          },
          envelope: {
            attack: 0.025,
            decay: 0.45,
            sustain: 0.42,
            release: 0.55,
          },
          filterEnvelope: {
            attack: 0.02,
            decay: 0.35,
            sustain: 0.35,
            release: 0.4,
            baseFrequency: 320,
            octaves: 2.6,
          },
        },
      });
      const delay = new Tone.FeedbackDelay({
        delayTime: '8n.',
        feedback: 0.2,
        wet: 0.15,
      });
      synth.chain(delay, output);
      disposables.push(synth, delay);
      return {
        id,
        synth,
        dispose: () => disposables.forEach((n) => n.dispose()),
      };
    }

    case 'wurli-lead': {
      const synth = new Tone.PolySynth({
        maxPolyphony: 12,
        voice: Tone.FMSynth,
        options: {
          volume: -12,
          harmonicity: 1,
          modulationIndex: 1.9,
          oscillator: { type: 'sine' },
          envelope: {
            attack: 0.008,
            decay: 0.65,
            sustain: 0.35,
            release: 0.6,
          },
          modulation: { type: 'square' },
          modulationEnvelope: {
            attack: 0.005,
            decay: 0.28,
            sustain: 0.08,
            release: 0.3,
          },
        },
      });
      const filter = new Tone.Filter(3400, 'lowpass');
      const delay = new Tone.FeedbackDelay({
        delayTime: '8n.',
        feedback: 0.14,
        wet: 0.1,
      });
      synth.chain(filter, delay, output);
      disposables.push(synth, filter, delay);
      return {
        id,
        synth,
        dispose: () => disposables.forEach((n) => n.dispose()),
      };
    }

    case 'lofi-bell':
    default: {
      const synth = new Tone.PolySynth({
        maxPolyphony: 12,
        voice: Tone.FMSynth,
        options: {
          volume: -12,
          harmonicity: 2,
          modulationIndex: 2.4,
          envelope: {
            attack: 0.012,
            decay: 0.48,
            sustain: 0.09,
            release: 0.55,
          },
          modulationEnvelope: {
            attack: 0.006,
            decay: 0.23,
            sustain: 0.01,
            release: 0.18,
          },
        },
      });
      const delay = new Tone.FeedbackDelay({
        delayTime: '8n.',
        feedback: 0.19,
        wet: 0.14,
      });
      synth.chain(delay, output);
      disposables.push(synth, delay);
      return {
        id: 'lofi-bell',
        synth,
        dispose: () => disposables.forEach((n) => n.dispose()),
      };
    }
  }
}
