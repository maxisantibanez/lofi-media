import type {
  HumanizeParams,
  Melody,
  PianoRollNote,
  ResolvedChord,
  SerializedLabState,
} from '../types/music';
import { humanizeChord } from './humanizer';
import { melodyPhrase } from './melodyEngine';

export function containsBeat(chord: ResolvedChord, beat: number) {
  return (
    beat >= chord.startBeat && beat < chord.startBeat + chord.durationBeats
  );
}

export function melodyNotes(
  chords: readonly ResolvedChord[],
  key: string,
  melody: Melody,
): PianoRollNote[] {
  return (
    melody.notes ??
    chords.flatMap((c) =>
      melodyPhrase(c, key, melody).flatMap((midi, i) =>
        midi === null
          ? []
          : [
              {
                id: `m:${c.slotId}:${i}`,
                midi,
                startBeat: c.startBeat + i / 2,
                durationBeats: Math.min(0.5, c.durationBeats - i / 2),
                velocity: 0.72,
              },
            ],
      ),
    )
  );
}

export function chordNotes(chords: readonly ResolvedChord[]): PianoRollNote[] {
  return chords.flatMap(projectChord);
}

function projectChord(
  c: ResolvedChord,
  index: number,
  chords: readonly ResolvedChord[],
): PianoRollNote[] {
  if (c.muted) return [];
  const push =
    c.compPattern === 'push' && index
      ? Math.min(0.5, chords[index - 1].durationBeats - 0.25)
      : 0;
  const start = c.startBeat - push;
  const next = chords[index + 1];
  const leadIn =
    next?.compPattern === 'push' && !next.muted
      ? Math.min(0.5, c.durationBeats - 0.25)
      : 0;
  const spanBeats = c.durationBeats + push - leadIn;
  const offsets =
    c.compPattern === 'double'
      ? [0, Math.floor(c.durationBeats * 2) / 4]
      : c.compPattern === 'syncopated'
        ? [0, 0.75, 1.5, 2.75, 3.5]
        : [0];
  const hits = [...new Set(offsets.filter((n) => n < spanBeats))];
  const notes: PianoRollNote[] = [
    {
      id: `b:${c.slotId}`,
      midi: c.bassMidi,
      voice: 'bass',
      velocity: 0.82,
      startBeat: c.startBeat,
      durationBeats: c.durationBeats,
    },
  ];
  hits.forEach((offset, i) => {
    const span = (hits[i + 1] ?? spanBeats) - offset;
    c.voicingMidis.forEach((midi, j) =>
      notes.push({
        id: `c:${c.slotId}:${i}:${j}`,
        midi,
        voice: 'chords',
        startBeat: start + offset,
        durationBeats:
          c.compPattern === 'syncopated' ? Math.min(span, 0.5) : span,
        velocity: i ? 0.6 : 0.72,
      }),
    );
  });
  return notes;
}

export type Groove = Pick<
  SerializedLabState,
  'melody' | 'drums' | 'key' | 'customChordNotes'
>;
export interface ScheduledNote extends PianoRollNote {
  track: 'chords' | 'melody' | 'bass';
  offsetSec: number;
  durationSec: number;
}

// Keep musical positions integral in sixteenths; humanization only offsets the sound.
export function arrange(
  chords: readonly ResolvedChord[],
  bpm: number,
  humanize: HumanizeParams,
  groove?: Groove,
) {
  const beat = 60 / bpm;
  const length = chords.reduce((sum, c) => sum + c.durationBeats, 0);
  const steps: ScheduledNote[][] = Array.from({ length: length * 4 }, () => []);
  function add(
    note: PianoRollNote,
    track: ScheduledNote['track'],
    offsetSec = 0,
    gate = 0,
  ) {
    const durationSec =
      Math.min(length - note.startBeat, note.durationBeats) * beat;
    const delay = Math.min(offsetSec, durationSec * 0.45);
    steps[note.startBeat * 4]?.push({
      ...note,
      track,
      offsetSec: delay,
      durationSec: Math.max(0.02, durationSec - delay - gate),
    });
  }
  const audible = (n: PianoRollNote) =>
    chords.some((c) => !c.muted && containsBeat(c, n.startBeat));
  if (groove?.customChordNotes) {
    for (const n of groove.customChordNotes)
      if (audible(n)) add(n, n.voice ?? (n.midi < 48 ? 'bass' : 'chords'));
  } else {
    chords.forEach((chord, index) => {
      const feel = humanizeChord(chord, index, bpm, humanize);
      for (const n of projectChord(chord, index, chords)) {
        const event = feel.find(
          (e) => e.track === n.voice && e.midi === n.midi,
        );
        const delta = event
          ? event.velocity - (n.voice === 'bass' ? 0.82 : 0.72)
          : 0;
        add(
          { ...n, velocity: Math.max(0.05, n.velocity + delta) },
          n.voice!,
          event?.offsetSec,
          0.02,
        );
      }
    });
  }
  if (groove?.melody.enabled) {
    for (const n of melodyNotes(chords, groove.key, groove.melody)) {
      if (audible(n))
        add(n, 'melody', 0, groove.melody.notes ? 0 : 0.08 * beat);
    }
  }
  return steps;
}
