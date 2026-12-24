import { useEffect } from 'react';
import { BendView } from './components/BendView';
import { Deck, MidiLabel } from './components/Deck';
import { KeyboardPlayController } from './components/KeyboardPlayController';
import { MixView } from './components/MixView';
import { Oscilloscope } from './components/Oscilloscope';
import { SynthView } from './components/SynthView';
import { Timeline } from './components/Timeline';
import { TransportBar } from './components/TransportBar';
import { ViewBar } from './components/ViewBar';
import { FxRackView } from './components/fx/FxRackView';
import { audioEngine } from './engine/audioEngine';
import { clearHistory, redo, undo } from './store/history';
import { hydrateStoreFromUrl, STUDIO_CHANNELS, useLabStore } from './store/useLabStore';

/** Controls that answer Space themselves once the keyboard has reached them. */
const SPACE_CONTROLS =
  'button, a[href], summary, [role="slider"], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="checkbox"], [role="switch"]';

export function App() {
  const channel = useLabStore((s) => s.activeChannel);
  const view = useLabStore((s) => s.channelSubView);
  const showDeck = channel !== 'mix' && view === 'main';
  const keyPlay = useLabStore((s) => s.keyboardPlayEnabled);

  useEffect(() => {
    if (hydrateStoreFromUrl()) clearHistory();
  }, []);

  useEffect(() => {
    // :focus-visible can turn on at the key press itself, so track how focus arrived.
    let pointer = false;
    let mouseFocus = false;
    let returning = false;
    let spaceHeld = false;
    const handlePointerDown = () => {
      pointer = mouseFocus = true;
      returning = false;
    };
    const handleAnyKey = () => {
      pointer = returning = false;
    };
    const handleFocusIn = () => {
      // Coming back to the window restores the old focus, whichever way it was set.
      if (!returning) mouseFocus = pointer;
      returning = false;
    };
    const handleWindowBlur = () => {
      returning = true;
      spaceHeld = false;
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceHeld) return;
      // Buttons are activated when Space is released.
      e.preventDefault();
      spaceHeld = false;
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && e.repeat && spaceHeld) e.preventDefault();
      if (e.defaultPrevented || e.altKey || e.isComposing) return;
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
      if (e.ctrlKey || e.metaKey) {
        const letter = e.key.toLowerCase();
        if (letter !== 'z' && letter !== 'y') return;
        e.preventDefault();
        if (letter === 'y' || e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.repeat) return;
      const state = useLabStore.getState();
      if (e.code === 'Space') {
        const control = target?.closest?.(SPACE_CONTROLS);
        if (control && !mouseFocus) {
          // A slider has no Space action, and the page must not scroll under it.
          if (control.getAttribute('role') === 'slider') e.preventDefault();
          return;
        }
        e.preventDefault();
        spaceHeld = true;
        void audioEngine.toggle();
      } else if (/^[1-6]$/.test(e.key) && !state.keyboardPlayEnabled) {
        e.preventDefault();
        state.setActiveChannel(STUDIO_CHANNELS[Number(e.key) - 1]);
      } else if (e.key.toLowerCase() === 'l' && !state.keyboardPlayEnabled) {
        useLabStore.setState({ loop: { ...state.loop, enabled: !state.loop.enabled } });
      } else if (e.key.toLowerCase() === 'c' && !state.keyboardPlayEnabled) {
        useLabStore.setState({ metronome: !state.metronome });
      }
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleAnyKey, true);
    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleAnyKey, true);
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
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
      <div className="stage">
        <Timeline />
        <Oscilloscope />
      </div>
      <ViewBar />
      <div className="dock">
      {showDeck && <Deck key={channel} />}
      {view === 'synth' && (channel === 'chords' || channel === 'bass' || channel === 'melody') &&
        <SynthView key={channel} track={channel} />}
      {view === 'bend' && channel === 'chords' && <BendView />}
      {view === 'fx' && channel !== 'mix' && <FxRackView key={channel} selectedBus={channel} />}
      {channel === 'mix' && <MixView />}
      </div>
      <footer>
        <span>
          <kbd>SPACE</kbd> Play / Stop
        </span>
        <span>{keyPlay ? 'KEY PLAY ON' : '1–6 Switch channel · L Loop · C Click'}</span>
        <span>Ctrl+Z Undo · Ctrl+Y Redo</span>
        {showDeck && channel === 'chords' && <span>Double-click pad to audition</span>}
        <span>Drag knobs vertically · Double-click to reset</span>
        <MidiLabel />
      </footer>
    </main>
  );
}

export default App;
