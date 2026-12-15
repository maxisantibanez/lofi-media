import React from 'react';
import { DEFAULT_FX, DEFAULT_HUMANIZE } from '../data/presets';
import { useLabStore } from '../store/useLabStore';
import { KnobControl } from './KnobControl';

export const FxRack: React.FC = () => {
  const humanize = useLabStore((s) => s.humanize);
  const fx = useLabStore((s) => s.fx);
  const masterChain = useLabStore((s) => s.fxRack.master);
  const setHumanize = useLabStore((s) => s.setHumanize);
  const setFx = useLabStore((s) => s.setFx);
  const reseedHumanize = useLabStore((s) => s.reseedHumanize);
  const openBusFxRack = useLabStore((s) => s.openBusFxRack);

  const tapePlugin = masterChain.find((i) => i.type === 'tape');
  const verbPlugin = masterChain.find((i) => i.type === 'lofi-reverb');
  const tapeState = !tapePlugin ? 'NONE' : tapePlugin.enabled ? 'ON' : 'BYP';
  const verbState = !verbPlugin ? 'NONE' : verbPlugin.enabled ? 'ON' : 'BYP';
  const enabledCount = masterChain.filter((i) => i.enabled).length;

  return (
    <div className="rack">
      {/* HUMANIZE MODULE */}
      <section className="panel">
        <div className="rail">
          <h2>Humanize</h2>
          <button
            type="button"
            onClick={reseedHumanize}
            className="key"
            title="Regenerate deterministic humanization seed"
          >
            SEED #{humanize.seed}
          </button>
        </div>

        <div className="knobs">
          <KnobControl
            size={78}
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
            size={78}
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
            size={78}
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
            size={78}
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

      {/* QUICK MASTER FX STRIP */}
      <section className="panel">
        <div className="rail">
          <h2>Master FX</h2>
          <span className="rack-link-meta">
            {enabledCount}/{masterChain.length} ACTIVE
          </span>
          <button
            type="button"
            className="key"
            onClick={() => openBusFxRack('master')}
            title="Open modular FX Rack for Master bus"
          >
            OPEN MASTER →
          </button>
        </div>

        <div className="knobs">
          <div className="quick-fx-cell" data-inactive={tapeState !== 'ON'}>
            <KnobControl
              size={78}
              label="LPF"
              value={fx.lpfCutoffHz}
              min={400}
              max={12000}
              step={10}
              defaultValue={DEFAULT_FX.lpfCutoffHz}
              scale="log"
              formatValue={(v) =>
                v >= 1000
                  ? `${(v / 1000).toFixed(1)}k`
                  : `${Math.round(v)}Hz`
              }
              onChange={(lpfCutoffHz) => setFx({ lpfCutoffHz })}
            />
            {tapeState !== 'ON' && <i className="quick-fx-tag">{tapeState}</i>}
          </div>
          <div className="quick-fx-cell" data-inactive={tapeState !== 'ON'}>
            <KnobControl
              size={78}
              label="Wobble"
              value={fx.tapeWobble}
              min={0}
              max={1}
              step={0.01}
              defaultValue={DEFAULT_FX.tapeWobble}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(tapeWobble) => setFx({ tapeWobble })}
            />
            {tapeState !== 'ON' && <i className="quick-fx-tag">{tapeState}</i>}
          </div>
          <div className="quick-fx-cell">
            <KnobControl
              size={78}
              label="Vinyl"
              value={fx.vinylNoise}
              min={0}
              max={1}
              step={0.01}
              defaultValue={DEFAULT_FX.vinylNoise}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(vinylNoise) => setFx({ vinylNoise })}
            />
          </div>
          <div className="quick-fx-cell" data-inactive={verbState !== 'ON'}>
            <KnobControl
              size={78}
              label="Reverb"
              value={fx.reverbWet}
              min={0}
              max={1}
              step={0.01}
              defaultValue={DEFAULT_FX.reverbWet}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(reverbWet) => setFx({ reverbWet })}
            />
            {verbState !== 'ON' && <i className="quick-fx-tag">{verbState}</i>}
          </div>
        </div>
      </section>
    </div>
  );
};
