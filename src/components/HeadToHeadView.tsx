import React, { useMemo } from 'react';
import { Gauge, Timer, Thermometer, Wind, Droplets } from 'lucide-react';
import type { OpenF1Driver, OpenF1Lap, SessionBundle } from '../types/f1';
import {
  computeStdDev,
  formatDelta,
  formatLapTime,
  formatSectorTime,
  getCleanLaps,
  getDriverAvatar,
  hexToRgba,
  segmentColor,
} from '../utils/f1Helpers';

interface HeadToHeadViewProps {
  bundle: SessionBundle;
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  colorA: string;
  colorB: string;
  selectedLap: number;
  onJumpToLap: (lap: number) => void;
}

function summarizeDriver(laps: OpenF1Lap[], driverNumber: number) {
  const all = laps.filter((l) => l.driver_number === driverNumber);
  const clean = getCleanLaps(laps, driverNumber);
  const validDurs = clean.map((l) => l.lap_duration!);
  const bestLap = validDurs.length ? Math.min(...validDurs) : null;
  const avgLap = validDurs.length ? validDurs.reduce((a, b) => a + b, 0) / validDurs.length : null;
  const consistency = computeStdDev(validDurs);

  const s1s = all.map((l) => l.duration_sector_1).filter((v): v is number => v != null && v > 5);
  const s2s = all.map((l) => l.duration_sector_2).filter((v): v is number => v != null && v > 5);
  const s3s = all.map((l) => l.duration_sector_3).filter((v): v is number => v != null && v > 5);
  const bestS1 = s1s.length ? Math.min(...s1s) : null;
  const bestS2 = s2s.length ? Math.min(...s2s) : null;
  const bestS3 = s3s.length ? Math.min(...s3s) : null;
  const theoretical = bestS1 && bestS2 && bestS3 ? bestS1 + bestS2 + bestS3 : null;

  const topSpeed = Math.max(0, ...all.map((l) => l.st_speed ?? 0));
  const i1Max = Math.max(0, ...all.map((l) => l.i1_speed ?? 0));
  const i2Max = Math.max(0, ...all.map((l) => l.i2_speed ?? 0));

  return { bestLap, avgLap, consistency, bestS1, bestS2, bestS3, theoretical, topSpeed, i1Max, i2Max, totalLaps: all.length };
}

