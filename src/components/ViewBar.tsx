import React from 'react';
import { useLabStore } from '../store/useLabStore';
import { FX_BUS_IDS, type StudioView } from '../types/fx';
import { tracks } from '../types/music';

const VIEWS: ReadonlyArray<{ readonly id: StudioView; readonly label: string }> =
  [
    { id: 'perform', label: 'PERFORM' },
    { id: 'synth', label: 'SYNTH' },
    { id: 'fx', label: 'FX RACK' },
    { id: 'mix', label: 'MIX' },
  ];

export const ViewBar: React.FC = () => {
  const activeView = useLabStore((s) => s.activeView);
  const fxRack = useLabStore((s) => s.fxRack);
  const mix = useLabStore((s) => s.mix);
  const keyboardPlayEnabled = useLabStore((s) => s.keyboardPlayEnabled);
  const musicalKey = useLabStore((s) => s.key);
  const baseOctave = useLabStore((s) => s.keyboardBaseOctave);

  const setActiveView = useLabStore((s) => s.setActiveView);
  const setPerformDeckMode = useLabStore((s) => s.setPerformDeckMode);

  const activeFxCount = FX_BUS_IDS.reduce(
    (sum, bus) => sum + fxRack[bus].filter((fx) => fx.enabled).length,
    0,
  );
  const hasSolo = tracks.some((t) => mix[t].solo);
  const hasMute = tracks.some((t) => mix[t].muted);

  return (
    <div className="view-bar" role="navigation" aria-label="Studio views">
      <div className="view-tabs">
        {VIEWS.map((view) => (
          <button
            key={view.id}
            type="button"
            className="view-tab"
            aria-pressed={activeView === view.id}
            onClick={() => setActiveView(view.id)}
          >
            <i />
            <span>{view.label}</span>
            {view.id === 'fx' && (
              <em className="view-badge">{activeFxCount}</em>
            )}
            {view.id === 'mix' && (hasSolo || hasMute) && (
              <em
                className={hasSolo ? 'view-flag solo' : 'view-flag mute'}
                title={hasSolo ? 'Solo active' : 'Mute active'}
              >
                {hasSolo ? 'S' : 'M'}
              </em>
            )}
          </button>
        ))}
      </div>

      <div className="view-meta">
        {keyboardPlayEnabled && (
          <button
            type="button"
            className="view-kp-pill"
            onClick={() => {
              setPerformDeckMode('Melody');
              setActiveView('perform');
            }}
            title="Jump to Melody Keyboard"
          >
            <i />
            KEY PLAY · {musicalKey} · OCT {baseOctave}
          </button>
        )}
        <span className="view-arch-tag">WORKSTATION · 5-BUS DSP</span>
      </div>
    </div>
  );
};
