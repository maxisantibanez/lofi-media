import React, { useMemo } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { parseChordSymbol } from '../engine/voiceLeading';
import { MIN_SLOTS, useLabStore } from '../store/useLabStore';

const ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const QUALITIES: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'maj7', value: 'maj7' },
  { label: 'maj9', value: 'maj9' },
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

const DURATION_OPTIONS = [1, 2, 4, 8] as const;

function decomposeSymbol(symbol: string): {
  root: string;
  quality: string;
  slashBass: string;
} {
  const trimmed = symbol.trim();
  const slashIdx = trimmed.indexOf('/');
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
  const toggleMuteSlot = useLabStore((s) => s.toggleMuteSlot);

  const selectedIndex = slots.findIndex((s) => s.id === selectedSlotId);
  const slot = selectedIndex >= 0 ? slots[selectedIndex] : slots[0];

  const parts = useMemo(() => decomposeSymbol(slot?.symbol ?? 'Cmaj7'), [slot?.symbol]);
  const parsed = useMemo(() => parseChordSymbol(slot?.symbol ?? 'Cmaj7'), [slot?.symbol]);

  if (!slot) return null;

  const canRemove = slots.length > MIN_SLOTS;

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
    <section className="hw-faceplate flex flex-col justify-between rounded-lg p-3.5">
      <div>
        {/* Editor Header */}
        <div className="mb-3 flex items-center justify-between border-b border-white/[0.06] pb-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#eceae4]">
              Pad {String((selectedIndex >= 0 ? selectedIndex : 0) + 1).padStart(2, '0')} Editor
            </span>
            <span className="text-[10px] text-[#f59e0b]">
              BASS {parsed.bassNote}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void audioEngine.previewChord(slot.id)}
              className="hw-keycap rounded px-2 py-0.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-[#f59e0b]"
            >
              AUDITION
            </button>
            <button
              type="button"
              onClick={() => toggleMuteSlot(slot.id)}
              className={`hw-keycap rounded px-2 py-0.5 text-[10px] font-semibold tracking-[0.1em] uppercase ${
                slot.muted ? 'text-[#f97316]' : 'text-[#868b94]'
              }`}
            >
              {slot.muted ? 'UNMUTE' : 'MUTE'}
            </button>
            <button
              type="button"
              disabled={!canRemove}
              onClick={() => removeSlot(slot.id)}
              className="hw-keycap rounded px-2 py-0.5 text-[10px] font-semibold tracking-[0.1em] uppercase text-[#868b94] hover:text-[#f97316] disabled:cursor-not-allowed disabled:opacity-35"
            >
              DEL
            </button>
          </div>
        </div>

        {/* Direct Symbol Input */}
        <div className="mb-3 flex items-center gap-2">
          <label
            htmlFor="chord-symbol-input"
            className="text-[10px] tracking-[0.14em] uppercase text-[#868b94]"
          >
            SYMBOL
          </label>
          <input
            id="chord-symbol-input"
            type="text"
            value={slot.symbol}
            onChange={(e) => updateSlot(slot.id, { symbol: e.target.value })}
            placeholder="e.g. Fmaj7, C/E, A7alt"
            className="hw-well w-full rounded px-2.5 py-1.5 text-sm font-semibold text-[#eceae4] outline-none focus:border-[#f59e0b]/70"
          />
        </div>

        {/* Root Pitch Class */}
        <div className="mb-3">
          <div className="mb-1.5 text-[10px] tracking-[0.14em] uppercase text-[#868b94]">
            ROOT
          </div>
          <div className="grid grid-cols-6 gap-1">
            {ROOTS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoot(r)}
                className={`rounded py-1 text-[11px] font-medium transition-colors ${
                  parts.root === r
                    ? 'bg-[#f59e0b] text-[#111214] font-semibold'
                    : 'bg-[#131518] text-[#eceae4] border border-white/[0.06] hover:bg-white/[0.07]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* Quality Matrix */}
        <div className="mb-3">
          <div className="mb-1.5 text-[10px] tracking-[0.14em] uppercase text-[#868b94]">
            QUALITY
          </div>
          <div className="grid grid-cols-7 gap-1">
            {QUALITIES.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setQuality(q.value)}
                className={`rounded py-1 text-[10px] font-medium transition-colors ${
                  parts.quality === q.value
                    ? 'bg-[#f59e0b] text-[#111214] font-semibold'
                    : 'bg-[#131518] text-[#eceae4] border border-white/[0.06] hover:bg-white/[0.07]'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        {/* Slash Bass */}
        <div className="mb-3">
          <div className="mb-1.5 text-[10px] tracking-[0.14em] uppercase text-[#868b94]">
            SLASH BASS
          </div>
          <div className="grid grid-cols-7 gap-1">
            <button
              type="button"
              onClick={() => setSlashBass('')}
              className={`col-span-2 rounded py-1 text-[10px] font-medium transition-colors ${
                parts.slashBass === ''
                  ? 'bg-[#f59e0b]/20 text-[#f59e0b] border border-[#f59e0b]/50'
                  : 'bg-[#131518] text-[#868b94] border border-white/[0.06] hover:text-[#eceae4]'
              }`}
            >
              ROOT
            </button>
            {ROOTS.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setSlashBass(b)}
                className={`rounded py-1 text-[10px] font-medium transition-colors ${
                  parts.slashBass === b
                    ? 'bg-[#f59e0b] text-[#111214] font-semibold'
                    : 'bg-[#131518] text-[#eceae4] border border-white/[0.06] hover:bg-white/[0.07]'
                }`}
              >
                /{b}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Duration & Octave Offset */}
      <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-2.5">
        <div>
          <div className="mb-1 text-[10px] tracking-[0.14em] uppercase text-[#868b94]">
            BEATS
          </div>
          <div className="grid grid-cols-4 gap-1">
            {DURATION_OPTIONS.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => updateSlot(slot.id, { beats: b })}
                className={`rounded py-1 text-[11px] font-medium tabular-nums ${
                  slot.beats === b
                    ? 'bg-[#f59e0b]/20 text-[#f59e0b] border border-[#f59e0b]/50'
                    : 'bg-[#131518] text-[#868b94] border border-white/[0.06] hover:text-[#eceae4]'
                }`}
              >
                {b}B
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1 text-[10px] tracking-[0.14em] uppercase text-[#868b94]">
            VOICING OCT
          </div>
          <div className="grid grid-cols-3 gap-1">
            {([-1, 0, 1] as const).map((oct) => (
              <button
                key={oct}
                type="button"
                onClick={() => updateSlot(slot.id, { octaveOffset: oct })}
                className={`rounded py-1 text-[11px] font-medium tabular-nums ${
                  slot.octaveOffset === oct
                    ? 'bg-[#f59e0b]/20 text-[#f59e0b] border border-[#f59e0b]/50'
                    : 'bg-[#131518] text-[#868b94] border border-white/[0.06] hover:text-[#eceae4]'
                }`}
              >
                {oct > 0 ? `+${oct}` : oct}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
