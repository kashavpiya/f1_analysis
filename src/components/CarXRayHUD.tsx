import React from 'react';
import { F1CarGraphic, MiniF1Silhouette } from './F1CarGraphic';
import { getCompoundMeta, hexToRgba } from '../utils/f1Helpers';
import type { OpenF1Driver, TelemetrySample } from '../types/f1';

interface CarXRayHUDProps {
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  colorA: string;
  colorB: string;
  sampleA: TelemetrySample;
  sampleB: TelemetrySample;
  deltaSec: number; // sampleA.elapsed - sampleB.elapsed (negative => A ahead)
  compoundA: string;
  compoundB: string;
  ageA: number;
  ageB: number;
  hasDrsData: boolean;
}

const ShiftLights: React.FC<{ rpm: number }> = ({ rpm }) => {
  const maxRpm = 12800;
  const minRpm = 8500;
  const ratio = Math.max(0, Math.min(1, (rpm - minRpm) / (maxRpm - minRpm)));
  const total = 15;
  const lit = Math.round(ratio * total);
  return (
    <div style={{ display: 'flex', gap: 3, alignItems: 'center', justifyContent: 'center' }}>
      {Array.from({ length: total }).map((_, i) => {
        const active = i < lit;
        const color = i < 5 ? '#22c55e' : i < 10 ? '#ef4444' : '#38bdf8';
        return (
          <div
            key={i}
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: active ? color : '#1e2433',
              boxShadow: active ? `0 0 8px ${color}` : 'none',
              transition: 'background 60ms linear',
            }}
          />
        );
      })}
    </div>
  );
};

const GForceCircle: React.FC<{ latG: number; lonG: number; color: string }> = ({
  latG,
  lonG,
  color,
}) => {
  const maxG = 5.5;
  const cx = 32;
  const cy = 32;
  const rMax = 24;
  const dx = Math.max(-rMax, Math.min(rMax, (latG / maxG) * rMax));
  const dy = Math.max(-rMax, Math.min(rMax, (-lonG / maxG) * rMax));
  const totalG = Math.hypot(latG, lonG);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <svg viewBox="0 0 64 64" width={60} height={60}>
        <circle cx={cx} cy={cy} r={rMax} fill="#0a0d14" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2" />
        <circle cx={cx} cy={cy} r={rMax * 0.5} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="0.9" strokeDasharray="2 2" />
        <line x1={cx - rMax} y1={cy} x2={cx + rMax} y2={cy} stroke="rgba(255,255,255,0.08)" strokeWidth="0.9" />
        <line x1={cx} y1={cy - rMax} x2={cx} y2={cy + rMax} stroke="rgba(255,255,255,0.08)" strokeWidth="0.9" />
        <line x1={cx} y1={cy} x2={cx + dx} y2={cy + dy} stroke={color} strokeWidth="2" strokeOpacity="0.6" />
        <circle
          cx={cx + dx}
          cy={cy + dy}
          r="4.2"
          fill={color}
          style={{ filter: `drop-shadow(0 0 6px ${color})` }}
        />
      </svg>
      <span className="mono" style={{ fontSize: 10, color: '#a1a1aa' }}>
        {totalG.toFixed(1)}G
      </span>
    </div>
  );
};

interface SingleCarCardProps {
  driver: OpenF1Driver;
  color: string;
  sample: TelemetrySample;
  compound: string;
  age: number;
  hasDrsData: boolean;
  isAhead: boolean;
}

