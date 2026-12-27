import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { AlignedTelemetry, OpenF1Driver } from '../types/f1';
import {
  analyzeAllCorners,
  buildLapDrivingProfile,
  type CornerAnalysis,
} from '../utils/cornerAnalysis';
import { formatDelta, hexToRgba } from '../utils/f1Helpers';

interface CornerLabViewProps {
  aligned: AlignedTelemetry;
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  colorA: string;
  colorB: string;
  selectedLap: number;
  initialCornerNumber?: number | null;
}

type LineColorMode = 'team' | 'pedals';

function drawZoomedCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  color: string,
  label: string,
  brake: number,
  throttle: number,
  drsActive: boolean,
  steerAngle: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Team glow halo
  const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
  aura.addColorStop(0, hexToRgba(drsActive ? '#38bdf8' : color, 0.45));
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();

  // Brake glow flare
  if (brake > 12) {
    const heat = Math.min(1, brake / 100);
    const bg = ctx.createRadialGradient(-16, 0, 1, -16, 0, 16);
    bg.addColorStop(0, `rgba(255,70,40,${0.95 * heat})`);
    bg.addColorStop(1, 'rgba(255,0,0,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(-16, 0, 16, 0, Math.PI * 2);
    ctx.fill();
  } else if (throttle > 85) {
    // Subtle green/cyan power glow
    const tg = ctx.createRadialGradient(-16, 0, 1, -16, 0, 11);
    tg.addColorStop(0, drsActive ? 'rgba(56,189,248,0.65)' : 'rgba(34,197,94,0.45)');
    tg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(-16, 0, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  const steerRad = Math.max(-0.34, Math.min(0.34, steerAngle * 0.34));

  // Front wheels (steered!)
  [-7.8, 7.8].forEach((wy) => {
    ctx.save();
    ctx.translate(9, wy);
    ctx.rotate(steerRad);
    ctx.fillStyle = '#0f1218';
    ctx.strokeStyle = '#71717a';
    ctx.lineWidth = 0.8;
    ctx.fillRect(-4, -2.1, 8, 4.2);
    ctx.strokeRect(-4, -2.1, 8, 4.2);
    if (brake > 15) {
      ctx.fillStyle = `rgba(249,115,22,${Math.min(1, brake / 90)})`;
      ctx.fillRect(-2, wy < 0 ? 1.4 : -2.2, 4, 1.1);
    }
    ctx.restore();
  });

  // Rear wheels
  ctx.fillStyle = '#0f1218';
  ctx.strokeStyle = '#71717a';
  ctx.lineWidth = 0.8;
  ctx.fillRect(-13.5, -10.5, 8.8, 4.5);
  ctx.strokeRect(-13.5, -10.5, 8.8, 4.5);
  ctx.fillRect(-13.5, 6.0, 8.8, 4.5);
  ctx.strokeRect(-13.5, 6.0, 8.8, 4.5);

  // Chassis
  ctx.fillStyle = color;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(19, 0);
  ctx.lineTo(11, -3);
  ctx.lineTo(2, -6.5);
  ctx.lineTo(-10, -5.5);
  ctx.lineTo(-15.5, -3);
  ctx.lineTo(-15.5, 3);
  ctx.lineTo(-10, 5.5);
  ctx.lineTo(2, 6.5);
  ctx.lineTo(11, 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front & rear wings
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(14, -9.8, 2.8, 19.6);
  ctx.fillStyle = drsActive ? '#38bdf8' : '#0f172a';
  ctx.strokeStyle = drsActive ? '#bae6fd' : color;
  ctx.lineWidth = 0.9;
  ctx.fillRect(-16.5, -8.2, 3.2, 16.4);
  ctx.strokeRect(-16.5, -8.2, 3.2, 16.4);

  // Helmet
  ctx.fillStyle = '#0b0b0e';
  ctx.beginPath();
  ctx.ellipse(-1, 0, 3.8, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-0.2, 0, 1.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Floating pill label
  ctx.save();
  ctx.font = '700 10px "JetBrains Mono", monospace';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(7,9,14,0.9)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x - tw / 2 - 5, y - 31, tw + 10, 16, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y - 23);
  ctx.restore();
}

function pedalColor(brake: number, throttle: number): string {
  if (brake >= 15) return '#ef4444';
  if (throttle >= 92) return '#22c55e';
  return '#eab308';
}

const CornerCanvas: React.FC<{
  corner: CornerAnalysis;
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  colorA: string;
  colorB: string;
  localIdx: number;
  onSeekLocal: (i: number) => void;
  lineMode: LineColorMode;
  exaggerateOffset: boolean;
}> = ({
  corner,
  driverA,
  driverB,
  colorA,
  colorB,
  localIdx,
  onSeekLocal,
  lineMode,
  exaggerateOffset,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 0 });
  const [dims, setDims] = useState({ w: 720, h: 430 });
  const projARef = useRef<{ x: number; y: number; i: number }[]>([]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.max(300, Math.floor(e.contentRect.width));
        const h = Math.max(330, Math.min(460, Math.floor(w * 0.62)));
        setDims({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || corner.points.length < 4) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (sizeRef.current.w !== dims.w || sizeRef.current.h !== dims.h || sizeRef.current.dpr !== dpr) {
      canvas.width = dims.w * dpr;
      canvas.height = dims.h * dpr;
      canvas.style.width = `${dims.w}px`;
      canvas.style.height = `${dims.h}px`;
      sizeRef.current = { w: dims.w, h: dims.h, dpr };
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background + telemetry grid
    ctx.fillStyle = '#0b0b0e';
    ctx.fillRect(0, 0, dims.w, dims.h);
    ctx.strokeStyle = 'rgba(148,163,184,0.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x < dims.w; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, dims.h); ctx.stroke();
    }
    for (let y = 0; y < dims.h; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(dims.w, y); ctx.stroke();
    }

    const pts = corner.points;
    // Rotate corner so overall entry->exit flows nicely horizontally
    const first = pts[0].sampleA;
    const last = pts[pts.length - 1].sampleA;
    const chordAng = Math.atan2(last.y - first.y, last.x - first.x);
    const cosR = Math.cos(-chordAng);
    const sinR = Math.sin(-chordAng);

    const rot = (x: number, y: number) => ({
      rx: x * cosR - y * sinR,
      ry: x * sinR + y * cosR,
    });

    const rotA = pts.map((p) => rot(p.sampleA.x, p.sampleA.y));
    const rotB = pts.map((p, i) => {
      if (!exaggerateOffset) return rot(p.sampleB.x, p.sampleB.y);
      // Optionally exaggerate lateral separation 2.5x along the normal so tiny line differences pop visually!
      const dx = p.sampleB.x - p.sampleA.x;
      const dy = p.sampleB.y - p.sampleA.y;
      return rot(p.sampleA.x + dx * 2.5, p.sampleA.y + dy * 2.5);
    });

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    [...rotA, ...rotB].forEach((r) => {
      if (r.rx < minX) minX = r.rx;
      if (r.rx > maxX) maxX = r.rx;
      if (r.ry < minY) minY = r.ry;
      if (r.ry > maxY) maxY = r.ry;
    });

    const pad = 74;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const scale = Math.min((dims.w - pad * 2) / spanX, (dims.h - pad * 2) / spanY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const toScreen = (r: { rx: number; ry: number }) => ({
      x: dims.w / 2 + (r.rx - cx) * scale,
      y: dims.h / 2 - (r.ry - cy) * scale,
    });

    const scrA = rotA.map(toScreen);
    const scrB = rotB.map(toScreen);
    projARef.current = scrA.map((p, i) => ({ x: p.x, y: p.y, i }));

    // --- ASPHALT TRACK RIBBON ---
    // Approximate F1 track width ~12-14m (120-140 decimetres) in screen px
    const trackPxW = Math.max(46, Math.min(108, 145 * scale));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    scrA.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    // Track gravel shoulder / border
    ctx.strokeStyle = '#263046';
    ctx.lineWidth = trackPxW + 8;
    ctx.stroke();
    // Dark asphalt surface
    ctx.strokeStyle = '#111622';
    ctx.lineWidth = trackPxW;
    ctx.stroke();
    // Dashed track center hint
    ctx.setLineDash([8, 10]);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    // --- RED & WHITE INSIDE APEX KERB ---
    const apexLocal = pts.findIndex((p) => p.relDistMeters >= 0);
    const kerbStart = Math.max(2, apexLocal - 6);
    const kerbEnd = Math.min(pts.length - 3, apexLocal + 6);
    for (let i = kerbStart; i < kerbEnd; i++) {
      const p0 = scrA[i];
      const p1 = scrA[i + 1];
      const tx = p1.x - p0.x;
      const ty = p1.y - p0.y;
      const tl = Math.max(1e-4, Math.hypot(tx, ty));
      // Perpendicular inside normal in screen space
      const nx = (-ty / tl) * -corner.turnSign;
      const ny = (tx / tl) * -corner.turnSign;
      const offset = trackPxW * 0.5;
      ctx.strokeStyle = i % 2 === 0 ? '#dc2626' : '#f1f5f9';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(p0.x + nx * offset, p0.y + ny * offset);
      ctx.lineTo(p1.x + nx * offset, p1.y + ny * offset);
      ctx.stroke();
    }

    // --- SHADED LATERAL LINE SEPARATION RIBBON ---
    ctx.save();
    ctx.beginPath();
    scrA.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    for (let i = scrB.length - 1; i >= 0; i--) {
      ctx.lineTo(scrB[i].x, scrB[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fill();
    ctx.restore();

    // --- RACING LINE B (dashed when in pedals mode to distinguish) ---
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < scrB.length - 1; i++) {
      const p0 = scrB[i];
      const p1 = scrB[i + 1];
      ctx.strokeStyle =
        lineMode === 'team'
          ? colorB
          : pedalColor(pts[i].sampleB.brake, pts[i].sampleB.throttle);
      ctx.lineWidth = lineMode === 'team' ? 3.4 : 3.2;
      ctx.setLineDash(lineMode === 'pedals' ? [7, 5] : []);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();

    // --- RACING LINE A (solid) ---
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < scrA.length - 1; i++) {
      const p0 = scrA[i];
      const p1 = scrA[i + 1];
      ctx.strokeStyle =
        lineMode === 'team'
          ? colorA
          : pedalColor(pts[i].sampleA.brake, pts[i].sampleA.throttle);
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();

    // --- KEY POINT CALLOUTS: BRAKE, APEX, THROTTLE ---
    const drawPin = (
      x: number,
      y: number,
      color: string,
      text: string,
      yOffset: number
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + yOffset);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = color;
      ctx.strokeStyle = '#0b0b0e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 9px "JetBrains Mono", monospace';
      const tw = ctx.measureText(text).width;
      const ly = y + yOffset;
      ctx.fillStyle = 'rgba(7,10,17,0.92)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x - tw / 2 - 4, ly - 8, tw + 8, 16, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, ly);
      ctx.restore();
    };

    const findNearestLocal = (relM: number | null) => {
      if (relM == null) return -1;
      let best = 0;
      let bestD = Infinity;
      pts.forEach((p, i) => {
        const d = Math.abs(p.relDistMeters - relM);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    };

    const brkA = findNearestLocal(corner.a.brakeStartRel);
    const brkB = findNearestLocal(corner.b.brakeStartRel);
    const apxA = findNearestLocal(corner.a.minSpeedDistRel);
    const apxB = findNearestLocal(corner.b.minSpeedDistRel);
    const thrA = findNearestLocal(corner.a.throttlePickupRel);
    const thrB = findNearestLocal(corner.b.throttlePickupRel);

    if (brkA >= 0) drawPin(scrA[brkA].x, scrA[brkA].y, colorA, `${driverA.name_acronym} BRK`, -38);
    if (brkB >= 0) drawPin(scrB[brkB].x, scrB[brkB].y, colorB, `${driverB.name_acronym} BRK`, 38);

    if (apxA >= 0) drawPin(scrA[apxA].x, scrA[apxA].y, colorA, `${Math.round(corner.a.minSpeed)} km/h`, -26);
    if (apxB >= 0) drawPin(scrB[apxB].x, scrB[apxB].y, colorB, `${Math.round(corner.b.minSpeed)} km/h`, 26);

    if (thrA >= 0) drawPin(scrA[thrA].x, scrA[thrA].y, colorA, `${driverA.name_acronym} 100%`, -38);
    if (thrB >= 0) drawPin(scrB[thrB].x, scrB[thrB].y, colorB, `${driverB.name_acronym} 100%`, 38);

    // --- ANIMATED TOP-DOWN F1 CARS ---
    const idx = Math.max(0, Math.min(pts.length - 1, localIdx));
    const pA = scrA[idx];
    const pB = scrB[idx];
    const nextA = scrA[Math.min(pts.length - 1, idx + 2)];
    const prevA = scrA[Math.max(0, idx - 2)];
    const angA = Math.atan2(nextA.y - prevA.y, nextA.x - prevA.x);

    const nextB = scrB[Math.min(pts.length - 1, idx + 2)];
    const prevB = scrB[Math.max(0, idx - 2)];
    const angB = Math.atan2(nextB.y - prevB.y, nextB.x - prevB.x);

    drawZoomedCar(
      ctx,
      pB.x,
      pB.y,
      angB,
      colorB,
      driverB.name_acronym,
      pts[idx].sampleB.brake,
      pts[idx].sampleB.throttle,
      pts[idx].sampleB.drsActive,
      pts[idx].sampleB.steerAngle
    );
    drawZoomedCar(
      ctx,
      pA.x,
      pA.y,
      angA,
      colorA,
      driverA.name_acronym,
      pts[idx].sampleA.brake,
      pts[idx].sampleA.throttle,
      pts[idx].sampleA.drsActive,
      pts[idx].sampleA.steerAngle
    );

    // Entry -> Exit arrow indicator
    ctx.save();
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(148,163,184,0.65)';
    ctx.fillText('ENTRY →', 14, dims.h - 14);
    ctx.textAlign = 'right';
    ctx.fillText('→ EXIT', dims.w - 14, dims.h - 14);
    ctx.restore();
  }, [colorA, colorB, corner, dims, driverA, driverB, exaggerateOffset, lineMode, localIdx]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best = localIdx;
    let bestD = Infinity;
    projARef.current.forEach((p) => {
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bestD) {
        bestD = d;
        best = p.i;
      }
    });
    if (bestD < 70) onSeekLocal(best);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
      <canvas ref={canvasRef} onClick={handleClick} style={{ display: 'block', width: '100%', cursor: 'crosshair' }} />
      <div
        className="mono"
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          display: 'flex',
          gap: 10,
          padding: '4px 9px',
          borderRadius: 7,
          background: 'rgba(8,10,16,0.86)',
          border: '1px solid rgba(255,255,255,0.08)',
          fontSize: 9.5,
        }}
      >
        {lineMode === 'team' ? (
          <>
            <span style={{ color: colorA }}>━━ {driverA.name_acronym} line</span>
            <span style={{ color: colorB }}>━━ {driverB.name_acronym} line</span>
          </>
        ) : (
          <>
            <span style={{ color: '#ef4444' }}>■ Brake</span>
            <span style={{ color: '#eab308' }}>■ Coast</span>
            <span style={{ color: '#22c55e' }}>■ Full Throttle</span>
            <span style={{ color: '#94a3b8' }}>(- - {driverB.name_acronym})</span>
          </>
        )}
      </div>
      <div
        className="mono"
        style={{
          position: 'absolute',
          top: 10,
          right: 10,
          padding: '4px 8px',
          borderRadius: 6,
          background: 'rgba(8,10,16,0.8)',
          border: '1px solid rgba(255,255,255,0.08)',
          fontSize: 9,
          color: '#8e8e93',
        }}
      >
        {exaggerateOffset ? 'LINE Δ ×2.5 ZOOM' : 'TRUE 1:1 GPS'} · ~3.7Hz ±0.8m
      </div>
    </div>
  );
};

/** Compact dual-comparison metric bar for Corner Lab */
const CompareMetricRow: React.FC<{
  label: string;
  valA: string;
  valB: string;
  favor: 'A' | 'B' | 'TIE';
  diffLabel: string;
  colorA: string;
  colorB: string;
}> = ({ label, valA, valB, favor, diffLabel, colorA, colorB }) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: '1fr 94px 1fr',
      alignItems: 'center',
      gap: 8,
      padding: '7px 10px',
      borderRadius: 8,
      background: '#101014',
      border: '1px solid rgba(255,255,255,0.07)',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <span
        className="mono"
        style={{
          fontSize: 12.5,
          fontWeight: favor === 'A' ? 700 : 500,
          color: favor === 'A' ? colorA : '#cbd5e1',
        }}
      >
        {valA}
      </span>
      {favor === 'A' && (
        <span className="mono" style={{ fontSize: 9.5, color: colorA, fontWeight: 700 }}>
          {diffLabel}
        </span>
      )}
    </div>
    <div className="mono" style={{ fontSize: 9.5, color: '#71717a', textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
      {label}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      {favor === 'B' ? (
        <span className="mono" style={{ fontSize: 9.5, color: colorB, fontWeight: 700 }}>
          {diffLabel}
        </span>
      ) : (
        <span />
      )}
      <span
        className="mono"
        style={{
          fontSize: 12.5,
          fontWeight: favor === 'B' ? 700 : 500,
          color: favor === 'B' ? colorB : '#cbd5e1',
        }}
      >
        {valB}
      </span>
    </div>
  </div>
);

/** Crisp zoomed mini SVG trace for corner telemetry */
const MiniCornerTrace: React.FC<{
  title: string;
  unit: string;
  valuesA: number[];
  valuesB?: number[];
  colorA: string;
  colorB: string;
  minY: number;
  maxY: number;
  zeroLine?: boolean;
  localIdx: number;
  onSeekLocal: (i: number) => void;
  rightText?: string;
}> = ({
  title,
  unit,
  valuesA,
  valuesB,
  colorA,
  colorB,
  minY,
  maxY,
  zeroLine,
  localIdx,
  onSeekLocal,
  rightText,
}) => {
  const w = 420;
  const h = 92;
  const pL = 34;
  const pR = 10;
  const pT = 18;
  const pB = 10;
  const cw = w - pL - pR;
  const ch = h - pT - pB;
  const n = valuesA.length;

  const xOf = (i: number) => pL + (i / Math.max(1, n - 1)) * cw;
  const yOf = (v: number) =>
    pT + (1 - (Math.max(minY, Math.min(maxY, v)) - minY) / Math.max(1e-5, maxY - minY)) * ch;

  const makePath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');

  return (
    <div style={{ background: '#0c0c10', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 9, overflow: 'hidden' }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'ew-resize' }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, ((e.clientX - rect.left) / rect.width * w - pL) / cw));
          onSeekLocal(Math.round(frac * (n - 1)));
        }}
      >
        {zeroLine && (
          <line x1={pL} y1={yOf(0)} x2={w - pR} y2={yOf(0)} stroke="rgba(255,255,255,0.28)" strokeDasharray="3 3" />
        )}
        <text x={pL} y={11} fill="#cbd5e1" fontSize="8.8" fontWeight="700" fontFamily="JetBrains Mono, monospace">
          {title} ({unit})
        </text>
        {rightText && (
          <text x={w - pR} y={11} textAnchor="end" fill="#94a3b8" fontSize="8.5" fontFamily="JetBrains Mono, monospace">
            {rightText}
          </text>
        )}
        <text x={pL - 5} y={pT + 4} textAnchor="end" fill="#71717a" fontSize="8" fontFamily="JetBrains Mono, monospace">
          {zeroLine ? `+${maxY.toFixed(1)}` : Math.round(maxY)}
        </text>
        <text x={pL - 5} y={h - pB} textAnchor="end" fill="#71717a" fontSize="8" fontFamily="JetBrains Mono, monospace">
          {zeroLine ? minY.toFixed(1) : Math.round(minY)}
        </text>

        <path d={makePath(valuesA)} fill="none" stroke={colorA} strokeWidth="2.1" />
        {valuesB && (
          <path d={makePath(valuesB)} fill="none" stroke={colorB} strokeWidth="1.9" strokeDasharray="4 3" />
        )}

        <line
          x1={xOf(localIdx)}
          y1={pT}
          x2={xOf(localIdx)}
          y2={h - pB}
          stroke="rgba(255,255,255,0.5)"
          strokeWidth="1"
        />
        <circle cx={xOf(localIdx)} cy={yOf(valuesA[localIdx] ?? 0)} r="3.4" fill={colorA} stroke="#0c0c10" strokeWidth="1" />
        {valuesB && (
          <circle cx={xOf(localIdx)} cy={yOf(valuesB[localIdx] ?? 0)} r="3.4" fill={colorB} stroke="#0c0c10" strokeWidth="1" />
        )}
      </svg>
    </div>
  );
};

export const CornerLabView: React.FC<CornerLabViewProps> = ({
  aligned,
  driverA,
  driverB,
  colorA,
  colorB,
  selectedLap,
  initialCornerNumber,
}) => {
  const corners = useMemo(
    () => analyzeAllCorners(aligned, driverA.name_acronym, driverB.name_acronym),
    [aligned, driverA.name_acronym, driverB.name_acronym]
  );

  const profile = useMemo(() => buildLapDrivingProfile(corners), [corners]);

  const [activeCornerNum, setActiveCornerNum] = useState<number>(
    initialCornerNumber ?? corners[0]?.number ?? 1
  );
  const [lineMode, setLineMode] = useState<LineColorMode>('team');
  const [exaggerateOffset, setExaggerateOffset] = useState(true);
  const [localIdx, setLocalIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speedMult, setSpeedMult] = useState(0.5);
  const floatIdxRef = useRef(0);

  useEffect(() => {
    if (initialCornerNumber && corners.some((c) => c.number === initialCornerNumber)) {
      setActiveCornerNum(initialCornerNumber);
    } else if (!corners.some((c) => c.number === activeCornerNum) && corners.length > 0) {
      setActiveCornerNum(corners[0].number);
    }
  }, [activeCornerNum, corners, initialCornerNumber]);

  const activeCorner = useMemo(
    () => corners.find((c) => c.number === activeCornerNum) ?? corners[0],
    [activeCornerNum, corners]
  );

  useEffect(() => {
    setLocalIdx(0);
    floatIdxRef.current = 0;
  }, [activeCorner?.number]);

  // Smooth slow-motion loop through just this corner
  useEffect(() => {
    if (!playing || !activeCorner) return;
    const len = activeCorner.points.length;
    if (len < 3) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      let next = floatIdxRef.current + dt * 11 * speedMult;
      if (next >= len - 1) next = 0;
      floatIdxRef.current = next;
      setLocalIdx(Math.round(next));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeCorner, playing, speedMult]);

  if (!activeCorner) {
    return (
      <div className="panel empty-state">
        <p>No distinct braking corners detected on this lap.</p>
      </div>
    );
  }

  const pts = activeCorner.points;
  const clampedIdx = Math.max(0, Math.min(pts.length - 1, localIdx));
  const curPt = pts[clampedIdx];
  const maxLat = Math.max(1.5, ...pts.map((p) => Math.abs(p.latOffsetMeters))) * 1.15;
  const maxD = Math.max(0.08, ...pts.map((p) => Math.abs(p.cornerDelta))) * 1.2;

  const fmtRel = (m: number | null) =>
    m == null ? '—' : m < 0 ? `${Math.abs(m).toFixed(0)}m pre` : `+${m.toFixed(0)}m post`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Corner Selector Strip */}
      <div className="panel" style={{ padding: '10px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
          <div className="panel-title" style={{ fontSize: 15 }}>
            <Crosshair size={15} color="#f5f5f7" />
            <span>Corner-by-Corner Braking &amp; Racing Line Lab · Lap {selectedLap}</span>
          </div>
          <div className="mono" style={{ fontSize: 10.5, color: '#a1a1aa' }}>
            Corners won:{' '}
            <strong style={{ color: colorA }}>{driverA.name_acronym} {profile.cornersWonA}</strong>
            {' · '}
            <strong style={{ color: colorB }}>{driverB.name_acronym} {profile.cornersWonB}</strong>
            {profile.cornersTied > 0 ? ` · Tie ${profile.cornersTied}` : ''}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {corners.map((c) => {
            const active = c.number === activeCorner.number;
            const winCol = c.winner === 'A' ? colorA : c.winner === 'B' ? colorB : '#475569';
            return (
              <button
                key={c.number}
                onClick={() => setActiveCornerNum(c.number)}
                style={{
                  padding: '6px 11px',
                  borderRadius: 8,
                  borderTopWidth: 1,
                  borderRightWidth: 1,
                  borderLeftWidth: 1,
                  borderBottomWidth: 3,
                  borderStyle: 'solid',
                  borderTopColor: active ? winCol : 'rgba(255,255,255,0.12)',
                  borderRightColor: active ? winCol : 'rgba(255,255,255,0.12)',
                  borderLeftColor: active ? winCol : 'rgba(255,255,255,0.12)',
                  borderBottomColor: winCol,
                  background: active ? hexToRgba(winCol, 0.18) : '#101014',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 1,
                  minWidth: 74,
                }}
              >
                <span className="display" style={{ fontSize: 15, fontWeight: 800, lineHeight: 1 }}>
                  TURN {c.number}
                </span>
                <span className="mono" style={{ fontSize: 9.5, color: winCol, fontWeight: 700 }}>
                  {c.winner === 'TIE' ? 'EVEN' : `${c.winner === 'A' ? driverA.name_acronym : driverB.name_acronym} -${Math.abs(c.timeDelta).toFixed(2)}s`}
                </span>
                <span className="mono" style={{ fontSize: 8.5, color: '#71717a' }}>
                  {Math.round(Math.min(c.a.minSpeed, c.b.minSpeed))} km/h
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Zoomed Corner View + Technique Breakdown */}
      <div className="battle-grid">
        {/* Left: Zoomed Racing Line Canvas + Slow-Mo Playback */}
        <div className="panel panel-carbon" style={{ padding: 14 }}>
          <div className="panel-header" style={{ marginBottom: 8 }}>
            <div>
              <div className="panel-title">
                <span className="accent-bar" />
                <span>Turn {activeCorner.number} — Zoomed Racing Line</span>
              </div>
              <div className="panel-sub">Click or scrub to step both F1 cars through entry, apex &amp; exit</div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <div className="pill-group">
                <button className={`pill-btn ${lineMode === 'team' ? 'active' : ''}`} onClick={() => setLineMode('team')}>
                  Lines
                </button>
                <button className={`pill-btn ${lineMode === 'pedals' ? 'active' : ''}`} onClick={() => setLineMode('pedals')}>
                  Brake/Thr
                </button>
              </div>
              <button
                className={`icon-btn ${exaggerateOffset ? 'active' : ''}`}
                onClick={() => setExaggerateOffset((v) => !v)}
                style={{ padding: '4px 8px' }}
                title="Exaggerate lateral GPS line difference 2.5x"
              >
                Δ ×2.5
              </button>
            </div>
          </div>

          <CornerCanvas
            corner={activeCorner}
            driverA={driverA}
            driverB={driverB}
            colorA={colorA}
            colorB={colorB}
            localIdx={clampedIdx}
            onSeekLocal={(i) => {
              floatIdxRef.current = i;
              setLocalIdx(i);
            }}
            lineMode={lineMode}
            exaggerateOffset={exaggerateOffset}
          />

          <div className="playback-bar">
            <button className="icon-btn primary" onClick={() => setPlaying((p) => !p)}>
              {playing ? <Pause size={13} /> : <Play size={13} />}
              <span>{playing ? 'PAUSE' : 'PLAY'}</span>
            </button>
            <button
              className="icon-btn"
              onClick={() => {
                floatIdxRef.current = 0;
                setLocalIdx(0);
              }}
            >
              <RotateCcw size={13} />
            </button>
            <input
              type="range"
              className="scrubber-range"
              min={0}
              max={pts.length - 1}
              value={clampedIdx}
              onChange={(e) => {
                const v = Number(e.target.value);
                floatIdxRef.current = v;
                setLocalIdx(v);
              }}
            />
            <div className="pill-group">
              {[0.25, 0.5, 1].map((sp) => (
                <button key={sp} className={`pill-btn ${speedMult === sp ? 'active' : ''}`} onClick={() => setSpeedMult(sp)}>
                  {sp}x
                </button>
              ))}
            </div>
            <span className="mono" style={{ fontSize: 10.5, color: '#a1a1aa', minWidth: 50, textAlign: 'right' }}>
              {curPt.relDistMeters >= 0 ? `+${Math.round(curPt.relDistMeters)}m` : `${Math.round(curPt.relDistMeters)}m`}
            </span>
          </div>
        </div>

        {/* Right: Corner Engineer Breakdown */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div className="panel-title">
              <Sparkles size={15} color="#facc15" />
              <span>Turn {activeCorner.number} Driving Technique</span>
            </div>
            <span
              className="mono"
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 99,
                background: hexToRgba(activeCorner.winner === 'A' ? colorA : activeCorner.winner === 'B' ? colorB : '#475569', 0.2),
                color: activeCorner.winner === 'A' ? colorA : activeCorner.winner === 'B' ? colorB : '#cbd5e1',
              }}
            >
              {activeCorner.winner === 'TIE'
                ? 'TIE'
                : `${activeCorner.winner === 'A' ? driverA.name_acronym : driverB.name_acronym} ${formatDelta(-Math.abs(activeCorner.timeDelta), true)}`}
            </span>
          </div>

          {/* Engineer readout sentence */}
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 9,
              background: 'rgba(250, 204, 21, 0.08)',
              border: '1px solid rgba(250, 204, 21, 0.3)',
              fontSize: 12.5,
              lineHeight: 1.45,
              color: '#fef08a',
            }}
          >
            {activeCorner.insight}
          </div>

          {/* Style tag badges */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="mono" style={{ fontSize: 10, color: colorA, fontWeight: 700 }}>
                {driverA.name_acronym} STYLE
              </span>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {activeCorner.tagsA.length > 0 ? (
                  activeCorner.tagsA.map((t) => (
                    <span
                      key={t}
                      className="mono"
                      style={{ fontSize: 9, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: hexToRgba(colorA, 0.2), border: `1px solid ${hexToRgba(colorA, 0.5)}`, color: '#fff' }}
                    >
                      {t}
                    </span>
                  ))
                ) : (
                  <span className="mono" style={{ fontSize: 9.5, color: '#71717a' }}>Balanced line</span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
              <span className="mono" style={{ fontSize: 10, color: colorB, fontWeight: 700 }}>
                {driverB.name_acronym} STYLE
              </span>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {activeCorner.tagsB.length > 0 ? (
                  activeCorner.tagsB.map((t) => (
                    <span
                      key={t}
                      className="mono"
                      style={{ fontSize: 9, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: hexToRgba(colorB, 0.2), border: `1px solid ${hexToRgba(colorB, 0.5)}`, color: '#fff' }}
                    >
                      {t}
                    </span>
                  ))
                ) : (
                  <span className="mono" style={{ fontSize: 9.5, color: '#71717a' }}>Balanced line</span>
                )}
              </div>
            </div>
          </div>

          {/* Quantitative head-to-head bars */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <CompareMetricRow
              label="Brake Point"
              valA={fmtRel(activeCorner.a.brakeStartRel)}
              valB={fmtRel(activeCorner.b.brakeStartRel)}
              favor={Math.abs(activeCorner.brakeLaterDiffMeters) < 2.5 ? 'TIE' : activeCorner.brakeLaterDiffMeters > 0 ? 'A' : 'B'}
              diffLabel={`${Math.abs(activeCorner.brakeLaterDiffMeters).toFixed(0)}m later`}
              colorA={colorA}
              colorB={colorB}
            />
            <CompareMetricRow
              label="Trail Brake"
              valA={`${activeCorner.a.trailBrakeMeters.toFixed(0)}m`}
              valB={`${activeCorner.b.trailBrakeMeters.toFixed(0)}m`}
              favor={Math.abs(activeCorner.a.trailBrakeMeters - activeCorner.b.trailBrakeMeters) < 4 ? 'TIE' : activeCorner.a.trailBrakeMeters > activeCorner.b.trailBrakeMeters ? 'A' : 'B'}
              diffLabel={`+${Math.abs(activeCorner.a.trailBrakeMeters - activeCorner.b.trailBrakeMeters).toFixed(0)}m`}
              colorA={colorA}
              colorB={colorB}
            />
            <CompareMetricRow
              label="Apex Speed"
              valA={`${activeCorner.a.minSpeed.toFixed(1)} km/h`}
              valB={`${activeCorner.b.minSpeed.toFixed(1)} km/h`}
              favor={Math.abs(activeCorner.apexSpeedDiff) < 1 ? 'TIE' : activeCorner.apexSpeedDiff > 0 ? 'A' : 'B'}
              diffLabel={`+${Math.abs(activeCorner.apexSpeedDiff).toFixed(1)}`}
              colorA={colorA}
              colorB={colorB}
            />
            <CompareMetricRow
              label="100% Throttle"
              valA={fmtRel(activeCorner.a.throttlePickupRel)}
              valB={fmtRel(activeCorner.b.throttlePickupRel)}
              favor={Math.abs(activeCorner.earlyThrottleDiffMeters) < 3 ? 'TIE' : activeCorner.earlyThrottleDiffMeters > 0 ? 'A' : 'B'}
              diffLabel={`${Math.abs(activeCorner.earlyThrottleDiffMeters).toFixed(0)}m early`}
              colorA={colorA}
              colorB={colorB}
            />
            <CompareMetricRow
              label="Exit Speed"
              valA={`${activeCorner.a.exitSpeed.toFixed(1)} km/h`}
              valB={`${activeCorner.b.exitSpeed.toFixed(1)} km/h`}
              favor={Math.abs(activeCorner.exitSpeedDiff) < 1 ? 'TIE' : activeCorner.exitSpeedDiff > 0 ? 'A' : 'B'}
              diffLabel={`+${Math.abs(activeCorner.exitSpeedDiff).toFixed(1)}`}
              colorA={colorA}
              colorB={colorB}
            />
            <CompareMetricRow
              label="Peak Lat-G"
              valA={`${activeCorner.a.peakLatG.toFixed(2)}G`}
              valB={`${activeCorner.b.peakLatG.toFixed(2)}G`}
              favor={Math.abs(activeCorner.a.peakLatG - activeCorner.b.peakLatG) < 0.12 ? 'TIE' : activeCorner.a.peakLatG > activeCorner.b.peakLatG ? 'A' : 'B'}
              diffLabel={`+${Math.abs(activeCorner.a.peakLatG - activeCorner.b.peakLatG).toFixed(2)}`}
              colorA={colorA}
              colorB={colorB}
            />
            <CompareMetricRow
              label="Line Offset"
              valA={`Max ${Math.abs(activeCorner.maxLatOffsetMeters).toFixed(1)}m`}
              valB={`Avg ${activeCorner.avgAbsLatOffsetMeters.toFixed(1)}m`}
              favor="TIE"
              diffLabel=""
              colorA={colorA}
              colorB={colorB}
            />
          </div>
        </div>
      </div>

      {/* Zoomed Corner Telemetry Traces */}
      <div className="two-col" style={{ gap: 10 }}>
        <MiniCornerTrace
          title="CORNER SPEED"
          unit="KM/H"
          valuesA={pts.map((p) => p.sampleA.speed)}
          valuesB={pts.map((p) => p.sampleB.speed)}
          colorA={colorA}
          colorB={colorB}
          minY={Math.max(40, Math.min(...pts.map((p) => Math.min(p.sampleA.speed, p.sampleB.speed))) - 12)}
          maxY={Math.max(...pts.map((p) => Math.max(p.sampleA.speed, p.sampleB.speed))) + 10}
          localIdx={clampedIdx}
          onSeekLocal={(i) => { floatIdxRef.current = i; setLocalIdx(i); }}
          rightText={`${Math.round(curPt.sampleA.speed)} vs ${Math.round(curPt.sampleB.speed)}`}
        />
        <MiniCornerTrace
          title={`LATERAL LINE Δ (${driverB.name_acronym} vs ${driverA.name_acronym})`}
          unit="METERS"
          valuesA={pts.map((p) => p.latOffsetMeters)}
          colorA={curPt.latOffsetMeters >= 0 ? colorB : colorA}
          colorB={colorB}
          minY={-maxLat}
          maxY={maxLat}
          zeroLine
          localIdx={clampedIdx}
          onSeekLocal={(i) => { floatIdxRef.current = i; setLocalIdx(i); }}
          rightText={`${curPt.latOffsetMeters >= 0 ? 'LEFT' : 'RIGHT'} ${Math.abs(curPt.latOffsetMeters).toFixed(1)}m`}
        />
        <MiniCornerTrace
          title="BRAKE PRESSURE"
          unit="%"
          valuesA={pts.map((p) => p.sampleA.brake)}
          valuesB={pts.map((p) => p.sampleB.brake)}
          colorA={colorA}
          colorB={colorB}
          minY={0}
          maxY={105}
          localIdx={clampedIdx}
          onSeekLocal={(i) => { floatIdxRef.current = i; setLocalIdx(i); }}
          rightText={`BRK ${Math.round(curPt.sampleA.brake)}% | ${Math.round(curPt.sampleB.brake)}%`}
        />
        <MiniCornerTrace
          title="THROTTLE PICKUP"
          unit="%"
          valuesA={pts.map((p) => p.sampleA.throttle)}
          valuesB={pts.map((p) => p.sampleB.throttle)}
          colorA={colorA}
          colorB={colorB}
          minY={0}
          maxY={105}
          localIdx={clampedIdx}
          onSeekLocal={(i) => { floatIdxRef.current = i; setLocalIdx(i); }}
          rightText={`THR ${Math.round(curPt.sampleA.throttle)}% | ${Math.round(curPt.sampleB.throttle)}%`}
        />
        <div style={{ gridColumn: '1 / -1' }}>
          <MiniCornerTrace
            title={`CORNER TIME Δ (${driverA.name_acronym} - ${driverB.name_acronym})`}
            unit="SEC · ↓ AHEAD"
            valuesA={pts.map((p) => p.cornerDelta)}
            colorA={curPt.cornerDelta <= 0 ? colorA : colorB}
            colorB={colorB}
            minY={-maxD}
            maxY={maxD}
            zeroLine
            localIdx={clampedIdx}
            onSeekLocal={(i) => { floatIdxRef.current = i; setLocalIdx(i); }}
            rightText={formatDelta(curPt.cornerDelta, true)}
          />
        </div>
      </div>

      {/* Lap-Wide Driving Style DNA + All Corners Summary Table */}
      <div className="two-col">
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <TrendingUp size={15} color="#a855f7" />
              <span>Lap Driving Style DNA</span>
            </div>
            <div className="panel-sub">Averaged across all {corners.length} corners</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            {[
              { label: 'Late Braking Aggression', pair: profile.lateBraker },
              { label: 'Trail-Braking Depth', pair: profile.trailBraker },
              { label: 'Minimum Apex Speed', pair: profile.apexSpeed },
              { label: 'Early Full-Throttle Pickup', pair: profile.throttlePickup },
              { label: 'Corner Exit Speed', pair: profile.exitSpeed },
            ].map((row) => (
              <div key={row.label}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }} className="mono">
                  <span style={{ fontSize: 10.5, color: colorA, fontWeight: 700 }}>{driverA.name_acronym}</span>
                  <span style={{ fontSize: 10.5, color: '#cbd5e1' }}>{row.label}</span>
                  <span style={{ fontSize: 10.5, color: colorB, fontWeight: 700 }}>{driverB.name_acronym}</span>
                </div>
                <div style={{ display: 'flex', height: 9, borderRadius: 99, overflow: 'hidden', background: 'rgba(255,255,255,0.06)', gap: 2 }}>
                  <div style={{ width: `${row.pair.a}%`, background: colorA, borderRadius: 99, transition: 'width 250ms ease' }} />
                  <div style={{ width: `${row.pair.b}%`, background: colorB, borderRadius: 99, transition: 'width 250ms ease' }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="panel" style={{ overflowX: 'auto' }}>
          <div className="panel-header">
            <div className="panel-title">
              <Gauge size={15} color="#38bdf8" />
              <span>All Corners Cheat Sheet</span>
            </div>
            <div className="panel-sub">Click any row to inspect line</div>
          </div>
          <table className="table-clean mono">
            <thead>
              <tr>
                <th>Turn</th>
                <th>Brk Δ</th>
                <th>Apex Δ</th>
                <th>Thr Δ</th>
                <th>Exit Δ</th>
                <th>Time Δ</th>
              </tr>
            </thead>
            <tbody>
              {corners.map((c) => {
                const winCol = c.winner === 'A' ? colorA : c.winner === 'B' ? colorB : '#94a3b8';
                return (
                  <tr
                    key={c.number}
                    onClick={() => setActiveCornerNum(c.number)}
                    style={{
                      cursor: 'pointer',
                      background: c.number === activeCorner.number ? hexToRgba(winCol, 0.14) : undefined,
                    }}
                  >
                    <td style={{ fontWeight: 700, color: '#fff' }}>T{c.number}</td>
                    <td style={{ color: c.brakeLaterDiffMeters > 0 ? colorA : colorB }}>
                      {c.brakeLaterDiffMeters >= 0 ? driverA.name_acronym : driverB.name_acronym} +{Math.abs(c.brakeLaterDiffMeters).toFixed(0)}m
                    </td>
                    <td style={{ color: c.apexSpeedDiff >= 0 ? colorA : colorB }}>
                      {c.apexSpeedDiff >= 0 ? driverA.name_acronym : driverB.name_acronym} +{Math.abs(c.apexSpeedDiff).toFixed(1)}
                    </td>
                    <td style={{ color: c.earlyThrottleDiffMeters >= 0 ? colorA : colorB }}>
                      {c.earlyThrottleDiffMeters >= 0 ? driverA.name_acronym : driverB.name_acronym} +{Math.abs(c.earlyThrottleDiffMeters).toFixed(0)}m
                    </td>
                    <td style={{ color: c.exitSpeedDiff >= 0 ? colorA : colorB }}>
                      {c.exitSpeedDiff >= 0 ? driverA.name_acronym : driverB.name_acronym} +{Math.abs(c.exitSpeedDiff).toFixed(1)}
                    </td>
                    <td style={{ color: winCol, fontWeight: 700 }}>
                      {c.winner === 'TIE' ? 'EVEN' : `${c.winner === 'A' ? driverA.name_acronym : driverB.name_acronym} -${Math.abs(c.timeDelta).toFixed(3)}s`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
