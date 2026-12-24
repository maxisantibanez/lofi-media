import React, { useMemo } from 'react';
import { InstrumentSelect } from './Library';
import { audioEngine } from '../engine/audioEngine';
import { resolveProgression } from '../engine/voiceLeading';
import { BASS_STYLES, COMP_PATTERNS } from '../types/music';
import { MAX_SLOTS, MIN_SLOTS, useLabStore } from '../store/useLabStore';

const ROOTS = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const;

const QUALITIES: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'maj7', value: 'maj7' },
  { label: 'maj9', value: 'maj9' },
  { label: '6/9', value: '6/9' },
  { label: 'add9', value: 'add9' },
  { label: 'm7', value: 'm7' },
  { label: 'm9', value: 'm9' },
  { label: 'm11', value: 'm11' },
  { label: '7', value: '7' },
  { label: '9', value: '9' },
  { label: '13', value: '13' },
  { label: '7alt', value: '7alt' },
  { label: '7#9', value: '7#9' },
  { label: 'm7b5', value: 'm7b5' },
  { label: 'dim7', value: 'dim7' },
  { label: 'maj', value: '' },
  { label: 'min', value: 'm' },
];

const DURATION_OPTIONS = Array.from({ length: 64 }, (_, i) => (i + 1) / 4);