export const HeadToHeadView: React.FC<HeadToHeadViewProps> = ({
  bundle,
  driverA,
  driverB,
  colorA,
  colorB,
  selectedLap,
  onJumpToLap,
}) => {
  const sumA = useMemo(() => summarizeDriver(bundle.laps, driverA.driver_number), [bundle.laps, driverA.driver_number]);
  const sumB = useMemo(() => summarizeDriver(bundle.laps, driverB.driver_number), [bundle.laps, driverB.driver_number]);

  const lapA = bundle.laps.find((l) => l.driver_number === driverA.driver_number && l.lap_number === selectedLap);
  const lapB = bundle.laps.find((l) => l.driver_number === driverB.driver_number && l.lap_number === selectedLap);

  const lapDeltas = useMemo(() => {
    const mapA = new Map<number, OpenF1Lap>();
    const mapB = new Map<number, OpenF1Lap>();
    bundle.laps.forEach((l) => {
      if (l.driver_number === driverA.driver_number) mapA.set(l.lap_number, l);
      if (l.driver_number === driverB.driver_number) mapB.set(l.lap_number, l);
    });
    const out: { lap: number; delta: number; durA: number; durB: number }[] = [];
    const maxL = Math.max(0, ...mapA.keys(), ...mapB.keys());
    for (let i = 1; i <= maxL; i++) {
      const a = mapA.get(i)?.lap_duration;
      const b = mapB.get(i)?.lap_duration;
      if (a && b && Math.abs(a - b) < 12) {
        out.push({ lap: i, delta: a - b, durA: a, durB: b });
      }
    }
    return out;
  }, [bundle.laps, driverA.driver_number, driverB.driver_number]);

  const maxAbsDelta = useMemo(() => {
    const abs = lapDeltas.map((d) => Math.abs(d.delta)).sort((a, b) => a - b);
    if (abs.length === 0) return 1;
    const p88 = abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.88))];
    return Math.max(0.45, Math.min(2.2, p88 * 1.15));
  }, [lapDeltas]);

  const avatarA = getDriverAvatar(driverA);
  const avatarB = getDriverAvatar(driverB);

  const renderDriverHeader = (drv: OpenF1Driver, color: string, sum: ReturnType<typeof summarizeDriver>, avatar: string | null) => (
    <div
      className="panel"
      style={{
        background: `linear-gradient(135deg, ${hexToRgba(color, 0.22)} 0%, rgba(16,19,28,0.96) 62%)`,
        borderColor: hexToRgba(color, 0.55),
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div
          style={{
            width: 78,
            height: 78,
            borderRadius: 14,
            overflow: 'hidden',
            background: hexToRgba(color, 0.16),
            border: `2px solid ${color}`,
            flexShrink: 0,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          {avatar ? (
            <img src={avatar} alt={drv.full_name} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }} />
          ) : (
            <span className="display" style={{ fontSize: 30, fontWeight: 800, color }}>{drv.name_acronym}</span>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="mono" style={{ fontSize: 11, color, fontWeight: 700, letterSpacing: '0.1em' }}>
            #{drv.driver_number} · {drv.team_name.toUpperCase()}
          </div>
          <div className="display" style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.02 }}>
            {drv.first_name} <span style={{ color }}>{drv.last_name.toUpperCase()}</span>
          </div>
        </div>
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="stat-box">
          <div className="stat-label">Best Lap</div>
          <div className="stat-value" style={{ fontSize: 15, color: '#c084fc' }}>{formatLapTime(sum.bestLap)}</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Theoretical</div>
          <div className="stat-value" style={{ fontSize: 15 }}>{formatLapTime(sum.theoretical)}</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Consistency <span style={{ textTransform: 'none' }}>σ</span></div>
          <div className="stat-value" style={{ fontSize: 15 }}>{sum.consistency ? `${sum.consistency.toFixed(3)}s` : '—'}</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Speed Trap</div>
          <div className="stat-value" style={{ fontSize: 15 }}>{sum.topSpeed || '—'} <span style={{ fontSize: 10, color: '#71717a' }}>km/h</span></div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Trap I1</div>
          <div className="stat-value" style={{ fontSize: 15 }}>{sum.i1Max || '—'} <span style={{ fontSize: 10, color: '#71717a' }}>km/h</span></div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Trap I2</div>
          <div className="stat-value" style={{ fontSize: 15 }}>{sum.i2Max || '—'} <span style={{ fontSize: 10, color: '#71717a' }}>km/h</span></div>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="two-col">
        {renderDriverHeader(driverA, colorA, sumA, avatarA)}
        {renderDriverHeader(driverB, colorB, sumB, avatarB)}
      </div>

      {/* Selected Lap Sector & OpenF1 Mini-Sector Breakdown */}
      <div className="panel panel-carbon">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Timer size={16} color="#f5f5f7" />
              <span>Lap {selectedLap} Sector & Official Mini-Sector Matrix</span>
            </div>
            <div className="panel-sub">Purple = overall best · Green = personal best · Yellow = slower · Blue = pit lane</div>
          </div>
          {lapA?.lap_duration && lapB?.lap_duration && (
            <div className="mono" style={{ fontSize: 13, fontWeight: 700, color: lapA.lap_duration <= lapB.lap_duration ? colorA : colorB }}>
              {lapA.lap_duration <= lapB.lap_duration ? driverA.name_acronym : driverB.name_acronym} faster by {Math.abs(lapA.lap_duration - lapB.lap_duration).toFixed(3)}s
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          {[1, 2, 3].map((sec) => {
            const key = `duration_sector_${sec}` as 'duration_sector_1' | 'duration_sector_2' | 'duration_sector_3';
            const segKey = `segments_sector_${sec}` as 'segments_sector_1' | 'segments_sector_2' | 'segments_sector_3';
            const vA = lapA?.[key];
            const vB = lapB?.[key];
            const segA = lapA?.[segKey] || [];
            const segB = lapB?.[segKey] || [];
            const diff = vA != null && vB != null ? vA - vB : null;
            return (
              <div key={sec} className="stat-box" style={{ padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span className="display" style={{ fontSize: 16, fontWeight: 800, color: '#cbd5e1' }}>
                    SECTOR {sec}
                  </span>
                  {diff != null && (
                    <span
                      className="mono"
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 99,
                        background: hexToRgba(diff <= 0 ? colorA : colorB, 0.2),
                        color: diff <= 0 ? colorA : colorB,
                      }}
                    >
                      {diff <= 0 ? driverA.name_acronym : driverB.name_acronym} {formatDelta(diff, true)}
                    </span>
                  )}
                </div>

                {/* Driver A sector row */}
                <div style={{ marginBottom: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span className="mono" style={{ fontSize: 11, color: colorA, fontWeight: 700 }}>{driverA.name_acronym}</span>
                    <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>{formatSectorTime(vA)}s</span>
                  </div>
                  <div style={{ display: 'flex', gap: 2, height: 8 }}>
                    {segA.map((code, i) => (
                      <div key={i} style={{ flex: 1, borderRadius: 2, background: segmentColor(code) }} />
                    ))}
                  </div>
                </div>

                {/* Driver B sector row */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span className="mono" style={{ fontSize: 11, color: colorB, fontWeight: 700 }}>{driverB.name_acronym}</span>
                    <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>{formatSectorTime(vB)}s</span>
                  </div>
                  <div style={{ display: 'flex', gap: 2, height: 8 }}>
                    {segB.map((code, i) => (
                      <div key={i} style={{ flex: 1, borderRadius: 2, background: segmentColor(code) }} />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Lap-by-Lap Delta Bar Matrix */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Gauge size={16} color="#38bdf8" />
              <span>Lap-by-Lap Pace Delta ({driverA.name_acronym} vs {driverB.name_acronym})</span>
            </div>
            <div className="panel-sub">Click any lap bar to jump straight into Telemetry Battle</div>
          </div>
          <div className="mono" style={{ fontSize: 10.5, display: 'flex', gap: 12 }}>
            <span style={{ color: colorA }}>▲ {driverA.name_acronym} faster</span>
            <span style={{ color: colorB }}>▼ {driverB.name_acronym} faster</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2, height: 150, padding: '8px 6px', background: '#0c0c10', borderRadius: 9, border: '1px solid rgba(255,255,255,0.08)', overflowX: 'auto' }}>
          {lapDeltas.map((ld) => {
            const aFaster = ld.delta <= 0;
            const clipped = Math.abs(ld.delta) > maxAbsDelta;
            const hPct = Math.max(6, Math.min(46, (Math.abs(ld.delta) / maxAbsDelta) * 46));
            const active = ld.lap === selectedLap;
            return (
              <button
                key={ld.lap}
                onClick={() => onJumpToLap(ld.lap)}
                title={`Lap ${ld.lap}: ${driverA.name_acronym} ${formatLapTime(ld.durA)} vs ${driverB.name_acronym} ${formatLapTime(ld.durB)} (${formatDelta(ld.delta)})${clipped ? ' [capped]' : ''}`}
                style={{
                  flex: '1 1 6px',
                  minWidth: 6,
                  height: '100%',
                  background: active ? 'rgba(255,255,255,0.08)' : 'transparent',
                  border: active ? '1px solid rgba(255,255,255,0.35)' : 'none',
                  borderRadius: 3,
                  position: 'relative',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 1,
                    right: 1,
                    height: `${hPct}%`,
                    ...(aFaster ? { bottom: '50%' } : { top: '50%' }),
                    background: aFaster ? colorA : colorB,
                    borderRadius: 2,
                    borderTop: clipped && aFaster ? '2px solid #fff' : undefined,
                    borderBottom: clipped && !aFaster ? '2px solid #fff' : undefined,
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Track Weather Evolution */}
      {bundle.weather.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <Thermometer size={16} color="#f97316" />
              <span>Track & Atmospheric Conditions</span>
            </div>
            <div className="mono" style={{ fontSize: 11, color: '#a1a1aa', display: 'flex', gap: 14 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Thermometer size={12} color="#f97316" />
                Track {bundle.weather[bundle.weather.length - 1].track_temperature.toFixed(1)}°C
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Wind size={12} color="#38bdf8" />
                Wind {bundle.weather[bundle.weather.length - 1].wind_speed.toFixed(1)} m/s
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Droplets size={12} color="#60a5fa" />
                Hum {bundle.weather[bundle.weather.length - 1].humidity.toFixed(0)}%
              </span>
            </div>
          </div>

          <svg viewBox="0 0 800 120" style={{ width: '100%', height: 'auto', display: 'block', background: '#0c0c10', borderRadius: 9, border: '1px solid rgba(255,255,255,0.08)' }}>
            {(() => {
              const ws = bundle.weather;
              const minT = Math.min(...ws.map((w) => Math.min(w.air_temperature, w.track_temperature))) - 2;
              const maxT = Math.max(...ws.map((w) => Math.max(w.air_temperature, w.track_temperature))) + 2;
              const path = (fn: (w: typeof ws[0]) => number) =>
                ws
                  .map((w, i) => {
                    const x = 20 + (i / Math.max(1, ws.length - 1)) * 760;
                    const y = 14 + (1 - (fn(w) - minT) / Math.max(1, maxT - minT)) * 90;
                    return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                  })
                  .join(' ');
              return (
                <>
                  <path d={path((w) => w.track_temperature)} fill="none" stroke="#f97316" strokeWidth="2.2" />
                  <path d={path((w) => w.air_temperature)} fill="none" stroke="#38bdf8" strokeWidth="2" strokeDasharray="5 3" />
                  <text x={24} y={24} fill="#f97316" fontSize="10" fontFamily="JetBrains Mono, monospace">TRACK °C</text>
                  <text x={94} y={24} fill="#38bdf8" fontSize="10" fontFamily="JetBrains Mono, monospace">AIR °C</text>
                </>
              );
            })()}
          </svg>
        </div>
      )}
    </div>
  );
};
