import {
  useLayoutEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { audioEngine } from '../engine/audioEngine';
import { mapDrumFile, patterns } from '../engine/drumEngine';
import { DRUM_KITS, getDrumKit } from '../engine/drumKits';
import { findTrack } from '../engine/song';
import { useLabStore } from '../store/useLabStore';
import { channels, type Channel } from '../types/music';
import { KnobControl } from './KnobControl';
import { useTrack } from './useTrack';

const LEVELS: Record<string, { name: string; next: string }> = {
  0: { name: 'off', next: '1' },
  1: { name: 'hit', next: '3' },
  2: { name: 'ghost', next: '0' },
  3: { name: 'accent', next: '2' },
};

const drumCursor = () => {
  const { drums, playhead } = useLabStore.getState();
  return playhead.drum >= 0
    ? playhead.drum % drums.pattern.KICK.length
    : -1;
};

/** Marks the playing step in the DOM, so a sixteenth never renders the deck. */
function useDrumCursor(bar: number, bars: number) {
  const pads = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    let shown: number | undefined;
    const paint = () => {
      const cursor = drumCursor();
      if (cursor === shown) return;
      shown = cursor;
      const mark = (name: 'step' | 'bar', flag: string, value: number) =>
        pads.current
          ?.querySelectorAll<HTMLElement>(`[data-${name}]`)
          .forEach((el) => {
            const next = String(Number(el.dataset[name]) === value);
            if (el.dataset[flag] !== next) el.dataset[flag] = next;
          });
      mark('step', 'current', cursor);
      mark('bar', 'playing', cursor < 0 ? -1 : Math.floor(cursor / 16));
    };
    paint();
    return useLabStore.subscribe(paint);
  }, [bar, bars]);
  return pads;
}

