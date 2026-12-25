import * as Tone from 'tone';
import { useLabStore } from '../store/useLabStore';
import { channels, type Channel } from '../types/music';
import { DEFAULT_KIT, getDrumKit } from './drumKits';

interface Hit {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly level: number;
  readonly startedAt: number;
  cutAt: number;
}

const FADE_OUT = 0.005;
const CUSTOM_LEVEL = 10 ** (-6 / 20);
const KIT_LEVEL = 10 ** (-5 / 20);

async function decode(url: string): Promise<AudioBuffer> {
  const buffer = await new Tone.ToneAudioBuffer().load(url);
  return buffer.get()!;
}

/** Synthesized drums for the sounds of a kit that are missing. They cost CPU even at rest. */
class SpareKit {
  readonly low = new Tone.Filter(1200, 'lowpass');
  readonly high = new Tone.Filter(6200, 'highpass');
  readonly kick = new Tone.MembraneSynth({
    pitchDecay: 0.035,
    octaves: 5,
    volume: -6,
  });
  readonly body = new Tone.MembraneSynth({
    pitchDecay: 0.009,
    octaves: 1,
    volume: -13,
    envelope: { attack: 0.002, decay: 0.11, sustain: 0, release: 0.04 },
  });
  readonly noise = new Tone.NoiseSynth({
    volume: -16,
    noise: { type: 'pink' },
    envelope: { attack: 0.002, decay: 0.16, sustain: 0, release: 0.03 },
  });
  readonly rim = new Tone.Synth({
    oscillator: { type: 'triangle' },
    volume: -12,
    envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.01 },
  });
  readonly closed = new Tone.MetalSynth({
    volume: -23,
    envelope: { attack: 0.001, decay: 0.05, release: 0.01 },
  });
  readonly open = new Tone.MetalSynth({
    volume: -26,
    envelope: { attack: 0.002, decay: 0.33, release: 0.03 },
  });

  constructor(output: Tone.Gain) {
    this.kick.chain(this.low, output);
    this.body.connect(output);
    this.noise.connect(output);
    this.rim.connect(output);
    this.closed.connect(this.high);
    this.open.connect(this.high);
    this.high.connect(output);
  }

  dispose() {
    for (const node of [
      this.kick,
      this.low,
      this.high,
      this.body,
      this.rim,
      this.noise,
      this.closed,
      this.open,
    ])
      node.dispose();
  }
}

export class DustyKit {
  private spare: SpareKit | null = null;
  private kitSamples = new Map<Channel, AudioBuffer>();
  private decoded = new Map<string, AudioBuffer>();
  private wanted = '';
  private samples = new Map<Channel, AudioBuffer>();
  private hits = new Map<Channel, Set<Hit>>();
  private pending = new Map<Channel, string>();
  private disposed = false;

  constructor(
    private readonly output: Tone.Gain,
    kit = DEFAULT_KIT,
    private track = 'drums',
  ) {
    void this.setKit(kit);
  }

  /** Switches kits once every sound is decoded; the previous one plays until then. */
  async setKit(id: string): Promise<void> {
    if (id === this.wanted) return;
    this.wanted = id;
    const { urls } = getDrumKit(id);
    const decoded = await Promise.all(
      channels.map(async (channel) => {
        const url = urls[channel];
        try {
          const sample = this.decoded.get(url) ?? (await decode(url));
          this.decoded.set(url, sample);
          return [channel, sample] as const;
        } catch {
          return null;
        }
      }),
    );
    if (this.disposed || this.wanted !== id) return;
    // A sound that failed to load keeps the one from the previous kit.
    for (const entry of decoded) if (entry) this.kitSamples.set(...entry);
    // Allow another try if the network failed.
    if (decoded.includes(null)) this.wanted = '';
    else if (this.spare) {
      const { spare } = this;
      this.spare = null;
      // Its last hits may still be ringing.
      setTimeout(() => spare.dispose(), 1000);
    }
  }

