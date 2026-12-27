import React, { useEffect, useMemo, useRef, useState } from 'react';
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

interface TraceSeries {
  values: number[];
  color: string;
  dashed?: boolean;
  fillAlpha?: number;
  step?: boolean;
}

interface TraceCanvasProps {
  height: number;
  label: string;
  unit: string;
  minY: number;
  maxY: number;
  series: TraceSeries[];
  zeroLine?: boolean;
  cursorIdx: number;
  onSeekIdx: (idx: number) => void;
  totalPoints: number;
  rightTag?: string;
}

/**
 * High-performance trace canvas:
 *  - Renders gridlines, axes, and full telemetry curves into a cached offscreen canvas
 *    ONLY when data/width/height changes.
 *  - Per 60fps animation frame: 1 blit (drawImage) + cursor hairline + value dots.
 *  - Only resizes GPU backing store when dimensions or DPR actually change.
 */
const TraceCanvas: React.FC<TraceCanvasProps> = React.memo(({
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
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 0 });
  const [width, setWidth] = useState(800);
  const draggingRef = useRef(false);

  const padL = 44;
  const padR = 14;
  const padT = 18;
  const padB = 14;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const nextW = Math.max(280, Math.floor(e.contentRect.width));
        setWidth((prev) => (prev === nextW ? prev : nextW));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-render static background layer (grid + series curves) ONLY when series/size changes
  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!bgCanvasRef.current) bgCanvasRef.current = document.createElement('canvas');
    const bg = bgCanvasRef.current;
    if (bg.width !== width * dpr || bg.height !== height * dpr) {
      bg.width = width * dpr;
      bg.height = height * dpr;
    }
    const ctx = bg.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cw = width - padL - padR;
    const ch = height - padT - padB;
    const xOf = (i: number) => padL + (i / Math.max(1, totalPoints - 1)) * cw;
    const yOf = (v: number) => {
      const clamped = Math.max(minY, Math.min(maxY, v));
      return padT + (1 - (clamped - minY) / Math.max(1e-6, maxY - minY)) * ch;
    };

    ctx.fillStyle = '#0c0c10';
    ctx.fillRect(0, 0, width, height);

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

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`${label} (${unit})`, padL + 4, 4);
  }, [height, label, maxY, minY, series, totalPoints, unit, width, zeroLine]);

  // Fast per-frame composite: blit cached background + draw cursor overlay ONLY
  useEffect(() => {
    const canvas = canvasRef.current;
    const bg = bgCanvasRef.current;
    if (!canvas || !bg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (sizeRef.current.w !== width || sizeRef.current.h !== height || sizeRef.current.dpr !== dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      sizeRef.current = { w: width, h: height, dpr };
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cw = width - padL - padR;
    const ch = height - padT - padB;
    const clampedIdx = Math.max(0, Math.min(totalPoints - 1, cursorIdx));
    const cx = padL + (clampedIdx / Math.max(1, totalPoints - 1)) * cw;
    const yOf = (v: number) => {
      const clamped = Math.max(minY, Math.min(maxY, v));
      return padT + (1 - (clamped - minY) / Math.max(1e-6, maxY - minY)) * ch;
    };

    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, height - padB);
    ctx.stroke();

    for (let i = 0; i < series.length; i++) {
      const s = series[i];
      const cy = yOf(s.values[clampedIdx] ?? 0);
      ctx.fillStyle = s.color;
      ctx.strokeStyle = '#0c0c10';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (rightTag) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#a1a1aa';
      ctx.fillText(rightTag, width - padR, 4);
    }
  }, [cursorIdx, height, maxY, minY, rightTag, series, totalPoints, width]);

  const seekFromEvent = (clientX: number, rect: DOMRect) => {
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
          if (draggingRef.current) seekFromEvent(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        onMouseUp={() => (draggingRef.current = false)}
        onMouseLeave={() => (draggingRef.current = false)}
      />
    </div>
  );
});

