import * as Tone from 'tone';
import type { SynthTrackId } from '../types/fx';
import {
  TRACK_MAX_VOICES,
  type LfoShape,
  type SynthFilterType,
  type SynthPatch,
} from '../types/synth';
import { clamp, makeTanhCurve, safeDisconnect, setGainAt } from './fx/dspUtils';
import {
  computeModOffsets,
  getCachedNoiseBuffer,
  lfoRateToHz,
  midiToFreq,
  noteToMidi,
  resolveMacros,
  type EffectiveSynthParams,
} from './synthMath';
import {
  STRING_MODELS,
  getStringBuffer,
  missingStringBuffers,
  pluckBrightness,
  stringRoot,
  warmStrings,
} from './pluckedString';
import { getCachedPeriodicWave } from './wavetables';

interface RawContextLike {
  readonly sampleRate?: number;
  createGain?: () => GainNode;
  createOscillator?: () => OscillatorNode;
  createBiquadFilter?: () => BiquadFilterNode;
  createStereoPanner?: () => StereoPannerNode;
  createWaveShaper?: () => WaveShaperNode;
  createBufferSource?: () => AudioBufferSourceNode;
  createConstantSource?: () => ConstantSourceNode;
  createBuffer?: (ch: number, len: number, sr: number) => AudioBuffer;
  createPeriodicWave?: (
    real: Float32Array,
    imag: Float32Array,
    constraints?: PeriodicWaveConstraints,
  ) => PeriodicWave;
}

/** Pitch curve of one note, in semitones, stretched over its duration. */
export interface VoiceBend {
  readonly curve: Float32Array<ArrayBuffer>;
  readonly durationSec: number;
}

interface ActiveVoice {
  midi: number;
  readonly startedAt: number;
  releasing: boolean;
  scheduledReleaseAt: number | null;
  disposed: boolean;
  releaseTimer: ReturnType<typeof setTimeout> | null;
  readonly ampGain: GainNode;
  readonly holdEnvelope: (time: number) => void;
  preview: boolean;
  readonly releaseSec: number;
  readonly pitchTargets: Array<OscillatorNode & { dataset?: Record<string, string> }>;
  readonly strings: readonly { source: AudioBufferSourceNode; transpose: number }[];
  readonly biquadTargets: BiquadFilterNode[];
  readonly baseCutoffHz: number;
  readonly baseBiquadFreq: (midi: number) => {
    cutoff: number;
    peak: number;
    sustain: number;
  };
  readonly retriggerEnvs: (time: number) => void;
  readonly dispose: () => void;
}

const OUTPUT_TRIMS: Record<SynthTrackId, number> = {
  chords: 0.24,
  melody: 0.38,
  bass: 0.42,
};

function holdAt(param: AudioParam, time: number) {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(time);
  } else {
    const value = param.value;
    param.cancelScheduledValues(time);
    param.setValueAtTime(value, time);
  }
}

function mapFilterType(type: SynthFilterType): BiquadFilterType {
  switch (type) {
    case 'highpass':
      return 'highpass';
    case 'bandpass':
      return 'bandpass';
    case 'lowpass12':
    case 'lowpass24':
    default:
      return 'lowpass';
  }
}

function mapLfoOscType(shape: LfoShape): OscillatorType {
  switch (shape) {
    case 'triangle':
      return 'triangle';
    case 'ramp':
      return 'sawtooth';
    case 'random':
      return 'square';
    case 'sine':
    default:
      return 'sine';
  }
}

export class ModularPolySynth {
  private readonly track: SynthTrackId;
  private patch: SynthPatch;
  private bpm: number;

  private readonly ctx: RawContextLike;
  private readonly voiceSum: GainNode | null;
  private readonly preGain: Tone.Gain;
  private readonly chorus: Tone.Chorus;
  private readonly outGain: Tone.Gain;

