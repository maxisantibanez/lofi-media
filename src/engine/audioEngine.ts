import * as Tone from 'tone';
import { useLabStore } from '../store/useLabStore';
import type { FxBusId, FxStereoTelemetry, SynthTrackId } from '../types/fx';
import {
  channels,
  tracks,
  type Channel,
  type MasterMix,
  type Mixer,
  type Track,
} from '../types/music';
import { DustyKit } from './dustyKit';
import { drumOffset } from './drumEngine';
import { clamp, makeSoftClipCurve, setGainAt } from './fx/dspUtils';
import { FxChainEngine } from './fx/fxChainEngine';
import { humanizeChord } from './humanizer';
import { arrange } from './roll';
import { ModularPolySynth } from './synthEngine';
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
  quantum = 1,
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
    const currentDuration = Math.max(0.25, slotDurations[slotIndex]);
    if (beatsElapsed >= currentDuration) {
      slotIndex = (slotIndex + 1) % slotDurations.length;
      beatsElapsed = 0;
    }
  }

  const triggerSlotIndex = beatsElapsed === 0 ? slotIndex : null;
  const activeDuration = Math.max(0.25, slotDurations[slotIndex]);
  const nextElapsed = beatsElapsed + quantum;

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
  private faders = new Map<Track, Tone.Gain>();
  private panners = new Map<Track, Tone.Panner>();
  private meters = new Map<FxBusId, Tone.Meter>();
  private fxEngine: FxChainEngine | null = null;
  private masterGain: Tone.Gain | null = null;

  private synths = new Map<SynthTrackId, ModularPolySynth>();
  private kit?: DustyKit;
  private kitGeneration = 0;
  private step = 0;
  private lastTickTime = 0;
  private liveHeldNotes = new Set<string>();
  private pendingLiveReleases = new Set<string>();

  private syncMix(mix: Mixer, masterMix: MasterMix) {
    const anySolo = tracks.some((t) => mix[t].solo);
    for (const track of tracks) {
      const fader = this.faders.get(track);
      const panner = this.panners.get(track);
      const strip = mix[track];
      const audible = !strip.muted && (!anySolo || strip.solo);
      fader?.gain.rampTo(audible ? strip.volume : 0, 0.04);
      panner?.pan.rampTo(strip.pan, 0.04);
    }
    this.masterGain?.gain.rampTo(
      masterMix.muted ? 0 : masterMix.volume,
      0.04,
    );
  }

  private prepareVoices() {
    const { drums } = useLabStore.getState();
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

  private limiter: Tone.Limiter | null = null;
  private peakGuard: Tone.WaveShaper | null = null;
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
  getRollBeat() {
    const { playhead, isPlaying, bpm } = useLabStore.getState();
    if (!isPlaying || playhead.beat === undefined) return 0;
    const now = Tone.getContext().rawContext.currentTime;
    return playhead.beat + clamp((now - this.lastTickTime) * bpm / 60, 0, 0.25);
  }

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
    // Avoid polyfill graph traversal across every parallel wet/dry path on long racks.
    if (typeof AudioContext !== 'undefined' && !(Tone.getContext().rawContext instanceof AudioContext)) {
      Tone.setContext(new AudioContext({latencyHint:'interactive'}),true);
      Tone.getContext().lookAhead = 0.04;
    }
    await Tone.start();

    const { bpm, fxRack, synths } = useLabStore.getState();

    this.fxEngine = new FxChainEngine();
    this.masterGain = new Tone.Gain(0);
    this.limiter = new Tone.Limiter(-1);
    // Tone.Limiter is a compressor with finite attack, not a sample ceiling.
    // Pass normal levels unchanged; bound even instantaneous overloads to -1 dBFS.
    this.peakGuard = new Tone.WaveShaper(makeSoftClipCurve(0, 0.8, 4097));
    this.analyser = new Tone.Analyser('waveform', 256);

    const masterInput = this.fxEngine.getBusInput('master');
    for (const track of tracks) {
      const busInput = this.fxEngine.getBusInput(track);
      const busOutput = this.fxEngine.getBusOutput(track);
      const panner = new Tone.Panner(0);
      const fader = new Tone.Gain(0);
      const meter = new Tone.Meter({ normalRange: true, smoothing: 0.75 });

      busOutput.connect(panner);
      panner.connect(fader);
      fader.connect(masterInput);
      fader.connect(meter);

      this.buses.set(track, busInput);
      this.panners.set(track, panner);
      this.faders.set(track, fader);
      this.meters.set(track, meter);
    }

    const masterMeter = new Tone.Meter({ normalRange: true, smoothing: 0.75 });
    this.meters.set('master', masterMeter);

    this.synths.set(
      'chords',
      new ModularPolySynth('chords', synths.chords, this.buses.get('chords')!, bpm),
    );
    this.synths.set(
      'melody',
      new ModularPolySynth('melody', synths.melody, this.buses.get('melody')!, bpm),
    );
    this.synths.set(
      'bass',
      new ModularPolySynth('bass', synths.bass, this.buses.get('bass')!, bpm),
    );

    this.fxEngine.getBusOutput('master').connect(this.masterGain);
    this.masterGain.connect(this.limiter);
    this.limiter.connect(this.peakGuard);
    this.peakGuard.connect(this.analyser);
    this.peakGuard.connect(masterMeter);
    this.analyser.connect(Tone.getDestination());

    this.fxEngine.syncAll(fxRack, bpm);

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
    this.vinylGain.connect(this.masterGain);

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
    this.crackleGain.connect(this.masterGain);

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
      const chords = resolveProgression(state.slots, state.voiceLeading);
      const events = arrange(chords, state.bpm, state.humanize, state);
      const durations = chords.map(c => c.durationBeats);
      let cursor: StepCursor = { slotIndex: 0, beatsElapsed: 0 };
      return events.map(notes => {
        const position = cursor;
        cursor = advanceStepCursor(cursor, durations, 0.25).nextCursor;
        return { notes, position };
      });
    };
    let progression = resolve();
    this.transportEventId = Tone.getTransport().scheduleRepeat((time) => {
      const state = useLabStore.getState();
      const tick = this.step % progression.length;
      this.step = (tick + 1) % progression.length;
      const step = tick % 16;
      const beat = tick / 4;
      const { notes, position } = progression[tick];
      const activeSlotIndex = position.slotIndex;
      const eighth = Math.floor(position.beatsElapsed * 2);
      Tone.getDraw().schedule(() => {
        if (useLabStore.getState().isPlaying) {
          this.lastTickTime = time;
          useLabStore.setState({ playhead: { drum: step, melody: eighth, beat }, activeSlotIndex });
        }
      }, time);

      this.fxEngine?.notifyTransportStep(step, time, state.bpm);

      if (state.drums.enabled) {
        for (const ch of channels) {
          if (state.drums.pattern[ch][step] === '1')
            this.kit?.hit(
              ch,
              time + drumOffset(ch, step, state.bpm, state.drums),
            );
        }
      }
      for (const ev of notes) {
        const triggerTime = time + ev.offsetSec;
        this.synths
          .get(ev.track)
          ?.triggerAttackRelease(
            ev.midi,
            ev.durationSec,
            triggerTime,
            ev.velocity,
          );
      }
    }, '16n');

    this.unsubscribeStore = useLabStore.subscribe((state, prevState) => {
      if (
        state.slots !== prevState.slots ||
        state.key !== prevState.key || state.bpm !== prevState.bpm ||
        state.customChordNotes !== prevState.customChordNotes ||
        state.humanize !== prevState.humanize || state.melody !== prevState.melody ||
        state.voiceLeading !== prevState.voiceLeading
      )
        progression = resolve();
      if (!this.initialized) return;
      if (
        state.mix !== prevState.mix ||
        state.masterMix !== prevState.masterMix
      ) {
        this.syncMix(state.mix, state.masterMix);
      }
      if (
        state.synths !== prevState.synths ||
        state.bpm !== prevState.bpm
      ) {
        if (state.synths.melody.id !== prevState.synths.melody.id) {
          this.releaseAllLiveMelody();
        }
        for (const track of ['chords', 'melody', 'bass'] as const) {
          this.synths.get(track)?.setPatch(state.synths[track], state.bpm);
        }
      }
      if (state.melody.enabled !== prevState.melody.enabled) {
        if (!state.melody.enabled) this.synths.get('melody')?.endSequence();
      }
      if (state.drums.enabled !== prevState.drums.enabled) {
        this.prepareVoices();
        if (!state.drums.enabled) this.kit?.stop();
      }
      if (state.bpm !== prevState.bpm) {
        Tone.getTransport().bpm.rampTo(state.bpm, 0.05);
      }
      if (
        state.fxRack !== prevState.fxRack ||
        state.bpm !== prevState.bpm
      ) {
        this.fxEngine?.syncAll(state.fxRack, state.bpm);
      }
      if (
        state.fx.vinylNoise !== prevState.fx.vinylNoise ||
        state.isPlaying !== prevState.isPlaying
      ) {
        this.applyVinylGain(state.fx.vinylNoise, state.isPlaying);
      }
    });

    this.initialized = true;
  }

  private applyVinylGain(vinylLevel: number, isPlaying: boolean): void {
    if (!this.vinylGain) return;
    if (!isPlaying) {
      const now = Tone.now();
      setGainAt(this.vinylGain, 0, now);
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
    this.step = 0;
    for (const track of ['chords', 'melody', 'bass'] as const) {
      const synth = this.synths.get(track);
      synth?.restore();
      synth?.setPatch(state.synths[track], state.bpm);
    }
    this.fxEngine?.restore();
    this.fxEngine?.syncAll(state.fxRack, state.bpm);
    this.prepareVoices();
    this.syncMix(state.mix, state.masterMix);

    const now = Tone.now();
    this.crackleGain?.gain.cancelScheduledValues(now);
    this.crackleGain?.gain.setValueAtTime(0, now);

    if (this.vinylNoise && this.vinylNoise.state !== 'started') {
      this.vinylNoise.start();
    }
    if (this.crackleNoise && this.crackleNoise.state !== 'started') {
      this.crackleNoise.start();
    }

    this.applyVinylGain(state.fx.vinylNoise, true);
    state.setIsPlaying(true);
    transport.start('+0.03');
  }

  stop(): void {
    this.releaseAllLiveMelody();
    if (this.initialized) {
      const transport = Tone.getTransport();
      transport.stop();
      transport.position = 0;

      const now = Tone.now();
      for (const synth of this.synths.values()) {
        synth.silence(now);
      }
      this.kit?.stop();

      this.fxEngine?.silence(now);
      for (const fader of this.faders.values()) {
        setGainAt(fader, 0, now);
      }
      if (this.masterGain) {
        setGainAt(this.masterGain, 0, now);
      }
      if (this.vinylGain) {
        setGainAt(this.vinylGain, 0, now);
      }
      if (this.crackleGain) {
        setGainAt(this.crackleGain, 0, now);
      }

      if (this.vinylNoise && this.vinylNoise.state === 'started') {
        this.vinylNoise.stop();
      }
      if (this.crackleNoise && this.crackleNoise.state === 'started') {
        this.crackleNoise.stop();
      }
    }

    this.step = 0;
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
    if (this.liveHeldNotes.has(note)) return;
    this.pendingLiveReleases.delete(note);
    this.liveHeldNotes.add(note);

    await this.ensureInitialized();
    const state = useLabStore.getState();
    const synth = this.synths.get('melody');
    synth?.restore();
    this.fxEngine?.restore();
    this.syncMix(state.mix, state.masterMix);

    if (this.pendingLiveReleases.has(note)) {
      this.pendingLiveReleases.delete(note);
      this.liveHeldNotes.delete(note);
      synth?.triggerAttackRelease(note, 0.12, Tone.now(), velocity, 'tap');
      return;
    }

    if (!this.liveHeldNotes.has(note)) return;
    synth?.triggerAttack(note, Tone.now(), velocity);
  }

  triggerLiveMelodyRelease(note: string): void {
    const synth = this.synths.get('melody');
    if (!this.initialized || !synth) {
      if (this.liveHeldNotes.has(note)) {
        this.pendingLiveReleases.add(note);
      }
      this.liveHeldNotes.delete(note);
      return;
    }
    this.liveHeldNotes.delete(note);
    this.pendingLiveReleases.delete(note);
    synth.triggerRelease(note, Tone.now());
  }

  releaseAllLiveMelody(): void {
    this.liveHeldNotes.clear();
    this.pendingLiveReleases.clear();
    this.synths.get('melody')?.releaseAll(Tone.now(), true);
  }

  async auditionNote(track: SynthTrackId, midi: number, velocity = 0.72): Promise<void> {
    await this.ensureInitialized();
    const state = useLabStore.getState();
    const synth = this.synths.get(track);
    synth?.restore();
    this.fxEngine?.restore();
    this.syncMix(state.mix, state.masterMix);
    synth?.endPreview();
    synth?.triggerAttackRelease(midi, 0.22, Tone.now(), velocity, 'preview');
  }

  async previewChord(slotId: string): Promise<void> {
    await this.ensureInitialized();
    const state = useLabStore.getState();
    this.synths.get('chords')?.restore();
    this.synths.get('bass')?.restore();
    this.fxEngine?.restore();
    this.syncMix(state.mix, state.masterMix);
    const resolved = resolveProgression(state.slots, state.voiceLeading);
    const slotIndex = resolved.findIndex((c) => c.slotId === slotId);
    if (slotIndex === -1) return;

    const chord = { ...resolved[slotIndex], muted: false };
    const events = humanizeChord(chord, slotIndex, state.bpm, state.humanize);
    const now = Tone.now() + 0.015;
    this.synths.get('chords')?.endPreview(now);
    this.synths.get('bass')?.endPreview(now);

    for (const ev of events) {
      const dur = Math.min(ev.durationSec, 1.35);
      const t = now + ev.offsetSec;
      this.synths
        .get(ev.track)
        ?.triggerAttackRelease(ev.note, dur, t, ev.velocity, 'preview');
    }
  }

  async auditionSynth(track: SynthTrackId): Promise<void> {
    await this.ensureInitialized();
    const state = useLabStore.getState();
    const synth = this.synths.get(track);
    if (!synth) return;

    synth.restore();
    synth.setPatch(state.synths[track], state.bpm);
    this.fxEngine?.restore();
    this.syncMix(state.mix, state.masterMix);

    const resolved = resolveProgression(state.slots, state.voiceLeading);
    const selected =
      resolved.find((c) => c.slotId === state.selectedSlotId) ?? resolved[0];
    const now = Tone.now() + 0.015;
    synth.endPreview(now);

    if (track === 'chords') {
      const notes = selected?.voicingNotes ?? ['F3', 'A3', 'C4', 'E4'];
      notes.forEach((note, idx) => {
        synth.triggerAttackRelease(note, 1.1, now + idx * 0.022, 0.78, 'preview');
      });
    } else if (track === 'bass') {
      const bassNote = selected?.bassNote ?? 'F2';
      synth.triggerAttackRelease(bassNote, 0.9, now, 0.85, 'preview');
    } else {
      const figure = (selected?.voicingNotes.slice(0, 3) ?? ['C5', 'E5', 'G5']).map(
        (n) => (/\d$/.test(n) ? n.replace(/\d+$/, (d) => String(Math.min(6, Number(d) + 1))) : n),
      );
      figure.forEach((note, idx) => {
        synth.triggerAttackRelease(note, 0.28, now + idx * 0.16, 0.78, 'preview');
      });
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

  getBusLevel(bus: FxBusId): number {
    if (!this.initialized) return 0;
    const meter = this.meters.get(bus);
    if (!meter) return 0;
    const val = meter.getValue();
    if (Array.isArray(val)) {
      const peak = Math.max(...val.map((v) => (Number.isFinite(v) ? v : 0)));
      return clamp(peak, 0, 1);
    }
    return Number.isFinite(val) ? clamp(val, 0, 1) : 0;
  }

  getFxTelemetry(bus: FxBusId, id: string): number {
    if (!this.initialized) return 0;
    return this.fxEngine?.getTelemetry(bus, id) ?? 0;
  }

  getFxStereoTelemetry(bus: FxBusId, id: string): FxStereoTelemetry | null {
    if (!this.initialized) return null;
    return this.fxEngine?.getStereoTelemetry(bus, id) ?? null;
  }

  getSynthVoiceCount(track: SynthTrackId): number {
    return this.synths.get(track)?.getActiveVoiceCount() ?? 0;
  }

  getSynthTrackedCount(track: SynthTrackId): number {
    return this.synths.get(track)?.getTrackedVoiceCount() ?? 0;
  }

  dispose(): void {
    this.releaseAllLiveMelody();
    this.stop();
    this.kitGeneration++;
    for (const synth of this.synths.values()) {
      synth.dispose();
    }
    this.synths.clear();
    this.kit?.dispose();
    this.kit = undefined;
    this.buses.clear();
    for (const fader of this.faders.values()) fader.dispose();
    this.faders.clear();
    for (const panner of this.panners.values()) panner.dispose();
    this.panners.clear();
    for (const meter of this.meters.values()) meter.dispose();
    this.meters.clear();
    this.fxEngine?.dispose();
    this.fxEngine = null;
    this.masterGain?.dispose();
    this.masterGain = null;
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;

    if (this.transportEventId !== null) {
      Tone.getTransport().clear(this.transportEventId);
      this.transportEventId = null;
    }

    this.crackleLoop?.dispose();
    this.crackleLoop = null;
    this.limiter?.dispose();
    this.peakGuard?.dispose();
    this.peakGuard = null;
    this.analyser?.dispose();
    this.vinylNoise?.dispose();
    this.vinylBandpass?.dispose();
    this.vinylGain?.dispose();
    this.crackleNoise?.dispose();
    this.crackleHp?.dispose();
    this.crackleGain?.dispose();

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
