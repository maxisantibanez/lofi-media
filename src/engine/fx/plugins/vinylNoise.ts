import * as Tone from 'tone';
import {
  clamp,
  createManagedPlugin,
  makeRectifyCurve,
  rampParam,
} from '../dspUtils';
import type { FxDspNode } from '../types';

interface TexturePreset {
  readonly noiseType: 'pink' | 'white' | 'brown';
  readonly filterType: BiquadFilterType;
  readonly filterFreq: number;
  readonly filterQ: number;
  readonly bedLevel: number;
  readonly crackleHpFreq: number;
  readonly rainLfoDepth: number;
}

const TEXTURES: readonly TexturePreset[] = [
  // 0: Vinyl
  {
    noiseType: 'pink',
    filterType: 'bandpass',
    filterFreq: 1600,
    filterQ: 0.7,
    bedLevel: 0.55,
    crackleHpFreq: 4200,
    rainLfoDepth: 0,
  },
  // 1: Tape Hiss
  {
    noiseType: 'white',
    filterType: 'highpass',
    filterFreq: 2800,
    filterQ: 0.5,
    bedLevel: 0.45,
    crackleHpFreq: 5200,
    rainLfoDepth: 0,
  },
  // 2: Rain
  {
    noiseType: 'pink',
    filterType: 'bandpass',
    filterFreq: 1100,
    filterQ: 0.45,
    bedLevel: 0.78,
    crackleHpFreq: 2600,
    rainLfoDepth: 280,
  },
  // 3: Room
  {
    noiseType: 'brown',
    filterType: 'lowpass',
    filterFreq: 750,
    filterQ: 0.55,
    bedLevel: 0.68,
    crackleHpFreq: 3800,
    rainLfoDepth: 0,
  },
];

