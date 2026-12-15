import * as Tone from 'tone';
import { useLabStore } from '../store/useLabStore';
import {
  channels,
  tracks,
  type Channel,
  type FxParams,
  type MelodyInstrumentId,
  type Mixer,
  type Track,
} from '../types/music';
import { DustyKit } from './dustyKit';
import { drumOffset } from './drumEngine';
import {
  createMelodyInstrument,
  type MelodyVoiceRig,
} from './melodyInstruments';
import { melodyPhrase, noteLength } from './melodyEngine';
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
  private buses = new Map<Track, Tone.Gain>();
  private kit?: DustyKit;
  private kitGeneration = 0;
  private melodyRig?: MelodyVoiceRig;
  private step = 0;
  private beatCursor: StepCursor = { slotIndex: 0, beatsElapsed: 0 };
  private liveHeldNotes = new Set<string>();
  private pendingLiveReleases = new Set<string>();

  private syncMix(mix: Mixer) {
    for (const [track, bus] of this.buses) {
      const { volume, muted } = mix[track];
      bus.gain.rampTo(muted ? 0 : volume, 0.04);
    }
  }

  private ensureMelodyRig(instrument?: MelodyInstrumentId) {
    const targetId = instrument ?? useLabStore.getState().melody.instrument;
    if (this.melodyRig && this.melodyRig.id === targetId) return;
    const melodyBus = this.buses.get('melody');
    if (!melodyBus) return;

    if (this.melodyRig) {
      this.releaseAllLiveMelody();
      this.melodyRig.synth.releaseAll();
      this.melodyRig.dispose();
      this.melodyRig = undefined;
    }

    this.melodyRig = createMelodyInstrument(targetId, melodyBus);
    this.syncMix(useLabStore.getState().mix);
  }

  private prepareVoices() {
    const { melody, drums } = useLabStore.getState();
    if (melody.enabled) this.ensureMelodyRig(melody.instrument);
    if (drums.enabled) this.getKit();
  }

  private getKit() {
    return (this.kit ??= new DustyKit(this.buses.get('drums')!));
  }

  async loadSample(channel: Channel, file: File) {
    const generation = this.kitGeneration;
    await this.ensureInitialized();
    if (generation !== this.kitGeneration) return;
    await this.getKit().load(channel, file);
  }

  resetSamples() {
    this.kitGeneration++;
    this.kit?.reset();
  }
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

    for (const track of tracks) {
      const bus = new Tone.Gain(0);
      bus.connect(track === 'drums' ? this.limiter : this.lpf);
      this.buses.set(track, bus);
    }
    this.rhodes.connect(this.buses.get('chords')!);
    this.bass.connect(this.buses.get('bass')!);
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
      if (
        !state.isPlaying ||
        state.fx.vinylNoise <= 0.05 ||
        !this.crackleGain
      ) {
        return;
      }
      if (Math.random() < 0.12) {
        const popAmp = state.fx.vinylNoise * (0.012 + Math.random() * 0.02);
        this.crackleGain.gain.setValueAtTime(0, time);
        this.crackleGain.gain.linearRampToValueAtTime(popAmp, time + 0.002);
        this.crackleGain.gain.exponentialRampToValueAtTime(
          0.0001,
          time + 0.011,
        );
        this.crackleGain.gain.setValueAtTime(0, time + 0.012);
      }
    }, '16n').start(0);

    Tone.getTransport().bpm.value = bpm;

    // Rebuild voicings on edits, not on the sixteenth-note audio clock.
    const resolve = () => {
      const state = useLabStore.getState();
      return resolveProgression(state.slots, state.voiceLeading);
    };
    let progression = resolve();
    this.transportEventId = Tone.getTransport().scheduleRepeat((time) => {
      const state = useLabStore.getState();
      const step = this.step;
      this.step = (step + 1) % 16;
      let triggerSlotIndex: number | null = null;
      if (step % 4 === 0) {
        const advance = advanceStepCursor(
          this.stepCursor,
          state.slots.map((s) => s.beats),
        );
        triggerSlotIndex = advance.triggerSlotIndex;
        this.beatCursor =
          triggerSlotIndex === null
            ? this.stepCursor
            : { slotIndex: triggerSlotIndex, beatsElapsed: 0 };
        this.stepCursor = advance.nextCursor;
      }
      const eighth =
        this.beatCursor.beatsElapsed * 2 + Math.floor((step % 4) / 2);
      Tone.getDraw().schedule(() => {
        if (useLabStore.getState().isPlaying) {
          useLabStore.setState({
            playhead: { drum: step, melody: eighth },
            ...(triggerSlotIndex === null
              ? {}
              : { activeSlotIndex: triggerSlotIndex }),
          });
        }
      }, time);

      if (state.drums.enabled) {
        for (const ch of channels) {
          if (state.drums.pattern[ch][step] === '1')
            this.kit?.hit(
              ch,
              time + drumOffset(ch, step, state.bpm, state.drums),
            );
        }
      }
      if (triggerSlotIndex === null && (!state.melody.enabled || step % 2))
        return;
      const chord = progression[this.beatCursor.slotIndex];
      if (!chord) return;
      if (chord.muted) return;
      if (state.melody.enabled) {
        const midi = melodyPhrase(chord, state.key, state.melody)[eighth];
        if (midi != null)
          this.melodyRig?.synth.triggerAttackRelease(
            Tone.Frequency(midi, 'midi').toFrequency(),
            noteLength(state.bpm),
            time,
            0.72,
          );
      }
      if (triggerSlotIndex === null) return;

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
    }, '16n');

    this.unsubscribeStore = useLabStore.subscribe((state, prevState) => {
      if (
        state.slots !== prevState.slots ||
        state.voiceLeading !== prevState.voiceLeading
      )
        progression = resolve();
      if (!this.initialized) return;
      if (state.mix !== prevState.mix) this.syncMix(state.mix);
      if (
        state.melody.enabled !== prevState.melody.enabled ||
        state.drums.enabled !== prevState.drums.enabled
      ) {
        this.prepareVoices();
        if (!state.melody.enabled) this.melodyRig?.synth.releaseAll();
        if (!state.drums.enabled) this.kit?.stop();
      }
      if (
        state.melody.instrument !== prevState.melody.instrument &&
        (this.melodyRig || state.melody.enabled || state.keyboardPlayEnabled)
      ) {
        this.ensureMelodyRig(state.melody.instrument);
      }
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
    this.step = 0;
    this.prepareVoices();
    this.syncMix(state.mix);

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
    this.releaseAllLiveMelody();
    if (this.initialized) {
      const transport = Tone.getTransport();
      transport.stop();
      transport.position = 0;
      this.rhodes?.releaseAll();
      this.melodyRig?.synth.releaseAll();
      this.kit?.stop();
      this.bass?.triggerRelease();

      const now = Tone.now();
      for (const bus of this.buses.values()) {
        bus.gain.cancelScheduledValues(now);
        bus.gain.value = 0;
        bus.gain.setValueAtTime(0, now);
      }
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
    useLabStore.setState({ playhead: { drum: -1, melody: -1 } });
  }

  async toggle(): Promise<void> {
    if (useLabStore.getState().isPlaying) {
      this.stop();
    } else {
      await this.start();
    }
  }

  async triggerLiveMelodyAttack(note: string, velocity = 0.78): Promise<void> {
    this.pendingLiveReleases.delete(note);
    this.liveHeldNotes.add(note);

    await this.ensureInitialized();
    const state = useLabStore.getState();
    this.ensureMelodyRig(state.melody.instrument);
    this.syncMix(state.mix);

    if (this.pendingLiveReleases.has(note)) {
      this.pendingLiveReleases.delete(note);
      this.liveHeldNotes.delete(note);
      this.melodyRig?.synth.triggerAttackRelease(
        note,
        0.22,
        Tone.now(),
        velocity,
      );
      return;
    }

    if (!this.liveHeldNotes.has(note)) return;
    this.melodyRig?.synth.triggerAttack(note, Tone.now(), velocity);
  }

  triggerLiveMelodyRelease(note: string): void {
    if (!this.initialized || !this.melodyRig) {
      if (this.liveHeldNotes.has(note)) {
        this.pendingLiveReleases.add(note);
      }
      this.liveHeldNotes.delete(note);
      return;
    }
    this.liveHeldNotes.delete(note);
    this.pendingLiveReleases.delete(note);
    this.melodyRig.synth.triggerRelease(note, Tone.now());
  }

  releaseAllLiveMelody(): void {
    this.liveHeldNotes.clear();
    this.pendingLiveReleases.clear();
    this.melodyRig?.synth.releaseAll();
  }

  async previewChord(slotId: string): Promise<void> {
    await this.ensureInitialized();
    const state = useLabStore.getState();
    this.syncMix(state.mix);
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
    this.releaseAllLiveMelody();
    this.stop();
    this.kitGeneration++;
    this.melodyRig?.dispose();
    this.kit?.dispose();
    this.melodyRig = undefined;
    this.kit = undefined;
    for (const bus of this.buses.values()) bus.dispose();
    this.buses.clear();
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
