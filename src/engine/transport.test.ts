import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const audio = vi.hoisted(() => ({
  tick: (_time: number) => {},
  clock: { currentTime: 10 },
  lookAhead: 0,
  sources: [] as {
    onended: (() => void) | null;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[],
  gains: [] as {
    gain: { setValueAtTime: ReturnType<typeof vi.fn>; rampTo: ReturnType<typeof vi.fn> };
    disconnect: ReturnType<typeof vi.fn>;
  }[],
  clicks: [] as string[],
  transportStop: null as unknown as ReturnType<typeof vi.fn>,
}));

vi.mock('tone', () => {
  const param = () => ({
    value: 0,
    rampTo: vi.fn(),
    setValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setValueCurveAtTime: vi.fn(),
  });
  const node = (): Record<string, unknown> => {
    const self: Record<string, unknown> = {};
    for (const name of ['gain', 'pan', 'frequency', 'detune', 'Q', 'wet', 'delayTime',
      'feedback', 'threshold', 'depth', 'offset', 'playbackRate', 'volume'])
      self[name] = param();
    for (const name of ['connect', 'disconnect', 'chain', 'dispose', 'stop',
      'setPeriodicWave', 'triggerAttackRelease'])
      self[name] = vi.fn();
    self.start = vi.fn(() => self);
    self.toDestination = () => self;
    self.getValue = () => 0;
    self.ready = Promise.resolve();
    return self;
  };
  const Any = vi.fn(node);
  const source = () => {
    const s = { ...node(), onended: null };
    audio.sources.push(s as unknown as (typeof audio.sources)[number]);
    return s;
  };
  const gain = () => {
    const g = node();
    audio.gains.push(g as unknown as (typeof audio.gains)[number]);
    return g;
  };
  const context = {
    rawContext: audio.clock,
    sampleRate: 8000,
    createGain: gain,
    createOscillator: node,
    createBiquadFilter: node,
    createStereoPanner: node,
    createWaveShaper: node,
    createConstantSource: node,
    createBufferSource: source,
    createBuffer: (_: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
    createPeriodicWave: () => ({}),
  };
  audio.transportStop = vi.fn();
  const transport = {
    bpm: { value: 80, rampTo: vi.fn() },
    position: 0,
    start: vi.fn(),
    stop: audio.transportStop,
    clear: vi.fn(),
    scheduleRepeat: (tick: (time: number) => void) => {
      audio.tick = tick;
      return 1;
    },
  };
  return {
    start: async () => {},
    now: () => audio.clock.currentTime + audio.lookAhead,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getContext: () => context,
    getTransport: () => transport,
    getDestination: () => ({}),
    // Like a hidden tab: nothing that waits for a frame ever runs.
    getDraw: () => ({ schedule: vi.fn() }),
    ToneAudioBuffer: vi.fn(() => ({
      load: async () => ({ get: () => ({}) }),
    })),
    Synth: vi.fn(() => ({
      ...node(),
      toDestination() {
        return this;
      },
      triggerAttackRelease: (note: string) => audio.clicks.push(note),
    })),
    Player: vi.fn(() => ({ ...node(), loaded: false, load: async () => {} })),
    Gain: Any, Panner: Any, Meter: Any, Limiter: Any, WaveShaper: Any, Analyser: Any,
    Noise: Any, Filter: Any, Loop: Any, Chorus: Any, Reverb: Any, Delay: Any,
    FeedbackDelay: Any, LFO: Any, Tremolo: Any, Vibrato: Any, Compressor: Any,
    MembraneSynth: Any, NoiseSynth: Any, MetalSynth: Any, MidSideSplit: Any,
    MidSideMerge: Any,
  };
});

import * as Tone from 'tone';
import { useLabStore } from '../store/useLabStore';
import { deleteClips, makeUnique, toggleClipMute } from '../store/songActions';
import type { Clip } from '../types/music';
import { getSynthPreset } from '../data/synthPresets';
import { audioEngine } from './audioEngine';
import * as bends from './bend';
import { DustyKit } from './dustyKit';
import { FxChainEngine } from './fx/fxChainEngine';
import * as strings from './pluckedString';
import { ModularPolySynth } from './synthEngine';

const set = useLabStore.setState;
const get = useLabStore.getState;
interface Bar {
  readonly id: string;
  readonly drums?: string;
}
/** A song of bars that all play the same single chord. Clips are named track-bar. */
const oneBarSong = (...bars: Bar[]) =>
  set((s) => {
    const { active } = s.song;
    return {
      playMode: 'song',
      slots: [{ ...s.slots[0], beats: 4 }],
      song: {
        ...s.song,
        automation: {},
        clips: bars.flatMap(({ id, drums }, i): Clip[] => [
          { id: `chords-${id}`, patternId: active.chords, start: i * 4, length: 4 },
          { id: `bass-${id}`, patternId: active.bass, start: i * 4, length: 4 },
          ...(drums
            ? [{ id: `drums-${id}`, patternId: drums, start: i * 4, length: 4 }]
            : []),
        ]),
      },
      cursorBeat: 0,
      loop: { enabled: true, start: 0, end: 0 },
    };
  });
const block = (id: string, drums?: string): Bar => ({ id, drums });
const barClips = (id: string) =>
  get().song.clips.filter((c) => c.id.endsWith(`-${id}`)).map((c) => c.id);
const automate = (automation: Record<string, { beat: number; value: number }[]>) =>
  set((s) => ({ song: { ...s.song, automation } }));
const step = (count = 1) => {
  for (let i = 0; i < count; i++) audio.tick(audio.clock.currentTime);
};

describe('transport', () => {
  /** Sixteenths heard, taken from the step every tick hands to the FX. */
  let heard: number[];

  beforeEach(() => {
    get().loadPreset('late-night-walk');
    set({ metronome: false, countIn: false, humanize: { ...get().humanize, strumMs: 0 } });
    audio.lookAhead = 0;
    audio.clock.currentTime = 10;
    audio.clicks.length = 0;
    audio.sources.length = 0;
    audio.gains.length = 0;
    audio.transportStop.mockClear();
    heard = [];
    vi.spyOn(FxChainEngine.prototype, 'notifyTransportStep').mockImplementation((at) => {
      heard.push(at);
    });
  });
  afterEach(() => {
    audioEngine.dispose();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('A1 loops the whole song once the looped block is gone', async () => {
    oneBarSong(block('a'), block('b'));
    set({ loop: { enabled: true, start: 4, end: 8 }, cursorBeat: 4 });
    await audioEngine.start();
    step(14);
    deleteClips(barClips('b'));
    step(5);
    expect(heard.slice(14)).toEqual([14, 15, 0, 1, 2]);
  });

  it('A1 starts at the beginning when the cursor lies past the end', async () => {
    oneBarSong(block('a'));
    set({ loop: { enabled: false, start: 0, end: 0 }, cursorBeat: 7 });
    await audioEngine.start();
    step(17);
    expect(heard).toEqual([...Array(16).keys()]);
  });

  it('A2 ends the song without a single frame, after one bar of tail', async () => {
    oneBarSong(block('a'));
    set({ loop: { enabled: false, start: 0, end: 0 } });
    await audioEngine.start();
    audio.transportStop.mockClear();
    step(32);
    await Promise.resolve();
    expect(get().isPlaying).toBe(true);
    // A busy page can deliver several ticks before the stop gets its turn.
    step(3);
    expect(heard).toHaveLength(16);
    await Promise.resolve();
    expect(get().isPlaying).toBe(false);
    expect(audio.transportStop).toHaveBeenCalled();
  });

  it('A3 loads the kit when Song brings in drums the patterns lack', async () => {
    const hit = vi.spyOn(DustyKit.prototype, 'hit');
    const beat = get().song.active.drums;
    oneBarSong(block('a', beat));
    set({ playMode: 'section' });
    // The arrangement was known before playback, so no later edit loads the kit.
    await audioEngine.start();
    const engine = audioEngine as unknown as { kit?: DustyKit };
    engine.kit = undefined;
    step(2);
    hit.mockClear();
    set({ playMode: 'song' });
    step(16);
    expect(hit).toHaveBeenCalled();
  });

  it('A4 ends held notes when their clip goes or mutes, and only then', async () => {
    oneBarSong(block('a'), block('b'));
    await audioEngine.start();
    step(2);
    expect(audioEngine.getSynthVoiceCount('chords')).toBeGreaterThan(0);
    expect(audioEngine.getSynthVoiceCount('bass')).toBeGreaterThan(0);

    set((s) => ({
      humanize: { ...s.humanize, swing: 0.3 },
      masterMix: { ...s.masterMix, volume: 0.5 },
    }));
    toggleClipMute(['chords-b']);
    makeUnique('chords-a');
    expect(audioEngine.getSynthVoiceCount('chords')).toBeGreaterThan(0);

    toggleClipMute(['chords-a']);
    expect(audioEngine.getSynthVoiceCount('chords')).toBe(0);
    expect(audioEngine.getSynthVoiceCount('bass')).toBeGreaterThan(0);

    deleteClips(['bass-a']);
    expect(audioEngine.getSynthVoiceCount('bass')).toBe(0);
  });

  it('A5 forgets the automation of a plugin that is removed', async () => {
    get().addFx('chords', 'tape');
    const { id } = get().fxRack.chords[0];
    const key = `fx:chords:wow:${id}`;
    oneBarSong(block('a'));
    automate({ [key]: [{ beat: 0, value: 0.5 }] });
    await audioEngine.start();
    step(1);
    const { automated } = audioEngine as unknown as { automated: Map<string, number> };
    expect(automated.has(key)).toBe(true);
    get().removeFx('chords', id);
    expect(automated.has(key)).toBe(false);
  });

  it('A9 follows the depth lane during the note, not only at its start', async () => {
    const sample = vi.spyOn(bends, 'noteBend');
    const lane = [
      { beat: 0, value: 0 },
      { beat: 3.75, value: 1 },
    ];
    oneBarSong(block('a'), block('b'));
    automate({
      'bend:depth': lane.map((p) => ({ ...p, beat: p.beat + 4 })),
    });
    set({ bend: { ...bends.defaultBend, enabled: true, depth: 3 }, cursorBeat: 4 });
    await audioEngine.start();
    step(1);
    const depth = sample.mock.calls[0][1].depth!;
    expect(depth(0)).toBe(0);
    expect(depth(1.875)).toBeCloseTo(6);
    expect(depth(3.75)).toBeCloseTo(12);

    sample.mockClear();
    set({ playMode: 'section' });
    step(1);
    expect(sample.mock.calls[0][1].depth).toBeUndefined();
  });

  it('A10 has every string rendered before the first tick', async () => {
    await audioEngine.ensureInitialized();
    set((s) => ({
      synths: { ...s.synths, chords: getSynthPreset('chords', 'tape-electric') },
    }));
    await audioEngine.start();
    const render = vi.spyOn(strings, 'renderString');
    const buffers = vi.spyOn(Tone.getContext(), 'createBuffer');
    audio.sources.length = 0;
    step(get().slots.reduce((sum, slot) => sum + slot.beats * 4, 0));
    expect(buffers).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    expect(audio.sources.length).toBeGreaterThan(0);
  });

  it('A10 lists each missing buffer over the whole range of a random route', () => {
    const synth = new ModularPolySynth(
      'chords',
      {
        ...getSynthPreset('chords', 'tape-electric'),
        modMatrix: [{ id: 'r', source: 'random', destination: 'wtPos', amount: 1 }],
      },
      new Tone.Gain(1),
    );
    const jobs = synth.planStrings()!(31, 0.8);
    expect(jobs.length).toBeGreaterThan(1);
    for (const [, render] of jobs) render();
    expect(synth.planStrings()!(31, 0.8)).toEqual([]);
    synth.dispose();
  });

  it('M5 clicks on the bars of the song, and on those of the patterns alone', async () => {
    oneBarSong(block('a'), block('b'));
    const rest = '0'.repeat(16);
    // Three beats of chords, and beats of one bar: the longest pattern sets the loop.
    set((s) => ({
      slots: [{ ...s.slots[0], beats: 3 }],
      // Silent, because the rim shares the mocked synth of the click.
      drums: {
        ...s.drums,
        pattern: { KICK: rest, SNARE: rest, RIM: rest, CH: rest, OH: rest },
        fillEvery: 0,
        variation: 0,
      },
      metronome: true,
    }));
    await audioEngine.start();
    step(24);
    expect(audio.clicks).toEqual(['C6', 'G5', 'G5', 'G5', 'C6', 'G5']);

    audio.clicks.length = 0;
    set({ playMode: 'section' });
    step(24);
    expect(audio.clicks).toEqual(['C6', 'G5', 'G5', 'G5', 'C6', 'G5']);
  });

  it('counts in before the music and reports it', async () => {
    set({ countIn: true });
    await audioEngine.start();
    expect(get().countingIn).toBe(true);
    step(16);
    expect(get().countingIn).toBe(true);
    step(1);
    expect(get().countingIn).toBe(false);

    await audioEngine.start();
    audioEngine.stop();
    expect(get().countingIn).toBe(false);
  });

  it('M6 fades before cutting voices, and an immediate Play survives the cleanup', async () => {
    audio.lookAhead = 0.04;
    await audioEngine.start();
    step(1);
    const master = (audioEngine as unknown as { masterGain: Tone.Gain }).masterGain;
    const ramp = vi.mocked(master.gain.rampTo);
    const spawned = audio.gains.length;
    const cut = () =>
      audio.gains.filter((g) => g.disconnect.mock.calls.length).length;
    ramp.mockClear();

    audioEngine.stop();
    expect(cut()).toBe(0);
    const [value, length, from] = ramp.mock.calls.at(-1) as [number, number, number];
    expect(value).toBe(0);
    expect(length).toBeGreaterThanOrEqual(0.005);
    expect(from).toBeGreaterThan(10);
    expect(from + length).toBeLessThan(10.04);

    const restarted = audioEngine.start();
    await Promise.resolve();
    expect(cut()).toBe(0);
    await restarted;
    expect(cut()).toBeGreaterThan(0);
    expect(get().isPlaying).toBe(true);
    step(1);
    expect(audio.gains.length).toBeGreaterThan(spawned);
    const count = audioEngine.getSynthVoiceCount('chords');
    expect(count).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(audioEngine.getSynthVoiceCount('chords')).toBe(count);
    expect(ramp.mock.calls.at(-1)![0]).toBeGreaterThan(0);
  });

  it('cancels a start that a stop overtakes', async () => {
    const starting = audioEngine.start();
    audioEngine.stop();
    await starting;
    expect(get().isPlaying).toBe(false);
  });
});

describe('sampled drums', () => {
  const makeKit = async () => {
    const kit = new DustyKit(new Tone.Gain(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    audio.sources.length = 0;
    audio.gains.length = 0;
    return kit;
  };
  const levelOf = (i: number) =>
    audio.gains[i].gain.setValueAtTime.mock.calls[0][0] as number;
  beforeEach(() => {
    audio.lookAhead = 0;
    audio.clock.currentTime = 10;
  });

  it('M7 frees each hit as soon as it ends', async () => {
    const kit = await makeKit();
    for (let i = 0; i < 50; i++) {
      kit.hit('KICK', 10 + i);
      audio.sources[i].onended?.();
    }
    expect(audio.sources).toHaveLength(50);
    for (const s of audio.sources) expect(s.disconnect).toHaveBeenCalledTimes(1);
    for (const g of audio.gains) expect(g.disconnect).toHaveBeenCalledTimes(1);
    kit.dispose();
  });

  it('M7 keeps the velocity trim, the hi-hat choke and the fade out', async () => {
    const kit = await makeKit();
    kit.hit('OH', 11, 0.4);
    expect(levelOf(0)).toBeCloseTo(10 ** (-5 / 20) / 2);
    kit.hit('CH', 11.5);
    expect(audio.sources[0].stop).toHaveBeenCalledWith(11.505);
    // A later closed hit must not stretch a note that is already cut.
    kit.hit('CH', 12);
    expect(audio.sources[0].stop).toHaveBeenCalledTimes(1);

    kit.hit('KICK', 9.9);
    kit.hit('SNARE', 13);
    const [kick, snare] = audio.sources.slice(-2);
    kit.stop();
    expect(kick.stop).toHaveBeenCalledWith(10.005);
    expect(snare.disconnect).toHaveBeenCalled();
    kit.dispose();
    expect(kick.disconnect).toHaveBeenCalled();
  });

  it('M7 prefers a custom sample until it is reset', async () => {
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() });
    const kit = await makeKit();
    await kit.load('SNARE', { name: 'mine.wav' } as File);
    kit.hit('SNARE', 10);
    expect(levelOf(0)).toBeCloseTo(10 ** (-6 / 20));
    kit.reset();
    kit.hit('SNARE', 11);
    expect(levelOf(1)).toBeCloseTo(10 ** (-5 / 20));
    kit.dispose();
    vi.unstubAllGlobals();
  });
});
