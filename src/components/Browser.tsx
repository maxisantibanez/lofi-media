import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { mainTrack, findPattern, patternBeats, patternContent } from '../engine/song';
import {
  addPattern,
  deletePattern,
  duplicatePattern,
  openPattern,
  placePattern,
  renamePattern,
} from '../store/songActions';
import { channelKind, trackFor, useLabStore } from '../store/useLabStore';
import { tracks, type LiveContent, type Track } from '../types/music';
import { addEmptyPattern, ideasFor } from './patternIdeas';
import { dragged, showEditor } from './layout';
import { pickInstrument } from './InstrumentPicker';
import { Menu, NameField, type MenuState } from './Menu';

const stamp = (e: React.DragEvent, item: NonNullable<typeof dragged.item>) => {
  dragged.item = item;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('text/plain', item.track);
};
const drop = () => {
  dragged.item = null;
};
const bars = (beats: number) =>
  beats % 4 ? `${beats} beats` : `${beats / 4} bar${beats === 4 ? '' : 's'}`;

const SHELVES: Record<Track, string> = {
  chords: 'Chords',
  bass: 'Bass',
  melody: 'Notes',
  drums: 'Drums',
};

const Plus = () => (
  <svg viewBox="0 0 12 12" width="11" aria-hidden="true">
    <path d="M6 1v10M1 6h10" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

function Patterns({ track }: { track: Track }) {
  const song = useLabStore((s) => s.song);
  const channel = useLabStore((s) => channelKind(s.song, s.activeChannel));
  // Lengths change with the live content, which is not part of the song.
  const lengths = useLabStore((s) =>
    s.song.patterns.map((p) => (p.track === track ? patternBeats(s, p) : 0)).join(),
  ).split(',');
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renaming, setRenaming] = useState('');
  const own = song.patterns.filter((p) => p.track === track);
  const edit = (id: string) => {
    openPattern(id);
    const s = useLabStore.getState();
    s.setActiveChannel(trackFor(s, track));
  };
  const create = () => {
    if (!addEmptyPattern(track)) return;
    const s = useLabStore.getState();
    s.setActiveChannel(trackFor(s, track), 'main');
    showEditor();
  };
  return (
    <section className="shelf" data-track={track} aria-label={`${track} patterns`}>
      <header>
        <h3>{SHELVES[track]}</h3>
        <button
          type="button"
          aria-label={`New ${track} pattern`}
          title="New empty pattern"
          onClick={create}
        >
          <Plus /> New
        </button>
      </header>
      {own.map((p) => {
        const open = song.active[track] === p.id;
        const uses = song.clips.filter((c) => c.patternId === p.id).length;
        const beats = Number(lengths[song.patterns.indexOf(p)]);
        if (renaming === p.id)
          return (
            <NameField
              key={p.id}
              value={p.name}
              label="Pattern name"
              onDone={(name) => {
                setRenaming('');
                if (name) renamePattern(p.id, name);
              }}
            />
          );
        const options = (x: number, y: number) =>
          setMenu({
            x,
            y,
            label: p.name,
            items: [
              {
                label: 'Edit',
                run: () => {
                  edit(p.id);
                  showEditor();
                },
              },
              { label: 'Add to the song', run: () => placePattern(p.id) },
              { label: 'Rename', run: () => setRenaming(p.id) },
              { label: 'Duplicate', run: () => void duplicatePattern(p.id) },
              null,
              {
                label: uses ? `Delete with its ${uses} clip${uses > 1 ? 's' : ''}` : 'Delete',
                disabled: own.length < 2,
                run: () => deletePattern(p.id),
              },
            ],
          });
        return (
          <div
            className="shelf-item"
            key={p.id}
            draggable
            data-open={open && channel === track}
            data-brush={open}
            onDragStart={(e) =>
              stamp(e, { track, beats, pattern: () => p.id })
            }
            onDragEnd={drop}
            onContextMenu={(e) => {
              e.preventDefault();
              options(e.clientX, e.clientY);
            }}
          >
            <button
              type="button"
              className="shelf-name"
              aria-pressed={open}
              title="Click to edit · Drag onto the timeline · Right-click for more"
              onClick={() => edit(p.id)}
              onDoubleClick={() => {
                edit(p.id);
                showEditor();
              }}
            >
              {p.name}
              <small>
                {bars(beats)}
                {uses ? ` · ×${uses}` : ' · unused'}
              </small>
            </button>
            <button
              type="button"
              className="shelf-add"
              aria-label={`Add ${p.name} to the song`}
              title="Add to the song at the playhead"
              onClick={() => placePattern(p.id)}
            >
              <Plus />
            </button>
          </div>
        );
      })}
      {menu && <Menu menu={menu} onClose={() => setMenu(null)} />}
    </section>
  );
}

