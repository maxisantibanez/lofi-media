import type {
  BassStyle,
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

export function chordNotes(
  chords: readonly ResolvedChord[],
  bassStyle: BassStyle = 'sustain',
): PianoRollNote[] {
  return chords.flatMap((c, i) => projectChord(c, i, chords, bassStyle));
}

type BassRole = 'root' | 'third' | 'fifth' | 'octave' | 'approach';
// Offset in beats, length in beats, velocity and role; repeated every bar.
const BASS_LINES: Record<
  Exclude<BassStyle, 'sustain'>,
  [number, number, number, BassRole][]
> = {
  pulse: [
    [0, 1.5, 0.84, 'root'],
    [2, 0.75, 0.74, 'root'],
    [3.5, 0.5, 0.62, 'fifth'],
  ],
  octaves: [
    [0, 0.75, 0.86, 'root'],
    [0.75, 0.25, 0.58, 'octave'],
    [1.5, 0.5, 0.7, 'octave'],
    [2.5, 0.75, 0.78, 'root'],
    [3.5, 0.5, 0.66, 'octave'],
  ],
  syncopated: [
    [0, 1, 0.86, 'root'],
    [1.75, 0.5, 0.66, 'root'],
    [2.5, 0.75, 0.76, 'fifth'],
    [3.75, 0.25, 0.6, 'approach'],
  ],
  walking: [
    [0, 1, 0.84, 'root'],
    [1, 1, 0.72, 'third'],
    [2, 1, 0.76, 'fifth'],
    [3, 1, 0.72, 'approach'],
  ],
};

function bassLine(
  c: ResolvedChord,
  next: ResolvedChord,
  style: BassStyle,
): PianoRollNote[] {
  const hold: PianoRollNote = {
    id: `b:${c.slotId}`,
    midi: c.bassMidi,
    voice: 'bass',
    velocity: 0.82,
    startBeat: c.startBeat,
    durationBeats: c.durationBeats,
  };
  if (style === 'sustain') return [hold];
  // Pick real chord tones, so altered and diminished chords keep their own third and fifth.
  const tone = (steps: number[]) =>
    c.bassMidi +
    (steps.find((n) =>
      c.voicingMidis.some((m) => (m - c.bassMidi + 120) % 12 === n),
    ) ?? 0);
  const pitch: Record<BassRole, number> = {
    root: c.bassMidi,
    third: tone([4, 3, 5, 2]),
    fifth: tone([7, 6, 8, 5]),
    octave: c.bassMidi + 12,
    approach: next.bassMidi + (next.bassMidi > c.bassMidi ? -1 : 1),
  };
  const notes: PianoRollNote[] = [];
  for (let bar = 0; bar < c.durationBeats; bar += 4) {
    for (const [offset, length, velocity, role] of BASS_LINES[style]) {
      const at = bar + offset;
      const left = c.durationBeats - at;
      if (left <= 0) continue;
      notes.push({
        ...hold,
        id: `b:${c.slotId}:${at}`,
        midi: pitch[role === 'approach' && left > 1 ? 'fifth' : role],
        velocity,
        startBeat: c.startBeat + at,
        durationBeats: Math.min(length, left),
      });
    }
  }
  return notes;
}

function projectChord(
  c: ResolvedChord,
  index: number,
  chords: readonly ResolvedChord[],
  bassStyle: BassStyle,
): PianoRollNote[] {
  if (c.muted) return [];
  const everyBar = (steps: number[]) =>
    Array.from({ length: Math.ceil(c.durationBeats / 4) }, (_, bar) =>
      steps.map((n) => n + bar * 4),
    ).flat();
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
        : c.compPattern === 'charleston'
          ? everyBar([0, 1.5])
          : c.compPattern === 'offbeat'
            ? everyBar([0.5, 1.5, 2.5, 3.5])
            : [0];
  const hits = [...new Set(offsets.filter((n) => n < spanBeats))];
  const notes = bassLine(c, next ?? chords[0], bassStyle);
  if (c.compPattern === 'broken') {
    // Climb the voicing in eighths and let the notes ring into each other.
    const order = [...c.voicingMidis].sort((a, b) => a - b);
    const climb = [...order, ...order.slice(1, -1).reverse()];
    for (let i = 0; i / 2 < spanBeats; i++) {
      notes.push({
        id: `c:${c.slotId}:${i}`,
        midi: climb[i % climb.length],
        voice: 'chords',
        startBeat: start + i / 2,
        durationBeats: Math.min(spanBeats - i / 2, 1.5),
        velocity: i % 4 ? 0.58 : 0.7,
      });
    }
    return notes;
  }
  hits.forEach((offset, i) => {
    const span = (hits[i + 1] ?? spanBeats) - offset;
    c.voicingMidis.forEach((midi, j) =>
      notes.push({
        id: `c:${c.slotId}:${i}:${j}`,
        midi,
        voice: 'chords',
        startBeat: start + offset,
        durationBeats:
          c.compPattern === 'syncopated' || c.compPattern === 'offbeat'
            ? Math.min(span, 0.5)
            : span,
        velocity: i ? 0.6 : 0.72,
      }),
    );
  });
  return notes;
}

export type Groove = Pick<
  SerializedLabState,
  'melody' | 'drums' | 'key' | 'customChordNotes'
> &
  Partial<Pick<SerializedLabState, 'bassStyle' | 'bend'>>;
export interface ScheduledNote extends PianoRollNote {
  track: 'chords' | 'melody' | 'bass';
  offsetSec: number;
  durationSec: number;
  clipId?: string;
  trackId?: string;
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
  const chordNotesAt = (index: number) =>
    projectChord(
      chords[index],
      index,
      chords,
      groove?.bassStyle ?? 'sustain',
    );
  const audible = (n: PianoRollNote) =>
    chords.some((c) => !c.muted && containsBeat(c, n.startBeat));
  if (groove?.customChordNotes) {
    for (const n of groove.customChordNotes)
      if (audible(n)) add(n, n.voice ?? (n.midi < 48 ? 'bass' : 'chords'));
  } else {
    chords.forEach((chord, index) => {
      const feel = humanizeChord(chord, index, bpm, humanize);
      for (const n of chordNotesAt(index)) {
        const event = feel.find(
          (e) =>
            e.track === n.voice && (n.voice === 'bass' || e.midi === n.midi),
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
