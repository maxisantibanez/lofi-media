import type { SynthTrackId } from '../types/fx';
import type {
  MacroTarget,
  ModRoute,
  OscillatorConfig,
  SynthPatch,
} from '../types/synth';
import { makeStandardMacros } from './synthMacros';

type Adsr = [attack: number, decay: number, sustain: number, release: number];
type Route = [ModRoute['source'], ModRoute['destination'], number];
interface Recipe {
  a: Partial<OscillatorConfig>;
  b?: Partial<OscillatorConfig>;
  sub?: Partial<SynthPatch['sub']>;
  noise?: Partial<SynthPatch['noise']>;
  filter: Partial<SynthPatch['filter']>;
  amp: Adsr;
  mod?: Adsr;
  lfo?: Partial<SynthPatch['lfo1']>;
  routes?: Route[];
  voicing?: Partial<SynthPatch['voicing']>;
  drift?: number;
  knobs: [Knob, Knob];
}
type Knob = [name: string, target: MacroTarget, min: number, max: number];

const adsr = ([attackSec, decaySec, sustain, releaseSec]: Adsr) => ({
  attackSec,
  decaySec,
  sustain,
  releaseSec,
});
const OSC: OscillatorConfig = {
  enabled: true,
  wavetable: 'saw',
  wtPos: 0.5,
  octave: 0,
  semitone: 0,
  fineCents: 0,
  level: 0.8,
  warpMode: 'none',
  warpAmount: 0,
};

function build(
  track: SynthTrackId,
  id: string,
  name: string,
  r: Recipe,
): SynthPatch {
  const base = {
    oscA: { ...OSC, ...r.a },
    oscB: { ...OSC, enabled: !!r.b, level: 0.4, ...r.b },
    sub: {
      enabled: !!r.sub,
      shape: 'sine' as const,
      octave: -1 as const,
      level: 0.4,
      ...r.sub,
    },
    noise: {
      enabled: !!r.noise,
      type: 'tape-air' as const,
      mode: 'loop' as const,
      level: 0.08,
      ...r.noise,
    },
    randomPhase: true,
    analogDrift: r.drift ?? 0.25,
    filter: {
      type: 'lowpass12' as const,
      cutoffHz: 3000,
      resonance: 0.9,
      drive: 0.1,
      keytrack: 0.3,
      routing: { a: true, b: true, sub: false, noise: true },
      ...r.filter,
    },
    env1: adsr(r.amp),
    env2: adsr(r.mod ?? [0.004, 0.25, 0, 0.25]),
    lfo1: {
      shape: 'sine' as const,
      rateHz: 0.6,
      syncRate: 'free' as const,
      mode: 'free' as const,
      riseSec: 0,
      ...r.lfo,
    },
    lfo2: {
      shape: 'triangle' as const,
      rateHz: 3,
      syncRate: 'free' as const,
      mode: 'free' as const,
      riseSec: 0,
    },
    voicing: {
      mode: track === 'bass' ? ('mono' as const) : ('poly' as const),
      maxVoices: track === 'chords' ? 8 : track === 'melody' ? 6 : 1,
      glideSec: 0,
      legato: false,
      velocityToCutoff: 0.4,
      stereoWidth: track === 'bass' ? 0 : 0.35,
      ...r.voicing,
    },
  };
  const current: Record<MacroTarget, number> = {
    cutoffHz: base.filter.cutoffHz,
    resonance: base.filter.resonance,
    filterDrive: base.filter.drive,
    oscAWtPos: base.oscA.wtPos,
    oscBWtPos: base.oscB.wtPos,
    oscBLevel: base.oscB.level,
    oscAWarp: base.oscA.warpAmount,
    oscBWarp: base.oscB.warpAmount,
    subLevel: base.sub.level,
    noiseLevel: base.noise.level,
    analogDrift: base.analogDrift,
    stereoWidth: base.voicing.stereoWidth,
    env1Attack: base.env1.attackSec,
    env1Release: base.env1.releaseSec,
    env2Decay: base.env2.decaySec,
    lfo1Rate: base.lfo1.rateHz,
  };
  const [m2, m3] = r.knobs.map(([label, target, min, max]) => ({
    name: label,
    target,
    min,
    max,
    cur: current[target],
  }));
  return {
    id,
    name,
    track,
    ...base,
    modMatrix: (r.routes ?? []).map(([source, destination, amount], i) => ({
      id: `mod-${i + 1}`,
      source,
      destination,
      amount,
    })),
    macros: makeStandardMacros(base, { m2, m3 }),
  };
}

