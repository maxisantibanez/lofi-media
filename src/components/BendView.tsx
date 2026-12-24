import {
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { audioEngine } from '../engine/audioEngine';
import {
  BEND_LENGTHS,
  BEND_SHAPES,
  MAX_BEND_DEPTH,
  bendAt,
  bendPoints,
  defaultBend,
} from '../engine/bend';
import { useLabStore } from '../store/useLabStore';
import type { Bend, BendMode } from '../types/music';
import './bend.css';

const MODES: { id: BendMode; label: string; hint: string }[] = [
  { id: 'global', label: 'Global', hint: 'One curve runs across the whole song' },
  { id: 'retrigger', label: 'Retrigger', hint: 'The curve restarts on every chord hit' },
  { id: 'mpe', label: 'MPE', hint: 'Every note of the chord follows its own curve' },
];
const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, n));

function curvePath(bend: Bend, seed: number, samples: number) {
  return Array.from({ length: samples + 1 }, (_, i) => {
    const x = Math.min(i / samples, 1 - 1e-6);
    const y = 50 - bendAt(bend, x * bend.lengthBeats, seed) * 44;
    return `${i ? 'L' : 'M'}${((i / samples) * 100).toFixed(2)} ${y.toFixed(2)}`;
  }).join('');
}

const ICONS = new Map(
  BEND_SHAPES.map((shape) => [
    shape.id,
    curvePath({ ...defaultBend, shape: shape.id }, 0, 72),
  ]),
);

function Bar({
  label,
  value,
  max,
  format,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const set = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onChange(clamp(1 - (e.clientY - box.top) / box.height, 0, 1) * max);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    onChange(clamp(value + (step * max) / (e.shiftKey ? 100 : 25), 0, max));
  };
  return (
    <div className="bend-bar">
      <span>{label}</span>
      <div
        role="slider"
        tabIndex={0}
        className="well"
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        aria-valuetext={format(value)}
        onKeyDown={keys}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          set(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e);
        }}
      >
        <i style={{ height: `${(value / max) * 100}%` }} />
        <b>{format(value)}</b>
      </div>
    </div>
  );
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

