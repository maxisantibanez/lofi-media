import * as Tone from 'tone';
import type { FxPluginType, FxStereoTelemetry } from '../../types/fx';
import type { FxDspNode } from './types';

const workletLoadsByContext = new WeakMap<
  object,
  Map<string, Promise<boolean>>
>();

export async function ensureWorkletLoaded(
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

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function safeDisconnect(node: unknown): void {
  if (!node || typeof node !== 'object') return;
  const candidate = node as { disconnect?: () => void };
  if (typeof candidate.disconnect !== 'function') return;
  try {
    candidate.disconnect();
  } catch {
    // Node may already be disconnected in mocks or torn-down contexts
  }
}

export function rampParam(
  param:
    | { rampTo?: (value: never, time: number) => unknown; value?: unknown }
    | undefined,
  target: number,
  rampSec = 0.03,
): void {
  if (!param) return;
  if (typeof param.rampTo === 'function') {
    (param.rampTo as (v: number, t: number) => void)(target, rampSec);
  } else if ('value' in param) {
    param.value = target;
  }
}

export function setGainAt(
  gainNode: Tone.Gain,
  value: number,
  time = Tone.now(),
): void {
  gainNode.gain.cancelScheduledValues(time);
  gainNode.gain.setValueAtTime(value, time);
  gainNode.gain.value = value;
}

export function makeTanhCurve(
  drive: number,
  asymmetry = 0,
  length = 2048,
): Float32Array {
  const curve = new Float32Array(length);
  // Unity small-signal slope. Normalizing by tanh(k) amplified every quiet
  // voice, then amplified the entire mix again in the cassette stage.
  const k = clamp(drive, 0, 1) * 3;
  for (let i = 0; i < length; i++) {
    const x = (i * 2) / (length - 1) - 1;
    const biased = x + asymmetry * drive * x * x;
    curve[i] = k ? Math.tanh(biased * k) / k : x;
  }
  return curve;
}

export function makeSoftClipCurve(
  drive: number,
  softness: number,
  length = 2048,
): Float32Array {
  const curve = new Float32Array(length);
  const knee = (1 - clamp(softness, 0, 1) * 0.58) / (1 + clamp(drive, 0, 1));
  for (let i = 0; i < length; i++) {
    const x = (i * 2) / (length - 1) - 1;
    const excess = Math.abs(x) - knee;
    curve[i] = excess <= 0 ? x : Math.sign(x) *
      (knee + (1 - knee) * Math.tanh(excess / (1 - knee)));
  }
  return curve;
}

export function makeBitcrushCurve(bitDepth: number, length = 4096): Float32Array {
  const curve = new Float32Array(length);
  const bits = clamp(bitDepth, 2, 16);
  const steps = Math.pow(2, bits - 1);
  for (let i = 0; i < length; i++) {
    const x = (i * 2) / (length - 1) - 1;
    curve[i] = clamp(Math.round(x * steps) / steps, -1, 1);
  }
  return curve;
}

export function delaySyncToSeconds(
  syncIndex: number,
  timeMs: number,
  bpm: number,
): number {
  const safeBpm = clamp(bpm || 82, 40, 200);
  const beatSec = 60 / safeBpm;
  const idx = Math.round(clamp(syncIndex, 0, 4));
  let sec: number;
  switch (idx) {
    case 1:
      sec = beatSec * 0.5;
      break;
    case 2:
      sec = beatSec * 0.75;
      break;
    case 3:
      sec = beatSec;
      break;
    case 4:
      sec = beatSec * 1.5;
      break;
    default:
      sec = clamp(timeMs, 40, 1150) / 1000;
      break;
  }
  return clamp(sec, 0.04, 1.15);
}

export function lfoSyncToHz(
  syncIndex: number,
  rateHz: number,
  bpm: number,
  minHz = 0.05,
  maxHz = 16,
): number {
  const safeBpm = clamp(bpm || 82, 40, 200);
  const beatHz = safeBpm / 60;
  const idx = Math.round(clamp(syncIndex, 0, 4));
  let hz: number;
  switch (idx) {
    case 1:
      hz = beatHz * 0.25;
      break;
    case 2:
      hz = beatHz * 0.5;
      break;
    case 3:
      hz = beatHz;
      break;
    case 4:
      hz = beatHz * 2;
      break;
    default:
      hz = rateHz;
      break;
  }
  return clamp(hz, minHz, maxHz);
}

export function makeRectifyCurve(gain = 4.2, length = 1024): Float32Array {
  const curve = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = (i * 2) / (length - 1) - 1;
    curve[i] = clamp(Math.abs(x) * gain, 0, 1);
  }
  return curve;
}

