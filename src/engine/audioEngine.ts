import * as Tone from 'tone';
import { patternTrack, trackFor, useLabStore } from '../store/useLabStore';
import type { FxBusId, FxStereoTelemetry } from '../types/fx';
import {
  type Channel,
  type MasterMix,
  type Mixer,
  type SerializedLabState,
  type Track,
} from '../types/music';
import {
  automationAt,
  automationTargets,
  fromNormal,
  parseFxKey,
} from './automation';
import { MAX_BEND_DEPTH, bendMode, noteBend } from './bend';
import { DustyKit } from './dustyKit';
import { drumHits } from './drumEngine';
import { clamp, makeSoftClipCurve, setGainAt } from './fx/dspUtils';
import { FxChainEngine } from './fx/fxChainEngine';
import { humanizeChord } from './humanizer';
import {
  compileTimeline,
  findTrack,
  tracksOf,
  type Timeline,
} from './song';
import { ModularPolySynth, type VoiceBend } from './synthEngine';
import type { SynthPatch } from '../types/synth';
import { resolveProgression } from './voiceLeading';

/** Longest wait before Play for strings that are not rendered yet; the rest follows. */
const STRING_WAIT_MS = 1200;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

class AudioEngine {
  private buses = new Map<string, Tone.Gain>();
  private faders = new Map<string, Tone.Gain>();
  private panners = new Map<string, Tone.Panner>();
  private meters = new Map<FxBusId, Tone.Meter>();
  private fxEngine: FxChainEngine | null = null;
  private masterGain: Tone.Gain | null = null;

  private synths = new Map<string, ModularPolySynth>();
  private kits = new Map<string, DustyKit>();
  /** Track that the live keys play, until their notes end. */
  private liveTrack = 'melody';
  private kitGeneration = 0;
  private step = 0;
  private cycle = 0;
  private countIn = 0;
  private tail = -1;
  private timeline: Timeline = { ticks: [], lanes: new Map() };
  /** State the timeline was compiled from. */
  private compiled: (SerializedLabState & { playMode: 'section' | 'song' }) | null = null;
  /** Tick heard last, or -1 when no sequenced note can be sounding. */
  private current = -1;
  /** Grows on every start and stop, so whatever was waiting for an older one gives up. */
  private run = 0;
  private starting = false;
  private fading: Promise<void> | null = null;
  private stringJobs = new Map<string, () => void>();
  private rendering: Promise<void> | null = null;
  private automated = new Map<string, number>();
  private click: Tone.Synth | null = null;
  private bendClock = { time: 0, offset: 0, until: 0 };
  private lastTickTime = 0;
  private liveHeldNotes = new Set<string>();
  private pendingLiveReleases = new Set<string>();

  private syncMix(mix: Mixer, masterMix: MasterMix) {
    const anySolo = Object.values(mix).some((strip) => strip.solo);
    // A pattern plays alone, so the solo of another track must not silence it.
    const state = useLabStore.getState();
    const alone = state.playMode === 'section' && patternTrack(state)?.id;
    for (const [track, fader] of this.faders) {
      const panner = this.panners.get(track);
      const strip = mix[track];
      if (!strip) continue;
      const audible =
        !strip.muted && (!anySolo || strip.solo || alone === track);
      const volume = this.automated.get(`vol:${track}`) ?? strip.volume;
      fader.gain.rampTo(audible ? volume : 0, 0.04);
      panner?.pan.rampTo(this.automated.get(`pan:${track}`) ?? strip.pan, 0.04);
    }
    this.masterGain?.gain.rampTo(
      masterMix.muted
        ? 0
        : (this.automated.get('vol:master') ?? masterMix.volume),
      0.04,
    );
  }