const PICK: Knob = ['PICK', 'oscAWtPos', 0, 1];
const DRIFT: Knob = ['DRIFT', 'analogDrift', 0, 0.85];
const DRIVE: Knob = ['DRIVE', 'filterDrive', 0, 0.85];
const DECAY: Knob = ['DECAY', 'env2Decay', 0.05, 0.9];
const RELEASE: Knob = ['TAIL', 'env1Release', 0.05, 2.5];

export const MODERN_CHORD_PRESETS: readonly SynthPatch[] = [
  build('chords', 'tape-electric', 'Tape Electric Guitar', {
    a: { wavetable: 'electric', wtPos: 0.5, level: 1 },
    filter: { cutoffHz: 3600, drive: 0.16 },
    amp: [0.002, 3, 0.8, 0.35],
    lfo: { rateHz: 0.7 },
    routes: [['lfo1', 'finePitch', 0.05], ['random', 'pan', 0.18]],
    voicing: { stereoWidth: 0.55 },
    knobs: [PICK, DRIVE],
  }),
  build('chords', 'bossa-nylon', 'Bossa Nylon Guitar', {
    a: { wavetable: 'nylon', wtPos: 0.45, level: 1 },
    noise: { type: 'key-click', mode: 'one-shot', level: 0.12 },
    filter: { cutoffHz: 4200, drive: 0.04 },
    amp: [0.002, 3, 0.85, 0.28],
    routes: [['random', 'pan', 0.14]],
    voicing: { stereoWidth: 0.2 },
    knobs: [PICK, ['FINGER', 'noiseLevel', 0, 0.6]],
  }),
  build('chords', 'muted-chops', 'Muted Guitar Chops', {
    a: { wavetable: 'muted', wtPos: 0.6, level: 1 },
    filter: { cutoffHz: 3200, resonance: 1.6, drive: 0.24 },
    amp: [0.002, 1, 0.9, 0.12],
    mod: [0.002, 0.12, 0, 0.1],
    routes: [['env2', 'cutoff', 0.25], ['random', 'pan', 0.25]],
    knobs: [PICK, DRIVE],
  }),
  build('chords', 'chorus-guitar', 'Chorus Guitar Haze', {
    a: { wavetable: 'electric', wtPos: 0.35, level: 0.85, fineCents: -6 },
    b: { wavetable: 'electric', wtPos: 0.8, level: 0.5, fineCents: 8, octave: 1 },
    noise: { level: 0.03 },
    filter: { cutoffHz: 2900 },
    amp: [0.02, 4, 0.9, 1.1],
    lfo: { rateHz: 0.45 },
    routes: [['lfo1', 'finePitch', 0.08]],
    voicing: { stereoWidth: 0.95 },
    knobs: [['SHINE', 'oscBLevel', 0, 0.9], RELEASE],
  }),
  build('chords', 'neon-saws', 'Neon Saws', {
    a: { wavetable: 'saw', wtPos: 0.8, fineCents: -12, level: 0.62 },
    b: { wavetable: 'saw', wtPos: 0.8, fineCents: 12, level: 0.62 },
    filter: { type: 'lowpass24', cutoffHz: 1700, resonance: 1.3, drive: 0.12 },
    amp: [0.03, 0.8, 0.7, 0.6],
    mod: [0.01, 0.5, 0.2, 0.4],
    routes: [['env2', 'cutoff', 0.3]],
    voicing: { stereoWidth: 0.9 },
    drift: 0.4,
    knobs: [['RES', 'resonance', 0.5, 9], DECAY],
  }),
  build('chords', 'future-stab', 'Future Stab', {
    a: { wavetable: 'digital', wtPos: 0.4, fineCents: -8, level: 0.6 },
    b: { wavetable: 'saw', wtPos: 0.6, fineCents: 9, level: 0.5 },
    sub: { level: 0.22 },
    filter: { type: 'lowpass24', cutoffHz: 1500, resonance: 2.2, drive: 0.25 },
    amp: [0.003, 0.4, 0.35, 0.25],
    mod: [0.002, 0.22, 0, 0.2],
    routes: [['env2', 'cutoff', 0.5]],
    voicing: { stereoWidth: 0.7 },
    knobs: [DECAY, DRIVE],
  }),
  build('chords', 'glass-pad', 'Glass Pad', {
    a: { wavetable: 'glass', wtPos: 0.4, level: 0.6 },
    b: { wavetable: 'triangle', wtPos: 0.3, fineCents: 7, level: 0.5 },
    noise: { level: 0.05 },
    filter: { cutoffHz: 2600 },
    amp: [0.35, 1.2, 0.75, 1.6],
    lfo: { rateHz: 0.25 },
    routes: [['lfo1', 'cutoff', 0.22], ['lfo1', 'finePitch', 0.05]],
    voicing: { stereoWidth: 0.9 },
    knobs: [['ATTACK', 'env1Attack', 0.01, 1.2], RELEASE],
  }),
  build('chords', 'ghost-choir', 'Ghost Choir', {
    a: { wavetable: 'choir', wtPos: 0.25, fineCents: -7, level: 0.7 },
    b: { wavetable: 'choir', wtPos: 0.7, fineCents: 8, level: 0.45 },
    noise: { type: 'pink', level: 0.06 },
    filter: { cutoffHz: 2300 },
    amp: [0.18, 1, 0.8, 1.1],
    lfo: { rateHz: 4.6, riseSec: 0.6 },
    routes: [['lfo1', 'finePitch', 0.07]],
    voicing: { stereoWidth: 0.8 },
    drift: 0.45,
    knobs: [['VOWEL', 'oscAWtPos', 0, 1], DRIFT],
  }),
  build('chords', 'broken-cassette', 'Broken Cassette Keys', {
    a: { wavetable: 'rhodes', wtPos: 0.7, level: 0.75, warpMode: 'fm', warpAmount: 0.12 },
    b: { wavetable: 'digital', wtPos: 0.2, level: 0.2, octave: 1 },
    noise: { type: 'pink', level: 0.05 },
    filter: { type: 'lowpass24', cutoffHz: 1700, drive: 0.4 },
    amp: [0.006, 1.1, 0.35, 0.6],
    lfo: { rateHz: 5.2 },
    routes: [['lfo1', 'finePitch', 0.14], ['lfo1', 'level', 0.12]],
    drift: 0.75,
    knobs: [['FLUTTER', 'lfo1Rate', 0.3, 11], DRIVE],
  }),
  build('chords', 'hyper-pluck', 'Hyper Pluck', {
    a: { wavetable: 'square', wtPos: 0.7, level: 0.95, warpMode: 'pwm', warpAmount: 0.35 },
    b: { wavetable: 'digital', wtPos: 0.7, level: 0.6, octave: 1, fineCents: 6 },
    filter: { type: 'lowpass24', cutoffHz: 1600, resonance: 3, drive: 0.15 },
    amp: [0.002, 0.5, 0.2, 0.35],
    mod: [0.002, 0.16, 0, 0.15],
    routes: [['env2', 'cutoff', 0.7], ['random', 'pan', 0.3]],
    voicing: { stereoWidth: 0.6 },
    knobs: [DECAY, ['RES', 'resonance', 0.5, 9]],
  }),
];

