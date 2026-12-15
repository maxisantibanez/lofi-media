import { useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { Note } from 'tonal';
import { audioEngine } from '../engine/audioEngine';
import {
  MAX_KEYBOARD_OCTAVE,
  MIN_KEYBOARD_OCTAVE,
  buildKeyboardScaleMap,
  type KeyboardScaleMode,
  type ScaleKeyMapping,
} from '../engine/keyboardScale';
import { melodyPhrase, melodyRange } from '../engine/melodyEngine';
import { MELODY_INSTRUMENTS } from '../engine/melodyInstruments';
import { resolveProgression } from '../engine/voiceLeading';
import { defaultMix, useLabStore } from '../store/useLabStore';
import {
  tracks,
  type Melody,
  type MelodyInstrumentId,
} from '../types/music';
import { ChordEditor } from './ChordEditor';
import { ChordGrid } from './ChordGrid';
import { DrumDeck } from './DrumDeck';
import { KnobControl } from './KnobControl';
import './deck.css';

const modes = ['Chords', 'Melody', 'Drums', 'Mix'] as const;
export function Deck() {
  const [mode, select] = useState<(typeof modes)[number]>('Chords');
  const nav = (
    <nav aria-label="Deck modes">
      {modes.map((name) => (
        <button
          type="button"
          className="key"
          key={name}
          aria-pressed={mode === name}
          onClick={() => {
            if (name !== mode) {
              audioEngine.releaseAllLiveMelody();
              useLabStore.getState().clearLiveKeys();
              select(name);
            }
          }}
        >
          {name}
        </button>
      ))}
    </nav>
  );
  switch (mode) {
    case 'Chords':
      return (
        <>
          <ChordEditor />
          <ChordGrid>{nav}</ChordGrid>
        </>
      );
    case 'Melody':
      return <MelodyDeck>{nav}</MelodyDeck>;
    case 'Drums':
      return <DrumDeck>{nav}</DrumDeck>;
    case 'Mix':
      return <MixDeck>{nav}</MixDeck>;
  }
}

export function MidiLabel() {
  const melody = useLabStore((s) => s.melody.enabled);
  const drums = useLabStore((s) => s.drums.enabled);
  const names = ['CHORDS', 'BASS'];
  if (melody) names.push('MELODY');
  if (drums) names.push('DRUMS');
  return (
    <b>
      {names.length}-TRACK MIDI &nbsp; / &nbsp; {names.join(' + ')}
    </b>
  );
}

const percent = (v: number) => Math.round(v * 100) + '%';

const SCALE_PILLS: ReadonlyArray<{
  readonly id: KeyboardScaleMode;
  readonly label: string;
}> = [
  { id: 'pentatonic', label: 'PENTA' },
  { id: 'diatonic', label: 'SCALE' },
  { id: 'blues', label: 'BLUES' },
];

function MelodyDeck({ children }: PropsWithChildren) {
  const melody = useLabStore((s) => s.melody);
  const slots = useLabStore((s) => s.slots);
  const key = useLabStore((s) => s.key);
  const vl = useLabStore((s) => s.voiceLeading);
  const id = useLabStore((s) => s.selectedSlotId);
  const keyboardPlayEnabled = useLabStore((s) => s.keyboardPlayEnabled);
  const keyboardScaleMode = useLabStore((s) => s.keyboardScaleMode);
  const keyboardBaseOctave = useLabStore((s) => s.keyboardBaseOctave);
  const keyboardRecordEnabled = useLabStore((s) => s.keyboardRecordEnabled);
  const activeLiveKeyCodes = useLabStore((s) => s.activeLiveKeyCodes);
  const lastLiveNote = useLabStore((s) => s.lastLiveNote);
  const activePadBank = useLabStore((s) => s.activePadBank);

  const index = slots.findIndex((slot) => slot.id === id);
  const safeIndex = index >= 0 ? index : 0;
  const activeSlot = slots[safeIndex];
  const activeId = activeSlot?.id ?? id;
  const cursor = useLabStore((s) =>
    s.melody.enabled && s.slots[s.activeSlotIndex]?.id === activeId
      ? s.playhead.melody
      : -1,
  );
  const {
    setMelody,
    selectSlot,
    reroll,
    setKeyboardPlayEnabled,
    setKeyboardScaleMode,
    setKeyboardBaseOctave,
    setKeyboardRecordEnabled,
    setLiveKeyActive,
    setActivePadBank,
    clearMelodyPhrases,
    recordLiveMelodyStep,
  } = useLabStore.getState();

  const hasBankB = slots.length > 8;
  const visibleBank: 0 | 1 = hasBankB ? activePadBank : 0;
  const visibleSlots = slots.slice(visibleBank * 8, visibleBank * 8 + 8);

  const pointerHeldRef = useRef<Map<number, { code: string; note: string }>>(
    new Map(),
  );

  const scaleLayout = useMemo(
    () =>
      buildKeyboardScaleMap(key, keyboardScaleMode, keyboardBaseOctave),
    [key, keyboardScaleMode, keyboardBaseOctave],
  );

  const chord = resolveProgression(slots, vl)[safeIndex];
  if (!chord || !activeSlot) return null;
  const phrase = melodyPhrase(chord, key, melody);
  const locked = melody.lockedSlots.includes(activeId);
  const save = (notes: (number | null)[]) => ({
    ...melody.phrases,
    [activeId]: notes,
  });
  const toggleLock = () =>
    setMelody({
      phrases: save(phrase),
      lockedSlots: locked
        ? melody.lockedSlots.filter((slot) => slot !== activeId)
        : [...melody.lockedSlots, activeId],
    });

  const handleMiniKeyDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    mapping: ScaleKeyMapping,
  ) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerHeldRef.current.set(e.pointerId, {
      code: mapping.code,
      note: mapping.note,
    });
    setLiveKeyActive(mapping.code, true, {
      note: mapping.note,
      keycap: mapping.keycap,
      degree: mapping.degree,
    });
    void audioEngine.triggerLiveMelodyAttack(mapping.note);
    recordLiveMelodyStep(mapping.midi);
  };

  const handleMiniKeyRelease = (e: React.PointerEvent<HTMLButtonElement>) => {
    const held = pointerHeldRef.current.get(e.pointerId);
    if (!held) return;
    pointerHeldRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setLiveKeyActive(held.code, false);
    audioEngine.triggerLiveMelodyRelease(held.note);
  };

  const activeInstrumentLabel =
    MELODY_INSTRUMENTS.find((item) => item.id === melody.instrument)?.label ??
    'Lo-Fi Bell';

  return (
    <>
      <section className="panel editor module melody-panel">
        <div className="rail">
          <h2>{activeInstrumentLabel}</h2>
          <button
            type="button"
            className="key kb-toggle"
            aria-pressed={keyboardPlayEnabled}
            onClick={() => setKeyboardPlayEnabled(!keyboardPlayEnabled)}
            title="Play scale-locked notes with computer keyboard (Z-. / A-L / Q-P)"
          >
            <i />
            KEY PLAY
          </button>
          <button
            type="button"
            className="key"
            aria-pressed={melody.enabled}
            onClick={() => setMelody({ enabled: !melody.enabled })}
          >
            Melody {melody.enabled ? 'on' : 'off'}
          </button>
        </div>

        <div className="melody-top-row">
          <KnobControl
            size={58}
            label="Density"
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.65}
            value={melody.density}
            formatValue={percent}
            onChange={(density) => setMelody({ density })}
          />
          <div className="melody-right-controls">
            <div className="melody-gen-row">
              <div className="fields">
                <label>
                  Instrument
                  <select
                    aria-label="Instrument"
                    value={melody.instrument}
                    onChange={(e) =>
                      setMelody({
                        instrument: e.target.value as MelodyInstrumentId,
                      })
                    }
                  >
                    {MELODY_INSTRUMENTS.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="fields">
                <label>
                  Style
                  <select
                    aria-label="Style"
                    value={melody.style}
                    onChange={(e) =>
                      setMelody({ style: e.target.value as Melody['style'] })
                    }
                  >
                    <option value="sparse">Sparse</option>
                    <option value="pentatonic">Pentatonic</option>
                    <option value="arp">Arp</option>
                  </select>
                </label>
              </div>
              <button type="button" className="key" onClick={reroll}>
                Re-roll #{melody.seed}
              </button>
            </div>

            <div className="kb-bar">
              <div className="kb-scales" role="group" aria-label="Scale mode">
                {SCALE_PILLS.map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    className="key"
                    aria-pressed={keyboardScaleMode === pill.id}
                    onClick={() => setKeyboardScaleMode(pill.id)}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              <div className="kb-oct" role="group" aria-label="Keyboard octave">
                <button
                  type="button"
                  className="key"
                  aria-label="Octave down"
                  disabled={keyboardBaseOctave <= MIN_KEYBOARD_OCTAVE}
                  onClick={() => setKeyboardBaseOctave(keyboardBaseOctave - 1)}
                >
                  −
                </button>
                <span>OCT {keyboardBaseOctave}</span>
                <button
                  type="button"
                  className="key"
                  aria-label="Octave up"
                  disabled={keyboardBaseOctave >= MAX_KEYBOARD_OCTAVE}
                  onClick={() => setKeyboardBaseOctave(keyboardBaseOctave + 1)}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="rail">
          <h2>
            Phrase{' '}
            <em>
              {safeIndex + 1} / {slots.length}
            </em>
          </h2>
          {hasBankB && (
            <div className="phrase-bank" role="group" aria-label="Phrase bank">
              <button
                type="button"
                className="key"
                aria-pressed={visibleBank === 0}
                onClick={() => setActivePadBank(0)}
              >
                A
              </button>
              <button
                type="button"
                className="key"
                aria-pressed={visibleBank === 1}
                onClick={() => setActivePadBank(1)}
              >
                B
              </button>
            </div>
          )}
          <button
            type="button"
            className="key rec-btn"
            aria-pressed={keyboardRecordEnabled}
            onClick={() => setKeyboardRecordEnabled(!keyboardRecordEnabled)}
            title="Overdub live keyboard notes onto the active loop step"
          >
            <i />
            REC
          </button>
          <button
            type="button"
            className="key"
            onClick={clearMelodyPhrases}
            title="Clear all melody steps to Rest"
          >
            CLEAR
          </button>
          <button
            type="button"
            className="key"
            aria-pressed={locked}
            onClick={toggleLock}
          >
            {locked ? 'Locked' : 'Lock'}
          </button>
        </div>

        <div className="phrase-pads">
          {visibleSlots.map((slot) => (
            <button
              type="button"
              className="key"
              key={slot.id}
              aria-pressed={slot.id === activeId}
              onClick={() => selectSlot(slot.id)}
            >
              {slot.symbol}
              {melody.lockedSlots.includes(slot.id) ? ' *' : ''}
            </button>
          ))}
        </div>
      </section>

      <section className="pads">
        <div className="rail">
          {children}
          <small>
            {lastLiveNote
              ? `${lastLiveNote.keycap} → ${lastLiveNote.note} · DEG ${lastLiveNote.degree}`
              : keyboardPlayEnabled
                ? `KEY PLAY · ${key} ${keyboardScaleMode.toUpperCase()}`
                : `${chord.symbol} / ${chord.muted ? 'Muted' : '1/8 steps'}`}
          </small>
        </div>
        <div className="sequence notes" data-long={phrase.length > 8}>
          {phrase.map((note, i) => (
            <label
              key={i}
              data-current={cursor === i}
              data-note={note !== null}
            >
              {String(i + 1).padStart(2, '0')}
              <select
                aria-label={'Note ' + (i + 1)}
                value={note ?? ''}
                onChange={(e) => {
                  const next = phrase.slice();
                  next[i] = e.target.value ? Number(e.target.value) : null;
                  setMelody({ phrases: save(next) });
                }}
              >
                <option value="">Rest</option>
                {note !== null && !melodyRange.includes(note) && (
                  <option value={note}>{Note.fromMidi(note)}</option>
                )}
                {melodyRange.map((midi) => (
                  <option key={midi} value={midi}>
                    {Note.fromMidi(midi)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        <div className="mini-keys" aria-label="Scale mini-keyboard">
          <div
            className="mini-keys-legend"
            title="3-row scale mapping: Z-. / A-L / Q-P"
          >
            <span>{key}</span>
            <small>
              Z-. {keyboardBaseOctave} · A-L {keyboardBaseOctave + 1} · Q-P{' '}
              {keyboardBaseOctave + 2}
            </small>
          </div>
          {scaleLayout.middleRow.map((mapping) => (
            <button
              key={mapping.code}
              type="button"
              className="mini-key"
              data-root={mapping.isRoot}
              data-guide={mapping.isGuide}
              data-active={activeLiveKeyCodes.includes(mapping.code)}
              aria-label={`${mapping.keycap} ${mapping.note}`}
              onPointerDown={(e) => handleMiniKeyDown(e, mapping)}
              onPointerUp={handleMiniKeyRelease}
              onPointerCancel={handleMiniKeyRelease}
            >
              <kbd>{mapping.keycap}</kbd>
              <strong>{mapping.note}</strong>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function MixDeck({ children }: PropsWithChildren) {
  const mix = useLabStore((s) => s.mix);
  const melody = useLabStore((s) => s.melody.enabled);
  const drums = useLabStore((s) => s.drums.enabled);
  const { setMix, setMelody, setDrums } = useLabStore.getState();
  return (
    <>
      <section className="panel editor module">
        <div className="rail">
          <h2>MIDI tracks</h2>
          <em>FORMAT 1</em>
        </div>
        {tracks.map((track, i) => {
          const enabled =
            track === 'melody' ? melody : track === 'drums' ? drums : true;
          return (
            <div className="rail" key={track}>
              <h2>{track}</h2>
              <small>CH {track === 'drums' ? 10 : i + 1}</small>
              <button
                type="button"
                className="key"
                disabled={i < 2}
                aria-pressed={enabled}
                onClick={() =>
                  track === 'melody'
                    ? setMelody({ enabled: !enabled })
                    : setDrums({ enabled: !enabled })
                }
              >
                {enabled ? 'On' : 'Off'}
              </button>
            </div>
          );
        })}
        <small>Mute and volume affect monitoring only.</small>
      </section>
      <section className="pads">
        <div className="rail">
          {children}
          <small>Monitor mix</small>
        </div>
        <div className="sequence mixer">
          {tracks.map((track) => (
            <div key={track}>
              <KnobControl
                size={84}
                label={track}
                min={0}
                max={1}
                step={0.01}
                value={mix[track].volume}
                defaultValue={defaultMix[track].volume}
                formatValue={percent}
                onChange={(volume) => setMix(track, { volume })}
              />
              <button
                type="button"
                className="key"
                aria-label={'Mute ' + track}
                aria-pressed={mix[track].muted}
                onClick={() => setMix(track, { muted: !mix[track].muted })}
              >
                {mix[track].muted ? 'Muted' : 'Mute'}
              </button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
