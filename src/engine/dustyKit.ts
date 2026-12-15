import * as Tone from 'tone';
import { useLabStore } from '../store/useLabStore';
import { channels, type Channel } from '../types/music';

export const DEFAULT_LOFI_KIT_URLS: Record<Channel, string> = {
  KICK: '/samples/lofi-kit/kick.wav',
  SNARE: '/samples/lofi-kit/snare.wav',
  RIM: '/samples/lofi-kit/rim.wav',
  CH: '/samples/lofi-kit/ch.wav',
  OH: '/samples/lofi-kit/oh.wav',
};

export class DustyKit {
  private low = new Tone.Filter(1200, 'lowpass');
  private high = new Tone.Filter(6200, 'highpass');
  private kick = new Tone.MembraneSynth({
    pitchDecay: 0.035,
    octaves: 5,
    volume: -6,
  });
  private body = new Tone.MembraneSynth({
    pitchDecay: 0.009,
    octaves: 1,
    volume: -13,
    envelope: { attack: 0.002, decay: 0.11, sustain: 0, release: 0.04 },
  });
  private noise = new Tone.NoiseSynth({
    volume: -16,
    noise: { type: 'pink' },
    envelope: { attack: 0.002, decay: 0.16, sustain: 0, release: 0.03 },
  });
  private rim = new Tone.Synth({
    oscillator: { type: 'triangle' },
    volume: -12,
    envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.01 },
  });
  private closed = new Tone.MetalSynth({
    volume: -23,
    envelope: { attack: 0.001, decay: 0.05, release: 0.01 },
  });
  private open = new Tone.MetalSynth({
    volume: -26,
    envelope: { attack: 0.002, decay: 0.33, release: 0.03 },
  });
  private defaultPlayers = new Map<Channel, Tone.Player>();
  private players = new Map<Channel, Tone.Player>();
  private pending = new Map<Channel, string>();
  private disposed = false;

  constructor(private output: Tone.Gain) {
    this.kick.chain(this.low, output);
    this.body.connect(output);
    this.noise.connect(output);
    this.rim.connect(output);
    this.closed.connect(this.high);
    this.open.connect(this.high);
    this.high.connect(output);
    void this.preloadDefaults();
  }

  private async preloadDefaults(): Promise<void> {
    await Promise.allSettled(
      channels.map(async (channel) => {
        const player = new Tone.Player({ volume: -5, fadeOut: 0.005 });
        try {
          await player.load(DEFAULT_LOFI_KIT_URLS[channel]);
          if (this.disposed) {
            player.dispose();
            return;
          }
          player.connect(this.output);
          this.defaultPlayers.set(channel, player);
        } catch {
          player.dispose();
        }
      }),
    );
  }

  hit(channel: Channel, time: number) {
    if (channel === 'CH') {
      const customOh = this.players.get('OH');
      if (customOh?.loaded) customOh.stop(time);
      const defaultOh = this.defaultPlayers.get('OH');
      if (defaultOh?.loaded) defaultOh.stop(time);
    }

    const custom = this.players.get(channel);
    if (custom?.loaded) {
      custom.start(time);
      return;
    }

    const defaultSample = this.defaultPlayers.get(channel);
    if (defaultSample?.loaded) {
      defaultSample.start(time);
      return;
    }

    switch (channel) {
      case 'KICK':
        this.kick.triggerAttackRelease('C1', 0.16, time);
        break;
      case 'SNARE':
        this.body.triggerAttackRelease('D3', 0.09, time);
        this.noise.triggerAttackRelease(0.12, time);
        break;
      case 'RIM':
        this.rim.triggerAttackRelease('G5', 0.04, time);
        break;
      case 'CH':
        this.closed.triggerAttackRelease(280, 0.04, time);
        break;
      case 'OH':
        this.open.triggerAttackRelease(240, 0.26, time);
        break;
    }
  }

  async load(channel: Channel, file: File) {
    const url = URL.createObjectURL(file);
    this.pending.set(channel, url);
    const player = new Tone.Player({ volume: -6, fadeOut: 0.005 });
    try {
      await player.load(url);
      // A reset or newer file may have won while decoding.
      if (this.disposed || this.pending.get(channel) !== url) return;
      player.connect(this.output);
      this.players.get(channel)?.dispose();
      this.players.set(channel, player);
      useLabStore.setState((s) => ({
        sampleNames: { ...s.sampleNames, [channel]: file.name },
      }));
    } finally {
      if (this.players.get(channel) !== player) player.dispose();
      if (this.pending.get(channel) === url) this.pending.delete(channel);
      // Tone owns the decoded buffer; the blob is no longer needed.
      URL.revokeObjectURL(url);
    }
  }

  reset() {
    this.pending.clear();
    for (const channel of channels) this.players.get(channel)?.dispose();
    this.players.clear();
    useLabStore.setState({ sampleNames: {} });
  }

  stop() {
    for (const player of this.players.values()) player.stop();
    for (const player of this.defaultPlayers.values()) player.stop();
  }

  dispose() {
    this.disposed = true;
    this.reset();
    for (const player of this.defaultPlayers.values()) player.dispose();
    this.defaultPlayers.clear();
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
