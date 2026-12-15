import React, { useMemo } from 'react';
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
    <section className="pads">
      <div className="rail">
        {children}
        <h2>
          <em>
            {slots.length} / {MAX_SLOTS}
          </em>
        </h2>
        <small>Avg voice step: {avgStep.toFixed(1)} ST</small>
        <button
          className="key"
          disabled={slots.length === MAX_SLOTS}
          onClick={addSlot}
        >
          + Add pad
        </button>
      </div>
      <div className="bank">
        {slots.map((slot, index) => {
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
                <button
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
