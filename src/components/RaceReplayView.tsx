import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, Flag, Zap } from 'lucide-react';
import type { SessionBundle } from '../types/f1';
import { buildTrackGeometry, sampleTrackPoint } from '../utils/telemetry';
import {
  formatDelta,
  getCompoundMeta,
  getDriverCompoundForLap,
  hexToRgba,
  normalizeColor,
} from '../utils/f1Helpers';

interface RaceReplayViewProps {
  bundle: SessionBundle;
  driverANum: number;
  driverBNum: number;
  onSelectPair: (a: number, b: number, lap: number) => void;
}

interface DriverLapWindow {
  lapNumber: number;
  startMs: number;
  endMs: number;
  duration: number;
  isPit: boolean;
}

export const RaceReplayView: React.FC<RaceReplayViewProps> = ({
  bundle,
  driverANum,
  driverBNum,
  onSelectPair,
}) => {
  const track = useMemo(() => buildTrackGeometry(bundle.trackOutline), [bundle.trackOutline]);

  // Build per-driver sorted lap windows from real OpenF1 timestamps
  const { raceStartMs, raceEndMs, maxLap, driverWindows, pitLapSet } = useMemo(() => {
    const pitSet = new Set<string>();
    bundle.pit.forEach((p) => pitSet.add(`${p.driver_number}_${p.lap_number}`));

    const map = new Map<number, DriverLapWindow[]>();
    let minStart = Infinity;
    let maxEnd = -Infinity;
    let maxL = 1;

    const byDrv = new Map<number, typeof bundle.laps>();
    bundle.laps.forEach((l) => {
      if (!byDrv.has(l.driver_number)) byDrv.set(l.driver_number, []);
      byDrv.get(l.driver_number)!.push(l);
      if (l.lap_number > maxL) maxL = l.lap_number;
    });

    byDrv.forEach((laps, drvNum) => {
      const sorted = [...laps].sort((a, b) => a.lap_number - b.lap_number);
      const wins: DriverLapWindow[] = [];
      for (let i = 0; i < sorted.length; i++) {
        const l = sorted[i];
        const next = sorted[i + 1];
        const sMs = l.date_start ? new Date(l.date_start).getTime() : NaN;
        if (!isFinite(sMs)) continue;
        let eMs = next?.date_start
          ? new Date(next.date_start).getTime()
          : l.lap_duration
            ? sMs + l.lap_duration * 1000
            : sMs + 75000;
        if (eMs <= sMs) eMs = sMs + 75000;
        wins.push({
          lapNumber: l.lap_number,
          startMs: sMs,
          endMs: eMs,
          duration: (eMs - sMs) / 1000,
          isPit: pitSet.has(`${drvNum}_${l.lap_number}`) || l.is_pit_out_lap,
        });
        if (sMs < minStart) minStart = sMs;
        if (eMs > maxEnd) maxEnd = eMs;
      }
      map.set(drvNum, wins);
    });

    if (!isFinite(minStart)) {
      const fallback = new Date(bundle.session.date_start).getTime();
      minStart = fallback;
      maxEnd = fallback + 5000 * 1000;
    }

    return {
      raceStartMs: minStart,
      raceEndMs: maxEnd,
      maxLap: maxL,
      driverWindows: map,
      pitLapSet: pitSet,
    };
  }, [bundle]);

  const totalSec = Math.max(60, (raceEndMs - raceStartMs) / 1000);
  const [raceTimeSec, setRaceTimeSec] = useState(Math.min(180, totalSec * 0.08));
  const [playing, setPlaying] = useState(true);
  const [speedMult, setSpeedMult] = useState(15); // 15x real-time feels electric!
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 0 });
  const [dims, setDims] = useState({ w: 720, h: 480 });

  useEffect(() => {
    setRaceTimeSec(Math.min(180, totalSec * 0.05));
  }, [bundle.session.session_key, totalSec]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.max(300, Math.floor(e.contentRect.width));
        const h = Math.max(360, Math.min(540, Math.floor(w * 0.68)));
        setDims({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 60fps animation loop
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setRaceTimeSec((prev) => {
        const next = prev + dt * speedMult;
        if (next >= totalSec) {
          setPlaying(false);
          return totalSec;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speedMult, totalSec]);

  const currentMs = raceStartMs + raceTimeSec * 1000;

  // Compute live car states for all 20 drivers
  const standings = useMemo(() => {
    const states = bundle.drivers.map((drv) => {
      const wins = driverWindows.get(drv.driver_number) || [];
      let activeLap = 0;
      let progress = 0; // total laps completed (float)
      let norm = 0;
      let isPit = false;
      let retired = false;

      if (wins.length === 0) {
        retired = true;
      } else if (currentMs < wins[0].startMs) {
        activeLap = 1;
        progress = 0;
        norm = 0;
      } else if (currentMs > wins[wins.length - 1].endMs) {
        const last = wins[wins.length - 1];
        activeLap = last.lapNumber;
        progress = last.lapNumber + (last.lapNumber >= maxLap - 1 ? 0.01 : -0.001);
        norm = 0.001;
        retired = last.lapNumber < maxLap - 2;
      } else {
        let lo = 0;
        let hi = wins.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (wins[mid].startMs <= currentMs) lo = mid + 1;
          else hi = mid - 1;
        }
        const idx = Math.max(0, Math.min(wins.length - 1, hi));
        const w = wins[idx];
        const frac = Math.max(0, Math.min(1, (currentMs - w.startMs) / Math.max(1, w.endMs - w.startMs)));
        activeLap = w.lapNumber;
        progress = w.lapNumber - 1 + frac;
        norm = frac;
        isPit = w.isPit;
      }

      const pt = sampleTrackPoint(track, norm);
      const stint = getDriverCompoundForLap(bundle.stints, drv.driver_number, Math.max(1, activeLap));

      return {
        driver: drv,
        color: normalizeColor(drv.team_colour),
        lap: activeLap,
        progress,
        norm,
        x: pt.x,
        y: pt.y,
        z: pt.z,
        heading: pt.heading,
        isPit,
        retired,
        compound: stint.compound,
        tyreAge: stint.age,
      };
    });

    states.sort((a, b) => {
      if (a.retired !== b.retired) return a.retired ? 1 : -1;
      return b.progress - a.progress;
    });

    const leaderProgress = states[0]?.progress ?? 0;
    return states.map((s, i) => ({
      ...s,
      pos: i + 1,
      gapSec: s.retired ? null : Math.max(0, (leaderProgress - s.progress) * 74),
    }));
  }, [bundle, currentMs, driverWindows, maxLap, track]);

  const leaderLap = Math.min(maxLap, Math.max(1, standings[0]?.lap || 1));

  // Pre-parse timestamps once per session (eliminates ~25,000 Date allocations/sec at 60fps!)
  const parsedRc = useMemo(
    () => bundle.raceControl.map((r) => ({ ...r, ms: new Date(r.date).getTime() })),
    [bundle.raceControl]
  );
  const parsedOvertakes = useMemo(
    () => bundle.overtakes.map((o) => ({ ...o, ms: new Date(o.date).getTime() })),
    [bundle.overtakes]
  );

  // Determine current active race control flag & recent overtakes via numeric compare
  const { activeFlag, recentRc, recentOvertakes } = useMemo(() => {
    let lastRcIdx = -1;
    for (let i = 0; i < parsedRc.length; i++) {
      if (parsedRc[i].ms <= currentMs) lastRcIdx = i;
      else break;
    }
    let flag: { label: string; color: string } | null = null;
    for (let i = lastRcIdx; i >= Math.max(0, lastRcIdx - 8); i--) {
      const m = parsedRc[i].message.toUpperCase();
      if (m.includes('RED FLAG')) {
        flag = { label: 'RED FLAG', color: '#ef4444' };
        break;
      }
      if (m.includes('VIRTUAL SAFETY CAR DEPLOYED') || m.includes('VSC DEPLOYED')) {
        flag = { label: 'VIRTUAL SAFETY CAR', color: '#eab308' };
        break;
      }
      if (m.includes('SAFETY CAR DEPLOYED')) {
        flag = { label: 'SAFETY CAR', color: '#eab308' };
        break;
      }
      if (m.includes('TRACK CLEAR') || m.includes('GREEN LIGHT') || m.includes('VSC ENDING')) {
        flag = null;
        break;
      }
    }
    const minOvMs = currentMs - 45000;
    const overtakes: typeof parsedOvertakes = [];
    for (let i = parsedOvertakes.length - 1; i >= 0 && overtakes.length < 4; i--) {
      const o = parsedOvertakes[i];
      if (o.ms <= currentMs && o.ms >= minOvMs) overtakes.push(o);
    }
    return {
      activeFlag: flag,
      recentRc: lastRcIdx >= 0 ? parsedRc[lastRcIdx] : null,
      recentOvertakes: overtakes,
    };
  }, [parsedRc, parsedOvertakes, currentMs]);

  // Draw all 20 cars on the track canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || track.points.length < 4) return;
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

    ctx.fillStyle = '#0b0b0e';
    ctx.fillRect(0, 0, dims.w, dims.h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(148,163,184,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < dims.w; x += 36) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, dims.h); ctx.stroke();
    }
    for (let y = 0; y < dims.h; y += 36) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(dims.w, y); ctx.stroke();
    }

    const spanX = Math.max(1, track.maxX - track.minX);
    const spanY = Math.max(1, track.maxY - track.minY);
    const cxW = (track.minX + track.maxX) / 2;
    const cyW = (track.minY + track.maxY) / 2;
    const pad = 48;
    const scale = Math.min((dims.w - pad * 2) / spanX, (dims.h - pad * 2) / spanY);
    const proj = (x: number, y: number) => ({
      x: dims.w / 2 + (x - cxW) * scale,
      y: dims.h / 2 - (y - cyW) * scale,
    });

    // Track ribbon
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.points.forEach((p, i) => {
      const pt = proj(p.x, p.y);
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.strokeStyle = activeFlag ? hexToRgba(activeFlag.color, 0.35) : '#1e2538';
    ctx.lineWidth = 22;
    ctx.stroke();
    ctx.strokeStyle = '#101014';
    ctx.lineWidth = 15;
    ctx.stroke();
    ctx.strokeStyle = activeFlag ? activeFlag.color : 'rgba(148,163,184,0.32)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Start/finish line
    const sf = proj(track.points[0].x, track.points[0].y);
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(sf.x, sf.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Draw cars from back to front so leaders sit cleanly on top
    const drawOrder = [...standings].reverse();
    drawOrder.forEach((st) => {
      if (st.retired) return;
      const p = proj(st.x, st.y);
      const isFocus = st.driver.driver_number === driverANum || st.driver.driver_number === driverBNum;

      if (isFocus) {
        const ring = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 20);
        ring.addColorStop(0, hexToRgba(st.color, 0.75));
        ring.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ring;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      // Note Y is flipped in proj, so negate heading
      ctx.rotate(-st.heading);
      ctx.fillStyle = st.color;
      ctx.strokeStyle = isFocus ? '#fff' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = isFocus ? 1.5 : 0.8;
      // Sleek top-down race dot / dart shape
      ctx.beginPath();
      ctx.moveTo(isFocus ? 10 : 7.5, 0);
      ctx.lineTo(isFocus ? -7 : -5.5, isFocus ? -5 : -3.8);
      ctx.lineTo(isFocus ? -4.5 : -3.5, 0);
      ctx.lineTo(isFocus ? -7 : -5.5, isFocus ? 5 : 3.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Label top 6 + focused drivers
      if (isFocus || st.pos <= 3) {
        ctx.font = '700 9px "JetBrains Mono", monospace';
        const txt = st.driver.name_acronym;
        const tw = ctx.measureText(txt).width;
        ctx.fillStyle = 'rgba(7,9,14,0.88)';
        ctx.strokeStyle = st.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(p.x - tw / 2 - 4, p.y - 21, tw + 8, 13, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, p.x, p.y - 14.2);
      }
    });
  }, [activeFlag, dims, driverANum, driverBNum, standings, track]);

  const driverByNum = useMemo(() => {
    const m = new Map<number, typeof bundle.drivers[0]>();
    bundle.drivers.forEach((d) => m.set(d.driver_number, d));
    return m;
  }, [bundle.drivers]);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.45fr) minmax(290px, 0.72fr)', gap: 14, alignItems: 'start' }}>
      {/* Track Map & Replay Controls */}
      <div className="panel panel-carbon">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <span className="accent-bar" />
              <span>Full-Grid Race Replay — Lap {leaderLap} / {maxLap}</span>
            </div>
            <div className="panel-sub">All {bundle.drivers.length} drivers projected from real OpenF1 lap timestamps</div>
          </div>
          {activeFlag && (
            <div
              className="mono"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderRadius: 6,
                background: hexToRgba(activeFlag.color, 0.2),
                border: `1px solid ${activeFlag.color}`,
                color: activeFlag.color,
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              <Flag size={13} />
              {activeFlag.label}
            </div>
          )}
        </div>

        <div ref={wrapRef} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
          <canvas ref={canvasRef} style={{ display: 'block', width: '100%' }} />

          {/* Live Overtake Feed Toast (positioned bottom-right above RC bar so it clears Turn 2) */}
          {recentOvertakes.length > 0 && (
            <div style={{ position: 'absolute', bottom: 40, right: 10, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, pointerEvents: 'none' }}>
              {recentOvertakes.slice(0, 3).map((ov, i) => {
                const a = driverByNum.get(ov.overtaking_driver_number);
                const b = driverByNum.get(ov.overtaken_driver_number);
                if (!a || !b) return null;
                return (
                  <div
                    key={`${ov.date}-${i}`}
                    className="mono"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 8px',
                      borderRadius: 6,
                      background: 'rgba(8,11,18,0.88)',
                      border: `1px solid ${normalizeColor(a.team_colour)}`,
                      fontSize: 10,
                    }}
                  >
                    <Zap size={11} color="#facc15" />
                    <strong style={{ color: normalizeColor(a.team_colour) }}>{a.name_acronym}</strong>
                    <span style={{ color: '#a1a1aa' }}>passed</span>
                    <strong style={{ color: normalizeColor(b.team_colour) }}>{b.name_acronym}</strong>
                    <span style={{ color: '#e2e8f0' }}>for P{ov.position}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Latest Race Control Message */}
          {recentRc && (
            <div
              className="mono"
              style={{
                position: 'absolute',
                bottom: 10,
                left: 10,
                right: 10,
                padding: '5px 10px',
                borderRadius: 6,
                background: 'rgba(8,10,16,0.84)',
                border: '1px solid rgba(255,255,255,0.08)',
                fontSize: 10,
                color: '#cbd5e1',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              <span style={{ color: '#facc15', marginRight: 8 }}>RACE CONTROL</span>
              {recentRc.message}
            </div>
          )}
        </div>

        {/* Playback Controls */}
        <div className="playback-bar">
          <button className="icon-btn primary" onClick={() => setPlaying((p) => !p)}>
            {playing ? <Pause size={14} /> : <Play size={14} />}
            <span>{playing ? 'PAUSE' : 'PLAY'}</span>
          </button>
          <button
            className="icon-btn"
            onClick={() => {
              setRaceTimeSec(0);
              setPlaying(true);
            }}
            title="Restart race"
          >
            <RotateCcw size={13} />
          </button>
          <input
            type="range"
            className="scrubber-range"
            min={0}
            max={totalSec}
            step={1}
            value={raceTimeSec}
            onChange={(e) => setRaceTimeSec(Number(e.target.value))}
          />
          <div className="pill-group">
            {[5, 15, 30, 60].map((sp) => (
              <button
                key={sp}
                className={`pill-btn ${speedMult === sp ? 'active' : ''}`}
                onClick={() => setSpeedMult(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>
          <span className="mono" style={{ fontSize: 11, color: '#a1a1aa' }}>
            {Math.floor(raceTimeSec / 60)}:{String(Math.floor(raceTimeSec % 60)).padStart(2, '0')}
          </span>
        </div>
      </div>

      {/* Live Timing Tower */}
      <div className="panel" style={{ padding: 12 }}>
        <div className="panel-header" style={{ marginBottom: 8 }}>
          <div className="panel-title">
            <span className="accent-bar" />
            <span>Live Timing Tower</span>
          </div>
          <span className="panel-sub">Click row → telemetry</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 540, overflowY: 'auto' }}>
          {standings.map((st) => {
            const cMeta = getCompoundMeta(st.compound);
            const isHighlighted =
              st.driver.driver_number === driverANum || st.driver.driver_number === driverBNum;
            const onPit = pitLapSet.has(`${st.driver.driver_number}_${st.lap}`) && st.norm > 0.7;
            return (
              <button
                key={st.driver.driver_number}
                onClick={() => onSelectPair(st.driver.driver_number, driverANum === st.driver.driver_number ? driverBNum : driverANum, Math.max(2, leaderLap))}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '24px 4px 1fr 22px 62px',
                  alignItems: 'center',
                  gap: 8,
                  padding: '5px 8px',
                  borderRadius: 7,
                  border: `1px solid ${isHighlighted ? st.color : 'rgba(255,255,255,0.04)'}`,
                  background: isHighlighted ? hexToRgba(st.color, 0.14) : 'rgba(255,255,255,0.02)',
                  color: st.retired ? '#71717a' : '#f1f5f9',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontFamily: 'inherit',
                }}
              >
                <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, textAlign: 'right' }}>
                  {st.retired ? 'OUT' : st.pos}
                </span>
                <span style={{ width: 4, height: 18, borderRadius: 2, background: st.color }} />
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span className="display" style={{ fontSize: 15, fontWeight: 800 }}>
                    {st.driver.name_acronym}
                  </span>
                  <span className="mono" style={{ fontSize: 9.5, color: '#71717a' }}>
                    #{st.driver.driver_number}
                  </span>
                  {onPit && (
                    <span className="mono" style={{ fontSize: 8.5, fontWeight: 700, padding: '1px 4px', borderRadius: 3, background: '#f59e0b', color: '#000' }}>
                      PIT
                    </span>
                  )}
                </span>
                <span className="tyre-ring" style={{ color: cMeta.ring, width: 19, height: 19, fontSize: 10 }}>
                  {cMeta.short}
                </span>
                <span className="mono" style={{ fontSize: 10.5, textAlign: 'right', color: st.pos === 1 ? '#a855f7' : '#a1a1aa' }}>
                  {st.retired ? 'DNF' : st.pos === 1 ? 'LEADER' : formatDelta(st.gapSec, true)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
