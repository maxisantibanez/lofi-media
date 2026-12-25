import { trackFor, useLabStore } from '../store/useLabStore';
import type { Track } from '../types/music';

/** Id of the track that the editor of a kind works on. */
export const useTrack = (kind: Track) => useLabStore((s) => trackFor(s, kind));
