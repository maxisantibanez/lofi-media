import React, { useEffect, useMemo, useRef } from 'react';
import { audioEngine } from '../engine/audioEngine';
import {
  measureAverageVoiceDistance,
  resolveProgression,
} from '../engine/voiceLeading';
import { MAX_SLOTS, useLabStore } from '../store/useLabStore';

export const ChordGrid: React.FC<React.PropsWithChildren> = ({ children }) => {
  const slots = useLabStore((s) => s.slots);
  const voiceLeading = useLabStore((s) => s.voiceLeading);
  const selectedSlotId = useLabStore((s) => s.selectedSlotId);
  const activeSlotIndex = useLabStore((s) => s.activeSlotIndex);
  const isPlaying = useLabStore((s) => s.isPlaying);
  const activePadBank = useLabStore((s) => s.activePadBank);
  const followBank = useLabStore((s) => s.followBank);

  const selectSlot = useLabStore((s) => s.selectSlot);
  const toggleMuteSlot = useLabStore((s) => s.toggleMuteSlot);
  const updateSlot = useLabStore((s) => s.updateSlot);
  const addSlot = useLabStore((s) => s.addSlot);
  const duplicateProgression = useLabStore((s) => s.duplicateProgression);
  const setActivePadBank = useLabStore((s) => s.setActivePadBank);
  const setFollowBank = useLabStore((s) => s.setFollowBank);
  const setVoiceLeading = useLabStore((s) => s.setVoiceLeading);

  const hasBankB = slots.length > 8;
  const visibleBank: 0 | 1 = hasBankB ? activePadBank : 0;

  const prevPlayingBankRef = useRef<0 | 1 | null>(null);
  useEffect(() => {
    if (!followBank || !isPlaying || activeSlotIndex < 0) {
      prevPlayingBankRef.current = null;
      return;
    }
    const playingBank: 0 | 1 = activeSlotIndex >= 8 ? 1 : 0;
    if (prevPlayingBankRef.current !== playingBank) {
      prevPlayingBankRef.current = playingBank;
      setActivePadBank(playingBank);
    }
  }, [followBank, isPlaying, activeSlotIndex, setActivePadBank]);

  const resolved = useMemo(
    () => resolveProgression(slots, voiceLeading),
    [slots, voiceLeading],
  );

  const avgStep = useMemo(
    () => measureAverageVoiceDistance(resolved),
    [resolved],
  );

  const visibleSlots = slots.slice(visibleBank * 8, visibleBank * 8 + 8);
  const bankAPlaying = isPlaying && activeSlotIndex >= 0 && activeSlotIndex < 8;
  const bankBPlaying = isPlaying && activeSlotIndex >= 8;

  return (
    <section className="pads">
      <div className="rail">
        {children}
        <h2>
          <em>
            {slots.length} / {MAX_SLOTS}
          </em>
        </h2>
        {hasBankB && (
          <div className="bank-switch" role="group" aria-label="Pad banks">
            <button
              type="button"
              className="key bank-btn"
              aria-pressed={visibleBank === 0}
              data-playing={bankAPlaying}
              onClick={() => setActivePadBank(0)}
              title="Pads 01–08"
            >
              <i />
              BANK A
            </button>
            <button
              type="button"
              className="key bank-btn"
              aria-pressed={visibleBank === 1}
              data-playing={bankBPlaying}
              onClick={() => setActivePadBank(1)}
              title="Pads 09–16"
            >
              <i />
              BANK B
            </button>
            <button
              type="button"
              className="key follow-btn"
              aria-pressed={followBank}
              onClick={() => setFollowBank(!followBank)}
              title="Auto-switch visible bank following playback"
            >
              FOLLOW
            </button>
          </div>
        )}
        <small>Avg voice step: {avgStep.toFixed(1)} ST</small>
        <button
          type="button"
          className="key"
          aria-pressed={voiceLeading}
          onClick={() => setVoiceLeading(!voiceLeading)}
          title="Move between chords with the smallest possible steps"
        >
          Voice leading
        </button>
        <button
          type="button"
          className="key"
          disabled={slots.length >= MAX_SLOTS}
          onClick={duplicateProgression}
          title="Duplicate progression pads up to 16"
        >
          Dup ×2
        </button>
        <button
          type="button"
          className="key"
          disabled={slots.length >= MAX_SLOTS}
          onClick={addSlot}
        >
          + Add pad
        </button>
      </div>
      <div className="bank">
        {visibleSlots.map((slot, localIndex) => {
          const index = visibleBank * 8 + localIndex;
          const chord = resolved[index];
          return (
            <div
              key={slot.id}
              className="pad"
              data-selected={slot.id === selectedSlotId}
              data-active={isPlaying && activeSlotIndex === index}
              data-muted={slot.muted}
            >
              <button
                type="button"
                className="face"
                aria-pressed={slot.id === selectedSlotId}
                onClick={() => selectSlot(slot.id)}
                onDoubleClick={() => void audioEngine.previewChord(slot.id)}
              >
                <span>
                  <i />
                  {String(index + 1).padStart(2, '0')}
                </span>
                <strong>{slot.symbol}</strong>
                <span>
                  BASS {chord?.bassNote}{' '}
                  <b>
                    {slot.beats}B{' '}
                    {slot.octaveOffset !== 0 &&
                      (slot.octaveOffset > 0 ? '+1 OCT' : '-1 OCT')}
                  </b>
                </span>
                <span>{chord?.voicingNotes.join(' ')}</span>
              </button>
              <div>
                <button type="button" className="pad-lock" aria-label={`Lock pad ${index + 1}`}
                  aria-pressed={!!slot.locked} onClick={() => updateSlot(slot.id, { locked: !slot.locked })}>
                  LOCK
                </button>
                <button
                  type="button"
                  aria-label={'Audition pad ' + (index + 1)}
                  onClick={() => {
                    selectSlot(slot.id);
                    void audioEngine.previewChord(slot.id);
                  }}
                >
                  <svg width="12" viewBox="0 0 12 12">
                    <path fill="currentColor" d="M2 1l9 5-9 5z" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label={
                    (slot.muted ? 'Unmute' : 'Mute') + ' pad ' + (index + 1)
                  }
                  aria-pressed={slot.muted}
                  onClick={() => toggleMuteSlot(slot.id)}
                >
                  M
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
