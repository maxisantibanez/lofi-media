import * as Tone from 'tone';
import {
  clamp,
  createManagedPlugin,
  dbToGain,
  ensureWorkletLoaded,
  makeSoftClipCurve,
  rampParam,
  safeDisconnect,
} from '../dspUtils';
import type { FxDspNode } from '../types';

export function createTransientShaperPlugin(
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
): FxDspNode {
  return createManagedPlugin(
    'transient-shaper',
    initialParams,
    initialBpm,
    (ctx) => {
      const fallbackGain = new Tone.Gain(1);
      const workletGain = new Tone.Gain(0);

      const initialAtt = clamp(initialParams.attack ?? 0, -1, 1);
      const initialSus = clamp(initialParams.sustain ?? 0, -1, 1);

      const punchShelf = new Tone.Filter({
        type: 'highshelf',
        frequency: 2200,
        gain: initialAtt * 5.5,
      });
      const bodyShaper = new Tone.WaveShaper(
        makeSoftClipCurve(Math.max(0, initialSus) * 0.45, 0.8),
      );
      const bodyTrim = new Tone.Gain(dbToGain(initialSus * 2.0));

      ctx.innerIn.chain(
        punchShelf,
        bodyShaper,
        bodyTrim,
        fallbackGain,
        ctx.innerOut,
      );

      let workletNode: AudioWorkletNode | null = null;
      let workletReady = false;
      let disposed = false;
      let lastSustain = initialSus;
      let latestParams: Readonly<Record<string, number>> = { ...initialParams };

      const syncWorkletParams = (params: Readonly<Record<string, number>>) => {
        if (!workletNode) return;
        const att = clamp(params.attack ?? 0, -1, 1);
        const sus = clamp(params.sustain ?? 0, -1, 1);
        const paramMap = workletNode.parameters as unknown as Map<
          string,
          AudioParam
        >;
        const attParam = paramMap.get('attack');
        const susParam = paramMap.get('sustain');
        const now = Tone.now();
        attParam?.setValueAtTime(att, now);
        susParam?.setValueAtTime(sus, now);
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
          const workletUrl = new URL(
            '../transientShaper.worklet.js',
            import.meta.url,
          ).href;
          const ok = await ensureWorkletLoaded(toneCtx.rawContext, workletUrl);
          if (!ok || disposed) return;

          const node = toneCtx.createAudioWorkletNode('lofi-transient-shaper', {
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
          workletGain.connect(ctx.innerOut);

          workletNode = node;
          workletReady = true;
          syncWorkletParams(latestParams);
          if (!ctx.isSilenced()) {
            fallbackGain.gain.rampTo(0, 0.02);
            workletGain.gain.rampTo(1, 0.02);
          }
        } catch {
          // Fallback shelf/shaper path remains active when AudioWorklet is unavailable
        }
      };

      void upgradeToWorklet();

      return {
        extraGains: [fallbackGain, workletGain, bodyTrim],
        disposables: [
          fallbackGain,
          workletGain,
          punchShelf,
          bodyShaper,
          bodyTrim,
        ],
        update(params, _bpm, silenced) {
          latestParams = { ...params };
          const att = clamp(params.attack ?? 0, -1, 1);
          const sus = clamp(params.sustain ?? 0, -1, 1);

          rampParam(punchShelf.gain, att * 5.5, 0.03);
          if (Math.abs(sus - lastSustain) >= 0.02) {
            bodyShaper.curve = makeSoftClipCurve(
              Math.max(0, sus) * 0.45,
              0.8,
            );
            lastSustain = sus;
          }
          syncWorkletParams(params);

          if (silenced) return;
          bodyTrim.gain.rampTo(dbToGain(sus * 2.0), 0.03);
          fallbackGain.gain.rampTo(workletReady ? 0 : 1, 0.02);
          workletGain.gain.rampTo(workletReady ? 1 : 0, 0.02);
        },
        onDispose() {
          disposed = true;
          if (workletNode) {
            workletNode.port.postMessage('dispose');
            workletNode.port.close();
            safeDisconnect(workletNode);
            workletNode = null;
          }
        },
      };
    },
  );
}
