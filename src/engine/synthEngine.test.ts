import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockAudio = vi.hoisted(() => {
  const createdOscs: Array<{
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const createdNodes: Array<{
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const makeNativeGain = () => {
    const g = {
      gain: makeParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    createdNodes.push(g);
    return g;
  };

  const makeNativeOsc = () => {
    const o = {
      type: 'sine',
      frequency: makeParam(440),
      detune: makeParam(0),
      setPeriodicWave: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    createdOscs.push(o);
    createdNodes.push(o);
    return o;
  };

  const makeBiquad = () => {
    const b = {
      type: 'lowpass',
      frequency: makeParam(2000),
      Q: makeParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    createdNodes.push(b);
    return b;
  };

  const makePanner = () => {
    const p = {
      pan: makeParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    createdNodes.push(p);
    return p;
  };

  const makeShaper = () => {
    const s = {
      curve: null as Float32Array | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    createdNodes.push(s);
    return s;
  };

  const makeBufferSource = () => {
    const b = {
      buffer: null as unknown,
      loop: false,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    createdOscs.push(b);
    createdNodes.push(b);
    return b;
  };

  const contextObj = {
    sampleRate: 44100,
    createGain: vi.fn(makeNativeGain),
    createOscillator: vi.fn(makeNativeOsc),
    createBiquadFilter: vi.fn(makeBiquad),
    createStereoPanner: vi.fn(makePanner),
    createWaveShaper: vi.fn(makeShaper),
    createBufferSource: vi.fn(makeBufferSource),
    createBuffer: vi.fn((_ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    })),
    createPeriodicWave: vi.fn((real: Float32Array, imag: Float32Array) => ({
      real,
      imag,
    })),
  };

  return {
    createdOscs,
    createdNodes,
    contextObj,
  };
});

vi.mock('tone', () => {
  const makeToneGain = (initial = 0) => {
    const g = {
      gain: {
        value: initial,
        rampTo: vi.fn((v: number) => {
          g.gain.value = v;
        }),
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn((v: number) => {
          g.gain.value = v;
        }),
      },
      connect: vi.fn(),
      chain: vi.fn(),
      disconnect: vi.fn(),
      dispose: vi.fn(),
    };
    return g;
  };

  return {
    now: vi.fn(() => 1),
    connect: vi.fn(),
    getContext: vi.fn(() => mockAudio.contextObj),
    Gain: vi.fn((v = 0) => makeToneGain(v)),
    Chorus: vi.fn(() => {
      const c = {
        wet: { rampTo: vi.fn(), value: 0 },
        start: vi.fn(() => c),
        connect: vi.fn(),
        disconnect: vi.fn(),
        dispose: vi.fn(),
      };
      return c;
    }),
  };
});

import * as Tone from 'tone';
import { PRESET_GROUPS } from '../data/modernPresets';
import {
  ALL_SYNTH_PRESETS,
  BASS_SYNTH_PRESETS,
  CHORD_SYNTH_PRESETS,
  MELODY_SYNTH_PRESETS,
  createDefaultSynthState,
  getSynthPreset,
  normalizeSynthPatch,
} from '../data/synthPresets';
import { MAX_MOD_ROUTES, TRACK_MAX_VOICES } from '../types/synth';
import { ModularPolySynth } from './synthEngine';
import { makeSoftClipCurve, makeTanhCurve } from './fx/dspUtils';
import { computeModOffsets, resolveMacros } from './synthMath';
import { getCachedPeriodicWave } from './wavetables';

describe('Serum-Lite Synth Engine & Factory Presets', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockAudio.createdOscs.length = 0;
    mockAudio.createdNodes.length = 0;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('provides valid, uniquely named and grouped factory presets within safe CPU & parameter bounds', () => {
    expect(CHORD_SYNTH_PRESETS).toHaveLength(17);
    expect(MELODY_SYNTH_PRESETS).toHaveLength(15);
    expect(BASS_SYNTH_PRESETS).toHaveLength(10);
    const ids = ALL_SYNTH_PRESETS.map((p) => p.id);
    expect(PRESET_GROUPS.flatMap(([, group]) => group).sort()).toEqual(ids.sort());
    expect(new Set(ids).size).toBe(ids.length);
    expect(ALL_SYNTH_PRESETS).toHaveLength(42);

    for (const preset of ALL_SYNTH_PRESETS) {
      expect(preset.macros).toHaveLength(4);
      expect(preset.modMatrix.length).toBeLessThanOrEqual(MAX_MOD_ROUTES);
      expect(preset.voicing.maxVoices).toBeLessThanOrEqual(
        TRACK_MAX_VOICES[preset.track],
      );

      const normalized = normalizeSynthPatch(preset, preset, preset.track);
      expect(normalized).toEqual(preset);

      const eff = resolveMacros(preset);
      expect(eff.cutoffHz).toBeGreaterThanOrEqual(40);
      expect(eff.cutoffHz).toBeLessThanOrEqual(18000);
      expect(eff.resonance).toBeGreaterThanOrEqual(0.3);
      expect(eff.resonance).toBeLessThanOrEqual(18);
      expect(eff.analogDrift).toBeGreaterThanOrEqual(0);
      expect(eff.analogDrift).toBeLessThanOrEqual(1);
    }

    const defaults = createDefaultSynthState('jazz-vibes');
    expect(defaults.chords.id).toBe('fm-rhodes');
    expect(defaults.melody.id).toBe('jazz-vibes');
    expect(defaults.bass.voicing.mode).toBe('mono');
  });

  it('evaluates Macros and Mod Matrix routes strictly within safe bounds', () => {
    const base = getSynthPreset('chords', 'fm-rhodes');
    const extremeMacros = {
      ...base,
      macros: [
        {
          id: 'macro-1',
          name: 'OVER',
          value: 2.5,
          bindings: [{ target: 'cutoffHz' as const, min: 100, max: 50000 }],
        },
        base.macros[1],
        base.macros[2],
        {
          id: 'macro-4',
          name: 'ZERO',
          value: -1,
          bindings: [{ target: 'stereoWidth' as const, min: -0.5, max: 2 }],
        },
      ] as typeof base.macros,
    };
    const eff = resolveMacros(extremeMacros);
    expect(eff.cutoffHz).toBe(18000);
    expect(eff.stereoWidth).toBe(0);

    const mods = computeModOffsets(
      [
        { id: '1', source: 'env2', destination: 'cutoff', amount: 2 },
        { id: '2', source: 'velocity', destination: 'cutoff', amount: 1 },
        { id: '3', source: 'lfo1', destination: 'finePitch', amount: 8 },
        { id: '4', source: 'random', destination: 'pan', amount: -3 },
      ],
      { env2: 1, velocity: 1, lfo1: 5, random: 2 },
    );
    expect(mods.cutoffOctaves).toBe(4);
    expect(mods.finePitchCents).toBe(240);
    expect(mods.pan).toBe(-1);
  });

  it('caches precomputed PeriodicWaves across voices and warp buckets', () => {
    const ctx = {
      createPeriodicWave: vi.fn((real: Float32Array, imag: Float32Array) => ({
        real,
        imag,
      })),
    };

    const w1 = getCachedPeriodicWave(ctx, 'rhodes', 0.35, 'pwm', 0.25);
    const w2 = getCachedPeriodicWave(ctx, 'rhodes', 0.35, 'pwm', 0.25);
    const w3 = getCachedPeriodicWave(ctx, 'rhodes', 0.85, 'pwm', 0.25);
    expect(w1).toBe(w2);
    expect(w3).not.toBe(w1);
    expect(ctx.createPeriodicWave).toHaveBeenCalledTimes(2);
  });

  it('keeps small signals at unity through the factory drive, tape and clipper', () => {
    const curves = [
      makeTanhCurve(0.14 * 0.85, 0.12, 4097),
      makeTanhCurve(0.22 * 0.48, 0.06, 4097),
      makeSoftClipCurve(0.18, 0.55, 4097),
    ];
    for (const curve of curves) {
      expect(curve[2048]).toBe(0);
      expect(curve[2048 + 128]).toBeCloseTo(0.0625, 3);
      expect(curve[2048 - 128]).toBeCloseTo(-0.0625, 3);
    }
  });

  it('holds the actual ADSR level at note-off rather than the scheduling-time gain', () => {
    const patch = getSynthPreset('chords', 'fm-rhodes');
    const synth = new ModularPolySynth('chords', patch, new Tone.Gain(1));
    const amp = () => mockAudio.contextObj.createGain.mock.results
      .map(result => result.value.gain)
      .reverse().find(gain => gain.exponentialRampToValueAtTime.mock.calls.length);
    synth.triggerAttackRelease(60, 2, 1, 0.8);
    const long = amp();
    const sustain = long.exponentialRampToValueAtTime.mock.calls[0][0];
    expect(long.setValueAtTime).toHaveBeenCalledWith(sustain, 3);
    synth.triggerAttackRelease(64, 0.1, 1, 0.8);
    const short = amp();
    const [releaseLevel, time] = short.exponentialRampToValueAtTime.mock.calls[1];
    expect(time).toBeCloseTo(1.1);
    expect(releaseLevel).toBeGreaterThan(sustain);
    expect(releaseLevel).toBeLessThan(short.linearRampToValueAtTime.mock.calls[0][0]);
    synth.dispose();
  });

  it('separates previews, held keys and scheduled notes even at identical pitches', () => {
    const synth = new ModularPolySynth('melody', MELODY_SYNTH_PRESETS[0], new Tone.Gain(1));
    synth.triggerAttack(72);
    synth.triggerAttackRelease(72, 1);
    synth.triggerAttackRelease(72, 1, 1, 0.8, 'preview');
    expect(synth.getActiveVoiceCount()).toBe(3);
    synth.endPreview();
    expect(synth.getActiveVoiceCount()).toBe(2);
    synth.endSequence();
    expect(synth.getActiveVoiceCount()).toBe(1);
    synth.triggerRelease(72);
    expect(synth.getActiveVoiceCount()).toBe(0);
    vi.advanceTimersByTime(6500);
    expect(synth.getTrackedVoiceCount()).toBe(0);
    synth.dispose();
  });

  it('releases the last mono note when keys are lifted in attack order', () => {
    const synth = new ModularPolySynth('bass', BASS_SYNTH_PRESETS[0], new Tone.Gain(1));
    synth.triggerAttackRelease('C2', 1);
    synth.triggerAttack('E2');
    synth.triggerAttack('G2');
    synth.triggerRelease('E2');
    expect(synth.getActiveVoiceCount()).toBe(1);
    synth.triggerRelease('G2');
    expect(synth.getActiveVoiceCount()).toBe(0);
    synth.dispose();
  });

  it('does not dispose the first note while the audio clock is stalled', () => {
    const rawContext = { currentTime: 0 };
    const context = Object.assign({}, mockAudio.contextObj, { rawContext });
    vi.mocked(Tone.getContext).mockReturnValue(context as unknown as Tone.BaseContext);
    try {
      const synth = new ModularPolySynth('melody', MELODY_SYNTH_PRESETS[0], new Tone.Gain(1));
      synth.triggerAttack(69, 0);
      synth.triggerRelease(69, 0);
      const amp = mockAudio.contextObj.createGain.mock.results
        .map(result => result.value.gain)
        .find(gain => gain.exponentialRampToValueAtTime.mock.calls.length);
      expect(amp.exponentialRampToValueAtTime.mock.calls[1][1]).toBeCloseTo(0.04);
      vi.advanceTimersByTime(2000);
      expect(synth.getTrackedVoiceCount()).toBe(1);
      rawContext.currentTime = 2;
      vi.advanceTimersByTime(2000);
      expect(synth.getTrackedVoiceCount()).toBe(0);
      synth.dispose();
    } finally {
      vi.mocked(Tone.getContext).mockReturnValue(mockAudio.contextObj as unknown as Tone.BaseContext);
    }
  });

  it('enforces maxVoices voice stealing (8/6/1), mono glide stack, and cleans up all nodes on release & dispose', () => {
    const dest = new Tone.Gain(1);

    // Chords cap = 8 voices
    const chordsPatch = getSynthPreset('chords', 'fm-rhodes');
    const chordsSynth = new ModularPolySynth('chords', chordsPatch, dest, 84);
    const synthLevelNodeCount = mockAudio.createdNodes.length;
    for (let i = 0; i < 12; i++) {
      chordsSynth.triggerAttack(48 + i, 1 + i * 0.01, 0.8);
    }
    expect(chordsSynth.getActiveVoiceCount()).toBe(8);

    // Stolen voices disconnect cleanly after short crossfade timer
    vi.advanceTimersByTime(200);
    expect(chordsSynth.getTrackedVoiceCount()).toBe(8);

    chordsSynth.releaseAll(2);
    expect(chordsSynth.getActiveVoiceCount()).toBe(0);

    vi.advanceTimersByTime(2200);
    expect(chordsSynth.getTrackedVoiceCount()).toBe(0);
    for (const osc of mockAudio.createdOscs) {
      expect(osc.stop).toHaveBeenCalled();
    }
    for (const node of mockAudio.createdNodes.slice(synthLevelNodeCount)) {
      expect(node.disconnect).toHaveBeenCalled();
    }

    // Bass cap = 1 voice with mono stack glide on held release
    mockAudio.createdOscs.length = 0;
    const bassPatch = getSynthPreset('bass', 'warm-analog');
    const bassSynth = new ModularPolySynth('bass', bassPatch, dest, 84);
    bassSynth.triggerAttack('E2', 2, 0.85);
    bassSynth.triggerAttack('G2', 2.1, 0.85);
    expect(bassSynth.getActiveVoiceCount()).toBe(1);
    bassSynth.triggerRelease('G2', 2.2);
    expect(bassSynth.getActiveVoiceCount()).toBe(1); // still holding E2
    bassSynth.triggerRelease('E2', 2.4);
    expect(bassSynth.getActiveVoiceCount()).toBe(0);

    vi.advanceTimersByTime(2200);
    expect(bassSynth.getTrackedVoiceCount()).toBe(0);

    // Silence zeros voices & rejects triggers until restore()
    chordsSynth.triggerAttack('C4', 3, 0.8);
    expect(chordsSynth.getActiveVoiceCount()).toBe(1);
    chordsSynth.silence(3.1);
    expect(chordsSynth.getActiveVoiceCount()).toBe(0);
    chordsSynth.triggerAttack('D4', 3.2, 0.8);
    expect(chordsSynth.getActiveVoiceCount()).toBe(0);
    chordsSynth.restore();
    chordsSynth.triggerAttack('D4', 3.3, 0.8);
    expect(chordsSynth.getActiveVoiceCount()).toBe(1);

    chordsSynth.dispose();
    bassSynth.dispose();
    for (const node of mockAudio.createdNodes) {
      expect(node.disconnect).toHaveBeenCalled();
    }
  });
});
