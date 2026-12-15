import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { FX_PLUGINS } from '../engine/fx/fxRegistry';
import { clamp } from '../engine/fx/dspUtils';
import { defaultMix, useLabStore } from '../store/useLabStore';
import type { FxBusId, FxInstance } from '../types/fx';
import { tracks, type Track } from '../types/music';
import { KnobControl } from './KnobControl';
import './mixView.css';

interface VerticalFaderProps {
  readonly label: string;
  readonly value: number;
  readonly min?: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly accent?: 'amber' | 'cyan';
  readonly onChange: (val: number) => void;
}

const VerticalFader: React.FC<VerticalFaderProps> = ({
  label,
  value,
  min = 0,
  max,
  defaultValue,
  accent = 'amber',
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    startY: number;
    startValue: number;
    fine: boolean;
  } | null>(null);

  const norm = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;

  const valueFromPointer = (clientY: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return value;
    const rawNorm = clamp((rect.bottom - clientY) / rect.height, 0, 1);
    return Number((min + rawNorm * (max - min)).toFixed(3));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const hitCap = (e.target as HTMLElement).closest('.fader-cap') !== null;
    const startVal = hitCap ? value : valueFromPointer(e.clientY);
    if (!hitCap) onChange(startVal);
    dragRef.current = {
      startY: e.clientY,
      startValue: startVal,
      fine: e.shiftKey,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const rect = trackRef.current?.getBoundingClientRect();
    const span = rect && rect.height > 20 ? rect.height : 170;
    const scale = e.shiftKey || dragRef.current.fine ? span * 2.5 : span;
    const delta = (dragRef.current.startY - e.clientY) / scale;
    const next = clamp(
      dragRef.current.startValue + delta * (max - min),
      min,
      max,
    );
    onChange(Number(next.toFixed(3)));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = (max - min) * (e.shiftKey ? 0.01 : 0.05);
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(Number(clamp(value + step, min, max).toFixed(3)));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(Number(clamp(value - step, min, max).toFixed(3)));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={`${label} fader`}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(value.toFixed(2))}
      className={`fader-track accent-${accent}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={() => onChange(defaultValue)}
      onKeyDown={handleKeyDown}
    >
      <div className="fader-ticks" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="fader-slot">
        <div
          className="fader-fill"
          style={{ height: `${Math.round(norm * 100)}%` }}
        />
      </div>
      <div
        className="fader-cap"
        style={{ bottom: `calc(${(norm * 100).toFixed(2)}% - 12px)` }}
      >
        <span />
      </div>
    </div>
  );
};

function formatDb(linear: number): string {
  if (linear <= 0.004) return '-∞ dB';
  const db = 20 * Math.log10(linear);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

function formatPan(pan: number): string {
  if (Math.abs(pan) < 0.025) return 'C';
  const amt = Math.round(Math.abs(pan) * 100);
  return pan < 0 ? `L${amt}` : `R${amt}`;
}

const BusInsertPills: React.FC<{
  readonly bus: FxBusId;
  readonly chain: readonly FxInstance[];
}> = ({ bus, chain }) => {
  const openBusFxRack = useLabStore((s) => s.openBusFxRack);
  return (
    <div className="strip-inserts well" aria-label={`${bus} FX inserts`}>
      {chain.map((inst) => (
        <button
          key={inst.id}
          type="button"
          className="strip-fx-pill"
          data-enabled={String(inst.enabled)}
          title={`${FX_PLUGINS[inst.type].name} — Click to edit in FX Rack`}
          onClick={() => openBusFxRack(bus)}
        >
          {FX_PLUGINS[inst.type].shortName}
        </button>
      ))}
      <button
        type="button"
        className="strip-fx-add"
        title={`Open ${bus.toUpperCase()} FX chain`}
        onClick={() => openBusFxRack(bus)}
      >
        + FX
      </button>
    </div>
  );
};

export const MixView: React.FC = () => {
  const mix = useLabStore((s) => s.mix);
  const select = useLabStore((s) => s.setActiveChannel);
  const masterMix = useLabStore((s) => s.masterMix);
  const fxRack = useLabStore((s) => s.fxRack);
  const melodyEnabled = useLabStore((s) => s.melody.enabled);
  const drumsEnabled = useLabStore((s) => s.drums.enabled);

  const setMix = useLabStore((s) => s.setMix);
  const setMasterMix = useLabStore((s) => s.setMasterMix);
  const setMelody = useLabStore((s) => s.setMelody);
  const setDrums = useLabStore((s) => s.setDrums);

  const meterRefs = useRef<Partial<Record<FxBusId, HTMLDivElement | null>>>({});
  const peakHold = useRef<Record<FxBusId, number>>({
    chords: 0,
    bass: 0,
    melody: 0,
    drums: 0,
    master: 0,
  });

  useEffect(() => {
    let frame = 0;
    const renderMeters = () => {
      if (!document.hidden) {
        const buses: readonly FxBusId[] = [...tracks, 'master'];
        for (const bus of buses) {
          const level = audioEngine.getBusLevel(bus);
          const prev = peakHold.current[bus];
          const smoothed =
            level > prev
              ? prev + (level - prev) * 0.65
              : Math.max(0, prev * 0.86);
          peakHold.current[bus] = smoothed;
          const el = meterRefs.current[bus];
          if (el) {
            el.style.transform = `scaleY(${Math.max(0.015, smoothed).toFixed(3)})`;
          }
        }
      }
      frame = requestAnimationFrame(renderMeters);
    };
    frame = requestAnimationFrame(renderMeters);
    return () => cancelAnimationFrame(frame);
  }, []);

  const anySolo = tracks.some((t) => mix[t].solo);

  const trackMeta: Record<Track, { title: string; ch: string }> = {
    chords: { title: 'CHORDS', ch: 'CH 1' },
    bass: { title: 'BASS', ch: 'CH 2' },
    melody: { title: 'MELODY', ch: 'CH 3' },
    drums: { title: 'DRUMS', ch: 'CH 10' },
  };

  return (
    <section
      className="workspace-view mix-console panel"
      aria-label="5-Bus Mix Console"
    >
      <div className="rail">
        <h2>Console Mixer</h2>
        <span className="mix-console-sub">
          4 CHANNEL STRIPS → MASTER BUS · CLICK ANY FX PILL TO EDIT CHAIN
        </span>
      </div>

      <div className="mix-strips-grid">
        {tracks.map((track) => {
          const strip = mix[track];
          const mutedBySolo = anySolo && !strip.solo;
          const midiToggleable = track === 'melody' || track === 'drums';
          const midiActive =
            track === 'melody'
              ? melodyEnabled
              : track === 'drums'
                ? drumsEnabled
                : true;

          return (
            <article
              key={track}
              className="channel-strip"
              data-silenced={String(strip.muted || mutedBySolo)}
            >
              <header className="strip-head">
                <div>
                  <h3><button type="button" onClick={() => select(track, 'main')}>
                    {trackMeta[track].title}
                  </button></h3>
                  <small>{trackMeta[track].ch}</small>
                </div>
                {midiToggleable ? (
                  <button
                    type="button"
                    className="key strip-midi-btn"
                    aria-pressed={midiActive}
                    onClick={() =>
                      track === 'melody'
                        ? setMelody({ enabled: !melodyEnabled })
                        : setDrums({ enabled: !drumsEnabled })
                    }
                  >
                    {midiActive ? 'ON' : 'OFF'}
                  </button>
                ) : (
                  <span className="strip-live-tag">MIDI ON</span>
                )}
              </header>

              <BusInsertPills bus={track} chain={fxRack[track]} />

              <div className="strip-pan-row">
                <KnobControl
                  size={48}
                  label="PAN"
                  min={-1}
                  max={1}
                  step={0.02}
                  defaultValue={0}
                  bipolar
                  value={strip.pan}
                  formatValue={formatPan}
                  onChange={(pan) => setMix(track, { pan })}
                />
              </div>

              <div className="strip-ms-row">
                <button
                  type="button"
                  className="strip-ms-btn mute"
                  aria-pressed={strip.muted}
                  aria-label={`Mute ${track}`}
                  onClick={() => setMix(track, { muted: !strip.muted })}
                >
                  M
                </button>
                <button
                  type="button"
                  className="strip-ms-btn solo"
                  aria-pressed={strip.solo}
                  aria-label={`Solo ${track}`}
                  onClick={() => setMix(track, { solo: !strip.solo })}
                >
                  S
                </button>
              </div>

              <div className="strip-fader-bay">
                <VerticalFader
                  label={track}
                  value={strip.volume}
                  max={1}
                  defaultValue={defaultMix[track].volume}
                  onChange={(volume) => setMix(track, { volume })}
                />
                <div className="strip-meter-well" aria-hidden="true">
                  <div
                    ref={(el) => {
                      meterRefs.current[track] = el;
                    }}
                    className="strip-meter-bar"
                  />
                </div>
              </div>

              <footer className="strip-readout">
                <strong>
                  {strip.muted || mutedBySolo
                    ? mutedBySolo && !strip.muted
                      ? 'SOLO DIM'
                      : 'MUTED'
                    : formatDb(strip.volume)}
                </strong>
              </footer>
            </article>
          );
        })}

        {/* MASTER BUS STRIP */}
        <article
          className="channel-strip channel-strip-master"
          data-silenced={String(masterMix.muted)}
        >
          <header className="strip-head">
            <div>
              <h3><button type="button" onClick={() => select('master', 'fx')}>MASTER</button></h3>
              <small>MAIN BUS</small>
            </div>
            <span className="strip-live-tag cyan">LIMITER</span>
          </header>

          <BusInsertPills bus="master" chain={fxRack.master} />

          <div className="strip-pan-row strip-master-badge well">
            <small>STEREO SUM</small>
            <strong>-1.0 dBTP</strong>
          </div>

          <div className="strip-ms-row">
            <button
              type="button"
              className="strip-ms-btn mute master-mute"
              aria-pressed={masterMix.muted}
              aria-label="Mute master"
              onClick={() => setMasterMix({ muted: !masterMix.muted })}
            >
              {masterMix.muted ? 'MUTED' : 'MUTE'}
            </button>
          </div>

          <div className="strip-fader-bay">
            <VerticalFader
              label="Master"
              value={masterMix.volume}
              max={1.25}
              defaultValue={1}
              accent="cyan"
              onChange={(volume) => setMasterMix({ volume })}
            />
            <div className="strip-meter-well master" aria-hidden="true">
              <div
                ref={(el) => {
                  meterRefs.current.master = el;
                }}
                className="strip-meter-bar cyan"
              />
            </div>
          </div>

          <footer className="strip-readout">
            <strong>
              {masterMix.muted ? 'MUTED' : formatDb(masterMix.volume)}
            </strong>
          </footer>
        </article>
      </div>
    </section>
  );
};
