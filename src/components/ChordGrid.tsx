import React, { useMemo } from 'react';
import { audioEngine } from '../engine/audioEngine';
import {
  measureAverageVoiceDistance,
  resolveProgression,
} from '../engine/voiceLeading';
import { MAX_SLOTS, useLabStore } from '../store/useLabStore';

export const ChordGrid: React.FC = () => {
  const slots = useLabStore((s) => s.slots);
  const voiceLeading = useLabStore((s) => s.voiceLeading);
  const selectedSlotId = useLabStore((s) => s.selectedSlotId);
  const activeSlotIndex = useLabStore((s) => s.activeSlotIndex);
  const isPlaying = useLabStore((s) => s.isPlaying);

  const selectSlot = useLabStore((s) => s.selectSlot);
  const toggleMuteSlot = useLabStore((s) => s.toggleMuteSlot);
  const addSlot = useLabStore((s) => s.addSlot);

  const resolved = useMemo(
    () => resolveProgression(slots, voiceLeading),
    [slots, voiceLeading],
  );

  const avgStep = useMemo(
    () => measureAverageVoiceDistance(resolved),
    [resolved],
  );

  return (
    <section className="hw-faceplate flex flex-col rounded-lg p-3.5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#eceae4]">
            Harmonic Pads
          </span>
          <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-[#868b94] tabular-nums">
            {slots.length}/{MAX_SLOTS}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[10px] tracking-[0.12em] uppercase text-[#868b94] tabular-nums">
            AVG VOICE STEP: <strong className="text-[#eceae4]">{avgStep.toFixed(1)} ST</strong>
          </span>
          {slots.length < MAX_SLOTS && (
            <button
              type="button"
              onClick={addSlot}
              className="hw-keycap rounded px-2.5 py-1 text-[10px] font-semibold tracking-[0.12em] uppercase text-[#eceae4] hover:text-[#f59e0b]"
            >
              + ADD PAD
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {slots.map((slot, index) => {
          const chord = resolved[index];
          const isSelected = slot.id === selectedSlotId;
          const isActiveStep = isPlaying && activeSlotIndex === index;

          return (
            <div
              key={slot.id}
              role="button"
              tabIndex={0}
              onClick={() => selectSlot(slot.id)}
              onDoubleClick={() => void audioEngine.previewChord(slot.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  selectSlot(slot.id);
                }
              }}
              className={`group relative flex min-h-[132px] cursor-pointer flex-col justify-between rounded-md border p-2.5 text-left transition-all outline-none focus-visible:ring-1 focus-visible:ring-[#f59e0b] ${
                isActiveStep
                  ? 'border-[#f59e0b] bg-[#241d12] shadow-[0_0_20px_rgba(245,158,11,0.18)]'
                  : isSelected
                    ? 'border-[#f59e0b]/60 bg-[#1e2126]'
                    : 'border-white/[0.08] bg-[#141619] hover:border-white/[0.16] hover:bg-[#191b1f]'
              } ${slot.muted ? 'opacity-50' : ''}`}
            >
              {/* Pad Header: Step LED + Number + Audition + Mute */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-block h-2 w-2 rounded-full transition-all ${
                      isActiveStep
                        ? 'led-glow-amber'
                        : isSelected
                          ? 'bg-[#f59e0b]/55'
                          : 'bg-[#32363f]'
                    }`}
                  />
                  <span className="text-[10px] font-medium tracking-[0.12em] text-[#868b94] tabular-nums">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Audition pad ${index + 1}`}
                    title="Audition chord"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectSlot(slot.id);
                      void audioEngine.previewChord(slot.id);
                    }}
                    className="rounded px-1.5 py-0.5 text-[10px] text-[#868b94] hover:bg-white/[0.08] hover:text-[#f59e0b]"
                  >
                    ▶
                  </button>
                  <button
                    type="button"
                    aria-label={slot.muted ? `Unmute pad ${index + 1}` : `Mute pad ${index + 1}`}
                    title={slot.muted ? 'Unmute pad' : 'Mute pad'}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleMuteSlot(slot.id);
                    }}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                      slot.muted
                        ? 'bg-[#f97316]/25 text-[#f97316]'
                        : 'text-[#868b94] hover:bg-white/[0.08] hover:text-[#eceae4]'
                    }`}
                  >
                    M
                  </button>
                </div>
              </div>

              {/* Main Chord Symbol */}
              <div className="my-2">
                <div
                  className={`font-display truncate text-xl font-semibold tracking-tight ${
                    isActiveStep ? 'text-[#f59e0b]' : 'text-[#eceae4]'
                  }`}
                >
                  {chord?.symbol ?? slot.symbol}
                </div>
              </div>

              {/* Voicing & Bass Readout */}
              <div className="space-y-1 border-t border-white/[0.06] pt-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-medium text-[#f59e0b]/90">
                    BASS {chord?.bassNote ?? '—'}
                  </span>
                  <span className="text-[#868b94] tabular-nums">
                    {slot.beats}B{slot.octaveOffset !== 0 ? ` · ${slot.octaveOffset > 0 ? '+1' : '-1'}O` : ''}
                  </span>
                </div>
                <div className="truncate text-[10px] text-[#868b94] tabular-nums">
                  {chord?.voicingNotes.join(' ') ?? ''}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