  /** Moves every automated control to its value at the end of the coming sixteenth. */
  private applyAutomation(beat: number, time: number, stepSec: number) {
    const { lanes } = this.timeline;
    const stale = [...this.automated.keys()].some((key) => !lanes.has(key));
    if (stale) this.clearAutomation();
    if (!lanes.size) return;
    const state = useLabStore.getState();
    const anySolo = Object.values(state.mix).some((strip) => strip.solo);
    for (const target of automationTargets(state)) {
      const points = lanes.get(target.key);
      if (!points) continue;
      const value = fromNormal(target, automationAt(points, beat + 0.25));
      // The first value after a start or a jump must not glide from the old position.
      const glide = this.automated.has(target.key) ? stepSec : 0.01;
      this.automated.set(target.key, value);
      const [kind, id] = target.key.split(':');
      if (kind === 'fx') {
        this.automateFx(target.key, value);
      } else if (kind === 'pan') {
        this.panners.get(id)?.pan.rampTo(value, glide, time);
      } else if (target.key === 'vol:master') {
        if (!state.masterMix.muted)
          this.masterGain?.gain.rampTo(value, glide, time);
      } else if (kind === 'vol') {
        const strip = state.mix[id];
        if (!strip.muted && (!anySolo || strip.solo))
          this.faders.get(id)?.gain.rampTo(value, glide, time);
      }
    }
  }

  private automateFx(key: string, value: number | null) {
    const { bus, id, param } = parseFxKey(key);
    // Plugins ramp from "now", which Tone only allows once its clock callback is over.
    queueMicrotask(() => {
      // A lane that ended in the meantime must not leave its value behind.
      if (value === null || this.automated.has(key))
        this.fxEngine?.automate(bus, id, param, value);
    });
  }

  private clearAutomation() {
    if (!this.automated.size) return;
    const keys = [...this.automated.keys()];
    this.automated.clear();
    for (const key of keys) {
      if (key.startsWith('fx:')) this.automateFx(key, null);
    }
    const { mix, masterMix } = useLabStore.getState();
    this.syncMix(mix, masterMix);
  }

