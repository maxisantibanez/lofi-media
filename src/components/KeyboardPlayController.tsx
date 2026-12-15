import { useEffect, useMemo, useRef } from 'react';
import { audioEngine } from '../engine/audioEngine';
import {
  ActiveKeyTracker,
  buildKeyboardScaleMap,
} from '../engine/keyboardScale';
import { useLabStore } from '../store/useLabStore';

function isTextInputTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  );
}

export function KeyboardPlayController() {
  const enabled = useLabStore((s) => s.keyboardPlayEnabled);
  const scaleMode = useLabStore((s) => s.keyboardScaleMode);
  const baseOctave = useLabStore((s) => s.keyboardBaseOctave);
  const musicalKey = useLabStore((s) => s.key);

  const setKeyboardBaseOctave = useLabStore((s) => s.setKeyboardBaseOctave);
  const setLiveKeyActive = useLabStore((s) => s.setLiveKeyActive);
  const clearLiveKeys = useLabStore((s) => s.clearLiveKeys);
  const recordLiveMelodyStep = useLabStore((s) => s.recordLiveMelodyStep);

  const trackerRef = useRef(new ActiveKeyTracker());

  const layout = useMemo(
    () => buildKeyboardScaleMap(musicalKey, scaleMode, baseOctave),
    [musicalKey, scaleMode, baseOctave],
  );

  useEffect(() => {
    const tracker = trackerRef.current;

    if (!enabled) {
      tracker.releaseAll();
      clearLiveKeys();
      audioEngine.releaseAllLiveMelody();
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextInputTarget(e.target)) return;
      if (e.code === 'Space') return;

      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'Minus' ||
        e.code === 'Equal'
      ) {
        const el = e.target as HTMLElement | null;
        if (
          (e.code === 'ArrowUp' || e.code === 'ArrowDown') &&
          el?.closest('[role="slider"]')
        ) {
          return;
        }
        e.preventDefault();
        const delta = e.code === 'ArrowUp' || e.code === 'Equal' ? 1 : -1;
        setKeyboardBaseOctave(useLabStore.getState().keyboardBaseOctave + delta);
        return;
      }

      const mapping = layout.byCode.get(e.code);
      if (!mapping) return;

      e.preventDefault();
      if (!tracker.press(e.code, mapping.note)) return;

      setLiveKeyActive(e.code, true, {
        note: mapping.note,
        keycap: mapping.keycap,
        degree: mapping.degree,
      });
      void audioEngine.triggerLiveMelodyAttack(mapping.note);
      recordLiveMelodyStep(mapping.midi);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const note = tracker.release(e.code);
      if (note === undefined) return;
      setLiveKeyActive(e.code, false);
      audioEngine.triggerLiveMelodyRelease(note);
    };

    const onBlur = () => {
      tracker.releaseAll();
      clearLiveKeys();
      audioEngine.releaseAllLiveMelody();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    enabled,
    layout,
    setKeyboardBaseOctave,
    setLiveKeyActive,
    clearLiveKeys,
    recordLiveMelodyStep,
  ]);

  return null;
}
