import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { audioEngine } from '../engine/audioEngine';
import {
  automationAt,
  automationTargets,
  fromNormal,
  toNormal,
} from '../engine/automation';
import { songLanes, type PlacedBlock } from '../engine/song';
import { setLane } from '../store/songActions';
import { useLabStore } from '../store/useLabStore';
import type { AutomationPoint } from '../types/music';

const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, n));

export const barBeat = (beat: number) =>
  `Bar ${Math.floor(beat / 4) + 1}, beat ${(beat % 4) + 1}`;

const focusPoint = (box: HTMLElement | null, index: number) => {
  const dot = box?.querySelector<HTMLElement>(`[data-point="${index}"]`);
  dot?.focus();
  return !!dot;
};

export function useLane(placed: readonly PlacedBlock[], total: number) {
  const [chosen, choose] = useState('vol:chords');
  const [draft, setDraft] = useState<AutomationPoint[] | null>(null);
  const mix = useLabStore((s) => s.mix);
  const masterMix = useLabStore((s) => s.masterMix);
  const fxRack = useLabStore((s) => s.fxRack);
  const bend = useLabStore((s) => s.bend);
  const targets = useMemo(
    () => automationTargets({ mix, masterMix, fxRack, bend }),
    [mix, masterMix, fxRack, bend],
  );
  const lanes = useMemo(() => songLanes(placed), [placed]);
  // An effect can disappear from the rack while its lane is on screen.
  const target = targets.find((t) => t.key === chosen) ?? targets[0];
  const points = draft ?? lanes.get(target.key) ?? [];
  const box = useRef<HTMLDivElement>(null);
  const adder = useRef<HTMLButtonElement>(null);
  return {
    targets,
    lanes,
    target,
    points,
    choose,
    draft,
    setDraft,
    total,
    box,
    adder,
  };
}
type Lane = ReturnType<typeof useLane>;