  private playClick(time: number, accent: boolean) {
    // Straight to the output, so the click never reaches the FX or the meters.
    this.click ??= new Tone.Synth({
      oscillator: { type: 'triangle' },
      volume: -12,
      envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.01 },
    }).toDestination();
    this.click.triggerAttackRelease(
      accent ? 'C6' : 'G5',
      0.03,
      time,
      accent ? 1 : 0.6,
    );
  }

  /** Jumps to a song position; while stopped it only moves the start marker. */
  seek(beat: number) {
    const cursorBeat = Math.max(0, Math.floor(beat * 4) / 4);
    useLabStore.setState({ cursorBeat });
    const { isPlaying, playMode } = useLabStore.getState();
    if (!isPlaying || playMode !== 'song') return;
    this.jump(cursorBeat * 4);
  }

  private jump(step: number) {
    this.step = Math.min(step, Math.max(0, this.timeline.ticks.length - 1));
    this.tail = -1;
    this.current = -1;
    const now = Tone.now();
    for (const synth of this.synths.values()) synth.endSequence(now);
  }

  /** Loop bounds in sixteenths; a region outside the song counts as none. */
  private loopRegion() {
    const { loop } = useLabStore.getState();
    const { length } = this.timeline.ticks;
    const start = Math.max(0, Math.round(loop.start * 4));
    const end = Math.min(Math.round(loop.end * 4), length);
    return start < end ? { start, end } : { start: 0, end: length };
  }

  /** Rebuilds the timeline on edits, not on the sixteenth-note audio clock. */
  private compile() {
    const state = useLabStore.getState();
    const before = this.timeline.ticks[this.current];
    const old = this.compiled;
    this.timeline = compileTimeline(
      state,
      state.playMode,
      patternTrack(state)?.id ?? 'none',
    );
    this.compiled = state;
    if (!this.initialized) return;
    this.prepareVoices();
    if (state.isPlaying || this.starting) {
      this.queueStrings();
      void this.renderStrings();
    }
    // A change of mode jumps, which already moves the step and ends the notes.
    if (!state.isPlaying || old?.playMode !== state.playMode) return;

    const { ticks } = this.timeline;
    if (this.step >= ticks.length) {
      if (state.playMode === 'song' && !state.loop.enabled) {
        this.step = 0;
        this.tail = 16;
      } else this.step = ticks.length ? this.step % ticks.length : 0;
    }

    if (!before) return;
    const after = ticks[this.current];
    const now = Tone.now();
    for (const track of Object.keys(before.at)) {
      const was = before.at[track];
      const is = after?.at[track];
      // Opening or copying the pattern of a clip leaves what it plays alone.
      if (was.clipId === is?.clipId && was.step === is.step) continue;
      this.kits.get(track)?.stop();
      this.synths.get(track)?.endSequence(now);
    }
  }

  /** Lists the string buffers the timeline still needs, the ones heard first in front. */
  private queueStrings() {
    this.stringJobs.clear();
    const plans = new Map(
      [...this.synths].map(([track, synth]) => [track, synth.planStrings()]),
    );
    if (![...plans.values()].some(Boolean)) return;
    const { ticks } = this.timeline;
    for (let i = 0; i < ticks.length; i++)
      for (const note of ticks[(this.step + i) % ticks.length].notes)
        for (const [key, render] of plans.get(note.trackId!)?.(note.midi, note.velocity) ?? [])
          if (!this.stringJobs.has(key)) this.stringJobs.set(key, render);
  }

  /** Works through the queue in short slices, so neither the page nor the clock stalls. */
  private renderStrings() {
    const work = async () => {
      while (this.stringJobs.size) {
        const until = performance.now() + 8;
        for (const [key, render] of this.stringJobs) {
          this.stringJobs.delete(key);
          render();
          if (performance.now() >= until) break;
        }
        await pause(0);
      }
      this.rendering = null;
    };
    if (!this.rendering && this.stringJobs.size) this.rendering = work();
    return this.rendering;
  }

  private playTick(time: number) {
    const state = useLabStore.getState();
    const stepSec = 15 / state.bpm;
    if (this.countIn > 0) {
      if (this.countIn % 4 === 0) this.playClick(time, this.countIn % 16 === 0);
      this.countIn--;
      return;
    }
    if (state.countingIn) useLabStore.setState({ countingIn: false });
    if (this.tail > 0) {
      // Let releases and reverb ring for a bar after the end of the song.
      this.tail--;
      return;
    }
    if (this.tail === 0) {
      // Not through Draw, which a hidden tab never runs. The tail stays at zero, so ticks
      // that come before the stop remain silent; Tone needs its callback to be over first.
      const { run } = this;
      queueMicrotask(() => {
        if (run === this.run) this.stop();
      });
      return;
    }
    const { ticks } = this.timeline;
    if (!ticks.length) return;
    const inSong = state.playMode === 'song';
    const index = this.step % ticks.length;
    const tick = ticks[index];
    this.current = index;
    const passed = this.cycle * Math.ceil(ticks.length / 16);

    const region = this.loopRegion();
    this.step = index + 1;
    if (!inSong) {
      if (this.step === ticks.length) {
        this.step = 0;
        this.cycle++;
      }
    } else if (state.loop.enabled && this.step === region.end) {
      this.step = region.start;
    } else if (this.step === ticks.length) {
      this.step = 0;
      if (!state.loop.enabled) this.tail = 16;
    }

    Tone.getDraw().schedule(() => {
      if (!useLabStore.getState().isPlaying) return;
      this.lastTickTime = time;
      const now = useLabStore.getState();
      const beats: Partial<Record<Track, number>> = {};
      let slot = -1;
      for (const { id, kind } of tracksOf(now.song)) {
        const place = tick.at[id];
        if (place?.patternId !== now.song.active[kind]) continue;
        // Two tracks can play the pattern on screen; the selected one is followed.
        if (beats[kind] !== undefined && id !== now.activeChannel) continue;
        beats[kind] = place.step / 4;
        if (kind === 'chords') slot = place.slotIndex ?? -1;
      }
      useLabStore.setState({
        playhead: {
          drum: beats.drums === undefined ? -1 : beats.drums * 4,
          melody: -1,
          beats,
          ...(beats.melody !== undefined ? { beat: beats.melody } : {}),
          ...(inSong ? { song: index / 4 } : {}),
        },
        activeSlotIndex: slot,
      });
    }, time);

    if (state.metronome && index % 4 === 0) this.playClick(time, index % 16 === 0);
    this.fxEngine?.notifyTransportStep(index % 16, time, state.bpm);
    if (inSong) this.applyAutomation(index / 4, time, stepSec);

    for (const { track, drums, step, bar, fill } of tick.drums) {
      for (const hit of drumHits(drums, step, state.bpm, {
        bar: bar + passed,
        fill,
        seed: state.humanize.seed,
      }))
        this.kits.get(track)?.hit(hit.channel, time + hit.offsetSec, hit.velocity);
    }
    const depthLane = inSong ? this.timeline.lanes.get('bend:depth') : undefined;
    const chords = new Map<string, number[]>();
    for (const n of tick.notes)
      if (n.track === 'chords')
        chords.set(n.trackId!, [...(chords.get(n.trackId!) ?? []), n.midi]);
    const voices = new Map<string, number>();
    for (const ev of tick.notes) {
      const id = ev.trackId!;
      const place = ev.track === 'chords' ? tick.at[id] : undefined;
      const bend = place?.bend ?? tick.bend;
      const voice = place ? (voices.get(id) ?? 0) : 0;
      if (place) voices.set(id, voice + 1);
      const args = [
        ev.midi,
        ev.durationSec,
        time + ev.offsetSec,
        ev.velocity,
      ] as const;
      const curve = noteBend(bend, {
        track: ev.track,
        midi: ev.midi,
        chord: chords.get(id) ?? [],
        voice,
        songBeat: index / 4,
        sectionBeat: ((place ?? tick.at.chords)?.step ?? 0) / 4,
        durationBeats: (ev.durationSec * state.bpm) / 60,
        key: state.key,
        bpm: state.bpm,
        seed: state.humanize.seed,
        depth:
          depthLane &&
          ((beat) =>
            fromNormal(
              { min: 0, max: MAX_BEND_DEPTH },
              automationAt(depthLane, index / 4 + beat),
            )),
      });
      const synth = this.synths.get(id);
      if (curve) {
        const startsAt = bendMode(bend) === 'global' ? index / 4 : 0;
        this.bendClock = {
          time,
          offset: startsAt,
          until: time + ev.durationSec,
        };
        synth?.triggerAttackRelease(...args, 'sequence', {
          curve,
          durationSec: ev.durationSec,
        });
      } else synth?.triggerAttackRelease(...args);
    }
  }

  private prepareVoices() {
    const used = new Set(
      this.timeline.ticks.flatMap((tick) => tick.drums.map((d) => d.track)),
    );
    for (const track of used) this.getKit(track);
  }

  private kitOf(track: string) {
    const { song, drumKit } = useLabStore.getState();
    return findTrack(song, track)?.kit ?? drumKit;
  }

  private getKit(track: string) {
    let kit = this.kits.get(track);
    if (!kit) {
      kit = new DustyKit(this.buses.get(track)!, this.kitOf(track), track);
      this.kits.set(track, kit);
    }
    return kit;
  }

  async loadSample(channel: Channel, file: File, track = 'drums') {
    const generation = this.kitGeneration;
    await this.ensureInitialized();
    if (generation !== this.kitGeneration) return;
    await this.getKit(track).load(channel, file);
  }

  resetSamples(track = 'drums') {
    this.kitGeneration++;
    this.kits.get(track)?.reset();
  }

  /** Builds what the tracks of the song need and takes down the ones that left. */
  private syncTracks() {
    const { song, synths, bpm } = useLabStore.getState();
    const fx = this.fxEngine!;
    const all = tracksOf(song);
    for (const { id, kind } of all) {
      if (this.buses.has(id)) continue;
      const input = fx.getBusInput(id);
      const panner = new Tone.Panner(0);
      const fader = new Tone.Gain(0);
      const meter = new Tone.Meter({ normalRange: true, smoothing: 0.75 });
      fx.getBusOutput(id).connect(panner);
      panner.connect(fader);
      fader.connect(fx.getBusInput('master'));
      fader.connect(meter);
      this.buses.set(id, input);
      this.panners.set(id, panner);
      this.faders.set(id, fader);
      this.meters.set(id, meter);
      if (kind !== 'drums')
        this.synths.set(id, new ModularPolySynth(kind, synths[id], input, bpm));
    }
    for (const id of [...this.buses.keys()]) {
      if (all.some((t) => t.id === id)) continue;
      if (id === this.liveTrack) this.releaseAllLiveMelody();
      for (const map of [
        this.kits,
        this.synths,
        this.panners,
        this.faders,
        this.meters,
      ]) {
        map.get(id)?.dispose();
        map.delete(id);
      }
      this.buses.delete(id);
      fx.removeBus(id);
      for (const key of [...this.automated.keys()])
        if (key.split(':')[1] === id) this.automated.delete(key);
    }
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
  private sinceTick() {
    const now = Tone.getContext().rawContext.currentTime;
    const { bpm } = useLabStore.getState();
    return clamp(((now - this.lastTickTime) * bpm) / 60, 0, 0.25);
  }

  /** Position inside the open pattern of a track, or null while another one is playing. */
  getRollBeat(track: Track) {
    const { playhead, isPlaying } = useLabStore.getState();
    const beat = playhead.beats?.[track];
    return !isPlaying || beat === undefined ? null : beat + this.sinceTick();
  }

  /** Progress of the last bent chord along the curve, 0 to 1, or null at rest. */
  getBendPosition() {
    const { time, offset, until } = this.bendClock;
    const now = this.initialized
      ? Tone.getContext().rawContext.currentTime
      : Infinity;
    if (now < time || now > until) return null;
    const { bend, bpm } = useLabStore.getState();
    const turns = (offset + ((now - time) * bpm) / 60) / bend.lengthBeats;
    return bendMode(bend) === 'global' ? turns % 1 : Math.min(1, turns);
  }

  /** Position in the song. Looping patterns leave the song where it was. */
  getSongBeat() {
    const { playhead, isPlaying, cursorBeat } = useLabStore.getState();
    return isPlaying && playhead.song !== undefined
      ? playhead.song + this.sinceTick()
      : cursorBeat;
  }

  async ensureInitialized(): Promise<void> {
    if (this.initialized) {
      // Sound that starts while a stop is still fading would be cut with it.
      if (this.fading) await this.fading;
      return;
    }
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

    const { bpm, fxRack } = useLabStore.getState();

    this.fxEngine = new FxChainEngine();
    this.masterGain = new Tone.Gain(0);
    this.limiter = new Tone.Limiter(-1);
    // Tone.Limiter is a compressor with finite attack, not a sample ceiling.
    // Pass normal levels unchanged; bound even instantaneous overloads to -1 dBFS.
    this.peakGuard = new Tone.WaveShaper(makeSoftClipCurve(0, 0.8, 4097));
    this.analyser = new Tone.Analyser('waveform', 256);

    this.syncTracks();

    const masterMeter = new Tone.Meter({ normalRange: true, smoothing: 0.75 });
    this.meters.set('master', masterMeter);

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

    this.compile();
    this.transportEventId = Tone.getTransport().scheduleRepeat(
      (time) => this.playTick(time),
      '16n',
    );

    this.unsubscribeStore = useLabStore.subscribe((state, prevState) => {
      const otherPattern =
        state.playMode === 'section' &&
        patternTrack(state)?.id !== patternTrack(prevState)?.id;
      const tracksChanged = state.song.tracks !== prevState.song.tracks;
      if (tracksChanged && this.fxEngine) {
        this.syncTracks();
        this.fxEngine.syncAll(state.fxRack, state.bpm);
        this.syncMix(state.mix, state.masterMix);
      }
      if (
        state.slots !== prevState.slots ||
        state.key !== prevState.key || state.bpm !== prevState.bpm ||
        state.customChordNotes !== prevState.customChordNotes ||
        state.humanize !== prevState.humanize || state.melody !== prevState.melody ||
        state.voiceLeading !== prevState.voiceLeading ||
        state.drums !== prevState.drums ||
        state.bassStyle !== prevState.bassStyle ||
        state.bassNotes !== prevState.bassNotes || state.bend !== prevState.bend ||
        state.song !== prevState.song || state.playMode !== prevState.playMode ||
        otherPattern
      )
        this.compile();
      if (!this.initialized) return;
      if (state.drumKit !== prevState.drumKit || tracksChanged)
        for (const [track, kit] of this.kits) void kit.setKit(this.kitOf(track));
      if (state.playMode !== prevState.playMode && state.isPlaying) {
        this.cycle = 0;
        this.jump(state.playMode === 'song' ? this.startStep() : 0);
        if (state.playMode === 'section') this.clearAutomation();
      }
      if (
        otherPattern ||
        state.playMode !== prevState.playMode ||
        state.mix !== prevState.mix ||
        state.masterMix !== prevState.masterMix
      ) {
        this.syncMix(state.mix, state.masterMix);
      }
      if (
        state.synths !== prevState.synths ||
        state.bpm !== prevState.bpm
      ) {
        const live = this.liveTrack;
        if (state.synths[live]?.id !== prevState.synths[live]?.id) {
          this.releaseAllLiveMelody();
        }
        for (const [track, synth] of this.synths)
          synth.setPatch(state.synths[track], state.bpm);
        if (state.synths !== prevState.synths && (state.isPlaying || this.starting)) {
          this.queueStrings();
          void this.renderStrings();
        }
      }
      if (state.melody.enabled !== prevState.melody.enabled) {
        if (!state.melody.enabled) this.synths.get('melody')?.endSequence();
      }
      if (!state.drums.enabled && prevState.drums.enabled) for (const kit of this.kits.values()) kit.stop();
      if (state.bpm !== prevState.bpm) {
        Tone.getTransport().bpm.rampTo(state.bpm, 0.05);
      }
      if (
        state.fxRack !== prevState.fxRack ||
        state.bpm !== prevState.bpm
      ) {
        for (const key of this.automated.keys()) {
          if (!key.startsWith('fx:')) continue;
          const { bus, id } = parseFxKey(key);
          const typeIn = (rack: typeof state.fxRack) =>
            rack[bus]?.find((fx) => fx.id === id)?.type;
          const type = typeIn(state.fxRack);
          if (!type || type !== typeIn(prevState.fxRack)) this.automated.delete(key);
        }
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

  private startStep() {
    const { playMode, cursorBeat, loop } = useLabStore.getState();
    if (playMode !== 'song') return 0;
    const cursor = Math.max(0, Math.floor(cursorBeat * 4));
    const { start, end } = this.loopRegion();
    if (loop.enabled && (cursor < start || cursor >= end)) return start;
    return cursor < this.timeline.ticks.length ? cursor : 0;
  }

  async start(): Promise<void> {
    const run = ++this.run;
    this.starting = true;
    try {
      await this.ensureInitialized();
      if (run !== this.run) return;
      Tone.getTransport().stop();
      this.step = this.startStep();
      this.queueStrings();
      const rendering = this.renderStrings();
      if (rendering) await Promise.race([rendering, pause(STRING_WAIT_MS)]);
      if (run !== this.run) return;
    } finally {
      if (run === this.run) this.starting = false;
    }
    const state = useLabStore.getState();
    const transport = Tone.getTransport();
    transport.position = 0;
    transport.bpm.value = state.bpm;
    this.step = this.startStep();
    this.current = -1;
    this.cycle = 0;
    this.tail = -1;
    this.countIn = state.countIn ? 16 : 0;
    useLabStore.setState({ countingIn: state.countIn });
    for (const [track, synth] of this.synths) {
      synth.restore();
      synth.setPatch(state.synths[track], state.bpm);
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
    this.run++;
    this.starting = false;
    this.stringJobs.clear();
    this.releaseAllLiveMelody();
    if (this.initialized) {
      this.clearAutomation();
      this.bendClock = { time: 0, offset: 0, until: 0 };
      const transport = Tone.getTransport();
      transport.stop();
      transport.position = 0;

      const now = Tone.now();
      this.fadeOutput(now);
      for (const synth of this.synths.values()) {
        synth.silence(now);
      }
      for (const kit of this.kits.values()) kit.stop();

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
    this.current = -1;
    const state = useLabStore.getState();
    state.setIsPlaying(false);
    state.setActiveSlotIndex(-1);
    useLabStore.setState({
      playhead: { drum: -1, melody: -1 },
      countingIn: false,
    });
  }

  /**
   * Tone schedules ahead of the audio clock. The gap is long enough to fade the output, so
   * everything that closes at `now` does it in silence.
   */
  private fadeOutput(now: number) {
    const gap = now - (Tone.getContext().rawContext.currentTime ?? now);
    if (!(gap > 0)) return;
    const length = Math.min(0.01, gap / 2);
    // Leave the audio thread a moment, or it would enter the ramp halfway.
    const from = now - gap + Math.min(0.012, gap / 4);
    for (const node of [
      ...this.faders.values(),
      this.masterGain,
      this.vinylGain,
      this.crackleGain,
    ])
      node?.gain.rampTo(0, length, from);
    const fading = pause(gap * 1000 + 20).then(() => {
      if (this.fading === fading) this.fading = null;
    });
    this.fading = fading;
  }

  async toggle(): Promise<void> {
    // A second press while the strings render cancels the start.
    if (useLabStore.getState().isPlaying || this.starting) {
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
    const track = trackFor(state, 'melody');
    if (track !== this.liveTrack)
      this.synths.get(this.liveTrack)?.releaseAll(Tone.now(), true);
    this.liveTrack = track;
    const synth = this.synths.get(track);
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
    const synth = this.synths.get(this.liveTrack);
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
    this.synths.get(this.liveTrack)?.releaseAll(Tone.now(), true);
  }

  async auditionNote(track: string, midi: number, velocity = 0.72): Promise<void> {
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
    const ids = { chords: trackFor(state, 'chords'), bass: 'bass' };
    for (const id of Object.values(ids)) this.synths.get(id)?.restore();
    this.fxEngine?.restore();
    this.syncMix(state.mix, state.masterMix);
    const resolved = resolveProgression(state.slots, state.voiceLeading);
    const slotIndex = resolved.findIndex((c) => c.slotId === slotId);
    if (slotIndex === -1) return;

    const chord = { ...resolved[slotIndex], muted: false };
    const events = humanizeChord(chord, slotIndex, state.bpm, state.humanize);
    const { bend } = state;
    // Hold a bent chord long enough to hear where the curve goes.
    const longest = bend.enabled ? 4 : 1.35;
    let voice = 0;
    const now = Tone.now() + 0.015;
    for (const id of Object.values(ids)) this.synths.get(id)?.endPreview(now);

    for (const ev of events) {
      const dur = Math.min(ev.durationSec, longest);
      const t = now + ev.offsetSec;
      const curve = noteBend(bend, {
        track: ev.track,
        midi: ev.midi,
        chord: chord.voicingMidis,
        voice: ev.track === 'chords' ? voice++ : 0,
        songBeat: 0,
        sectionBeat: chord.startBeat,
        durationBeats: (dur * state.bpm) / 60,
        key: state.key,
        bpm: state.bpm,
        seed: state.humanize.seed,
      });
      const voiceBend: VoiceBend | null = curve && { curve, durationSec: dur };
      if (curve) this.bendClock = { time: now, offset: 0, until: now + dur };
      this.synths
        .get(ids[ev.track])
        ?.triggerAttackRelease(ev.note, dur, t, ev.velocity, 'preview', voiceBend);
    }
  }

  private guest: { synth: ModularPolySynth; output: Tone.Gain } | null = null;

  /** Plays a sound that no track has loaded, to choose among instruments. */
  async previewSound(patch: SynthPatch): Promise<void> {
    await this.ensureInitialized();
    const { mix, masterMix, bpm } = useLabStore.getState();
    this.endGuest();
    this.fxEngine?.restore();
    this.syncMix(mix, masterMix);
    const output = new Tone.Gain(0.8);
    output.connect(this.fxEngine!.getBusInput('master'));
    const synth = new ModularPolySynth(patch.track, patch, output, bpm);
    const guest = { synth, output };
    this.guest = guest;
    const [gap, length, notes] = {
      chords: [0.03, 1.4, [53, 57, 60, 64]] as const,
      melody: [0.24, 0.4, [72, 76, 79]] as const,
      bass: [0.4, 0.4, [41, 48]] as const,
    }[patch.track];
    const now = Tone.now() + 0.02;
    notes.forEach((midi, i) =>
      synth.triggerAttackRelease(midi, length, now + i * gap, 0.75, 'preview'),
    );
    void pause(5000).then(() => {
      if (this.guest === guest) this.endGuest();
    });
  }

  private endGuest() {
    this.guest?.synth.dispose();
    this.guest?.output.dispose();
    this.guest = null;
  }

  async auditionSynth(track: string): Promise<void> {
    await this.ensureInitialized();
    const state = useLabStore.getState();
    const synth = this.synths.get(track);
    if (!synth) return;

    const { track: kind } = state.synths[track];
    synth.restore();
    synth.setPatch(state.synths[track], state.bpm);
    this.fxEngine?.restore();
    this.syncMix(state.mix, state.masterMix);

    const resolved = resolveProgression(state.slots, state.voiceLeading);
    const selected =
      resolved.find((c) => c.slotId === state.selectedSlotId) ?? resolved[0];
    const now = Tone.now() + 0.015;
    synth.endPreview(now);

    if (kind === 'chords') {
      const notes = selected?.voicingNotes ?? ['F3', 'A3', 'C4', 'E4'];
      notes.forEach((note, idx) => {
        synth.triggerAttackRelease(note, 1.1, now + idx * 0.022, 0.78, 'preview');
      });
    } else if (kind === 'bass') {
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

  getSynthVoiceCount(track: string): number {
    return this.synths.get(track)?.getActiveVoiceCount() ?? 0;
  }

  getSynthTrackedCount(track: string): number {
    return this.synths.get(track)?.getTrackedVoiceCount() ?? 0;
  }

  dispose(): void {
    this.releaseAllLiveMelody();
    this.stop();
    this.endGuest();
    this.kitGeneration++;
    this.fading = null;
    this.automated.clear();
    for (const synth of this.synths.values()) {
      synth.dispose();
    }
    this.synths.clear();
    for (const kit of this.kits.values()) kit.dispose();
    this.kits.clear();
    this.click?.dispose();
    this.click = null;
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
