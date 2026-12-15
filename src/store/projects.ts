import type { SerializedLabState } from '../types/music';
import { matchesNormalized } from './patchLibrary';
import { extractSerializableState, readLabState } from './useLabStore';

export const MAX_PROJECT_SIZE = 512 * 1024;
export const SLOT_COUNT = 12;
export interface Project {
  version: 1;
  name: string;
  savedAt: string;
  state: SerializedLabState;
}

export function parseProject(text: string): Project | null {
  try {
    if (text.length > MAX_PROJECT_SIZE) return null;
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
    if (!state || !matchesNormalized({ customChordNotes: null, ...file.state }, state)) return null;
    return { version: 1, name: file.name, savedAt: file.savedAt, state };
  } catch {
    return null;
  }
}

export function makeProject(state: SerializedLabState, name: string): Project {
  const project = parseProject(
    JSON.stringify({
      version: 1,
      name: name.trim(),
      savedAt: new Date().toISOString(),
      state: extractSerializableState(state),
    }),
  );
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
