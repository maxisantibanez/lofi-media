import { describe, expect, it } from 'vitest';
import { defaultDrums, drumHits, mapDrumFile } from './drumEngine';

describe('local kit mapping', () => {
  it.each([
    ['LoFi_Kick_03.wav', 'KICK'],
    ['808-BD02.ogg', 'KICK'],
    ['snare.mp3', 'SNARE'],
    ['SD_05.WAV', 'SNARE'],
    ['Rimshot.wav', 'RIM'],
    ['clap.ogg', 'RIM'],
    ['CH01.wav', 'CH'],
    ['Tape HH.wav', 'CH'],
    ['Hat_9.mp3', 'CH'],
    ['OpenHiHat.wav', 'OH'],
    ['OH_909.wav', 'OH'],
    ['chord.wav', undefined],
  ])('maps %s', (file, expected) => expect(mapDrumFile(file)).toBe(expected));
});

describe('periodic fills', () => {
  it('takes over the second half of every nth bar only', () => {
    const levels = (fillEvery: number, bar: number) =>
      Array.from({ length: 16 }, (_, i) =>
        JSON.stringify(
          drumHits({ ...defaultDrums, fillEvery }, bar * 16 + i, 90, {
            bar,
            seed: 5,
          }),
        ),
      );
    for (const bar of [0, 1, 2, 4])
      expect(levels(4, bar)).toEqual(levels(0, bar));
    expect(levels(4, 3).slice(0, 8)).toEqual(levels(0, 3).slice(0, 8));
    expect(levels(4, 3).slice(8)).not.toEqual(levels(0, 3).slice(8));
  });
});