const SingleCarCard: React.FC<SingleCarCardProps> = ({
  driver,
  color,
  sample,
  compound,
  age,
  hasDrsData,
  isAhead,
}) => {
  const cMeta = getCompoundMeta(compound);
  return (
    <div
      style={{
        background: `linear-gradient(180deg, ${hexToRgba(color, 0.12)} 0%, rgba(12,15,23,0.95) 55%)`,
        border: `1px solid ${isAhead ? hexToRgba(color, 0.7) : 'rgba(255,255,255,0.08)'}`,
        borderRadius: 12,
        padding: '10px 12px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        position: 'relative',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <div style={{ width: 4, height: 26, borderRadius: 2, background: color }} />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span className="display" style={{ fontSize: 20, fontWeight: 800, lineHeight: 1 }}>
                {driver.name_acronym}
              </span>
              <span className="mono" style={{ fontSize: 11, color: '#a1a1aa' }}>
                #{driver.driver_number}
              </span>
              {isAhead && (
                <span
                  className="mono"
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    padding: '1px 5px',
                    borderRadius: 4,
                    background: hexToRgba(color, 0.25),
                    color: '#fff',
                  }}
                >
                  AHEAD
                </span>
              )}
            </div>
            <div style={{ fontSize: 10, color: '#8e8e93', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 130 }}>
              {driver.team_name}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span className="tyre-ring" style={{ color: cMeta.ring, width: 22, height: 22, fontSize: 11 }}>
            {cMeta.short}
          </span>
          <span className="mono" style={{ fontSize: 10, color: '#a1a1aa' }}>
            {age}L
          </span>
        </div>
      </div>

      {/* Shift lights */}
      <ShiftLights rpm={sample.rpm} />

      {/* Center: animated top-down F1 car + vertical pedal bars + G circle */}
      <div style={{ display: 'grid', gridTemplateColumns: '24px 1fr 24px', alignItems: 'center', gap: 4 }}>
        {/* Brake bar (left) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <span className="mono" style={{ fontSize: 8.5, color: '#f87171', fontWeight: 700 }}>BRK</span>
          <div style={{ width: 10, height: 150, borderRadius: 99, background: '#171c28', border: '1px solid #283145', position: 'relative', overflow: 'hidden' }}>
            <div
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                height: `${Math.max(0, Math.min(100, sample.brake))}%`,
                background: 'linear-gradient(180deg, #ff453a, #b91c1c)',
                boxShadow: sample.brake > 10 ? '0 0 10px rgba(239,68,68,0.8)' : 'none',
                transition: 'height 60ms linear',
              }}
            />
          </div>
          <span className="mono" style={{ fontSize: 9, color: '#a1a1aa' }}>{Math.round(sample.brake)}</span>
        </div>

        {/* Car Rig */}
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '2px 0' }}>
          <F1CarGraphic
            teamColor={color}
            driverNumber={driver.driver_number}
            acronym={driver.name_acronym}
            compound={compound}
            speed={sample.speed}
            throttle={sample.throttle}
            brake={sample.brake}
            gear={sample.gear}
            rpm={sample.rpm}
            drsActive={sample.drsActive}
            steerAngle={sample.steerAngle}
            height={196}
          />
        </div>

        {/* Throttle bar (right) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <span className="mono" style={{ fontSize: 8.5, color: '#4ade80', fontWeight: 700 }}>THR</span>
          <div style={{ width: 10, height: 150, borderRadius: 99, background: '#171c28', border: '1px solid #283145', position: 'relative', overflow: 'hidden' }}>
            <div
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                height: `${Math.max(0, Math.min(100, sample.throttle))}%`,
                background: 'linear-gradient(180deg, #4ade80, #15803d)',
                boxShadow: sample.throttle > 50 ? '0 0 10px rgba(34,197,94,0.65)' : 'none',
                transition: 'height 60ms linear',
              }}
            />
          </div>
          <span className="mono" style={{ fontSize: 9, color: '#a1a1aa' }}>{Math.round(sample.throttle)}</span>
        </div>
      </div>

      {/* Bottom digital telemetry readout */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', alignItems: 'center', gap: 8, paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span className="mono" style={{ fontSize: 28, fontWeight: 700, lineHeight: 1, color: '#fff' }}>
              {Math.round(sample.speed)}
            </span>
            <span className="mono" style={{ fontSize: 10, color: '#8e8e93' }}>KM/H</span>
          </div>
          <div className="mono" style={{ fontSize: 10.5, color: '#a1a1aa', marginTop: 2 }}>
            {Math.round(sample.rpm).toLocaleString()} RPM
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div
            className="mono"
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: '#0b0b0e',
              border: `1.5px solid ${hexToRgba(color, 0.7)}`,
              display: 'grid',
              placeItems: 'center',
              fontSize: 20,
              fontWeight: 700,
              color: '#fff',
            }}
          >
            {sample.gear || 'N'}
          </div>
          <div
            className="mono"
            style={{
              fontSize: 9,
              fontWeight: 700,
              padding: '1px 6px',
              borderRadius: 4,
              letterSpacing: '0.06em',
              background: sample.drsActive
                ? 'rgba(56,189,248,0.22)'
                : hasDrsData
                  ? 'rgba(100,116,139,0.16)'
                  : 'rgba(168,85,247,0.16)',
              border: `1px solid ${
                sample.drsActive
                  ? '#38bdf8'
                  : hasDrsData
                    ? '#334155'
                    : 'rgba(168,85,247,0.4)'
              }`,
              color: sample.drsActive ? '#7dd3fc' : hasDrsData ? '#71717a' : '#c084fc',
            }}
          >
            {hasDrsData ? (sample.drsActive ? 'DRS ON' : 'DRS') : 'AERO'}
          </div>
        </div>

        <GForceCircle latG={sample.latG} lonG={sample.lonG} color={color} />
      </div>
    </div>
  );
};

