import React, { useEffect, useRef, useState } from 'react';
import type { AlignedTelemetry, OpenF1Driver } from '../types/f1';
import { hexToRgba } from '../utils/f1Helpers';

interface TelemetryChartsProps {
  aligned: AlignedTelemetry;
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  colorA: string;
  colorB: string;
  cursorIdx: number;
  onSeekIdx: (idx: number) => void;
}

interface TraceCanvasProps {
  height: number;
  label: string;
  unit: string;
  minY: number;
  maxY: number;
  series: {
    values: number[];
    color: string;
    dashed?: boolean;
    fillAlpha?: number;
    step?: boolean;
  }[];
  zeroLine?: boolean;
  cursorIdx: number;
  onSeekIdx: (idx: number) => void;
  totalPoints: number;
  rightTag?: string;
}

const TraceCanvas: React.FC<TraceCanvasProps> = ({
  height,
  label,
  unit,
  minY,
  maxY,
  series,
  zeroLine = false,
  cursorIdx,
  onSeekIdx,
  totalPoints,
  rightTag,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(800);
  const draggingRef = useRef(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setWidth(Math.max(280, Math.floor(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padL = 44;
    const padR = 14;
    const padT = 18;
    const padB = 14;
    const cw = width - padL - padR;
    const ch = height - padT - padB;

    ctx.fillStyle = '#0c0c10';
    ctx.fillRect(0, 0, width, height);

    const xOf = (i: number) => padL + (i / Math.max(1, totalPoints - 1)) * cw;
    const yOf = (v: number) => {
      const clamped = Math.max(minY, Math.min(maxY, v));
      return padT + (1 - (clamped - minY) / Math.max(1e-6, maxY - minY)) * ch;
    };

    // Gridlines
    ctx.strokeStyle = 'rgba(148,163,184,0.09)';
    ctx.lineWidth = 1;
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#71717a';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const ticks = 3;
    for (let t = 0; t <= ticks; t++) {
      const v = minY + ((maxY - minY) * t) / ticks;
      const y = yOf(v);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      const txt = zeroLine ? (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)) : Math.round(v).toString();
      ctx.fillText(txt, padL - 6, y);
    }

    if (zeroLine) {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.setLineDash([4, 4]);
      const zy = yOf(0);
      ctx.beginPath();
      ctx.moveTo(padL, zy);
      ctx.lineTo(width - padR, zy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Series
    series.forEach((s) => {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < s.values.length; i++) {
        const x = xOf(i);
        const y = yOf(s.values[i]);
        if (i === 0) ctx.moveTo(x, y);
        else if (s.step) {
          ctx.lineTo(x, yOf(s.values[i - 1]));
          ctx.lineTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      if (s.dashed) ctx.setLineDash([5, 3]);
      ctx.stroke();

      if (s.fillAlpha && s.fillAlpha > 0) {
        const baseY = zeroLine ? yOf(0) : yOf(minY);
        ctx.lineTo(xOf(s.values.length - 1), baseY);
        ctx.lineTo(xOf(0), baseY);
        ctx.closePath();
        ctx.fillStyle = hexToRgba(s.color, s.fillAlpha);
        ctx.fill();
      }
      ctx.restore();
    });

    // Cursor line & glowing value dots
    const cx = xOf(Math.max(0, Math.min(totalPoints - 1, cursorIdx)));
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, height - padB);
    ctx.stroke();

    series.forEach((s) => {
      const val = s.values[Math.max(0, Math.min(s.values.length - 1, cursorIdx))];
      const cy = yOf(val);
      ctx.fillStyle = s.color;
      ctx.strokeStyle = '#0c0c10';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Top-left label
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`${label} (${unit})`, padL + 4, 4);

    if (rightTag) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#a1a1aa';
      ctx.fillText(rightTag, width - padR, 4);
    }
  }, [cursorIdx, height, label, maxY, minY, rightTag, series, totalPoints, unit, width, zeroLine]);

  const seekFromEvent = (clientX: number, rect: DOMRect) => {
    const padL = 44;
    const padR = 14;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
    onSeekIdx(Math.round(frac * (totalPoints - 1)));
  };

  return (
    <div ref={wrapRef} style={{ borderRadius: 9, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
      <canvas
        ref={canvasRef}
        style={{ display: 'block', width: '100%', cursor: 'ew-resize' }}
        onMouseDown={(e) => {
          draggingRef.current = true;
          seekFromEvent(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        onMouseMove={(e) => {
          if (draggingRef.current) {
            seekFromEvent(e.clientX, e.currentTarget.getBoundingClientRect());
          }
        }}
        onMouseUp={() => (draggingRef.current = false)}
        onMouseLeave={() => (draggingRef.current = false)}
      />
    </div>
  );
};

export const TelemetryCharts: React.FC<TelemetryChartsProps> = ({
  aligned,
  driverA,
  driverB,
  colorA,
  colorB,
  cursorIdx,
  onSeekIdx,
}) => {
  const n = aligned.samplesA.length;
  const maxDelta = Math.max(0.25, ...aligned.delta.map((d) => Math.abs(d))) * 1.1;
  const sa = aligned.samplesA[Math.min(n - 1, Math.max(0, cursorIdx))];
  const sb = aligned.samplesB[Math.min(n - 1, Math.max(0, cursorIdx))];
  const curDelta = aligned.delta[Math.min(n - 1, Math.max(0, cursorIdx))];

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="panel-header" style={{ marginBottom: 2 }}>
        <div>
          <div className="panel-title">
            <span className="accent-bar" />
            <span>Synchronized Telemetry Channels</span>
          </div>
          <div className="panel-sub">Drag across any trace to scrub both F1 cars live</div>
        </div>
        <div className="mono" style={{ fontSize: 11, display: 'flex', gap: 12 }}>
          <span style={{ color: colorA }}>■ {driverA.name_acronym}</span>
          <span style={{ color: colorB }}>■ {driverB.name_acronym}</span>
        </div>
      </div>

      {/* Mini-Sector Dominance Strip (24 micro-sectors) */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <span className="mono" style={{ fontSize: 9.5, color: '#71717a', letterSpacing: '0.08em' }}>
            24 MINI-SECTOR BATTLE MAP (CLICK TO JUMP)
          </span>
          <span className="mono" style={{ fontSize: 9.5, color: '#a1a1aa' }}>
            {Math.round(sa.distMeters)}m / {Math.round(aligned.trackLength)}m
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${aligned.miniSectors.length}, 1fr)`, gap: 2, height: 14 }}>
          {aligned.miniSectors.map((ms, i) => {
            const active = sa.normDist >= ms.startNorm && sa.normDist <= ms.endNorm;
            const bg = ms.winner === 'A' ? colorA : ms.winner === 'B' ? colorB : '#334155';
            return (
              <button
                key={i}
                onClick={() => onSeekIdx(Math.round(((ms.startNorm + ms.endNorm) / 2) * (n - 1)))}
                title={`Mini-sector ${i + 1}: ${ms.winner === 'A' ? driverA.name_acronym : ms.winner === 'B' ? driverB.name_acronym : 'Tie'} (${Math.abs(ms.deltaSec).toFixed(3)}s)`}
                style={{
                  border: active ? '1.5px solid #fff' : 'none',
                  borderRadius: 2,
                  background: bg,
                  opacity: active ? 1 : 0.78,
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            );
          })}
        </div>
      </div>

      <TraceCanvas
        height={132}
        label="SPEED"
        unit="KM/H"
        minY={Math.max(40, Math.min(...aligned.samplesA.map((s) => s.speed), ...aligned.samplesB.map((s) => s.speed)) - 15)}
        maxY={aligned.maxSpeed + 12}
        series={[
          { values: aligned.samplesA.map((s) => s.speed), color: colorA, fillAlpha: 0.08 },
          { values: aligned.samplesB.map((s) => s.speed), color: colorB, fillAlpha: 0.06 },
        ]}
        cursorIdx={cursorIdx}
        onSeekIdx={onSeekIdx}
        totalPoints={n}
        rightTag={`${driverA.name_acronym} ${Math.round(sa.speed)}  |  ${driverB.name_acronym} ${Math.round(sb.speed)}`}
      />

      <TraceCanvas
        height={104}
        label={`DELTA (${driverA.name_acronym} - ${driverB.name_acronym})`}
        unit="SEC · ↓ AHEAD"
        minY={-maxDelta}
        maxY={maxDelta}
        zeroLine
        series={[{ values: aligned.delta, color: curDelta <= 0 ? colorA : colorB, fillAlpha: 0.16 }]}
        cursorIdx={cursorIdx}
        onSeekIdx={onSeekIdx}
        totalPoints={n}
        rightTag={`${curDelta <= 0 ? driverA.name_acronym : driverB.name_acronym} ahead by ${Math.abs(curDelta).toFixed(3)}s`}
      />

      <div className="two-col" style={{ gap: 10 }}>
        <TraceCanvas
          height={98}
          label="THROTTLE"
          unit="%"
          minY={0}
          maxY={105}
          series={[
            { values: aligned.samplesA.map((s) => s.throttle), color: colorA, fillAlpha: 0.12 },
            { values: aligned.samplesB.map((s) => s.throttle), color: colorB, dashed: true },
          ]}
          cursorIdx={cursorIdx}
          onSeekIdx={onSeekIdx}
          totalPoints={n}
          rightTag={`${Math.round(sa.throttle)}% | ${Math.round(sb.throttle)}%`}
        />
        <TraceCanvas
          height={98}
          label="BRAKE"
          unit="%"
          minY={0}
          maxY={105}
          series={[
            { values: aligned.samplesA.map((s) => s.brake), color: colorA, fillAlpha: 0.18 },
            { values: aligned.samplesB.map((s) => s.brake), color: colorB, dashed: true },
          ]}
          cursorIdx={cursorIdx}
          onSeekIdx={onSeekIdx}
          totalPoints={n}
          rightTag={`${Math.round(sa.brake)}% | ${Math.round(sb.brake)}%`}
        />
      </div>

      <TraceCanvas
        height={84}
        label="GEAR"
        unit="1–8"
        minY={0}
        maxY={8.5}
        series={[
          { values: aligned.samplesA.map((s) => s.gear), color: colorA, step: true },
          { values: aligned.samplesB.map((s) => s.gear), color: colorB, step: true, dashed: true },
        ]}
        cursorIdx={cursorIdx}
        onSeekIdx={onSeekIdx}
        totalPoints={n}
        rightTag={`G${sa.gear} | G${sb.gear}`}
      />
    </div>
  );
};
