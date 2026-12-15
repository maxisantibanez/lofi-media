import React, { useState } from 'react';
import { SYNTH_PRESETS_BY_TRACK } from '../data/synthPresets';
import { audioEngine } from '../engine/audioEngine';
import { useLabStore } from '../store/useLabStore';
import type { SynthTrackId } from '../types/fx';
import {
  FILTER_TYPES,
  LFO_MODES,
  LFO_SHAPES,
  LFO_SYNC_RATES,
  MAX_MOD_ROUTES,
  MOD_DESTINATIONS,
  MOD_SOURCES,
  NOISE_TYPES,
  WARP_MODES,
  WAVETABLE_IDS,
  type ModDestination,
  type ModSource,
  type NoiseType,
  type OscillatorConfig,
  type SynthFilterType,
  type SynthPatch,
  type WarpMode,
  type WavetableId,
} from '../types/synth';
import { KnobControl } from './KnobControl';
import {
  AdsrCurveDisplay,
  FilterCurveDisplay,
  LfoWaveDisplay,
  OscWaveDisplay,
} from './synth/SynthVisuals';
import './synth/synthView.css';

const TRACK_TABS: ReadonlyArray<{
  readonly id: SynthTrackId;
  readonly label: string;
  readonly voices: string;
}> = [
  { id: 'chords', label: 'CHORDS', voices: '8V' },
  { id: 'melody', label: 'MELODY', voices: '6V' },
  { id: 'bass', label: 'BASS', voices: '1V' },
];

const WAVETABLE_LABELS: Record<WavetableId, string> = {
  sine: 'Sine',
  triangle: 'Triangle',
  saw: 'Warm Saw',
  square: 'Square',
  rhodes: 'Rhodes',
  organ: 'Organ',
  bell: 'Bell',
  vocal: 'Vocal',
};

const FILTER_LABELS: Record<SynthFilterType, string> = {
  lowpass12: 'LP 12dB',
  lowpass24: 'LP 24dB',
  highpass: 'HP 12dB',
  bandpass: 'BP 12dB',
};

const NOISE_LABELS: Record<NoiseType, string> = {
  white: 'White',
  pink: 'Pink',
  'tape-air': 'Tape Air',
  'key-click': 'Key Click',
};

const MOD_SRC_LABELS: Record<ModSource, string> = {
  env2: 'ENV 2',
  lfo1: 'LFO 1',
  lfo2: 'LFO 2',
  velocity: 'VEL',
  keytrack: 'KEY',
  random: 'RND',
};

const MOD_DST_LABELS: Record<ModDestination, string> = {
  cutoff: 'CUTOFF',
  wtPos: 'WT POS',
  finePitch: 'PITCH',
  pan: 'PAN',
  level: 'LEVEL',
  warp: 'WARP',
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const hzFmt = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}Hz`;
const secFmt = (v: number) =>
  v < 0.1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`;

