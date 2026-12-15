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
      if (e.code !== 'Space') return;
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
    <div className="min-h-screen bg-[#0e0f11] px-3 py-4 text-[#eceae4] sm:px-6 sm:py-6">
      <main className="hw-chassis mx-auto flex max-w-6xl flex-col gap-3.5 rounded-xl p-3.5 sm:p-5">
        <TransportBar />

        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <ChordGrid />
          </div>
          <div className="lg:col-span-5">
            <ChordEditor />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <FxRack />
          </div>
          <div className="lg:col-span-4">
            <Oscilloscope />
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[10px] tracking-[0.14em] uppercase text-[#868b94]">
          <span>SPACE: PLAY / STOP · DBL-CLICK PAD: AUDITION · DRAG KNOBS VERTICALLY</span>
          <span>2-TRACK MIDI FORMAT 1 // CHORDS + BASS</span>
        </footer>
      </main>
    </div>
  );
}

export default App;
