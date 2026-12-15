import type * as Tone from 'tone';
import type { FxPluginType, FxStereoTelemetry } from '../../types/fx';

export interface FxDspNode {
  readonly type: FxPluginType;
  readonly input: Tone.Gain;
  readonly output: Tone.Gain;
  readonly gains: readonly Tone.Gain[];
  update(params: Readonly<Record<string, number>>, bpm: number): void;
  setEnabled(enabled: boolean, immediate?: boolean): void;
  onTransportStep?(stepIndex: number, time: number, bpm: number): void;
  getTelemetry?(): number;
  getStereoTelemetry?(): FxStereoTelemetry;
  silence(now: number): void;
  restore(): void;
  dispose(): void;
}
