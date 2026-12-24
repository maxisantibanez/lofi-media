import type { SynthPatch, WavetableId } from '../types/synth';
import { createRng } from './humanizer';
import { clamp } from './fx/dspUtils';
import { midiToFreq } from './synthMath';

interface StringModel {
  /** Seconds for the note A3 to fall by 60 dB; lower notes ring longer. */
  readonly ring: number;
  /** Loop damping, 0 bright to 0.5 dull. */
  readonly damping: number;
  /** Where the string is plucked, as a fraction of its length. */
  readonly pick: number;
  /** Wooden body around 110 and 215 Hz. */
  readonly body: number;
  /** Gentle amp breakup. */
  readonly drive: number;
  /** Playback level, metered against the synth patches. */
  readonly gain: number;
}

export const STRING_MODELS: Partial<Record<WavetableId, StringModel>> = {
  nylon: { ring: 2.6, damping: 0.36, pick: 0.28, body: 0.5, drive: 0, gain: 2.4 },
  electric: { ring: 4.5, damping: 0.16, pick: 0.17, body: 0, drive: 0.55, gain: 1.6 },
  muted: { ring: 0.9, damping: 0.42, pick: 0.12, body: 0.2, drive: 0.3, gain: 2.8 },
};

/** Notes are rendered every three semitones and repitched in between, like a sampler. */
const SPACING = 3;
/** Brightness steps kept per note. */
const TONES = 3;
export const stringRoot = (midi: number) =>
  Math.round(midi / SPACING) * SPACING;

/** Karplus-Strong: a filtered noise burst circulating in a tuned delay line. */
export function renderString(
  model: StringModel,
  midi: number,
  brightness: number,
  sampleRate: number,
): Float32Array<ArrayBuffer> {
  const freq = midiToFreq(midi);
  const ring = model.ring * Math.min(1.8, Math.max(0.5, (220 / freq) ** 0.5));
  const out = new Float32Array(Math.ceil(Math.min(4.5, ring) * sampleRate));
  // Each lap damps the string once, and high strings do many more laps per second.
  const laps = Math.min(1, (220 / freq) ** 0.6);
  const damping = Math.min(
    0.5,
    model.damping * (1.35 - brightness * 0.7) * laps,
  );

  // The damping filter delays the loop by `damping` samples; an allpass adds the rest.
  const period = sampleRate / freq - damping;
  let length = Math.floor(period);
  let fraction = period - length;
  if (fraction < 0.2) {
    length--;
    fraction++;
  }
  const allpass = (1 - fraction) / (1 + fraction);

  const rng = createRng(midi * 977 + 11);
  const burst = new Float32Array(length);
  let low = 0;
  const soften = 0.2 + brightness * 0.7;
  for (let i = 0; i < length; i++) {
    // The shape of a string pulled at one point gives every note a solid fundamental;
    // noise alone leaves some of them nearly without one. The noise is the pick's scrape.
    const pulled = i < length * model.pick ? 1 - model.pick : -model.pick;
    low += (pulled + (rng() * 2 - 1) * 0.35 - low) * soften;
    burst[i] = low;
  }
  const line = burst;
  const mean = line.reduce((sum, v) => sum + v, 0) / length;
  for (let i = 0; i < length; i++) line[i] -= mean;

  const loss = 10 ** (-3 / (freq * ring));
  let previous = 0;
  let passIn = 0;
  let passOut = 0;
  for (let i = 0, at = 0; i < out.length; i++) {
    const value = line[at];
    out[i] = value;
    const damped = ((1 - damping) * value + damping * previous) * loss;
    previous = value;
    passOut = allpass * (damped - passOut) + passIn;
    passIn = damped;
    line[at] = passOut;
    at = at + 1 === length ? 0 : at + 1;
  }

  if (model.body) {
    for (const [hz, amount] of [
      [110, model.body],
      [215, model.body * 0.7],
    ]) {
      const radius = Math.exp((-Math.PI * 38) / sampleRate);
      const angle = (2 * Math.PI * hz) / sampleRate;
      const turn = 2 * radius * Math.cos(angle);
      // Unity gain at the resonance, or the thump of the box would bury high notes.
      const input = 2 * (1 - radius) * Math.sin(angle);
      let y1 = 0;
      let y2 = 0;
      for (let i = 0; i < out.length; i++) {
        const y = out[i] * input + turn * y1 - radius * radius * y2;
        y2 = y1;
        y1 = y;
        out[i] += y * amount;
      }
    }
  }

  // Match loudness rather than peaks: a pluck is mostly attack, and would sound far quieter
  // than a synth normalized the same way. The soft clip keeps the attack in range.
  const attack = Math.min(out.length, Math.round(sampleRate * 0.25));
  let power = 1e-9;
  for (let i = 0; i < attack; i++) power += out[i] * out[i];
  const gain = (0.36 + model.drive * 0.3) / Math.sqrt(power / attack);
  const tail = Math.round(sampleRate * 0.03);
  for (let i = 0; i < out.length; i++) {
    out[i] =
      Math.tanh(out[i] * gain) *
      Math.min(1, i / 40, (out.length - 1 - i) / tail);
  }
  return out;
}

