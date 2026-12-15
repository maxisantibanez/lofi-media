import React from 'react';
import { DEFAULT_FX, DEFAULT_HUMANIZE } from '../data/presets';
import { useLabStore } from '../store/useLabStore';
import { KnobControl } from './KnobControl';

export const FxRack: React.FC = () => {
  const humanize = useLabStore((s) => s.humanize);
  const fx = useLabStore((s) => s.fx);
  const setHumanize = useLabStore((s) => s.setHumanize);
  const setFx = useLabStore((s) => s.setFx);
  const reseedHumanize = useLabStore((s) => s.reseedHumanize);

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {/* HUMANIZE MODULE */}
      <section className="hw-faceplate rounded-lg p-3.5">
        <div className="mb-3 flex items-center justify-between border-b border-white/[0.06] pb-2">
          <span className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#eceae4]">
            Humanize
          </span>
          <button
            type="button"
            onClick={reseedHumanize}
            className="hw-keycap rounded px-2 py-0.5 text-[10px] tracking-[0.12em] text-[#868b94] hover:text-[#f59e0b]"
            title="Regenerate deterministic humanization seed"
          >
            SEED #{humanize.seed}
          </button>
        </div>

        <div className="grid grid-cols-4 gap-2 pt-1">
          <KnobControl
            label="Strum"
            value={humanize.strumMs}
            min={0}
            max={30}
            step={1}
            defaultValue={DEFAULT_HUMANIZE.strumMs}
            formatValue={(v) => `${Math.round(v)}ms`}
            onChange={(strumMs) => setHumanize({ strumMs })}
          />
          <KnobControl
            label="Jitter"
            value={humanize.timingJitterMs}
            min={0}
            max={25}
            step={1}
            defaultValue={DEFAULT_HUMANIZE.timingJitterMs}
            formatValue={(v) => `${Math.round(v)}ms`}
            onChange={(timingJitterMs) => setHumanize({ timingJitterMs })}
          />
          <KnobControl
            label="Swing"
            value={humanize.swing}
            min={0}
            max={0.5}
            step={0.01}
            defaultValue={DEFAULT_HUMANIZE.swing}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(swing) => setHumanize({ swing })}
          />
          <KnobControl
            label="Vel Var"
            value={humanize.velocityVariance}
            min={0}
            max={0.35}
            step={0.01}
            defaultValue={DEFAULT_HUMANIZE.velocityVariance}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(velocityVariance) => setHumanize({ velocityVariance })}
          />
        </div>
      </section>

      {/* TAPE & SPACE FX MODULE */}
      <section className="hw-faceplate rounded-lg p-3.5">
        <div className="mb-3 flex items-center justify-between border-b border-white/[0.06] pb-2">
          <span className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#eceae4]">
            Tape &amp; Space
          </span>
          <span className="text-[10px] tracking-[0.12em] uppercase text-[#868b94]">
            RHODES CHAIN
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2 pt-1">
          <KnobControl
            label="LPF"
            value={fx.lpfCutoffHz}
            min={400}
            max={12000}
            step={10}
            defaultValue={DEFAULT_FX.lpfCutoffHz}
            scale="log"
            formatValue={(v) =>
              v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}Hz`
            }
            onChange={(lpfCutoffHz) => setFx({ lpfCutoffHz })}
          />
          <KnobControl
            label="Wobble"
            value={fx.tapeWobble}
            min={0}
            max={1}
            step={0.01}
            defaultValue={DEFAULT_FX.tapeWobble}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(tapeWobble) => setFx({ tapeWobble })}
          />
          <KnobControl
            label="Vinyl"
            value={fx.vinylNoise}
            min={0}
            max={1}
            step={0.01}
            defaultValue={DEFAULT_FX.vinylNoise}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(vinylNoise) => setFx({ vinylNoise })}
          />
          <KnobControl
            label="Reverb"
            value={fx.reverbWet}
            min={0}
            max={1}
            step={0.01}
            defaultValue={DEFAULT_FX.reverbWet}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(reverbWet) => setFx({ reverbWet })}
          />
        </div>
      </section>
    </div>
  );
};
