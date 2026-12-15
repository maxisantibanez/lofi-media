import { Midi } from '@tonejs/midi';
import {
  channels,
  type HumanizeParams,
  type ResolvedChord,
  type SerializedLabState,
} from '../types/music';
import { drumOffset, gm } from './drumEngine';
import { melodyPhrase, noteLength } from './melodyEngine';
import { humanizeProgression } from './humanizer';

type Groove = Pick<SerializedLabState, 'melody' | 'drums' | 'key'>;

export function buildMidi(
  chords: readonly ResolvedChord[],
  bpm: number,
  humanize: HumanizeParams,
  groove?: Groove,
): Midi {
  const safeBpm = Math.max(30, Math.min(240, bpm));
  const midi = new Midi();
  midi.header.setTempo(safeBpm);
  midi.header.timeSignatures.push({
    ticks: 0,
    timeSignature: [4, 4],
  });
  midi.header.update();

  const chordsTrack = midi.addTrack();
  chordsTrack.name = 'Chords';
  chordsTrack.channel = 0;

  const bassTrack = midi.addTrack();
  bassTrack.name = 'Bass';
  bassTrack.channel = 1;

  const events = humanizeProgression(chords, safeBpm, humanize);

  for (const ev of events) {
    const targetTrack = ev.track === 'bass' ? bassTrack : chordsTrack;
    targetTrack.addNote({
      midi: ev.midi,
      time: ev.timeSec,
      duration: ev.durationSec,
      velocity: ev.velocity,
    });
  }

  const beat = 60 / safeBpm;
  if (groove?.melody.enabled) {
    const track = midi.addTrack();
    track.name = 'Melody';
    track.channel = 2;
    for (const chord of chords) {
      if (chord.muted) continue;
      melodyPhrase(chord, groove.key, groove.melody).forEach((note, i) => {
        if (note !== null)
          track.addNote({
            midi: note,
            time: (chord.startBeat + i / 2) * beat,
            duration: noteLength(safeBpm),
            velocity: 0.72,
          });
      });
    }
  }
  if (groove?.drums.enabled) {
    const track = midi.addTrack();
    track.name = 'Drums';
    track.channel = 9;
    const steps = chords.reduce((sum, c) => sum + c.durationBeats * 4, 0);
    for (let i = 0; i < steps; i++) {
      for (const ch of channels) {
        if (groove.drums.pattern[ch][i % 16] !== '1') continue;
        track.addNote({
          midi: gm[ch],
          time: (i * beat) / 4 + drumOffset(ch, i, safeBpm, groove.drums),
          duration: beat * 0.12,
          velocity: 0.8,
        });
      }
    }
  }
  return midi;
}

export function exportMidiBytes(
  chords: readonly ResolvedChord[],
  bpm: number,
  humanize: HumanizeParams,
  groove?: Groove,
): Uint8Array {
  return buildMidi(chords, bpm, humanize, groove).toArray();
}

export function downloadMidiFile(
  chords: readonly ResolvedChord[],
  bpm: number,
  humanize: HumanizeParams,
  filename = 'harmonic-lab.mid',
  groove?: Groove,
): void {
  const bytes = exportMidiBytes(chords, bpm, humanize, groove);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.mid') ? filename : `${filename}.mid`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