export function AutomationHeader({ lane }: { lane: Lane }) {
  const { targets, lanes, target, points, choose, total, box, adder } = lane;
  const addPoint = () => {
    const beat = clamp(
      Math.round(audioEngine.getSongBeat() * 2) / 2,
      0,
      total - 0.5,
    );
    const next = points.some((p) => p.beat === beat)
      ? points
      : [
          ...points,
          {
            beat,
            value: points.length
              ? automationAt(points, beat)
              : toNormal(target, target.value),
          },
        ].sort((a, b) => a.beat - b.beat);
    if (next !== points) flushSync(() => setLane(target.key, next));
    focusPoint(
      box.current,
      next.findIndex((p) => p.beat === beat),
    );
  };
  const groups = [...new Set(targets.map((t) => t.group))];
  return (
    <div className="lane-head">
      <label>
        Automation
        <select
          className="well"
          value={target.key}
          onChange={(e) => choose(e.target.value)}
        >
          {groups.map((group) => (
            <optgroup key={group} label={group}>
              {targets
                .filter((t) => t.group === group)
                .map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                    {lanes.has(t.key) ? ' (drawn)' : ''}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="lane-actions">
        <button
          type="button"
          className="key"
          ref={adder}
          onClick={addPoint}
          title="Add a point at the playhead · Then use the arrows to move it, Delete to remove it"
        >
          Add point
        </button>
        <button
          type="button"
          className="key"
          aria-label="Clear lane"
          disabled={!points.length}
          onClick={() => setLane(target.key, [])}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

export function AutomationLane({
  lane,
  total,
  beatAt,
}: {
  lane: Lane;
  total: number;
  beatAt: (clientX: number) => number;
}) {
  const { target, points, draft, setDraft, box, adder } = lane;
  const active = useRef(-1);
  const base = toNormal(target, target.value);

  const place = (e: { clientX: number; clientY: number }) => {
    const rect = box.current!.getBoundingClientRect();
    return {
      beat: clamp(Math.round(beatAt(e.clientX) * 2) / 2, 0, total - 0.5),
      value: clamp(1 - (e.clientY - rect.top - 5) / (rect.height - 10), 0, 1),
    };
  };
  /** Keeps the moved point between its neighbours, so the lane stays ordered. */
  const bound = (index: number, p: AutomationPoint) => ({
    ...p,
    beat: clamp(
      p.beat,
      index ? points[index - 1].beat + 0.5 : 0,
      index < points.length - 1 ? points[index + 1].beat - 0.5 : total - 0.5,
    ),
  });
  const replace = (index: number, p: AutomationPoint) =>
    points.map((old, i) => (i === index ? bound(index, p) : old));
  const remove = (index: number) =>
    setLane(
      target.key,
      points.filter((_, i) => i !== index),
    );
  const finish = () => {
    if (draft) setLane(target.key, draft);
    active.current = -1;
    setDraft(null);
  };
  const nudge = (e: KeyboardEvent, i: number) => {
    const { beat, value } = points[i];
    const next = {
      ArrowUp: { beat, value: value + 0.02 },
      ArrowDown: { beat, value: value - 0.02 },
      ArrowLeft: { beat: beat - 0.5, value },
      ArrowRight: { beat: beat + 0.5, value },
    }[e.key];
    if (e.key === 'Delete' || e.key === 'Backspace') {
      flushSync(() => remove(i));
      if (!focusPoint(box.current, Math.min(i, points.length - 2)))
        adder.current?.focus();
    } else if (next)
      setLane(target.key, replace(i, { ...next, value: clamp(next.value, 0, 1) }));
    else return;
    e.preventDefault();
    // Keyboard play also listens to the arrows, on the window.
    e.stopPropagation();
  };

  const y = (value: number) => 100 - value * 100;
  const path = points.length
    ? `M0 ${y(points[0].value)}` +
      points.map((p) => `L${p.beat} ${y(p.value)}`).join('') +
      `L${total} ${y(points[points.length - 1].value)}`
    : `M0 ${y(base)}H${total}`;

  return (
    <div
      className="lane-body"
      ref={box}
      title="Click to add a point · Drag to move it · Double-click a point to delete it"
      onPointerDown={(e) => {
        if (e.button) return;
        const dot = (e.target as Element).closest('[data-point]');
        e.currentTarget.setPointerCapture(e.pointerId);
        if (dot) {
          active.current = Number(dot.getAttribute('data-point'));
          return;
        }
        const p = place(e);
        const same = points.findIndex((old) => old.beat === p.beat);
        const next =
          same >= 0
            ? replace(same, p)
            : [...points, p].sort((a, b) => a.beat - b.beat);
        active.current = same >= 0 ? same : next.indexOf(p);
        setDraft(next);
      }}
      onPointerMove={(e) => {
        if (active.current >= 0) setDraft(replace(active.current, place(e)));
      }}
      onPointerUp={finish}
      onPointerCancel={() => {
        active.current = -1;
        setDraft(null);
      }}
      onDoubleClick={(e) => {
        const p = place(e);
        // Capture retargets the event to the lane, so look the point up by position.
        const near = points.findIndex(
          (old) => old.beat === p.beat && Math.abs(old.value - p.value) < 0.2,
        );
        if (near >= 0) remove(near);
      }}
    >
      <svg viewBox={`0 0 ${total} 100`} preserveAspectRatio="none" aria-hidden="true">
        <path d={path} data-empty={!points.length} />
      </svg>
      {!points.length && (
        <span className="lane-hint">
          Click to draw {target.label}. It plays in Song mode.
        </span>
      )}
      {points.map((p, i) => (
        <button
          type="button"
          key={i}
          className="lane-dot"
          data-point={i}
          aria-label={`${target.label}, ${barBeat(p.beat).toLowerCase()}: ${target.format(fromNormal(target, p.value))}`}
          data-value={target.format(fromNormal(target, p.value))}
          style={{
            left: `${(p.beat / total) * 100}%`,
            top: `calc(5px + (100% - 10px) * ${1 - p.value})`,
          }}
          onKeyDown={(e) => nudge(e, i)}
        />
      ))}
    </div>
  );
}
