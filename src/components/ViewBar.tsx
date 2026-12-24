import { useEffect, useRef } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { CHANNEL_VIEWS, STUDIO_CHANNELS, useLabStore } from '../store/useLabStore';
import { FX_BUS_IDS } from '../types/fx';
import { tracks } from '../types/music';

const mainLabels = { chords: 'PADS / ROLL', melody: 'KEY PLAY', drums: 'STEPS & KIT' };

export function ViewBar() {
  const channel = useLabStore((s) => s.activeChannel);
  const view = useLabStore((s) => s.channelSubView);
  const select = useLabStore((s) => s.setActiveChannel);
  const selectView = useLabStore((s) => s.setChannelSubView);
  const rack = useLabStore((s) => s.fxRack);
  const mix = useLabStore((s) => s.mix);
  const masterMuted = useLabStore((s) => s.masterMix.muted);
  const keyPlay = useLabStore((s) => s.keyboardPlayEnabled);
  const bending = useLabStore((s) => s.bend.enabled);
  const section = useLabStore(
    (s) => s.song.sections.find((x) => x.id === s.song.activeId)!.name,
  );
  const solo = tracks.some((track) => mix[track].solo);
  const lamps = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    // Meter the buses without subscribing React to the playhead or audio frames.
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      for (const bus of FX_BUS_IDS) {
        const lamp = lamps.current.get(bus);
        if (lamp) lamp.toggleAttribute('data-signal', audioEngine.getBusLevel(bus) > 0.003);
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="view-bar" role="navigation" aria-label="Studio navigation">
      <strong className="view-section" title="Section open in the editors">
        {section}
      </strong>
      <div className="view-tabs" role="group" aria-label="Channels">
        {STUDIO_CHANNELS.map((id, index) => {
          const muted = id === 'master' ? masterMuted :
            id !== 'mix' && (mix[id].muted || (solo && !mix[id].solo));
          const count = id === 'mix' ? null : rack[id].filter((fx) => fx.enabled).length;
          const shortcut = keyPlay ? undefined : String(index + 1);
          return (
            <button type="button" className="view-tab" key={id}
              aria-label={id.toUpperCase()} aria-pressed={channel === id}
              aria-keyshortcuts={shortcut} data-channel={id} data-muted={muted}
              title={`${id.toUpperCase()}${muted ? ' · Muted' : ''}${count === null ? '' : ` · ${count} active FX`}${shortcut ? ` [${shortcut}]` : ''}`}
              onClick={() => select(id)}>
              {id !== 'mix' && <i ref={(el) => {
                if (el) lamps.current.set(id, el);
                else lamps.current.delete(id);
              }} />}
              {id.toUpperCase()}
              {count !== null && <em className="view-badge">{count}</em>}
            </button>
          );
        })}
      </div>
      {channel !== 'mix' && (
        <div className="view-modes" role="group" aria-label={`${channel} modes`}>
          {CHANNEL_VIEWS[channel].map((mode) => (
            <button type="button" className="view-tab" key={mode}
              aria-pressed={view === mode} onClick={() => selectView(mode)}>
              {mode === 'bend' && <i data-signal={bending ? '' : undefined} />}
              {channel === 'master' ? 'MASTER FX' :
                mode === 'main' && channel !== 'bass' ? mainLabels[channel] : mode.toUpperCase()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