export interface ManagedPluginSetup {
  readonly extraGains?: readonly Tone.Gain[];
  readonly disposables: readonly { dispose: () => void }[];
  readonly update: (
    params: Readonly<Record<string, number>>,
    bpm: number,
    silenced: boolean,
  ) => void;
  readonly onTransportStep?: (stepIndex: number, time: number, bpm: number) => void;
  readonly getTelemetry?: () => number;
  readonly getStereoTelemetry?: () => FxStereoTelemetry;
  readonly onSilence?: (now: number) => void;
  readonly onRestore?: () => void;
  readonly onDispose?: () => void;
}

export interface ManagedPluginContext {
  readonly innerIn: Tone.Gain;
  readonly innerOut: Tone.Gain;
  readonly isEnabled: () => boolean;
  readonly isSilenced: () => boolean;
}

export function createManagedPlugin(
  type: FxPluginType,
  initialParams: Readonly<Record<string, number>>,
  initialBpm: number,
  build: (ctx: ManagedPluginContext) => ManagedPluginSetup,
): FxDspNode {
  const input = new Tone.Gain(1);
  const output = new Tone.Gain(1);
  const bypassGain = new Tone.Gain(0);
  const activeGain = new Tone.Gain(1);
  const innerIn = new Tone.Gain(1);
  const innerOut = new Tone.Gain(1);

  input.connect(bypassGain);
  bypassGain.connect(output);

  input.connect(innerIn);
  innerOut.connect(activeGain);
  activeGain.connect(output);

  let currentEnabled = true;
  let silenced = false;
  let disposed = false;
  let lastParams: Readonly<Record<string, number>> = { ...initialParams };
  let lastBpm = initialBpm;

  const setup = build({
    innerIn,
    innerOut,
    isEnabled: () => currentEnabled,
    isSilenced: () => silenced,
  });

  const allGains: Tone.Gain[] = [
    input,
    output,
    bypassGain,
    activeGain,
    innerIn,
    innerOut,
    ...(setup.extraGains ?? []),
  ];

  const allDisposables: Array<{ dispose: () => void }> = [
    input,
    output,
    bypassGain,
    activeGain,
    innerIn,
    innerOut,
    ...setup.disposables,
  ];

  const applyBypassGains = (enabled: boolean, immediate: boolean) => {
    const bypassTarget = enabled ? 0 : 1;
    const activeTarget = enabled ? 1 : 0;
    if (immediate) {
      const now = Tone.now();
      setGainAt(bypassGain, bypassTarget, now);
      setGainAt(activeGain, activeTarget, now);
    } else {
      bypassGain.gain.rampTo(bypassTarget, 0.015);
      activeGain.gain.rampTo(activeTarget, 0.015);
    }
  };

  setup.update(lastParams, lastBpm, silenced);

  return {
    type,
    input,
    output,
    gains: allGains,
    update(params, bpm) {
      if (disposed) return;
      lastParams = { ...params };
      lastBpm = bpm;
      setup.update(lastParams, lastBpm, silenced);
    },
    setEnabled(enabled, immediate = false) {
      if (disposed) return;
      currentEnabled = enabled;
      if (silenced) return;
      applyBypassGains(enabled, immediate);
    },
    onTransportStep: setup.onTransportStep
      ? (stepIndex, time, bpm) => {
          if (disposed || silenced || !currentEnabled) return;
          setup.onTransportStep!(stepIndex, time, bpm);
        }
      : undefined,
    getTelemetry: setup.getTelemetry,
    getStereoTelemetry: setup.getStereoTelemetry,
    silence(now) {
      if (disposed) return;
      silenced = true;
      setup.onSilence?.(now);
      for (const gainNode of allGains) {
        setGainAt(gainNode, 0, now);
      }
    },
    restore() {
      if (disposed) return;
      silenced = false;
      const now = Tone.now();
      setGainAt(input, 1, now);
      setGainAt(output, 1, now);
      setGainAt(innerIn, 1, now);
      setGainAt(innerOut, 1, now);
      applyBypassGains(currentEnabled, true);
      setup.onRestore?.();
      setup.update(lastParams, lastBpm, false);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      setup.onDispose?.();
      for (const node of allDisposables) {
        safeDisconnect(node);
        try {
          node.dispose();
        } catch {
          // Safe cleanup under mocked/torn-down Web Audio nodes
        }
      }
    },
  };
}
