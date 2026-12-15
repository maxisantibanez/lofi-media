import {
  normalizeSynthPatch,
  SYNTH_PRESETS_BY_TRACK,
} from '../data/synthPresets';
import type { SynthTrackId } from '../types/fx';
import type { SynthPatch } from '../types/synth';

// Unlike legacy links, versioned files must not silently substitute missing fields.
export function matchesNormalized(raw: unknown, clean: unknown): boolean {
  if (raw === clean) return true;
  if (
    !raw ||
    !clean ||
    typeof raw !== 'object' ||
    typeof clean !== 'object' ||
    Array.isArray(raw) !== Array.isArray(clean)
  )
    return false;
  return (
    Object.keys(raw).length === Object.keys(clean).length &&
    Object.entries(clean).every(
      ([key, value]) =>
        Object.hasOwn(raw, key) &&
        matchesNormalized((raw as Record<string, unknown>)[key], value),
    )
  );
}

const key = (track: SynthTrackId) => `hlab.patches.v1.${track}`;
export function readUserPatches(track: SynthTrackId): SynthPatch[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(track)) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
      const patch = normalizeSynthPatch(
        item,
        SYNTH_PRESETS_BY_TRACK[track][0],
        track,
      );
      return patch.id.startsWith('user-') && matchesNormalized(item, patch)
        ? [patch]
        : [];
    });
  } catch {
    return [];
  }
}

export function saveUserPatch(source: SynthPatch, name: string) {
  const track = source.track;
  const patches = readUserPatches(track);
  const title = name.trim().slice(0, 32);
  if (!title) throw new Error('Enter a patch name.');
  if (patches.some((p) => p.name === title))
    throw new Error('Choose a different patch name.');
  const patch = normalizeSynthPatch(
    { ...source, id: `user-${crypto.randomUUID().slice(0, 32)}`, name: title },
    source,
    track,
  );
  localStorage.setItem(key(track), JSON.stringify([...patches, patch]));
  return patch;
}
