import { useRef, useState } from 'react';
import { defaults, moods, rhythms } from '../engine/chordGenerator';
import { useLabStore } from '../store/useLabStore';

export function Generator() {
  const [settings, set] = useState(defaults);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useLabStore((s) => s.key);
  const custom = useLabStore((s) => !!s.customChordNotes);
  return (
    <>
      <button
        className="key generate"
        onClick={() => dialog.current?.showModal()}
      >
        Generate
      </button>
      <dialog
        ref={dialog}
        className="generator panel"
        aria-label="Progression generator"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            try {
              useLabStore.getState().generate(settings);
              setError('');
              dialog.current?.close();
            } catch (err) {
              setError(String(err));
            }
          }}
        >
          <div className="rail">
            <h2>
              Progression <em>{key}</em>
            </h2>
            <button
              type="button"
              className="key"
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </div>
          {(['mood', 'complexity', 'rhythm', 'bars'] as const).map((field) => (
            <label key={field}>
              {field}
              <select
                className="well"
                value={settings[field]}
                onChange={(e) =>
                  set({
                    ...settings,
                    [field]:
                      field === 'bars'
                        ? Number(e.target.value)
                        : e.target.value,
                  })
                }
              >
                {{
                  mood: moods,
                  rhythm: rhythms,
                  complexity: ['chill', 'lush', 'jazz-rich'],
                  bars: [4, 8, 12, 16],
                }[field].map((option) => (
                  <option key={option} value={option}>
                    {String(option).replaceAll('-', ' ')}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {(['slashBassAmount', 'harmonicTension'] as const).map((field) => (
            <label key={field}>
              {field === 'slashBassAmount' ? 'Slash bass' : 'Tension'} ·{' '}
              {Math.round(settings[field] * 100)}%
              <input
                type="range"
                min="0"
                max="1"
                step=".01"
                value={settings[field]}
                onChange={(e) =>
                  set({ ...settings, [field]: e.target.valueAsNumber })
                }
              />
            </label>
          ))}
          <label>
            Seed
            <input
              className="well"
              type="number"
              min={0}
              max={4294967295}
              required
              value={settings.seed}
              onChange={(e) =>
                set({ ...settings, seed: Number(e.target.value) })
              }
            />
          </label>
          <button
            type="button"
            className="key"
            onClick={() =>
              set({ ...settings, seed: (settings.seed + 1) >>> 0 })
            }
          >
            Next seed
          </button>
          {custom && (
            <p>Generating replaces manual chord notes with the new pads.</p>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="key generate">Generate progression</button>
        </form>
      </dialog>
    </>
  );
}
