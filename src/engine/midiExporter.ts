import { Midi } from '@tonejs/midi';
import { tracks, type SerializedLabState, type Track } from '../types/music';
import { automationAt, fromNormal } from './automation';
import { MAX_BEND_DEPTH, bendMode, bendTuning, noteBend } from './bend';
import { drumHits, gm } from './drumEngine';
import type { ScheduledNote } from './roll';
import { compileTimeline, placeBlocks } from './song';

function createMidi(bpm: number) {
  const safeBpm = Math.max(30, Math.min(240, bpm));
  const midi = new Midi();
  midi.header.setTempo(safeBpm);
  midi.header.timeSignatures.push({
    ticks: 0,
    timeSignature: [4, 4],
  });
  midi.header.update();
  return { midi, safeBpm };
}

type MidiTrack = ReturnType<Midi['addTrack']>;

/** Bass, melody and drums keep channels 2, 3 and 10; chords may spread over the rest. */
const CHORD_CHANNELS = [0, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

interface TimedNote {
  readonly note: ScheduledNote;
  readonly time: number;
}

/** Chord notes that share one bend curve. */
interface Attack {
  /** Overlapping attacks with the same key follow the same curve. */
  readonly key: string;
  readonly notes: readonly TimedNote[];
  readonly start: number;
  readonly end: number;
  readonly curve: (durationBeats: number) => Float32Array | null;
  /** Set for bass and melody, which never leave their own channel. */
  readonly channel?: ChordChannel;
}

interface ChordChannel {
  readonly track: MidiTrack;
  readonly bends: { ticks: number; value: number }[];
  key: string;
  end: number;
}

/**
 * Finds a channel by the lifetime of the notes. Global and unbent chords follow a single
 * curve, so they stay on the first one. The others take the free channel that has rested
 * longest and open a new one only when all are sounding. Once every channel is sounding,
 * the one that ends soonest is taken over and its old note follows the new bend.
 */
function pickChannel(
  used: readonly ChordChannel[],
  { key, start }: Attack,
  open: () => ChordChannel,
) {
  if (key === 'global' || key === 'unbent') return used[0];
  const next = used.reduce((a, b) => (b.end < a.end ? b : a));
  return next.end <= start || used.length === CHORD_CHANNELS.length
    ? next
    : open();
}

/** Replaces whatever the channel was going to do after `start`, skipping repeated values. */
function writeBend(
  { bends }: ChordChannel,
  curve: Float32Array | null,
  start: number,
  length: number,
) {
  // The encoder puts notes before bends on the same tick, so be in place one tick earlier.
  const lead = Math.max(0, start - 1);
  while (bends.length && bends[bends.length - 1].ticks >= lead) bends.pop();
  if (!curve) {
    if (bends.length && bends[bends.length - 1].value)
      bends.push({ ticks: lead, value: 0 });
    return;
  }
  curve.forEach((semitones, i) => {
    const ticks = i
      ? start + Math.round((i / (curve.length - 1)) * length)
      : lead;
    const value = Math.max(
      -8192,
      Math.min(8191, Math.round((semitones / MAX_BEND_DEPTH) * 8192)),
    );
    if (bends[bends.length - 1]?.ticks === ticks) bends.pop();
    if (bends[bends.length - 1]?.value !== value) bends.push({ ticks, value });
  });
}

const isLatin1 = (char: string) => /[\x20-\x7e\xa0-\xff]/.test(char);

/** SMF text is one byte per character: keep Latin-1, simplify the rest or drop it. */
function markerText(name: string, fallback: string) {
  const text = name
    .normalize('NFC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s/g, ' ');
  const safe = Array.from(text, (char) =>
    isLatin1(char)
      ? char
      : Array.from(char.normalize('NFKD')).filter(isLatin1).join(''),
  ).join('');
  return safe.replace(/ +/g, ' ').trim() || fallback;
}

export interface MidiOptions {
  /** Leave out the tracks silenced by mute or solo in the mixer. */
  readonly audibleOnly?: boolean;
}

/** Exports what the transport plays: the whole arrangement or the section being edited. */
export function buildSongMidi(
  state: SerializedLabState,
  mode: 'section' | 'song',
  { audibleOnly = false }: MidiOptions = {},
): Midi {
  const { midi, safeBpm } = createMidi(state.bpm);
  const { ticks, lanes } = compileTimeline(state, mode);
  const beat = 60 / safeBpm;
  const ppq = midi.header.ppq;
  const add = (name: string, channel: number) => {
    const track = midi.addTrack();
    track.name = name;
    track.channel = channel;
    return track;
  };
  const anySolo = tracks.some((t) => state.mix[t].solo);
  const included = (name: Track) =>
    !audibleOnly ||
    (!state.mix[name].muted && (!anySolo || state.mix[name].solo));

  const channels: ChordChannel[] = [];
  const openChannel = () => {
    const index = channels.length;
    const channel: ChordChannel = {
      track: add(
        index ? `Chords voice ${index + 1}` : 'Chords',
        CHORD_CHANNELS[index],
      ),
      bends: [],
      key: '',
      end: 0,
    };
    channels.push(channel);
    return channel;
  };
  if (included('chords')) openChannel();
  const single = (name: string, channel: number): ChordChannel => ({
    track: add(name, channel),
    bends: [],
    key: '',
    end: 0,
  });
  const bass = included('bass') ? single('Bass', 1) : null;
  const hasMelody = ticks.some((t) =>
    t.notes.some((n) => n.track === 'melody'),
  );
  const melody = included('melody') && hasMelody ? single('Melody', 2) : null;
  const drums =
    included('drums') && ticks.some((t) => t.drums) ? add('Drums', 9) : null;

  if (mode === 'song')
    for (const { section, start } of placeBlocks(state))
      midi.header.meta.push({
        type: 'marker',
        text: markerText(
          section.name,
          `Section ${state.song.sections.indexOf(section) + 1}`,
        ),
        ticks: start * ppq,
      });

  const addNote = (track: MidiTrack, { note, time }: TimedNote) =>
    track.addNote({
      midi: note.midi,
      time,
      duration: note.durationSec,
      velocity: note.velocity,
    });
  const toTicks = (seconds: number) => midi.header.secondsToTicks(seconds);
  const depthLane = lanes.get('bend:depth');
  const attacks: Attack[] = [];
  ticks.forEach((tick, index) => {
    const at = index / 4;
    const chord: TimedNote[] = [];
    const lines: [ChordChannel, TimedNote][] = [];
    for (const note of tick.notes) {
      const timed = { note, time: at * beat + note.offsetSec };
      const line = note.track === 'bass' ? bass : melody;
      if (note.track === 'chords') chord.push(timed);
      else if (line) lines.push([line, timed]);
    }

    const { bend } = tick;
    const depth =
      depthLane &&
      ((beatInNote: number) =>
        fromNormal(
          { min: 0, max: MAX_BEND_DEPTH },
          automationAt(depthLane, at + beatInNote),
        ));
    const bent = bend.enabled && (!!depth || bend.depth > 0);
    const together = bendMode(bend) === 'global' && bendTuning(bend) !== 'key';
    const strike = (
      notes: readonly TimedNote[],
      voice: number,
      channel?: ChordChannel,
    ) =>
      attacks.push({
        key: !bent
          ? 'unbent'
          : together
            ? 'global'
            : `${index}:${voice}`,
        notes,
        channel,
        start: Math.min(...notes.map((n) => toTicks(n.time))),
        end: Math.max(
          ...notes.map((n) => toTicks(n.time + n.note.durationSec)),
        ),
        curve: (durationBeats) =>
          noteBend(bend, {
            track: notes[0].note.track,
            midi: notes[0].note.midi,
            chord: chord.map((n) => n.note.midi),
            voice,
            songBeat: at,
            sectionBeat: tick.step / 4,
            durationBeats,
            key: state.key,
            bpm: safeBpm,
            seed: state.humanize.seed,
            depth,
          }),
      });
    if (chord.length && channels.length) {
      // In key every note travels its own distance, so each needs its own channel.
      if (bent && (bend.mode === 'mpe' || bendTuning(bend) === 'key') && !together)
        chord.forEach((timed, voice) => strike([timed], voice));
      else strike(chord, 0);
    }

    for (const [channel, timed] of lines) strike([timed], 0, channel);

    if (tick.drums && drums)
      for (const hit of drumHits(tick.drums, tick.step, safeBpm, {
        bar: Math.floor((index - tick.step) / 16) + Math.floor(tick.step / 16),
        fill: tick.fill,
        seed: state.humanize.seed,
      }))
        drums.addNote({
          midi: gm[hit.channel],
          time: at * beat + hit.offsetSec,
          duration: beat * 0.12,
          velocity: hit.velocity,
        });
  });

  // Swing can push an attack past the one on the next sixteenth.
  attacks.sort((a, b) => a.start - b.start);
  for (const attack of attacks) {
    const channel =
      attack.channel ?? pickChannel(channels, attack, openChannel);
    const { key, start } = attack;
    // A shared curve has to last until the longest of its notes ends.
    const end =
      channel.key === key ? Math.max(channel.end, attack.end) : attack.end;
    writeBend(channel, attack.curve((end - start) / ppq), start, end - start);
    channel.key = key;
    channel.end = Math.max(channel.end, end);
    for (const timed of attack.notes) addNote(channel.track, timed);
  }

  for (const { track, bends } of [...channels, bass, melody].filter((c) => !!c)) {
    if (!bends.length) continue;
    // Centre the channel at the top, in case the last playback left it bent.
    if (!bends[0].value) bends[0].ticks = 0;
    else if (bends[0].ticks) bends.unshift({ ticks: 0, value: 0 });
    for (const event of bends) track.addPitchBend(event);
    // Ask the receiving instrument for the bend range the curves were written in (RPN 0).
    [
      [101, 0],
      [100, 0],
      [6, MAX_BEND_DEPTH],
    ].forEach(([number, value], ticks) =>
      // The encoder floors value * 127, so aim at the middle of the step.
      track.addCC({ number, ticks, value: value ? (value + 0.5) / 127 : 0 }),
    );
  }
  return midi;
}

export function downloadSongMidi(
  state: SerializedLabState,
  mode: 'section' | 'song',
  filename: string,
  options: MidiOptions = {},
): void {
  const copy = new Uint8Array(buildSongMidi(state, mode, options).toArray());
  const url = URL.createObjectURL(
    new Blob([copy.buffer], { type: 'audio/midi' }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