export const CarXRayHUD: React.FC<CarXRayHUDProps> = ({
  driverA,
  driverB,
  colorA,
  colorB,
  sampleA,
  sampleB,
  deltaSec,
  compoundA,
  compoundB,
  ageA,
  ageB,
  hasDrsData,
}) => {
  // Distance gap estimate in meters based on average speed * time delta
  const avgSpeedMs = ((sampleA.speed + sampleB.speed) / 2) / 3.6;
  const gapMeters = deltaSec * avgSpeedMs; // negative => A is ahead of B
  const carLengths = Math.abs(gapMeters) / 5.63; // modern F1 car is ~5.63m long
  const aAhead = deltaSec <= 0;
  const leaderColor = aAhead ? colorA : colorB;
  const leaderAcronym = aAhead ? driverA.name_acronym : driverB.name_acronym;

  // Map relative position on visual drag strip (-30m..+30m)
  const clamped = Math.max(-35, Math.min(35, gapMeters));
  const offsetPct = (clamped / 35) * 32; // % shift around center

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <SingleCarCard
          driver={driverA}
          color={colorA}
          sample={sampleA}
          compound={compoundA}
          age={ageA}
          hasDrsData={hasDrsData}
          isAhead={deltaSec < -0.005}
        />
        <SingleCarCard
          driver={driverB}
          color={colorB}
          sample={sampleB}
          compound={compoundB}
          age={ageB}
          hasDrsData={hasDrsData}
          isAhead={deltaSec > 0.005}
        />
      </div>

      {/* Live Drag-Race Relative Gap Strip */}
      <div
        style={{
          background: '#0c0c10',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 11,
          padding: '8px 14px 10px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span className="mono" style={{ fontSize: 10, color: '#8e8e93', letterSpacing: '0.08em' }}>
            RELATIVE GAP VISUALIZER · 1 CAR = 5.6M
          </span>
          <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: leaderColor }}>
            {Math.abs(deltaSec) < 0.005
              ? 'DEAD HEAT'
              : `${leaderAcronym} +${Math.abs(deltaSec).toFixed(3)}s · ${Math.abs(gapMeters).toFixed(1)}m (${carLengths.toFixed(1)} cars)`}
          </span>
        </div>

        <div
          style={{
            position: 'relative',
            height: 44,
            borderRadius: 8,
            background: 'linear-gradient(180deg, #10141e 0%, #151b28 50%, #10141e 100%)',
            border: '1px solid #222a3c',
            overflow: 'hidden',
          }}
        >
          {/* Racing lane dashed lines */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: '50%',
              borderTop: '1px dashed rgba(255,255,255,0.12)',
            }}
          />
          {/* Center reference line */}
          <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.18)' }} />

          {/* Car A top lane */}
          <div
            style={{
              position: 'absolute',
              top: 3,
              left: `calc(50% - ${offsetPct}% - 26px)`,
              transition: 'left 70ms linear',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <span className="mono" style={{ fontSize: 9, color: colorA, fontWeight: 700 }}>
              {driverA.name_acronym}
            </span>
            <MiniF1Silhouette color={colorA} width={52} />
          </div>

          {/* Car B bottom lane */}
          <div
            style={{
              position: 'absolute',
              bottom: 3,
              left: `calc(50% + ${offsetPct}% - 26px)`,
              transition: 'left 70ms linear',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <span className="mono" style={{ fontSize: 9, color: colorB, fontWeight: 700 }}>
              {driverB.name_acronym}
            </span>
            <MiniF1Silhouette color={colorB} width={52} />
          </div>
        </div>
      </div>
    </div>
  );
};
