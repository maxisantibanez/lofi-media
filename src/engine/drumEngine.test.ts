import { describe, expect, it } from 'vitest';
import { mapDrumFile } from './drumEngine';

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
