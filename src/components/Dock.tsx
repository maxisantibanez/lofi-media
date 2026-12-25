import { useRef } from 'react';
import { channelKind, useLabStore } from '../store/useLabStore';
import { BendView } from './BendView';
import { Deck } from './Deck';
import { FxRack } from './FxRack';
import { FxRackView } from './fx/FxRackView';
import { MIN_DOCK, useLayout } from './layout';
import { MixView } from './MixView';
import { SynthView } from './SynthView';
import { ViewBar } from './ViewBar';

/** Editor of the selected track, under the arrangement. */
export function Dock() {
  const channel = useLabStore((s) => s.activeChannel);
  const kind = useLabStore((s) => channelKind(s.song, s.activeChannel));
  const view = useLabStore((s) => s.channelSubView);
  const { dock, dockHeight } = useLayout();
  const drag = useRef<{ y: number; height: number } | null>(null);
  const resize = (height: number) =>
    useLayout.setState({
      dock: 'open',
      dockHeight: Math.round(Math.max(MIN_DOCK, Math.min(innerHeight * 0.72, height))),
    });
  return (
    <section
      className="dock-panel"
      data-mode={dock}
      style={dock === 'open' ? { height: dockHeight } : undefined}
      aria-label="Editor"
    >
      <div
        className="dock-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Editor height"
        aria-valuenow={dockHeight}
        aria-valuemin={MIN_DOCK}
        tabIndex={0}
        title="Drag to resize the editor"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const { height } = e.currentTarget.parentElement!.getBoundingClientRect();
          drag.current = { y: e.clientY, height };
        }}
        onPointerMove={(e) => {
          if (drag.current) resize(drag.current.height + drag.current.y - e.clientY);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={(e) => {
          const step = { ArrowUp: 24, ArrowDown: -24 }[e.key];
          if (!step) return;
          e.preventDefault();
          resize(dockHeight + step);
        }}
      />
      <ViewBar />
      {dock !== 'closed' && (
        <div className="dock" data-view={kind === 'mix' ? 'mix' : view}>
          {kind !== 'mix' && (view === 'main' || view === 'roll') && (
            <Deck key={channel} />
          )}
          {view === 'synth' &&
            (kind === 'chords' || kind === 'bass' || kind === 'melody') && (
              <SynthView key={channel} track={channel} />
            )}
          {view === 'bend' && kind === 'chords' && <BendView />}
          {view === 'feel' && channel === 'master' && <FxRack />}
          {view === 'fx' && channel !== 'mix' && (
            <FxRackView key={channel} selectedBus={channel} />
          )}
          {channel === 'mix' && <MixView />}
        </div>
      )}
    </section>
  );
}