export const SynthView: React.FC = () => {
  const track = useLabStore((s) => s.selectedSynthTrack);
  const patch = useLabStore((s) => s.synths[s.selectedSynthTrack]);
  const busFx = useLabStore((s) => s.fxRack[s.selectedSynthTrack]);

  const setSelectedSynthTrack = useLabStore((s) => s.setSelectedSynthTrack);
  const loadSynthPreset = useLabStore((s) => s.loadSynthPreset);
  const resetSynthPatch = useLabStore((s) => s.resetSynthPatch);
  const updateSynthPatch = useLabStore((s) => s.updateSynthPatch);
  const addModRoute = useLabStore((s) => s.addModRoute);
  const updateModRoute = useLabStore((s) => s.updateModRoute);
  const removeModRoute = useLabStore((s) => s.removeModRoute);
  const setSynthMacro = useLabStore((s) => s.setSynthMacro);
  const openBusFxRack = useLabStore((s) => s.openBusFxRack);

  const [activeEnv, setActiveEnv] = useState<'env1' | 'env2'>('env1');
  const [activeLfo, setActiveLfo] = useState<'lfo1' | 'lfo2'>('lfo1');

  const presets = SYNTH_PRESETS_BY_TRACK[track];
  const enabledFxCount = busFx.filter((f) => f.enabled).length;

  const updateOsc = (
    key: 'oscA' | 'oscB',
    changes: Partial<OscillatorConfig>,
  ) => {
    updateSynthPatch(track, (prev) => ({
      [key]: { ...prev[key], ...changes },
    }));
  };

  const envObj: SynthPatch['env1'] = patch[activeEnv];
  const lfoObj: SynthPatch['lfo1'] = patch[activeLfo];

  const renderOscCard = (
    key: 'oscA' | 'oscB',
    title: string,
    accent: string,
  ) => {
    const osc = patch[key];
    return (
      <section className={`panel synth-card ${key === 'oscB' ? 'osc-b' : ''}`}>
        <div className="synth-card-head">
          <button
            type="button"
            className="synth-power"
            aria-pressed={osc.enabled}
            onClick={() => updateOsc(key, { enabled: !osc.enabled })}
          >
            <i />
            {title}
          </button>
          <select
            className="synth-mini-select"
            aria-label={`${title} wavetable`}
            value={osc.wavetable}
            onChange={(e) =>
              updateOsc(key, { wavetable: e.target.value as WavetableId })
            }
          >
            {WAVETABLE_IDS.map((id) => (
              <option key={id} value={id}>
                {WAVETABLE_LABELS[id]}
              </option>
            ))}
          </select>
        </div>

        <OscWaveDisplay
          wavetable={osc.wavetable}
          wtPos={osc.wtPos}
          warpMode={osc.warpMode}
          warpAmount={osc.warpAmount}
          enabled={osc.enabled}
          accent={accent}
        />

        <div className="synth-inline-controls">
          <label className="synth-micro-field">
            <span>OCT</span>
            <select
              className="synth-mini-select"
              aria-label={`${title} octave`}
              value={osc.octave}
              onChange={(e) => updateOsc(key, { octave: Number(e.target.value) })}
            >
              {[-2, -1, 0, 1, 2].map((o) => (
                <option key={o} value={o}>
                  {o > 0 ? `+${o}` : o}
                </option>
              ))}
            </select>
          </label>
          <label className="synth-micro-field">
            <span>SEMI</span>
            <select
              className="synth-mini-select"
              aria-label={`${title} semitone`}
              value={osc.semitone}
              onChange={(e) =>
                updateOsc(key, { semitone: Number(e.target.value) })
              }
            >
              {Array.from({ length: 25 }, (_, i) => i - 12).map((s) => (
                <option key={s} value={s}>
                  {s > 0 ? `+${s}` : s}
                </option>
              ))}
            </select>
          </label>
          <label className="synth-micro-field">
            <span>WARP</span>
            <select
              className="synth-mini-select"
              aria-label={`${title} warp mode`}
              value={osc.warpMode}
              onChange={(e) =>
                updateOsc(key, { warpMode: e.target.value as WarpMode })
              }
            >
              {WARP_MODES.map((m) => (
                <option key={m} value={m}>
                  {m.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="synth-knobs-4">
          <KnobControl
            size={42}
            label="WT POS"
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.35}
            value={osc.wtPos}
            formatValue={pct}
            onChange={(wtPos) => updateOsc(key, { wtPos })}
          />
          <KnobControl
            size={42}
            label="WARP"
            min={0}
            max={1}
            step={0.01}
            defaultValue={0}
            value={osc.warpAmount}
            formatValue={pct}
            onChange={(warpAmount) => updateOsc(key, { warpAmount })}
          />
          <KnobControl
            size={42}
            label="FINE"
            min={-50}
            max={50}
            step={1}
            defaultValue={0}
            bipolar
            value={osc.fineCents}
            formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}c`}
            onChange={(fineCents) => updateOsc(key, { fineCents })}
          />
          <KnobControl
            size={42}
            label="LEVEL"
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.8}
            value={osc.level}
            formatValue={pct}
            onChange={(level) => updateOsc(key, { level })}
          />
        </div>
      </section>
    );
  };

  return (
    <section
      className="workspace-view synth-view"
      aria-label="Serum-Lite Synth Engine"
    >
      {/* Top Toolbar */}
      <div className="panel synth-toolbar">
        <div className="synth-track-tabs" role="group" aria-label="Synth track">
          {TRACK_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="key"
              aria-pressed={track === t.id}
              onClick={() => setSelectedSynthTrack(t.id)}
            >
              {t.label} <em>{t.voices}</em>
            </button>
          ))}
        </div>

        <label className="synth-preset-field">
          <span>Preset</span>
          <select
            aria-label="Synth preset"
            value={patch.id}
            onChange={(e) => loadSynthPreset(track, e.target.value)}
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="key"
          onClick={() => resetSynthPatch(track)}
        >
          Reset Patch
        </button>

        <button
          type="button"
          className="key synth-audition-btn"
          onClick={() => void audioEngine.auditionSynth(track)}
          title="Play audition phrase with current synth edits"
        >
          Audition
        </button>

        <button
          type="button"
          className="key"
          onClick={() => openBusFxRack(track)}
        >
          BUS FX ({enabledFxCount}) →
        </button>
      </div>

      {/* Upper Row: OSC A | OSC B | SUB+NOISE+DRIFT | FILTER */}
      <div className="synth-top-grid">
        {renderOscCard('oscA', 'OSC A', '#ff9048')}
        {renderOscCard('oscB', 'OSC B', '#84dfcf')}

        {/* SUB / NOISE / DRIFT */}
        <section className="panel synth-card">
          <div className="synth-card-head">
            <h3>SUB / NOISE / DRIFT</h3>
          </div>

          <div className="synth-utility-block">
            <div className="synth-utility-left">
              <div className="synth-mini-pills">
                <button
                  type="button"
                  className="synth-power"
                  aria-pressed={patch.sub.enabled}
                  onClick={() =>
                    updateSynthPatch(track, {
                      sub: { ...patch.sub, enabled: !patch.sub.enabled },
                    })
                  }
                >
                  <i />
                  SUB
                </button>
                {(['sine', 'triangle'] as const).map((shape) => (
                  <button
                    key={shape}
                    type="button"
                    className="synth-pill"
                    aria-pressed={patch.sub.shape === shape}
                    onClick={() =>
                      updateSynthPatch(track, {
                        sub: { ...patch.sub, shape },
                      })
                    }
                  >
                    {shape === 'sine' ? 'SIN' : 'TRI'}
                  </button>
                ))}
              </div>
              <div className="synth-mini-pills" aria-label="Sub octave">
                <span className="synth-sub-tag">OCT</span>
                {([-2, -1, 0] as const).map((oct) => (
                  <button
                    key={oct}
                    type="button"
                    className="synth-pill"
                    aria-label={`Sub octave ${oct}`}
                    aria-pressed={patch.sub.octave === oct}
                    onClick={() =>
                      updateSynthPatch(track, {
                        sub: { ...patch.sub, octave: oct },
                      })
                    }
                  >
                    {oct}
                  </button>
                ))}
              </div>
            </div>
            <div className="synth-utility-knob">
              <KnobControl
                size={40}
                label="LEVEL"
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.3}
                value={patch.sub.level}
                formatValue={pct}
                onChange={(level) =>
                  updateSynthPatch(track, { sub: { ...patch.sub, level } })
                }
              />
            </div>
          </div>

          <div className="synth-utility-block">
            <div className="synth-utility-left">
              <div className="synth-mini-pills">
                <button
                  type="button"
                  className="synth-power"
                  aria-pressed={patch.noise.enabled}
                  onClick={() =>
                    updateSynthPatch(track, {
                      noise: { ...patch.noise, enabled: !patch.noise.enabled },
                    })
                  }
                >
                  <i />
                  NOISE
                </button>
                {(['loop', 'one-shot'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className="synth-pill"
                    aria-pressed={patch.noise.mode === mode}
                    onClick={() =>
                      updateSynthPatch(track, {
                        noise: { ...patch.noise, mode },
                      })
                    }
                  >
                    {mode === 'loop' ? 'LOOP' : '1-SH'}
                  </button>
                ))}
              </div>
              <select
                className="synth-mini-select"
                aria-label="Noise type"
                value={patch.noise.type}
                onChange={(e) =>
                  updateSynthPatch(track, {
                    noise: { ...patch.noise, type: e.target.value as NoiseType },
                  })
                }
              >
                {NOISE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {NOISE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="synth-utility-knob">
              <KnobControl
                size={40}
                label="LEVEL"
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.1}
                value={patch.noise.level}
                formatValue={pct}
                onChange={(level) =>
                  updateSynthPatch(track, {
                    noise: { ...patch.noise, level },
                  })
                }
              />
            </div>
          </div>

          <div className="synth-utility-block">
            <button
              type="button"
              className="synth-power"
              aria-pressed={patch.randomPhase}
              onClick={() =>
                updateSynthPatch(track, { randomPhase: !patch.randomPhase })
              }
            >
              <i />
              RND PHASE
            </button>
            <div className="synth-utility-knob">
              <KnobControl
                size={40}
                label="DRIFT"
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.22}
                value={patch.analogDrift}
                formatValue={pct}
                onChange={(analogDrift) =>
                  updateSynthPatch(track, { analogDrift })
                }
              />
            </div>
          </div>
        </section>

        {/* FILTER */}
        <section className="panel synth-card filter-card">
          <div className="synth-card-head">
            <h3>FILTER</h3>
            <select
              className="synth-mini-select"
              aria-label="Filter type"
              value={patch.filter.type}
              onChange={(e) =>
                updateSynthPatch(track, {
                  filter: {
                    ...patch.filter,
                    type: e.target.value as SynthFilterType,
                  },
                })
              }
            >
              {FILTER_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {FILTER_LABELS[ft]}
                </option>
              ))}
            </select>
            <div
              className="synth-route-pills"
              role="group"
              aria-label="Filter routing"
            >
              {(['a', 'b', 'sub', 'noise'] as const).map((src) => (
                <button
                  key={src}
                  type="button"
                  className="synth-pill"
                  aria-pressed={patch.filter.routing[src]}
                  onClick={() =>
                    updateSynthPatch(track, {
                      filter: {
                        ...patch.filter,
                        routing: {
                          ...patch.filter.routing,
                          [src]: !patch.filter.routing[src],
                        },
                      },
                    })
                  }
                >
                  {src === 'sub' ? 'S' : src === 'noise' ? 'N' : src.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <FilterCurveDisplay
            type={patch.filter.type}
            cutoffHz={patch.filter.cutoffHz}
            resonance={patch.filter.resonance}
            drive={patch.filter.drive}
          />

          <div className="synth-knobs-4">
            <KnobControl
              size={44}
              label="CUTOFF"
              min={40}
              max={18000}
              step={10}
              scale="log"
              defaultValue={2800}
              value={patch.filter.cutoffHz}
              formatValue={hzFmt}
              onChange={(cutoffHz) =>
                updateSynthPatch(track, {
                  filter: { ...patch.filter, cutoffHz },
                })
              }
            />
            <KnobControl
              size={44}
              label="RESO"
              min={0.3}
              max={18}
              step={0.1}
              defaultValue={1.1}
              value={patch.filter.resonance}
              formatValue={(v) => `Q ${v.toFixed(1)}`}
              onChange={(resonance) =>
                updateSynthPatch(track, {
                  filter: { ...patch.filter, resonance },
                })
              }
            />
            <KnobControl
              size={44}
              label="DRIVE"
              min={0}
              max={1}
              step={0.01}
              defaultValue={0.14}
              value={patch.filter.drive}
              formatValue={pct}
              onChange={(drive) =>
                updateSynthPatch(track, {
                  filter: { ...patch.filter, drive },
                })
              }
            />
            <KnobControl
              size={44}
              label="KEYTRK"
              min={0}
              max={1}
              step={0.01}
              defaultValue={0.35}
              value={patch.filter.keytrack}
              formatValue={pct}
              onChange={(keytrack) =>
                updateSynthPatch(track, {
                  filter: { ...patch.filter, keytrack },
                })
              }
            />
          </div>
        </section>
      </div>

      {/* Lower Row: ENV+LFO | MOD MATRIX | MACROS+VOICING */}
      <div className="synth-bot-grid">
        {/* ENV + LFO */}
        <section className="panel synth-card env-lfo-card">
          <div className="synth-sub-bay">
            <div className="synth-card-head">
              <h3>ENVELOPES</h3>
              <div className="synth-mini-pills">
                <button
                  type="button"
                  className="synth-pill"
                  aria-pressed={activeEnv === 'env1'}
                  onClick={() => setActiveEnv('env1')}
                >
                  ENV 1 · AMP
                </button>
                <button
                  type="button"
                  className="synth-pill"
                  aria-pressed={activeEnv === 'env2'}
                  onClick={() => setActiveEnv('env2')}
                >
                  ENV 2 · MOD
                </button>
              </div>
            </div>
            <div className="synth-sub-row">
              <AdsrCurveDisplay
                env={envObj}
                accent={activeEnv === 'env1' ? '#ff9048' : '#84dfcf'}
              />
              <div className="synth-knobs-4">
                <KnobControl
                  size={40}
                  label="ATK"
                  min={0.002}
                  max={4}
                  step={0.005}
                  scale="log"
                  defaultValue={0.012}
                  value={envObj.attackSec}
                  formatValue={secFmt}
                  onChange={(attackSec) =>
                    updateSynthPatch(track, {
                      [activeEnv]: { ...envObj, attackSec },
                    })
                  }
                />
                <KnobControl
                  size={40}
                  label="DEC"
                  min={0.01}
                  max={6}
                  step={0.01}
                  scale="log"
                  defaultValue={0.6}
                  value={envObj.decaySec}
                  formatValue={secFmt}
                  onChange={(decaySec) =>
                    updateSynthPatch(track, {
                      [activeEnv]: { ...envObj, decaySec },
                    })
                  }
                />
                <KnobControl
                  size={40}
                  label="SUS"
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0.35}
                  value={envObj.sustain}
                  formatValue={pct}
                  onChange={(sustain) =>
                    updateSynthPatch(track, {
                      [activeEnv]: { ...envObj, sustain },
                    })
                  }
                />
                <KnobControl
                  size={40}
                  label="REL"
                  min={0.015}
                  max={6}
                  step={0.01}
                  scale="log"
                  defaultValue={0.6}
                  value={envObj.releaseSec}
                  formatValue={secFmt}
                  onChange={(releaseSec) =>
                    updateSynthPatch(track, {
                      [activeEnv]: { ...envObj, releaseSec },
                    })
                  }
                />
              </div>
            </div>
          </div>

          <div className="synth-sub-bay">
            <div className="synth-card-head">
              <h3>LFO</h3>
              <div className="synth-mini-pills">
                <button
                  type="button"
                  className="synth-pill cyan"
                  aria-pressed={activeLfo === 'lfo1'}
                  onClick={() => setActiveLfo('lfo1')}
                >
                  LFO 1
                </button>
                <button
                  type="button"
                  className="synth-pill cyan"
                  aria-pressed={activeLfo === 'lfo2'}
                  onClick={() => setActiveLfo('lfo2')}
                >
                  LFO 2
                </button>
                {LFO_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="synth-pill cyan"
                    aria-pressed={lfoObj.mode === m}
                    onClick={() =>
                      updateSynthPatch(track, {
                        [activeLfo]: { ...lfoObj, mode: m },
                      })
                    }
                  >
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="synth-sub-row">
              <div className="synth-utility-left">
                <LfoWaveDisplay shape={lfoObj.shape} />
                <div className="synth-mini-pills">
                  {LFO_SHAPES.map((shape) => (
                    <button
                      key={shape}
                      type="button"
                      className="synth-pill cyan"
                      aria-pressed={lfoObj.shape === shape}
                      onClick={() =>
                        updateSynthPatch(track, {
                          [activeLfo]: { ...lfoObj, shape },
                        })
                      }
                    >
                      {shape === 'sine'
                        ? 'SIN'
                        : shape === 'triangle'
                          ? 'TRI'
                          : shape === 'ramp'
                            ? 'RMP'
                            : 'RND'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="lfo-controls-col">
                <label className="synth-micro-field">
                  <span>SYNC</span>
                  <select
                    className="synth-mini-select"
                    aria-label={`${activeLfo} sync`}
                    value={lfoObj.syncRate}
                    onChange={(e) =>
                      updateSynthPatch(track, {
                        [activeLfo]: {
                          ...lfoObj,
                          syncRate: e.target.value as typeof lfoObj.syncRate,
                        },
                      })
                    }
                  >
                    {LFO_SYNC_RATES.map((r) => (
                      <option key={r} value={r}>
                        {r.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="lfo-rate-wrap">
                  <KnobControl
                    size={40}
                    label="RATE"
                    min={0.05}
                    max={24}
                    step={0.05}
                    scale="log"
                    defaultValue={1.8}
                    value={lfoObj.rateHz}
                    formatValue={(v) => `${v.toFixed(1)}Hz`}
                    onChange={(rateHz) =>
                      updateSynthPatch(track, {
                        [activeLfo]: { ...lfoObj, rateHz },
                      })
                    }
                  />
                  <KnobControl
                    size={40}
                    label="RISE"
                    min={0}
                    max={2}
                    step={0.02}
                    defaultValue={0}
                    value={lfoObj.riseSec}
                    formatValue={secFmt}
                    onChange={(riseSec) =>
                      updateSynthPatch(track, {
                        [activeLfo]: { ...lfoObj, riseSec },
                      })
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* MOD MATRIX */}
        <section className="panel synth-card">
          <div className="synth-card-head">
            <h3>
              MOD MATRIX{' '}
              <em>
                {patch.modMatrix.length} / {MAX_MOD_ROUTES}
              </em>
            </h3>
            <button
              type="button"
              className="key"
              disabled={patch.modMatrix.length >= MAX_MOD_ROUTES}
              onClick={() => addModRoute(track)}
            >
              + ROUTE
            </button>
          </div>

          <div className="mod-list well" role="region" aria-label="Modulation routes">
            {patch.modMatrix.length === 0 ? (
              <div className="mod-empty">
                No active modulation routes. Click <b>+ ROUTE</b> to modulate
                cutoff, pitch, pan, or wavetable.
              </div>
            ) : (
              patch.modMatrix.map((route) => (
                <div key={route.id} className="mod-row">
                  <select
                    aria-label="Mod source"
                    value={route.source}
                    onChange={(e) =>
                      updateModRoute(track, route.id, {
                        source: e.target.value as ModSource,
                      })
                    }
                  >
                    {MOD_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {MOD_SRC_LABELS[s]}
                      </option>
                    ))}
                  </select>
                  <span aria-hidden="true">→</span>
                  <select
                    aria-label="Mod destination"
                    value={route.destination}
                    onChange={(e) =>
                      updateModRoute(track, route.id, {
                        destination: e.target.value as ModDestination,
                      })
                    }
                  >
                    {MOD_DESTINATIONS.map((d) => (
                      <option key={d} value={d}>
                        {MOD_DST_LABELS[d]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="range"
                    aria-label="Mod amount"
                    min={-1}
                    max={1}
                    step={0.02}
                    value={route.amount}
                    onChange={(e) =>
                      updateModRoute(track, route.id, {
                        amount: Number(e.target.value),
                      })
                    }
                  />
                  <strong>
                    {route.amount > 0 ? '+' : ''}
                    {Math.round(route.amount * 100)}%
                  </strong>
                  <button
                    type="button"
                    className="mod-del"
                    aria-label="Remove mod route"
                    onClick={() => removeModRoute(track, route.id)}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* MACROS + VOICING */}
        <section className="panel synth-card">
          <div className="synth-card-head">
            <h3>4 MACROS</h3>
          </div>

          <div className="macro-grid">
            {patch.macros.map((macro, idx) => (
              <div key={macro.id} className="macro-cell">
                <KnobControl
                  size={46}
                  label={macro.name}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0.5}
                  value={macro.value}
                  formatValue={pct}
                  onChange={(value) => setSynthMacro(track, idx, { value })}
                />
                <input
                  type="text"
                  className="macro-name-input"
                  aria-label={`Macro ${idx + 1} name`}
                  maxLength={10}
                  value={macro.name}
                  onChange={(e) =>
                    setSynthMacro(track, idx, { name: e.target.value })
                  }
                />
              </div>
            ))}
          </div>

          <div className="voicing-bay">
            <div className="voicing-head">
              <h4>VOICING</h4>
              <span className="voicing-cap">MAX {patch.voicing.maxVoices}V</span>
              <div className="synth-mini-pills">
                {(['poly', 'mono'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className="synth-pill"
                    aria-pressed={patch.voicing.mode === mode}
                    onClick={() =>
                      updateSynthPatch(track, {
                        voicing: { ...patch.voicing, mode },
                      })
                    }
                  >
                    {mode.toUpperCase()}
                  </button>
                ))}
                <button
                  type="button"
                  className="synth-pill"
                  aria-pressed={patch.voicing.legato}
                  onClick={() =>
                    updateSynthPatch(track, {
                      voicing: {
                        ...patch.voicing,
                        legato: !patch.voicing.legato,
                      },
                    })
                  }
                >
                  LEG
                </button>
              </div>
            </div>

            <div className="synth-knobs-3">
              <KnobControl
                size={42}
                label="GLIDE"
                min={0}
                max={0.5}
                step={0.005}
                defaultValue={0}
                value={patch.voicing.glideSec}
                formatValue={secFmt}
                onChange={(glideSec) =>
                  updateSynthPatch(track, {
                    voicing: { ...patch.voicing, glideSec },
                  })
                }
              />
              <KnobControl
                size={42}
                label="VEL→CUT"
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.4}
                value={patch.voicing.velocityToCutoff}
                formatValue={pct}
                onChange={(velocityToCutoff) =>
                  updateSynthPatch(track, {
                    voicing: { ...patch.voicing, velocityToCutoff },
                  })
                }
              />
              <KnobControl
                size={42}
                label="WIDTH"
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.35}
                value={patch.voicing.stereoWidth}
                formatValue={pct}
                onChange={(stereoWidth) =>
                  updateSynthPatch(track, {
                    voicing: { ...patch.voicing, stereoWidth },
                  })
                }
              />
            </div>
          </div>
        </section>
      </div>
    </section>
  );
};