export function createVinylNoisePlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('vinyl-noise', initialParams, initialBpm, (ctx) => {
    const dryPass = new Tone.Gain(1);
    const bedGain = new Tone.Gain(0.55);
    const crackleGain = new Tone.Gain(0);
    const followScaleGain = new Tone.Gain(0);
    const noiseEnvGain = new Tone.Gain(1);
    const volumeGain = new Tone.Gain(0.04);
    const rainDepthGain = new Tone.Gain(0);

    const initialTexIdx = Math.round(clamp(initialParams.texture ?? 0, 0, 3));
    const initialTex = TEXTURES[initialTexIdx] ?? TEXTURES[0];

    const bedNoise = new Tone.Noise({
      type: initialTex.noiseType,
      fadeIn: 0.03,
      fadeOut: 0.03,
    });
    const textureFilter = new Tone.Filter({
      type: initialTex.filterType,
      frequency: initialTex.filterFreq,
      Q: initialTex.filterQ,
      rolloff: -12,
    });
    const toneFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: clamp(initialParams.tone ?? 3200, 600, 14000),
      Q: 0.65,
      rolloff: -12,
    });
    const crackleNoise = new Tone.Noise({
      type: 'white',
      fadeIn: 0.01,
      fadeOut: 0.02,
    });
    const crackleHp = new Tone.Filter({
      type: 'highpass',
      frequency: initialTex.crackleHpFreq,
      Q: 0.7,
      rolloff: -12,
    });

    const rainLfo = new Tone.LFO(0.22, -1, 1);
    rainLfo.connect(rainDepthGain);
    rainDepthGain.connect(textureFilter.frequency as unknown as Tone.InputNode);

    const rectifier = new Tone.WaveShaper(makeRectifyCurve(4.2));
    const envLp = new Tone.Filter({
      type: 'lowpass',
      frequency: 5,
      Q: 0.5,
      rolloff: -12,
    });

    // Dry passthrough
    ctx.innerIn.connect(dryPass);
    dryPass.connect(ctx.innerOut);

    // Bed + crackle noise path
    bedNoise.chain(textureFilter, toneFilter, bedGain, noiseEnvGain);
    crackleNoise.chain(crackleHp, crackleGain, noiseEnvGain);
    noiseEnvGain.chain(volumeGain, ctx.innerOut);

    // Envelope follower modulates noiseEnvGain.gain
    ctx.innerIn.chain(rectifier, envLp, followScaleGain);
    followScaleGain.connect(noiseEnvGain.gain as unknown as Tone.InputNode);

    const safeStart = (node: { state?: string; start: () => unknown }) => {
      try {
        if (node.state !== 'started') {
          node.start();
        }
      } catch {
        // ignore mock/context errors
      }
    };
    const safeStop = (node: { state?: string; stop: () => unknown }) => {
      try {
        if (node.state === 'started') {
          node.stop();
        }
      } catch {
        // ignore mock/context errors
      }
    };

    if (!ctx.isSilenced()) {
      safeStart(bedNoise);
      safeStart(crackleNoise);
      safeStart(rainLfo);
    }

    let currentTexture = initialTexIdx;
    let lastNoiseType = initialTex.noiseType;
    let currentVolume = clamp(initialParams.volume ?? 0.3, 0, 1);
    let currentFollow = (initialParams.follow ?? 1) >= 0.5;

    return {
      extraGains: [
        dryPass,
        bedGain,
        crackleGain,
        followScaleGain,
        noiseEnvGain,
        volumeGain,
        rainDepthGain,
      ],
      disposables: [
        dryPass,
        bedGain,
        crackleGain,
        followScaleGain,
        noiseEnvGain,
        volumeGain,
        rainDepthGain,
        bedNoise,
        textureFilter,
        toneFilter,
        crackleNoise,
        crackleHp,
        rainLfo,
        rectifier,
        envLp,
      ],
      update(params, _bpm, silenced) {
        const texIdx = Math.round(clamp(params.texture ?? 0, 0, 3));
        const cfg = TEXTURES[texIdx] ?? TEXTURES[0];
        const tone = clamp(params.tone ?? 3200, 600, 14000);
        const volume = clamp(params.volume ?? 0.3, 0, 1);
        const follow = (params.follow ?? 1) >= 0.5;

        currentTexture = texIdx;
        currentVolume = volume;
        currentFollow = follow;

        if (cfg.noiseType !== lastNoiseType) {
          bedNoise.type = cfg.noiseType;
          lastNoiseType = cfg.noiseType;
        }
        textureFilter.type = cfg.filterType;
        rampParam(textureFilter.frequency, cfg.filterFreq, 0.04);
        rampParam(textureFilter.Q, cfg.filterQ, 0.04);
        rampParam(toneFilter.frequency, tone, 0.04);
        rampParam(crackleHp.frequency, cfg.crackleHpFreq, 0.04);

        if (silenced) return;
        dryPass.gain.rampTo(1, 0.02);
        bedGain.gain.rampTo(cfg.bedLevel, 0.03);
        rainDepthGain.gain.rampTo(cfg.rainLfoDepth, 0.04);
        noiseEnvGain.gain.rampTo(follow ? 0 : 1, 0.03);
        followScaleGain.gain.rampTo(follow ? 1.35 : 0, 0.03);
        volumeGain.gain.rampTo(volume * 0.14, 0.03);
      },
      onTransportStep(_stepIndex, time) {
        if (currentVolume <= 0.02) return;
        if (currentTexture === 0 && Math.random() < 0.22) {
          const amp = 0.18 + Math.random() * 0.28;
          crackleGain.gain.cancelScheduledValues(time);
          crackleGain.gain.setValueAtTime(0, time);
          crackleGain.gain.linearRampToValueAtTime(amp, time + 0.002);
          crackleGain.gain.linearRampToValueAtTime(0, time + 0.012);
        } else if (currentTexture === 2 && Math.random() < 0.45) {
          const amp = 0.06 + Math.random() * 0.14;
          crackleGain.gain.cancelScheduledValues(time);
          crackleGain.gain.setValueAtTime(0, time);
          crackleGain.gain.linearRampToValueAtTime(amp, time + 0.004);
          crackleGain.gain.linearRampToValueAtTime(0, time + 0.026);
        }
      },
      getTelemetry() {
        if (ctx.isSilenced() || !ctx.isEnabled()) return 0;
        return clamp(currentVolume * (currentFollow ? 0.85 : 1), 0, 1);
      },
      onSilence() {
        safeStop(bedNoise);
        safeStop(crackleNoise);
      },
      onRestore() {
        safeStart(bedNoise);
        safeStart(crackleNoise);
        safeStart(rainLfo);
      },
      onDispose() {
        safeStop(bedNoise);
        safeStop(crackleNoise);
        safeStop(rainLfo);
      },
    };
  });
}
