import React, { useEffect, useRef, useState } from 'react';
import { PRESETS } from '../data/presets';
import { Library } from './Library';
import { audioEngine } from '../engine/audioEngine';
import { downloadMidiFile } from '../engine/midiExporter';
import { resolveProgression } from '../engine/voiceLeading';
import {
  MAX_BPM,
  MIN_BPM,
  buildShareUrl,
  extractSerializableState,
  useLabStore,
} from '../store/useLabStore';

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

export const TransportBar: React.FC = () => {
  const bpm = useLabStore((s) => s.bpm);
  const musicalKey = useLabStore((s) => s.key);
  const activePresetId = useLabStore((s) => s.activePresetId);
  const voiceLeading = useLabStore((s) => s.voiceLeading);
  const isPlaying = useLabStore((s) => s.isPlaying);
  const slots = useLabStore((s) => s.slots);

  const setBpm = useLabStore((s) => s.setBpm);
  const setKey = useLabStore((s) => s.setKey);
  const loadPreset = useLabStore((s) => s.loadPreset);
  const setVoiceLeading = useLabStore((s) => s.setVoiceLeading);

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

  const handleExportMidi = () => {
    const resolved = resolveProgression(slots, voiceLeading);
    const baseName = activePreset
      ? activePreset.id
      : musicalKey.toLowerCase().replace(/\s+/g, '-');
    downloadMidiFile(
      resolved,
      bpm,
      useLabStore.getState().humanize,
      `${baseName}-${bpm}bpm.mid`,
      useLabStore.getState(),
    );
    notify('MIDI exported');
  };

  const handleShare = async () => {
    const state = useLabStore.getState();
    let url:string;
    try{
      url=buildShareUrl(extractSerializableState(state));
      window.history.replaceState({},'',url);
    }catch{return notify('Use Export .hlab.json for this project.');}
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        if (!document.execCommand('copy'))
          return notify('Copy URL from address bar');
      } catch {
        return notify('Copy URL from address bar');
      } finally {
        textarea.remove();
      }
    }
    notify(url.includes('compact=1')?'Compact link copied. Export for full settings.':'Link copied');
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
          Harmonic Lab<small>MK-I &nbsp; / &nbsp; LO-FI &amp; JAZZ</small>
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
      <button
        className="key vl"
        title="Voice leading"
        aria-pressed={voiceLeading}
        onClick={() => setVoiceLeading(!voiceLeading)}
      >
        <i />
        VL {voiceLeading ? 'ON' : 'OFF'}
      </button>
      <Library />
      <button className="key export" onClick={handleExportMidi}>
        <svg viewBox="0 0 20 20">
          <path d="M10 2v11m-5-5 5 5 5-5M2 13v5h16v-5" />
        </svg>
        Export .mid
      </button>
      <button className="key share" onClick={handleShare}>
        <svg viewBox="0 0 20 20">
          <path d="M8 12l4-4M9 5l2-2a4 4 0 0 1 6 6l-2 2M11 15l-2 2a4 4 0 0 1-6-6l2-2" />
        </svg>
        Share
      </button>
      <output role="status">{notice}</output>
    </header>
  );
};