  private activeVoices: ActiveVoice[] = [];
  private trackedVoices = new Set<ActiveVoice>();
  private awake = false;
  private sleepTimer: ReturnType<typeof setTimeout> | undefined;
  private monoStack: Array<{ key: string; midi: number; velocity: number }> = [];
  private lastMonoMidi: number | null = null;
  private silenced = false;
  private disposed = false;
  private dying: ActiveVoice[] = [];
  private dyingTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    track: SynthTrackId,
    initialPatch: SynthPatch,
    private readonly destination: Tone.Gain,
    initialBpm = 82,
  ) {
    this.track = track;
    this.patch = initialPatch;
    this.bpm = initialBpm;

    const toneCtx = Tone.getContext() as unknown as RawContextLike & {
      rawContext?: RawContextLike;
    };
    this.ctx =
      typeof toneCtx?.createGain === 'function'
        ? toneCtx
        : (toneCtx?.rawContext ?? {});

    this.voiceSum =
      typeof this.ctx.createGain === 'function' ? this.ctx.createGain() : null;
    if (this.voiceSum) {
      this.voiceSum.gain.value = 1;
    }

    const eff = resolveMacros(initialPatch);
    this.preGain = new Tone.Gain(1);
    this.chorus = new Tone.Chorus({
      frequency: 1.15,
      delayTime: 3.4,
      depth: 0.42,
      spread: 180,
      wet: clamp(eff.stereoWidth * 0.55, 0, 0.55),
    }).start();
    this.outGain = new Tone.Gain(OUTPUT_TRIMS[track]);

    if (this.voiceSum) {
      Tone.connect(
        this.voiceSum as unknown as Tone.ToneAudioNode,
        this.preGain,
      );
    }
    this.preGain.chain(this.chorus, this.outGain);
    this.warm();
  }

  private warm(): void {
    const { oscA, oscB } = this.patch;
    warmStrings(
      this.ctx,
      this.patch,
      () => !this.disposed && this.patch.oscA === oscA && this.patch.oscB === oscB,
    );
  }

  /** Returns a lister of the string buffers a note still needs, or null without strings. */
  planStrings() {
    const { patch, ctx } = this;
    const eff = resolveMacros(patch);
    const oscs = [
      { cfg: patch.oscA, wtPos: eff.oscAWtPos, level: patch.oscA.level },
      { cfg: patch.oscB, wtPos: eff.oscBWtPos, level: eff.oscBLevel },
    ].filter(
      ({ cfg, level }) =>
        cfg.enabled && level > 0.001 && STRING_MODELS[cfg.wavetable],
    );
    if (
      !oscs.length ||
      typeof ctx.createBuffer !== 'function' ||
      typeof ctx.createBufferSource !== 'function'
    )
      return null;
    // A random route picks its brightness at the attack, so its whole range has to be ready.
    const extremes = patch.modMatrix.some(
      (r) => r.source === 'random' && r.destination === 'wtPos',
    )
      ? [-1, 1]
      : [0];
    return (midi: number, noteVelocity: number) => {
      const velocity = clamp(noteVelocity, 0.05, 1);
      const offsets = extremes.map(
        (random) =>
          computeModOffsets(patch.modMatrix, {
            velocity,
            keytrack: clamp((midi - 60) / 36, -1, 1),
            random,
          }).wtPos,
      );
      return oscs.flatMap(({ cfg, wtPos }) =>
        missingStringBuffers(
          ctx,
          cfg.wavetable,
          midi + cfg.octave * 12 + cfg.semitone,
          pluckBrightness(wtPos + Math.min(...offsets), velocity),
          pluckBrightness(wtPos + Math.max(...offsets), velocity),
        ),
      );
    };
  }

  getPatch(): SynthPatch {
    return this.patch;
  }

  setPatch(nextPatch: SynthPatch, bpm = this.bpm): void {
    if (this.disposed) return;
    if (nextPatch === this.patch) {
      this.bpm = bpm;
      return;
    }
    const prevMode = this.patch.voicing.mode;
    const newSound = nextPatch.oscA !== this.patch.oscA || nextPatch.oscB !== this.patch.oscB;
    this.patch = nextPatch;
    if (newSound) this.warm();
    this.bpm = bpm;

    const eff = resolveMacros(nextPatch);
    if (this.chorus.wet && typeof this.chorus.wet.rampTo === 'function') {
      this.chorus.wet.rampTo(clamp(eff.stereoWidth * 0.55, 0, 0.55), 0.05);
    }

    const now = Tone.now();
    const targetFilterType = mapFilterType(nextPatch.filter.type);
    const targetCutoff = clamp(eff.cutoffHz, 40, 18000);
    const targetQ = clamp(eff.resonance, 0.3, 18);
    for (const voice of this.activeVoices) {
      if (voice.disposed) continue;
      const kt = clamp((voice.midi - 60) / 36, -1, 1);
      const trackedCutoff = clamp(
        targetCutoff * Math.pow(2, kt * nextPatch.filter.keytrack),
        40,
        18000,
      );
      voice.biquadTargets.forEach((biquad, idx) => {
        biquad.type = idx === 0 ? targetFilterType : 'lowpass';
        const qVal = idx === 0 ? targetQ : Math.max(0.7, targetQ * 0.65);
        const curQ = Number.isFinite(biquad.Q.value) && biquad.Q.value > 0
          ? clamp(biquad.Q.value, 0.3, 18)
          : qVal;
        biquad.Q.cancelScheduledValues(now);
        biquad.Q.setValueAtTime(curQ, now);
        biquad.Q.linearRampToValueAtTime(qVal, now + 0.04);
        const curFreq = Number.isFinite(biquad.frequency.value) && biquad.frequency.value > 0
          ? clamp(biquad.frequency.value, 40, 18000)
          : trackedCutoff;
        biquad.frequency.cancelScheduledValues(now);
        biquad.frequency.setValueAtTime(curFreq, now);
        biquad.frequency.linearRampToValueAtTime(trackedCutoff, now + 0.04);
      });
    }

    if (prevMode !== nextPatch.voicing.mode) {
      this.monoStack = [];
    }

    const cap = nextPatch.voicing.mode === 'mono' ? 1 : clamp(
      nextPatch.voicing.maxVoices,
      1,
      TRACK_MAX_VOICES[this.track],
    );
    while (this.activeVoices.length > cap) {
      this.stealOldestVoice(now);
    }
  }

  triggerAttack(
    note: string | number,
    time = Tone.now(),
    velocity = 0.78,
    scheduled = false,
    bend: VoiceBend | null = null,
  ): void {
    if (this.disposed || this.silenced) return;
    if (!this.voiceSum || typeof this.ctx.createOscillator !== 'function') {
      return;
    }

    const t = Math.max(this.audioTime(), time);
    const midi = noteToMidi(note);
    const noteKey = String(midi);
    const vel = clamp(velocity, 0.05, 1);

    if (!scheduled && this.patch.voicing.mode === 'mono') {
      this.monoStack = this.monoStack.filter((item) => item.key !== noteKey);
      this.monoStack.push({ key: noteKey, midi, velocity: vel });

      const activeMono = this.activeVoices.find((v) => !v.releasing && !v.disposed);
      if (activeMono) {
        this.glideVoice(activeMono, midi, t);
        if (!this.patch.voicing.legato) {
          activeMono.retriggerEnvs(t);
        }
        this.lastMonoMidi = midi;
        return;
      }
    }

    const cap = this.patch.voicing.mode === 'mono' ? 1 : clamp(
      this.patch.voicing.maxVoices,
      1,
      TRACK_MAX_VOICES[this.track],
    );
    while (this.activeVoices.length >= cap) {
      this.stealOldestVoice(t);
    }

    const voice = this.spawnVoice(midi, vel, t, bend);
    if (voice) {
      this.activeVoices.push(voice);
      this.trackedVoices.add(voice);
      this.wake();
      this.lastMonoMidi = midi;
    }
  }

  triggerRelease(note: string | number, time = Tone.now()): void {
    if (this.disposed) return;
    const t = Math.max(this.audioTime(), time);
    const midi = noteToMidi(note);
    const noteKey = String(midi);

    if (this.patch.voicing.mode === 'mono') {
      this.monoStack = this.monoStack.filter((item) => item.key !== noteKey);
      if (this.monoStack.length > 0) {
        const fallbackNote = this.monoStack[this.monoStack.length - 1];
        const activeMono = this.activeVoices.find((v) => !v.releasing && !v.disposed);
        if (activeMono) {
          this.glideVoice(activeMono, fallbackNote.midi, t);
          if (!this.patch.voicing.legato) {
            activeMono.retriggerEnvs(t);
          }
          this.lastMonoMidi = fallbackNote.midi;
          return;
        }
      }
    }

    for (let i = this.activeVoices.length - 1; i >= 0; i--) {
      const voice = this.activeVoices[i];
      if (voice.midi === midi && !voice.releasing) {
        // On cold start, keydown and keyup can arrive in the same audio quantum.
        this.releaseVoice(voice, Math.max(t, voice.startedAt + 0.04));
        break;
      }
    }
  }

  triggerAttackRelease(
    note: string | number,
    durationSec: number,
    time = Tone.now(),
    velocity = 0.78,
    source: 'sequence' | 'preview' | 'tap' = 'sequence',
    bend: VoiceBend | null = null,
  ): void {
    if (this.disposed || this.silenced) return;
    const t = Math.max(this.audioTime(), time);
    const dur = Math.max(0.02, durationSec);
    this.triggerAttack(note, t, velocity, true, bend);
    const created = this.activeVoices[this.activeVoices.length - 1];
    const midi = noteToMidi(note);
    if (created && created.midi === midi) {
      created.preview = source === 'preview';
      this.releaseVoice(
        created,
        t + dur,
        source === 'tap' ? null : t + dur,
      );
    }
  }

  endPreview(time = Tone.now()): void {
    for (const voice of [...this.activeVoices]) {
      if (voice.preview) this.fadeVoice(voice, time);
    }
  }

  endSequence(time = Tone.now()): void {
    for (const voice of [...this.activeVoices]) {
      if (!voice.preview && voice.scheduledReleaseAt !== null) {
        this.fadeVoice(voice, time);
      }
    }
  }

  releaseAll(time = Tone.now(), liveOnly = false): void {
    this.monoStack = [];
    if (this.disposed) return;
    const t = Math.max(this.audioTime(), time);
    for (const voice of [...this.activeVoices]) {
      if (!voice.releasing) {
        this.releaseVoice(voice, t, null);
      } else if (!liveOnly && voice.scheduledReleaseAt !== null) {
        this.fadeVoice(voice, t);
      }
    }
  }

  silence(now = Tone.now()): void {
    this.silenced = true;
    this.monoStack = [];
    this.lastMonoMidi = null;

    setGainAt(this.preGain, 0, now);
    setGainAt(this.outGain, 0, now);

    this.dying.push(...this.trackedVoices);
    this.activeVoices = [];
    this.trackedVoices.clear();
    // `now` lies ahead of the audio clock: a voice cut before the gains close would click.
    const wait = now - this.audioTime();
    clearTimeout(this.dyingTimer);
    if (wait > 0)
      this.dyingTimer = setTimeout(() => this.disposeDying(), wait * 1000 + 10);
    else this.disposeDying();
  }

  private disposeDying(): void {
    clearTimeout(this.dyingTimer);
    for (const voice of this.dying) voice.dispose();
    this.dying = [];
    if (!this.trackedVoices.size) this.sleepSoon();
  }

  restore(): void {
    if (this.disposed || !this.silenced) return;
    this.silenced = false;
    this.disposeDying();
    const now = Tone.now();
    setGainAt(this.preGain, 1, now);
    setGainAt(this.outGain, OUTPUT_TRIMS[this.track], now);
  }

  getActiveVoiceCount(): number {
    const now = Tone.now();
    return this.activeVoices.filter(
      (v) =>
        !v.releasing ||
        (v.scheduledReleaseAt !== null && v.scheduledReleaseAt > now),
    ).length;
  }

  getTrackedVoiceCount(): number {
    return this.trackedVoices.size;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.silence(Tone.now());
    this.disposeDying();
    safeDisconnect(this.voiceSum);
    safeDisconnect(this.preGain);
    clearTimeout(this.sleepTimer);
    safeDisconnect(this.chorus);
    safeDisconnect(this.outGain);
    try {
      this.preGain.dispose();
    } catch {
      // ignore
    }
    try {
      this.chorus.dispose();
    } catch {
      // ignore
    }
    try {
      this.outGain.dispose();
    } catch {
      // ignore
    }
  }

  private glideVoice(voice: ActiveVoice, nextMidi: number, time: number): void {
    voice.midi = nextMidi;
    const glide = clamp(this.patch.voicing.glideSec, 0.004, 0.5);
    for (const osc of voice.pitchTargets) {
      const oct = Number(osc.dataset?.oct ?? 0);
      const semi = Number(osc.dataset?.semi ?? 0);
      const targetFreq = midiToFreq(nextMidi + oct * 12 + semi);
      osc.frequency.cancelScheduledValues(time);
      osc.frequency.setValueAtTime(osc.frequency.value || targetFreq, time);
      osc.frequency.linearRampToValueAtTime(targetFreq, time + glide);
    }
    for (const { source, transpose } of voice.strings) {
      const rate = source.playbackRate;
      rate.cancelScheduledValues(time);
      rate.setValueAtTime(rate.value, time);
      rate.linearRampToValueAtTime(
        2 ** ((nextMidi + transpose) / 12),
        time + glide,
      );
    }
    const { cutoff } = voice.baseBiquadFreq(nextMidi);
    for (const bq of voice.biquadTargets) {
      bq.frequency.cancelScheduledValues(time);
      bq.frequency.linearRampToValueAtTime(cutoff, time + glide);
    }
  }

  private stealOldestVoice(time: number): void {
    if (this.activeVoices.length === 0) return;
    let idx = this.activeVoices.findIndex(
      (v) => v.releasing && (v.scheduledReleaseAt ?? 0) <= time,
    );
    if (idx === -1) idx = this.activeVoices.findIndex((v) => v.releasing);
    if (idx === -1) idx = 0;

    this.fadeVoice(this.activeVoices[idx], time);
  }

  private fadeVoice(victim: ActiveVoice, time: number): void {
    this.activeVoices = this.activeVoices.filter(v => v !== victim);
    victim.releasing = true;
    if (victim.releaseTimer) {
      clearTimeout(victim.releaseTimer);
      victim.releaseTimer = null;
    }
    try {
      if (time <= victim.startedAt) {
        victim.ampGain.gain.cancelScheduledValues(time);
        victim.ampGain.gain.setValueAtTime(0, time);
      } else {
        holdAt(victim.ampGain.gain, time);
      }
      victim.ampGain.gain.linearRampToValueAtTime(0, time + 0.008);
    } catch {
      // ignore mock issues
    }
    this.disposeAfter(victim, time + 0.025);
  }

  private audioTime(): number {
    // Tone.now() includes scheduler lookahead; cleanup runs on the render clock.
    return Tone.getContext().rawContext?.currentTime ?? Tone.now();
  }

  /** An instrument at rest is unplugged, because its chorus costs CPU even in silence. */
  private wake(): void {
    clearTimeout(this.sleepTimer);
    if (this.awake) return;
    this.awake = true;
    this.outGain.connect(this.destination);
  }

  private sleepSoon(): void {
    clearTimeout(this.sleepTimer);
    this.sleepTimer = setTimeout(() => {
      if (this.disposed || !this.awake || this.trackedVoices.size || this.dying.length)
        return;
      this.awake = false;
      safeDisconnect(this.outGain);
    }, 400);
  }

  private disposeAfter(voice: ActiveVoice, deadline: number): void {
    // Browser timers advance even while the audio clock is starting or suspended.
    const clock = Tone.getContext().rawContext;
    const cleanup = () => {
      if (voice.disposed) return;
      const remaining = deadline - (clock?.currentTime ?? deadline);
      if (remaining > 0) {
        voice.releaseTimer = setTimeout(cleanup, Math.max(20, remaining * 1000));
        return;
      }
      this.activeVoices = this.activeVoices.filter(v => v !== voice);
      this.trackedVoices.delete(voice);
      voice.dispose();
      if (!this.trackedVoices.size) this.sleepSoon();
    };
    voice.releaseTimer = setTimeout(cleanup, Math.max(12, (deadline - this.audioTime()) * 1000));
  }

  private releaseVoice(
    voice: ActiveVoice,
    time: number,
    scheduledUntil: number | null = null,
  ): void {
    if (voice.disposed || voice.releasing) return;
    voice.releasing = true;
    voice.scheduledReleaseAt = scheduledUntil;

    const rel = clamp(voice.releaseSec, 0.015, 6);
    try {
      // Preserve the actual ADSR level at note-off, including mid-attack taps.
      voice.holdEnvelope(time);
      voice.ampGain.gain.exponentialRampToValueAtTime(0.0001, time + rel);
      voice.ampGain.gain.setValueAtTime(0, time + rel + 0.005);
    } catch {
      // ignore mock issues
    }

    if (voice.releaseTimer) {
      clearTimeout(voice.releaseTimer);
    }
    this.disposeAfter(voice, time + rel + 0.06);
  }

  private spawnVoice(
    midi: number,
    velocity: number,
    startTime: number,
    bend: VoiceBend | null,
  ): ActiveVoice | null {
    const ctx = this.ctx;
    if (!this.voiceSum || typeof ctx.createGain !== 'function') return null;

    const patch = this.patch;
    const eff: EffectiveSynthParams = resolveMacros(patch);

    const drift = eff.analogDrift;
    const driftPitchCents =
      drift > 0 ? (Math.random() * 2 - 1) * (3 + drift * 9) : 0;
    const driftCutoffOct =
      drift > 0 ? (Math.random() * 2 - 1) * (drift * 0.25) : 0;
    const voiceRand = Math.random() * 2 - 1;
    const keytrackNorm = clamp((midi - 60) / 36, -1, 1);

    const staticMods = computeModOffsets(patch.modMatrix, {
      velocity,
      keytrack: keytrackNorm,
      random: voiceRand,
    });

    const nodesToDisconnect: Array<{ disconnect: () => void }> = [];
    const sourcesToStop: Array<{ stop: (when?: number) => void }> = [];
    const trackNode = <T extends { disconnect: () => void }>(n: T): T => {
      nodesToDisconnect.push(n);
      return n;
    };

    const filterBus = trackNode(ctx.createGain());
    const bypassBus = trackNode(ctx.createGain());
    const ampGain = trackNode(ctx.createGain());
    ampGain.gain.value = 0.0001;
    const tremGain = trackNode(ctx.createGain());
    ampGain.gain.setValueAtTime(0.0001, startTime);
    tremGain.gain.setValueAtTime(1, startTime);

    const panNode =
      typeof ctx.createStereoPanner === 'function'
        ? trackNode(ctx.createStereoPanner())
        : null;
    if (panNode) {
      panNode.pan.setValueAtTime(clamp(staticMods.pan, -1, 1), startTime);
    }

    // Filter chain
    const driveAmount = eff.filterDrive;
    const driveShaper =
      driveAmount > 0.02 && typeof ctx.createWaveShaper === 'function'
        ? trackNode(ctx.createWaveShaper())
        : null;
    if (driveShaper) {
      // WaveShaper clamps its input at +/-1 even with very little drive.
      const sourcePeak = (patch.oscA.enabled ? patch.oscA.level : 0) +
        (patch.oscB.enabled ? eff.oscBLevel : 0) +
        (patch.sub.enabled ? eff.subLevel : 0) +
        (patch.noise.enabled ? eff.noiseLevel * 0.55 : 0);
      filterBus.gain.value = 1 / Math.max(1, sourcePeak);
      driveShaper.curve = makeTanhCurve(
        driveAmount * 0.85,
        0.12,
      ) as Float32Array<ArrayBuffer>;
    }

    const makeBiquad =
      typeof ctx.createBiquadFilter === 'function'
        ? ctx.createBiquadFilter.bind(ctx)
        : null;
    const biquad1 = makeBiquad ? trackNode(makeBiquad()) : null;
    const biquad2 =
      makeBiquad && patch.filter.type === 'lowpass24'
        ? trackNode(makeBiquad())
        : null;

    const filterType = mapFilterType(patch.filter.type);
    const qVal = clamp(eff.resonance, 0.3, 18);

    const env2CutoffRoutes = patch.modMatrix.filter(
      (r) => r.source === 'env2' && r.destination === 'cutoff',
    );
    const env2CutoffSum = env2CutoffRoutes.reduce(
      (acc, r) => acc + clamp(r.amount, -1, 1),
      0,
    );

    const baseBiquadFreq = (noteMidi: number) => {
      const kt = clamp((noteMidi - 60) / 36, -1, 1);
      const cutoff = clamp(
        eff.cutoffHz *
          Math.pow(
            2,
            driftCutoffOct +
              kt * patch.filter.keytrack +
              (velocity - 0.5) * patch.voicing.velocityToCutoff * 1.6 +
              staticMods.cutoffOctaves,
          ),
        40,
        18000,
      );
      const envMult = Math.pow(2, clamp(env2CutoffSum * 3.5, -4, 4));
      const peak = clamp(cutoff * envMult, 40, 18000);
      const sustain = clamp(
        cutoff + (peak - cutoff) * patch.env2.sustain,
        40,
        18000,
      );
      return { cutoff, peak, sustain };
    };

    const initFreq = baseBiquadFreq(midi);
    const biquadTargets: BiquadFilterNode[] = [];
    if (biquad1) {
      biquad1.type = filterType;
      biquad1.Q.setValueAtTime(qVal, startTime);
      biquad1.frequency.setValueAtTime(initFreq.cutoff, startTime);
      biquadTargets.push(biquad1);
    }
    if (biquad2) {
      biquad2.type = 'lowpass';
      biquad2.Q.setValueAtTime(Math.max(0.7, qVal * 0.65), startTime);
      biquad2.frequency.setValueAtTime(initFreq.cutoff, startTime);
      biquadTargets.push(biquad2);
    }

    // Wire filterBus -> driveShaper -> biquad1 -> biquad2 -> ampGain
    let head: AudioNode = filterBus;
    if (driveShaper) {
      head.connect(driveShaper);
      head = driveShaper;
    }
    if (biquad1) {
      head.connect(biquad1);
      head = biquad1;
    }
    if (biquad2) {
      head.connect(biquad2);
      head = biquad2;
    }
    head.connect(ampGain);
    bypassBus.connect(ampGain);

    ampGain.connect(tremGain);
    if (panNode) {
      tremGain.connect(panNode);
      panNode.connect(this.voiceSum);
    } else {
      tremGain.connect(this.voiceSum);
    }

    const bender =
      bend && typeof ctx.createConstantSource === 'function'
        ? trackNode(ctx.createConstantSource())
        : null;
    if (bender && bend) {
      // Detune inputs add up, so one source bends every oscillator of the voice
      // without touching its own tuning, drift or pitch LFO.
      const cents = bend.curve.map((semitones) => semitones * 100);
      bender.offset.value = cents[0];
      bender.offset.setValueCurveAtTime(cents, startTime, bend.durationSec);
      bender.start();
      sourcesToStop.push(bender);
    }

    const pitchTargets: Array<OscillatorNode & { dataset?: Record<string, string> }> = [];
    const strings: { source: AudioBufferSourceNode; transpose: number }[] = [];
    const detuneTargets: AudioParam[] = [];
    const spawnOsc = (
      cfg: SynthPatch['oscA'],
      effectiveWtPos: number,
      effectiveWarp: number,
      effectiveLevel: number,
      toFilter: boolean,
      fmRatio: number,
    ) => {
      if (!cfg.enabled || effectiveLevel <= 0.001) return;
      const output = trackNode(ctx.createGain!());
      output.gain.setValueAtTime(effectiveLevel, startTime);
      output.connect(toFilter ? filterBus : bypassBus);
      const cents = cfg.fineCents + driftPitchCents + staticMods.finePitchCents;

      const pluckMidi = midi + cfg.octave * 12 + cfg.semitone;
      const pluck =
        typeof ctx.createBufferSource === 'function'
          ? getStringBuffer(
              ctx,
              cfg.wavetable,
              pluckMidi,
              pluckBrightness(effectiveWtPos + staticMods.wtPos, velocity),
            )
          : null;
      if (pluck) {
        const source = trackNode(ctx.createBufferSource!());
        source.buffer = pluck;
        const transpose = pluckMidi - stringRoot(pluckMidi) - midi;
        source.playbackRate.setValueAtTime(2 ** ((midi + transpose) / 12), startTime);
        // Safari has no detune on buffer sources: strings stay in tune there, without bends.
        if (source.detune) {
          source.detune.setValueAtTime(cents, startTime);
          bender?.connect(source.detune);
          detuneTargets.push(source.detune);
        }
        output.gain.setValueAtTime(
          effectiveLevel * STRING_MODELS[cfg.wavetable]!.gain,
          startTime,
        );
        source.connect(output);
        source.start(startTime);
        sourcesToStop.push(source);
        strings.push({ source, transpose });
        return;
      }

      const osc = trackNode(
        ctx.createOscillator!(),
      ) as OscillatorNode & { dataset?: Record<string, string> };
      osc.dataset = { oct: String(cfg.octave), semi: String(cfg.semitone) };

      const targetMidi = midi + cfg.octave * 12 + cfg.semitone;
      const targetFreq = midiToFreq(targetMidi);
      const startFreq =
        patch.voicing.glideSec > 0.002 &&
        this.lastMonoMidi !== null &&
        patch.voicing.mode === 'mono'
          ? midiToFreq(this.lastMonoMidi + cfg.octave * 12 + cfg.semitone)
          : targetFreq;

      const wave = getCachedPeriodicWave(
        ctx,
        cfg.wavetable,
        clamp(effectiveWtPos + staticMods.wtPos, 0, 1),
        cfg.warpMode,
        clamp(effectiveWarp + staticMods.warp, 0, 1),
      );
      if (wave) {
        osc.setPeriodicWave(wave);
      } else {
        osc.type = 'triangle';
      }

      osc.frequency.setValueAtTime(startFreq, startTime);
      if (startFreq !== targetFreq) {
        osc.frequency.linearRampToValueAtTime(
          targetFreq,
          startTime + patch.voicing.glideSec,
        );
      }
      osc.detune.setValueAtTime(cents, startTime);

      if (cfg.warpMode === 'fm' && effectiveWarp > 0.01) {
        const modOsc = trackNode(ctx.createOscillator!());
        const fmGain = trackNode(ctx.createGain!());
        modOsc.type = 'sine';
        modOsc.frequency.setValueAtTime(targetFreq * fmRatio, startTime);
        fmGain.gain.setValueAtTime(
          targetFreq * clamp(effectiveWarp + staticMods.warp, 0, 1) * 1.45,
          startTime,
        );
        bender?.connect(modOsc.detune);
        modOsc.connect(fmGain);
        fmGain.connect(osc.frequency);
        modOsc.start(startTime);
        sourcesToStop.push(modOsc);
      }

      osc.connect(output);
      bender?.connect(osc.detune);
      osc.start(startTime);
      sourcesToStop.push(osc);
      pitchTargets.push(osc);
      detuneTargets.push(osc.detune);
    };

    spawnOsc(
      patch.oscA,
      eff.oscAWtPos,
      eff.oscAWarp,
      patch.oscA.level,
      patch.filter.routing.a,
      2,
    );
    spawnOsc(
      patch.oscB,
      eff.oscBWtPos,
      eff.oscBWarp,
      eff.oscBLevel,
      patch.filter.routing.b,
      3,
    );

    if (patch.sub.enabled && eff.subLevel > 0.001) {
      const subOsc = trackNode(
        ctx.createOscillator!(),
      ) as OscillatorNode & { dataset?: Record<string, string> };
      subOsc.dataset = { oct: String(patch.sub.octave), semi: '0' };
      subOsc.type = patch.sub.shape;
      subOsc.frequency.setValueAtTime(
        midiToFreq(midi + patch.sub.octave * 12),
        startTime,
      );
      const subGain = trackNode(ctx.createGain!());
      subGain.gain.setValueAtTime(eff.subLevel, startTime);
      subOsc.connect(subGain);
      subGain.connect(patch.filter.routing.sub ? filterBus : bypassBus);
      bender?.connect(subOsc.detune);
      subOsc.start(startTime);
      sourcesToStop.push(subOsc);
      pitchTargets.push(subOsc);
      detuneTargets.push(subOsc.detune);
    }

    if (
      patch.noise.enabled &&
      eff.noiseLevel > 0.001 &&
      typeof ctx.createBufferSource === 'function'
    ) {
      const buf = getCachedNoiseBuffer(ctx, patch.noise.type);
      if (buf) {
        const src = trackNode(ctx.createBufferSource());
        src.buffer = buf;
        const isLoop = patch.noise.mode === 'loop';
        src.loop = isLoop;
        const offset =
          isLoop && patch.randomPhase ? Math.random() * 1.5 : 0;
        const noiseGain = trackNode(ctx.createGain!());
        noiseGain.gain.setValueAtTime(eff.noiseLevel * 0.55, startTime);
        src.connect(noiseGain);
        noiseGain.connect(patch.filter.routing.noise ? filterBus : bypassBus);
        src.start(startTime, offset);
        sourcesToStop.push(src);
      }
    }

    // Amp & Mod envelopes
    const peakAmp = clamp(velocity * (1 + staticMods.level * 0.5) * 0.85, 0.04, 1.15);
    const sustainAmp = Math.max(0.0001, peakAmp * clamp(patch.env1.sustain, 0, 1));
    const ampAtk = clamp(eff.env1Attack, 0.002, 4);
    const ampDec = clamp(patch.env1.decaySec, 0.01, 6);
    const modAtk = clamp(patch.env2.attackSec, 0.002, 4);
    const modDec = clamp(eff.env2Decay, 0.01, 6);

    let attackStart = startTime;
    const holdEnvelope = (time: number) => {
      const elapsed = Math.max(0, time - attackStart);
      const param = ampGain.gain;
      param.cancelScheduledValues(time);
      // A future release needs an explicit anchor: otherwise the exponential
      // ramp starts at the end of decay and silently eats the sustain phase.
      if (elapsed <= ampAtk) {
        const level = 0.0001 + (peakAmp - 0.0001) * elapsed / ampAtk;
        param.linearRampToValueAtTime(level, time);
      } else if (elapsed <= ampAtk + ampDec) {
        const progress = (elapsed - ampAtk) / ampDec;
        param.exponentialRampToValueAtTime(peakAmp * (sustainAmp / peakAmp) ** progress, time);
      } else {
        param.setValueAtTime(sustainAmp, time);
      }
    };

    const scheduleEnvelopes = (t: number) => {
      attackStart = t;
      ampGain.gain.cancelScheduledValues(t);
      ampGain.gain.setValueAtTime(0.0001, t);
      ampGain.gain.linearRampToValueAtTime(peakAmp, t + ampAtk);
      ampGain.gain.exponentialRampToValueAtTime(sustainAmp, t + ampAtk + ampDec);

      if (Math.abs(env2CutoffSum) > 0.005) {
        const freq = baseBiquadFreq(midi);
        for (const bq of biquadTargets) {
          bq.frequency.cancelScheduledValues(t);
          bq.frequency.setValueAtTime(freq.cutoff, t);
          bq.frequency.linearRampToValueAtTime(freq.peak, t + modAtk);
          bq.frequency.exponentialRampToValueAtTime(
            Math.max(40, freq.sustain),
            t + modAtk + modDec,
          );
        }
      }
    };

    scheduleEnvelopes(startTime);

    // LFO 1 / LFO 2 allocations (strictly on-demand when referenced)
    const attachLfo = (srcName: 'lfo1' | 'lfo2') => {
      const routes = patch.modMatrix.filter((r) => r.source === srcName);
      if (routes.length === 0) return;

      const cfg = srcName === 'lfo1' ? patch.lfo1 : patch.lfo2;
      const lfoOsc = trackNode(ctx.createOscillator!());
      lfoOsc.type = mapLfoOscType(cfg.shape);
      lfoOsc.frequency.setValueAtTime(
        lfoRateToHz(
          cfg,
          this.bpm,
          srcName === 'lfo1' ? eff.lfo1Rate : cfg.rateHz,
        ),
        startTime,
      );

      const riseGain = trackNode(ctx.createGain!());
      if (cfg.riseSec > 0.01 && cfg.mode !== 'free') {
        riseGain.gain.setValueAtTime(0.0001, startTime);
        riseGain.gain.linearRampToValueAtTime(1, startTime + cfg.riseSec);
      } else {
        riseGain.gain.setValueAtTime(1, startTime);
      }

      if (cfg.mode === 'env') {
        const hz = lfoRateToHz(cfg, this.bpm);
        const cycle = clamp(1 / hz, 0.08, 4);
        riseGain.gain.linearRampToValueAtTime(
          0.0001,
          startTime + Math.max(cfg.riseSec, 0.02) + cycle,
        );
      }

      lfoOsc.connect(riseGain);
      lfoOsc.start(startTime);
      sourcesToStop.push(lfoOsc);

      for (const route of routes) {
        const scale = trackNode(ctx.createGain!());
        if (route.destination === 'cutoff' && biquadTargets.length > 0) {
          scale.gain.setValueAtTime(
            clamp(route.amount, -1, 1) * initFreq.cutoff * 0.85,
            startTime,
          );
          riseGain.connect(scale);
          for (const bq of biquadTargets) {
            scale.connect(bq.frequency);
          }
        } else if (route.destination === 'finePitch' && detuneTargets.length > 0) {
          scale.gain.setValueAtTime(clamp(route.amount, -1, 1) * 140, startTime);
          riseGain.connect(scale);
          for (const detune of detuneTargets) scale.connect(detune);
        } else if (route.destination === 'pan' && panNode) {
          scale.gain.setValueAtTime(clamp(route.amount, -1, 1), startTime);
          riseGain.connect(scale);
          scale.connect(panNode.pan);
        } else if (route.destination === 'level') {
          scale.gain.setValueAtTime(
            clamp(route.amount, -1, 1) * 0.35,
            startTime,
          );
          riseGain.connect(scale);
          scale.connect(tremGain.gain);
        }
      }
    };

    attachLfo('lfo1');
    attachLfo('lfo2');

    const voice: ActiveVoice = {
      midi,
      startedAt: startTime,
      releasing: false,
      scheduledReleaseAt: null,
      disposed: false,
      releaseTimer: null,
      ampGain,
      holdEnvelope,
      preview: false,
      releaseSec: eff.env1Release,
      pitchTargets,
      strings,
      biquadTargets,
      baseCutoffHz: initFreq.cutoff,
      baseBiquadFreq,
      retriggerEnvs: scheduleEnvelopes,
      dispose: () => {
        if (voice.disposed) return;
        voice.disposed = true;
        if (voice.releaseTimer) {
          clearTimeout(voice.releaseTimer);
          voice.releaseTimer = null;
        }
        for (const src of sourcesToStop) {
          try {
            src.stop();
          } catch {
            // ignore already-stopped sources
          }
        }
        for (const n of nodesToDisconnect) {
          safeDisconnect(n);
        }
      },
    };

    return voice;
  }
}
