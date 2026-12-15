import React from 'react';
import { FX_PLUGINS } from '../engine/fx/fxRegistry';
import { MELODY_INSTRUMENTS } from '../engine/melodyInstruments';
import { useLabStore } from '../store/useLabStore';
import type { SynthTrackId } from '../types/fx';
import type { MelodyInstrumentId } from '../types/music';

const SYNTH_TRACKS: ReadonlyArray<{
  readonly id: SynthTrackId;
  readonly label: string;
  readonly ch: string;
  readonly engineName: string;
  readonly topology: string;
  readonly voiceInfo: string;
  readonly notes: string;
}> = [
  {
    id: 'chords',
    label: 'CHORDS',
    ch: 'CH 1 · POLY 12',
    engineName: 'FM Electric Tine / Rhodes',
    topology: 'Sine Carrier × 2.0 · Triangle Modulator · Warm Release Envelope',
    voiceInfo: 'Voice Leading & Humanized Strum Engine',
    notes: 'Feeds directly into CHORDS bus FX chain before Panner & Fader.',
  },
  {
    id: 'melody',
    label: 'MELODY',
    ch: 'CH 3 · POLY 12',
    engineName: '6-Timbre Lead & Keys Engine',
    topology: 'FM / AM / FatSaw Selectable Engine · Synced 8n. Ping Delay',
    voiceInfo: 'Scale-Locked KEY PLAY + Generative Step Engine',
    notes: 'Switch instrument timbres live below or from Perform → Melody.',
  },
  {
    id: 'bass',
    label: 'BASS',
    ch: 'CH 2 · MONO',
    engineName: 'Warm Analog Triangle Sub',
    topology: 'Triangle Osc · -24dB Lowpass Filter Envelope (95Hz Base)',
    voiceInfo: 'Root-Locked Bass Following Slash Chords',
    notes: 'Feeds directly into BASS bus FX chain before Panner & Fader.',
  },
];

export const SynthView: React.FC = () => {
  const selectedTrack = useLabStore((s) => s.selectedSynthTrack);
  const melody = useLabStore((s) => s.melody);
  const busFx = useLabStore((s) => s.fxRack[selectedTrack]);
  const slots = useLabStore((s) => s.slots);
  const setSelectedSynthTrack = useLabStore((s) => s.setSelectedSynthTrack);
  const setMelody = useLabStore((s) => s.setMelody);
  const openBusFxRack = useLabStore((s) => s.openBusFxRack);

  const info =
    SYNTH_TRACKS.find((item) => item.id === selectedTrack) ?? SYNTH_TRACKS[0];

  const melodyPreset =
    MELODY_INSTRUMENTS.find((item) => item.id === melody.instrument) ??
    MELODY_INSTRUMENTS[0];

  return (
    <section
      className="workspace-view synth-view"
      aria-label="Modular Synth workspace"
    >
      <div className="panel synth-top-panel">
        <div className="rail">
          <div
            className="synth-track-tabs"
            role="group"
            aria-label="Synth tracks"
          >
            {SYNTH_TRACKS.map((track) => (
              <button
                key={track.id}
                type="button"
                className="key"
                aria-pressed={selectedTrack === track.id}
                onClick={() => setSelectedSynthTrack(track.id)}
              >
                {track.label}
              </button>
            ))}
          </div>
          <span className="synth-meta-tag">{info.ch}</span>
          <button
            type="button"
            className="key"
            onClick={() => openBusFxRack(selectedTrack)}
          >
            OPEN {info.label} FX ({busFx.filter((f) => f.enabled).length}) →
          </button>
        </div>

        <div className="synth-summary-grid">
          <div className="well synth-oled-card">
            <small>ACTIVE TIMBRE</small>
            <strong>
              {selectedTrack === 'melody'
                ? melodyPreset.label
                : info.engineName}
            </strong>
            <span>
              {selectedTrack === 'melody'
                ? melodyPreset.description
                : info.topology}
            </span>
          </div>

          <div className="well synth-spec-card">
            <small>ROUTING &amp; VOICING</small>
            <strong>{info.voiceInfo}</strong>
            <div className="synth-bus-pills">
              <span>BUS: {info.label}</span>
              <span>
                FX:{' '}
                {busFx.length === 0
                  ? 'DRY BYPASS'
                  : busFx
                      .map((fx) => FX_PLUGINS[fx.type]?.shortName ?? fx.type)
                      .join(' → ')}
              </span>
            </div>
          </div>

          {selectedTrack === 'melody' ? (
            <div className="well synth-control-card">
              <div className="fields">
                <label>
                  Melody Instrument Bank
                  <select
                    aria-label="Synth Melody Instrument"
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
              <button
                type="button"
                className="key"
                aria-pressed={melody.enabled}
                onClick={() => setMelody({ enabled: !melody.enabled })}
              >
                Melody Track {melody.enabled ? 'ON' : 'OFF'}
              </button>
            </div>
          ) : (
            <div className="well synth-control-card">
              <small>PROGRESSION STATE</small>
              <strong>{slots.length} Harmonic Pads Ready</strong>
              <span>{info.notes}</span>
            </div>
          )}
        </div>
      </div>

      <div className="panel synth-placeholder-panel">
        <div className="rail">
          <h2>Modular Synth Engine — Next Phase</h2>
          <em>PHASE 3B ARCHITECTURE</em>
        </div>

        <div className="synth-placeholder-body well">
          <div className="synth-signal-flow" aria-hidden="true">
            <div className="synth-block">
              <small>01</small>
              <strong>OSC A / B</strong>
              <span>Dual Wave + Sub</span>
            </div>
            <span className="synth-arrow">→</span>
            <div className="synth-block">
              <small>02</small>
              <strong>FILTER</strong>
              <span>State-Var LPF/HPF</span>
            </div>
            <span className="synth-arrow">→</span>
            <div className="synth-block">
              <small>03</small>
              <strong>AMP &amp; MOD ENV</strong>
              <span>ADSR + Velocity</span>
            </div>
            <span className="synth-arrow">→</span>
            <div className="synth-block">
              <small>04</small>
              <strong>LFO MATRIX</strong>
              <span>Pitch · Filter · Pan</span>
            </div>
            <span className="synth-arrow">→</span>
            <div className="synth-block accent">
              <small>05</small>
              <strong>{info.label} FX BUS</strong>
              <span>{busFx.length} Insert Slots</span>
            </div>
          </div>

          <p className="synth-placeholder-caption">
            Modular Synth Engine — Next Phase · Deep per-voice oscillator,
            filter envelope, and LFO modulation editing will mount into this bay
            while preserving your active {info.label} FX chain and MIDI export.
          </p>
        </div>
      </div>
    </section>
  );
};
