import { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { findPattern, tracksOf } from '../engine/song';
import { renamePattern } from '../store/songActions';
import {
  CHANNEL_VIEWS,
  channelKind,
  shortcutChannels,
  useLabStore,
  type ChannelSubView,
  type ChannelKind,
} from '../store/useLabStore';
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
const MAIN_LABELS: Partial<Record<ChannelKind, string>> = {
  chords: 'Chords',
  bass: 'Line',
  melody: 'Piano roll',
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
  const song = useLabStore((s) => s.song);
  const kind = channelKind(song, channel) ?? 'mix';
  const open =
    kind === 'master' || kind === 'mix'
      ? null
      : findPattern(song, song.active[kind]);
  const channels = [
    ...tracksOf(song),
    { id: 'master', name: 'Master', kind: 'master' },
    { id: 'mix', name: 'Mix', kind: 'mix' },
  ];
  const numbers = shortcutChannels(song);
  const uses = useLabStore((s) =>
    open ? s.song.clips.filter((c) => c.patternId === open.id).length : 0,
  );
  const playing = useLabStore((s) => s.isPlaying);
  const listening = useLabStore((s) => s.isPlaying && s.playMode === 'section');
  const dock = useLayout((s) => s.dock);
  const [renaming, setRenaming] = useState(false);
  const solo = Object.values(mix).some((strip) => strip.solo);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabs.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [channel]);
  const lamps = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    // Meter the buses without subscribing React to the playhead or audio frames.
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      for (const [bus, lamp] of lamps.current) {
        lamp.toggleAttribute('data-signal', audioEngine.getBusLevel(bus) > 0.003);
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, []);

  const tab = ({ id, name, kind: type }: (typeof channels)[number]) => {
          const index = numbers.indexOf(id);
          const label = name.toUpperCase();
          const muted = id === 'master' ? masterMuted :
            id !== 'mix' && (mix[id].muted || (solo && !mix[id].solo));
          const count = id === 'mix' ? null : rack[id].filter((fx) => fx.enabled).length;
          const shortcut = keyPlay || index > 8 ? undefined : String(index + 1);
          return (
            <button type="button" className="view-tab" key={id}
              aria-label={label} aria-pressed={channel === id}
              aria-keyshortcuts={shortcut} data-channel={id} data-track={type} data-muted={muted}
              title={`${label}${muted ? ' · Muted' : ''}${count === null ? '' : ` · ${count} active FX`}${shortcut ? ` [${shortcut}]` : ''}`}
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
              {label}
              {count !== null && <em className="view-badge">{count}</em>}
            </button>
          );
  };

  return (
    <div className="view-bar" role="navigation" aria-label="Studio navigation">
      <div className="view-channels" role="group" aria-label="Channels" ref={tabs}>
        <div className="view-tabs">{channels.slice(0, -2).map(tab)}</div>
        <div className="view-tabs">{channels.slice(-2).map(tab)}</div>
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
          <button
            type="button"
            className="view-listen"
            aria-pressed={listening}
            title={
              listening ? 'Stop' : 'Loop only this pattern, without the other instruments'
            }
            onClick={() => {
              if (listening) return audioEngine.stop();
              useLabStore.setState({ playMode: 'section' });
              if (!playing) void audioEngine.start();
            }}
          >
            <svg viewBox="0 0 12 12" width="10" fill="currentColor" aria-hidden="true">
              <path d={listening ? 'M1 1h10v10H1z' : 'M2 1l9 5-9 5z'} />
            </svg>
            {listening ? 'Stop' : 'Listen'}
          </button>
          <small>
            {uses > 1 ? `changes ${uses} clips` : uses ? 'in 1 clip' : 'not in the song yet'}
          </small>
        </div>
      )}
      {channel !== 'mix' && dock !== 'closed' && (
        <div className="view-modes" role="group" aria-label={`${kind} modes`}>
          {CHANNEL_VIEWS[kind].map((mode) => (
            <button type="button" className="view-tab" key={mode}
              aria-pressed={view === mode} onClick={() => selectView(mode)}>
              {mode === 'bend' && <i data-signal={bending ? '' : undefined} />}
              {(mode === 'main' && MAIN_LABELS[kind]) || LABELS[mode]}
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
