import { useEffect } from 'react';
import { ChordEditor } from './components/ChordEditor';
import { ChordGrid } from './components/ChordGrid';
import { FxRack } from './components/FxRack';
import { Oscilloscope } from './components/Oscilloscope';
import { TransportBar } from './components/TransportBar';
import { audioEngine } from './engine/audioEngine';
import { hydrateStoreFromUrl } from './store/useLabStore';

export function App() {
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
      <TransportBar />
      <Oscilloscope />
      <ChordEditor />
      <ChordGrid />
      <FxRack />
      <footer>
        <span>
          <kbd>SPACE</kbd> Play / Stop
        </span>
        <span>Double-click pad to audition</span>
        <span>Drag knobs vertically · Double-click to reset</span>
        <b>2-TRACK MIDI &nbsp; / &nbsp; CHORDS + BASS</b>
      </footer>
    </main>
  );
}

export default App;
