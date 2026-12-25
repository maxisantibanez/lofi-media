import { useEffect, useRef, useState } from 'react';
import { useLabStore } from '../store/useLabStore';
import { canvasDisplay, modes, Signal } from './signal';

export function Oscilloscope({ active = true }: { active?: boolean }) {
  const screen = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const mode = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const syncPlaybackRef = useRef<(() => void) | null>(null);
  const [view, setView] = useState(0);
  const playing = useLabStore((s) => s.isPlaying);
  const symbol = useLabStore((s) => s.slots[s.activeSlotIndex]?.symbol);
  useEffect(() => {
    const host = screen.current!;
    const bar = meter.current!;
    const signal = new Signal();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let display: ReturnType<typeof canvasDisplay>;
    let frame = 0,
      last = -Infinity,
      x = 0,
      y = 0,
      disposed = false;
    const render = (now: number) => {
      if (document.hidden || !activeRef.current || !display) {
        frame = 0;
        return;
      }
      frame = requestAnimationFrame(render);
      if (now - last < 15) return;
      last = now;
      signal.update(reduced?.matches ? 0 : now * 0.001, mode.current, x, y);
      display.draw();
      bar.style.transform = 'scaleX(' + Math.min(1, 0.01 + signal.level) + ')';
    };
    const resume = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!document.hidden && activeRef.current && display) {
        frame = requestAnimationFrame(render);
      }
    };
    const resize = () => {
      if (!activeRef.current) return;
      const w = host.clientWidth,
        h = host.clientHeight;
      if (w <= 0 || h <= 0) return;
      signal.aspect = w / h;
      display?.resize(w, h);
    };
    syncPlaybackRef.current = () => {
      if (activeRef.current) {
        resize();
        resume();
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const observer = window.ResizeObserver ? new ResizeObserver(resize) : null;
    observer?.observe(host);
    if (!observer) window.addEventListener('resize', resize);
    const move = (e: PointerEvent) => {
      if (reduced?.matches) return;
      const rect = host.getBoundingClientRect();
      x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      y = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    };
    const center = () => {
      x = y = 0;
    };
    const fallback = () => {
      if (disposed) return;
      display?.dispose();
      const canvas = document.createElement('canvas');
      host.replaceChildren(canvas);
      display = canvasDisplay(canvas, signal);
      resize();
      resume();
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      fallback();
    };
    async function start() {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
      if (!gl) return fallback();
      const { display3d } = await import('./display3d');
      if (disposed) return;
      display = display3d(canvas, gl, signal);
      canvas.addEventListener('webglcontextlost', onContextLost, { once: true });
      host.replaceChildren(canvas);
      resize();
      resume();
    }
    // Defer context creation until StrictMode has finished its setup/cleanup probe.
    queueMicrotask(() => {
      if (!disposed) void start().catch(() => fallback());
    });
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', center);
    document.addEventListener('visibilitychange', resume);
    return () => {
      disposed = true;
      syncPlaybackRef.current = null;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', resume);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', center);
      host.firstChild?.removeEventListener('webglcontextlost', onContextLost);
      display?.dispose();
      host.replaceChildren();
    };
  }, []);

  useEffect(() => {
    activeRef.current = active;
    syncPlaybackRef.current?.();
  }, [active]);

  return (
    <section
      className={active ? 'scope' : 'scope scope-hidden'}
      data-paused={String(!active)}
      aria-label="Signal monitor"
    >
      <div className="screen" ref={screen} />
      <div className="modes">
        {modes.map((name, i) => (
          <button
            key={name}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={view === i}
            onClick={() => {
              mode.current = i;
              setView(i);
            }}
          >
            {name.split(' ').find((word) => !/^(3d|harmonic|oled)$/i.test(word))}
          </button>
        ))}
      </div>
      <div className="readout">
        <span>
          <i />
          {playing ? 'Playing  ' + (symbol ?? '') : 'Standby'}
        </span>
        <span>
          OUT{' '}
          <div className="meter">
            <div ref={meter} />
          </div>
        </span>
      </div>
    </section>
  );
}
