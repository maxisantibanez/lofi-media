import { useEffect } from 'react';
import { Deck, MidiLabel } from './components/Deck';
import { FxRack } from './components/FxRack';
import { KeyboardPlayController } from './components/KeyboardPlayController';
import { MixView } from './components/MixView';
import { Oscilloscope } from './components/Oscilloscope';
import { SynthView } from './components/SynthView';
import { TransportBar } from './components/TransportBar';
import { ViewBar } from './components/ViewBar';
import { FxRackView } from './components/fx/FxRackView';
import { audioEngine } from './engine/audioEngine';
import { hydrateStoreFromUrl, STUDIO_CHANNELS, useLabStore } from './store/useLabStore';

export function App() {
  const channel = useLabStore((s) => s.activeChannel);
  const view = useLabStore((s) => s.channelSubView);
  const showDeck = channel !== 'mix' && view === 'main';
  const keyPlay = useLabStore((s) => s.keyboardPlayEnabled);

  useEffect(() => {
    hydrateStoreFromUrl();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        void audioEngine.toggle();
      } else if (/^[1-6]$/.test(e.key) && !useLabStore.getState().keyboardPlayEnabled) {
        e.preventDefault();
        useLabStore.getState().setActiveChannel(STUDIO_CHANNELS[Number(e.key) - 1]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <main className="console">
      <i className="screw" />
      <i className="screw" />
      <i className="screw" />
      <i className="screw" />
      <KeyboardPlayController />
      <TransportBar />
      <ViewBar />
      <Oscilloscope active={showDeck} />
      {showDeck && (
        <>
          <Deck />
          <FxRack />
        </>
      )}
      {view === 'synth' && (channel === 'chords' || channel === 'bass' || channel === 'melody') &&
        <SynthView key={channel} track={channel} />}
      {view === 'fx' && channel !== 'mix' && <FxRackView key={channel} selectedBus={channel} />}
      {channel === 'mix' && <MixView />}
      <footer>
        <span>
          <kbd>SPACE</kbd> Play / Stop
        </span>
        <span>{keyPlay ? 'KEY PLAY ON' : '1–6 Switch channel'}</span>
        {showDeck && channel === 'chords' && <span>Double-click pad to audition</span>}
        <span>Drag knobs vertically · Double-click to reset</span>
        <MidiLabel />
      </footer>
    </main>
  );
}

export default App;
