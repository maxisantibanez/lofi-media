import React, { useEffect, useRef, useState } from 'react';
import { PRESETS } from '../data/presets';
import { Library } from './Library';
import { Oscilloscope } from './Oscilloscope';
import { audioEngine } from '../engine/audioEngine';
import { findPattern, openPatternId } from '../engine/song';
import { downloadSongMidi } from '../engine/midiExporter';
import { redo, undo, useHistory } from '../store/history';
import {
  MAX_BPM,
  MIN_BPM,
  buildShareLink,
  patternTrack,
  useLabStore,
  type ShareLink,
} from '../store/useLabStore';
import { newProject } from '../store/songActions';
import { downloadProject } from '../store/projects';

const KEY_OPTIONS = [
  'C Major',
  'C Minor',
  'Db Major',
  'D Major',
  'D Minor',
  'Eb Major',
  'E Minor',
  'F Major',
  'F Minor',
  'G Major',
  'G Minor',
  'Ab Major',
  'A Minor',
  'Bb Major',
  'Bb Minor',
  'B Minor',
];

/** Asks before an export that has more than one sensible answer. */
function Choice({
  ref,
  title,
  children,
}: {
  ref: React.RefObject<HTMLDialogElement | null>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <dialog
      className="library choice panel"
      ref={ref}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="rail">
        <h2>{title}</h2>
        <button
          type="button"
          className="key"
          onClick={() => ref.current?.close()}
        >
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}

/** Bar, beat and sixteenth, written straight to the DOM on every frame. */
function Position() {
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const state = useLabStore.getState();
      const { playMode } = state;
      const track = patternTrack(state);
      const beat =
        playMode === 'song'
          ? audioEngine.getSongBeat()
          : (track && audioEngine.getRollBeat(track.kind)) || 0;
      const value = `${Math.floor(beat / 4) + 1}.${(Math.floor(beat) % 4) + 1}.${(Math.floor(beat * 4) % 4) + 1}`;
      if (text.current && text.current.textContent !== value)
        text.current.textContent = value;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="well position" title="Bar, beat and sixteenth">
      <span ref={text}>1.1.1</span>
    </div>
  );
}

