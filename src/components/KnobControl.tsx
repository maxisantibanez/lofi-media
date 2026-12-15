import React, { useCallback, useRef, useState } from 'react';

export interface KnobControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  scale?: 'linear' | 'log';
  bipolar?: boolean;
  formatValue?: (value: number) => string;
  onChange: (value: number) => void;
  size?: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArcFlag = Math.abs(endAngle - startAngle) > 180 ? 1 : 0;
  const sweepFlag = endAngle >= startAngle ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} ${sweepFlag} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const KnobControl: React.FC<KnobControlProps> = ({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  scale = 'linear',
  bipolar = false,
  formatValue,
  onChange,
  size = 96,
}) => {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startY: number; startNorm: number } | null>(null);

  const toNorm = useCallback(
    (v: number): number => {
      const clamped = clamp(v, min, max);
      if (scale === 'log' && min > 0 && max > min) {
        return Math.log(clamped / min) / Math.log(max / min);
      }
      return max > min ? (clamped - min) / (max - min) : 0;
    },
    [max, min, scale],
  );

  const fromNorm = useCallback(
    (norm: number): number => {
      const n = clamp(norm, 0, 1);
      let raw: number;
      if (scale === 'log' && min > 0 && max > min) {
        raw = min * Math.pow(max / min, n);
      } else {
        raw = min + n * (max - min);
      }
      if (step && step > 0) {
        raw = Math.round(raw / step) * step;
      }
      return clamp(raw, min, max);
    },
    [max, min, scale, step],
  );

  const norm = toNorm(value);
  const angle = -135 + norm * 270;
  const cx = size / 2;
  const cy = size / 2;
  const arcRadius = size * 0.415;
  const capRadius = size * 0.31;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startY: e.clientY,
      startNorm: norm,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const deltaY = dragRef.current.startY - e.clientY;
    const sensitivity = e.shiftKey ? 340 : 140;
    const nextNorm = clamp(
      dragRef.current.startNorm + deltaY / sensitivity,
      0,
      1,
    );
    onChange(fromNorm(nextNorm));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      dragRef.current = null;
      setDragging(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let nextNorm = norm;
    const delta = e.shiftKey ? 0.01 : 0.04;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      nextNorm = clamp(norm + delta, 0, 1);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      nextNorm = clamp(norm - delta, 0, 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      nextNorm = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      nextNorm = 1;
    } else {
      return;
    }
    onChange(fromNorm(nextNorm));
  };

  const formatted = formatValue ? formatValue(value) : value.toFixed(0);
  const trackPath = describeArc(cx, cy, arcRadius, -135, 135);
  const valuePath = bipolar
    ? Math.abs(norm - 0.5) > 0.01
      ? describeArc(cx, cy, arcRadius, 0, angle)
      : ''
    : norm > 0.005
      ? describeArc(cx, cy, arcRadius, -135, angle)
      : '';

  const tipStart = polarToCartesian(cx, cy, capRadius * 0.35, angle);
  const tipEnd = polarToCartesian(cx, cy, capRadius * 0.86, angle);

  return (
    <div className="dial">
      <span>{label}</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={handleKeyDown}
        title="Drag vertically to adjust · Shift for fine · Double-click to reset"
        aria-valuetext={formatted}
        className="rotor"
        data-drag={dragging}
        style={{ maxWidth: size }}
      >
        <div className="cap" />
        <svg viewBox={`0 0 ${size} ${size}`}>
          {Array.from({ length: 37 }, (_, i) => {
            const tickPos = i / 36;
            const lit = bipolar
              ? (norm >= 0.5 && i >= 18 && tickPos <= norm + 0.005) ||
                (norm < 0.5 && i <= 18 && tickPos >= norm - 0.005) ||
                i === 18
              : tickPos <= norm;
            return (
              <path
                key={i}
                transform={
                  'rotate(' + (-135 + i * 7.5) + ' ' + cx + ' ' + cy + ')'
                }
                d={'M' + cx + ' 1v' + (i % 3 ? 3 : 6)}
                stroke={lit ? 'var(--led)' : '#85888b'}
                strokeWidth={1.4}
              />
            );
          })}
          <path
            d={trackPath}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          {valuePath && (
            <path
              d={valuePath}
              fill="none"
              stroke="var(--led)"
              className="light"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          )}
          <line
            x1={tipStart.x}
            y1={tipStart.y}
            x2={tipEnd.x}
            y2={tipEnd.y}
            stroke={dragging ? 'var(--led)' : '#eceae4'}
            strokeWidth={3.5}
            className="light"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <span>{formatted}</span>
    </div>
  );
};
