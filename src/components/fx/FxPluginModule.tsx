import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../../engine/audioEngine';
import { FX_PLUGINS } from '../../engine/fx/fxRegistry';
import { clamp } from '../../engine/fx/dspUtils';
import { useLabStore } from '../../store/useLabStore';
import type { FxBusId, FxInstance, FxParamDef } from '../../types/fx';
import { KnobControl } from '../KnobControl';
import { StudioFace } from './StudioFace';

interface FxPluginModuleProps {
  readonly bus: FxBusId;
  readonly instance: FxInstance;
  readonly index: number;
  readonly total: number;
}

const SidechainVisual: React.FC<{
  readonly bus: FxBusId;
  readonly instance: FxInstance;
}> = ({ bus, instance }) => {
  const depth = instance.params.depth ?? 0.55;
  const shape = instance.params.shape ?? 1.4;
  const isPlaying = useLabStore((s) => s.isPlaying);
  const pulseFillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isPlaying || !instance.enabled) {
      if (pulseFillRef.current) {
        pulseFillRef.current.style.transform = 'scaleY(0)';
      }
      return;
    }
    let frame = 0;
    const tick = () => {
      if (!document.hidden && pulseFillRef.current) {
        const duck = audioEngine.getFxTelemetry(bus, instance.id);
        pulseFillRef.current.style.transform = `scaleY(${clamp(duck, 0, 1).toFixed(3)})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [bus, instance.id, instance.enabled, isPlaying]);

  const pts: string[] = [];
  const w = 136;
  const h = 44;
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const x = 4 + t * (w - 8);
    const duckVal = 1 - depth * (1 - Math.pow(t, shape));
    const y = 6 + (1 - duckVal) * (h - 12);
    pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }

  return (
    <div className="fx-visual fx-visual-sidechain" aria-hidden="true">
      <svg viewBox={`0 0 ${w} ${h}`} className="fx-curve-svg">
        <line
          x1="4"
          y1="6"
          x2={w - 4}
          y2="6"
          stroke="rgba(255,255,255,0.12)"
          strokeDasharray="3 3"
        />
        <path
          d={pts.join(' ')}
          fill="none"
          stroke="var(--fx-accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
      <div className="fx-duck-meter">
        <div ref={pulseFillRef} className="fx-duck-fill" />
      </div>
    </div>
  );
};

const PluginHardwareFace: React.FC<{
  readonly bus: FxBusId;
  readonly instance: FxInstance;
  readonly isPlaying: boolean;
}> = ({ bus, instance, isPlaying }) => {
  const { params, enabled, type } = instance;
  switch (type) {
    default:
      return <StudioFace bus={bus} instance={instance} />;
    case 'tape': {
      const spinning = isPlaying && enabled;
      const tone = params.tone ?? 2800;
      const sat = params.saturation ?? 0.22;
      return (
        <div
          className="fx-visual fx-visual-tape"
          data-spinning={String(spinning)}
          aria-hidden="true"
        >
          <div className="tape-spool" />
          <div className="tape-window-center">
            <span>TYPE II · CrO2</span>
            <small>
              {tone >= 1000
                ? `${(tone / 1000).toFixed(1)}k`
                : `${Math.round(tone)}Hz`}{' '}
              · SAT {Math.round(sat * 100)}%
            </small>
          </div>
          <div className="tape-spool" />
        </div>
      );
    }

    case 'bitcrusher': {
      const bits = params.bitDepth ?? 10;
      const rate = params.sampleRate ?? 0.35;
      const rateKhz = (44.1 * Math.pow(0.05, rate)).toFixed(1);
      return (
        <div className="fx-visual fx-visual-crush" aria-hidden="true">
          <div className="crush-oled">
            <span>DAC-12 BIT DECIMATOR</span>
            <strong>
              {bits % 1 === 0 ? bits.toFixed(0) : bits.toFixed(1)}-BIT /{' '}
              {rateKhz} kHz
            </strong>
          </div>
        </div>
      );
    }

    case 'saturator': {
      const drive = params.drive ?? 0.42;
      const mix = params.mix ?? 1;
      const glow = clamp(0.15 + drive * mix * 0.85, 0.15, 1);
      return (
        <div className="fx-visual fx-visual-tube" aria-hidden="true">
          <div className="tube-cage">
            <div
              className="tube-filament"
              style={{ opacity: enabled ? glow : 0.08 }}
            />
            <span className="tube-label">
              TRIODE BIAS · {Math.round(drive * 100)}%
            </span>
          </div>
        </div>
      );
    }

    case 'dj-filter': {
      const cutoff = params.cutoff ?? 0;
      const modeTag =
        Math.abs(cutoff) < 0.02
          ? 'BYPASS CENTER'
          : cutoff < 0
            ? 'LOWPASS'
            : 'HIGHPASS';
      return (
        <div className="fx-visual fx-visual-dj" aria-hidden="true">
          <span className={cutoff < -0.02 ? 'dj-band active-lp' : 'dj-band'}>
            LPF
          </span>
          <strong className="dj-mode-readout">{modeTag}</strong>
          <span className={cutoff > 0.02 ? 'dj-band active-hp' : 'dj-band'}>
            HPF
          </span>
        </div>
      );
    }

    case 'sidechain':
      return <SidechainVisual bus={bus} instance={instance} />;

    case 'tape-delay':
      return null;

    case 'lofi-reverb': {
      const decay = params.decay ?? 2.8;
      const damp = params.damping ?? 3800;
      const normDecay = clamp(decay / 8, 0.12, 1);
      const normDamp = clamp((damp - 600) / 11400, 0.1, 1);
      return (
        <div className="fx-visual fx-visual-verb" aria-hidden="true">
          <div className="verb-bars">
            {Array.from({ length: 12 }, (_, idx) => {
              const t = idx / 11;
              const h = Math.max(
                0.1,
                Math.pow(1 - t, 1.3 / normDecay) * (0.55 + normDamp * 0.45),
              );
              return (
                <i key={idx} style={{ height: `${Math.round(h * 100)}%` }} />
              );
            })}
          </div>
          <span className="verb-readout">
            TAIL {decay.toFixed(1)}s · DAMP{' '}
            {damp >= 1000
              ? `${(damp / 1000).toFixed(1)}k`
              : `${Math.round(damp)}Hz`}
          </span>
        </div>
      );
    }

    case 'soft-clipper': {
      const drive = params.drive ?? 0.18;
      const ceiling = params.ceiling ?? -1;
      const softness = params.softness ?? 0.55;
      const w = 136;
      const h = 44;
      const ceilY = clamp(6 + ((Math.abs(ceiling) - 0.3) / 11.7) * 20, 4, 28);
      const pathPts: string[] = [];
      for (let i = 0; i <= 20; i++) {
        const xNorm = i / 20;
        const x = 4 + xNorm * (w - 8);
        const k = 1 + drive * 4;
        const knee = 0.65 + softness * 2.2;
        const yNorm =
          Math.tanh((xNorm * k) / knee) / (Math.tanh(k / knee) || 1);
        const y = h - 5 - yNorm * (h - 5 - ceilY);
        pathPts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
      }
      return (
        <div className="fx-visual fx-visual-clip" aria-hidden="true">
          <svg viewBox={`0 0 ${w} ${h}`} className="fx-curve-svg">
            <line
              x1="4"
              y1={ceilY}
              x2={w - 4}
              y2={ceilY}
              stroke="#ff5c57"
              strokeWidth="1"
              strokeDasharray="3 2"
            />
            <path
              d={pathPts.join(' ')}
              fill="none"
              stroke="var(--fx-accent)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
          <span className="clip-led" data-hot={String(enabled && drive > 0.35)}>
            CEIL {ceiling.toFixed(1)}dB
          </span>
        </div>
      );
    }
  }
};

export const FxPluginModule: React.FC<FxPluginModuleProps> = ({
  bus,
  instance,
  index,
  total,
}) => {
  const isPlaying = useLabStore((s) => s.isPlaying);
  const toggleFx = useLabStore((s) => s.toggleFx);
  const moveFx = useLabStore((s) => s.moveFx);
  const removeFx = useLabStore((s) => s.removeFx);
  const updateFxParam = useLabStore((s) => s.updateFxParam);

  const meta = FX_PLUGINS[instance.type];
  const selectParams = meta.params.filter((p) => p.kind === 'select');
  const knobParams = meta.params.filter((p) => {
    if (p.kind === 'select') return false;
    if (instance.type === 'eq')
      return instance.params.mode ? p.key === 'tilt' : p.key !== 'tilt';
    return true;
  });

  const knobSize = (def: FxParamDef): number => {
    if (def.large) return 108;
    if (knobParams.length >= 5) return 54;
    if (knobParams.length === 4) return 58;
    return 64;
  };

  return (
    <article
      className={`fx-module fx-skin-${instance.type}`}
      data-enabled={String(instance.enabled)}
      aria-label={`${meta.name} effect slot ${index + 1}`}
    >
      <header className="fx-module-head">
        <div className="fx-module-title">
          <span className="fx-slot-num">
            {String(index + 1).padStart(2, '0')}
          </span>
          <div>
            <strong>{meta.name}</strong>
            <small>{meta.tagline}</small>
          </div>
        </div>
        <div className="fx-module-actions">
          <button
            type="button"
            className="fx-icon-btn fx-power-btn"
            aria-pressed={instance.enabled}
            aria-label={`Bypass ${meta.name}`}
            title={instance.enabled ? 'Bypass effect' : 'Enable effect'}
            onClick={() => toggleFx(bus, instance.id)}
          >
            <i />
          </button>
          <button
            type="button"
            className="fx-icon-btn"
            disabled={index === 0}
            aria-label={`Move ${meta.name} left`}
            title="Move earlier in chain"
            onClick={() => moveFx(bus, instance.id, -1)}
          >
            ←
          </button>
          <button
            type="button"
            className="fx-icon-btn"
            disabled={index >= total - 1}
            aria-label={`Move ${meta.name} right`}
            title="Move later in chain"
            onClick={() => moveFx(bus, instance.id, 1)}
          >
            →
          </button>
          <button
            type="button"
            className="fx-icon-btn fx-remove-btn"
            aria-label={`Remove ${meta.name}`}
            title="Remove effect"
            onClick={() => removeFx(bus, instance.id)}
          >
            ×
          </button>
        </div>
      </header>

      <PluginHardwareFace bus={bus} instance={instance} isPlaying={isPlaying} />

      {selectParams.map((sel) => (
        <div key={sel.key} className="fx-select-row">
          <span>{sel.label}</span>
          <div className="fx-pill-group" role="group" aria-label={sel.label}>
            {(sel.options ?? []).map((opt) => {
              const active =
                Math.round(instance.params[sel.key] ?? sel.defaultValue) ===
                opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  className="fx-rate-pill"
                  aria-pressed={active}
                  onClick={() =>
                    updateFxParam(bus, instance.id, sel.key, opt.value)
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div
        className="fx-module-knobs"
        data-count={knobParams.length}
        data-single-hero={String(knobParams.some((k) => Boolean(k.large)))}
      >
        {knobParams.map((def) => {
          const val = instance.params[def.key] ?? def.defaultValue;
          const timeLocked =
            (def.key === 'time' || def.key === 'rate') &&
            instance.params.sync > 0;
          return (
            <div
              key={def.key}
              className={
                def.large
                  ? 'fx-knob-cell fx-knob-hero'
                  : timeLocked
                    ? 'fx-knob-cell fx-knob-dim'
                    : 'fx-knob-cell'
              }
            >
              <KnobControl
                size={knobSize(def)}
                label={def.label}
                value={val}
                min={def.min}
                max={def.max}
                step={def.step}
                defaultValue={def.defaultValue}
                scale={def.scale}
                bipolar={def.bipolar}
                formatValue={def.format}
                onChange={(next) =>
                  updateFxParam(bus, instance.id, def.key, next)
                }
              />
            </div>
          );
        })}
      </div>
    </article>
  );
};
