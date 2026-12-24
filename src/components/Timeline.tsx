import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useShallow } from 'zustand/react/shallow';
import { audioEngine } from '../engine/audioEngine';
import { chordNotes, melodyNotes } from '../engine/roll';
import {
  MAX_BLOCKS,
  MAX_SECTIONS,
  placeBlocks,
  type PlacedBlock,
} from '../engine/song';
import { resolveProgression } from '../engine/voiceLeading';
import {
  buildSong,
  duplicateBlock,
  makeVariation,
  moveBlock,
  placeSection,
  removeBlock,
  removeSection,
  renameSection,
  selectBlock,
  toggleBlockFill,
  toggleBlockTrack,
} from '../store/songActions';
import { useLabStore } from '../store/useLabStore';
import {
  channels,
  tracks,
  type SectionContent,
  type SongSection,
  type Track,
} from '../types/music';
import {
  AutomationHeader,
  AutomationLane,
  barBeat,
  useLane,
} from './AutomationLane';
import './timeline.css';

const percent = (n: number) => `${n * 100}%`;
const ZOOMS = [1, 1.5, 2, 3, 4];

const Clip = memo(function Clip({
  track,
  content,
  beats,
  songKey,
  voiceLeading,
}: {
  track: Track;
  content: SectionContent;
  beats: number;
  songKey: string;
  voiceLeading: boolean;
}) {
  const marks = useMemo(() => {
    if (track === 'drums') {
      const { drums } = content;
      if (!drums.enabled) return [];
      return channels.flatMap((ch, row) =>
        Array.from({ length: beats * 4 }, (_, i) => i)
          .filter((i) => drums.pattern[ch][i % drums.pattern[ch].length] !== '0')
          .map((i) => ({ x: i / 4, w: 0.16, y: 0.9 - row * 0.19 })),
      );
    }
    const chords = resolveProgression(content.slots, voiceLeading);
    const notes =
      track === 'melody'
        ? content.melody.enabled
          ? melodyNotes(chords, songKey, content.melody)
          : []
        : (
            content.customChordNotes ?? chordNotes(chords, content.bassStyle)
          ).filter(
            (n) => (n.voice ?? (n.midi < 48 ? 'bass' : 'chords')) === track,
          );
    const low = Math.min(...notes.map((n) => n.midi));
    const span = Math.max(8, Math.max(...notes.map((n) => n.midi)) - low);
    return notes.map((n) => ({
      x: n.startBeat,
      w: Math.max(0.12, n.durationBeats - 0.06),
      y: 0.88 - ((n.midi - low) / span) * 0.76,
    }));
  }, [track, content, beats, songKey, voiceLeading]);
  return (
    <svg viewBox={`0 0 ${beats} 1`} preserveAspectRatio="none" aria-hidden="true">
      {marks.map((m, i) => (
        <rect key={i} x={m.x} y={m.y} width={m.w} height={0.09} />
      ))}
    </svg>
  );
});

const hasNotes = (track: Track, content: SectionContent) =>
  (track !== 'melody' || content.melody.enabled) &&
  (track !== 'drums' || content.drums.enabled);

/** Whole beat under the playhead. A looping section leaves the cursor where it was. */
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

