import React, { useMemo } from 'react';
import {
  Activity,
  ArrowRight,
  Crosshair,
  Flag,
  Flame,
  Layers,
  Radio,
  Thermometer,
  Users,
  Wind,
} from 'lucide-react';
import type { AppTab, SessionBundle } from '../types/f1';
import { getDriverAvatar, hexToRgba, normalizeColor } from '../utils/f1Helpers';

interface OverviewViewProps {
  bundle: SessionBundle;
  onNavigate: (tab: AppTab) => void;
  onOpenPreset: (a: number, b: number, lap: number) => void;
}

/** Calm minimal circuit preview silhouette rendered straight from core.json trackOutline */
const MiniCircuitPreview: React.FC<{ bundle: SessionBundle }> = ({ bundle }) => {
  const pathD = useMemo(() => {
    const pts = bundle.trackOutline;
    if (!pts || pts.length < 4) return '';
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const w = 360;
    const h = 190;
    const pad = 22;
    const scale = Math.min((w - pad * 2) / Math.max(1, maxX - minX), (h - pad * 2) / Math.max(1, maxY - minY));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return (
      pts
        .filter((_, i) => i % 2 === 0)
        .map((p, i) => {
          const x = w / 2 + (p.x - cx) * scale;
          const y = h / 2 - (p.y - cy) * scale;
          return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ') + ' Z'
    );
  }, [bundle.trackOutline]);

  if (!pathD) return null;
  return (
    <svg viewBox="0 0 360 190" style={{ width: '100%', maxHeight: 190, height: 'auto', display: 'block', margin: '0 auto' }}>
      <path d={pathD} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
      <path d={pathD} fill="none" stroke="rgba(255,255,255,0.72)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  bundle,
  onNavigate,
  onOpenPreset,
}) => {
  const podium = useMemo(() => {
    const drvMap = new Map(bundle.drivers.map((d) => [d.driver_number, d]));
    return [...bundle.results]
      .filter((r) => r.position != null && r.position <= 3)
      .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
      .map((r) => ({ ...r, driver: drvMap.get(r.driver_number) }))
      .filter((r) => r.driver != null);
  }, [bundle.drivers, bundle.results]);

  const weather = bundle.weather[bundle.weather.length - 1];
  const isAustria = bundle.session.session_key === 9550;

  const cards: { id: AppTab; title: string; desc: string; icon: React.ReactNode; meta: string }[] = [
    {
      id: 'battle',
      title: 'Telemetry Battle',
      desc: 'Compare two cars side-by-side with live steering, brake glow, DRS, and synced traces.',
      icon: <Activity size={18} />,
      meta: '60fps replay',
    },
    {
      id: 'corners',
      title: 'Corner Lab',
      desc: 'Zoom into each turn to study braking points, trail braking, apex speed, and racing lines.',
      icon: <Crosshair size={18} />,
      meta: 'Line offset',
    },
    {
      id: 'replay',
      title: 'Race Replay',
      desc: 'Watch all 20 cars progress lap by lap with flags, pit stops, and a live timing tower.',
      icon: <Flag size={18} />,
      meta: 'Full grid',
    },
    {
      id: 'strategy',
      title: 'Strategy & Tyres',
      desc: 'Stint Gantt matrix, pace distribution box plot, and physics-seeded undercut simulator.',
      icon: <Layers size={18} />,
      meta: 'Undercut sim',
    },
    {
      id: 'h2h',
      title: 'Compare',
      desc: 'Head-to-head sectors, official mini-sectors, speed traps, and lap-by-lap delta bars.',
      icon: <Users size={18} />,
      meta: 'Sectors & traps',
    },
    {
      id: 'control',
      title: 'Race Control',
      desc: 'Search flags, incidents, overtakes, and play real Formula 1 broadcast team radio clips.',
      icon: <Radio size={18} />,
      meta: 'Live radio',
    },
  ];

  return (
    <div className="view-enter">
      {/* Calm Hero Row */}
      <div className="overview-hero">
        <div
          className="panel"
          style={{
            padding: 28,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 20,
            background:
              'radial-gradient(ellipse 90% 80% at 100% 0%, rgba(255,255,255,0.06), transparent 65%), rgba(255,255,255,0.032)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className={`live-badge ${bundle.isSnapshot ? 'snapshot' : ''}`}>
                <span className="pulse-dot" />
                {bundle.isSnapshot ? 'Instant snapshot' : 'OpenF1 live'}
              </span>
              {weather && (
                <span style={{ fontSize: 12, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Thermometer size={12} /> {weather.track_temperature.toFixed(0)}°C track
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Wind size={12} /> {weather.wind_speed.toFixed(1)} m/s
                  </span>
                </span>
              )}
            </div>

            <h1 className="display" style={{ fontSize: 'clamp(28px, 3.6vw, 40px)', fontWeight: 700, lineHeight: 1.06, marginTop: 4 }}>
              {bundle.session.year} {bundle.session.country_name} Grand Prix
            </h1>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', maxWidth: 480 }}>
              {bundle.session.circuit_short_name} · {bundle.session.session_name}. Each studio view loads only the data it needs — cached locally for instant switching.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button className="icon-btn primary" onClick={() => onNavigate('battle')} style={{ padding: '10px 18px', fontSize: 13 }}>
              <span>Open Telemetry Battle</span>
              <ArrowRight size={14} />
            </button>
            {isAustria && (
              <>
                <button className="preset-chip hot" onClick={() => onOpenPreset(1, 4, 64)}>
                  <Flame size={12} />
                  VER vs NOR · Lap 64 clash
                </button>
                <button className="preset-chip" onClick={() => onOpenPreset(1, 4, 63)}>
                  Lap 63 battle
                </button>
                <button className="preset-chip" onClick={() => onOpenPreset(63, 81, 68)}>
                  RUS vs PIA · L68
                </button>
              </>
            )}
          </div>
        </div>

        {/* Circuit & Podium Summary */}
        <div className="panel" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14, justifyContent: 'space-between' }}>
          <MiniCircuitPreview bundle={bundle} />

          {podium.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${podium.length}, 1fr)`, gap: 8 }}>
              {podium.map((entry) => {
                const drv = entry.driver!;
                const col = normalizeColor(drv.team_colour);
                const avatar = getDriverAvatar(drv);
                return (
                  <div
                    key={drv.driver_number}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 12,
                      background: hexToRgba(col, 0.08),
                      border: `1px solid ${hexToRgba(col, 0.25)}`,
                    }}
                  >
                    {avatar && (
                      <img
                        src={avatar}
                        alt={drv.name_acronym}
                        loading="lazy"
                        decoding="async"
                        style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover', objectPosition: 'top', background: '#1c1c22' }}
                      />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        P{entry.position}
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>
                        {drv.name_acronym}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Clean Bento Module Grid */}
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 12, paddingLeft: 2 }}>
        Studio workspaces
      </div>
      <div className="bento-grid">
        {cards.map((c) => (
          <button key={c.id} className="bento-card" onClick={() => onNavigate(c.id)}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  display: 'grid',
                  placeItems: 'center',
                  background: 'rgba(255,255,255,0.06)',
                  color: '#f5f5f7',
                }}
              >
                {c.icon}
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.meta}</span>
            </div>
            <div style={{ fontSize: 15.5, fontWeight: 600, letterSpacing: '-0.015em' }}>{c.title}</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>{c.desc}</div>
          </button>
        ))}
      </div>
    </div>
  );
};

export default OverviewView;