  /**
   * Tone.Player frees its nodes in requestIdleCallback, which a hidden tab barely runs,
   * so samples go through plain sources that clean up as soon as they end.
   */
  private play(channel: Channel, sample: AudioBuffer, time: number, level: number) {
    this.cut(channel, time);
    const ctx = Tone.getContext();
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = sample;
    gain.gain.setValueAtTime(level, time);
    source.connect(gain);
    Tone.connect(gain, this.output);
    const hit: Hit = { source, gain, level, startedAt: time, cutAt: Infinity };
    const hits = this.hits.get(channel) ?? new Set<Hit>();
    this.hits.set(channel, hits.add(hit));
    source.onended = () => this.release(channel, hit);
    source.start(time);
  }

  private release(channel: Channel, hit: Hit) {
    hit.source.onended = null;
    hit.source.disconnect();
    hit.gain.disconnect();
    this.hits.get(channel)?.delete(hit);
  }

  /** Fades out whatever a channel is still playing at that moment. */
  private cut(channel: Channel, time: number) {
    for (const hit of this.hits.get(channel) ?? []) {
      if (hit.startedAt >= time || hit.cutAt <= time) continue;
      hit.cutAt = time;
      const { gain } = hit.gain;
      gain.cancelScheduledValues(time);
      gain.setValueAtTime(hit.level, time);
      gain.linearRampToValueAtTime(0, time + FADE_OUT);
      hit.source.stop(time + FADE_OUT);
    }
  }

  hit(channel: Channel, time: number, velocity = 0.8) {
    if (channel === 'CH') this.cut('OH', time);

    const custom = this.samples.get(channel);
    const sample = custom ?? this.kitSamples.get(channel);
    if (sample) {
      // Samples were levelled for a normal hit, which is 0.8.
      const trim = Math.max(0.05, velocity) / 0.8;
      const level = custom ? CUSTOM_LEVEL : KIT_LEVEL;
      this.play(channel, sample, time, level * trim);
      return;
    }

    const spare = (this.spare ??= new SpareKit(this.output));
    switch (channel) {
      case 'KICK':
        spare.kick.triggerAttackRelease('C1', 0.16, time, velocity);
        break;
      case 'SNARE':
        spare.body.triggerAttackRelease('D3', 0.09, time, velocity);
        spare.noise.triggerAttackRelease(0.12, time, velocity);
        break;
      case 'RIM':
        spare.rim.triggerAttackRelease('G5', 0.04, time, velocity);
        break;
      case 'CH':
        spare.closed.triggerAttackRelease(280, 0.04, time, velocity);
        break;
      case 'OH':
        spare.open.triggerAttackRelease(240, 0.26, time, velocity);
        break;
    }
  }

  async load(channel: Channel, file: File) {
    const url = URL.createObjectURL(file);
    this.pending.set(channel, url);
    try {
      const sample = await decode(url);
      // A reset or newer file may have won while decoding.
      if (this.disposed || this.pending.get(channel) !== url) return;
      this.samples.set(channel, sample);
      useLabStore.setState((s) => ({
        sampleNames: { ...s.sampleNames, [`${this.track}:${channel}`]: file.name },
      }));
    } finally {
      if (this.pending.get(channel) === url) this.pending.delete(channel);
      // The sample is decoded; the blob is no longer needed.
      URL.revokeObjectURL(url);
    }
  }

  reset() {
    this.pending.clear();
    for (const channel of this.samples.keys()) this.cut(channel, Tone.now());
    this.samples.clear();
    useLabStore.setState((s) => ({
      sampleNames: Object.fromEntries(
        Object.entries(s.sampleNames).filter(
          ([key]) => !key.startsWith(`${this.track}:`),
        ),
      ),
    }));
  }

  stop() {
    const now = Tone.now();
    for (const [channel, hits] of this.hits) {
      this.cut(channel, now);
      // Hits still waiting to start never sound, so there is nothing to fade.
      for (const hit of hits) if (hit.startedAt >= now) this.release(channel, hit);
    }
  }

  dispose() {
    this.disposed = true;
    this.reset();
    for (const [channel, hits] of this.hits)
      for (const hit of hits) this.release(channel, hit);
    this.kitSamples.clear();
    this.decoded.clear();
    this.spare?.dispose();
    this.spare = null;
  }
}
