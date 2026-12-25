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
  BEND_RECIPES,
  DEFAULT_GLIDE,
  bendMode,
  bendPoints,
  bendTuning,
  defaultBend,
  drawnBend,
  maxDepth,
} from '../engine/bend';
import { useLabStore } from '../store/useLabStore';
import type { Bend, BendMode, BendTuning } from '../types/music';
import './bend.css';

const MODES: { id: BendMode; label: string; hint: string }[] = [
  { id: 'global', label: 'Global', hint: 'One curve runs across the whole song' },
  { id: 'retrigger', label: 'Retrigger', hint: 'The curve restarts on every chord hit' },
  { id: 'mpe', label: 'MPE', hint: 'Every note of the chord follows its own curve' },
];
const TUNINGS: { id: BendTuning; label: string; hint: string }[] = [
  { id: 'key', label: 'In key', hint: 'Notes glide between notes of the key, so chords stay in tune' },
  { id: 'tape', label: 'Tape', hint: 'Chords, bass and melody drift together, like one tape machine' },
  { id: 'free', label: 'Free', hint: 'Chords follow the bare curve and can clash with bass and melody' },
];
const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, n));

function curvePath(bend: Bend, seed: number, bpm = 82) {
  const heights = drawnBend(bend, seed, bpm);
  return heights
    .map(
      (h, i) =>
        `${i ? 'L' : 'M'}${((i / (heights.length - 1)) * 100).toFixed(2)} ${(50 - h * 44).toFixed(2)}`,
    )
    .join('');
}

const ICONS = new Map(
  BEND_SHAPES.map((shape) => [
    shape.id,
    curvePath({ ...defaultBend, tuning: 'free', lengthBeats: 1, shape: shape.id }, 0),
  ]),
);

function Bar({
  label,
  value,
  max,
  format,
  step = max / 25,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  format: (v: number) => string;
  /** Change per arrow key. */
  step?: number;
  onChange: (v: number) => void;
}) {
  const set = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onChange(clamp(1 - (e.clientY - box.top) / box.height, 0, 1) * max);
  };
  const keys = (e: KeyboardEvent) => {
    const way = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!way) return;
    e.preventDefault();
    onChange(clamp(value + way * (e.shiftKey ? step / 4 : step), 0, max));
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
        <i style={{ height: `${Math.min(1, value / max) * 100}%` }} />
        <b>{format(value)}</b>
      </div>
    </div>
  );
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

export function BendView() {
  const bend = useLabStore((s) => s.bend);
  const seed = useLabStore((s) => s.humanize.seed);
  const bpm = useLabStore((s) => s.bpm);
  const setBend = useLabStore((s) => s.setBend);
  const scope = useLabStore((s) => s.bendScope);
  const setScope = useLabStore((s) => s.setBendScope);
  const section = useLabStore(
    (s) => s.song.sections.find((x) => x.id === s.song.activeId)!.name,
  );
  const plot = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const held = useRef(-1);
  const points = bendPoints(bend);
  const plain = useMemo(
    () => curvePath({ ...bend, tuning: 'free', random: 0, chance: 1 }, seed),
    [bend, seed],
  );
  const heard = useMemo(() => curvePath(bend, seed, bpm), [bend, seed, bpm]);
  const tuning = bendTuning(bend);
  const mode = MODES.find((m) => m.id === bendMode(bend))!;
  const inKey = tuning === 'key';
  const depthText = (v: number) =>
    inKey ? `${Math.round(v)} step${Math.round(v) === 1 ? '' : 's'}` : `${v.toFixed(tuning === 'tape' ? 2 : 1)} st`;
  const setTuning = (next: BendTuning) =>
    setBend({
      tuning: next,
      // The same number means scale steps in key and semitones elsewhere.
      depth:
        next === 'key'
          ? Math.max(1, Math.round(bend.depth))
          : next === 'tape'
            ? Math.min(0.2, bend.depth)
            : bend.depth,
    });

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
          Chord bend <em>{scope === 'song' ? 'Whole song' : section}</em>
        </h2>
        <small>{TUNINGS.find((t) => t.id === tuning)!.hint}</small>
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
      <div className="bend-presets">
        <div role="group" aria-label="Bend presets">
          {BEND_RECIPES.map((r) => (
            <button
              type="button"
              className="key"
              key={r.name}
              title={r.hint}
              aria-pressed={
                bend.enabled &&
                JSON.stringify({ ...bend, heights: undefined }) ===
                  JSON.stringify({ ...defaultBend, ...bend, ...r.bend, heights: undefined })
              }
              onClick={() => {
                setBend({ heights: undefined, ...r.bend });
                audition();
              }}
            >
              {r.name}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Where the bend applies">
          <button
            type="button"
            className="key"
            aria-pressed={scope === 'song'}
            title="Use this bend in every section"
            onClick={() => setScope('song')}
          >
            Whole song
          </button>
          <button
            type="button"
            className="key"
            aria-pressed={scope === 'section'}
            title={`Change the bend in ${section} and leave the other sections as they are`}
            onClick={() => setScope('section')}
          >
            Only {section}
          </button>
        </div>
        <div role="group" aria-label="Bend tuning">
          {TUNINGS.map((t) => (
            <button
              type="button"
              className="key"
              key={t.id}
              title={t.hint}
              aria-pressed={tuning === t.id}
              onClick={() => setTuning(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="bend-body" data-off={!bend.enabled}>
        <div className="bend-side">
          <div className="bend-modes" role="group" aria-label="Bend mode">
            {MODES.map((m) => (
              <button
                type="button"
                key={m.id}
                aria-pressed={mode.id === m.id}
                disabled={tuning === 'tape' && m.id !== 'global'}
                title={
                  tuning === 'tape' && m.id !== 'global'
                    ? 'Tape moves everything with a single curve'
                    : m.hint
                }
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
          <span className="bend-scale">+{depthText(bend.depth)}</span>
          <span className="bend-scale low">−{depthText(bend.depth)}</span>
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
                  aria-label={`Point ${i + 1}, ${Math.round(y * 100)}% of the depth`}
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
          max={maxDepth(tuning)}
          format={depthText}
          step={inKey ? 1 : undefined}
          onChange={(v) =>
            setBend({
              depth: inKey
                ? Math.max(1, Math.round(v))
                : Math.round(v * (tuning === 'tape' ? 100 : 10)) /
                  (tuning === 'tape' ? 100 : 10),
            })
          }
        />
        {inKey && (
          <Bar
            label="Glide"
            value={bend.glide ?? DEFAULT_GLIDE}
            max={0.6}
            format={(v) => `${Math.round(v * 1000)} ms`}
            onChange={(v) =>
              setBend({ glide: Math.max(0.02, Math.round(v * 100) / 100) })
            }
          />
        )}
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
