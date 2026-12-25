import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { PRESET_GROUPS } from '../data/modernPresets';
import { ALL_SYNTH_PRESETS } from '../data/synthPresets';
import { audioEngine } from '../engine/audioEngine';
import { DRUM_KITS, getDrumKit } from '../engine/drumKits';
import { MAX_TRACKS, findTrack, tracksOf } from '../engine/song';
import { addTrack, changeInstrument } from '../store/songActions';
import { findSound, useLabStore } from '../store/useLabStore';
import type { Track } from '../types/music';
import { showEditor } from './layout';
import { emptyPattern } from './patternIdeas';
import './instrumentPicker.css';

interface Picker {
  readonly open: boolean;
  /** Track whose instrument is changed; without it, the choice gets a new track. */
  readonly track?: string;
}
const usePicker = create<Picker>(() => ({ open: false }));
export const pickInstrument = (track?: string) =>
  usePicker.setState({ open: true, track }, true);
const close = () => usePicker.setState({ open: false }, true);

const DRUMS = 'Drum machines';
interface Instrument {
  readonly id: string;
  readonly name: string;
  readonly group: string;
}
const INSTRUMENTS: readonly Instrument[] = [
  ...PRESET_GROUPS.flatMap(([group, ids]) =>
    ALL_SYNTH_PRESETS.filter((p) => ids.includes(p.id)).map(({ id, name }) => ({
      id,
      name,
      group,
    })),
  ),
  ...DRUM_KITS.map(({ id, name }) => ({ id, name, group: DRUMS })),
];

type Role = Exclude<Track, 'drums'>;
const ROLES: readonly { kind: Role; label: string; hint: string }[] = [
  { kind: 'melody', label: 'Piano roll', hint: 'Draw any notes, one by one or in chords' },
  { kind: 'chords', label: 'Chord pads', hint: 'Pick chords by name; it plays them for you' },
  { kind: 'bass', label: 'Bass line', hint: 'Low notes, drawn or following the chords' },
];

/** A kit is heard straight from its files, without loading it on a track. */
function previewKit(id: string) {
  const { urls } = getDrumKit(id);
  (['KICK', 'CH', 'SNARE', 'OH'] as const).forEach((channel, i) =>
    window.setTimeout(() => {
      const audio = new Audio(urls[channel]);
      audio.volume = 0.6;
      void audio.play().catch(() => {});
    }, i * 260),
  );
}

export function InstrumentPicker() {
  const { open, track: replaced } = usePicker();
  const target = useLabStore((s) =>
    replaced ? findTrack(s.song, replaced) : undefined,
  );
  const count = useLabStore((s) => tracksOf(s.song).length);
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  /** Null writes basses as bass lines and the rest on the piano roll. */
  const [role, setRole] = useState<Role | null>(null);
  useEffect(() => {
    if (!open) return dialog.current?.close?.();
    setSearch('');
    setGroup(null);
    dialog.current?.showModal?.();
  }, [open]);
  if (!open) return null;

  const roleOf = (item: Instrument): Role =>
    role ?? (item.group === 'Synth bass' ? 'bass' : 'melody');
  const offered = INSTRUMENTS.filter(
    (item) => !target || (item.group === DRUMS) === (target.kind === 'drums'),
  );
  const groups = [...new Set(offered.map((item) => item.group))];
  const words = search.trim().toLowerCase();
  const shown = offered.filter(
    (item) =>
      (!group || item.group === group) &&
      `${item.name} ${item.group}`.toLowerCase().includes(words),
  );
  const full = !target && count >= MAX_TRACKS;

  const listen = (item: Instrument) =>
    item.group === DRUMS
      ? previewKit(item.id)
      : void audioEngine.previewSound(
          findSound(item.id, target && target.kind !== 'drums' ? target.kind : roleOf(item)),
        );
  const choose = (item: Instrument) => {
    if (target) changeInstrument(target.id, item.name, item.id);
    else {
      const kind = item.group === DRUMS ? 'drums' : roleOf(item);
      addTrack({
        kind,
        name: item.name,
        sound: item.id,
        // Chords start on the open progression, to layer it with another sound.
        pattern:
          kind === 'chords'
            ? undefined
            : { ...emptyPattern(kind), name: item.name },
      });
      showEditor();
    }
    close();
  };

  return (
    <dialog
      className="instruments panel"
      ref={dialog}
      aria-label={target ? `Change ${target.name}` : 'Add an instrument'}
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <header>
        <h2>{target ? `Replace ${target.name}` : 'Add an instrument'}</h2>
        <input
          type="search"
          className="well"
          placeholder="Search"
          aria-label="Search instruments"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button type="button" className="key" onClick={close}>
          Close
        </button>
      </header>
      {!target && (
        <div className="picker-role" role="group" aria-label="How you write it">
          <span>Write it with</span>
          {ROLES.map(({ kind, label, hint }) => (
            <button
              type="button"
              className="key"
              key={kind}
              title={hint}
              aria-pressed={role === kind}
              onClick={() => setRole(role === kind ? null : kind)}
            >
              {label}
            </button>
          ))}
          <small>
            {ROLES.find((r) => r.kind === role)?.hint ??
              'Piano roll, or a bass line for the basses, unless you choose one'}
          </small>
        </div>
      )}
      <div className="picker-body">
        <nav aria-label="Instrument types">
          {[null, ...groups].map((name) => (
            <button
              type="button"
              key={name ?? 'all'}
              aria-pressed={group === name}
              onClick={() => setGroup(name)}
            >
              {name ?? 'All'}
            </button>
          ))}
        </nav>
        <ul>
          {shown.map((item) => (
            <li key={`${item.group}:${item.id}`} data-group={item.group}>
              <button
                type="button"
                className="picker-add"
                disabled={full}
                onClick={() => choose(item)}
              >
                {item.name}
                <small>{item.group}</small>
              </button>
              <button
                type="button"
                className="picker-listen"
                aria-label={`Listen to ${item.name}`}
                title="Listen"
                onClick={() => listen(item)}
              >
                <svg viewBox="0 0 12 12" width="12" fill="currentColor" aria-hidden="true">
                  <path d="M2 1l9 5-9 5z" />
                </svg>
              </button>
            </li>
          ))}
          {!shown.length && <li className="picker-none">Nothing matches “{search}”.</li>}
        </ul>
      </div>
      {full && <p>A project holds up to {MAX_TRACKS} tracks. Delete one first.</p>}
    </dialog>
  );
}

/** Name of what a track plays, which opens the instruments to change it. */
export function TrackInstrument({ track }: { track: string }) {
  const name = useLabStore((s) => {
    const info = findTrack(s.song, track);
    return info?.kind === 'drums'
      ? `${getDrumKit(info.kit ?? s.drumKit).name} kit`
      : s.synths[track]?.name;
  });
  return (
    <button
      type="button"
      className="track-instrument"
      title="Change the instrument"
      onClick={() => pickInstrument(track)}
    >
      {name}
    </button>
  );
}
