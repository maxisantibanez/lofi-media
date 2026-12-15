import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLabStore } from '../store/useLabStore';
import { ModularPolySynth } from './synthEngine';

const mockState = vi.hoisted(() => ({
  tick: (_time: number) => {},
  limiterThresholds: [] as number[],
  noiseInstances: [] as Array<{
    type: string;
    state: 'started' | 'stopped';
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }>,
  gainInstances: [] as Array<{
    gain: {
      value: number;
      rampTo: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }>,
  destinationMock: { id: 'destination' },
  analyserConnections: [] as unknown[],
  bellCalls: {
    triggerAttack: [] as Array<[unknown, unknown, unknown]>,
    triggerRelease: [] as Array<[unknown, unknown]>,
    triggerAttackRelease: [] as Array<[unknown, unknown, unknown, unknown]>,
    releaseAll: 0,
  },
  melodyPolySynths: [] as Array<{ dispose: ReturnType<typeof vi.fn> }>,
  playerLoads: [] as string[],
}));

vi.mock('tone', () => {
  const makeGain = (initial = 0) => {
    const obj = {
      gain: {
        value: initial,
        rampTo: vi.fn((val: number) => {
          obj.gain.value = val;
        }),
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn((val: number) => {
          obj.gain.value = val;
        }),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      chain: vi.fn(),
      disconnect: vi.fn(),
      dispose: vi.fn(),
    };
    mockState.gainInstances.push(obj);
    return obj;
  };

  class MockNoise {
    type: string;
    state: 'started' | 'stopped' = 'stopped';
    start = vi.fn(() => {
      this.state = 'started';
      return this;
    });
    stop = vi.fn(() => {
      this.state = 'stopped';
      return this;
    });
    connect = vi.fn();
    dispose = vi.fn();
    constructor(opts?: { type?: string } | string) {
      this.type = typeof opts === 'string' ? opts : (opts?.type ?? 'white');
      mockState.noiseInstances.push(this);
    }
  }

  class MockLimiter {
    threshold = { rampTo: vi.fn(), value: -1 };
    connect = vi.fn();
    disconnect = vi.fn();
    dispose = vi.fn();
    constructor(threshold = -1) {
      this.threshold.value = threshold;
      mockState.limiterThresholds.push(threshold);
    }
  }

  class MockAnalyser {
    connect = vi.fn((dest: unknown) => {
      mockState.analyserConnections.push(dest);
    });
    getValue = vi.fn(() => new Float32Array(256));
    dispose = vi.fn();
  }

  const makeSimpleNode = () => {
    const node = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      chain: vi.fn(),
      start: vi.fn(function (this: unknown) {
        return node;
      }),
      stop: vi.fn(),
      load: vi.fn(async (url: string) => {
        mockState.playerLoads.push(url);
        return node;
      }),
      loaded: false,
      dispose: vi.fn(),
      frequency: { rampTo: vi.fn(), value: 1000 },
      Q: { rampTo: vi.fn(), value: 1 },
      delayTime: { rampTo: vi.fn(), value: 0.2 },
      feedback: { rampTo: vi.fn(), value: 0.3 },
      pan: { rampTo: vi.fn(), value: 0 },
      depth: { rampTo: vi.fn(), value: 0 },
      wet: { rampTo: vi.fn(), value: 0 },
      curve: null as unknown,
      decay: 2.8,
      preDelay: 0.03,
      ready: Promise.resolve(),
      volume: { value: 0 },
      getValue: vi.fn(() => 0),
      triggerAttack: vi.fn((...args: [unknown, unknown, unknown]) => {
        mockState.bellCalls.triggerAttack.push(args);
      }),
      triggerAttackRelease: vi.fn(
        (...args: [unknown, unknown, unknown, unknown]) => {
          mockState.bellCalls.triggerAttackRelease.push(args);
        },
      ),
      triggerRelease: vi.fn((...args: [unknown, unknown]) => {
        mockState.bellCalls.triggerRelease.push(args);
      }),
      releaseAll: vi.fn(() => {
        mockState.bellCalls.releaseAll += 1;
      }),
    };
    return node;
  };

  const transport = {
    bpm: { value: 82, rampTo: vi.fn() },
    position: 0,
    start: vi.fn(),
    stop: vi.fn(),
    clear: vi.fn(),
    scheduleRepeat: vi.fn((tick: (time: number) => void) => {
      mockState.tick = tick;
      return 1;
    }),
  };

  return {
    start: vi.fn(async () => {}),
    now: vi.fn(() => 10),
    getTransport: vi.fn(() => transport),
    getDestination: vi.fn(() => mockState.destinationMock),
    getDraw: vi.fn(() => ({ schedule: vi.fn((cb: () => void) => cb()) })),
    FMSynth: class {},
    AMSynth: class {},
    PolySynth: vi.fn((opts?: { voice?: unknown }) => {
      const node = makeSimpleNode();
      if (opts && typeof opts === 'object' && 'voice' in opts) {
        // Distinguish melody rigs (which pass { maxPolyphony, voice, options }) from Rhodes
        if (opts.voice !== undefined && 'maxPolyphony' in opts) {
          mockState.melodyPolySynths.push(node);
        }
      }
      return node;
    }),
    MonoSynth: vi.fn(() => makeSimpleNode()),
    MembraneSynth: vi.fn(() => makeSimpleNode()),
    NoiseSynth: vi.fn(() => makeSimpleNode()),
    Synth: vi.fn(() => makeSimpleNode()),
    MetalSynth: vi.fn(() => makeSimpleNode()),
    Tremolo: vi.fn(() => makeSimpleNode()),
    Player: vi.fn(() => makeSimpleNode()),
    FeedbackDelay: vi.fn(() => makeSimpleNode()),
    WaveShaper: vi.fn(() => makeSimpleNode()),
    Delay: vi.fn(() => makeSimpleNode()),
    LFO: vi.fn(() => makeSimpleNode()),
    Panner: vi.fn(() => makeSimpleNode()),
    Meter: vi.fn(() => makeSimpleNode()),
    connect: vi.fn(),
    disconnect: vi.fn(),
    getContext: vi.fn(() => {
      const makeParam = (initial = 0) => ({
        value: initial,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
      });
      return {
        rawContext: {},
        sampleRate: 44100,
        createGain: vi.fn(() => ({
          gain: makeParam(1),
          connect: vi.fn(),
          disconnect: vi.fn(),
        })),
        createOscillator: vi.fn(() => ({
          type: 'sine',
          frequency: makeParam(440),
          detune: makeParam(0),
          setPeriodicWave: vi.fn(),
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        })),
        createBiquadFilter: vi.fn(() => ({
          type: 'lowpass',
          frequency: makeParam(2000),
          Q: makeParam(1),
          connect: vi.fn(),
          disconnect: vi.fn(),
        })),
        createStereoPanner: vi.fn(() => ({
          pan: makeParam(0),
          connect: vi.fn(),
          disconnect: vi.fn(),
        })),
        createWaveShaper: vi.fn(() => ({
          curve: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
        })),
        createBufferSource: vi.fn(() => ({
          buffer: null,
          loop: false,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        })),
        createBuffer: vi.fn((_c: number, len: number) => ({
          getChannelData: () => new Float32Array(len),
        })),
        createPeriodicWave: vi.fn((real: Float32Array, imag: Float32Array) => ({
          real,
          imag,
        })),
      };
    }),
    Frequency: vi.fn((midi: number) => ({
      toFrequency: () => 440 * Math.pow(2, (midi - 69) / 12),
    })),
    Filter: vi.fn(() => makeSimpleNode()),
    Vibrato: vi.fn(() => makeSimpleNode()),
    Reverb: vi.fn(() => makeSimpleNode()),
    Chorus: vi.fn(() => makeSimpleNode()),
    Limiter: MockLimiter,
    Analyser: MockAnalyser,
    Noise: MockNoise,
    Gain: vi.fn((v = 0) => makeGain(v)),
    Loop: vi.fn(() => ({
      start: vi.fn(function (this: unknown) {
        return this;
      }),
      dispose: vi.fn(),
    })),
  };
});

import { advanceStepCursor, audioEngine, type StepCursor } from './audioEngine';
import { MELODY_INSTRUMENTS } from './melodyInstruments';

describe('audioEngine audit', () => {
  beforeEach(() => {
    mockState.limiterThresholds.length = 0;
    mockState.noiseInstances.length = 0;
    mockState.gainInstances.length = 0;
    mockState.analyserConnections.length = 0;
    mockState.bellCalls.triggerAttack.length = 0;
    mockState.bellCalls.triggerRelease.length = 0;
    mockState.bellCalls.triggerAttackRelease.length = 0;
    mockState.bellCalls.releaseAll = 0;
    mockState.melodyPolySynths.length = 0;
    mockState.playerLoads.length = 0;
    useLabStore.getState().loadPreset('late-night-walk');
  });

  afterEach(() => {
    audioEngine.dispose();
  });

  it('schedules 3.5 + 0.5 beats, manual bass and polyphonic 16ths on the same clock', async () => {
    const store = useLabStore.getState();
    const slots = store.slots
      .slice(0, 2)
      .map((s, i) => ({ ...s, beats: i ? 0.5 : 3.5 }));
    useLabStore.setState({
      slots,
      bpm: 120,
      humanize: { ...store.humanize, strumMs: 0, timingJitterMs: 0, swing: 0 },
    });
    const play = vi.spyOn(ModularPolySynth.prototype, 'triggerAttackRelease');
    try {
      await audioEngine.start();
      for (let i = 0; i < 14; i++) mockState.tick(10 + i / 8);
      expect(useLabStore.getState().activeSlotIndex).toBe(0);
      play.mockClear();
      mockState.tick(11.75);
      expect(useLabStore.getState().activeSlotIndex).toBe(1);
      expect(play.mock.calls.length).toBeGreaterThan(2);
      expect(play.mock.calls.every((c) => c[2] === 11.75)).toBe(true);
      const note = {
        id: 'x',
        midi: 40,
        startBeat: 3.75,
        durationBeats: 0.25,
        velocity: 0.64,
      };
      store.setRoll('chords', [note]);
      store.setRoll('melody', [
        { ...note, midi: 69 },
        { ...note, id: 'y', midi: 72 },
      ]);
      play.mockClear();
      mockState.tick(11.875);
      expect(play.mock.calls).toEqual(
        [40, 69, 72].map((m) => [m, 0.125, 11.875, 0.64]),
      );
      mockState.tick(12);
      expect(useLabStore.getState().playhead.beat).toBe(0);
    } finally {
      play.mockRestore();
    }
  });

  it('schedules mixed pad durations [2, 4, 1, 2] accurately without drift', () => {
    const durations = [2, 4, 1, 2];
    let cursor: StepCursor = { slotIndex: 0, beatsElapsed: 0 };
    const triggers: Array<number | null> = [];

    for (let beat = 0; beat < 10; beat++) {
      const res = advanceStepCursor(cursor, durations);
      triggers.push(res.triggerSlotIndex);
      cursor = res.nextCursor;
    }

    expect(triggers).toEqual([0, null, 1, null, null, null, 2, 3, null, 0]);
  });

  it('advances cleanly when active pad duration is shortened live', () => {
    // Playing pad 0 at beat 2 of 4, then user shortens pad 0 from 4 beats to 2 beats
    const liveEditedDurations = [2, 4, 4, 4];
    const res = advanceStepCursor(
      { slotIndex: 0, beatsElapsed: 2 },
      liveEditedDurations,
    );

    expect(res.triggerSlotIndex).toBe(1);
    expect(res.nextCursor).toEqual({ slotIndex: 1, beatsElapsed: 1 });
  });

  it('wraps cleanly to slot 0 when the currently playing last pad is removed live', () => {
    const shortenedSlots = [4, 4, 4, 4];
    const res = advanceStepCursor(
      { slotIndex: 4, beatsElapsed: 1 },
      shortenedSlots,
    );

    expect(res.triggerSlotIndex).toBe(0);
    expect(res.nextCursor).toEqual({ slotIndex: 0, beatsElapsed: 1 });
  });

  it('wires Tone.Limiter(-1) before Destination and completely silences vinyl noises on stop()', async () => {
    await audioEngine.start();

    expect(mockState.limiterThresholds).toContain(-1);
    expect(mockState.analyserConnections).toContain(mockState.destinationMock);
    expect(mockState.noiseInstances).toHaveLength(2);
    expect(mockState.noiseInstances.every((n) => n.state === 'started')).toBe(
      true,
    );

    audioEngine.stop();

    for (const noise of mockState.noiseInstances) {
      expect(noise.stop).toHaveBeenCalled();
      expect(noise.state).toBe('stopped');
    }

    for (const gainNode of mockState.gainInstances) {
      expect(gainNode.gain.cancelScheduledValues).toHaveBeenCalled();
      expect(gainNode.gain.setValueAtTime).toHaveBeenCalledWith(0, 10);
      expect(gainNode.gain.value).toBe(0);
    }
  });

  it('triggers and releases live melody notes in Standby and Play without stuck notes', async () => {
    // Fast tap in Standby before initialization finishes
    const tapPromise = audioEngine.triggerLiveMelodyAttack('C5', 0.8);
    audioEngine.triggerLiveMelodyRelease('C5');
    await tapPromise;
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(0);

    // Sustained polyphonic notes in Standby and during Play
    await audioEngine.triggerLiveMelodyAttack('E5', 0.78);
    await audioEngine.start();
    await audioEngine.triggerLiveMelodyAttack('G5', 0.78);
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(2);

    audioEngine.triggerLiveMelodyRelease('E5');
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(1);

    audioEngine.releaseAllLiveMelody();
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(0);
  });

  it('replaces the previous pad preview instead of stacking full chords', async () => {
    const [first, second] = useLabStore.getState().slots;
    await audioEngine.previewChord(second.id);
    const count = audioEngine.getSynthVoiceCount('chords');
    expect(count).toBeGreaterThan(0);
    await audioEngine.previewChord(first.id);
    await audioEngine.previewChord(second.id);
    expect(audioEngine.getSynthVoiceCount('chords')).toBe(count);
    expect(audioEngine.getSynthVoiceCount('bass')).toBe(1);
  });

  it('does not double-trigger a held key or cut it when disabling the sequence', async () => {
    const store = useLabStore.getState();
    store.setMelody({ enabled: true });
    await audioEngine.triggerLiveMelodyAttack('C5');
    await audioEngine.triggerLiveMelodyAttack('C5');
    store.setMelody({ enabled: false });
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(1);
    audioEngine.triggerLiveMelodyRelease('C5');
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(0);
  });

  it('switches cleanly across all 6 melody instruments and disposes synths cleanly', async () => {
    await audioEngine.triggerLiveMelodyAttack('C5', 0.8);
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(1);
    audioEngine.triggerLiveMelodyRelease('C5');

    for (const preset of MELODY_INSTRUMENTS.slice(1)) {
      useLabStore.getState().setMelody({ instrument: preset.id });
      await audioEngine.triggerLiveMelodyAttack('E5', 0.78);
      expect(audioEngine.getSynthVoiceCount('melody')).toBe(1);
      audioEngine.triggerLiveMelodyRelease('E5');
      expect(audioEngine.getSynthVoiceCount('melody')).toBe(0);
    }

    await audioEngine.auditionSynth('chords');
    expect(audioEngine.getSynthVoiceCount('chords')).toBeGreaterThan(0);

    audioEngine.dispose();
    expect(audioEngine.getSynthVoiceCount('melody')).toBe(0);
    expect(audioEngine.getSynthVoiceCount('chords')).toBe(0);
    expect(audioEngine.getSynthTrackedCount('chords')).toBe(0);
  });
});
