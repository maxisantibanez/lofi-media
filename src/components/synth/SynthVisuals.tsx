import React, { useMemo } from 'react';
import {
  computeFilterResponseCurve,
  sampleLfoCurve,
} from '../../engine/synthMath';
import { sampleWavetableWaveform } from '../../engine/wavetables';
import type {
  AdsrEnvelope,
  LfoShape,
  SynthFilterType,
  WarpMode,
  WavetableId,
} from '../../types/synth';

export const OscWaveDisplay: React.FC<{
  readonly wavetable: WavetableId;
  readonly wtPos: number;
  readonly warpMode: WarpMode;
  readonly warpAmount: number;
  readonly enabled: boolean;
  readonly accent?: string;
}> = ({
  wavetable,
  wtPos,
  warpMode,
  warpAmount,
  enabled,
  accent = 'var(--led)',
}) => {
  const path = useMemo(() => {
    const samples = sampleWavetableWaveform(
      wavetable,
      wtPos,
      warpMode,
      warpAmount,
      64,
    );
    return samples
      .map((val, idx) => {
        const x = 4 + (idx / (samples.length - 1)) * 152;
        const y = 20 - val * 15;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [wavetable, wtPos, warpMode, warpAmount]);

  return (
    <div
      className="synth-oled-box osc-wave-box"
      data-dim={String(!enabled)}
      aria-hidden="true"
    >
      <svg viewBox="0 0 160 40" preserveAspectRatio="none">
        <line
          x1="0"
          y1="20"
          x2="160"
          y2="20"
          stroke="rgba(255,255,255,0.12)"
          strokeDasharray="2 3"
        />
        <path
          d={path}
          fill="none"
          stroke={enabled ? accent : '#5c626d'}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};

export const FilterCurveDisplay: React.FC<{
  readonly type: SynthFilterType;
  readonly cutoffHz: number;
  readonly resonance: number;
  readonly drive: number;
}> = ({ type, cutoffHz, resonance, drive }) => {
  const { strokePath, areaPath } = useMemo(() => {
    const curve = computeFilterResponseCurve(type, cutoffHz, resonance, 56);
    const pts = curve.map((mag, idx) => {
      const x = 4 + (idx / (curve.length - 1)) * 152;
      const y = 52 - mag * 44;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    const stroke = pts.join(' ');
    const area = `${stroke} L 156 54 L 4 54 Z`;
    return { strokePath: stroke, areaPath: area };
  }, [type, cutoffHz, resonance]);

  return (
    <div className="synth-oled-box filter-curve-box" aria-hidden="true">
      <svg viewBox="0 0 160 56" preserveAspectRatio="none">
        <line
          x1="4"
          y1="32"
          x2="156"
          y2="32"
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="2 3"
        />
        <path d={areaPath} fill="rgba(132, 223, 207, 0.14)" />
        <path
          d={strokePath}
          fill="none"
          stroke="#84dfcf"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
      <div className="filter-oled-badge">
        <span>
          {cutoffHz >= 1000
            ? `${(cutoffHz / 1000).toFixed(1)}kHz`
            : `${Math.round(cutoffHz)}Hz`}
        </span>
        <span>Q {resonance.toFixed(1)}</span>
        {drive > 0.05 && <span>DRV {Math.round(drive * 100)}%</span>}
      </div>
    </div>
  );
};

export const AdsrCurveDisplay: React.FC<{
  readonly env: AdsrEnvelope;
  readonly accent?: string;
}> = ({ env, accent = 'var(--led)' }) => {
  const { aX, dX, susY, rX } = useMemo(() => {
    const aNorm = Math.min(0.32, 0.04 + (env.attackSec / 4) * 0.28);
    const dNorm = Math.min(0.32, 0.05 + (env.decaySec / 6) * 0.27);
    const rNorm = Math.min(0.3, 0.05 + (env.releaseSec / 6) * 0.25);
    const ax = 4 + aNorm * 112;
    const dx = ax + dNorm * 112;
    const sy = 44 - Math.max(0, Math.min(1, env.sustain)) * 36;
    const holdEnd = Math.min(96, Math.max(dx + 10, 112 - rNorm * 112));
    const rx = Math.min(116, holdEnd + rNorm * 112);
    return { aX: ax, dX: dx, susY: sy, rX: rx, holdX: holdEnd };
  }, [env]);

  const holdX = Math.max(dX + 8, Math.min(96, rX - 18));
  const stroke = `M 4 44 L ${aX.toFixed(1)} 8 L ${dX.toFixed(1)} ${susY.toFixed(1)} L ${holdX.toFixed(1)} ${susY.toFixed(1)} L ${rX.toFixed(1)} 44`;

  return (
    <div className="synth-oled-box adsr-box" aria-hidden="true">
      <svg viewBox="0 0 120 48" preserveAspectRatio="none">
        <path d={`${stroke} L 4 44 Z`} fill="rgba(255, 144, 72, 0.14)" />
        <path
          d={stroke}
          fill="none"
          stroke={accent}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx={aX} cy="8" r="2.2" fill={accent} />
        <circle cx={dX} cy={susY} r="2.2" fill={accent} />
        <circle cx={holdX} cy={susY} r="2.2" fill={accent} />
      </svg>
    </div>
  );
};

export const LfoWaveDisplay: React.FC<{
  readonly shape: LfoShape;
}> = ({ shape }) => {
  const path = useMemo(() => {
    const curve = sampleLfoCurve(shape, 48);
    return curve
      .map((val, idx) => {
        const x = 4 + (idx / (curve.length - 1)) * 112;
        const y = 21 - val * 15;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [shape]);

  return (
    <div className="synth-oled-box lfo-box" aria-hidden="true">
      <svg viewBox="0 0 120 42" preserveAspectRatio="none">
        <line
          x1="0"
          y1="21"
          x2="120"
          y2="21"
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="2 3"
        />
        <path
          d={path}
          fill="none"
          stroke="#7be8cf"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};
