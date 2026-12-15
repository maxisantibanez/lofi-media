import { Midi } from '@tonejs/midi';
import type { HumanizeParams, ResolvedChord } from '../types/music';
import { humanizeProgression } from './humanizer';

export function buildMidi(
  chords: readonly ResolvedChord[],
  bpm: number,
  humanize: HumanizeParams,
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

  return midi;
}

export function exportMidiBytes(
  chords: readonly ResolvedChord[],
  bpm: number,
  humanize: HumanizeParams,
): Uint8Array {
  return buildMidi(chords, bpm, humanize).toArray();
}

export function downloadMidiFile(
  chords: readonly ResolvedChord[],
  bpm: number,
  humanize: HumanizeParams,
  filename = 'harmonic-lab.mid',
): void {
  const bytes = exportMidiBytes(chords, bpm, humanize);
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
