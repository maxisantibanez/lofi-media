import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { useShallow } from 'zustand/react/shallow';
import { audioEngine } from '../engine/audioEngine';
import type { ScheduledNote } from '../engine/roll';
import {
  clipEnd,
  compileTimeline,
  findPattern,
  patternBeats,
  patternContent,
  songBeats,
} from '../engine/song';
import {
  buildSong,
  clipsInPart,
  commitClips,
  deleteClips,
  duplicateClips,
  makeUnique,
  newClip,
  pasteClips,
  renamePattern,
  selectClips,
  setMarkers,
  splitClips,
  toggleClipFill,
  toggleClipMute,
} from '../store/songActions';
import { useLabStore } from '../store/useLabStore';
import { channels, tracks, type Clip, type Track } from '../types/music';
import {
  AutomationHeader,
  AutomationLane,
  barBeat,
  useLane,
} from './AutomationLane';
import { dragged, showEditor, useLayout } from './layout';
import { Menu, NameField, type MenuItem, type MenuState } from './Menu';
import { LoopKeys, Ruler } from './TimelineRuler';
import './timeline.css';

/** Track headers: narrower on a phone, where the lanes need the room. */
const HEADS = window.innerWidth < 680 ? 118 : 168;
const MIN_ZOOM = 1.5;
const MAX_ZOOM = 96;
const EDGE = 8;
const SNAPS = [
  [4, 'Bar'],
  [2, '1/2'],
  [1, '1/4'],
  [0.5, '1/8'],
  [0.25, '1/16'],
] as const;
const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, n));

type Mark = readonly [x: number, y: number, width: number];

const ClipNotes = memo(function ClipNotes({
  marks,
  length,
}: {
  marks: readonly Mark[];
  length: number;
}) {
  return (
    <svg viewBox={`0 0 ${length} 1`} preserveAspectRatio="none" aria-hidden="true">
      <path d={marks.map(([x, y, w]) => `M${x} ${y}h${w}v.075h${-w}z`).join('')} />
    </svg>
  );
});

function noteMarks(notes: readonly ScheduledNote[], start: number): Mark[] {
  let low = Infinity;
  let high = -Infinity;
  for (const n of notes) {
    low = Math.min(low, n.midi);
    high = Math.max(high, n.midi);
  }
  const span = Math.max(8, high - low);
  return notes.map((n) => [
    n.startBeat - start,
    0.86 - ((n.midi - low) / span) * 0.72,
    Math.max(0.12, n.durationBeats - 0.06),
  ]);
}

type Gesture =
  | {
      kind: 'move' | 'start' | 'end';
      x: number;
      scroll: number;
      clips: readonly Clip[];
      copy: boolean;
      moved: boolean;
      /** A clip that a click has just painted is kept even if it does not move. */
      fresh: boolean;
    }
  | { kind: 'select'; x: number; y: number; keep: readonly string[] };

let clipboard: readonly Clip[] = [];

