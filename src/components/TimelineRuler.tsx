import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { useLabStore } from '../store/useLabStore';
import { barBeat } from './AutomationLane';

const percent = (n: number) => `${n * 100}%`;

/** Whole beat under the playhead. Looping patterns leave the cursor where it was. */
const headBeat = (total: number) => {
  const { isPlaying, playMode, cursorBeat } = useLabStore.getState();
  const beat =
    isPlaying && playMode === 'song' ? audioEngine.getSongBeat() : cursorBeat;
  return Math.max(0, Math.floor(Math.min(total - 1, beat)));
};
const loopFrom = (total: number) => {
  const { loop } = useLabStore.getState();
  const start = headBeat(total);
  const end = loop.end > start ? Math.min(loop.end, total) : total;
  useLabStore.setState({ loop: { enabled: true, start, end } });
};
const loopTo = (total: number) => {
  const { loop } = useLabStore.getState();
  const at = headBeat(total);
  // The playhead cannot stand on the end of the song, so its last beat stands for it.
  const end = at >= Math.floor(total - 1) ? total : at;
  if (!end) return;
  const start = loop.end && loop.start < end ? loop.start : 0;
  useLabStore.setState({ loop: { enabled: true, start, end } });
};
const clearLoop = () => {
  const { loop } = useLabStore.getState();
  if (loop.end) useLabStore.setState({ loop: { ...loop, start: 0, end: 0 } });
};

export function LoopKeys({ total }: { total: number }) {
  const ranged = useLabStore((s) => s.loop.end > 0);
  return (
    <div className="loop-keys" role="group" aria-label="Loop range">
      <button
        type="button"
        className="key"
        aria-label="Start loop at playhead"
        title="Start the loop at the playhead (I on the ruler)"
        onClick={() => loopFrom(total)}
      >
        [
      </button>
      <button
        type="button"
        className="key"
        aria-label="End loop at playhead"
        title="End the loop at the playhead (O on the ruler)"
        onClick={() => loopTo(total)}
      >
        ]
      </button>
      <button
        type="button"
        className="key"
        aria-label="Clear loop range"
        // Stays focusable, so clearing does not throw keyboard focus away.
        aria-disabled={!ranged}
        title="Loop the whole song (Delete on the ruler)"
        onClick={clearLoop}
      >
        ×
      </button>
    </div>
  );
}

export function Ruler({
  total,
  ppb,
  beatAt,
}: {
  total: number;
  /** Pixels per beat. */
  ppb: number;
  beatAt: (clientX: number) => number;
}) {
  const loop = useLabStore((s) => s.loop);
  const cursor = useLabStore((s) => s.cursorBeat);
  const [region, setRegion] = useState<{ start: number; end: number } | null>(
    null,
  );
  const from = useRef<number | null>(null);
  const last = Math.max(0, Math.floor(total - 1));

  const dragRegion = (e: PointerEvent) => {
    if (from.current === null) return null;
    const to = beatAt(e.clientX);
    if (Math.abs(to - from.current) < 2) return null;
    return {
      start: Math.floor(Math.min(from.current, to) / 4) * 4,
      end: Math.min(total, Math.ceil(Math.max(from.current, to) / 4) * 4),
    };
  };
  const endDrag = (e: PointerEvent) => {
    const next = dragRegion(e);
    if (next) useLabStore.setState({ loop: { enabled: true, ...next } });
    else if (from.current !== null)
      audioEngine.seek(Math.min(total - 1, Math.floor(from.current)));
    from.current = null;
    setRegion(null);
  };

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const at = headBeat(total);
    const step = e.shiftKey ? 4 : 1;
    const to = {
      ArrowRight: at + step,
      ArrowUp: at + step,
      ArrowLeft: at - step,
      ArrowDown: at - step,
      PageUp: at + 4,
      PageDown: at - 4,
      Home: 0,
      End: last,
    }[e.key];
    if (to !== undefined) {
      const beat = Math.max(0, Math.min(last, to));
      audioEngine.seek(beat);
      const view = e.currentTarget.closest('.tl-scroll');
      if (view) {
        const x = (beat / total) * e.currentTarget.offsetWidth;
        if (x < view.scrollLeft || x > view.scrollLeft + view.clientWidth - 12)
          view.scrollLeft = x - view.clientWidth / 2;
      }
    } else if (e.key.toLowerCase() === 'i') loopFrom(total);
    else if (e.key.toLowerCase() === 'o') loopTo(total);
    else if (e.key === 'Delete' || e.key === 'Backspace') clearLoop();
    else return;
    e.preventDefault();
    // Keyboard play uses some of these keys too, on the window.
    e.stopPropagation();
  };

  const shown =
    region ??
    (loop.end && loop.start < total
      ? { start: loop.start, end: Math.min(loop.end, total) }
      : null);
  // Leave each number enough room, whatever the zoom.
  const every = [1, 2, 4, 8, 16, 32].find((n) => n * 4 * ppb >= 34) ?? 64;
  const now = Math.min(cursor, last);

  return (
    <>
      <div
        className="tl-ruler"
        role="slider"
        tabIndex={0}
        aria-label="Playhead"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={now}
        aria-valuetext={barBeat(now)}
        aria-keyshortcuts="I O Delete"
        title="Click to move the playhead · Drag to loop a range · Double-click to clear the range · Keys: arrows move by beat, Shift + arrows by bar, I and O set the loop start and end, Delete clears it"
        onKeyDown={keys}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = beatAt(e.clientX);
        }}
        onPointerMove={(e) => setRegion(dragRegion(e))}
        onPointerUp={endDrag}
        onPointerCancel={() => {
          from.current = null;
          setRegion(null);
        }}
        onDoubleClick={clearLoop}
      >
        {Array.from({ length: Math.ceil(total / 4 / every) }, (_, i) => (
          <span key={i} style={{ left: percent((i * every * 4) / total) }}>
            {i * every + 1}
          </span>
        ))}
        {shown && (
          <i
            className="loop-range"
            data-on={loop.enabled}
            style={{
              left: percent(shown.start / total),
              width: percent((shown.end - shown.start) / total),
            }}
          />
        )}
      </div>
      <p className="sr-only" role="status">
        {loop.end
          ? `Loop from ${barBeat(loop.start).toLowerCase()} to ${barBeat(Math.min(loop.end, total)).toLowerCase()}`
          : ''}
      </p>
    </>
  );
}
