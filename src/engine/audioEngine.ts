import * as Tone from 'tone';
import { useLabStore } from '../store/useLabStore';
import type { FxParams } from '../types/music';
import { humanizeChord } from './humanizer';
import { resolveProgression } from './voiceLeading';

export interface StepCursor {
  readonly slotIndex: number;
  readonly beatsElapsed: number;
}

export interface StepAdvanceResult {
  readonly triggerSlotIndex: number | null;
  readonly nextCursor: StepCursor;
}

/**
 * Pure step cursor advancement supporting mixed pad durations and live pad edits.
 */
export function advanceStepCursor(
  cursor: StepCursor,
  slotDurations: readonly number[],
): StepAdvanceResult {
  if (slotDurations.length === 0) {
    return {
      triggerSlotIndex: null,
      nextCursor: { slotIndex: 0, beatsElapsed: 0 },
    };
  }

  let slotIndex = cursor.slotIndex;
  let beatsElapsed = Math.max(0, cursor.beatsElapsed);

  if (slotIndex < 0 || slotIndex >= slotDurations.length) {
    slotIndex = 0;
    beatsElapsed = 0;
  } else {
    const currentDuration = Math.max(1, Math.round(slotDurations[slotIndex]));
    if (beatsElapsed >= currentDuration) {
      slotIndex = (slotIndex + 1) % slotDurations.length;
      beatsElapsed = 0;
    }
  }

  const triggerSlotIndex = beatsElapsed === 0 ? slotIndex : null;
  const activeDuration = Math.max(1, Math.round(slotDurations[slotIndex]));
  const nextElapsed = beatsElapsed + 1;

  const nextCursor: StepCursor =
    nextElapsed >= activeDuration
      ? { slotIndex: (slotIndex + 1) % slotDurations.length, beatsElapsed: 0 }
      : { slotIndex, beatsElapsed: nextElapsed };

  return {
    triggerSlotIndex,
    nextCursor,
  };
}

class AudioEngine {
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  private rhodes: Tone.PolySynth<Tone.FMSynth> | null = null;
  private bass: Tone.MonoSynth | null = null;
  private lpf: Tone.Filter | null = null;
  private vibrato: Tone.Vibrato | null = null;
  private reverb: Tone.Reverb | null = null;
  private limiter: Tone.Limiter | null = null;
  private analyser: Tone.Analyser | null = null;

  private vinylNoise: Tone.Noise | null = null;
  private vinylBandpass: Tone.Filter | null = null;
  private vinylGain: Tone.Gain | null = null;

  private crackleNoise: Tone.Noise | null = null;
  private crackleHp: Tone.Filter | null = null;
  private crackleGain: Tone.Gain | null = null;
  private crackleLoop: Tone.Loop | null = null;

  private transportEventId: number | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private stepCursor: StepCursor = { slotIndex: 0, beatsElapsed: 0 };