export const MODERN_MELODY_PRESETS: readonly SynthPatch[] = [
  build('melody', 'dream-guitar', 'Dream Guitar Lead', {
    a: { wavetable: 'electric', wtPos: 0.65, level: 1 },
    filter: { cutoffHz: 3400, drive: 0.3 },
    amp: [0.003, 4, 0.9, 0.55],
    lfo: { rateHz: 5, riseSec: 0.45, mode: 'trig' },
    routes: [['lfo1', 'finePitch', 0.13]],
    voicing: { stereoWidth: 0.6 },
    knobs: [PICK, DRIVE],
  }),
  build('melody', 'palm-mute', 'Palm Mute Riff', {
    a: { wavetable: 'muted', wtPos: 0.75, level: 1 },
    filter: { cutoffHz: 3800, resonance: 1.4, drive: 0.35 },
    amp: [0.002, 1, 0.9, 0.12],
    routes: [['random', 'pan', 0.2]],
    knobs: [PICK, DRIVE],
  }),
  build('melody', 'cyber-koto', 'Cyber Koto', {
    a: { wavetable: 'nylon', wtPos: 1, level: 0.9 },
    b: { wavetable: 'digital', wtPos: 0.6, level: 0.4, octave: 1 },
    filter: { cutoffHz: 5200, resonance: 1.4 },
    amp: [0.002, 1.5, 0.6, 0.5],
    routes: [['env2', 'finePitch', 0.3]],
    knobs: [PICK, ['BIT', 'oscBLevel', 0, 0.7]],
  }),
  build('melody', 'neon-lead', 'Neon Lead', {
    a: { wavetable: 'saw', wtPos: 0.7, fineCents: -9, level: 0.6 },
    b: { wavetable: 'square', wtPos: 0.6, fineCents: 9, level: 0.45 },
    filter: { type: 'lowpass24', cutoffHz: 2400, resonance: 1.8, drive: 0.2 },
    amp: [0.012, 0.6, 0.7, 0.3],
    lfo: { rateHz: 5.4, riseSec: 0.35, mode: 'trig' },
    routes: [['env2', 'cutoff', 0.25], ['lfo1', 'finePitch', 0.12]],
    voicing: { stereoWidth: 0.55 },
    knobs: [['RES', 'resonance', 0.5, 9], DRIFT],
  }),
  build('melody', 'pocket-8bit', 'Pocket 8-Bit', {
    a: { wavetable: 'square', wtPos: 1, level: 1, warpMode: 'pwm', warpAmount: 0.5 },
    filter: { cutoffHz: 4600, drive: 0.1 },
    amp: [0.002, 0.18, 0.35, 0.08],
    lfo: { rateHz: 6.5, riseSec: 0.2, mode: 'trig' },
    routes: [['lfo1', 'finePitch', 0.15]],
    voicing: { stereoWidth: 0.05 },
    drift: 0.08,
    knobs: [['PULSE', 'oscAWarp', 0, 0.95], DRIFT],
  }),
  build('melody', 'vocal-chop', 'Vocal Chop', {
    a: { wavetable: 'choir', wtPos: 0.5, level: 0.85 },
    b: { wavetable: 'vocal', wtPos: 0.4, level: 0.35, fineCents: 9 },
    noise: { type: 'pink', mode: 'one-shot', level: 0.1 },
    filter: { cutoffHz: 3000, resonance: 1.8 },
    amp: [0.02, 0.35, 0.5, 0.18],
    mod: [0.01, 0.2, 0, 0.1],
    routes: [['env2', 'wtPos', 0.4], ['env2', 'finePitch', -0.5]],
    voicing: { stereoWidth: 0.45 },
    knobs: [['VOWEL', 'oscAWtPos', 0, 1], DECAY],
  }),
  build('melody', 'glass-pluck', 'Glass Pluck', {
    a: { wavetable: 'glass', wtPos: 0.8, level: 1 },
    b: { wavetable: 'sine', wtPos: 0, level: 0.7, octave: -1 },
    filter: { cutoffHz: 5200 },
    amp: [0.002, 0.9, 0.18, 0.9],
    routes: [['random', 'pan', 0.35]],
    voicing: { stereoWidth: 0.75 },
    knobs: [['SHARD', 'oscAWtPos', 0, 1], RELEASE],
  }),
  build('melody', 'hologram-keys', 'Hologram Keys', {
    a: { wavetable: 'digital', wtPos: 0.3, level: 0.55, warpMode: 'fm', warpAmount: 0.18 },
    b: { wavetable: 'bell', wtPos: 0.5, level: 0.35, octave: 1, fineCents: -5 },
    filter: { cutoffHz: 3600 },
    amp: [0.004, 0.9, 0.3, 0.8],
    lfo: { rateHz: 4, syncRate: '1/8' },
    routes: [['lfo1', 'level', 0.3], ['env2', 'cutoff', 0.2]],
    voicing: { stereoWidth: 0.7 },
    knobs: [['FM', 'oscAWarp', 0, 0.85], RELEASE],
  }),
  build('melody', 'theremin-tape', 'Tape Theremin', {
    a: { wavetable: 'sine', wtPos: 0.3, level: 0.9 },
    noise: { level: 0.04 },
    filter: { cutoffHz: 3200, drive: 0.2 },
    amp: [0.05, 0.4, 0.9, 0.3],
    lfo: { rateHz: 5.6, riseSec: 0.3 },
    routes: [['lfo1', 'finePitch', 0.22]],
    voicing: { mode: 'mono', maxVoices: 1, glideSec: 0.09, legato: true },
    knobs: [['VIB', 'lfo1Rate', 2, 8], DRIVE],
  }),
];

