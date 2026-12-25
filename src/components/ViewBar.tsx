import { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { findPattern } from '../engine/song';
import { renamePattern } from '../store/songActions';
import {
  CHANNEL_VIEWS,
  STUDIO_CHANNELS,
  useLabStore,
  type ChannelSubView,
  type StudioChannel,
} from '../store/useLabStore';
import { FX_BUS_IDS } from '../types/fx';
import { tracks } from '../types/music';
import { showEditor, useLayout } from './layout';
import { NameField } from './Menu';

const LABELS: Record<ChannelSubView, string> = {
  main: 'Edit',
  roll: 'Piano roll',
  bend: 'Bend',
  synth: 'Sound',
  feel: 'Feel & tone',
  fx: 'Effects',
};
const MAIN_LABELS: Partial<Record<StudioChannel, string>> = {
  chords: 'Chords',
  bass: 'Line',
  melody: 'Melody',
  drums: 'Steps & kit',
};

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
  const open = useLabStore((s) =>
    channel === 'master' || channel === 'mix'
      ? null
      : findPattern(s.song, s.song.active[channel]),
  );
  const uses = useLabStore((s) =>
    open ? s.song.clips.filter((c) => c.patternId === open.id).length : 0,
  );
  const dock = useLayout((s) => s.dock);
  const [renaming, setRenaming] = useState(false);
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
              onClick={() => {
                // The tab of the editor on screen also closes it.
                if (id === channel && dock !== 'closed') useLayout.setState({ dock: 'closed' });
                else showEditor();
                select(id);
              }}>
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
      {open && dock !== 'closed' && (
        <div className="view-pattern">
          {renaming ? (
            <NameField
              value={open.name}
              label="Pattern name"
              onDone={(name) => {
                setRenaming(false);
                if (name) renamePattern(open.id, name);
              }}
            />
          ) : (
            <button type="button" title="Click to rename this pattern" onClick={() => setRenaming(true)}>
              {open.name}
            </button>
          )}
          <small>
            {uses > 1 ? `changes ${uses} clips` : uses ? 'in 1 clip' : 'not in the song yet'}
          </small>
        </div>
      )}
      {channel !== 'mix' && dock !== 'closed' && (
        <div className="view-modes" role="group" aria-label={`${channel} modes`}>
          {CHANNEL_VIEWS[channel].map((mode) => (
            <button type="button" className="view-tab" key={mode}
              aria-pressed={view === mode} onClick={() => selectView(mode)}>
              {mode === 'bend' && <i data-signal={bending ? '' : undefined} />}
              {(mode === 'main' && MAIN_LABELS[channel]) || LABELS[mode]}
            </button>
          ))}
        </div>
      )}
      <div className="dock-size" role="group" aria-label="Editor size">
        <button
          type="button"
          aria-label={dock === 'full' ? 'Show the arrangement again' : 'Fill the window with the editor'}
          title={dock === 'full' ? 'Show the arrangement again' : 'Fill the window with the editor'}
          aria-pressed={dock === 'full'}
          onClick={() => useLayout.setState({ dock: dock === 'full' ? 'open' : 'full' })}
        >
          <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9" /></svg>
        </button>
        <button
          type="button"
          aria-label={dock === 'closed' ? 'Open the editor' : 'Close the editor'}
          title={dock === 'closed' ? 'Open the editor' : 'Close the editor'}
          onClick={() => useLayout.setState({ dock: dock === 'closed' ? 'open' : 'closed' })}
        >
          <svg viewBox="0 0 14 14" aria-hidden="true"><path d={dock === 'closed' ? 'M3 9l4-4 4 4' : 'M3 5l4 4 4-4'} /></svg>
        </button>
      </div>
    </div>
  );
}
