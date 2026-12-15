import { Midi } from '@tonejs/midi';
import {
  channels,
  type HumanizeParams,
  type ResolvedChord,
} from '../types/music';
import { drumOffset, gm } from './drumEngine';
import { arrange, type Groove } from './roll';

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

  const beat = 60 / safeBpm;
  const melodyTrack = groove?.melody.enabled ? midi.addTrack() : null;
  if (melodyTrack) {
    melodyTrack.name = 'Melody';
    melodyTrack.channel = 2;
  }
  const parts = { chords: chordsTrack, bass: bassTrack, melody: melodyTrack };
  for (const ev of arrange(chords, safeBpm, humanize, groove).flat()) {
    const targetTrack = parts[ev.track]!;
    targetTrack.addNote({
      midi: ev.midi,
      time: ev.startBeat * beat + ev.offsetSec,
      duration: ev.durationSec,
      velocity: ev.velocity,
    });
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