export const MODERN_BASS_PRESETS: readonly SynthPatch[] = [
  build('bass', 'glide-808', 'Lo-Fi 808', {
    a: { wavetable: 'sine', wtPos: 0.35, level: 0.95 },
    noise: { type: 'key-click', mode: 'one-shot', level: 0.2 },
    filter: { cutoffHz: 1400, drive: 0.5, keytrack: 0 },
    amp: [0.002, 1.6, 0.35, 0.35],
    mod: [0.002, 0.07, 0, 0.05],
    routes: [['env2', 'cutoff', 0.4]],
    voicing: { glideSec: 0.07 },
    knobs: [DRIVE, RELEASE],
  }),
  build('bass', 'night-reese', 'Night Reese', {
    a: { wavetable: 'saw', wtPos: 0.7, fineCents: -16, level: 0.55 },
    b: { wavetable: 'saw', wtPos: 0.7, fineCents: 16, level: 0.55 },
    sub: { octave: 0, level: 0.45 },
    filter: { type: 'lowpass24', cutoffHz: 620, resonance: 1.6, drive: 0.35 },
    amp: [0.01, 0.6, 0.85, 0.2],
    lfo: { rateHz: 0.3 },
    routes: [['lfo1', 'cutoff', 0.3]],
    knobs: [DRIVE, ['SUB', 'subLevel', 0, 1]],
  }),
  build('bass', 'finger-bass', 'Finger Bass', {
    a: { wavetable: 'nylon', wtPos: 0.5, level: 1 },
    sub: { octave: 0, level: 0.3 },
    filter: { cutoffHz: 1500, drive: 0.25, keytrack: 0.1 },
    amp: [0.003, 2, 0.7, 0.14],
    knobs: [PICK, DRIVE],
  }),
  build('bass', 'muted-pick-bass', 'Muted Pick Bass', {
    a: { wavetable: 'muted', wtPos: 0.8, level: 1 },
    sub: { octave: 0, level: 0.35 },
    filter: { cutoffHz: 2100, drive: 0.35 },
    amp: [0.002, 0.7, 0.4, 0.1],
    knobs: [PICK, ['SUB', 'subLevel', 0, 1]],
  }),
  build('bass', 'fm-rubber', 'FM Rubber', {
    a: { wavetable: 'sine', wtPos: 0.2, level: 0.9, warpMode: 'fm', warpAmount: 0.4 },
    sub: { octave: 0, level: 0.25 },
    filter: { type: 'lowpass24', cutoffHz: 900, resonance: 2.4, drive: 0.2 },
    amp: [0.003, 0.5, 0.45, 0.12],
    mod: [0.002, 0.14, 0, 0.1],
    routes: [['env2', 'cutoff', 0.45]],
    knobs: [['RUBBER', 'oscAWarp', 0, 0.85], DECAY],
  }),
  build('bass', 'tape-acid', 'Tape Acid', {
    a: { wavetable: 'saw', wtPos: 1, level: 0.75 },
    filter: { type: 'lowpass24', cutoffHz: 480, resonance: 8, drive: 0.4 },
    amp: [0.003, 0.4, 0.5, 0.08],
    mod: [0.002, 0.2, 0, 0.1],
    routes: [['env2', 'cutoff', 0.6], ['velocity', 'cutoff', 0.2]],
    voicing: { glideSec: 0.05 },
    knobs: [['RES', 'resonance', 0.5, 14], DECAY],
  }),
  build('bass', 'synthwave-pulse', 'Synthwave Pulse', {
    a: { wavetable: 'square', wtPos: 0.6, level: 0.6, warpMode: 'pwm', warpAmount: 0.3 },
    b: { wavetable: 'saw', wtPos: 0.5, level: 0.4, fineCents: 8 },
    sub: { octave: 0, level: 0.35 },
    filter: { type: 'lowpass24', cutoffHz: 800, resonance: 1.8, drive: 0.25 },
    amp: [0.004, 0.35, 0.6, 0.1],
    mod: [0.002, 0.18, 0.1, 0.1],
    routes: [['env2', 'cutoff', 0.4]],
    knobs: [['PULSE', 'oscAWarp', 0, 0.95], DECAY],
  }),
];

/** Menu groups for every factory sound, old and new. */
export const PRESET_GROUPS: readonly (readonly [string, readonly string[]])[] = [
  ['Guitars', ['tape-electric', 'bossa-nylon', 'muted-chops', 'chorus-guitar', 'dream-guitar', 'palm-mute', 'cyber-koto', 'nylon-pluck', 'finger-bass', 'muted-pick-bass']],
  ['Keys', ['fm-rhodes', 'dusty-felt-piano', 'wurli-warm', 'lofi-organ', 'nylon-keys', 'broken-cassette', 'lofi-bell', 'jazz-vibes', 'wurli-lead', 'hologram-keys']],
  ['Pads and voices', ['juno-tape-pad', 'glass-pad', 'ghost-choir', 'vocal-chop', 'tape-flute', 'theremin-tape']],
  ['Synths', ['vhs-poly', 'neon-saws', 'future-stab', 'hyper-pluck', 'vhs-synth', 'neon-lead', 'pocket-8bit', 'glass-pluck']],
  ['Synth bass', ['sub-sine', 'warm-analog', 'tape-pluck', 'glide-808', 'night-reese', 'fm-rubber', 'tape-acid', 'synthwave-pulse']],
];
