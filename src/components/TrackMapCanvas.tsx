import React, { useEffect, useRef, useState } from 'react';
import { Layers, Mountain, Crosshair } from 'lucide-react';
import type { AlignedTelemetry, OpenF1Driver, TrackColorMode } from '../types/f1';
import { hexToRgba, speedToColor } from '../utils/f1Helpers';

interface TrackMapCanvasProps {
  aligned: AlignedTelemetry;
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  colorA: string;
  colorB: string;
  cursorIdx: number;
  onSeekIdx: (idx: number) => void;
  colorMode: TrackColorMode;
  onColorModeChange: (m: TrackColorMode) => void;
  circuitName: string;
  onInspectCorner?: (cornerNumber: number) => void;
}

function drawTopDownCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  color: string,
  label: string,
  braking: boolean,
  drsActive: boolean,
  scale = 1
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  // Soft team glow aura
  const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
  aura.addColorStop(0, hexToRgba(drsActive ? '#38bdf8' : color, 0.5));
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.fill();

  // Brake flare behind rear wing
  if (braking) {
    const bGlow = ctx.createRadialGradient(-14, 0, 1, -14, 0, 14);
    bGlow.addColorStop(0, 'rgba(255,60,40,0.95)');
    bGlow.addColorStop(1, 'rgba(255,0,0,0)');
    ctx.fillStyle = bGlow;
    ctx.beginPath();
    ctx.arc(-14, 0, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wheels (4 corners)
  ctx.fillStyle = '#0f1116';
  ctx.strokeStyle = '#71717a';
  ctx.lineWidth = 0.7;
  // front left/right
  ctx.fillRect(4.5, -8.2, 7, 3.6);
  ctx.fillRect(4.5, 4.6, 7, 3.6);
  // rear left/right
  ctx.fillRect(-11.5, -8.8, 7.8, 4.1);
  ctx.fillRect(-11.5, 4.7, 7.8, 4.1);

  // Main chassis silhouette pointing +X
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(15.5, 0); // nose tip
  ctx.lineTo(9, -2.5);
  ctx.lineTo(1, -5.8);
  ctx.lineTo(-9, -4.8);
  ctx.lineTo(-13.5, -2.8);
  ctx.lineTo(-13.5, 2.8);
  ctx.lineTo(-9, 4.8);
  ctx.lineTo(1, 5.8);
  ctx.lineTo(9, 2.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front wing
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(11.5, -8.5, 2.5, 17);

  // Rear wing (cyan when DRS active)
  ctx.fillStyle = drsActive ? '#38bdf8' : '#0f172a';
  ctx.strokeStyle = drsActive ? '#bae6fd' : color;
  ctx.lineWidth = 0.9;
  ctx.fillRect(-14.5, -7.2, 3.1, 14.4);
  ctx.strokeRect(-14.5, -7.2, 3.1, 14.4);

  // Cockpit + helmet
  ctx.fillStyle = '#090b10';
  ctx.beginPath();
  ctx.ellipse(-1.2, 0, 3.5, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-0.5, 0, 1.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Floating upright acronym pill above car
  ctx.save();
  ctx.font = '700 10px "JetBrains Mono", monospace';
  const tw = ctx.measureText(label).width;
  const px = x - tw / 2 - 5;
  const py = y - 28;
  ctx.fillStyle = 'rgba(7, 9, 14, 0.9)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(px, py, tw + 10, 16, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(label, x, py + 8);
  ctx.restore();
}

export const TrackMapCanvas: React.FC<TrackMapCanvasProps> = ({
  aligned,
  driverA,
  driverB,
  colorA,
  colorB,
  cursorIdx,
  onSeekIdx,
  colorMode,
  onColorModeChange,
  circuitName,
  onInspectCorner,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 0 });
  const [is3D, setIs3D] = useState(true);
  const [followCar, setFollowCar] = useState(false);
  const [dims, setDims] = useState({ w: 680, h: 460 });
  const projectedPointsRef = useRef<{ x: number; y: number; idx: number }[]>([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.max(300, Math.floor(e.contentRect.width));
        const h = Math.max(340, Math.min(480, Math.floor(w * 0.68)));
        setDims({ w, h });
      }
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
    if (sizeRef.current.w !== dims.w || sizeRef.current.h !== dims.h || sizeRef.current.dpr !== dpr) {
      canvas.width = dims.w * dpr;
      canvas.height = dims.h * dpr;
      canvas.style.width = `${dims.w}px`;
      canvas.style.height = `${dims.h}px`;
      sizeRef.current = { w: dims.w, h: dims.h, dpr };
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background radial + subtle telemetry grid
    ctx.fillStyle = '#0b0b0e';
    ctx.fillRect(0, 0, dims.w, dims.h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
    ctx.lineWidth = 1;
    const grid = 34;
    for (let x = 0; x < dims.w; x += grid) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, dims.h);
      ctx.stroke();
    }
    for (let y = 0; y < dims.h; y += grid) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(dims.w, y);
      ctx.stroke();
    }

    const samplesA = aligned.samplesA;
    const samplesB = aligned.samplesB;
    if (samplesA.length < 4) return;

    // Bounding box
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of samplesA) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const spanZ = Math.max(1, maxZ - minZ);
    const cxWorld = (minX + maxX) / 2;
    const cyWorld = (minY + maxY) / 2;

    const pad = 54;
    const ySquash = is3D ? 0.72 : 1.0;
    const elevScale = is3D ? Math.min(82, dims.h * 0.17) / spanZ : 0;

    const baseScale = Math.min(
      (dims.w - pad * 2) / spanX,
      (dims.h - pad * 2 - (is3D ? 44 : 0)) / (spanY * ySquash)
    );
    const zoom = followCar ? 2.15 : 1;
    const scale = baseScale * zoom;

    const focusP = samplesA[Math.min(samplesA.length - 1, Math.max(0, cursorIdx))];
    const originX = followCar ? focusP.x : cxWorld;
    const originY = followCar ? focusP.y : cyWorld;
    const zMid = (minZ + maxZ) / 2;

    const project = (x: number, y: number, z: number) => {
      const px = dims.w / 2 + (x - originX) * scale;
      // Flip Y so north is up; in 3D mode, lift higher Z points upward
      const py =
        dims.h / 2 +
        (is3D ? 18 : 0) -
        (y - originY) * scale * ySquash -
        (z - zMid) * elevScale * (followCar ? 1.0 : 1.0);
      return { x: px, y: py };
    };

    const projectGround = (x: number, y: number) => project(x, y, minZ);

    // Save projected points for click-to-seek
    const projA = samplesA.map((p) => {
      const pt = project(p.x, p.y, p.z);
      return { x: pt.x, y: pt.y, idx: p.idx };
    });
    projectedPointsRef.current = projA;

    // --- 3D ELEVATION DROP CURTAIN & GROUND SHADOW ---
    if (is3D && spanZ > 20) {
      // Ground shadow path
      ctx.save();
      ctx.beginPath();
      samplesA.forEach((p, i) => {
        const g = projectGround(p.x, p.y);
        if (i === 0) ctx.moveTo(g.x, g.y);
        else ctx.lineTo(g.x, g.y);
      });
      ctx.closePath();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.lineWidth = 10;
      ctx.stroke();

      // Subtle vertical elevation struts
      for (let i = 0; i < samplesA.length; i += 6) {
        const p = samplesA[i];
        const top = projA[i];
        const g = projectGround(p.x, p.y);
        const altNorm = (p.z - minZ) / spanZ;
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.06 + altNorm * 0.14})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(g.x, g.y);
        ctx.lineTo(top.x, top.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // --- TRACK OUTER ASPHALT CASING ---
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    projA.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.strokeStyle = '#1b2232';
    ctx.lineWidth = followCar ? 28 : 17;
    ctx.stroke();

    ctx.strokeStyle = '#101014';
    ctx.lineWidth = followCar ? 22 : 12;
    ctx.stroke();
    ctx.restore();

    // --- COLOR-CODED TELEMETRY SURFACE ---
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const segW = followCar ? 6.5 : 4.2;

    for (let i = 0; i < samplesA.length - 1; i++) {
      const p0 = projA[i];
      const p1 = projA[i + 1];
      const sa = samplesA[i];
      const sb = samplesB[i];
      let stroke = '#38bdf8';

      if (colorMode === 'dominance') {
        // Who is faster at this exact segment (local speed / delta slope)
        const dA = samplesA[i + 1].elapsed - sa.elapsed;
        const dB = samplesB[i + 1].elapsed - sb.elapsed;
        stroke = dA <= dB ? colorA : colorB;
      } else if (colorMode === 'speed') {
        stroke = speedToColor((sa.speed + sb.speed) / 2, 70, aligned.maxSpeed);
      } else if (colorMode === 'braking') {
        if (sa.brake > 15 || sb.brake > 15) stroke = '#ef4444';
        else if (sa.throttle > 92) stroke = '#22c55e';
        else stroke = '#eab308';
      } else if (colorMode === 'elevation') {
        const t = (sa.z - minZ) / spanZ;
        stroke = speedToColor(t * 280 + 60, 60, 340);
      }

      ctx.strokeStyle = stroke;
      ctx.lineWidth = segW;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();

    // --- START / FINISH CHECKERED LINE ---
    const sf = samplesA[0];
    const sfNext = samplesA[2];
    const sfP = project(sf.x, sf.y, sf.z);
    const sfN = project(sfNext.x, sfNext.y, sfNext.z);
    const sfAng = Math.atan2(sfN.y - sfP.y, sfN.x - sfP.x) + Math.PI / 2;
    ctx.save();
    ctx.translate(sfP.x, sfP.y);
    ctx.rotate(sfAng);
    const boxes = 6;
    for (let b = 0; b < boxes; b++) {
      ctx.fillStyle = b % 2 === 0 ? '#ffffff' : '#0f172a';
      ctx.fillRect(-12 + b * 4, -3, 4, 3);
      ctx.fillStyle = b % 2 === 0 ? '#0f172a' : '#ffffff';
      ctx.fillRect(-12 + b * 4, 0, 4, 3);
    }
    ctx.restore();

    // --- CORNER MARKERS ---
    aligned.corners.forEach((c) => {
      const cp = project(c.x, c.y, c.z);
      if (cp.x < 10 || cp.x > dims.w - 10 || cp.y < 10 || cp.y > dims.h - 10) return;
      ctx.save();
      ctx.fillStyle = 'rgba(10, 14, 22, 0.88)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`T${c.number}`, cp.x, cp.y + 0.5);
      ctx.restore();
    });

    // --- LIVE CAR POSITIONS ---
    // Show Car A and Car B at SAME elapsed time (so you literally SEE who is physically ahead on track!)
    const clampedIdx = Math.min(samplesA.length - 1, Math.max(0, cursorIdx));
    const curA = samplesA[clampedIdx];
    const targetElapsed = curA.elapsed;
    // Find B sample at the same elapsed time!
    let bIdx = 0;
    for (let i = 0; i < samplesB.length; i++) {
      if (samplesB[i].elapsed <= targetElapsed) bIdx = i;
      else break;
    }
    const curB = samplesB[bIdx];

    const posA = project(curA.x, curA.y, curA.z);
    const nextA = samplesA[Math.min(samplesA.length - 1, clampedIdx + 2)];
    const prevA = samplesA[Math.max(0, clampedIdx - 2)];
    const pNA = project(nextA.x, nextA.y, nextA.z);
    const pPA = project(prevA.x, prevA.y, prevA.z);
    const angA = Math.atan2(pNA.y - pPA.y, pNA.x - pPA.x);

    const posB = project(curB.x, curB.y, curB.z);
    const nextB = samplesB[Math.min(samplesB.length - 1, bIdx + 2)];
    const prevB = samplesB[Math.max(0, bIdx - 2)];
    const pNB = project(nextB.x, nextB.y, nextB.z);
    const pPB = project(prevB.x, prevB.y, prevB.z);
    const angB = Math.atan2(pNB.y - pPB.y, pNB.x - pPB.x);

    // Gap tether line when cars are visible close together
    const pxGap = Math.hypot(posA.x - posB.x, posA.y - posB.y);
    if (pxGap > 6 && pxGap < 220) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(posA.x, posA.y);
      ctx.lineTo(posB.x, posB.y);
      ctx.stroke();
      ctx.restore();
    }

    // Draw trailing car first, leading car on top
    const carScale = followCar ? 1.25 : 0.92;
    drawTopDownCar(
      ctx,
      posB.x,
      posB.y,
      angB,
      colorB,
      driverB.name_acronym,
      curB.brake > 15,
      curB.drsActive,
      carScale
    );
    drawTopDownCar(
      ctx,
      posA.x,
      posA.y,
      angA,
      colorA,
      driverA.name_acronym,
      curA.brake > 15,
      curA.drsActive,
      carScale
    );

    // Bottom corner elevation readout chip
    if (is3D && spanZ > 20) {
      ctx.save();
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
      const elevMeters = (spanZ / 10).toFixed(0);
      ctx.fillText(`ELEV Δ ~${elevMeters}m  ·  GPS ${(aligned.trackLength / 1000).toFixed(2)} km`, 14, dims.h - 14);
      ctx.restore();
    }
  }, [aligned, colorA, colorB, colorMode, cursorIdx, dims, driverA, driverB, followCar, is3D]);

  const handleCanvasInteract = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let bestIdx = cursorIdx;
    let bestDist = Infinity;
    for (const pt of projectedPointsRef.current) {
      const d = Math.hypot(pt.x - mx, pt.y - my);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = pt.idx;
      }
    }
    if (bestDist < 42) onSeekIdx(bestIdx);
  };

  return (
    <div className="panel panel-carbon" style={{ padding: 14 }}>
      <div className="panel-header" style={{ marginBottom: 10 }}>
        <div>
          <div className="panel-title">
            <span className="accent-bar" />
            <span>{circuitName} — Live Track Telemetry</span>
          </div>
          <div className="panel-sub">Click anywhere on circuit to jump cars · True GPS (x, y, z)</div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div className="pill-group">
            {(['dominance', 'speed', 'braking', 'elevation'] as TrackColorMode[]).map((mode) => (
              <button
                key={mode}
                className={`pill-btn ${colorMode === mode ? 'active' : ''}`}
                onClick={() => onColorModeChange(mode)}
              >
                {mode === 'dominance' ? 'Battle' : mode}
              </button>
            ))}
          </div>
          <button
            className={`icon-btn ${is3D ? 'active' : ''}`}
            onClick={() => setIs3D((v) => !v)}
            title="Toggle 3D elevation tilt"
            style={{ padding: '4px 8px' }}
          >
            {is3D ? <Mountain size={13} /> : <Layers size={13} />}
            <span>{is3D ? '3D' : '2D'}</span>
          </button>
          <button
            className={`icon-btn ${followCar ? 'active' : ''}`}
            onClick={() => setFollowCar((v) => !v)}
            title="Follow battle camera"
            style={{ padding: '4px 8px' }}
          >
            <Crosshair size={13} />
            <span>CAM</span>
          </button>
        </div>
      </div>

      <div ref={containerRef} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
        <canvas
          ref={canvasRef}
          onClick={handleCanvasInteract}
          style={{ display: 'block', width: '100%', cursor: 'crosshair' }}
        />

        {/* Legend overlay */}
        <div
          className="mono"
          style={{
            position: 'absolute',
            top: 10,
            left: 10,
            display: 'flex',
            gap: 10,
            padding: '5px 9px',
            borderRadius: 7,
            background: 'rgba(8, 10, 16, 0.82)',
            border: '1px solid rgba(255,255,255,0.08)',
            fontSize: 10,
            backdropFilter: 'blur(6px)',
          }}
        >
          {colorMode === 'dominance' && (
            <>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 9, height: 3, background: colorA, borderRadius: 2 }} />
                {driverA.name_acronym} faster
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 9, height: 3, background: colorB, borderRadius: 2 }} />
                {driverB.name_acronym} faster
              </span>
            </>
          )}
          {colorMode === 'speed' && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>70</span>
              <span style={{ width: 68, height: 5, borderRadius: 3, background: 'linear-gradient(90deg,#3846dc,#0ea5e9,#22c55e,#facc15,#ef4444)' }} />
              <span>{Math.round(aligned.maxSpeed)} km/h</span>
            </span>
          )}
          {colorMode === 'braking' && (
            <>
              <span style={{ color: '#22c55e' }}>■ Full Throttle</span>
              <span style={{ color: '#eab308' }}>■ Coast/Part</span>
              <span style={{ color: '#ef4444' }}>■ Braking</span>
            </>
          )}
          {colorMode === 'elevation' && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>LOW</span>
              <span style={{ width: 68, height: 5, borderRadius: 3, background: 'linear-gradient(90deg,#3846dc,#0ea5e9,#22c55e,#facc15,#ef4444)' }} />
              <span>HIGH ALT</span>
            </span>
          )}
        </div>

        {/* Corner Quick-Jump chips */}
        {aligned.corners.length > 0 && (
          <div
            style={{
              position: 'absolute',
              bottom: 10,
              right: 10,
              display: 'flex',
              gap: 4,
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              maxWidth: '65%',
            }}
          >
            {aligned.corners.slice(0, 8).map((c) => (
              <button
                key={c.number}
                onClick={(e) => {
                  e.stopPropagation();
                  onSeekIdx(Math.round(c.normDist * (aligned.samplesA.length - 1)));
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onInspectCorner?.(c.number);
                }}
                className="mono"
                title={`Click to jump · Double-click to zoom Turn ${c.number} in Corner Lab (${c.minSpeed} km/h)`}
                style={{
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: 'rgba(8,10,16,0.82)',
                  color: '#cbd5e1',
                  fontSize: 9.5,
                  fontWeight: 700,
                  padding: '2px 5px',
                  borderRadius: 4,
                  cursor: 'pointer',
                }}
              >
                T{c.number}
              </button>
            ))}
            {onInspectCorner && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const curNorm = cursorIdx / Math.max(1, aligned.samplesA.length - 1);
                  const nearest = aligned.corners.reduce((best, c) =>
                    Math.abs(c.normDist - curNorm) < Math.abs(best.normDist - curNorm) ? c : best
                  );
                  onInspectCorner(nearest.number);
                }}
                className="mono"
                title="Open nearest corner in zoomed Corner Lab"
                style={{
                  border: '1px solid rgba(225,6,0,0.7)',
                  background: 'rgba(225,6,0,0.22)',
                  color: '#fca5a5',
                  fontSize: 9.5,
                  fontWeight: 700,
                  padding: '2px 6px',
                  borderRadius: 4,
                  cursor: 'pointer',
                }}
              >
                ZOOM LAB →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