  async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    this.initPromise = this.initializeInternal();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async initializeInternal(): Promise<void> {
    await Tone.start();

    const { bpm, fx } = useLabStore.getState();

    this.rhodes = new Tone.PolySynth({
      maxPolyphony: 12,
      voice: Tone.FMSynth,
      options: {
        harmonicity: 2,
        modulationIndex: 1.35,
        oscillator: { type: 'sine' },
        envelope: {
          attack: 0.015,
          decay: 0.9,
          sustain: 0.32,
          release: 0.95,
        },
        modulation: { type: 'triangle' },
        modulationEnvelope: {
          attack: 0.008,
          decay: 0.32,
          sustain: 0.06,
          release: 0.45,
        },
      },
    });
    this.rhodes.volume.value = -10;

    this.bass = new Tone.MonoSynth({
      oscillator: { type: 'triangle' },
      filter: {
        Q: 1,
        type: 'lowpass',
        rolloff: -24,
      },
      envelope: {
        attack: 0.015,
        decay: 0.35,
        sustain: 0.65,
        release: 0.45,
      },
      filterEnvelope: {
        attack: 0.01,
        decay: 0.25,
        sustain: 0.4,
        release: 0.3,
        baseFrequency: 95,
        octaves: 1.8,
      },
    });
    this.bass.volume.value = -8;

    this.lpf = new Tone.Filter({
      type: 'lowpass',
      frequency: fx.lpfCutoffHz,
      Q: 1.1,
      rolloff: -12,
    });

    this.vibrato = new Tone.Vibrato({
      frequency: 1.8,
      depth: fx.tapeWobble * 0.22,
      wet: 1,
    });

    this.reverb = new Tone.Reverb({
      decay: 2.8,
      preDelay: 0.03,
      wet: fx.reverbWet,
    });

    this.limiter = new Tone.Limiter(-1);
    this.analyser = new Tone.Analyser('waveform', 256);

    this.rhodes.connect(this.lpf);
    this.bass.connect(this.lpf);
    this.lpf.connect(this.vibrato);
    this.vibrato.connect(this.reverb);
    this.reverb.connect(this.limiter);
    this.limiter.connect(this.analyser);
    this.analyser.connect(Tone.getDestination());

    // Procedural vinyl floor: started only during active playback
    this.vinylNoise = new Tone.Noise({
      type: 'pink',
      fadeIn: 0.03,
      fadeOut: 0.03,
    });
    this.vinylBandpass = new Tone.Filter({
      type: 'bandpass',
      frequency: 1800,
      Q: 0.9,
    });
    this.vinylGain = new Tone.Gain(0);
    this.vinylNoise.connect(this.vinylBandpass);
    this.vinylBandpass.connect(this.vinylGain);
    this.vinylGain.connect(this.limiter);

    this.crackleNoise = new Tone.Noise({
      type: 'white',
      fadeIn: 0.01,
      fadeOut: 0.02,
    });
    this.crackleHp = new Tone.Filter({
      type: 'highpass',
      frequency: 4400,
    });
    this.crackleGain = new Tone.Gain(0);
    this.crackleNoise.connect(this.crackleHp);
    this.crackleHp.connect(this.crackleGain);
    this.crackleGain.connect(this.limiter);

    this.crackleLoop = new Tone.Loop((time) => {
      const state = useLabStore.getState();
      if (!state.isPlaying || state.fx.vinylNoise <= 0.05 || !this.crackleGain) {
        return;
      }
      if (Math.random() < 0.12) {
        const popAmp = state.fx.vinylNoise * (0.012 + Math.random() * 0.02);
        this.crackleGain.gain.setValueAtTime(0, time);
        this.crackleGain.gain.linearRampToValueAtTime(popAmp, time + 0.002);
        this.crackleGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.011);
        this.crackleGain.gain.setValueAtTime(0, time + 0.012);
      }
    }, '16n').start(0);

    Tone.getTransport().bpm.value = bpm;

    this.transportEventId = Tone.getTransport().scheduleRepeat((time) => {
      const state = useLabStore.getState();
      const resolved = resolveProgression(state.slots, state.voiceLeading);
      if (resolved.length === 0) return;

      const slotDurations = resolved.map((c) => c.durationBeats);
      const { triggerSlotIndex, nextCursor } = advanceStepCursor(
        this.stepCursor,
        slotDurations,
      );
      this.stepCursor = nextCursor;

      if (triggerSlotIndex === null) return;

      const chord = resolved[triggerSlotIndex];
      Tone.getDraw().schedule(() => {
        if (useLabStore.getState().isPlaying) {
          useLabStore.getState().setActiveSlotIndex(triggerSlotIndex);
        }
      }, time);

      if (chord.muted) return;

      const events = humanizeChord(
        chord,
        triggerSlotIndex,
        state.bpm,
        state.humanize,
      );
      for (const ev of events) {
        const triggerTime = time + ev.offsetSec;
        if (ev.track === 'chords') {
          this.rhodes?.triggerAttackRelease(
            ev.note,
            ev.durationSec,
            triggerTime,
            ev.velocity,
          );
        } else {
          this.bass?.triggerAttackRelease(
            ev.note,
            ev.durationSec,
            triggerTime,
            ev.velocity,
          );
        }
      }
    }, '4n');

    this.unsubscribeStore = useLabStore.subscribe((state, prevState) => {
      if (!this.initialized) return;
      if (state.bpm !== prevState.bpm) {
        Tone.getTransport().bpm.rampTo(state.bpm, 0.05);
      }
      if (state.fx !== prevState.fx) {
        this.applyFxParams(state.fx, state.isPlaying);
      }
      if (state.isPlaying !== prevState.isPlaying) {
        this.applyVinylGain(state.fx.vinylNoise, state.isPlaying);
      }
    });

