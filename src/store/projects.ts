import type { SerializedLabState } from '../types/music';
import { matchesNormalized } from './patchLibrary';
import {
  MAX_NOTES,
  extractSerializableState,
  readLabState,
} from './useLabStore';

/**
 * Bytes of a project file. Sixteen sections with two full piano rolls hold 131072 notes
 * of about 150 bytes each (19 MB); the rest is room for sounds and automation.
 */
export const MAX_PROJECT_SIZE = 32 * 1024 * 1024;
export const SLOT_COUNT = 12;
export interface Project {
  version: 1;
  name: string;
  savedAt: string;
  state: SerializedLabState;
}

export function parseProject(text: string): Project | null {
  try {
    if (
      text.length > MAX_PROJECT_SIZE ||
      new TextEncoder().encode(text).length > MAX_PROJECT_SIZE
    )
      return null;
    const file = JSON.parse(text);
    if (!file || typeof file !== 'object' || Array.isArray(file)) return null;
    // Pre-library snapshots used the unwrapped state and may lack newer buses.
    if (!Object.hasOwn(file, 'version')) {
      const state = readLabState(file);
      return state
        ? {
            version: 1,
            name: 'Imported session',
            savedAt: new Date().toISOString(),
            state,
          }
        : null;
    }
    if (
      file.version !== 1 ||
      typeof file.name !== 'string' ||
      !file.name.trim() ||
      file.name.length > 48 ||
      typeof file.savedAt !== 'string' ||
      !Number.isFinite(Date.parse(file.savedAt))
    )
      return null;
    const state = readLabState(file.state);
    if (!state || !matchesNormalized(
        {
          customChordNotes: null,
          bassStyle: state?.bassStyle,
          bend: state?.bend,
          drumKit: state?.drumKit,
          bassNotes: null,
          ...file.state,
          // Older songs are rebuilt as clips, so there is nothing left to compare them with.
          ...(Array.isArray(file.state.song?.clips)
            ? {}
            : {
                song: state.song,
                bassNotes: state.bassNotes,
                customChordNotes: state.customChordNotes,
                melody: state.melody,
                drums: state.drums,
              }),
        },
        state,
      )) return null;
    return { version: 1, name: file.name, savedAt: file.savedAt, state };
  } catch {
    return null;
  }
}

/** The exact bytes of a project file, or an error when no import would accept them. */
export function encodeProject(project: Project) {
  const bytes = new TextEncoder().encode(JSON.stringify(project));
  if (bytes.length > MAX_PROJECT_SIZE)
    throw new Error(
      `Project too large to save: over ${MAX_PROJECT_SIZE / 1024 / 1024} MB. Remove some notes or automation.`,
    );
  return bytes;
}

export function downloadProject(state: SerializedLabState, name: string) {
  const project = makeProject(state, name);
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(
    new Blob([encodeProject(project)], { type: 'application/json' }),
  );
  anchor.download = `${project.name}.hlab.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

export function makeProject(state: SerializedLabState, name: string): Project {
  const contents = [state, ...state.song.patterns.map((p) => p.content)];
  if (
    contents.some(
      (c) =>
        (c?.melody?.notes?.length ?? 0) > MAX_NOTES ||
        (c?.bassNotes?.length ?? 0) > MAX_NOTES ||
        (c?.customChordNotes?.length ?? 0) > MAX_NOTES,
    )
  )
    throw new Error(
      `A piano roll has more than ${MAX_NOTES} notes. Remove some before saving.`,
    );
  const draft: Project = {
    version: 1,
    name: name.trim(),
    savedAt: new Date().toISOString(),
    state: extractSerializableState(state),
  };
  const project = parseProject(new TextDecoder().decode(encodeProject(draft)));
  if (!project)
    throw new Error('Check the session name and settings before saving.');
  return project;
}

function slotKey(slot: number) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT)
    throw new Error('Invalid slot.');
  return `hlab.project.v1.${slot}`;
}
export function saveProject(slot: number, project: Project) {
  localStorage.setItem(slotKey(slot), JSON.stringify(project));
}
export function readProjects() {
  return Array.from({ length: SLOT_COUNT }, (_, i) => {
    const text = localStorage.getItem(slotKey(i));
    return text === null ? null : parseProject(text);
  });
}