export function BendView() {
  const bend = useLabStore((s) => s.bend);
  const seed = useLabStore((s) => s.humanize.seed);
  const setBend = useLabStore((s) => s.setBend);
  const section = useLabStore(
    (s) => s.song.sections.find((x) => x.id === s.song.activeId)!.name,
  );
  const plot = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const held = useRef(-1);
  const points = bendPoints(bend);
  const plain = useMemo(
    () => curvePath({ ...bend, random: 0, chance: 1 }, seed, 480),
    [bend, seed],
  );
  const heard = useMemo(() => curvePath(bend, seed, 480), [bend, seed]);
  const mode = MODES.find((m) => m.id === bend.mode)!;

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const at = audioEngine.getBendPosition();
      if (head.current) {
        head.current.hidden = at === null;
        if (at !== null) head.current.style.left = percentOf(at);
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  const setHeight = (index: number, y: number) =>
    setBend({
      enabled: true,
      heights: points.map(([, old], i) =>
        i === index ? Math.round(clamp(y, -1, 1) * 100) / 100 : old,
      ),
    });
  const audition = () =>
    void audioEngine.previewChord(useLabStore.getState().selectedSlotId);

  return (
    <section className="bend panel workspace-view" aria-label="Chord bend">
      <div className="rail">
        <h2>
          Chord bend <em>{section}</em>
        </h2>
        <small>{mode.hint}</small>
        <button type="button" className="key" onClick={audition}>
          Audition
        </button>
        <button
          type="button"
          className="key"
          disabled={!bend.heights}
          onClick={() => setBend({ heights: undefined })}
        >
          Reset curve
        </button>
        <button
          type="button"
          className="key"
          aria-pressed={bend.enabled}
          onClick={() => setBend({ enabled: !bend.enabled })}
        >
          Bend {bend.enabled ? 'on' : 'off'}
        </button>
      </div>
      <div className="bend-body" data-off={!bend.enabled}>
        <div className="bend-side">
          <div className="bend-modes" role="group" aria-label="Bend mode">
            {MODES.map((m) => (
              <button
                type="button"
                key={m.id}
                aria-pressed={bend.mode === m.id}
                title={m.hint}
                onClick={() => setBend({ mode: m.id })}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="bend-shapes" role="group" aria-label="Bend shape">
            {BEND_SHAPES.map((shape) => (
              <button
                type="button"
                key={shape.id}
                aria-label={shape.label}
                title={shape.label}
                aria-pressed={bend.shape === shape.id}
                onClick={() =>
                  setBend({ enabled: true, shape: shape.id, heights: undefined })
                }
              >
                <svg viewBox="-4 0 108 100" preserveAspectRatio="none" aria-hidden="true">
                  <path d={ICONS.get(shape.id)} />
                </svg>
              </button>
            ))}
          </div>
        </div>

        <div
          className="bend-plot"
          ref={plot}
          onPointerMove={(e) => {
            if (held.current < 0) return;
            const box = plot.current!.getBoundingClientRect();
            setHeight(
              held.current,
              (0.5 - (e.clientY - box.top) / box.height) / 0.44,
            );
          }}
          onPointerUp={() => (held.current = -1)}
          onPointerCancel={() => (held.current = -1)}
        >
          <span className="bend-scale">+{bend.depth.toFixed(1)} st</span>
          <span className="bend-scale low">−{bend.depth.toFixed(1)} st</span>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path className="bend-zero" d="M0 50H100" />
            <path className="bend-plain" d={plain} />
            <path className="bend-heard" d={heard} />
          </svg>
          {Array.from({ length: bend.cycles }, (_, cycle) =>
            points.map(([x, y], i) =>
              // Neighbouring cycles share their edge point.
              cycle && !i && y === points[points.length - 1][1] ? null : (
                <button
                  type="button"
                  key={`${cycle}:${i}`}
                  className="bend-dot"
                  aria-label={`Point ${i + 1}, ${(y * bend.depth).toFixed(1)} semitones`}
                  style={{
                    left: percentOf((cycle + x) / bend.cycles),
                    top: percentOf(0.5 - y * 0.44),
                  }}
                  onPointerDown={(e) => {
                    plot.current!.setPointerCapture(e.pointerId);
                    held.current = i;
                  }}
                  onDoubleClick={() => setHeight(i, 0)}
                  onKeyDown={(e) => {
                    const step = { ArrowUp: 0.05, ArrowDown: -0.05 }[e.key];
                    if (!step) return;
                    e.preventDefault();
                    setHeight(i, y + step);
                  }}
                />
              ),
            ),
          )}
          <div className="bend-head" ref={head} hidden />
        </div>

        <Bar
          label="Depth"
          value={bend.depth}
          max={MAX_BEND_DEPTH}
          format={(v) => `${v.toFixed(1)} st`}
          onChange={(v) => setBend({ depth: Math.round(v * 10) / 10 })}
        />
        <Bar
          label="Chance"
          value={bend.chance}
          max={1}
          format={percent}
          onChange={(v) => setBend({ chance: Math.round(v * 100) / 100 })}
        />
        <Bar
          label="Random"
          value={bend.random}
          max={1}
          format={percent}
          onChange={(v) => setBend({ random: Math.round(v * 100) / 100 })}
        />
      </div>
      <div className="bend-foot">
        <label>
          Length
          <select
            className="well"
            value={bend.lengthBeats}
            onChange={(e) => setBend({ lengthBeats: Number(e.target.value) })}
          >
            {BEND_LENGTHS.map((l) => (
              <option key={l.beats} value={l.beats}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Cycles
          <select
            className="well"
            value={bend.cycles}
            onChange={(e) => setBend({ cycles: Number(e.target.value) })}
          >
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </label>
        <small>Drag the points to reshape the curve. Double-click one to centre it.</small>
      </div>
    </section>
  );
}

function percentOf(n: number) {
  return `${n * 100}%`;
}
