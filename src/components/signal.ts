import { audioEngine } from '../engine/audioEngine';
import { useLabStore } from '../store/useLabStore';

export const modes = ['3D Wave', 'Harmonic Orb', 'OLED Scope'];
export const columns = 256;
export const rows = 56;

export class Signal {
  positions = new Float32Array(rows * columns * 3);
  level = 0;
  warmth = 0;
  brightness = 1;
  mode = 0;
  grain = 0;
  time = 0;
  x = 0;
  y = 0;
  aspect = 1;

  update(time: number, mode: number, pointerX: number, pointerY: number) {
    const { fx, activeSlotIndex, slots, selectedSlotId } =
      useLabStore.getState();
    const slot =
      slots[activeSlotIndex] ?? slots.find((s) => s.id === selectedSlotId);
    const samples = audioEngine.getWaveformData();
    let energy = 0;
    if (samples) for (const sample of samples) energy += sample * sample;
    const rms = Math.min(1, 4 * Math.sqrt(energy / (samples?.length || 1)));
    this.level += (rms - this.level) * (rms > this.level ? 0.65 : 0.14);
    const filter = Math.log(fx.lpfCutoffHz / 400) / Math.log(30);
    const firstChar = slot?.symbol.trim().toUpperCase().charCodeAt(0) || 65;
    const targetWarmth = Math.min(1, Math.max(0, (firstChar - 65) / 6));
    this.warmth += (targetWarmth - this.warmth) * 0.1;
    this.brightness = 0.65 + filter * 0.55 + this.level * 0.65;
    this.grain = fx.vinylNoise;
    this.mode = mode;
    this.time = time;
    this.x += (pointerX - this.x) * 0.08;
    this.y += (pointerY - this.y) * 0.08;

    const depth = 0.65 + fx.reverbWet * 0.6;
    const phase = 0.65 * Math.sin(time * 0.6) + this.warmth;
    let p = 0;
    for (let row = 0; row < (mode === 2 ? 1 : rows); row++) {
      const v = (row / (rows - 1)) * 2 - 1;
      const latitude = (v * Math.PI) / 2;
      const ripple = Math.sin(6 * v + time) * 0.08;
      for (let i = 0; i < columns; i++) {
        const u = (i / (columns - 1)) * 2 - 1;
        const sample = samples?.[i] ?? 0;
        let x = u * this.aspect,
          y = sample * 1.65,
          z = 0;
        if (mode !== 2) {
          const warp =
            fx.tapeWobble * 0.055 * Math.sin(17 * u + 4 * v + time * 3);
          if (mode === 0) {
            const a = u + warp + 0.16 * v;
            const envelope = Math.exp(-2.5 * a * a);
            const fold = Math.sin((8 + filter * 3) * a + phase + 2 * v);
            const crest = Math.cos(5 * a - 2.6 * v + time * 0.45);
            x *= 1.18;
            y =
              envelope *
                ((0.32 * fold + 0.22 * crest + ripple) *
                  (1 + this.level * 0.45) +
                  sample * 0.42) -
              0.29 * v * depth +
              warp;
            z = v * depth;
          } else {
            const angle = Math.PI * u + time * 0.23;
            const r =
              0.67 +
              0.09 * Math.cos(5 * angle + phase) * Math.cos(latitude * 3) +
              warp +
              sample * 0.23 +
              this.level * 0.1;
            x = r * Math.cos(latitude) * Math.sin(angle);
            y = r * Math.sin(latitude);
            z = r * Math.cos(latitude) * Math.cos(angle) * depth;
          }
        }
        this.positions[p++] = x;
        this.positions[p++] = y;
        this.positions[p++] = z;
      }
    }
  }
}

export function canvasDisplay(canvas: HTMLCanvasElement, signal: Signal) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  return {
    resize(w: number, h: number) {
      const ratio = Math.min(window.devicePixelRatio, 2);
      canvas.width = w * ratio;
      canvas.height = h * ratio;
    },
    draw() {
      const { width, height } = canvas;
      const { positions, mode, warmth, brightness } = signal;
      ctx.clearRect(0, 0, width, height);
      ctx.strokeStyle = `hsl(${176 - warmth * 18} 88% 65%)`;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth =
        Math.min(window.devicePixelRatio, 2) * (mode === 2 ? 1.7 : 1);
      for (let j = 0; j < (mode === 2 ? 1 : rows); j += 2) {
        ctx.globalAlpha = Math.min(
          1,
          brightness * (mode === 2 ? 1 : 0.23 + j / 120),
        );
        ctx.beginPath();
        for (let i = 0; i < columns; i++) {
          const p = (j * columns + i) * 3;
          const z = positions[p + 2];
          const scale = (height * 0.5) / (1 - z / 5);
          ctx.lineTo(
            width / 2 + (positions[p] + signal.x * z * 0.18) * scale,
            height / 2 - (positions[p + 1] + signal.y * z * 0.16) * scale,
          );
        }
        ctx.stroke();
      }
    },
    dispose() {
      canvas.width = 0;
    },
  };
}
