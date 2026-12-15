import React, { useEffect, useRef, useState } from 'react';
import { chainPresets } from '../../data/fxPresets';
import { FX_PLUGINS_BY_CATEGORY } from '../../engine/fx/fxRegistry';
import { MAX_FX_PER_BUS, useLabStore } from '../../store/useLabStore';
import { FX_BUS_IDS, type FxBusId } from '../../types/fx';
import { tracks, type Track } from '../../types/music';
import { FxPluginModule } from './FxPluginModule';
import './fxRack.css';

const BUS_META: Record<FxBusId, { label: string; route: string }> = {
  chords: { label: 'CHORDS', route: 'RHODES → CHORDS BUS → MASTER' },
  bass: { label: 'BASS', route: 'SUB BASS → BASS BUS → MASTER' },
  melody: { label: 'MELODY', route: 'LEAD SYNTH → MELODY BUS → MASTER' },
  drums: { label: 'DRUMS', route: 'LO-FI KIT → DRUMS BUS → MASTER' },
  master: { label: 'MASTER', route: 'SUMMED MIX → MASTER BUS → LIMITER' },
};

export const FxRackView: React.FC = () => {
  const selectedBus = useLabStore((s) => s.selectedFxBus);
  const fxRack = useLabStore((s) => s.fxRack);
  const mix = useLabStore((s) => s.mix);
  const masterMix = useLabStore((s) => s.masterMix);

  const setSelectedFxBus = useLabStore((s) => s.setSelectedFxBus);
  const addFx = useLabStore((s) => s.addFx);
  const resetFxRack = useLabStore((s) => s.resetFxRack);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const chain = fxRack[selectedBus] ?? [];
  const canAddMore = chain.length < MAX_FX_PER_BUS;

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        drawerRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [drawerOpen]);

  const isBusMuted = (bus: FxBusId) => {
    if (bus === 'master') return masterMix.muted;
    const t = bus as Track;
    const anySolo = tracks.some((tr) => mix[tr].solo);
    return mix[t].muted || (anySolo && !mix[t].solo);
  };

  return (
    <section
      className="workspace-view fx-rack-view panel"
      aria-label="DAW FX Rack console"
    >
      <div className="rail fx-rack-toolbar">
        <div
          className="fx-bus-tabs"
          role="group"
          aria-label="Effect bus selector"
        >
          {FX_BUS_IDS.map((bus) => {
            const items = fxRack[bus] ?? [];
            const enabledCount = items.filter((i) => i.enabled).length;
            return (
              <button
                key={bus}
                type="button"
                className="key fx-bus-btn"
                aria-pressed={selectedBus === bus}
                data-muted={String(isBusMuted(bus))}
                onClick={() => setSelectedFxBus(bus)}
              >
                <i data-hot={String(enabledCount > 0)} />
                <span>{BUS_META[bus].label}</span>
                <em className="fx-bus-count">{items.length}</em>
              </button>
            );
          })}
        </div>

        <select
          aria-label="Chain preset"
          className="well chain-preset"
          value=""
          title="Replace the selected bus chain"
          onChange={(e) =>
            useLabStore
              .getState()
              .loadChain(selectedBus, Number(e.target.value))
          }
        >
          <option value="" disabled>
            Chain presets
          </option>
          {chainPresets.map(({ name }, index) => (
            <option value={index} key={name}>
              {name}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="key"
          onClick={() => resetFxRack(selectedBus)}
          title={
            selectedBus === 'master'
              ? 'Restore default Master chain (Tape, Lo-Fi Reverb, Soft Clipper)'
              : 'Clear all effects on this channel bus'
          }
        >
          {selectedBus === 'master' ? 'DEFAULT CHAIN' : 'CLEAR BUS'}
        </button>

        <button
          ref={triggerRef}
          type="button"
          className="key fx-add-btn"
          aria-expanded={drawerOpen}
          disabled={!canAddMore}
          onClick={() => setDrawerOpen((prev) => !prev)}
        >
          {canAddMore ? '+ ADD FX' : `${MAX_FX_PER_BUS}/${MAX_FX_PER_BUS} FULL`}
        </button>
      </div>

      {drawerOpen && (
        <div
          ref={drawerRef}
          className="fx-drawer"
          role="dialog"
          aria-label={`Add effect to ${BUS_META[selectedBus].label} bus`}
        >
          <div className="fx-drawer-head">
            <span>
              INSERT INTO <strong>{BUS_META[selectedBus].label}</strong>
            </span>
            <small>
              {chain.length} / {MAX_FX_PER_BUS} SLOTS
            </small>
            <button
              type="button"
              className="fx-icon-btn"
              aria-label="Close Add FX menu"
              onClick={() => setDrawerOpen(false)}
            >
              ×
            </button>
          </div>
          <div className="fx-drawer-groups">
            {FX_PLUGINS_BY_CATEGORY.map(({ category, plugins }) => (
              <div key={category} className="fx-drawer-group">
                <h3>{category}</h3>
                <div className="fx-drawer-items">
                  {plugins.map((plugin) => (
                    <button
                      key={plugin.type}
                      type="button"
                      className="fx-drawer-item"
                      disabled={!canAddMore}
                      onClick={() => {
                        addFx(selectedBus, plugin.type);
                        setDrawerOpen(false);
                      }}
                    >
                      <span className={`fx-swatch fx-swatch-${plugin.type}`} />
                      <div>
                        <strong>{plugin.name}</strong>
                        <small>{plugin.tagline}</small>
                      </div>
                      <em>+</em>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        className="fx-chain-stage well"
        role="region"
        aria-label="Signal chain"
      >
        {chain.length === 0 ? (
          <div className="fx-empty-chain">
            <strong>
              {BUS_META[selectedBus].label} BUS — DIRECT DRY SIGNAL
            </strong>
            <p>
              No insert effects active on this bus. Click <b>+ ADD FX</b> to
              build a custom serial processing chain.
            </p>
            <button
              type="button"
              className="key fx-add-btn"
              onClick={() => setDrawerOpen(true)}
            >
              + INSERT FIRST EFFECT
            </button>
          </div>
        ) : (
          <div className="fx-chain-strip">
            <div className="fx-endpoint-tag">
              <small>IN</small>
              <span>{BUS_META[selectedBus].label}</span>
            </div>
            {chain.map((inst, index) => (
              <React.Fragment key={inst.id}>
                <span className="fx-cable-arrow" aria-hidden="true">
                  →
                </span>
                <FxPluginModule
                  bus={selectedBus}
                  instance={inst}
                  index={index}
                  total={chain.length}
                />
              </React.Fragment>
            ))}
            {canAddMore && (
              <>
                <span className="fx-cable-arrow" aria-hidden="true">
                  →
                </span>
                <button
                  type="button"
                  className="fx-tail-insert"
                  onClick={() => setDrawerOpen(true)}
                >
                  <span>+</span>
                  <small>INSERT FX</small>
                </button>
              </>
            )}
            <span className="fx-cable-arrow" aria-hidden="true">
              →
            </span>
            <div className="fx-endpoint-tag out">
              <small>OUT</small>
              <span>{selectedBus === 'master' ? 'LIMITER' : 'MASTER'}</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
