import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { useLabStore } from '../store/useLabStore';

export const Oscilloscope: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isPlaying = useLabStore((s) => s.isPlaying);
  const lpfCutoffHz = useLabStore((s) => s.fx.lpfCutoffHz);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(200, Math.floor(rect.width));
      const height = Math.max(110, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(container);

    let rafId = 0;
    const render = () => {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.width / dpr;
        const h = canvas.height / dpr;
        const midY = h / 2;

        ctx.fillStyle = '#0c0d0f';
        ctx.fillRect(0, 0, w, h);

        // Hardware graticule grid
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 1; i < 4; i++) {
          const y = (h / 4) * i;
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
        }
        for (let i = 1; i < 8; i++) {
          const x = (w / 8) * i;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        ctx.stroke();

        // Center zero axis
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(w, midY);
        ctx.stroke();

        const samples = audioEngine.getWaveformData();

        ctx.save();
        ctx.lineWidth = 1.75;
        ctx.strokeStyle = '#f59e0b';
        ctx.shadowColor = 'rgba(245, 158, 11, 0.45)';
        ctx.shadowBlur = 7;
        ctx.beginPath();

        if (samples && samples.length > 0) {
          const len = samples.length;
          for (let i = 0; i < len; i++) {
            const x = (i / (len - 1)) * w;
            const amp = Math.max(-1, Math.min(1, samples[i]));
            const y = midY - amp * (h * 0.42);
            if (i === 0) {
              ctx.moveTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
          }
        } else {
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
          ctx.shadowBlur = 0;
          ctx.moveTo(0, midY);
          ctx.lineTo(w, midY);
        }

        ctx.stroke();
        ctx.restore();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, []);

  return (
    <section className="hw-faceplate flex flex-col justify-between rounded-lg p-3.5">
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block h-2 w-2 rounded-full transition-colors ${
              isPlaying ? 'led-glow-amber' : 'bg-[#363a42]'
            }`}
          />
          <span className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#eceae4]">
            Scope // Out
          </span>
        </div>
        <span className="text-[10px] tracking-[0.12em] uppercase text-[#868b94] tabular-nums">
          {isPlaying ? 'SIGNAL ACTIVE' : 'STANDBY'} · LPF {(lpfCutoffHz / 1000).toFixed(1)}k
        </span>
      </div>

      <div
        ref={containerRef}
        className="hw-well relative h-32 w-full overflow-hidden rounded border border-white/10"
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
    </section>
  );
};
