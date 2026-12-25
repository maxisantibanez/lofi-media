import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Note } from 'tonal';
import { audioEngine } from '../engine/audioEngine';
import { chordNotes, melodyNotes } from '../engine/roll';
import { chordBeats, findPattern, mainTrack } from '../engine/song';
import { setPatternBeats } from '../store/songActions';
import { useTrack } from './useTrack';
import { resolveProgression } from '../engine/voiceLeading';
import { useLabStore } from '../store/useLabStore';
import type { PianoRollNote } from '../types/music';
import './pianoRoll.css';

const ROW = 15,
  BEAT = 74,
  KEYS = 48,
  RULER = 25;
const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(n, hi));
type Drag = {
  x: number;
  y: number;
  note: PianoRollNote;
  mode: 'move' | 'resize' | 'velocity';
};

export function PianoRoll({
  track,
  children,
}: {
  track: 'chords' | 'bass' | 'melody';
  children: ReactNode;
}) {
  const slots = useLabStore((s) => s.slots);
  const vl = useLabStore((s) => s.voiceLeading);
  const key = useLabStore((s) => s.key);
  const melody = useLabStore((s) => s.melody);
  const drawnChords = useLabStore((s) => s.customChordNotes);
  const drawnBass = useLabStore((s) => s.bassNotes);
  const loop = useLabStore(
    (s) => findPattern(s.song, s.song.active[track]).beats,
  );
  const patternId = useLabStore((s) => s.song.active[track]);
  const bassStyle = useLabStore((s) => s.bassStyle);
  const snap = useLabStore((s) => s.snap);
  const selected = useLabStore((s) => s.selectedSlotId);
  const playing = useLabStore((s) => s.isPlaying);
  const setRoll = useLabStore((s) => s.setRoll);
  const [ghost, setGhost] = useState(true);
  const [scaleSnap, setScale] = useState(false);
  const trackId = useTrack(track);
  const hasChords = useLabStore((s) => !!mainTrack(s.song, 'chords'));
  const [pan, setPan] = useState(false);
  /** An empty spot under a finger, which gets a note unless the finger scrolls. */
  const tap = useRef<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<PianoRollNote | null>(null);
  const [focus, setFocus] = useState('');
  const drag = useRef<Drag | null>(null);
  const lastClick = useRef({ id: '', time: 0 });
  const lastPoint = useRef({ x: 0, y: 0 });
  const duration = useRef(0.5);
  const pane = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const override = track === 'chords' ? drawnChords : track === 'bass' ? drawnBass : melody.notes;
  const progression = useMemo(() => resolveProgression(slots, vl), [slots, vl]);
  const cycle = chordBeats(slots);
  // Drawn bass and melody have a length of their own; the chords repeat behind them.
  const length = (track !== 'chords' && override && loop) || cycle;
  const chords = useMemo(() => {
    const out = [];
    for (let base = 0; base < length; base += cycle)
      for (const c of progression)
        if (base + c.startBeat < length)
          out.push({
            ...c,
            startBeat: base + c.startBeat,
            durationBeats: Math.min(c.durationBeats, length - base - c.startBeat),
          });
    return out;
  }, [progression, cycle, length]);
  const line = useMemo(() => {
    const all = chordNotes(progression, bassStyle);
    return {
      chords: drawnChords ?? all.filter((n) => n.voice !== 'bass'),
      bass: drawnBass ?? all.filter((n) => n.voice === 'bass'),
    };
  }, [progression, bassStyle, drawnChords, drawnBass]);
  const notes = useMemo(
    () => (track === 'melody' ? melodyNotes(progression, key, melody) : line[track]),
    [track, progression, key, melody, line],
  );
  const harmony = useMemo(() => {
    if (track === 'chords') return line.bass.filter((n) => n.startBeat < length);
    if (!hasChords) return [];
    const out = [];
    for (let base = 0; base < length; base += cycle)
      for (const n of line.chords)
        if (base + n.startBeat < length)
          out.push({ ...n, id: `${base}:${n.id}`, startBeat: base + n.startBeat });
    return out;
  }, [track, line, cycle, length, hasChords]);
  const visible = draft
    ? [...notes.filter((n) => n.id !== draft.id), draft]
    : notes;
  const current = visible.find((n) => n.id === focus);
  const [tonic, mode] = key.split(' ');
  const root = Note.chroma(tonic) ?? 0;
  const scale =
    mode === 'Minor' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const inScale = (m: number) => scale.includes((m - root + 12) % 12);
  // Expand only for legacy phrases or live keys outside C2-C6.
  const top = Math.max(84, ...notes.map((n) => n.midi));
  const low = Math.min(36, ...notes.map((n) => n.midi));
  const rows = Array.from({ length: top - low + 1 }, (_, i) => top - i);
  const width = length * BEAT,
    height = rows.length * ROW;
  const quantize = (n: number) => Math.round(n / snap) * snap;
  const pitch = (n: number) => {
    const m = clamp(n, low, top);
    if (!scaleSnap || inScale(m)) return m;
    return [m + 1, m - 1].find((v) => v >= low && v <= top && inScale(v)) ?? m;
  };
  const centre = { chords: 60, bass: 42, melody: 72 }[track];
  const audition = (midi: number) =>
    void audioEngine.auditionNote(
      trackId,
      midi,
    );

  useEffect(() => {
    const el = pane.current!;
    el.scrollTop =
      (top - centre) * ROW - (el.clientHeight - RULER) / 2;
  }, [centre, top]);
  useEffect(() => {
    const c = chords.find((c) => c.slotId === selected);
    if (c && pane.current) pane.current.scrollLeft = c.startBeat * BEAT;
  }, [selected, chords]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let previous = -1;
    const draw = () => {
      const beat = audioEngine.getRollBeat(track);
      head.current!.style.visibility = beat === null ? 'hidden' : '';
      if (beat === null) {
        previous = -1;
        frame = requestAnimationFrame(draw);
        return;
      }
      const x = beat * BEAT;
      head.current!.style.transform = `translateX(${x}px)`;
      const el = pane.current!;
      const right = el.scrollLeft + el.clientWidth - KEYS;
      if (
        !pan &&
        !drag.current &&
        (x < previous || (previous < right && x >= right))
      )
        el.scrollLeft = x;
      previous = x;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [playing, pan, track]);

  function commit(note: PianoRollNote, remove = false) {
    const state = useLabStore.getState();
    const live = { chords: state.customChordNotes, bass: state.bassNotes, melody: state.melody.notes }[track];
    const next = (live ?? notes).filter((n) => n.id !== note.id);
    if (!remove) next.push(note);
    setRoll(track, next);
    setFocus(remove ? '' : note.id);
  }
  function start(e: PointerEvent<SVGSVGElement>) {
    if (pan || e.button > 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left,
      y = e.clientY - box.top;
    const hit = (e.target as Element).closest('[data-note]');
    const existing = notes.find((n) => n.id === hit?.getAttribute('data-note'));
    const repeated =
      existing &&
      lastClick.current.id === existing.id &&
      e.timeStamp - lastClick.current.time < 320;
    if (
      e.shiftKey ||
      (repeated &&
        Math.abs(e.clientX - lastPoint.current.x) < 4 &&
        Math.abs(e.clientY - lastPoint.current.y) < 4)
    ) {
      lastClick.current.id = '';
      if (existing) commit(existing, true);
      return;
    }
    const startBeat = Math.floor(x / BEAT / snap) * snap;
    if (startBeat >= length) return;
    if (!existing && e.pointerType === 'touch' && !tap.current) {
      tap.current = { x: e.clientX, y: e.clientY };
      return;
    }
    const midi = pitch(top - Math.floor(y / ROW));
    const note = existing ?? {
      id: crypto.randomUUID(),
      midi,
      startBeat,
      velocity: 0.76,
      durationBeats: Math.min(
        length - startBeat,
        Math.max(snap, quantize(duration.current)),
      ),
      ...(track === 'melody' ? {} : { voice: track }),
    };
    const resize =
      existing && x > (note.startBeat + note.durationBeats) * BEAT -
        (e.pointerType === 'touch' ? Math.min(18, (note.durationBeats * BEAT) / 3) : 8);
    lastPoint.current = { x: e.clientX, y: e.clientY };
    lastClick.current = { id: note.id, time: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      note,
      x: e.clientX,
      y: e.clientY,
      mode: e.altKey ? 'velocity' : resize ? 'resize' : 'move',
    };
    setFocus(note.id);
    setDraft(note);
    audition(note.midi);
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (
      tap.current &&
      Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 8
    )
      tap.current = null;
    const handle = drag.current;
    if (!handle) return;
    const { note, mode, x, y } = handle;
    const next = { ...note };
    const delta = (e.clientX - x) / BEAT;
    if (Math.abs(e.clientX - x) > 3 || Math.abs(e.clientY - y) > 3)
      lastClick.current.id = '';
    if (mode === 'velocity')
      next.velocity = clamp(note.velocity + (y - e.clientY) / 100, 0.01, 1);
    if (mode === 'resize')
      next.durationBeats = clamp(
        quantize(note.durationBeats + delta),
        snap,
        length - note.startBeat,
      );
    if (mode === 'move') {
      next.startBeat = clamp(
        note.startBeat + quantize(delta),
        0,
        length - note.durationBeats,
      );
      next.midi = pitch(note.midi + Math.round((y - e.clientY) / ROW));
      if (next.midi !== draft?.midi) audition(next.midi);
    }
    setDraft(next);
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (tap.current) {
      start(e);
      tap.current = null;
      const added = drag.current?.note;
      drag.current = null;
      setDraft(null);
      if (added) commit(added);
      return;
    }
    const handle = drag.current;
    if (draft && handle) {
      duration.current = draft.durationBeats;
      if (
        !notes.includes(handle.note) ||
        draft.midi !== handle.note.midi ||
        draft.durationBeats !== handle.note.durationBeats ||
        draft.startBeat !== handle.note.startBeat ||
        draft.velocity !== handle.note.velocity
      )
        commit(draft);
    }
    drag.current = null;
    setDraft(null);
  }
  return (
    <section className="roll panel" aria-label={`${track} piano roll`}>
      <div className="rail">
        {children}
        {override && (
          <button
            className="key"
            onClick={() => setRoll(track, null)}
            title="Discard the drawn notes"
          >
            {track === 'chords' ? 'Back to the pads' : 'Follow the chords'}
          </button>
        )}
        {override && track !== 'chords' && (
          <label>
            Length{' '}
            <select
              aria-label="Pattern length"
              value={length}
              onChange={(e) => setPatternBeats(patternId, Number(e.target.value))}
            >
              {[...new Set([4, 8, 16, 32, 64, length])]
                .sort((a, b) => a - b)
                .map((beats) => (
                  <option key={beats} value={beats}>
                    {beats / 4} bar{beats === 4 ? '' : 's'}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          Snap{' '}
          <select
            aria-label="Snap"
            value={snap}
            onChange={(e) =>
              useLabStore.setState({
                snap: Number(e.target.value) as typeof snap,
              })
            }
          >
            <option value={1}>1/4</option>
            <option value={0.5}>1/8</option>
            <option value={0.25}>1/16</option>
          </select>
        </label>
        <button
          className="key"
          aria-pressed={scaleSnap}
          onClick={() => setScale(!scaleSnap)}
        >
          Scale snap
        </button>
        <button
          className="key"
          aria-pressed={ghost}
          onClick={() => setGhost(!ghost)}
        >
          Ghost {ghost ? 'on' : 'off'}
        </button>
        <button className="key" aria-pressed={pan} onClick={() => setPan(!pan)}>
          Pan
        </button>
        <label>
          Velocity{' '}
          <input
            type="range"
            min={1}
            max={100}
            disabled={!current}
            value={Math.round((current?.velocity ?? 0.76) * 100)}
            onChange={(e) =>
              current &&
              commit({ ...current, velocity: e.target.valueAsNumber / 100 })
            }
          />
          <em>{current ? Math.round(current.velocity * 100) : '--'}</em>
        </label>
        {current && (
          <button className="key" onClick={() => commit(current, true)}>
            Delete
          </button>
        )}
      </div>
      <div
        className="roll-pane"
        ref={pane}
        title="Draw or drag notes · Drag the end to resize · Alt-drag for velocity · Shift-click to erase"
      >
        <div className="roll-bed" style={{ width: width + KEYS }}>
          <div className="roll-rule">
            <strong>{key}</strong>
            {chords.map((c) => (
              <button
                key={c.slotId}
                style={{ width: c.durationBeats * BEAT }}
                title={c.symbol}
                onClick={() => useLabStore.getState().selectSlot(c.slotId)}
              >
                {c.symbol}
              </button>
            ))}
          </div>
          <div className="roll-keys">
            {rows.map((m) => (
              <button
                key={m}
                style={{ height: ROW }}
                data-black={[1, 3, 6, 8, 10].includes(m % 12)}
                data-tonic={m % 12 === root}
                onClick={() => audition(m)}
              >
                {Note.fromMidi(m)}
              </button>
            ))}
          </div>
          <svg
            className="roll-grid"
            width={width}
            height={height}
            data-pan={pan}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={() => {
              tap.current = null;
              drag.current = null;
              setDraft(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const id = (e.target as Element)
                .closest('[data-note]')
                ?.getAttribute('data-note');
              const note = notes.find((n) => n.id === id);
              if (note) commit(note, true);
            }}
          >
            {rows.map((m, i) => (
              <rect
                key={m}
                y={i * ROW}
                width={width}
                height={ROW - 1}
                fill={
                  m % 12 === root
                    ? '#244044'
                    : inScale(m)
                      ? '#242b31'
                      : '#171c21'
                }
              />
            ))}
            <defs>
              <pattern
                id="beat-lines"
                width={BEAT * 4}
                height={height}
                patternUnits="userSpaceOnUse"
              >
                {Array.from({ length: 4 / snap }, (_, i) => (
                  <rect
                    key={i}
                    x={i * snap * BEAT}
                    width={i === 0 ? 2 : 1}
                    height={height}
                    fill="#bfd8e9"
                    opacity={
                      i === 0 ? 0.36 : (i * snap) % 1 === 0 ? 0.19 : 0.07
                    }
                  />
                ))}
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#beat-lines)" />
            {ghost &&
              harmony.map((n) => (
                <rect
                  className="ghost"
                  key={n.id}
                  x={n.startBeat * BEAT}
                  y={(top - n.midi) * ROW + 1}
                  width={n.durationBeats * BEAT - 1}
                  height={ROW - 3}
                  rx="2"
                />
              ))}
            {visible.map((n) => (
              <g
                key={n.id}
                data-note={n.id}
                data-midi={n.midi}
                transform={`translate(${n.startBeat * BEAT} ${(top - n.midi) * ROW})`}
              >
                <rect
                  width={n.durationBeats * BEAT - 1}
                  height={ROW - 1}
                  rx={2}
                  stroke={focus === n.id ? 'white' : '#111'}
                  fill={n.voice === 'bass' ? '#fba05f' : '#77dfce'}
                  fillOpacity={0.46 + n.velocity * 0.54}
                />
                {n.durationBeats * BEAT > 32 && (
                  <text x={4} y={10}>
                    {Note.fromMidi(n.midi)}
                  </text>
                )}
                <rect
                  x={n.durationBeats * BEAT - 8}
                  width={7}
                  height={ROW - 1}
                  fill="#1113"
                  cursor="ew-resize"
                />
              </g>
            ))}
          </svg>
          <div
            className="roll-head"
            style={{ left: KEYS, top: RULER }}
            ref={head}
            hidden={!playing}
          />
        </div>
      </div>
    </section>
  );
}