export function Timeline() {
  const state = useLabStore(
    useShallow((s) => ({
      song: s.song,
      slots: s.slots,
      customChordNotes: s.customChordNotes,
      bend: s.bend,
      bassStyle: s.bassStyle,
      bassNotes: s.bassNotes,
      melody: s.melody,
      drums: s.drums,
      key: s.key,
      bpm: s.bpm,
      voiceLeading: s.voiceLeading,
      humanize: s.humanize,
      selected: s.selectedClipIds,
      playMode: s.playMode,
      mix: s.mix,
      channel: s.activeChannel,
      setChannel: s.setActiveChannel,
      setMix: s.setMix,
    })),
  );
  const { song, selected, playMode, mix, channel } = state;
  const browser = useLayout((s) => s.browser);
  const [snap, setSnap] = useState<number>(4);
  const [draft, setDraft] = useState<readonly Clip[] | null>(null);
  const [ghost, setGhost] = useState<{ track: Track; start: number; length: number; name: string } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [marker, setMarker] = useState<number | null>(null);
  const [automation, setAutomation] = useState(true);
  const [width, setWidth] = useState(900);
  const [zoom, setZoom] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const lanes = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  // The release can come before the last move has rendered.
  const latest = useRef<readonly Clip[] | null>(null);
  const preview = (clips: readonly Clip[] | null) => {
    latest.current = clips;
    setDraft(clips);
  };
  const anchor = useRef<{ beat: number; x: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const end = songBeats(song);
  const room = Math.max(120, width - HEADS);
  // Until the user zooms, the whole song fits with a little space to go on writing.
  const ppb = zoom || clamp(room / (end * 1.12 + 4), MIN_ZOOM, 40);
  const total = Math.max(Math.ceil(end / 16) * 16 + 32, Math.ceil(room / ppb / 4) * 4);
  const lane = useLane(total);

  useLayoutEffect(() => {
    const el = scroll.current!;
    setWidth(el.clientWidth);
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Zooming keeps the beat under the pointer where it is.
  useLayoutEffect(() => {
    if (!anchor.current) return;
    const { beat, x } = anchor.current;
    anchor.current = null;
    scroll.current!.scrollLeft = beat * ppb - (x - HEADS);
  }, [ppb]);
  const zoomBy = useCallback(
    (factor: number, x = HEADS + room / 2) => {
      const el = scroll.current!;
      anchor.current = { beat: (el.scrollLeft + x - HEADS) / ppb, x };
      setZoom(clamp(ppb * factor, MIN_ZOOM, MAX_ZOOM));
    },
    [ppb, room],
  );
  useEffect(() => {
    const el = scroll.current!;
    // React listens to the wheel passively, which cannot stop the browser's own zoom.
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.002), e.clientX - el.getBoundingClientRect().left);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomBy]);

  useEffect(() => {
    let frame = 0;
    let last = -1;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (document.hidden || !head.current) return;
      const x = audioEngine.getSongBeat() * ppb;
      if (x === last) return;
      head.current.style.transform = `translateX(${x}px)`;
      const el = scroll.current!;
      const view = el.clientWidth - HEADS;
      // Turn the page when the playhead runs out of it, unless the user is editing.
      if (
        useLabStore.getState().isPlaying &&
        !gesture.current &&
        last >= el.scrollLeft &&
        (x > el.scrollLeft + view - 8 || x < el.scrollLeft)
      )
        el.scrollLeft = Math.max(0, x - 24);
      last = x;
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [ppb]);

  // -------------------------------------------------------------- content

  const shown = useMemo(() => {
    if (!draft) return song.clips;
    const edited = new Map(draft.map((c) => [c.id, c]));
    return [
      ...song.clips.map((c) => edited.get(c.id) ?? c),
      ...draft.filter((c) => !song.clips.some((o) => o.id === c.id)),
    ];
  }, [song.clips, draft]);
  const marks = useMemo(() => {
    const full = useLabStore.getState();
    const audible = shown.map((c) => ({ ...c, muted: false }));
    const { ticks } = compileTimeline(
      { ...full, song: { ...song, clips: audible } },
      'song',
    );
    const notes = new Map<string, ScheduledNote[]>();
    for (const tick of ticks)
      for (const n of tick.notes) {
        const list = notes.get(n.clipId!);
        if (list) list.push(n);
        else notes.set(n.clipId!, [n]);
      }
    return new Map(
      shown.map((clip) => {
        const pattern = findPattern(song, clip.patternId);
        if (pattern.track !== 'drums')
          return [clip.id, noteMarks(notes.get(clip.id) ?? [], clip.start)];
        const rows = patternContent(full, pattern).drums.pattern;
        const out: Mark[] = [];
        channels.forEach((ch, row) => {
          for (let i = 0; i < clip.length * 4; i++) {
            const step = i + (clip.offset ?? 0) * 4;
            if (rows[ch][step % rows[ch].length] !== '0')
              out.push([i / 4, 0.84 - row * 0.18, 0.16]);
          }
        });
        return [clip.id, out];
      }),
    );
  }, [
    shown,
    song,
    state.slots,
    state.customChordNotes,
    state.bassStyle,
    state.bassNotes,
    state.melody,
    state.drums,
    state.key,
    state.voiceLeading,
  ]);
  const trackOf = (clip: Clip) => findPattern(song, clip.patternId).track;
  const brush = (track: Track) => findPattern(song, song.active[track]);

  // -------------------------------------------------------------- gestures

  const beatAt = useCallback(
    (clientX: number) => {
      const box = lanes.current!.getBoundingClientRect();
      return clamp((clientX - box.left) / ppb, 0, total);
    },
    [ppb, total],
  );
  const snapped = (beat: number) => Math.floor(beat / snap) * snap;
  /** Length for a clip painted at a beat, stopping at the next one on the track. */
  const roomAt = (track: Track, start: number, beats: number) => {
    const next = song.clips
      .filter((c) => trackOf(c) === track && c.start > start)
      .reduce((min, c) => Math.min(min, c.start), Infinity);
    return Math.min(beats, next - start);
  };
  const occupied = (track: Track, beat: number) =>
    song.clips.some(
      (c) => trackOf(c) === track && c.start <= beat && clipEnd(c) > beat,
    );

  const beginClip = (e: PointerEvent<HTMLElement>, clip: Clip) => {
    if (e.button) return;
    e.stopPropagation();
    const toggle = e.ctrlKey || e.metaKey || e.shiftKey;
    const ids = toggle
      ? selected.includes(clip.id)
        ? selected.filter((id) => id !== clip.id)
        : [...selected, clip.id]
      : selected.includes(clip.id)
        ? selected
        : [clip.id];
    selectClips(ids);
    state.setChannel(trackOf(clip));
    if (toggle && !ids.includes(clip.id)) return;
    const box = e.currentTarget.getBoundingClientRect();
    const fromEdge = e.clientX - box.left;
    const wide = box.width > EDGE * 3;
    const kind =
      wide && fromEdge < EDGE
        ? 'start'
        : wide && box.width - fromEdge < EDGE
          ? 'end'
          : 'move';
    lanes.current!.setPointerCapture(e.pointerId);
    gesture.current = {
      kind,
      x: e.clientX,
      scroll: scroll.current!.scrollLeft,
      clips: song.clips.filter((c) => ids.includes(c.id)),
      copy: e.altKey && kind === 'move',
      moved: false,
      fresh: false,
    };
  };

  const beginLane = (e: PointerEvent<HTMLElement>, track: Track) => {
    if (e.button) return;
    e.preventDefault();
    lanes.current!.setPointerCapture(e.pointerId);
    if (e.shiftKey) {
      gesture.current = {
        kind: 'select',
        x: e.clientX,
        y: e.clientY,
        keep: e.ctrlKey ? selected : [],
      };
      return;
    }
    const start = snapped(beatAt(e.clientX));
    if (occupied(track, start)) return;
    const pattern = brush(track);
    const clip = newClip(
      pattern.id,
      start,
      roomAt(track, start, patternBeats(useLabStore.getState(), pattern)),
    );
    state.setChannel(track);
    gesture.current = {
      kind: 'move',
      x: e.clientX,
      scroll: scroll.current!.scrollLeft,
      clips: [clip],
      copy: false,
      moved: false,
      fresh: true,
    };
    setGhost(null);
    preview([clip]);
  };

  const track = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g) return;
    const el = scroll.current!;
    const view = el.getBoundingClientRect();
    if (e.clientX > view.right - 24) el.scrollLeft += 14;
    else if (e.clientX < view.left + HEADS + 24) el.scrollLeft -= 14;
    if (g.kind === 'select') {
      setMarquee({
        x: Math.min(g.x, e.clientX),
        y: Math.min(g.y, e.clientY),
        w: Math.abs(e.clientX - g.x),
        h: Math.abs(e.clientY - g.y),
      });
      return;
    }
    if (!g.moved && Math.abs(e.clientX - g.x) < 4) return;
    g.moved = true;
    const delta = Math.round((e.clientX - g.x + el.scrollLeft - g.scroll) / ppb / snap) * snap;
    if (g.kind === 'move') {
      const first = Math.min(...g.clips.map((c) => c.start));
      const by = Math.max(-first, delta);
      preview(
        g.clips.map((c) => ({
          ...c,
          ...(g.copy ? { id: `copy-${c.id}` } : {}),
          start: c.start + by,
        })),
      );
      return;
    }
    const s = useLabStore.getState();
    preview(
      g.clips.map((c) => {
        if (g.kind === 'end')
          return { ...c, length: Math.max(Math.min(snap, c.length), c.length + delta) };
        const by = clamp(delta, -c.start, c.length - Math.min(snap, c.length));
        const loop = patternBeats(s, findPattern(s.song, c.patternId));
        return {
          ...c,
          start: c.start + by,
          length: c.length - by,
          offset: ((((c.offset ?? 0) + by) % loop) + loop) % loop,
        };
      }),
    );
  };

  const finish = (e: PointerEvent<HTMLElement>) => {
    if (gesture.current && gesture.current.kind !== 'select') track(e);
    const g = gesture.current;
    const drawn = latest.current;
    gesture.current = null;
    setMarquee(null);
    preview(null);
    if (!g) return;
    if (g.kind === 'select') {
      const box = {
        left: Math.min(g.x, e.clientX),
        right: Math.max(g.x, e.clientX),
        top: Math.min(g.y, e.clientY),
        bottom: Math.max(g.y, e.clientY),
      };
      const hit = [...lanes.current!.querySelectorAll<HTMLElement>('[data-clip]')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left < box.right && r.right > box.left &&
            r.top < box.bottom && r.bottom > box.top
          );
        })
        .map((el) => el.dataset.clip!);
      selectClips([...new Set([...g.keep, ...hit])]);
      return;
    }
    if (!g.moved && !g.fresh) return;
    const edited = drawn ?? g.clips;
    commitClips(
      g.copy
        ? edited.map((c) => ({ ...c, id: `clip-${crypto.randomUUID().slice(0, 8)}` }))
        : edited,
    );
    selectClips(useLabStore.getState().selectedClipIds);
  };

  // -------------------------------------------------------------- commands

  const edit = (clip: Clip) => {
    selectClips([clip.id]);
    state.setChannel(trackOf(clip), 'main');
    showEditor();
  };
  const openMenu = (e: React.MouseEvent, clip: Clip) => {
    e.preventDefault();
    e.stopPropagation();
    const ids = selected.includes(clip.id) ? selected : [clip.id];
    if (ids !== selected) selectClips(ids);
    const clips = song.clips.filter((c) => ids.includes(c.id));
    const beat = snapped(beatAt(e.clientX));
    const shared = song.clips.filter((c) => c.patternId === clip.patternId).length > 1;
    const items: (MenuItem | null)[] = [
      { label: 'Edit pattern', keys: 'Double-click', run: () => edit(clip) },
      { label: 'Rename pattern', run: () => setRenaming(clip.id) },
      {
        label: 'Make unique',
        disabled: !shared,
        run: () => makeUnique(clip.id),
      },
      null,
      { label: 'Duplicate', keys: 'Ctrl+D', run: () => duplicateClips(ids) },
      { label: 'Copy', keys: 'Ctrl+C', run: () => void (clipboard = clips) },
      {
        label: `Split at ${barBeat(beat).toLowerCase()}`,
        disabled: beat <= clip.start || beat >= clipEnd(clip),
        run: () => splitClips(ids, beat),
      },
      {
        label: clips.every((c) => c.muted) ? 'Unmute' : 'Mute',
        keys: 'M',
        run: () => toggleClipMute(ids),
      },
      ...(clips.some((c) => trackOf(c) === 'drums')
        ? [
            {
              label: clip.fill ? 'Remove the fill' : 'End with a drum fill',
              run: () => toggleClipFill(ids),
            },
          ]
        : []),
      null,
      { label: 'Delete', keys: 'Del', run: () => deleteClips(ids) },
    ];
    setMenu({ x: e.clientX, y: e.clientY, label: 'Clip', items });
  };

  const setMarkerName = (beat: number, name: string | null) => {
    setMarker(null);
    if (!name) return;
    const others = song.markers.filter((m) => m.beat !== beat);
    setMarkers([...others, { beat, name }]);
  };

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const at = document.activeElement;
      // Other panels have their own idea of Delete and of the arrows.
      if (
        e.defaultPrevented ||
        document.querySelector('dialog[open], .menu') ||
        (at && at !== document.body && !at.closest('.arrange, .browser')) ||
        at?.closest('input, select, textarea, .lane-dot, .tl-ruler')
      )
        return;
      const s = useLabStore.getState();
      const ids = s.selectedClipIds;
      const chosen = s.song.clips.filter((c) => ids.includes(c.id));
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const nudge = (by: number) => {
        if (chosen.length && Math.min(...chosen.map((c) => c.start)) + by >= 0)
          commitClips(chosen.map((c) => ({ ...c, start: c.start + by })));
      };
      if (ctrl && key === 'a') selectClips(s.song.clips.map((c) => c.id));
      else if (ctrl && key === 'v') {
        if (clipboard.length) pasteClips(clipboard, Math.floor(s.cursorBeat * 4) / 4);
      } else if (!chosen.length) return;
      else if (ctrl && key === 'd') duplicateClips(ids);
      else if (ctrl && key === 'c') clipboard = chosen;
      else if (ctrl && key === 'x') {
        clipboard = chosen;
        deleteClips(ids);
      } else if (ctrl && key === 'e') splitClips(ids, s.cursorBeat);
      else if (ctrl || e.altKey) return;
      else if (key === 'delete' || key === 'backspace') deleteClips(ids);
      else if (key === 'arrowleft') nudge(-snap);
      else if (key === 'arrowright') nudge(snap);
      else if (key === 'escape') selectClips([]);
      else if (key === 'm' && !s.keyboardPlayEnabled) toggleClipMute(ids);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [snap]);

  // -------------------------------------------------------------- view

  const clipView = (clip: Clip, name: string) => {
    const isSelected = selected.includes(clip.id) || !!draft?.some((d) => d.id === clip.id);
    return (
      <div
        key={clip.id}
        className="clip"
        data-clip={clip.id}
        data-selected={isSelected}
        data-off={!!clip.muted}
        data-open={song.active[trackOf(clip)] === clip.patternId}
        style={{ left: clip.start * ppb, width: Math.max(3, clip.length * ppb) }}
      >
        {renaming === clip.id ? (
          <NameField
            value={name}
            label="Pattern name"
            onDone={(next) => {
              setRenaming(null);
              if (next) renamePattern(clip.patternId, next);
            }}
          />
        ) : (
          <button
            type="button"
            aria-label={`${name}, ${barBeat(clip.start).toLowerCase()}, ${clip.length / 4} bars${clip.muted ? ', muted' : ''}`}
            aria-pressed={isSelected}
            title={`${name} · Drag to move, pull the edges to resize, Alt + drag to copy, double-click to edit`}
            onPointerDown={(e) => beginClip(e, clip)}
            onDoubleClick={() => edit(clip)}
            onContextMenu={(e) => openMenu(e, clip)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                edit(clip);
              }
            }}
            // Pointer selection happens on press; this one is for the keyboard.
            onClick={(e) => {
              if (!e.detail) selectClips([clip.id]);
            }}
          >
            <span>
              {name}
              {clip.fill && <i title="Ends with a fill">fill</i>}
            </span>
            <ClipNotes marks={marks.get(clip.id) ?? []} length={clip.length} />
          </button>
        )}
      </div>
    );
  };

  const hint = selected.length
    ? `${selected.length} clip${selected.length > 1 ? 's' : ''} selected · Ctrl+D duplicate · Del delete · M mute · arrows move`
    : 'Click an empty lane to add a clip · Shift + drag to select · Ctrl + wheel to zoom';

  return (
    <section className="arrange" aria-label="Arrangement">
      <div className="tl-bar">
        <button
          type="button"
          className="key"
          aria-pressed={browser}
          onClick={() => useLayout.setState({ browser: !browser })}
          title="Show or hide your patterns and the library"
        >
          Patterns
        </button>
        <span className="tl-hint" role="status">
          {hint}
        </span>
        <label>
          Snap
          <select
            className="well"
            value={snap}
            onChange={(e) => setSnap(Number(e.target.value))}
          >
            {SNAPS.map(([beats, name]) => (
              <option key={beats} value={beats}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="key"
          aria-pressed={automation}
          onClick={() => setAutomation(!automation)}
        >
          Automation
        </button>
        <button
          type="button"
          className="key"
          onClick={buildSong}
          title="Replace the arrangement with a full song built around the open patterns. Ctrl+Z brings yours back."
        >
          Build song
        </button>
        <div className="tl-zoom" role="group" aria-label="Zoom">
          <button type="button" className="key" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)}>
            −
          </button>
          <button
            type="button"
            className="key"
            title="Fit the whole song"
            onClick={() => {
              setZoom(0);
              scroll.current!.scrollLeft = 0;
            }}
          >
            Fit
          </button>
          <button type="button" className="key" aria-label="Zoom in" onClick={() => zoomBy(1.4)}>
            +
          </button>
        </div>
      </div>

      <div className="tl-scroll" ref={scroll}>
        <div
          className="tl-grid"
          data-automation={automation}
          style={
            {
              width: HEADS + total * ppb,
              '--heads': `${HEADS}px`,
              '--beat': `${ppb}px`,
              '--bar': `${ppb * 4}px`,
              // Beat lines closer than this are only noise.
              '--beat-line': ppb > 9 ? '#ffffff0d' : 'transparent',
            } as React.CSSProperties
          }
        >
          <div className="tl-corner">
            {end / 4} bars
            <LoopKeys total={total} />
          </div>
          <Ruler total={total} ppb={ppb} beatAt={beatAt} />

          <div className="tl-corner">Parts</div>
          <div
            className="tl-markers"
            title="Double-click to name a part of the song"
            onDoubleClick={(e) => {
              if (e.target === e.currentTarget)
                setMarker(Math.floor(beatAt(e.clientX) / 4) * 4);
            }}
          >
            {song.markers.map((m, i) =>
              marker === m.beat ? null : (
                <button
                  type="button"
                  key={m.beat}
                  style={{
                    left: m.beat * ppb,
                    maxWidth: ((song.markers[i + 1]?.beat ?? total) - m.beat) * ppb,
                  }}
                  title={`${m.name} · Click to select everything in it, double-click to rename`}
                  onClick={() => {
                    audioEngine.seek(m.beat);
                    selectClips(clipsInPart(m.beat));
                  }}
                  onDoubleClick={() => setMarker(m.beat)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({
                      x: e.clientX,
                      y: e.clientY,
                      label: m.name,
                      items: [
                        { label: 'Select its clips', run: () => selectClips(clipsInPart(m.beat)) },
                        {
                          label: 'Loop this part',
                          run: () => {
                            const next = song.markers.find((o) => o.beat > m.beat)?.beat ?? end;
                            if (next > m.beat)
                              useLabStore.setState({
                                loop: { enabled: true, start: m.beat, end: next },
                              });
                          },
                        },
                        { label: 'Rename', run: () => setMarker(m.beat) },
                        null,
                        {
                          label: 'Remove the name',
                          run: () => setMarkers(song.markers.filter((o) => o !== m)),
                        },
                      ],
                    });
                  }}
                >
                  {m.name}
                </button>
              ),
            )}
            {marker !== null && (
              <div className="marker-edit" style={{ left: marker * ppb }}>
                <NameField
                  value={song.markers.find((m) => m.beat === marker)?.name ?? ''}
                  label="Part name"
                  onDone={(name) => setMarkerName(marker, name)}
                />
              </div>
            )}
          </div>

          <div className="tl-heads">
            {tracks.map((id) => (
              <div className="track-head" key={id} data-track={id} data-selected={channel === id}>
                <button
                  type="button"
                  className="track-name"
                  onClick={() => state.setChannel(id)}
                  onDoubleClick={showEditor}
                >
                  {id}
                  <small title="The pattern a click on the lane adds">{brush(id).name}</small>
                </button>
                <button
                  type="button"
                  className="track-ms mute"
                  aria-label={`Mute ${id}`}
                  aria-pressed={mix[id].muted}
                  onClick={() => state.setMix(id, { muted: !mix[id].muted })}
                >
                  M
                </button>
                <button
                  type="button"
                  className="track-ms solo"
                  aria-label={`Solo ${id}`}
                  aria-pressed={mix[id].solo}
                  onClick={() => state.setMix(id, { solo: !mix[id].solo })}
                >
                  S
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  aria-label={`${id} volume`}
                  title={`Volume ${Math.round(mix[id].volume * 100)}%`}
                  value={mix[id].volume}
                  onChange={(e) => state.setMix(id, { volume: e.target.valueAsNumber })}
                />
              </div>
            ))}
          </div>
          <div
            className="tl-lanes"
            ref={lanes}
            data-mode={playMode}
            onPointerMove={track}
            onPointerUp={finish}
            onPointerCancel={() => {
              gesture.current = null;
              preview(null);
              setMarquee(null);
            }}
          >
            {tracks.map((id) => (
              <div
                className="tl-lane"
                key={id}
                data-track={id}
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) beginLane(e, id);
                }}
                onPointerMove={(e) => {
                  if (gesture.current) return;
                  const start = snapped(beatAt(e.clientX));
                  if (e.target !== e.currentTarget || e.shiftKey || occupied(id, start))
                    return setGhost(null);
                  if (ghost?.track === id && ghost.start === start) return;
                  const pattern = brush(id);
                  setGhost({
                    track: id,
                    start,
                    length: roomAt(id, start, patternBeats(useLabStore.getState(), pattern)),
                    name: pattern.name,
                  });
                }}
                onPointerLeave={() => setGhost(null)}
                onDragOver={(e) => {
                  const item = dragged.item;
                  if (item?.track !== id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  const start = snapped(beatAt(e.clientX));
                  if (ghost?.track !== id || ghost.start !== start)
                    setGhost({ track: id, start, length: item.beats, name: '' });
                }}
                onDragLeave={() => setGhost(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const start = snapped(beatAt(e.clientX));
                  const patternId = dragged.item?.track === id && dragged.item.pattern();
                  dragged.item = null;
                  setGhost(null);
                  if (!patternId) return;
                  const clip = newClip(patternId, start);
                  commitClips([clip]);
                  selectClips([clip.id]);
                  state.setChannel(id);
                }}
              >
                {ghost?.track === id && (
                  <div
                    className="clip-ghost"
                    style={{ left: ghost.start * ppb, width: ghost.length * ppb }}
                  >
                    {ghost.name && `+ ${ghost.name}`}
                  </div>
                )}
                {shown
                  .filter((c) => trackOf(c) === id)
                  .map((c) => clipView(c, findPattern(song, c.patternId).name))}
              </div>
            ))}
          </div>

          {automation && (
            <>
              <AutomationHeader lane={lane} />
              <AutomationLane lane={lane} total={total} beatAt={beatAt} />
            </>
          )}
          <div className="tl-song-end" style={{ left: HEADS + end * ppb }} />
          <div className="tl-head" ref={head} />
        </div>
      </div>
      {marquee && (
        <div
          className="tl-marquee"
          style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
        />
      )}
      {menu && <Menu menu={menu} onClose={closeMenu} />}
    </section>
  );
}