    await this.reverb.ready;
    this.initialized = true;
  }

  private applyFxParams(fx: FxParams, isPlaying: boolean): void {
    this.lpf?.frequency.rampTo(fx.lpfCutoffHz, 0.05);
    this.vibrato?.depth.rampTo(fx.tapeWobble * 0.22, 0.05);
    this.reverb?.wet.rampTo(fx.reverbWet, 0.05);
    this.applyVinylGain(fx.vinylNoise, isPlaying);
  }

  private applyVinylGain(vinylLevel: number, isPlaying: boolean): void {
    if (!this.vinylGain) return;
    if (!isPlaying) {
      const now = Tone.now();
      this.vinylGain.gain.cancelScheduledValues(now);
      this.vinylGain.gain.setValueAtTime(0, now);
      return;
    }
    this.vinylGain.gain.rampTo(vinylLevel * 0.055, 0.08);
  }

  async start(): Promise<void> {
    await this.ensureInitialized();
    const state = useLabStore.getState();
    const transport = Tone.getTransport();
    transport.stop();
    transport.position = 0;
    transport.bpm.value = state.bpm;
    this.stepCursor = { slotIndex: 0, beatsElapsed: 0 };

    const now = Tone.now();
    this.crackleGain?.gain.cancelScheduledValues(now);
    this.crackleGain?.gain.setValueAtTime(0, now);

    if (this.vinylNoise && this.vinylNoise.state !== 'started') {
      this.vinylNoise.start();
    }
    if (this.crackleNoise && this.crackleNoise.state !== 'started') {
      this.crackleNoise.start();
    }

    this.applyFxParams(state.fx, true);
    state.setIsPlaying(true);
    transport.start('+0.03');
  }

  stop(): void {
    if (this.initialized) {
      const transport = Tone.getTransport();
      transport.stop();
      transport.position = 0;
      this.rhodes?.releaseAll();
      this.bass?.triggerRelease();

      const now = Tone.now();
      this.vinylGain?.gain.cancelScheduledValues(now);
      this.vinylGain?.gain.setValueAtTime(0, now);
      this.crackleGain?.gain.cancelScheduledValues(now);
      this.crackleGain?.gain.setValueAtTime(0, now);

      if (this.vinylNoise && this.vinylNoise.state === 'started') {
        this.vinylNoise.stop();
      }
      if (this.crackleNoise && this.crackleNoise.state === 'started') {
        this.crackleNoise.stop();
      }
    }

    this.stepCursor = { slotIndex: 0, beatsElapsed: 0 };
    const state = useLabStore.getState();
    state.setIsPlaying(false);
    state.setActiveSlotIndex(-1);
  }

  async toggle(): Promise<void> {
    if (useLabStore.getState().isPlaying) {
      this.stop();
    } else {
      await this.start();
    }
  }

  async previewChord(slotId: string): Promise<void> {
    await this.ensureInitialized();
    const state = useLabStore.getState();
    const resolved = resolveProgression(state.slots, state.voiceLeading);
    const slotIndex = resolved.findIndex((c) => c.slotId === slotId);
    if (slotIndex === -1) return;

    const chord = { ...resolved[slotIndex], muted: false };
    const events = humanizeChord(chord, slotIndex, state.bpm, state.humanize);
    const now = Tone.now() + 0.015;

    for (const ev of events) {
      const dur = Math.min(ev.durationSec, 1.35);
      const t = now + ev.offsetSec;
      if (ev.track === 'chords') {
        this.rhodes?.triggerAttackRelease(ev.note, dur, t, ev.velocity);
      } else {
        this.bass?.triggerAttackRelease(ev.note, dur, t, ev.velocity);
      }
    }
  }

  getWaveformData(): Float32Array | null {
    if (!this.initialized || !this.analyser) return null;
    const value = this.analyser.getValue();
    if (Array.isArray(value)) {
      return value[0] ?? null;
    }
    return value;
  }

  dispose(): void {
    this.stop();
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;

    if (this.transportEventId !== null) {
      Tone.getTransport().clear(this.transportEventId);
      this.transportEventId = null;
    }

    this.crackleLoop?.dispose();
    this.crackleLoop = null;
    this.rhodes?.dispose();
    this.bass?.dispose();
    this.lpf?.dispose();
    this.vibrato?.dispose();
    this.reverb?.dispose();
    this.limiter?.dispose();
    this.analyser?.dispose();
    this.vinylNoise?.dispose();
    this.vinylBandpass?.dispose();
    this.vinylGain?.dispose();
    this.crackleNoise?.dispose();
    this.crackleHp?.dispose();
    this.crackleGain?.dispose();

    this.rhodes = null;
    this.bass = null;
    this.lpf = null;
    this.vibrato = null;
    this.reverb = null;
    this.limiter = null;
    this.analyser = null;
    this.vinylNoise = null;
    this.vinylBandpass = null;
    this.vinylGain = null;
    this.crackleNoise = null;
    this.crackleHp = null;
    this.crackleGain = null;
    this.initialized = false;
  }
}

export const audioEngine = new AudioEngine();
