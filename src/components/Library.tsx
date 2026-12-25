import { useMemo, useRef, useState } from 'react';
import { PRESET_GROUPS } from '../data/modernPresets';
import { ALL_SYNTH_PRESETS } from '../data/synthPresets';
import { audioEngine } from '../engine/audioEngine';
import { readUserPatches, saveUserPatch } from '../store/patchLibrary';
import {
  downloadProject,
  makeProject,
  MAX_PROJECT_SIZE,
  parseProject,
  readProjects,
  saveProject,
  type Project,
} from '../store/projects';
import { useLabStore } from '../store/useLabStore';
import './library.css';

export function InstrumentSelect({
  track,
  label,
}: {
  track: string;
  label: string;
}) {
  const patch = useLabStore((s) => s.synths[track]);
  const { track: kind } = patch;
  const users = useMemo(() => readUserPatches(kind), [kind, patch.id]);
  // Any sound can play any track, whatever it is written with.
  const factory = ALL_SYNTH_PRESETS;
  return (
    <select
      aria-label={label}
      value={patch.id}
      onChange={(e) =>
        useLabStore.getState().loadSynthPreset(track, e.target.value)
      }
    >
      {![...users, ...factory].some((p) => p.id === patch.id) && (
        <option value={patch.id}>{patch.name}</option>
      )}
      {PRESET_GROUPS.map(([group, ids]) => {
        const sounds = factory.filter((p) => ids.includes(p.id));
        return (
          sounds.length > 0 && (
            <optgroup key={group} label={group}>
              {sounds.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )
        );
      })}
      {users.length > 0 && (
        <optgroup label="User Patches">
          {users.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

export function Library({ track }: { track?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('Untitled');
  const [slots, setSlots] = useState<(Project | null)[]>([]);
  const [selected, select] = useState(0);
  const [message, notify] = useState('');
  const [overwrite, confirmOverwrite] = useState(false);
  const title = track ? 'Save patch' : 'Project library';
  const open = () => {
    notify('');
    confirmOverwrite(false);
    if (track) setName(useLabStore.getState().synths[track].name);
    else
      try {
        const items = readProjects();
        setSlots(items);
        select(Math.max(0, items.indexOf(null)));
      } catch {
        notify('Local storage unavailable. Use import or export.');
      }
    dialog.current?.showModal();
  };
  const load = (project: Project) => {
    audioEngine.stop();
    const state = useLabStore.getState();
    state.clearLiveKeys();
    state.setKeyboardRecordEnabled(false);
    state.hydrateFromSerialized(project.state);
    setName(project.name);
    window.history.replaceState({}, '', window.location.pathname);
    dialog.current?.close();
  };
  const save = (download = false) => {
    try {
      const state = useLabStore.getState();
      if (track) {
        const patch = saveUserPatch(state.synths[track], name);
        state.loadSynthPreset(track, patch.id);
        dialog.current?.close();
        return;
      }
      if (download) {
        downloadProject(state, name);
        notify('Project exported.');
      } else {
        if (slots[selected] && !overwrite) {
          confirmOverwrite(true);
          return;
        }
        const project = makeProject(state, name);
        saveProject(selected, project);
        setSlots(readProjects());
        confirmOverwrite(false);
        notify(`Saved ${project.name} in slot ${selected + 1}.`);
      }
    } catch (e) {
      notify(
        e instanceof DOMException
          ? 'Storage unavailable or full. Export the project instead.'
          : e instanceof Error
            ? e.message
            : 'Save failed.',
      );
    }
  };
  return (
    <>
      <button
        className={`key ${track ? 'save-patch' : 'save-load'}`}
        type="button"
        onClick={open}
      >
        {track ? 'Save patch' : 'Projects'}
      </button>
      <dialog
        className="library panel"
        ref={dialog}
        aria-label={title}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="rail">
          <h2>{title}</h2>
          <em>{track?.split('-')[0].toUpperCase() ?? 'LOCAL / 12'}</em>
          <button
            className="key"
            aria-label="Close library"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </div>
        <label className="library-name">
          {track ? 'Patch' : 'Project'} name
          <input
            className="well"
            maxLength={track ? 32 : 48}
            value={name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setName(e.target.value);
              confirmOverwrite(false);
            }}
          />
        </label>
        {!track && (
          <>
            <div className="slots">
              {slots.map((p, i) => (
                <button
                  key={i}
                  className="well"
                  aria-pressed={selected === i}
                  onClick={() => {
                    select(i);
                    confirmOverwrite(false);
                    notify('');
                  }}
                >
                  <em>{String(i + 1).padStart(2, '0')}</em>
                  <strong>{p?.name ?? 'Empty'}</strong>
                  <small>
                    {p ? new Date(p.savedAt).toLocaleString() : 'Available'}
                  </small>
                </button>
              ))}
            </div>
            <p>
              Includes notes, drum patterns, synth patches, FX and mix. Local
              audio files stay on this device.
            </p>
            <input
              hidden
              ref={file}
              type="file"
              accept=".json,.hlab.json"
              onChange={async (e) => {
                const item = e.target.files?.[0];
                e.target.value = '';
                if (!item) return;
                try {
                  if (item.size > MAX_PROJECT_SIZE)
                    return notify(
                      `This file is over ${MAX_PROJECT_SIZE / 1024 / 1024} MB. No changes made.`,
                    );
                  const project = parseProject(await item.text());
                  if (!project)
                    return notify(
                      'Invalid or unsupported project. No changes made.',
                    );
                  if (dialog.current?.open) load(project);
                } catch {
                  notify('Cannot open this file.');
                }
              }}
            />
          </>
        )}
        <div className="library-actions">
          <button
            className="key"
            disabled={!name.trim() || (!track && !slots.length)}
            onClick={() => save()}
          >
            {track
              ? 'Save patch'
              : overwrite
                ? 'Confirm overwrite'
                : 'Save slot'}
          </button>
          {!track && (
            <>
              <button
                className="key"
                disabled={!slots[selected]}
                onClick={() => load(slots[selected]!)}
              >
                Load slot
              </button>
              <button className="key" onClick={() => save(true)}>
                Export .hlab.json
              </button>
              <button className="key" onClick={() => file.current?.click()}>
                Import
              </button>
            </>
          )}
        </div>
        <div role="status">{message}</div>
      </dialog>
    </>
  );
}
