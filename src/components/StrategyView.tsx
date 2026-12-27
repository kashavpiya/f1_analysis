import React, { useMemo, useState } from 'react';
import type { SessionBundle } from '../types/f1';
import { StrategySimulator } from './StrategySimulator';
import {
  formatLapTime,
  getCleanLaps,
  getCompoundMeta,
  getDriverCompoundForLap,
  hexToRgba,
  normalizeColor,
} from '../utils/f1Helpers';

interface StrategyViewProps {
  bundle: SessionBundle;
  driverANum: number;
  driverBNum: number;
}

export const StrategyView: React.FC<StrategyViewProps> = ({
  bundle,
  driverANum,
  driverBNum,
}) => {
  const [hoverLap, setHoverLap] = useState<number | null>(null);

  const orderedDrivers = useMemo(() => {
    const resMap = new Map(bundle.results.map((r) => [r.driver_number, r.position ?? 99]));
    return [...bundle.drivers].sort(
      (a, b) => (resMap.get(a.driver_number) ?? 99) - (resMap.get(b.driver_number) ?? 99)
    );
  }, [bundle.drivers, bundle.results]);

  const maxLap = useMemo(() => {
    let m = 1;
    bundle.laps.forEach((l) => {
      if (l.lap_number > m) m = l.lap_number;
    });
    bundle.stints.forEach((s) => {
      if (s.lap_end > m) m = s.lap_end;
    });
    return m;
  }, [bundle.laps, bundle.stints]);

  // Pit stop leaderboard sorted by fastest stop/lane duration
  const pitBoard = useMemo(() => {
    const drvMap = new Map(bundle.drivers.map((d) => [d.driver_number, d]));
    return bundle.pit
      .map((p) => ({
        ...p,
        dur: p.stop_duration ?? p.lane_duration ?? p.pit_duration ?? 0,
        isStop: p.stop_duration != null && p.stop_duration > 0,
        driver: drvMap.get(p.driver_number),
      }))
      .filter((p) => p.dur > 1 && p.dur < 60 && p.driver)
      .sort((a, b) => a.dur - b.dur)
      .slice(0, 14);
  }, [bundle.pit, bundle.drivers]);

  // Pace curve data for Driver A & B (also exclude pit-in laps from bundle.pit)
  const paceData = useMemo(() => {
    const pitKeys = new Set(bundle.pit.map((p) => `${p.driver_number}_${p.lap_number}`));
    const pitAdjKeys = new Set(bundle.pit.map((p) => `${p.driver_number}_${p.lap_number + 1}`));
    const filterClean = (drv: number) =>
      getCleanLaps(bundle.laps, drv).filter(
        (l) =>
          !pitKeys.has(`${drv}_${l.lap_number}`) &&
          !pitAdjKeys.has(`${drv}_${l.lap_number}`)
      );
    const cleanA = filterClean(driverANum);
    const cleanB = filterClean(driverBNum);
    const all = [...cleanA, ...cleanB].map((l) => l.lap_duration!);
    const minT = all.length ? Math.min(...all) - 0.3 : 65;
    const maxT = all.length ? Math.max(...all) + 0.4 : 80;
    return { cleanA, cleanB, minT, maxT };
  }, [bundle.laps, bundle.pit, driverANum, driverBNum]);

  const drvA = bundle.drivers.find((d) => d.driver_number === driverANum);
  const drvB = bundle.drivers.find((d) => d.driver_number === driverBNum);
  const colA = normalizeColor(drvA?.team_colour, '#38bdf8');
  const colB = normalizeColor(drvB?.team_colour, '#f97316');

  // Full-field clean-lap pace distribution (min / Q1 / median / Q3 / max)
  const paceDist = useMemo(() => {
    const pitKeys = new Set(bundle.pit.map((p) => `${p.driver_number}_${p.lap_number}`));
    const pitAdj = new Set(bundle.pit.map((p) => `${p.driver_number}_${p.lap_number + 1}`));
    const rows = bundle.drivers
      .map((drv) => {
        const durs = getCleanLaps(bundle.laps, drv.driver_number)
          .filter((l) => !pitKeys.has(`${drv.driver_number}_${l.lap_number}`) && !pitAdj.has(`${drv.driver_number}_${l.lap_number}`))
          .map((l) => l.lap_duration!)
          .sort((a, b) => a - b);
        if (durs.length < 4) return null;
        const q = (p: number) => durs[Math.min(durs.length - 1, Math.floor(durs.length * p))];
        return {
          driver: drv,
          color: normalizeColor(drv.team_colour),
          min: durs[0],
          q1: q(0.25),
          med: q(0.5),
          q3: q(0.75),
          max: durs[durs.length - 1],
          count: durs.length,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r != null)
      .sort((a, b) => a.med - b.med);
    const minAll = rows.length ? Math.min(...rows.map((r) => r.min)) : 65;
    const maxAll = rows.length ? Math.max(...rows.map((r) => r.q3)) + 0.6 : 80;
    return { rows, minAll, maxAll };
  }, [bundle.drivers, bundle.laps, bundle.pit]);

  // Position evolution per lap for top 10 + selected A & B
  const positionLines = useMemo(() => {
    const drvLapEnd = new Map<number, Map<number, number>>();
    bundle.laps.forEach((l) => {
      if (!l.date_start || !l.lap_duration) return;
      const end = new Date(l.date_start).getTime() + l.lap_duration * 1000;
      if (!drvLapEnd.has(l.driver_number)) drvLapEnd.set(l.driver_number, new Map());
      drvLapEnd.get(l.driver_number)!.set(l.lap_number, end);
    });

    const lapRanks = new Map<number, Map<number, number>>();
    for (let lap = 1; lap <= maxLap; lap++) {
      const entries: { d: number; t: number }[] = [];
      drvLapEnd.forEach((lm, d) => {
        const t = lm.get(lap);
        if (t != null) entries.push({ d, t });
      });
      entries.sort((a, b) => a.t - b.t);
      const rm = new Map<number, number>();
      entries.forEach((e, i) => rm.set(e.d, i + 1));
      lapRanks.set(lap, rm);
    }

    return orderedDrivers.map((d) => {
      const pts: { lap: number; pos: number }[] = [];
      for (let lap = 1; lap <= maxLap; lap++) {
        const p = lapRanks.get(lap)?.get(d.driver_number);
        if (p != null) pts.push({ lap, pos: p });
      }
      return { driver: d, color: normalizeColor(d.team_colour), pts };
    });
  }, [bundle.laps, maxLap, orderedDrivers]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* TYRE STINT GANTT */}
      <div className="panel panel-carbon">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <span className="accent-bar" />
              <span>Tyre Strategy Stint Matrix</span>
            </div>
            <div className="panel-sub">Real compound usage, stint lengths & pit stop windows across {maxLap} laps</div>
          </div>
          <div style={{ display: 'flex', gap: 10, fontSize: 10.5 }} className="mono">
            {(['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'] as const).map((c) => {
              const m = getCompoundMeta(c);
              return (
                <span key={c} style={{ display: 'flex', alignItems: 'center', gap: 4, color: '#cbd5e1' }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: m.color }} />
                  {m.label}
                </span>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, overflowX: 'auto' }}>
          {orderedDrivers.map((drv, idx) => {
            const stints = bundle.stints
              .filter((s) => s.driver_number === drv.driver_number)
              .sort((a, b) => a.stint_number - b.stint_number);
            const isSel = drv.driver_number === driverANum || drv.driver_number === driverBNum;
            const col = normalizeColor(drv.team_colour);
            return (
              <div
                key={drv.driver_number}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '98px 1fr 48px',
                  alignItems: 'center',
                  gap: 10,
                  padding: '3px 6px',
                  borderRadius: 6,
                  minWidth: 640,
                  background: isSel ? hexToRgba(col, 0.1) : 'transparent',
                  border: `1px solid ${isSel ? hexToRgba(col, 0.5) : 'transparent'}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="mono" style={{ fontSize: 10, color: '#71717a', width: 20, textAlign: 'right' }}>
                    P{idx + 1}
                  </span>
                  <span style={{ width: 3, height: 15, borderRadius: 2, background: col }} />
                  <span className="display" style={{ fontSize: 15, fontWeight: 800 }}>
                    {drv.name_acronym}
                  </span>
                </div>

                <div style={{ position: 'relative', height: 22, background: 'rgba(255,255,255,0.05)', borderRadius: 5, overflow: 'hidden' }}>
                  {stints.map((s) => {
                    const leftPct = ((Math.max(1, s.lap_start) - 1) / maxLap) * 100;
                    const end = s.lap_end > 0 ? s.lap_end : maxLap;
                    const widthPct = Math.max(1.5, ((end - Math.max(1, s.lap_start) + 1) / maxLap) * 100);
                    const meta = getCompoundMeta(s.compound);
                    const lapsCount = end - s.lap_start + 1;
                    return (
                      <div
                        key={s.stint_number}
                        title={`${drv.name_acronym} Stint ${s.stint_number}: ${meta.label} (L${s.lap_start}–L${end}, age start ${s.tyre_age_at_start})`}
                        style={{
                          position: 'absolute',
                          left: `${leftPct}%`,
                          width: `calc(${widthPct}% - 2px)`,
                          top: 2,
                          bottom: 2,
                          borderRadius: 4,
                          background: meta.bg,
                          border: `1.5px solid ${meta.color}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 4,
                          fontSize: 10,
                          fontFamily: 'var(--font-mono)',
                          fontWeight: 700,
                          color: '#fff',
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <span style={{ color: meta.color }}>{meta.short}</span>
                        {lapsCount >= 4 && <span>{lapsCount}L</span>}
                      </div>
                    );
                  })}
                </div>

                <span className="mono" style={{ fontSize: 10, color: '#a1a1aa', textAlign: 'right' }}>
                  {stints.length > 0 ? `${stints.length - 1} stop` : '—'}
                </span>
              </div>
            );
          })}
          {/* Lap axis */}
          <div style={{ display: 'grid', gridTemplateColumns: '98px 1fr 48px', gap: 10, minWidth: 640, marginTop: 4 }}>
            <div />
            <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, color: '#71717a' }}>
              <span>L1</span>
              <span>L{Math.round(maxLap * 0.25)}</span>
              <span>L{Math.round(maxLap * 0.5)}</span>
              <span>L{Math.round(maxLap * 0.75)}</span>
              <span>L{maxLap}</span>
            </div>
            <div />
          </div>
        </div>
      </div>

      {/* PACE DEGRADATION & PIT BOARD */}
      <div className="two-col">
        {/* Pace degradation chart */}
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <span className="accent-bar" />
                <span>Race Pace & Degradation</span>
              </div>
              <div className="panel-sub">Clean lap times (pit/SC outliers removed)</div>
            </div>
            <div className="mono" style={{ fontSize: 10.5, display: 'flex', gap: 10 }}>
              <span style={{ color: colA }}>● {drvA?.name_acronym}</span>
              <span style={{ color: colB }}>● {drvB?.name_acronym}</span>
            </div>
          </div>

          <svg viewBox="0 0 600 230" style={{ width: '100%', height: 'auto', display: 'block', background: '#0c0c10', borderRadius: 9, border: '1px solid rgba(255,255,255,0.08)' }}>
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = 20 + t * 180;
              const val = paceData.maxT - t * (paceData.maxT - paceData.minT);
              return (
                <g key={t}>
                  <line x1={48} y1={y} x2={582} y2={y} stroke="rgba(148,163,184,0.1)" />
                  <text x={42} y={y + 3} textAnchor="end" fill="#71717a" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                    {val.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {[
              { laps: paceData.cleanA, color: colA },
              { laps: paceData.cleanB, color: colB },
            ].map((s, si) => {
              const pts = s.laps
                .sort((a, b) => a.lap_number - b.lap_number)
                .map((l) => {
                  const x = 48 + (l.lap_number / Math.max(1, maxLap)) * 534;
                  const y = 20 + (1 - (l.lap_duration! - paceData.minT) / Math.max(0.5, paceData.maxT - paceData.minT)) * 180;
                  return { x, y, l };
                });
              const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
              return (
                <g key={si}>
                  <path d={pathD} fill="none" stroke={s.color} strokeWidth="2" strokeOpacity="0.88" />
                  {pts.map((p) => {
                    const comp = getDriverCompoundForLap(bundle.stints, p.l.driver_number, p.l.lap_number);
                    const cMeta = getCompoundMeta(comp.compound);
                    return (
                      <circle
                        key={`${si}-${p.l.lap_number}`}
                        cx={p.x}
                        cy={p.y}
                        r={hoverLap === p.l.lap_number ? 4.5 : 2.8}
                        fill={cMeta.color}
                        stroke={s.color}
                        strokeWidth="1.2"
                        onMouseEnter={() => setHoverLap(p.l.lap_number)}
                        onMouseLeave={() => setHoverLap(null)}
                      >
                        <title>{`L${p.l.lap_number} · ${formatLapTime(p.l.lap_duration)} (${cMeta.label})`}</title>
                      </circle>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Pit Stop Leaderboard */}
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <span className="accent-bar" />
                <span>Pit Stop Leaderboard</span>
              </div>
              <div className="panel-sub">{pitBoard[0]?.isStop ? 'Fastest stationary tyre changes' : 'Fastest total pit lane transits'}</div>
            </div>
          </div>

          {pitBoard.length === 0 ? (
            <div className="empty-state">No pit stops recorded for this session.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {pitBoard.slice(0, 10).map((p, i) => {
                const fastest = pitBoard[0].dur || 2;
                const slowest = pitBoard[Math.min(9, pitBoard.length - 1)].dur || fastest + 1;
                const span = Math.max(0.25, slowest - fastest);
                // Invert so #1 fastest stop displays the longest bar
                const pct = Math.max(38, Math.min(100, 100 - ((p.dur - fastest) / span) * 56));
                const col = normalizeColor(p.driver?.team_colour);
                return (
                  <div
                    key={`${p.driver_number}-${p.lap_number}-${i}`}
                    style={{ display: 'grid', gridTemplateColumns: '22px 52px 1fr 58px 42px', alignItems: 'center', gap: 8 }}
                  >
                    <span className="mono" style={{ fontSize: 10.5, color: i === 0 ? '#a855f7' : '#71717a', fontWeight: 700 }}>
                      {i + 1}
                    </span>
                    <span className="display" style={{ fontSize: 14, fontWeight: 800, color: col }}>
                      {p.driver?.name_acronym}
                    </span>
                    <div style={{ height: 14, background: 'rgba(255,255,255,0.06)', borderRadius: 4, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          background: i === 0 ? 'linear-gradient(90deg,#9333ea,#c084fc)' : hexToRgba(col, 0.85),
                          borderRadius: 4,
                        }}
                      />
                    </div>
                    <span className="mono" style={{ fontSize: 11, fontWeight: 700, textAlign: 'right' }}>
                      {p.dur.toFixed(2)}s
                    </span>
                    <span className="mono" style={{ fontSize: 10, color: '#71717a', textAlign: 'right' }}>
                      L{p.lap_number}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* INTERACTIVE PIT-STOP UNDERCUT / OVERCUT SIMULATOR */}
      {drvA && drvB && (
        <StrategySimulator bundle={bundle} driverA={drvA} driverB={drvB} maxLap={maxLap} />
      )}

      {/* FULL-FIELD CLEAN PACE DISTRIBUTION (BOX-PLOT) */}
      {paceDist.rows.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <span className="accent-bar" />
                <span>Full-Field Race Pace Distribution</span>
              </div>
              <div className="panel-sub">Sorted by median clean lap (pit/SC removed) · Box = Q1–Q3, tick = median, dot = fastest</div>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {paceDist.rows.map((r, i) => {
              const span = Math.max(0.5, paceDist.maxAll - paceDist.minAll);
              const pct = (v: number) => Math.max(0, Math.min(100, ((v - paceDist.minAll) / span) * 100));
              const isSel = r.driver.driver_number === driverANum || r.driver.driver_number === driverBNum;
              return (
                <div
                  key={r.driver.driver_number}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '24px 50px 1fr 64px',
                    alignItems: 'center',
                    gap: 10,
                    padding: '2px 6px',
                    borderRadius: 6,
                    background: isSel ? hexToRgba(r.color, 0.12) : 'transparent',
                  }}
                >
                  <span className="mono" style={{ fontSize: 10, color: '#71717a', textAlign: 'right' }}>{i + 1}</span>
                  <span className="display" style={{ fontSize: 14, fontWeight: 800, color: r.color }}>{r.driver.name_acronym}</span>
                  <div style={{ position: 'relative', height: 18, background: '#101014', borderRadius: 4 }}>
                    {/* Whisker min-to-q3 */}
                    <div
                      style={{
                        position: 'absolute',
                        top: '50%',
                        left: `${pct(r.min)}%`,
                        width: `${Math.max(0.5, pct(r.q3) - pct(r.min))}%`,
                        height: 1.5,
                        background: hexToRgba(r.color, 0.55),
                        transform: 'translateY(-50%)',
                      }}
                    />
                    {/* IQR Box */}
                    <div
                      title={`${r.driver.name_acronym}: Best ${formatLapTime(r.min)} · Median ${formatLapTime(r.med)} · Q3 ${formatLapTime(r.q3)} (${r.count} clean laps)`}
                      style={{
                        position: 'absolute',
                        top: 3,
                        bottom: 3,
                        left: `${pct(r.q1)}%`,
                        width: `${Math.max(1.2, pct(r.q3) - pct(r.q1))}%`,
                        borderRadius: 3,
                        background: hexToRgba(r.color, 0.42),
                        border: `1.5px solid ${r.color}`,
                      }}
                    />
                    {/* Median tick */}
                    <div
                      style={{
                        position: 'absolute',
                        top: 2,
                        bottom: 2,
                        left: `${pct(r.med)}%`,
                        width: 2.5,
                        borderRadius: 1,
                        background: '#fff',
                        transform: 'translateX(-50%)',
                      }}
                    />
                    {/* Best lap dot */}
                    <div
                      style={{
                        position: 'absolute',
                        top: '50%',
                        left: `${pct(r.min)}%`,
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: '#c084fc',
                        transform: 'translate(-50%, -50%)',
                      }}
                    />
                  </div>
                  <span className="mono" style={{ fontSize: 10.5, color: '#cbd5e1', textAlign: 'right' }}>
                    {formatLapTime(r.med)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* LAP-BY-LAP POSITION CHART */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <span className="accent-bar" />
              <span>Race Position Evolution</span>
            </div>
            <div className="panel-sub">Selected drivers highlighted — entire field traced behind</div>
          </div>
        </div>

        <svg viewBox="0 0 900 260" style={{ width: '100%', height: 'auto', display: 'block', background: '#0c0c10', borderRadius: 10, border: '1px solid rgba(255,255,255,0.08)' }}>
          {[1, 5, 10, 15, 20].map((pos) => {
            const y = 20 + ((pos - 1) / 19) * 218;
            return (
              <g key={pos}>
                <line x1={38} y1={y} x2={855} y2={y} stroke="rgba(148,163,184,0.09)" />
                <text x={30} y={y + 3} textAnchor="end" fill="#71717a" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                  P{pos}
                </text>
              </g>
            );
          })}
          {positionLines.map((line) => {
            const isSel = line.driver.driver_number === driverANum || line.driver.driver_number === driverBNum;
            const d = line.pts
              .map((p, i) => {
                const x = 38 + ((p.lap - 1) / Math.max(1, maxLap - 1)) * 817;
                const y = 20 + ((p.pos - 1) / 19) * 218;
                return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
              })
              .join(' ');
            const last = line.pts[line.pts.length - 1];
            const lastY = last ? 20 + ((last.pos - 1) / 19) * 218 : 20;
            return (
              <g key={line.driver.driver_number}>
                <path
                  d={d}
                  fill="none"
                  stroke={line.color}
                  strokeWidth={isSel ? 3 : 1.15}
                  strokeOpacity={isSel ? 1 : 0.28}
                />
                {last && isSel && (
                  <text
                    x={860}
                    y={lastY + 3}
                    fill={line.color}
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {line.driver.name_acronym}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
