import { useState, type PropsWithChildren } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { mapDrumFile, patterns } from '../engine/drumEngine';
import { useLabStore } from '../store/useLabStore';
import { channels, type Channel } from '../types/music';
import { KnobControl } from './KnobControl';

export function DrumDeck({ children }: PropsWithChildren) {
  const drums = useLabStore((s) => s.drums);
  const names = useLabStore((s) => s.sampleNames);
  const cursor = useLabStore((s) => (s.drums.enabled ? s.playhead.drum : -1));
  const setDrums = useLabStore((s) => s.setDrums);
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
      Array.from(mapped, ([ch, file]) => audioEngine.loadSample(ch, file)),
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

  return (
    <>
      <section className="panel editor module drum-controls">
        <div className="rail">
          <h2>Rhythm</h2>
          <button
            type="button"
            className="key"
            aria-pressed={drums.enabled}
            onClick={() => setDrums({ enabled: !drums.enabled })}
          >
            Drums {drums.enabled ? 'on' : 'off'}
          </button>
        </div>
        <div className="phrase-controls">
          <div className="fields">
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
          </div>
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
              : 'Default Lo-Fi Drumkit')}
        </small>
        <div className="rail">
          {picker('Load folder', undefined, true)}
          {picker('Files')}
          <button
            type="button"
            className="key"
            onClick={() => {
              audioEngine.resetSamples();
              notify('');
            }}
          >
            Reset to Default Kit
          </button>
        </div>
      </section>
      <section className="pads">
        <div className="rail">
          {children}
          <small>Drop samples on channel names / 1/16</small>
        </div>
        <div className="sequence drums">
          {channels.map((ch) => (
            <div className="lane" key={ch}>
              {picker(ch + (names[ch] ? ' *' : ' +'), ch)}
              {Array.from(drums.pattern[ch], (bit, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={ch + ' ' + (i + 1)}
                  aria-pressed={bit === '1'}
                  data-current={cursor === i}
                  onClick={() => {
                    const row = drums.pattern[ch];
                    setDrums({
                      pattern: {
                        ...drums.pattern,
                        [ch]:
                          row.slice(0, i) +
                          (bit === '1' ? '0' : '1') +
                          row.slice(i + 1),
                      },
                    });
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
