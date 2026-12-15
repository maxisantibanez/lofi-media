import * as Tone from 'tone';
import {
  clamp,
  createManagedPlugin,
  makeBitcrushCurve,
  rampParam,
  safeDisconnect,
} from '../dspUtils';
import type { FxDspNode } from '../types';

const workletLoadsByContext = new WeakMap<
  object,
  Map<string, Promise<boolean>>
>();

async function ensureWorkletLoaded(
  rawContext: unknown,
  url: string,
): Promise<boolean> {
  if (!rawContext || typeof rawContext !== 'object') return false;
  const audioCtx = rawContext as {
    audioWorklet?: { addModule?: (moduleUrl: string) => Promise<void> };
  };
  if (typeof audioCtx.audioWorklet?.addModule !== 'function') return false;

  let byUrl = workletLoadsByContext.get(rawContext);
  if (!byUrl) {
    byUrl = new Map();
    workletLoadsByContext.set(rawContext, byUrl);
  }
  let pending = byUrl.get(url);
  if (!pending) {
    pending = audioCtx.audioWorklet
      .addModule(url)
      .then(() => true)
      .catch(() => false);
    byUrl.set(url, pending);
  }
  return pending;
}

export function createBitcrusherPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin('bitcrusher', initialParams, initialBpm, (ctx) => {
    const dryGain = new Tone.Gain(0);
    const wetGain = new Tone.Gain(1);
    const fallbackGain = new Tone.Gain(1);
    const workletGain = new Tone.Gain(0);

    const initialBits = clamp(initialParams.bitDepth ?? 10, 4, 16);
    const shaper = new Tone.WaveShaper(makeBitcrushCurve(initialBits));
    const aliasFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: 12000,
      Q: 0.9,
      rolloff: -12,
    });

    ctx.innerIn.connect(dryGain);
    dryGain.connect(ctx.innerOut);

    ctx.innerIn.chain(shaper, aliasFilter, fallbackGain, wetGain, ctx.innerOut);

    let workletNode: AudioWorkletNode | null = null;
    let workletReady = false;
    let disposed = false;
    let lastBits = initialBits;
    let latestParams: Readonly<Record<string, number>> = { ...initialParams };

    const syncWorkletParams = (params: Readonly<Record<string, number>>) => {
      if (!workletNode) return;
      const bits = clamp(params.bitDepth ?? 10, 4, 16);
      const rate = clamp(params.sampleRate ?? 0.35, 0, 1);
      const paramMap = workletNode.parameters as unknown as Map<
        string,
        AudioParam
      >;
      const bitParam = paramMap.get('bitDepth');
      const rateParam = paramMap.get('sampleRateReduction');
      const now = Tone.now();
      bitParam?.setValueAtTime(bits, now);
      rateParam?.setValueAtTime(rate, now);
    };

    const upgradeToWorklet = async () => {
      try {
        const toneCtx = Tone.getContext() as unknown as {
          rawContext?: unknown;
          createAudioWorkletNode?: (
            name: string,
            options?: Partial<AudioWorkletNodeOptions>,
          ) => AudioWorkletNode;
        };
        if (
          !toneCtx?.rawContext ||
          typeof toneCtx.createAudioWorkletNode !== 'function'
        ) {
          return;
        }
        const workletUrl = new URL('../bitcrusher.worklet.js', import.meta.url)
          .href;
        const ok = await ensureWorkletLoaded(toneCtx.rawContext, workletUrl);
        if (!ok || disposed) return;

        const node = toneCtx.createAudioWorkletNode('lofi-bitcrusher', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        if (disposed) {
          safeDisconnect(node);
          return;
        }

        Tone.connect(ctx.innerIn, node as unknown as Tone.InputNode);
        Tone.connect(node as unknown as Tone.ToneAudioNode, workletGain);
        workletGain.connect(wetGain);

        workletNode = node;
        workletReady = true;
        syncWorkletParams(latestParams);
        if (!ctx.isSilenced()) {
          fallbackGain.gain.rampTo(0, 0.02);
          workletGain.gain.rampTo(1, 0.02);
        }
      } catch {
        // Fallback shaper remains active if AudioWorklet is unavailable
      }
    };

    void upgradeToWorklet();

    return {
      extraGains: [dryGain, wetGain, fallbackGain, workletGain],
      disposables: [
        dryGain,
        wetGain,
        fallbackGain,
        workletGain,
        shaper,
        aliasFilter,
      ],
      update(params, _bpm, silenced) {
        latestParams = { ...params };
        const bits = clamp(params.bitDepth ?? 10, 4, 16);
        const rate = clamp(params.sampleRate ?? 0.35, 0, 1);
        const mix = clamp(params.mix ?? 0.85, 0, 1);

        if (Math.abs(bits - lastBits) >= 0.25) {
          shaper.curve = makeBitcrushCurve(bits);
          lastBits = bits;
        }
        const cutoff = 18000 * Math.pow(0.08, rate);
        rampParam(aliasFilter.frequency, cutoff, 0.03);
        syncWorkletParams(params);

        if (silenced) return;
        dryGain.gain.rampTo(1 - mix, 0.03);
        wetGain.gain.rampTo(mix, 0.03);
        fallbackGain.gain.rampTo(workletReady ? 0 : 1, 0.02);
        workletGain.gain.rampTo(workletReady ? 1 : 0, 0.02);
      },
      onDispose() {
        disposed = true;
        if (workletNode) {
          safeDisconnect(workletNode);
          workletNode = null;
        }
      },
    };
  });
}