export function DrumDeck({ children }: PropsWithChildren) {
  const drums = useLabStore((s) => s.drums);
  const track = useTrack('drums');
  const samples = useLabStore((s) => s.sampleNames);
  const names = Object.fromEntries(
    channels.map((ch) => [ch, samples[`${track}:${ch}`]]),
  ) as Partial<Record<Channel, string>>;
  const setDrums = useLabStore((s) => s.setDrums);
  const drumKit = useLabStore((s) => findTrack(s.song, track)?.kit ?? s.drumKit);
  const setDrumKit = useLabStore((s) => s.setDrumKit);
  const [page, setPage] = useState(0);
  const bars = drums.pattern.KICK.length / 16;
  const bar = Math.min(page, bars - 1);
  const pads = useDrumCursor(bar, bars);
  const [message, notify] = useState('');
  const preset = Object.keys(patterns).find((name) =>
    channels.every((ch) => patterns[name][ch] === drums.pattern[ch]),
  );
  const load = async (files: FileList, channel?: Channel) => {
    const mapped = new Map<Channel, File>();
    for (const file of files) {
      const ch = channel ?? mapDrumFile(file.name);
      if (ch && !mapped.has(ch) && /\.(wav|mp3|ogg)$/i.test(file.name))
        mapped.set(ch, file);
    }
    if (!mapped.size) return notify('No matching WAV, MP3 or OGG');
    notify('Decoding...');
    const results = await Promise.allSettled(
      Array.from(mapped, ([ch, file]) => audioEngine.loadSample(ch, file, track)),
    );
    notify(
      results.some((r) => r.status === 'rejected')
        ? 'Could not decode all samples'
        : '',
    );
  };
  const picker = (title: string, channel?: Channel, folder = false) => (
    <label
      className="key sample"
      title={channel ? (names[channel] ?? 'Load ' + channel) : title}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void load(e.dataTransfer.files, channel);
      }}
    >
      <input
        type="file"
        aria-label={channel ? 'Load ' + channel : title}
        multiple={!channel}
        accept=".wav,.mp3,.ogg"
        {...(folder ? { webkitdirectory: '' } : {})}
        onChange={(e) => {
          if (e.target.files?.length) void load(e.target.files, channel);
          e.target.value = '';
        }}
      />
      {title}
    </label>
  );

  const resize = (change: (row: string) => string) =>
    setDrums({
      pattern: Object.fromEntries(
        channels.map((ch) => [ch, change(drums.pattern[ch])]),
      ) as typeof drums.pattern,
    });

  return (
    <>
      <section className="panel editor module drum-controls">
        <div className="rail">
          <h2>Rhythm</h2>
        </div>
        <div className="phrase-controls">
          <div className="fields">
            <label title="One kit for the whole track">
              Kit
              <select
                value={drumKit}
                onChange={(e) => {
                  // Loaded files would hide the sounds of the chosen kit.
                  audioEngine.resetSamples(track);
                  setDrumKit(e.target.value, track);
                  notify('');
                }}
              >
                {[...new Set(DRUM_KITS.map((k) => k.group))].map((group) => (
                  <optgroup key={group} label={group}>
                    {DRUM_KITS.filter((k) => k.group === group).map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label>
              Pattern
              <select
                value={preset ?? ''}
                onChange={(e) =>
                  setDrums({ pattern: patterns[e.target.value] })
                }
              >
                {!preset && (
                  <option value="" disabled>
                    Custom
                  </option>
                )}
                {Object.keys(patterns).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Auto fill
              <select
                value={drums.fillEvery ?? 0}
                onChange={(e) =>
                  setDrums({ fillEvery: Number(e.target.value) })
                }
              >
                <option value={0}>Off</option>
                <option value={2}>Every 2 bars</option>
                <option value={4}>Every 4 bars</option>
                <option value={8}>Every 8 bars</option>
              </select>
            </label>
          </div>
          <KnobControl
            label="Variation"
            size={75}
            min={0}
            max={1}
            step={0.01}
            value={drums.variation ?? 0}
            defaultValue={0.35}
            formatValue={(v) => Math.round(v * 100) + '%'}
            onChange={(variation) => setDrums({ variation })}
          />
          <KnobControl
            label="Swing"
            size={75}
            min={0}
            max={0.5}
            step={0.01}
            value={drums.drumSwing}
            defaultValue={0.18}
            formatValue={(v) => Math.round(v * 100) + '%'}
            onChange={(drumSwing) => setDrums({ drumSwing })}
          />
          <KnobControl
            label="Layback"
            size={75}
            min={0}
            max={30}
            step={1}
            value={drums.snareLaybackMs}
            defaultValue={12}
            formatValue={(v) => v + 'ms'}
            onChange={(snareLaybackMs) => setDrums({ snareLaybackMs })}
          />
        </div>
        <small role="status">
          {message ||
            (Object.keys(names).length
              ? 'Custom samples / local only'
              : `${getDrumKit(drumKit).name} kit`)}
        </small>
        <div className="rail">
          {picker('Load folder', undefined, true)}
          {picker('Files')}
          <button
            type="button"
            className="key"
            onClick={() => {
              audioEngine.resetSamples(track);
              notify('');
            }}
          >
            Clear my samples
          </button>
        </div>
      </section>
      <section className="pads" ref={pads}>
        <div className="rail">
          {children}
          <small>Click a step for hit, accent, ghost, off</small>
          <div className="bar-pages" role="group" aria-label="Pattern bar">
            {Array.from({ length: bars }, (_, i) => (
              <button
                type="button"
                className="key"
                key={i}
                aria-label={`Bar ${i + 1}`}
                aria-pressed={bar === i}
                data-bar={i}
                onClick={() => setPage(i)}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="key"
            disabled={bars >= 4}
            onClick={() => {
              resize((row) => row + row);
              setPage(bars);
            }}
            title="Double the pattern, so the copy can be changed on its own"
          >
            Double
          </button>
          <button
            type="button"
            className="key"
            disabled={bars < 2}
            onClick={() => resize((row) => row.slice(0, row.length / 2))}
          >
            Halve
          </button>
        </div>
        <div className="sequence drums">
          {channels.map((ch) => (
            <div className="lane" key={ch}>
              {picker(ch + (names[ch] ? ' *' : ' +'), ch)}
              {Array.from({ length: 16 }, (_, column) => {
                const i = bar * 16 + column;
                const row = drums.pattern[ch];
                const level = row[i];
                return (
                  <button
                    key={column}
                    type="button"
                    aria-label={`${ch} ${i + 1}, ${LEVELS[level].name}`}
                    aria-pressed={level !== '0'}
                    data-level={level}
                    data-step={i}
                    onClick={() =>
                      setDrums({
                        pattern: {
                          ...drums.pattern,
                          [ch]:
                            row.slice(0, i) +
                            LEVELS[level].next +
                            row.slice(i + 1),
                        },
                      })
                    }
                  />
                );
              })}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