function decomposeSymbol(symbol: string): {
  root: string;
  quality: string;
  slashBass: string;
} {
  const trimmed = symbol.trim();
  const slashIdx = trimmed.search(/\/[A-Ga-g][#b]?$/);
  const main = slashIdx >= 0 ? trimmed.slice(0, slashIdx).trim() : trimmed;
  const slashBass = slashIdx >= 0 ? trimmed.slice(slashIdx + 1).trim() : '';

  const match = /^([A-Ga-g][#b]?)(.*)$/.exec(main);
  if (!match) {
    return { root: 'C', quality: 'maj7', slashBass: '' };
  }
  const normalizedRoot = match[1].charAt(0).toUpperCase() + match[1].slice(1);
  return {
    root: normalizedRoot,
    quality: match[2].trim(),
    slashBass: slashBass
      ? slashBass.charAt(0).toUpperCase() + slashBass.slice(1)
      : '',
  };
}

function buildSymbol(root: string, quality: string, slashBass: string): string {
  const base = `${root}${quality}`;
  return slashBass ? `${base}/${slashBass}` : base;
}

export const ChordEditor: React.FC = () => {
  const slots = useLabStore((s) => s.slots);
  const selectedSlotId = useLabStore((s) => s.selectedSlotId);
  const updateSlot = useLabStore((s) => s.updateSlot);
  const removeSlot = useLabStore((s) => s.removeSlot);
  const duplicatePad = useLabStore((s) => s.duplicatePad);
  const toggleMuteSlot = useLabStore((s) => s.toggleMuteSlot);
  const openSynthEditor = useLabStore((s) => s.openSynthEditor);

  const selectedIndex = slots.findIndex((s) => s.id === selectedSlotId);
  const safeIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const slot = slots[safeIndex];

  const parts = useMemo(
    () => decomposeSymbol(slot?.symbol ?? 'Cmaj7'),
    [slot?.symbol],
  );
  const vl = useLabStore((s) => s.voiceLeading);
  const bassStyle = useLabStore((s) => s.bassStyle);
  const setBassStyle = useLabStore((s) => s.setBassStyle);
  const chord = useMemo(
    () => resolveProgression(slots, vl)[safeIndex],
    [slots, vl, safeIndex],
  );

  if (!slot) return null;

  const canRemove = slots.length > MIN_SLOTS;
  const canDuplicate = slots.length < MAX_SLOTS;

  const setRoot = (nextRoot: string) => {
    updateSlot(slot.id, {
      symbol: buildSymbol(nextRoot, parts.quality, parts.slashBass),
    });
  };

  const setQuality = (nextQuality: string) => {
    updateSlot(slot.id, {
      symbol: buildSymbol(parts.root, nextQuality, parts.slashBass),
    });
  };

  const setSlashBass = (nextBass: string) => {
    updateSlot(slot.id, {
      symbol: buildSymbol(parts.root, parts.quality, nextBass),
    });
  };

  return (
    <section className="editor panel">
      <div className="rail">
        <h2>
          Pad editor <em>{String(safeIndex + 1).padStart(2, '0')}</em>
        </h2>
        <button
          type="button"
          className="key"
          onClick={() => void audioEngine.previewChord(slot.id)}
        >
          Audition
        </button>
        <button
          type="button"
          className="key"
          aria-pressed={slot.muted}
          onClick={() => toggleMuteSlot(slot.id)}
        >
          {slot.muted ? 'Unmute' : 'Mute'}
        </button>
        <button
          type="button"
          className="key"
          disabled={!canDuplicate}
          onClick={() => duplicatePad(slot.id)}
          title="Duplicate this pad"
        >
          Dup
        </button>
        <button
          type="button"
          className="key"
          disabled={!canRemove}
          onClick={() => removeSlot(slot.id)}
        >
          Del
        </button>
      </div>
      <div className="editor-synth-bar">
        <label>
          <span>Timbre</span>
          <InstrumentSelect track="chords" label="Chord instrument"/>
        </label>
        <button
          type="button"
          className="key"
          onClick={() => openSynthEditor('chords')}
          title="Open Synth Editor for Chords track"
        >
          Edit synth
        </button>
        <label className="bass-line" title="Bass line played under every chord of this section">
          <span>Bass line</span>
          <select
            className="well"
            value={bassStyle}
            onChange={(e) => setBassStyle(e.target.value as typeof bassStyle)}
          >
            {BASS_STYLES.map((style) => (
              <option key={style}>{style}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="symbol well">
        <label>
          Symbol
          <input
            aria-label="Symbol"
            value={slot.symbol}
            placeholder="C/E"
            onChange={(e) => updateSlot(slot.id, { symbol: e.target.value })}
          />
        </label>
        <div>
          <small>Bass {chord?.bassNote}</small>
          {chord?.voicingNotes.join(' ')}
        </div>
      </div>
      <div className="fields">
        <label>
          Root
          <select value={parts.root} onChange={(e) => setRoot(e.target.value)}>
            {!ROOTS.includes(parts.root as (typeof ROOTS)[number]) && (
              <option value={parts.root}>{parts.root}</option>
            )}
            {ROOTS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quality
          <select
            value={parts.quality}
            onChange={(e) => setQuality(e.target.value)}
          >
            {!QUALITIES.some((q) => q.value === parts.quality) && (
              <option>{parts.quality}</option>
            )}
            {QUALITIES.map((q) => (
              <option key={q.label} value={q.value}>
                {q.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Slash bass
          <select
            value={parts.slashBass}
            onChange={(e) => setSlashBass(e.target.value)}
          >
            <option value="">Root</option>
            {parts.slashBass &&
              !ROOTS.includes(parts.slashBass as (typeof ROOTS)[number]) && (
                <option value={parts.slashBass}>/{parts.slashBass}</option>
              )}
            {ROOTS.map((b) => (
              <option key={b} value={b}>
                /{b}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="steps">
        <fieldset>
          <legend>Beats</legend>
          <select className="well" aria-label="Beats" value={slot.beats}
            onChange={e => updateSlot(slot.id, { beats: Number(e.target.value) })}>
            {DURATION_OPTIONS.map(b => <option key={b} value={b}>{b} B</option>)}
          </select>
        </fieldset>
        <fieldset>
          <legend>Comp</legend>
          <select className="well" aria-label="Comp pattern" value={slot.compPattern ?? 'hold'}
            onChange={e => updateSlot(slot.id, { compPattern: e.target.value as typeof slot.compPattern })}>
            {COMP_PATTERNS.map(p => <option key={p}>{p}</option>)}
          </select>
        </fieldset>
        <fieldset>
          <legend>Octave</legend>
          {[-1, 0, 1].map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={slot.octaveOffset === o}
              onClick={() => updateSlot(slot.id, { octaveOffset: o })}
            >
              {o > 0 ? '+1' : o}
            </button>
          ))}
        </fieldset>
      </div>
    </section>
  );
};
