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
import { hydrateStoreFromUrl, useLabStore } from './store/useLabStore';

export function App() {
  const activeView = useLabStore((s) => s.activeView);

  useEffect(() => {
    hydrateStoreFromUrl();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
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
      e.preventDefault();
      void audioEngine.toggle();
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
      <Oscilloscope active={activeView === 'perform'} />
      {activeView === 'perform' && (
        <>
          <Deck />
          <FxRack />
        </>
      )}
      {activeView === 'synth' && <SynthView />}
      {activeView === 'fx' && <FxRackView />}
      {activeView === 'mix' && <MixView />}
      <footer>
        <span>
          <kbd>SPACE</kbd> Play / Stop
        </span>
        <span>Double-click pad to audition</span>
        <span>Drag knobs vertically · Double-click to reset</span>
        <MidiLabel />
      </footer>
    </main>
  );
}

export default App;