/** Harder notes are brighter, like a real pick. */
export const pluckBrightness = (wtPos: number, velocity: number) =>
  clamp(wtPos + (velocity - 0.75) * 0.4, 0, 1);

const cache = new WeakMap<object, Map<string, AudioBuffer>>();

const toneStep = (brightness: number) => Math.round(brightness * TONES);
const bufferKey = (wavetable: WavetableId, midi: number, tone: number) =>
  `${wavetable}:${stringRoot(midi)}:${tone}`;

/** Renders one pitch still lacks between two brightness values, by cache key. */
export function missingStringBuffers(
  ctx: Parameters<typeof getStringBuffer>[0],
  wavetable: WavetableId,
  midi: number,
  dullest: number,
  brightest: number,
): [string, () => void][] {
  const jobs: [string, () => void][] = [];
  for (let tone = toneStep(dullest); tone <= toneStep(brightest); tone++) {
    const key = bufferKey(wavetable, midi, tone);
    if (!cache.get(ctx)?.has(key))
      jobs.push([key, () => getStringBuffer(ctx, wavetable, midi, tone / TONES)]);
  }
  return jobs;
}

export function getStringBuffer(
  ctx: {
    sampleRate?: number;
    createBuffer?: (ch: number, len: number, sr: number) => AudioBuffer;
  },
  wavetable: WavetableId,
  midi: number,
  brightness: number,
): AudioBuffer | null {
  const model = STRING_MODELS[wavetable];
  if (!model || typeof ctx.createBuffer !== 'function') return null;
  let buffers = cache.get(ctx);
  if (!buffers) cache.set(ctx, (buffers = new Map()));
  const root = stringRoot(midi);
  const tone = toneStep(brightness);
  const key = bufferKey(wavetable, midi, tone);
  const known = buffers.get(key);
  if (known) return known;
  const sampleRate = ctx.sampleRate ?? 44100;
  const samples = renderString(model, root, tone / TONES, sampleRate);
  const buffer = ctx.createBuffer(1, samples.length, sampleRate);
  buffer.getChannelData(0).set(samples);
  buffers.set(key, buffer);
  return buffer;
}

/** Range a track can reach, plus the octave its second oscillator may add. */
const WARM_RANGE = { chords: [48, 88], melody: [60, 96], bass: [36, 64] } as const;

/** Renders the strings of a patch between tasks, so no note has to wait for its buffer. */
export function warmStrings(
  ctx: Parameters<typeof getStringBuffer>[0],
  { track, oscA, oscB }: SynthPatch,
  isCurrent: () => boolean,
): void {
  const [low, high] = WARM_RANGE[track];
  const jobs = [oscA, oscB].flatMap((osc) =>
    osc.enabled && STRING_MODELS[osc.wavetable]
      ? [0.8, 0.6, 1].flatMap((velocity) =>
          Array.from({ length: (high - low) / SPACING + 1 }, (_, i) => () =>
            getStringBuffer(
              ctx,
              osc.wavetable,
              low + i * SPACING,
              pluckBrightness(osc.wtPos, velocity),
            ),
          ),
        )
      : [],
  );
  const next = () => {
    const job = jobs.shift();
    if (!job || !isCurrent()) return;
    job();
    setTimeout(next, 4);
  };
  if (jobs.length) setTimeout(next, 0);
}
