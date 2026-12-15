import { useEffect, useRef } from 'react';
import { audioEngine } from '../../engine/audioEngine';
import { computeEqCurve } from '../../engine/fx/plugins/eq';
import type { FxInstance, FxBusId } from '../../types/fx';

interface Props {
  bus: FxBusId;
  instance: FxInstance;
}

function LiveMeter({ bus, instance: { id, type, enabled } }: Props) {
  const path = useRef<SVGPathElement>(null);
  const readout = useRef<SVGTextElement>(null);
  const stereo = type === 'stereo-imager';
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const tick = () => {
      if (!path.current || !readout.current) return;
      frame = requestAnimationFrame(tick);
      if (document.hidden) return;
      if (stereo) {
        const data = audioEngine.getFxStereoTelemetry(bus, id);
        const l = data?.samplesL,
          r = data?.samplesR;
        if (!data || !l || !r) return;
        let d = '';
        for (let i = 0; i < l.length; i += 2)
          d += `${i ? 'L' : 'M'}${Math.round(80 + 70 * (l[i] - r[i]))} ${Math.round(40 - 70 * (l[i] + r[i]))}`;
        path.current.setAttribute('d', d);
        readout.current.textContent = `R ${data.correlation.toFixed(2)}`;
      } else {
        const reduction = audioEngine.getFxTelemetry(bus, id);
        path.current.setAttribute('d', `M8 38H${8 + 184 * reduction}`);
        readout.current.textContent = `${(-24 * reduction).toFixed(1)} dB`;
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [id, bus, enabled, stereo]);
  return (
    <svg viewBox={stereo ? '0 0 200 80' : '0 0 200 56'}>
      {stereo ? (
        <path
          d="M40 0L120 80M40 80L120 0M80 0V80M40 40H120"
          stroke="#ffffff38"
        />
      ) : (
        <>
          <text x="8" y="17">
            GAIN REDUCTION
          </text>
          <path
            d="M8 38H192"
            stroke="#fffa"
            opacity=".15"
            strokeWidth="14"
            strokeDasharray="4 2"
          />
        </>
      )}
      <path
        key={String(enabled)}
        ref={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={stereo ? 1 : 14}
        strokeDasharray={stereo ? undefined : '4 2'}
      />
      <text
        key={enabled ? 'live' : 'off'}
        x="192"
        y="17"
        textAnchor="end"
        ref={readout}
      >
        {enabled ? (stereo ? 'R 0.00' : '0.0 dB') : 'OFF'}
      </text>
    </svg>
  );
}

export function StudioFace(props: Props) {
  const { type, params: p } = props.instance;
  const plot = (fn: (x: number) => number) =>
    Array.from(
      { length: 100 },
      (_, i) => `${2 * i},${34 - 26 * fn(i / 99)}`,
    ).join(' ');
  function trace() {
    switch (type) {
      case 'eq':
        return computeEqCurve(p, 100)
          .map((db, i) => `${2 * i},${34 - 2 * db}`)
          .join(' ');
      case 'auto-filter':
        return plot(
          (x) =>
            0.75 -
            1.5 / (1 + Math.exp(-22 * (x - Math.log(p.cutoff / 60) / 6))) +
            p.resonance *
              0.045 *
              Math.exp(-400 * (x - Math.log(p.cutoff / 60) / 6) ** 2),
        );
      case 'transient-shaper':
        return plot(
          (x) =>
            Math.sin(x * 190) *
            ((1 + p.attack) * 0.45 * Math.exp(-20 * x) +
              0.32 * (1 + p.sustain) * Math.exp(-1.6 * x)),
        );
      case 'phaser':
        return plot(
          (x) =>
            Math.cos((p.stages ? 6 : 4) * Math.PI * x) * (0.45 + p.depth * 0.4),
        );
      default:
        return plot((x) => Math.sin(x * (7 + p.rate * 2)) * (p.depth ?? 0.5));
    }
  }
  return (
    <div className="fx-visual studio-face" aria-hidden="true">
      {type === 'compressor' || type === 'stereo-imager' ? (
        <LiveMeter {...props} />
      ) : type === 'vinyl-noise' ? (
        <div className="record">
          <i />
          <span>
            {['33 RPM', 'TAPE HISS', 'RAIN', 'ROOM'][p.texture]}
            <small>{p.follow ? 'AUTO LEVEL' : 'CONTINUOUS'}</small>
          </span>
        </div>
      ) : (
        <svg viewBox="0 0 200 68">
          <path
            d="M0 34H200M50 0V68M100 0V68M150 0V68"
            stroke="#ffffff27"
            strokeDasharray="2 3"
          />
          {(type === 'juno-chorus' || type === 'tremolo-autopan') && (
            <polyline
              points={plot(
                (x) =>
                  Math.sin(
                    x * (7 + p.rate * 2) +
                      (type === 'juno-chorus'
                        ? p.mode
                          ? 2
                          : 1
                        : ((p.mode ? 180 - p.phase : p.phase) * Math.PI) / 180),
                  ) * p.depth,
              )}
              stroke="#ff856b"
              fill="none"
            />
          )}
          <polyline
            points={trace()}
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      )}
    </div>
  );
}