function Ideas({ track }: { track: Track }) {
  const key = useLabStore((s) => s.key);
  return (
    <section className="shelf" data-track={track} aria-label={`${track} ideas`}>
      <header>
        <h3>{SHELVES[track]}</h3>
      </header>
      {ideasFor(track, key).map((idea) => {
        const make = () => {
          const content = idea.content();
          // Adding the same idea twice repeats its pattern instead of piling up copies.
          const s = useLabStore.getState();
          const same = s.song.patterns.find(
            (p) =>
              p.track === track &&
              p.name === idea.name &&
              Object.entries(content).every(
                ([k, v]) =>
                  JSON.stringify(patternContent(s, p)[k as keyof LiveContent] ?? null) ===
                  JSON.stringify(v ?? null),
              ),
          );
          return same?.id ?? addPattern(track, idea.name, content);
        };
        const beats = () => {
          const s = useLabStore.getState();
          const content = { ...s, ...idea.content() };
          return track === 'drums'
            ? content.drums.pattern.KICK.length / 4
            : content.slots.reduce((n, slot) => n + slot.beats, 0);
        };
        return (
          <div
            className="shelf-item"
            key={idea.name}
            draggable
            onDragStart={(e) => stamp(e, { track, beats: beats(), pattern: make })}
            onDragEnd={drop}
          >
            <button
              type="button"
              className="shelf-name"
              title="Click to add it to the song · Drag it where you want it"
              onClick={() => {
                const id = make();
                if (id) placePattern(id);
              }}
            >
              {idea.name}
              <small>{idea.detail}</small>
            </button>
            <span className="shelf-add" aria-hidden="true">
              <Plus />
            </span>
          </div>
        );
      })}
    </section>
  );
}

export function Browser() {
  const [tab, setTab] = useState<'patterns' | 'ideas'>('patterns');
  const kinds = useLabStore(
    useShallow((s) => tracks.filter((kind) => mainTrack(s.song, kind))),
  );
  return (
    <aside className="browser" aria-label="Patterns">
      <div className="browser-tabs" role="group" aria-label="Browser">
        <button
          type="button"
          aria-pressed={tab === 'patterns'}
          onClick={() => setTab('patterns')}
        >
          My patterns
        </button>
        <button
          type="button"
          aria-pressed={tab === 'ideas'}
          onClick={() => setTab('ideas')}
        >
          Library
        </button>
      </div>
      <div className="browser-list">
        {!kinds.length && (
          <div className="browser-empty">
            The patterns you write appear here, by instrument.
            <button type="button" className="key" onClick={() => pickInstrument()}>
              Add instrument
            </button>
          </div>
        )}
        {kinds.map((track) =>
          tab === 'patterns' ? (
            <Patterns key={track} track={track} />
          ) : (
            <Ideas key={track} track={track} />
          ),
        )}
      </div>
    </aside>
  );
}

/** Name of the pattern that the editor of a track works on. */
export const useOpenName = (track: Track) =>
  useLabStore((s) => findPattern(s.song, s.song.active[track]).name);