export const TelemetryCharts: React.FC<TelemetryChartsProps> = ({
  aligned,
  driverA,
  driverB,
  colorA,
  colorB,
  cursorIdx,
  onSeekIdx,
}) => {
  // Zero per-frame allocations: extract all series arrays & bounds once per aligned lap
  const precomputed = useMemo(() => {
    const speedA = aligned.samplesA.map((s) => s.speed);
    const speedB = aligned.samplesB.map((s) => s.speed);
    const thrA = aligned.samplesA.map((s) => s.throttle);
    const thrB = aligned.samplesB.map((s) => s.throttle);
    const brkA = aligned.samplesA.map((s) => s.brake);
    const brkB = aligned.samplesB.map((s) => s.brake);
    const gearA = aligned.samplesA.map((s) => s.gear);
    const gearB = aligned.samplesB.map((s) => s.gear);

    let minSpd = Infinity;
    for (let i = 0; i < speedA.length; i++) {
      if (speedA[i] < minSpd) minSpd = speedA[i];
      if (speedB[i] < minSpd) minSpd = speedB[i];
    }
    let maxD = 0.25;
    for (let i = 0; i < aligned.delta.length; i++) {
      const a = Math.abs(aligned.delta[i]);
      if (a > maxD) maxD = a;
    }

    return {
      minSpeed: Math.max(40, minSpd - 15),
      maxDelta: maxD * 1.1,
      speedSeries: [
        { values: speedA, color: colorA, fillAlpha: 0.08 },
        { values: speedB, color: colorB, fillAlpha: 0.06 },
      ] as TraceSeries[],
      deltaSeriesA: [{ values: aligned.delta, color: colorA, fillAlpha: 0.16 }] as TraceSeries[],
      deltaSeriesB: [{ values: aligned.delta, color: colorB, fillAlpha: 0.16 }] as TraceSeries[],
      thrSeries: [
        { values: thrA, color: colorA, fillAlpha: 0.12 },
        { values: thrB, color: colorB, dashed: true },
      ] as TraceSeries[],
      brkSeries: [
        { values: brkA, color: colorA, fillAlpha: 0.18 },
        { values: brkB, color: colorB, dashed: true },
      ] as TraceSeries[],
      gearSeries: [
        { values: gearA, color: colorA, step: true },
        { values: gearB, color: colorB, step: true, dashed: true },
      ] as TraceSeries[],
    };
  }, [aligned, colorA, colorB]);

  const n = aligned.samplesA.length;
  const idx = Math.min(n - 1, Math.max(0, cursorIdx));
  const sa = aligned.samplesA[idx];
  const sb = aligned.samplesB[idx];
  const curDelta = aligned.delta[idx];

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="panel-header" style={{ marginBottom: 2 }}>
        <div>
          <div className="panel-title">Synchronized telemetry channels</div>
          <div className="panel-sub">Drag across any trace to scrub both F1 cars live</div>
        </div>
        <div className="mono" style={{ fontSize: 11, display: 'flex', gap: 12 }}>
          <span style={{ color: colorA }}>■ {driverA.name_acronym}</span>
          <span style={{ color: colorB }}>■ {driverB.name_acronym}</span>
        </div>
      </div>

      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <span className="mono" style={{ fontSize: 9.5, color: '#71717a', letterSpacing: '0.06em' }}>
            24 mini-sector battle map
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
        minY={precomputed.minSpeed}
        maxY={aligned.maxSpeed + 12}
        series={precomputed.speedSeries}
        cursorIdx={idx}
        onSeekIdx={onSeekIdx}
        totalPoints={n}
        rightTag={`${driverA.name_acronym} ${Math.round(sa.speed)}  |  ${driverB.name_acronym} ${Math.round(sb.speed)}`}
      />

      <TraceCanvas
        height={104}
        label={`DELTA (${driverA.name_acronym} - ${driverB.name_acronym})`}
        unit="SEC · ↓ AHEAD"
        minY={-precomputed.maxDelta}
        maxY={precomputed.maxDelta}
        zeroLine
        series={curDelta <= 0 ? precomputed.deltaSeriesA : precomputed.deltaSeriesB}
        cursorIdx={idx}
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
          series={precomputed.thrSeries}
          cursorIdx={idx}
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
          series={precomputed.brkSeries}
          cursorIdx={idx}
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
        series={precomputed.gearSeries}
        cursorIdx={idx}
        onSeekIdx={onSeekIdx}
        totalPoints={n}
        rightTag={`G${sa.gear} | G${sb.gear}`}
      />
    </div>
  );
};
