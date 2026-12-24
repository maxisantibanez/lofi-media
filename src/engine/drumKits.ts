import type { Channel } from '../types/music';

export interface DrumKit {
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly urls: Readonly<Record<Channel, string>>;
}

const kit = (
  id: string,
  name: string,
  folder: string,
  snare = 'snare',
): DrumKit => {
  const url = (file: string) => `/samples/${folder}-kit/${file}.wav`;
  return {
    id,
    name,
    group: snare === 'snare' ? 'Kits' : 'Clap instead of snare',
    urls: {
      KICK: url('kick'),
      SNARE: url(snare),
      RIM: url('rim'),
      CH: url('ch'),
      OH: url('oh'),
    },
  };
};

export const DRUM_KITS: readonly DrumKit[] = [
  kit('lofi', 'Lo-Fi', 'lofi'),
  kit('hiphop', 'Hip-Hop', 'hiphop'),
  kit('house', 'House', 'house'),
  kit('techno', 'Techno', 'techno'),
  kit('house-clap', 'House Clap', 'house', 'clap'),
  kit('house-flat-clap', 'House Flat Clap', 'house', 'clap-flat'),
  kit('techno-clap', 'Techno Clap', 'techno', 'clap'),
];
export const DEFAULT_KIT = DRUM_KITS[0].id;
export const getDrumKit = (id: string) =>
  DRUM_KITS.find((k) => k.id === id) ?? DRUM_KITS[0];