export const TransportBar: React.FC = () => {
  const bpm = useLabStore((s) => s.bpm);
  const musicalKey = useLabStore((s) => s.key);
  const activePresetId = useLabStore((s) => s.activePresetId);
  const isPlaying = useLabStore((s) => s.isPlaying);
  const playMode = useLabStore((s) => s.playMode);
  const patternName = useLabStore((s) => {
    const track = patternTrack(s);
    return track && findPattern(s.song, openPatternId(s.song, track)).name;
  });
  const loop = useLabStore((s) => s.loop);
  const metronome = useLabStore((s) => s.metronome);
  const countIn = useLabStore((s) => s.countIn);
  const silenced = useLabStore((s) =>
    Object.values(s.mix).some((strip) => strip.muted || strip.solo),
  );
  const { canUndo, canRedo } = useHistory();
  const midiDialog = useRef<HTMLDialogElement>(null);
  const shareDialog = useRef<HTMLDialogElement>(null);
  /** The reduced link on offer, or null when not even that fits. */
  const [reduced, setReduced] = useState<ShareLink | null>(null);

  const setBpm = useLabStore((s) => s.setBpm);
  const setKey = useLabStore((s) => s.setKey);
  const loadPreset = useLabStore((s) => s.loadPreset);

  const [notice, setNotice] = useState('');
  const timer = useRef(0);
  const notify = (text: string) => {
    clearTimeout(timer.current);
    setNotice(text);
    timer.current = window.setTimeout(() => setNotice(''), 2200);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const bpmDragRef = useRef<{ startY: number; startBpm: number } | null>(null);

  const activePreset = PRESETS.find((p) => p.id === activePresetId);

  const handleTogglePlay = () => {
    void audioEngine.toggle();
  };

  const exportMidi = (audibleOnly: boolean) => {
    midiDialog.current?.close();
    const baseName = activePreset
      ? activePreset.id
      : musicalKey.toLowerCase().replace(/\s+/g, '-');
    downloadSongMidi(
      useLabStore.getState(),
      playMode,
      `${baseName}-${bpm}bpm.mid`,
      { audibleOnly, only: patternTrack(useLabStore.getState())?.id },
    );
    notify(playMode === 'song' ? 'Song exported as MIDI' : 'Pattern exported as MIDI');
  };

  const handleShare = async () => {
    let link: ShareLink | null = null;
    try {
      link = buildShareLink(useLabStore.getState());
    } catch {
      // The dialog then offers only the file.
    }
    if (link && !link.missing.length) return copyLink(link);
    setReduced(link);
    shareDialog.current?.showModal();
  };

  const exportProject = () => {
    shareDialog.current?.close();
    try {
      downloadProject(useLabStore.getState(), activePreset?.name ?? 'Untitled');
      notify('Project exported.');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Export failed.');
    }
  };

  const copyLink = async ({ url, missing }: ShareLink) => {
    const showInAddressBar = () => window.history.replaceState({}, '', url);
    // Reloading a reduced link would lose sounds, so it goes there only as a last resort.
    if (!missing.length) showInAddressBar();
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {
        // Handled below, like a refused copy.
      } finally {
        textarea.remove();
      }
      if (!copied) {
        showInAddressBar();
        return notify('Copy URL from address bar');
      }
    }
    notify(missing.length ? 'Reduced link copied' : 'Link copied');
  };

  const handleBpmPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    bpmDragRef.current = { startY: e.clientY, startBpm: bpm };
  };

  const handleBpmPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!bpmDragRef.current) return;
    const delta = Math.round((bpmDragRef.current.startY - e.clientY) / 3);
    setBpm(
      Math.max(MIN_BPM, Math.min(MAX_BPM, bpmDragRef.current.startBpm + delta)),
    );
  };

  const handleBpmPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (bpmDragRef.current) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      bpmDragRef.current = null;
    }
  };

  return (
    <header>
      <h1>
        <svg width="40" height="36" viewBox="0 0 40 36" aria-hidden="true">
          <path
            stroke="currentColor"
            strokeWidth="5"
            d="M4 14v14M12 5v26M20 1v22M28 9v24M36 6v16"
          />
        </svg>
        <span>
          lofi media<small>MK-I &nbsp; / &nbsp; LO-FI &amp; JAZZ</small>
        </span>
      </h1>
      <button
        className="key play"
        onClick={handleTogglePlay}
        aria-pressed={isPlaying}
      >
        <svg viewBox="0 0 16 16" width="15" fill="currentColor">
          <path d={isPlaying ? 'M2 2h12v12H2z' : 'M3 1l12 7-12 7z'} />
        </svg>
        {isPlaying ? 'Stop' : 'Play'}
      </button>
      <div className="transport-tools" role="group" aria-label="Playback options">
        <button
          type="button"
          className="key"
          aria-label="Loop"
          aria-pressed={loop.enabled}
          disabled={playMode === 'section'}
          onClick={() =>
            useLabStore.setState({ loop: { ...loop, enabled: !loop.enabled } })
          }
          title="Loop the song, or the range drawn on the ruler [L]"
        >
          <svg viewBox="0 0 20 20">
            <path d="M4 10V8a3 3 0 0 1 3-3h9m-3-3 3 3-3 3M16 10v2a3 3 0 0 1-3 3H4m3 3-3-3 3-3" />
          </svg>
        </button>
        <button
          type="button"
          className="key"
          aria-label="Metronome"
          aria-pressed={metronome}
          onClick={() => useLabStore.setState({ metronome: !metronome })}
          title="Metronome [C]"
        >
          <svg viewBox="0 0 20 20">
            <path d="M7 3h6l3 14H4zM10 13l6-9M5 13h10" />
          </svg>
        </button>
        <button
          type="button"
          className="key"
          aria-label="Count-in"
          aria-pressed={countIn}
          onClick={() => useLabStore.setState({ countIn: !countIn })}
          title="Count one bar before playing"
        >
          1234
        </button>
      </div>
      <Position />
      <div className="play-mode" role="group" aria-label="Playback mode">
        {(['section', 'song'] as const).map((mode) => (
          <button
            type="button"
            className="key"
            key={mode}
            aria-pressed={playMode === mode}
            onClick={() => useLabStore.setState({ playMode: mode })}
            title={
              mode === 'song'
                ? 'Play the whole arrangement'
                : `Loop only the pattern of the selected track${patternName ? `: ${patternName}` : ''}`
            }
          >
            {mode === 'song' ? 'Song' : 'Pattern'}
          </button>
        ))}
      </div>
      <div className="bpm well">
        <button aria-label="Decrease BPM" onClick={() => setBpm(bpm - 1)}>
          -
        </button>
        <div
          onPointerDown={handleBpmPointerDown}
          onPointerMove={handleBpmPointerMove}
          onPointerUp={handleBpmPointerUp}
          onPointerCancel={handleBpmPointerUp}
        >
          {bpm}
          <small>BPM</small>
        </div>
        <button aria-label="Increase BPM" onClick={() => setBpm(bpm + 1)}>
          +
        </button>
      </div>
      <label className="well picker">
        <small>Key</small>
        <select
          aria-label="Key"
          value={musicalKey}
          onChange={(e) => setKey(e.target.value)}
        >
          {KEY_OPTIONS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label className="well picker preset">
        <small>Preset</small>
        <select
          aria-label="Preset"
          value={activePreset?.id ?? ''}
          onChange={(e) => loadPreset(e.target.value)}
        >
          {!activePreset && (
            <option value="" disabled>
              Custom Patch
            </option>
          )}
          {PRESETS.map((p) => (
            <option
              title={p.mood + ' / ' + p.key + ' / ' + p.bpm + ' BPM'}
              key={p.id}
              value={p.id}
            >
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="transport-tools" role="group" aria-label="History">
        <button
          type="button"
          className="key"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={undo}
          title="Undo [Ctrl+Z]"
        >
          <svg viewBox="0 0 20 20">
            <path d="M7 3 3 7l4 4M3 7h8a5 5 0 0 1 0 10H7" />
          </svg>
        </button>
        <button
          type="button"
          className="key"
          aria-label="Redo"
          disabled={!canRedo}
          onClick={redo}
          title="Redo [Ctrl+Y]"
        >
          <svg viewBox="0 0 20 20">
            <path d="m13 3 4 4-4 4m4-4H9a5 5 0 0 0 0 10h4" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        className="key"
        title="Start an empty project. Ctrl+Z brings this one back."
        onClick={() => {
          audioEngine.stop();
          newProject();
        }}
      >
        New
      </button>
      <Library />
      {/* A phone has no room for it, and drawing it there would only drain the battery. */}
      {window.innerWidth >= 680 && <Oscilloscope />}
      <button
        className="key export"
        onClick={() =>
          silenced ? midiDialog.current?.showModal() : exportMidi(false)
        }
        aria-haspopup={silenced ? 'dialog' : undefined}
        title={
          silenced
            ? `Export the ${playMode} as MIDI: everything, or only what is audible`
            : `Export the ${playMode} as a MIDI file`
        }
      >
        <svg viewBox="0 0 20 20">
          <path d="M10 2v11m-5-5 5 5 5-5M2 13v5h16v-5" />
        </svg>
        MIDI
      </button>
      <button
        className="key share"
        onClick={handleShare}
        aria-label="Share"
        title="Copy a link to this project"
      >
        <svg viewBox="0 0 20 20">
          <path d="M8 12l4-4M9 5l2-2a4 4 0 0 1 6 6l-2 2M11 15l-2 2a4 4 0 0 1-6-6l2-2" />
        </svg>
      </button>
      <Choice ref={midiDialog} title="Export MIDI">
        <p>Some tracks are muted or soloed in the mixer.</p>
        <div className="library-actions">
          <button type="button" className="key" onClick={() => exportMidi(false)}>
            Everything
          </button>
          <button type="button" className="key" onClick={() => exportMidi(true)}>
            Only what is audible
          </button>
        </div>
      </Choice>
      <Choice ref={shareDialog} title="Too large for a full link">
        <p>
          {reduced
            ? `A reduced link keeps the notes and the arrangement, but leaves out: ${reduced.missing.join(', ')}. Export the project file to share everything.`
            : 'This project does not fit in a link. Export the project file to share everything.'}
        </p>
        <div className="library-actions">
          <button type="button" className="key" onClick={exportProject}>
            Export .hlab.json
          </button>
          {reduced && (
            <button
              type="button"
              className="key"
              onClick={() => {
                shareDialog.current?.close();
                void copyLink(reduced);
              }}
            >
              Copy reduced link
            </button>
          )}
        </div>
      </Choice>
      <output role="status">{notice}</output>
    </header>
  );
};
