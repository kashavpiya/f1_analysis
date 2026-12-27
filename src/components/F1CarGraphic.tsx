import React, { useId } from 'react';
import { getCompoundMeta } from '../utils/f1Helpers';

interface F1CarGraphicProps {
  teamColor: string;
  driverNumber: number;
  acronym: string;
  compound?: string;
  speed: number;
  throttle: number;
  brake: number;
  gear: number;
  rpm: number;
  drsActive: boolean;
  steerAngle: number; // -1..1
  height?: number;
}

/**
 * High-detail interactive top-down SVG Formula 1 Car Rig.
 * Reacts in real-time to telemetry:
 *  - Steering angle rotates front wheels & push-rod linkage visual
 *  - Brake % heats front/rear brake discs molten orange-red
 *  - DRS opens rear wing slot gap + activates cyan aero slipstream vortices
 *  - Throttle % & RPM drive rear diffuser exhaust glow + rain/harvest LED
 *  - Speed drives slipstream airflow streaks & floor sparks
 *  - Tyre sidewall ring reflects real stint compound (S/M/H/I/W)
 */
export const F1CarGraphic: React.FC<F1CarGraphicProps> = React.memo(({
  teamColor,
  driverNumber,
  compound = 'MEDIUM',
  speed,
  throttle,
  brake,
  drsActive,
  steerAngle,
  height = 250,
}) => {
  const uid = useId().replace(/:/g, '');
  const compoundMeta = getCompoundMeta(compound);

  const steerDeg = Math.max(-22, Math.min(22, steerAngle * 22));
  const brakeHeat = Math.max(0, Math.min(1, brake / 100));
  const throttleNorm = Math.max(0, Math.min(1, throttle / 100));
  const speedNorm = Math.max(0, Math.min(1, speed / 340));
  const showSparks = speed > 210 && (brakeHeat > 0.35 || speed > 305);

  const aeroOpacity = Math.max(0.08, speedNorm * (drsActive ? 0.95 : 0.45));
  const sparkOpacity = showSparks ? Math.min(0.95, (speed - 200) / 140) : 0;

  return (
    <svg
      viewBox="0 0 180 340"
      style={{ height, width: 'auto', overflow: 'visible', filter: 'drop-shadow(0 12px 24px rgba(0,0,0,0.65))' }}
      aria-label={`F1 car #${driverNumber}`}
    >
      <defs>
        <linearGradient id={`body-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#0f131b" />
          <stop offset="22%" stopColor={teamColor} />
          <stop offset="50%" stopColor={teamColor} stopOpacity="0.98" />
          <stop offset="78%" stopColor={teamColor} />
          <stop offset="100%" stopColor="#0b0e15" />
        </linearGradient>

        <linearGradient id={`chassisSheen-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="rgba(255,255,255,0)" />
          <stop offset="46%" stopColor="rgba(255,255,255,0.22)" />
          <stop offset="54%" stopColor="rgba(255,255,255,0.06)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.35)" />
        </linearGradient>

        <linearGradient id={`carbon-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#12161f" />
          <stop offset="50%" stopColor="#262d3d" />
          <stop offset="100%" stopColor="#10131b" />
        </linearGradient>

        <radialGradient id={`brakeGlow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff7ed" stopOpacity={brakeHeat} />
          <stop offset="42%" stopColor="#f97316" stopOpacity={brakeHeat * 0.95} />
          <stop offset="75%" stopColor="#ef4444" stopOpacity={brakeHeat * 0.65} />
          <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={`exhaust-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={drsActive ? '#38bdf8' : '#f97316'} stopOpacity={throttleNorm * 0.85} />
          <stop offset="45%" stopColor={drsActive ? '#0ea5e9' : '#ef4444'} stopOpacity={throttleNorm * 0.4} />
          <stop offset="100%" stopColor="#000" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`drsGlow-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* --- SPEED SLIPSTREAM / AERO FLOW LINES --- */}
      <g opacity={aeroOpacity}>
        <path
          d="M 32 30 Q 22 140 28 295"
          fill="none"
          stroke={drsActive ? '#38bdf8' : teamColor}
          strokeWidth={drsActive ? 1.8 : 1.2}
          className="aero-flow-line"
        />
        <path
          d="M 148 30 Q 158 140 152 295"
          fill="none"
          stroke={drsActive ? '#38bdf8' : teamColor}
          strokeWidth={drsActive ? 1.8 : 1.2}
          className="aero-flow-line"
        />
        <path
          d="M 52 10 Q 48 160 54 315"
          fill="none"
          stroke={drsActive ? '#7dd3fc' : '#cbd5e1'}
          strokeWidth="0.9"
          strokeOpacity="0.55"
          className="aero-flow-line"
        />
        <path
          d="M 128 10 Q 132 160 126 315"
          fill="none"
          stroke={drsActive ? '#7dd3fc' : '#cbd5e1'}
          strokeWidth="0.9"
          strokeOpacity="0.55"
          className="aero-flow-line"
        />
      </g>

      {/* --- EXHAUST / DIFFUSER POWER PLUME --- */}
      {throttleNorm > 0.08 && (
        <ellipse
          cx="90"
          cy={306 + throttleNorm * 14}
          rx={14 + throttleNorm * 8}
          ry={16 + throttleNorm * 22}
          fill={`url(#exhaust-${uid})`}
        />
      )}

      {/* --- UNDERFLOOR SPARKS --- */}
      {sparkOpacity > 0.05 && (
        <g opacity={sparkOpacity}>
          <line x1="78" y1="278" x2="72" y2="314" stroke="#fde047" strokeWidth="1.6" strokeLinecap="round" className="spark-streak" />
          <line x1="102" y1="280" x2="109" y2="318" stroke="#fb923c" strokeWidth="1.5" strokeLinecap="round" className="spark-streak" style={{ animationDelay: '0.12s' }} />
          <line x1="90" y1="284" x2="90" y2="326" stroke="#fef08a" strokeWidth="1.3" strokeLinecap="round" className="spark-streak" style={{ animationDelay: '0.24s' }} />
        </g>
      )}

      {/* --- FLOOR / BARGEBOARD SHADOW SILHOUETTE --- */}
      <path
        d="M 60 112 L 42 132 L 40 245 L 58 265 L 122 265 L 140 245 L 138 132 L 120 112 Z"
        fill="#0d1017"
        stroke="#273043"
        strokeWidth="1.2"
      />
      {/* Floor venturi edge strakes */}
      <path d="M 43 160 L 43 238" stroke={teamColor} strokeWidth="2" strokeOpacity="0.65" />
      <path d="M 137 160 L 137 238" stroke={teamColor} strokeWidth="2" strokeOpacity="0.65" />

      {/* --- FRONT SUSPENSION WISHBONES --- */}
      <g stroke="#2f374a" strokeWidth="3.2" strokeLinecap="round">
        <line x1="80" y1="68" x2="43" y2="82" />
        <line x1="80" y1="90" x2="43" y2="85" />
        <line x1="100" y1="68" x2="137" y2="82" />
        <line x1="100" y1="90" x2="137" y2="85" />
      </g>

      {/* --- REAR SUSPENSION WISHBONES --- */}
      <g stroke="#2f374a" strokeWidth="3.4" strokeLinecap="round">
        <line x1="78" y1="230" x2="43" y2="246" />
        <line x1="78" y1="252" x2="43" y2="248" />
        <line x1="102" y1="230" x2="137" y2="246" />
        <line x1="102" y1="252" x2="137" y2="248" />
      </g>

      {/* --- FRONT BRAKE HEAT GLOW --- */}
      {brakeHeat > 0.04 && (
        <>
          <circle cx="44" cy="84" r={16 + brakeHeat * 9} fill={`url(#brakeGlow-${uid})`} />
          <circle cx="136" cy="84" r={16 + brakeHeat * 9} fill={`url(#brakeGlow-${uid})`} />
          <circle cx="44" cy="246" r={13 + brakeHeat * 7} fill={`url(#brakeGlow-${uid})`} />
          <circle cx="136" cy="246" r={13 + brakeHeat * 7} fill={`url(#brakeGlow-${uid})`} />
        </>
      )}

      {/* --- FRONT LEFT TYRE (STEERING) --- */}
      <g transform={`translate(36, 84) rotate(${steerDeg})`}>
        <rect x="-12" y="-23" width="24" height="46" rx="5" fill="#14161b" stroke="#2d3340" strokeWidth="1.2" />
        <rect x="-12" y="-17" width="3" height="34" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <rect x="9" y="-17" width="3" height="34" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <line x1="-8" y1="-10" x2="8" y2="-10" stroke="#262c38" strokeWidth="1" />
        <line x1="-8" y1="10" x2="8" y2="10" stroke="#262c38" strokeWidth="1" />
        {brakeHeat > 0.05 && (
          <rect x="8" y="-11" width="5" height="22" rx="2" fill="#f97316" opacity={brakeHeat * 0.95} />
        )}
      </g>

      {/* --- FRONT RIGHT TYRE (STEERING) --- */}
      <g transform={`translate(144, 84) rotate(${steerDeg})`}>
        <rect x="-12" y="-23" width="24" height="46" rx="5" fill="#14161b" stroke="#2d3340" strokeWidth="1.2" />
        <rect x="-12" y="-17" width="3" height="34" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <rect x="9" y="-17" width="3" height="34" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <line x1="-8" y1="-10" x2="8" y2="-10" stroke="#262c38" strokeWidth="1" />
        <line x1="-8" y1="10" x2="8" y2="10" stroke="#262c38" strokeWidth="1" />
        {brakeHeat > 0.05 && (
          <rect x="-13" y="-11" width="5" height="22" rx="2" fill="#f97316" opacity={brakeHeat * 0.95} />
        )}
      </g>

      {/* --- REAR LEFT TYRE (WIDER) --- */}
      <g transform="translate(36, 246)">
        <rect x="-15" y="-26" width="30" height="52" rx="6" fill="#121419" stroke="#2d3340" strokeWidth="1.2" />
        <rect x="-15" y="-19" width="3.5" height="38" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <rect x="11.5" y="-19" width="3.5" height="38" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <line x1="-10" y1="-11" x2="10" y2="-11" stroke="#262c38" strokeWidth="1" />
        <line x1="-10" y1="11" x2="10" y2="11" stroke="#262c38" strokeWidth="1" />
        {brakeHeat > 0.05 && (
          <rect x="10" y="-12" width="5" height="24" rx="2" fill="#ef4444" opacity={brakeHeat * 0.85} />
        )}
      </g>

      {/* --- REAR RIGHT TYRE (WIDER) --- */}
      <g transform="translate(144, 246)">
        <rect x="-15" y="-26" width="30" height="52" rx="6" fill="#121419" stroke="#2d3340" strokeWidth="1.2" />
        <rect x="-15" y="-19" width="3.5" height="38" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <rect x="11.5" y="-19" width="3.5" height="38" rx="1" fill={compoundMeta.ring} opacity="0.92" />
        <line x1="-10" y1="-11" x2="10" y2="-11" stroke="#262c38" strokeWidth="1" />
        <line x1="-10" y1="11" x2="10" y2="11" stroke="#262c38" strokeWidth="1" />
        {brakeHeat > 0.05 && (
          <rect x="-15" y="-12" width="5" height="24" rx="2" fill="#ef4444" opacity={brakeHeat * 0.85} />
        )}
      </g>

      {/* --- FRONT WING ASSEMBLY --- */}
      <g>
        <path
          d="M 28 32 Q 90 14 152 32 L 156 48 Q 90 36 24 48 Z"
          fill={`url(#carbon-${uid})`}
          stroke="#475569"
          strokeWidth="1"
        />
        {/* Wing flaps */}
        <path d="M 30 37 Q 90 22 150 37" fill="none" stroke={teamColor} strokeWidth="3.2" />
        <path d="M 31 43 Q 90 30 149 43" fill="none" stroke="#94a3b8" strokeWidth="1" strokeOpacity="0.6" />
        {/* Endplates */}
        <rect x="21" y="28" width="5" height="25" rx="2" fill={teamColor} stroke="#fff" strokeOpacity="0.35" strokeWidth="0.6" />
        <rect x="154" y="28" width="5" height="25" rx="2" fill={teamColor} stroke="#fff" strokeOpacity="0.35" strokeWidth="0.6" />
      </g>

      {/* --- MAIN MONOCOQUE + NOSE + SIDEPODS --- */}
      <path
        d="M 90 20
           C 97 20, 100 30, 102 60
           L 106 108
           C 122 115, 134 132, 134 156
           L 131 206
           C 128 228, 114 252, 102 276
           L 90 280
           L 78 276
           C 66 252, 52 228, 49 206
           L 46 156
           C 46 132, 58 115, 74 108
           L 78 60
           C 80 30, 83 20, 90 20 Z"
        fill={`url(#body-${uid})`}
        stroke="#0f172a"
        strokeWidth="1.2"
      />
      <path
        d="M 90 20
           C 97 20, 100 30, 102 60
           L 106 108
           C 122 115, 134 132, 134 156
           L 131 206
           C 128 228, 114 252, 102 276
           L 90 280
           L 78 276
           C 66 252, 52 228, 49 206
           L 46 156
           C 46 132, 58 115, 74 108
           L 78 60
           C 80 30, 83 20, 90 20 Z"
        fill={`url(#chassisSheen-${uid})`}
      />

      {/* Sidepod cooling louvers & undercut shading */}
      <path d="M 55 130 C 60 152, 60 185, 62 214" fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="4" strokeLinecap="round" />
      <path d="M 125 130 C 120 152, 120 185, 118 214" fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="4" strokeLinecap="round" />
      {/* Radiator inlets */}
      <rect x="52" y="120" width="16" height="5" rx="2" fill="#07090d" />
      <rect x="112" y="120" width="16" height="5" rx="2" fill="#07090d" />
      {/* Rear mirrors */}
      <path d="M 65 110 L 53 108" stroke={teamColor} strokeWidth="2.5" strokeLinecap="round" />
      <rect x="49" y="105" width="7" height="4" rx="1.5" fill="#1e293b" stroke={teamColor} strokeWidth="0.8" />
      <path d="M 115 110 L 127 108" stroke={teamColor} strokeWidth="2.5" strokeLinecap="round" />
      <rect x="124" y="105" width="7" height="4" rx="1.5" fill="#1e293b" stroke={teamColor} strokeWidth="0.8" />

      {/* Center nose stripe + driver number */}
      <text
        x="90"
        y="74"
        textAnchor="middle"
        fill="#fff"
        fontSize="11"
        fontWeight="800"
        fontFamily="Barlow Condensed, sans-serif"
        style={{ textShadow: '0 1px 3px rgba(0,0,0,0.85)' }}
      >
        {driverNumber}
      </text>

      {/* --- COCKPIT + HALO + HELMET --- */}
      <ellipse cx="90" cy="148" rx="11.5" ry="21" fill="#07090f" stroke="#1e293b" strokeWidth="1" />
      {/* Driver helmet */}
      <circle cx="90" cy="152" r="8.2" fill="#f8fafc" stroke={teamColor} strokeWidth="1.5" />
      <path d="M 83 149 Q 90 143 97 149 Q 90 151 83 149 Z" fill="#0f172a" />
      {/* Titanium Halo */}
      <path
        d="M 78 164 C 76 142, 82 128, 90 128 C 98 128, 104 142, 102 164"
        fill="none"
        stroke="#273142"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <line x1="90" y1="128" x2="90" y2="112" stroke="#334155" strokeWidth="3.2" strokeLinecap="round" />

      {/* --- AIRBOX + ENGINE COVER + SHARK FIN --- */}
      <ellipse cx="90" cy="175" rx="7" ry="5.5" fill="#07090f" stroke={teamColor} strokeWidth="1.5" />
      <rect x="88" y="182" width="4" height="68" rx="2" fill="#0f172a" opacity="0.7" />
      <line x1="90" y1="184" x2="90" y2="255" stroke="#ffffff" strokeOpacity="0.32" strokeWidth="1" />

      {/* Rear wing support pillars */}
      <rect x="82" y="268" width="3" height="22" fill="#1e293b" />
      <rect x="95" y="268" width="3" height="22" fill="#1e293b" />

      {/* --- REAR WING + ANIMATED DRS FLAP --- */}
      <g>
        {/* Main plane */}
        <rect x="52" y="282" width="76" height="10" rx="2" fill={`url(#carbon-${uid})`} stroke="#475569" strokeWidth="0.9" />
        {/* DRS upper flap opens visibly when drsActive */}
        <g transform={drsActive ? 'translate(0, 7)' : 'translate(0, 0)'} style={{ transition: 'transform 140ms ease-out' }}>
          <rect
            x="54"
            y="291"
            width="72"
            height={drsActive ? 6 : 8}
            rx="1.8"
            fill={drsActive ? '#0ea5e9' : teamColor}
            stroke={drsActive ? '#bae6fd' : 'rgba(255,255,255,0.28)'}
            strokeWidth="0.9"
          />
        </g>
        {/* DRS slot cyan airflow glow */}
        {drsActive && (
          <rect x="55" y="290" width="70" height="8" fill={`url(#drsGlow-${uid})`} />
        )}
        {/* Endplates */}
        <rect x="49" y="276" width="5" height="28" rx="1.8" fill={teamColor} stroke="#fff" strokeOpacity="0.35" strokeWidth="0.6" />
        <rect x="126" y="276" width="5" height="28" rx="1.8" fill={teamColor} stroke="#fff" strokeOpacity="0.35" strokeWidth="0.6" />
      </g>

      {/* --- REAR RAIN / ERS HARVEST LED --- */}
      <rect
        x="86"
        y="277"
        width="8"
        height="3.2"
        rx="1.2"
        fill={brakeHeat > 0.25 ? '#ff2a2a' : drsActive ? '#38bdf8' : '#7f1d1d'}
        style={{
          filter: brakeHeat > 0.25 ? 'drop-shadow(0 0 6px #ef4444)' : drsActive ? 'drop-shadow(0 0 6px #38bdf8)' : 'none',
        }}
      />
    </svg>
  );
});

/** Compact horizontal side-profile miniature F1 silhouette for drag-gap bar */
export const MiniF1Silhouette: React.FC<{ color: string; flip?: boolean; width?: number }> = React.memo(({
  color,
  flip = false,
  width = 48,
}) => (
  <svg
    viewBox="0 0 64 20"
    style={{ width, height: 'auto', transform: flip ? 'scaleX(-1)' : undefined, display: 'block' }}
  >
    {/* Rear wing */}
    <rect x="3" y="4" width="6" height="9" rx="1" fill="#1e293b" stroke={color} strokeWidth="0.9" />
    {/* Body */}
    <path d="M 8 11 L 16 7 L 28 7 L 36 10 L 56 12 L 58 14 L 8 14 Z" fill={color} />
    {/* Halo / helmet */}
    <circle cx="31" cy="7.5" r="2.2" fill="#f8fafc" />
    {/* Front wing */}
    <rect x="55" y="12" width="7" height="3" rx="1" fill="#94a3b8" />
    {/* Wheels */}
    <circle cx="15" cy="14" r="4.3" fill="#111318" stroke="#64748b" strokeWidth="1" />
    <circle cx="48" cy="14.5" r="3.9" fill="#111318" stroke="#64748b" strokeWidth="1" />
  </svg>
));
