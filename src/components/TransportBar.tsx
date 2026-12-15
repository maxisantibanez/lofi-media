import React, { useEffect, useRef, useState } from 'react';
import { PRESETS } from '../data/presets';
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
  const humanize = useLabStore((s) => s.humanize);

  const setBpm = useLabStore((s) => s.setBpm);
  const setKey = useLabStore((s) => s.setKey);
  const loadPreset = useLabStore((s) => s.loadPreset);
  const setVoiceLeading = useLabStore((s) => s.setVoiceLeading);

  const [presetOpen, setPresetOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const presetRef = useRef<HTMLDivElement | null>(null);
  const keyRef = useRef<HTMLDivElement | null>(null);
  const bpmDragRef = useRef<{ startY: number; startBpm: number } | null>(null);

  const activePreset = PRESETS.find((p) => p.id === activePresetId);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (presetRef.current && !presetRef.current.contains(e.target as Node)) {
        setPresetOpen(false);
      }
      if (keyRef.current && !keyRef.current.contains(e.target as Node)) {
        setKeyOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPresetOpen(false);
        setKeyOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const handleTogglePlay = () => {
    void audioEngine.toggle();
  };

  const handleExportMidi = () => {
    const resolved = resolveProgression(slots, voiceLeading);
    const baseName = activePreset
      ? activePreset.id
      : musicalKey.toLowerCase().replace(/\s+/g, '-');
    downloadMidiFile(resolved, bpm, humanize, `${baseName}-${bpm}bpm.mid`);
  };

  const handleShare = async () => {
    const state = useLabStore.getState();
    const url = buildShareUrl(extractSerializableState(state));
    window.history.replaceState({}, '', `?p=${new URL(url).searchParams.get('p')}`);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleBpmPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    bpmDragRef.current = { startY: e.clientY, startBpm: bpm };
  };

  const handleBpmPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!bpmDragRef.current) return;
    const delta = Math.round((bpmDragRef.current.startY - e.clientY) / 3);
    setBpm(Math.max(MIN_BPM, Math.min(MAX_BPM, bpmDragRef.current.startBpm + delta)));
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
    <header className="hw-faceplate rounded-lg p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Unit identifier + Play/Stop + BPM + Key */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-1 flex flex-col">
            <span className="font-display text-sm font-semibold tracking-[0.06em] text-[#eceae4]">
              HARMONIC LAB
            </span>
            <span className="text-[10px] tracking-[0.18em] text-[#868b94]">
              MK-I // LO-FI &amp; JAZZ
            </span>
          </div>

          <div className="h-7 w-px bg-white/[0.08] hidden sm:block" />

          {/* Play / Stop Button */}
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-pressed={isPlaying}
            className={`hw-keycap flex h-9 items-center gap-2 rounded px-3.5 text-xs font-semibold tracking-[0.14em] uppercase ${
              isPlaying
                ? 'border-[#f59e0b]/60 text-[#f59e0b]'
                : 'text-[#eceae4]'
            }`}
          >
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                isPlaying ? 'led-glow-amber' : 'bg-[#4b5059]'
              }`}
            />
            {isPlaying ? 'STOP' : 'PLAY'}
          </button>

          {/* BPM Stepper + Vertical Drag */}
          <div className="hw-well flex h-9 items-center rounded px-1.5">
            <button
              type="button"
              onClick={() => setBpm(bpm - 1)}
              aria-label="Decrease BPM"
              className="px-2 py-1 text-xs text-[#868b94] hover:text-[#eceae4]"
            >
              −
            </button>
            <div
              onPointerDown={handleBpmPointerDown}
              onPointerMove={handleBpmPointerMove}
              onPointerUp={handleBpmPointerUp}
              onPointerCancel={handleBpmPointerUp}
              title="Drag vertically or use +/- to set BPM"
              className="flex cursor-ns-resize touch-none select-none items-baseline gap-1 px-2"
            >
              <span className="text-sm font-semibold text-[#eceae4] tabular-nums">
                {bpm}
              </span>
              <span className="text-[9px] tracking-[0.14em] text-[#868b94]">
                BPM
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBpm(bpm + 1)}
              aria-label="Increase BPM"
              className="px-2 py-1 text-xs text-[#868b94] hover:text-[#eceae4]"
            >
              +
            </button>
          </div>

          {/* Key Selector */}
          <div ref={keyRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setKeyOpen((v) => !v);
                setPresetOpen(false);
              }}
              aria-expanded={keyOpen}
              className="hw-keycap flex h-9 items-center gap-2 rounded px-3 text-xs text-[#eceae4]"
            >
              <span className="text-[9px] tracking-[0.14em] text-[#868b94]">
                KEY
              </span>
              <span className="font-medium">{musicalKey}</span>
            </button>

            {keyOpen && (
              <div className="hw-faceplate absolute left-0 top-10 z-30 grid w-52 grid-cols-2 gap-1 rounded-md p-1.5 shadow-2xl">
                {KEY_OPTIONS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setKey(k);
                      setKeyOpen(false);
                    }}
                    className={`rounded px-2 py-1 text-left text-[11px] transition-colors ${
                      musicalKey === k
                        ? 'bg-[#f59e0b]/15 text-[#f59e0b]'
                        : 'text-[#eceae4] hover:bg-white/[0.06]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Preset Selector + Voice Leading Switch + Export + Share */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Preset Selector */}
          <div ref={presetRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setPresetOpen((v) => !v);
                setKeyOpen(false);
              }}
              aria-expanded={presetOpen}
              className="hw-keycap flex h-9 items-center gap-2 rounded px-3 text-xs text-[#eceae4]"
            >
              <span className="text-[9px] tracking-[0.14em] text-[#868b94]">
                PRESET
              </span>
              <span className="max-w-[140px] truncate font-medium text-[#f59e0b]">
                {activePreset ? activePreset.name : 'Custom Patch'}
              </span>
              <span className="text-[10px] text-[#868b94]">▾</span>
            </button>

            {presetOpen && (
              <div className="hw-faceplate absolute right-0 top-10 z-30 w-72 rounded-md p-1.5 shadow-2xl">
                {PRESETS.map((preset) => {
                  const isCurrent = preset.id === activePresetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        loadPreset(preset.id);
                        setPresetOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded px-2.5 py-2 text-left transition-colors ${
                        isCurrent
                          ? 'bg-[#f59e0b]/15 text-[#f59e0b]'
                          : 'text-[#eceae4] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-medium">{preset.name}</div>
                        <div className="text-[10px] text-[#868b94]">
                          {preset.mood} · {preset.key}
                        </div>
                      </div>
                      <span className="text-[10px] text-[#868b94] tabular-nums">
                        {preset.bpm}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Voice Leading Switch */}
          <button
            type="button"
            onClick={() => setVoiceLeading(!voiceLeading)}
            aria-pressed={voiceLeading}
            className={`hw-keycap flex h-9 items-center gap-2 rounded px-3 text-[11px] font-medium tracking-[0.12em] uppercase ${
              voiceLeading ? 'border-[#f59e0b]/45 text-[#eceae4]' : 'text-[#868b94]'
            }`}
            title="Toggle automatic smooth voice leading between chords"
          >
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                voiceLeading ? 'led-glow-amber' : 'bg-[#3b3f47]'
              }`}
            />
            VL {voiceLeading ? 'ON' : 'OFF'}
          </button>

          {/* Export MIDI */}
          <button
            type="button"
            onClick={handleExportMidi}
            className="hw-keycap flex h-9 items-center gap-1.5 rounded border-[#f59e0b]/35 px-3 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#f59e0b] hover:border-[#f59e0b]/70"
          >
            EXPORT .MID
          </button>

          {/* Share URL */}
          <button
            type="button"
            onClick={() => void handleShare()}
            className="hw-keycap flex h-9 min-w-[76px] items-center justify-center rounded px-3 text-[11px] font-medium tracking-[0.12em] uppercase text-[#eceae4]"
          >
            {copied ? 'COPIED' : 'SHARE'}
          </button>
        </div>
      </div>
    </header>
  );
};