function LoopKeys({ total }: { total: number }) {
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

function Ruler({
  total,
  bars,
  beatAt,
}: {
  total: number;
  bars: number;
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
      const view = e.currentTarget.closest('.arrange-scroll');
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
  const every = bars > 48 ? 8 : bars > 20 ? 4 : bars > 10 ? 2 : 1;
  const now = Math.min(cursor, last);

  return (
    <>
      <div
        className="arrange-ruler"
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
        {Array.from({ length: Math.ceil(bars / every) }, (_, i) => (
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

function SectionName({ section }: { section: SongSection }) {
  const { id, name } = section;
  const [draft, setDraft] = useState<string | null>(null);
  const [known, setKnown] = useState(name);
  // Undo, redo or a loaded project wins over a half-typed name.
  if (known !== name) {
    setKnown(name);
    setDraft(null);
  }
  return (
    <input
      className="well"
      maxLength={24}
      value={draft ?? name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = draft?.trim();
        if (next && next !== name) renameSection(id, next);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

export function Timeline() {
  // The playhead lives in the same store, so subscribe only to what is drawn.
  const state = useLabStore(
    useShallow((s) => ({
      song: s.song,
      slots: s.slots,
      customChordNotes: s.customChordNotes,
      melody: s.melody,
      drums: s.drums,
      bassStyle: s.bassStyle,
      bend: s.bend,
      selectedBlockId: s.selectedBlockId,
      playMode: s.playMode,
      mix: s.mix,
      activeChannel: s.activeChannel,
      key: s.key,
      voiceLeading: s.voiceLeading,
      setActiveChannel: s.setActiveChannel,
      setMix: s.setMix,
    })),
  );
  const { song, selectedBlockId, playMode, mix, activeChannel } = state;
  const placed = useMemo(
    () => placeBlocks(state),
    // The live section is the only content outside `song`.
    [
      song,
      state.slots,
      state.customChordNotes,
      state.melody,
      state.drums,
      state.bassStyle,
      state.bend,
    ],
  );
  const total = placed.reduce((sum, b) => sum + b.beats, 0);
  const bars = Math.ceil(total / 4);
  const [zoom, setZoom] = useState(0);
  const lane = useLane(placed, total);
  const selected = placed.find((b) => b.block.id === selectedBlockId);
  const [drop, setDrop] = useState<number | null>(null);
  const [showUnused, setShowUnused] = useState(false);
  const unused = song.sections.filter(
    (s) =>
      s.id !== song.activeId && !song.blocks.some((b) => b.sectionId === s.id),
  );
  const full = song.sections.length >= MAX_SECTIONS;
  const inserter = useRef<HTMLSelectElement>(null);
  const bed = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x: number; moved: boolean } | null>(null);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      if (!document.hidden && line.current)
        line.current.style.left = percent(
          Math.min(1, audioEngine.getSongBeat() / total),
        );
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [total]);

  const beatAt = (clientX: number) => {
    const box = bed.current!.getBoundingClientRect();
    const ratio = (clientX - box.left) / box.width;
    return Math.max(0, Math.min(total, ratio * total));
  };
  const indexAt = (beat: number) => {
    const i = placed.findIndex((b) => beat < b.start + b.beats);
    return i < 0 ? placed.length - 1 : i;
  };

  const moveHead = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 6)) return;
    d.moved = true;
    setDrop(indexAt(beatAt(e.clientX)));
  };
  const endHead = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) moveBlock(d.id, indexAt(beatAt(e.clientX)));
    setDrop(null);
  };
  const headKeys = (e: KeyboardEvent, id: string, index: number) => {
    if (e.key === 'Delete' || e.key === 'Backspace') removeBlock(id);
    else if (e.altKey && e.key === 'ArrowLeft') moveBlock(id, index - 1);
    else if (e.altKey && e.key === 'ArrowRight') moveBlock(id, index + 1);
    else return;
    e.preventDefault();
  };

  const spot = (b: Pick<PlacedBlock, 'start' | 'beats'>) => ({
    left: percent(b.start / total),
    width: percent(b.beats / total),
  });
  const tone = (b: PlacedBlock) =>
    song.sections.findIndex((s) => s.id === b.section.id) % 6;

  return (
    <section className="arrange panel" aria-label="Arrangement">
      <div className="rail">
        <h2>Arrangement</h2>
        <label className="arrange-name">
          Section
          {selected && (
            <SectionName key={selected.section.id} section={selected.section} />
          )}
        </label>
        <button
          type="button"
          className="key"
          aria-pressed={!!selected?.block.fill}
          onClick={() => toggleBlockFill(selectedBlockId)}
          title="End the selected block with a drum fill"
        >
          Fill
        </button>
        <button
          type="button"
          className="key"
          disabled={song.blocks.length >= MAX_BLOCKS}
          onClick={() => duplicateBlock(selectedBlockId)}
          title="Repeat this block. Both keep sharing the same section."
        >
          Repeat
        </button>
        <button
          type="button"
          className="key"
          disabled={full}
          onClick={makeVariation}
          title={
            !full
              ? 'Turn the selected block into its own section, so you can change it alone'
              : unused.length
                ? `A song holds up to ${MAX_SECTIONS} sections. Delete an unused one to make room.`
                : `A song holds up to ${MAX_SECTIONS} sections, and all of them are in use.`
          }
        >
          Make variation
        </button>
        <button
          type="button"
          className="key"
          disabled={song.blocks.length < 2}
          onClick={() => removeBlock(selectedBlockId)}
        >
          Delete
        </button>
        <label className="arrange-add">
          <select
            ref={inserter}
            className="well"
            aria-label="Insert section after the selected block"
            value=""
            disabled={song.blocks.length >= MAX_BLOCKS}
            onChange={(e) => placeSection(e.target.value)}
          >
            <option value="" disabled>
              Insert section
            </option>
            {song.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {unused.length > 0 && (
          <button
            type="button"
            className="key"
            aria-expanded={showUnused}
            onClick={() => setShowUnused(!showUnused)}
            title="Sections that no block uses. Open the list to delete them."
          >
            Unused ({unused.length})
          </button>
        )}
        <button
          type="button"
          className="key"
          onClick={buildSong}
          title="Replace the arrangement with a full song built around the current section"
        >
          Build song
        </button>
        <div className="arrange-zoom" role="group" aria-label="Timeline zoom">
          <button
            type="button"
            className="key"
            aria-label="Zoom out"
            disabled={!zoom}
            onClick={() => setZoom(zoom - 1)}
          >
            −
          </button>
          <button
            type="button"
            className="key"
            aria-label="Zoom in"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => setZoom(zoom + 1)}
          >
            +
          </button>
        </div>
        {showUnused && unused.length > 0 && (
          <ul className="arrange-unused" aria-label="Unused sections">
            {unused.map((s) => (
              <li key={s.id}>
                {s.name}
                <button
                  type="button"
                  className="key"
                  aria-label={`Delete unused section ${s.name}`}
                  title="Delete this section. Undo brings it back."
                  onClick={(e) => {
                    const item = e.currentTarget.closest('li')!;
                    const near =
                      item.nextElementSibling ?? item.previousElementSibling;
                    (near?.querySelector('button') ?? inserter.current)?.focus();
                    removeSection(s.id);
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="arrange-body">
        <div className="arrange-heads">
          <div className="arrange-corner">
            {bars} bars
            <LoopKeys total={total} />
          </div>
          {tracks.map((track) => (
            <div
              className="track-head"
              key={track}
              data-selected={activeChannel === track}
            >
              <button
                type="button"
                className="track-name"
                onClick={() => state.setActiveChannel(track)}
              >
                {track}
              </button>
              <button
                type="button"
                className="track-ms mute"
                aria-label={`Mute ${track}`}
                aria-pressed={mix[track].muted}
                onClick={() => state.setMix(track, { muted: !mix[track].muted })}
              >
                M
              </button>
              <button
                type="button"
                className="track-ms solo"
                aria-label={`Solo ${track}`}
                aria-pressed={mix[track].solo}
                onClick={() => state.setMix(track, { solo: !mix[track].solo })}
              >
                S
              </button>
            </div>
          ))}
          <AutomationHeader lane={lane} />
        </div>

        <div className="arrange-scroll">
          <div
            className="arrange-bed"
            ref={bed}
            data-mode={playMode}
            style={{ width: percent(ZOOMS[zoom]), minWidth: bars * 13 }}
          >
            <Ruler total={total} bars={bars} beatAt={beatAt} />
            <div className="arrange-row sections">
              {placed.map((b, i) => (
                <button
                  type="button"
                  key={b.block.id}
                  className="section-head"
                  style={spot(b)}
                  data-tone={tone(b)}
                  data-drop={drop === i}
                  aria-label={`${b.section.name}, block ${i + 1}${b.block.fill ? ', Fill' : ''}`}
                  aria-pressed={b.block.id === selectedBlockId}
                  title="Drag to reorder · Alt + arrows to move · Delete to remove"
                  onClick={() => selectBlock(b.block.id)}
                  onKeyDown={(e) => headKeys(e, b.block.id, i)}
                  onPointerDown={(e) => {
                    if (e.button) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = {
                      id: b.block.id,
                      x: e.clientX,
                      moved: false,
                    };
                  }}
                  onPointerMove={moveHead}
                  onPointerUp={endHead}
                  onPointerCancel={() => {
                    drag.current = null;
                    setDrop(null);
                  }}
                >
                  {b.section.name}
                  {b.block.fill && <em>Fill</em>}
                </button>
              ))}
            </div>
            {tracks.map((track) => (
              <div className="arrange-row" key={track}>
                {placed.map((b, i) => {
                  const muted = b.block.muted.includes(track);
                  const filled = hasNotes(track, b.content);
                  const where = `${track} in ${b.section.name}, block ${i + 1}`;
                  return (
                    <div
                      key={b.block.id}
                      className="clip"
                      style={spot(b)}
                      data-tone={tone(b)}
                      data-off={muted || !filled}
                      data-selected={b.block.id === selectedBlockId}
                    >
                      <button
                        type="button"
                        className="clip-face"
                        aria-label={`Edit ${where}`}
                        onClick={() => {
                          selectBlock(b.block.id);
                          state.setActiveChannel(track);
                        }}
                      >
                        <Clip
                          track={track}
                          content={b.content}
                          beats={b.beats}
                          songKey={state.key}
                          voiceLeading={state.voiceLeading}
                        />
                      </button>
                      {filled && (
                        <button
                          type="button"
                          className="clip-power"
                          aria-label={`Play ${where}`}
                          aria-pressed={!muted}
                          title={muted ? 'Off in this block' : 'On in this block'}
                          onClick={() => toggleBlockTrack(b.block.id, track)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            <AutomationLane lane={lane} total={total} beatAt={beatAt} />
            <div className="arrange-head" ref={line} />
          </div>
        </div>
      </div>
    </section>
  );
}
