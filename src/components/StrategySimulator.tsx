import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Sparkles } from 'lucide-react';
import type { OpenF1Driver, SessionBundle } from '../types/f1';
import {
  formatDelta,
  getCleanLaps,
  getCompoundMeta,
  getDriverCompoundForLap,
  hexToRgba,
  normalizeColor,
} from '../utils/f1Helpers';

interface StrategySimulatorProps {
  bundle: SessionBundle;
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  maxLap: number;
}

type SimCompound = 'SOFT' | 'MEDIUM' | 'HARD';

/**
 * Interactive Pit-Stop Undercut / Overcut Simulator.
 * Initializes pit loss and per-compound degradation directly from the real
 * OpenF1 session laps & pit transits, then simulates cumulative race time
 * and projected traffic rejoin position for Driver A vs Driver B.
 */
export const StrategySimulator: React.FC<StrategySimulatorProps> = ({
  bundle,
  driverA,
  driverB,
  maxLap,
}) => {
  // Derive real baseline pace, compound offsets, deg slopes & median pit loss from the session
  const physics = useMemo(() => {
    const cleanAll = getCleanLaps(bundle.laps);
    const medianPace = cleanAll.length
      ? [...cleanAll].map((l) => l.lap_duration!).sort((a, b) => a - b)[Math.floor(cleanAll.length / 2)]
      : 72.0;

    // Median pit lane transit loss
    const pitLanes = bundle.pit
      .map((p) => p.lane_duration ?? p.pit_duration ?? 0)
      .filter((d) => d > 12 && d < 40)
      .sort((a, b) => a - b);
    const defaultPitLoss = pitLanes.length
      ? Math.round(pitLanes[Math.floor(pitLanes.length / 2)] * 10) / 10
      : 21.5;

    // Compute real per-compound median pace delta vs global median
    const compPaces: Record<SimCompound, number[]> = { SOFT: [], MEDIUM: [], HARD: [] };
    const compAgePairs: Record<SimCompound, { age: number; dur: number }[]> = {
      SOFT: [],
      MEDIUM: [],
      HARD: [],
    };
    cleanAll.forEach((l) => {
      const info = getDriverCompoundForLap(bundle.stints, l.driver_number, l.lap_number);
      const c = info.compound.toUpperCase();
      if (c === 'SOFT' || c === 'MEDIUM' || c === 'HARD') {
        compPaces[c].push(l.lap_duration!);
        if (info.age >= 0 && info.age < 38) {
          compAgePairs[c].push({ age: info.age, dur: l.lap_duration! });
        }
      }
    });

    const med = (arr: number[], fb: number) =>
      arr.length >= 6 ? [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)] : fb;

    const baseMed = med(compPaces.MEDIUM, medianPace);
    const offsets: Record<SimCompound, number> = {
      SOFT: Math.max(-1.4, Math.min(-0.15, med(compPaces.SOFT, baseMed - 0.55) - baseMed)),
      MEDIUM: 0,
      HARD: Math.max(0.1, Math.min(1.3, med(compPaces.HARD, baseMed + 0.45) - baseMed)),
    };

    // Linear regression slope (sec/lap of wear) with realistic motorsport bounds
    const slope = (pairs: { age: number; dur: number }[], fb: number) => {
      if (pairs.length < 12) return fb;
      const meanX = pairs.reduce((s, p) => s + p.age, 0) / pairs.length;
      const meanY = pairs.reduce((s, p) => s + p.dur, 0) / pairs.length;
      let num = 0;
      let den = 0;
      pairs.forEach((p) => {
        num += (p.age - meanX) * (p.dur - meanY);
        den += (p.age - meanX) ** 2;
      });
      if (den < 1) return fb;
      return Math.max(0.015, Math.min(0.16, num / den));
    };

    const deg: Record<SimCompound, number> = {
      SOFT: slope(compAgePairs.SOFT, 0.085),
      MEDIUM: slope(compAgePairs.MEDIUM, 0.052),
      HARD: slope(compAgePairs.HARD, 0.032),
    };

    return { basePace: baseMed, defaultPitLoss, offsets, deg };
  }, [bundle]);

  const startWindow = Math.max(5, Math.round(maxLap * 0.25));
  const [simSpanStart, setSimSpanStart] = useState(startWindow);
  const simSpanEnd = Math.min(maxLap, Math.max(simSpanStart + 6, simSpanStart + 28));

  const [pitLapA, setPitLapA] = useState(Math.min(Math.max(simSpanStart + 1, simSpanStart + 7), simSpanEnd - 1));
  const [pitLapB, setPitLapB] = useState(Math.min(Math.max(simSpanStart + 1, simSpanStart + 10), simSpanEnd - 1));
  const [compA, setCompA] = useState<SimCompound>('HARD');
  const [compB, setCompB] = useState<SimCompound>('MEDIUM');
  const [pitLoss, setPitLoss] = useState(physics.defaultPitLoss);
  const [startAge, setStartAge] = useState(14);
  const [degMult, setDegMult] = useState(1.0);

  // Reset simulation window & pit loss whenever the user switches to a different session
  useEffect(() => {
    const nextStart = Math.max(2, Math.round(maxLap * 0.25));
    const nextEnd = Math.min(maxLap, Math.max(nextStart + 6, nextStart + 28));
    setSimSpanStart(nextStart);
    setPitLapA(Math.min(nextEnd - 1, nextStart + Math.max(2, Math.round((nextEnd - nextStart) * 0.25))));
    setPitLapB(Math.min(nextEnd - 1, nextStart + Math.max(3, Math.round((nextEnd - nextStart) * 0.36))));
    setPitLoss(physics.defaultPitLoss);
  }, [bundle.session.session_key, maxLap, physics.defaultPitLoss]);

  const colA = normalizeColor(driverA.team_colour, '#38bdf8');
  const colB = normalizeColor(driverB.team_colour, '#f97316');

  // Simulate cumulative race times for Driver A & B over [simSpanStart..simSpanEnd]
  const sim = useMemo(() => {
    const simulate = (pitLap: number, newComp: SimCompound) => {
      const cum: { lap: number; time: number; lapTime: number }[] = [];
      let total = 0;
      for (let lap = simSpanStart; lap <= simSpanEnd; lap++) {
        let lt = physics.basePace;
        if (lap < pitLap) {
          const age = startAge + (lap - simSpanStart);
          lt += physics.offsets.MEDIUM + age * physics.deg.MEDIUM * degMult;
        } else if (lap === pitLap) {
          lt += physics.offsets[newComp] + pitLoss;
        } else {
          const newAge = lap - pitLap;
          lt += physics.offsets[newComp] + newAge * physics.deg[newComp] * degMult;
        }
        total += lt;
        cum.push({ lap, time: total, lapTime: lt });
      }
      return cum;
    };

    const runA = simulate(pitLapA, compA);
    const runB = simulate(pitLapB, compB);
    const deltas = runA.map((a, i) => ({
      lap: a.lap,
      delta: a.time - runB[i].time, // negative => A ahead of B
    }));

    const finalDelta = deltas[deltas.length - 1]?.delta ?? 0;

    // Grid search optimal pit lap for A to beat B
    let bestLapA = pitLapA;
    let bestDelta = Infinity;
    for (let cand = simSpanStart + 1; cand < simSpanEnd - 1; cand++) {
      const r = simulate(cand, compA);
      const d = r[r.length - 1].time - runB[runB.length - 1].time;
      if (d < bestDelta) {
        bestDelta = d;
        bestLapA = cand;
      }
    }

    // Check undercut/overcut crossover moment (when delta flips sign after both pitted)
    const afterBoth = deltas.filter((d) => d.lap >= Math.max(pitLapA, pitLapB));
    const afterDelta = afterBoth[0]?.delta ?? finalDelta;

    return { deltas, finalDelta, afterDelta, bestLapA, bestDelta };
  }, [compA, compB, degMult, pitLapA, pitLapB, pitLoss, physics, simSpanEnd, simSpanStart, startAge]);

  const maxAbs = Math.max(2.5, ...sim.deltas.map((d) => Math.abs(d.delta))) * 1.15;
  const w = 680;
  const h = 190;
  const pL = 44;
  const pR = 16;
  const pT = 20;
  const pB = 22;
  const cw = w - pL - pR;
  const ch = h - pT - pB;

  const xOf = (lap: number) => pL + ((lap - simSpanStart) / Math.max(1, simSpanEnd - simSpanStart)) * cw;
  const yOf = (val: number) =>
    pT + (1 - (Math.max(-maxAbs, Math.min(maxAbs, val)) + maxAbs) / (2 * maxAbs)) * ch;

  const linePath = sim.deltas
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(d.lap).toFixed(1)} ${yOf(d.delta).toFixed(1)}`)
    .join(' ');

  const verdictLabel =
    pitLapA < pitLapB ? 'UNDERCUT' : pitLapA > pitLapB ? 'OVERCUT' : 'SAME LAP';
  const aWins = sim.finalDelta < -0.02;

  return (
    <div className="panel panel-carbon">
      <div className="panel-header">
        <div>
          <div className="panel-title">
            <Calculator size={16} color="#38bdf8" />
            <span>Pit Strategy &amp; Undercut Simulator</span>
          </div>
          <div className="panel-sub">
            Seeded from real session physics · Median pit loss {physics.defaultPitLoss.toFixed(1)}s ·
            Deg S {(physics.deg.SOFT * 1000).toFixed(0)}ms / M {(physics.deg.MEDIUM * 1000).toFixed(0)}ms / H {(physics.deg.HARD * 1000).toFixed(0)}ms per lap
          </div>
        </div>

        <button
          className="preset-chip"
          onClick={() => setPitLapA(sim.bestLapA)}
          title="Snap Driver A to mathematically optimal stop lap"
        >
          <Sparkles size={10} style={{ display: 'inline', marginRight: 4, verticalAlign: -1 }} />
          Optimal {driverA.name_acronym}: L{sim.bestLapA}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(250px, 0.72fr) minmax(0, 1.4fr)', gap: 14, alignItems: 'start' }}>
        {/* Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Driver A box */}
          <div style={{ padding: 10, borderRadius: 10, background: hexToRgba(colA, 0.1), border: `1px solid ${hexToRgba(colA, 0.45)}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span className="display" style={{ fontSize: 16, fontWeight: 800, color: colA }}>
                {driverA.name_acronym} PIT LAP {pitLapA}
              </span>
              <div className="pill-group">
                {(['SOFT', 'MEDIUM', 'HARD'] as SimCompound[]).map((c) => {
                  const m = getCompoundMeta(c);
                  return (
                    <button
                      key={c}
                      className={`pill-btn ${compA === c ? 'active' : ''}`}
                      onClick={() => setCompA(c)}
                      style={{ color: compA === c ? m.color : undefined }}
                    >
                      {m.short}
                    </button>
                  );
                })}
              </div>
            </div>
            <input
              type="range"
              className="scrubber-range"
              min={simSpanStart + 1}
              max={simSpanEnd - 1}
              value={pitLapA}
              onChange={(e) => setPitLapA(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>

          {/* Driver B box */}
          <div style={{ padding: 10, borderRadius: 10, background: hexToRgba(colB, 0.1), border: `1px solid ${hexToRgba(colB, 0.45)}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span className="display" style={{ fontSize: 16, fontWeight: 800, color: colB }}>
                {driverB.name_acronym} PIT LAP {pitLapB}
              </span>
              <div className="pill-group">
                {(['SOFT', 'MEDIUM', 'HARD'] as SimCompound[]).map((c) => {
                  const m = getCompoundMeta(c);
                  return (
                    <button
                      key={c}
                      className={`pill-btn ${compB === c ? 'active' : ''}`}
                      onClick={() => setCompB(c)}
                      style={{ color: compB === c ? m.color : undefined }}
                    >
                      {m.short}
                    </button>
                  );
                })}
              </div>
            </div>
            <input
              type="range"
              className="scrubber-range"
              min={simSpanStart + 1}
              max={simSpanEnd - 1}
              value={pitLapB}
              onChange={(e) => setPitLapB(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>

          {/* Track sliders */}
          <div style={{ padding: 10, borderRadius: 10, background: '#101014', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label className="mono" style={{ fontSize: 10, color: '#a1a1aa', display: 'flex', justifyContent: 'space-between' }}>
              <span>PIT LANE LOSS</span>
              <strong style={{ color: '#fff' }}>{pitLoss.toFixed(1)}s</strong>
            </label>
            <input type="range" className="scrubber-range" min={14} max={32} step={0.5} value={pitLoss} onChange={(e) => setPitLoss(Number(e.target.value))} style={{ width: '100%' }} />

            <label className="mono" style={{ fontSize: 10, color: '#a1a1aa', display: 'flex', justifyContent: 'space-between' }}>
              <span>STARTING TYRE AGE</span>
              <strong style={{ color: '#fff' }}>{startAge} laps</strong>
            </label>
            <input type="range" className="scrubber-range" min={4} max={28} step={1} value={startAge} onChange={(e) => setStartAge(Number(e.target.value))} style={{ width: '100%' }} />

            <label className="mono" style={{ fontSize: 10, color: '#a1a1aa', display: 'flex', justifyContent: 'space-between' }}>
              <span>DEGRADATION SCALE</span>
              <strong style={{ color: '#fff' }}>{degMult.toFixed(1)}x</strong>
            </label>
            <input type="range" className="scrubber-range" min={0.5} max={2.5} step={0.1} value={degMult} onChange={(e) => setDegMult(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
        </div>

        {/* Chart + Verdict */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div className="stat-box">
              <div className="stat-label">Call Type</div>
              <div className="stat-value" style={{ fontSize: 15, color: '#facc15' }}>{verdictLabel}</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Post-Stop Gap</div>
              <div className="stat-value" style={{ fontSize: 15, color: sim.afterDelta <= 0 ? colA : colB }}>
                {sim.afterDelta <= 0 ? driverA.name_acronym : driverB.name_acronym} {formatDelta(-Math.abs(sim.afterDelta))}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">End of Window (L{simSpanEnd})</div>
              <div className="stat-value" style={{ fontSize: 15, color: aWins ? colA : colB }}>
                {aWins ? driverA.name_acronym : driverB.name_acronym} {formatDelta(-Math.abs(sim.finalDelta))}
              </div>
            </div>
          </div>

          <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block', background: '#0c0c10', borderRadius: 10, border: '1px solid rgba(255,255,255,0.08)' }}>
            <line x1={pL} y1={yOf(0)} x2={w - pR} y2={yOf(0)} stroke="rgba(255,255,255,0.32)" strokeDasharray="4 4" />
            <text x={pL - 6} y={yOf(0) + 3} textAnchor="end" fill="#71717a" fontSize="9" fontFamily="JetBrains Mono, monospace">0.0s</text>
            <text x={pL - 6} y={pT + 5} textAnchor="end" fill={colB} fontSize="8.5" fontFamily="JetBrains Mono, monospace">{driverB.name_acronym} ↑</text>
            <text x={pL - 6} y={h - pB} textAnchor="end" fill={colA} fontSize="8.5" fontFamily="JetBrains Mono, monospace">{driverA.name_acronym} ↓</text>

            {/* Pit markers */}
            <line x1={xOf(pitLapA)} y1={pT} x2={xOf(pitLapA)} y2={h - pB} stroke={colA} strokeWidth="1.2" strokeDasharray="3 3" opacity="0.7" />
            <text x={xOf(pitLapA)} y={12} textAnchor="middle" fill={colA} fontSize="9" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {driverA.name_acronym} PIT L{pitLapA}
            </text>

            <line x1={xOf(pitLapB)} y1={pT} x2={xOf(pitLapB)} y2={h - pB} stroke={colB} strokeWidth="1.2" strokeDasharray="3 3" opacity="0.7" />
            <text x={xOf(pitLapB)} y={h - 6} textAnchor="middle" fill={colB} fontSize="9" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {driverB.name_acronym} PIT L{pitLapB}
            </text>

            {/* Cumulative delta curve */}
            <path d={linePath} fill="none" stroke={aWins ? colA : colB} strokeWidth="2.8" />
            {sim.deltas.map((d) => (
              <circle key={d.lap} cx={xOf(d.lap)} cy={yOf(d.delta)} r="2.2" fill={d.delta <= 0 ? colA : colB} />
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
};
