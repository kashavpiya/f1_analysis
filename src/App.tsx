import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Flag,
  Flame,
  Home,
  Layers,
  Loader2,
  Radio,
  Search,
  Trophy,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { AppTab, DriverLapTelemetry, OpenF1Session, SessionBundle } from './types/f1';
import {
  ensureBundlePart,
  fetchDriverLapTelemetry,
  fetchLatestRaceSession,
  fetchSessionCore,
  loadSnapshotCore,
} from './services/openf1';
import { alignDualTelemetry } from './utils/telemetry';
import {
  ensureDistinctColors,
  formatLapTime,
  getDriverAvatar,
  getDriverCompoundForLap,
  normalizeColor,
} from './utils/f1Helpers';
import { SessionModal } from './components/SessionModal';
import { CommandPalette } from './components/CommandPalette';

// Route-level code splitting — each workspace ships as its own lazy JS chunk
const OverviewView = lazy(() => import('./components/OverviewView'));
const BattleView = lazy(() => import('./components/BattleView'));
const CornerLabView = lazy(() =>
  import('./components/CornerLabView').then((m) => ({ default: m.CornerLabView }))
);
const RaceReplayView = lazy(() =>
  import('./components/RaceReplayView').then((m) => ({ default: m.RaceReplayView }))
);
const StrategyView = lazy(() =>
  import('./components/StrategyView').then((m) => ({ default: m.StrategyView }))
);
const HeadToHeadView = lazy(() =>
  import('./components/HeadToHeadView').then((m) => ({ default: m.HeadToHeadView }))
);
const RaceControlView = lazy(() =>
  import('./components/RaceControlView').then((m) => ({ default: m.RaceControlView }))
);

const NAV_ITEMS: { id: AppTab; label: string; route: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', route: '#/', icon: Home },
  { id: 'battle', label: 'Telemetry', route: '#/battle', icon: Activity },
  { id: 'corners', label: 'Corner Lab', route: '#/corners', icon: Crosshair },
  { id: 'replay', label: 'Replay', route: '#/replay', icon: Flag },
  { id: 'strategy', label: 'Strategy', route: '#/strategy', icon: Layers },
  { id: 'h2h', label: 'Compare', route: '#/compare', icon: Users },
  { id: 'control', label: 'Control', route: '#/control', icon: Radio },
];

const ROUTE_META: Record<AppTab, { title: string; subtitle: string }> = {
  overview: { title: 'Overview', subtitle: 'Session summary & workspaces' },
  battle: { title: 'Telemetry Battle', subtitle: 'Synchronized dual-car replay' },
  corners: { title: 'Corner Lab', subtitle: 'Braking, apex & racing-line comparison' },
  replay: { title: 'Race Replay', subtitle: 'Full-grid lap-by-lap progression' },
  strategy: { title: 'Strategy & Tyres', subtitle: 'Stints, pace & undercut simulator' },
  h2h: { title: 'Compare', subtitle: 'Sectors, mini-sectors & speed traps' },
  control: { title: 'Race Control', subtitle: 'Flags, overtakes & team radio' },
};

const AUSTRIA_PRESETS = [
  { label: 'L64 Clash', a: 1, b: 4, lap: 64, hot: true },
  { label: 'L63 Battle', a: 1, b: 4, lap: 63, hot: false },
  { label: 'L55 Charge', a: 1, b: 4, lap: 55, hot: false },
  { label: 'RUS vs PIA L68', a: 63, b: 81, lap: 68, hot: false },
];

function tabFromHash(): AppTab {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0].toLowerCase();
  if (h === 'battle') return 'battle';
  if (h === 'corners') return 'corners';
  if (h === 'replay') return 'replay';
  if (h === 'strategy') return 'strategy';
  if (h === 'compare' || h === 'h2h') return 'h2h';
  if (h === 'control') return 'control';
  return 'overview';
}

const ViewSkeleton: React.FC<{ label?: string }> = ({ label = 'Loading workspace…' }) => (
  <div className="panel empty-state" style={{ minHeight: 260, justifyContent: 'center' }}>
    <Loader2 size={20} className="spin" color="#a1a1aa" />
    <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{label}</span>
  </div>
);

export const App: React.FC = () => {
  const [bundle, setBundle] = useState<SessionBundle | null>(null);
  const [activeTab, setActiveTabState] = useState<AppTab>(() => tabFromHash());
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [loadingSession, setLoadingSession] = useState(false);
  const [loadStatus, setLoadStatus] = useState({ label: '', pct: 0 });
  const [loadingPart, setLoadingPart] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [driverANum, setDriverANum] = useState<number>(1);
  const [driverBNum, setDriverBNum] = useState<number>(4);
  const [selectedLap, setSelectedLap] = useState<number>(63);
  const [selectedCornerNum, setSelectedCornerNum] = useState<number | null>(null);

  const [telemetryMap, setTelemetryMap] = useState<Record<string, DriverLapTelemetry>>({});
  const [loadingTel, setLoadingTel] = useState(false);
  const [telError, setTelError] = useState<string | null>(null);
  const userPickedSessionRef = useRef(false);

  const setActiveTab = useCallback((tab: AppTab) => {
    setActiveTabState(tab);
    const meta = NAV_ITEMS.find((n) => n.id === tab);
    if (meta && window.location.hash !== meta.route) {
      window.location.hash = meta.route;
    }
  }, []);

  // Sync browser Back/Forward hash navigation
  useEffect(() => {
    const onHash = () => setActiveTabState(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Keep browser tab title crisp & contextual per route and loaded Grand Prix
  useEffect(() => {
    const viewTitle = ROUTE_META[activeTab].title;
    if (bundle) {
      document.title = `${viewTitle} · ${bundle.session.year} ${bundle.session.country_name} GP — Apex`;
    } else {
      document.title = 'Apex — Formula 1 Telemetry Studio';
    }
  }, [activeTab, bundle]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Instant first paint from latest completed Race (falling back to bundled snapshot if offline)
  useEffect(() => {
    let cancelled = false;

    const applySessionDefaults = (next: SessionBundle) => {
      const sortedRes = [...next.results].sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
      const dA = sortedRes[0]?.driver_number ?? next.drivers[0]?.driver_number ?? 1;
      const dB = sortedRes[1]?.driver_number ?? next.drivers[1]?.driver_number ?? 4;
      setDriverANum(dA);
      setDriverBNum(dB);
      const cached = Object.keys(next.telemetry);
      if (cached.length > 0) {
        const [, ln] = cached[0].split('_').map(Number);
        setSelectedLap(ln > 0 ? ln : 10);
      } else if (next.laps.length > 0) {
        const maxL = Math.max(2, ...next.laps.map((l) => l.lap_number));
        setSelectedLap(Math.min(10, Math.max(2, Math.floor(maxL * 0.4))));
      }
    };

    const boot = async () => {
      // 1) Try latest completed Grand Prix race from OpenF1 (cached in IndexedDB for instant repeat visits!)
      try {
        setLoadingSession(true);
        setLoadStatus({ label: 'Finding latest completed Grand Prix…', pct: 12 });
        const latest = await fetchLatestRaceSession();
        if (latest && !cancelled && !userPickedSessionRef.current) {
          const core = await fetchSessionCore(latest, (label, pct) => {
            if (!cancelled) setLoadStatus({ label, pct });
          });
          if (!cancelled && !userPickedSessionRef.current) {
            setBundle(core);
            setTelemetryMap(core.telemetry);
            applySessionDefaults(core);
            setLoadingSession(false);
            // Idle prefetch strategy/weather & BattleView chunk
            const ric = (globalThis as typeof globalThis & { requestIdleCallback?: (fn: () => void) => number }).requestIdleCallback;
            const idle = (cb: () => void) => (ric ? ric(cb) : globalThis.setTimeout(cb, 450));
            idle(() => {
              void import('./components/BattleView');
              void ensureBundlePart(core, 'strategy')
                .then((stratPatch) => {
                  if (cancelled) return;
                  setBundle((prev) =>
                    prev && prev.session.session_key === core.session.session_key
                      ? { ...prev, ...stratPatch, loadedParts: { ...prev.loadedParts, ...stratPatch.loadedParts } }
                      : prev
                  );
                })
                .catch(() => {});
            });
            return;
          }
        }
      } catch {
        // Fall through cleanly to bundled 2024 Austria snapshot if offline
      }

      // 2) Offline / fallback: instant bundled 2024 Austria GP snapshot
      if (cancelled || userPickedSessionRef.current) {
        setLoadingSession(false);
        return;
      }
      try {
        const snap = await loadSnapshotCore();
        if (!cancelled && !userPickedSessionRef.current) {
          setBundle(snap);
          setLoadingSession(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadingSession(false);
          setApiError(err instanceof Error ? err.message : 'Failed to load initial session');
        }
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Route-lazy data loader: fetches ONLY the slices required by the active tab!
  useEffect(() => {
    if (!bundle) return;
    const needed: ('laps' | 'strategy' | 'events')[] = [];
    if (['battle', 'corners', 'replay', 'strategy', 'h2h'].includes(activeTab) && !bundle.loadedParts?.laps) {
      needed.push('laps');
    }
    if (['battle', 'corners', 'replay', 'strategy', 'h2h'].includes(activeTab) && !bundle.loadedParts?.strategy) {
      needed.push('strategy');
    }
    if (['replay', 'control'].includes(activeTab) && !bundle.loadedParts?.events) {
      needed.push('events');
    }
    if (needed.length === 0) return;

    let cancelled = false;
    setLoadingPart(true);
    Promise.all(needed.map((part) => ensureBundlePart(bundle, part)))
      .then((patches) => {
        if (cancelled) return;
        setBundle((prev) => {
          if (!prev || prev.session.session_key !== bundle.session.session_key) return prev;
          const mergedParts = { ...prev.loadedParts };
          const merged: SessionBundle = { ...prev };
          patches.forEach((p) => {
            Object.assign(merged, p);
            if (p.loadedParts) Object.assign(mergedParts, p.loadedParts);
          });
          merged.loadedParts = mergedParts;
          return merged;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPart(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, bundle]);

  const handleSelectSession = async (target: OpenF1Session) => {
    userPickedSessionRef.current = true;
    setLoadingSession(true);
    setApiError(null);
    setTelError(null);
    setLoadStatus({ label: `Loading ${target.country_name} ${target.year}…`, pct: 12 });
    try {
      const next = await fetchSessionCore(target, (label, pct) => setLoadStatus({ label, pct }));
      setBundle(next);
      setTelemetryMap(next.telemetry);

      const sortedRes = [...next.results].sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
      const dA = sortedRes[0]?.driver_number ?? next.drivers[0]?.driver_number ?? 1;
      const dB = sortedRes[1]?.driver_number ?? next.drivers[1]?.driver_number ?? 4;
      setDriverANum(dA);
      setDriverBNum(dB);

      const cached = Object.keys(next.telemetry);
      if (cached.length > 0) {
        const [, ln] = cached[0].split('_').map(Number);
        setSelectedLap(ln > 0 ? ln : 10);
      } else {
        const maxL = Math.max(2, ...next.laps.map((l) => l.lap_number));
        setSelectedLap(Math.min(10, Math.max(2, Math.floor(maxL * 0.4))));
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to load session from OpenF1');
    } finally {
      setLoadingSession(false);
    }
  };

  const driverA = useMemo(
    () => bundle?.drivers.find((d) => d.driver_number === driverANum) ?? bundle?.drivers[0],
    [bundle, driverANum]
  );
  const driverB = useMemo(
    () => bundle?.drivers.find((d) => d.driver_number === driverBNum) ?? bundle?.drivers[1] ?? bundle?.drivers[0],
    [bundle, driverBNum]
  );
  const [colorA, colorB] = useMemo(
    () =>
      ensureDistinctColors(
        normalizeColor(driverA?.team_colour, '#3671C6'),
        normalizeColor(driverB?.team_colour, '#FF8000')
      ),
    [driverA, driverB]
  );

  const maxLap = useMemo(
    () => (bundle && bundle.laps.length > 0 ? Math.max(2, ...bundle.laps.map((l) => l.lap_number)) : 72),
    [bundle]
  );
  const lapA = useMemo(
    () => bundle?.laps.find((l) => l.driver_number === driverA?.driver_number && l.lap_number === selectedLap),
    [bundle, driverA, selectedLap]
  );
  const lapB = useMemo(
    () => bundle?.laps.find((l) => l.driver_number === driverB?.driver_number && l.lap_number === selectedLap),
    [bundle, driverB, selectedLap]
  );

  // Lazy per-lap telemetry fetch (only when Battle or Corner Lab is open!)
  useEffect(() => {
    if (!bundle || !['battle', 'corners'].includes(activeTab)) return;
    if (!bundle.loadedParts?.laps || !driverA || !driverB || !lapA || !lapB) {
      setLoadingTel(false);
      return;
    }
    const keyA = `${bundle.session.session_key}_${driverA.driver_number}_${selectedLap}`;
    const keyB = `${bundle.session.session_key}_${driverB.driver_number}_${selectedLap}`;
    if (telemetryMap[keyA] && telemetryMap[keyB]) {
      setLoadingTel(false);
      setTelError(null);
      return;
    }

    let cancelled = false;
    setLoadingTel(true);
    setTelError(null);

    Promise.all([
      telemetryMap[keyA]
        ? Promise.resolve(telemetryMap[keyA])
        : fetchDriverLapTelemetry(bundle.session.session_key, driverA.driver_number, lapA, !!bundle.isSnapshot),
      telemetryMap[keyB]
        ? Promise.resolve(telemetryMap[keyB])
        : fetchDriverLapTelemetry(bundle.session.session_key, driverB.driver_number, lapB, !!bundle.isSnapshot),
    ])
      .then(([tA, tB]) => {
        if (!cancelled) {
          setTelemetryMap((prev) => ({ ...prev, [keyA]: tA, [keyB]: tB }));
        }
      })
      .catch((err) => {
        if (!cancelled) setTelError(err instanceof Error ? err.message : 'Unable to fetch telemetry');
      })
      .finally(() => {
        if (!cancelled) setLoadingTel(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, bundle, driverA, driverB, lapA, lapB, selectedLap, telemetryMap]);

  const aligned = useMemo(() => {
    if (!bundle || !driverA || !driverB) return null;
    const keyA = `${bundle.session.session_key}_${driverA.driver_number}_${selectedLap}`;
    const keyB = `${bundle.session.session_key}_${driverB.driver_number}_${selectedLap}`;
    return alignDualTelemetry(
      telemetryMap[keyA],
      lapA?.date_start ?? null,
      lapA?.lap_duration ?? null,
      telemetryMap[keyB],
      lapB?.date_start ?? null,
      lapB?.lap_duration ?? null,
      280
    );
  }, [bundle, driverA, driverB, lapA, lapB, selectedLap, telemetryMap]);

  const handleJumpFastestLap = (drvNum: number) => {
    if (!bundle) return;
    const best = bundle.laps
      .filter((l) => l.driver_number === drvNum && l.lap_duration && l.lap_duration > 40 && !l.is_pit_out_lap)
      .sort((a, b) => (a.lap_duration ?? 999) - (b.lap_duration ?? 999))[0];
    if (best) setSelectedLap(best.lap_number);
  };

  const showDriverBar = bundle && ['battle', 'corners', 'strategy', 'h2h'].includes(activeTab);
  const compA = bundle && driverA ? getDriverCompoundForLap(bundle.stints, driverA.driver_number, selectedLap) : { compound: 'UNKNOWN', age: 0 };
  const compB = bundle && driverB ? getDriverCompoundForLap(bundle.stints, driverB.driver_number, selectedLap) : { compound: 'UNKNOWN', age: 0 };

  if (!bundle) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg-canvas)' }}>
        <ViewSkeleton label={apiError || loadStatus.label || 'Loading latest Grand Prix…'} />
      </div>
    );
  }

  return (
    <div className="studio-shell">
      {/* ---------- LEFT NAVIGATION RAIL (Apple / Fluent 2 / Spectrum) ---------- */}
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-glyph">
            <Zap size={15} fill="currentColor" strokeWidth={2.2} />
          </div>
          <div>
            <div className="brand-name">Apex</div>
            <div className="brand-caption">F1 Telemetry Studio</div>
          </div>
        </div>

        <div className="sidebar-section-label">Workspace</div>
        <nav className="sidebar-nav" aria-label="Studio navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button className="session-pill-btn" onClick={() => setSessionModalOpen(true)}>
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', width: '100%' }}>
              <span>{bundle.session.year} · {bundle.session.session_name}</span>
              <span>Switch</span>
            </span>
            <span style={{ fontSize: 13.5, fontWeight: 600 }}>
              {bundle.session.country_name}
            </span>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              {bundle.session.circuit_short_name}
            </span>
          </button>
        </div>
      </aside>

      {/* ---------- RIGHT WORKSPACE ---------- */}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-title-group">
            <span className="topbar-title">{ROUTE_META[activeTab].title}</span>
            <span className="topbar-subtitle">
              {bundle.session.year} {bundle.session.country_name} GP · {ROUTE_META[activeTab].subtitle}
            </span>
          </div>

          <div className="topbar-actions">
            {loadingPart && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                <Loader2 size={13} className="spin" />
                <span>Syncing…</span>
              </span>
            )}
            <button
              className="icon-btn"
              onClick={() => setSessionModalOpen(true)}
              style={{ padding: '6px 12px' }}
              title="Switch Grand Prix or Season"
            >
              <span>{bundle.session.year} {bundle.session.country_name}</span>
            </button>
            <button
              className="icon-btn"
              onClick={() => setCmdOpen(true)}
              title="Quick jump (Cmd+K)"
              style={{ padding: '6px 12px' }}
            >
              <Search size={13} />
              <span>Search</span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 2 }}>⌘K</span>
            </button>
          </div>
        </header>

        <main className="main-container">
          {loadingSession && (
            <div className="loading-banner">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Loader2 size={14} className="spin" />
                  {loadStatus.label}
                </span>
                <span className="mono" style={{ color: 'var(--text-muted)' }}>{loadStatus.pct}%</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${loadStatus.pct}%` }} />
              </div>
            </div>
          )}

          {apiError && (
            <div className="panel" style={{ marginBottom: 16, borderColor: 'rgba(255,59,48,0.35)', color: '#ff9f99', fontSize: 13 }}>
              {apiError}
            </div>
          )}

          {/* Contextual Driver & Lap Bar (hidden on Overview & Control so they stay serene) */}
          {showDriverBar && driverA && driverB && (
            <div className="driver-bar">
              <div className="driver-picker" style={{ borderColor: `${colorA}55` }}>
                {getDriverAvatar(driverA) && (
                  <img src={getDriverAvatar(driverA)!} alt={driverA.name_acronym} loading="lazy" decoding="async" className="driver-avatar-sm" />
                )}
                <select
                  value={driverANum}
                  onChange={(e) => setDriverANum(Number(e.target.value))}
                  style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', outline: 'none' }}
                >
                  {bundle.drivers.map((d) => (
                    <option key={d.driver_number} value={d.driver_number} style={{ background: '#141418', color: '#fff' }}>
                      {d.name_acronym} · {d.last_name}
                    </option>
                  ))}
                </select>
              </div>

              <span className="vs-pill">vs</span>

              <div className="driver-picker" style={{ borderColor: `${colorB}55` }}>
                {getDriverAvatar(driverB) && (
                  <img src={getDriverAvatar(driverB)!} alt={driverB.name_acronym} loading="lazy" decoding="async" className="driver-avatar-sm" />
                )}
                <select
                  value={driverBNum}
                  onChange={(e) => setDriverBNum(Number(e.target.value))}
                  style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', outline: 'none' }}
                >
                  {bundle.drivers.map((d) => (
                    <option key={d.driver_number} value={d.driver_number} style={{ background: '#141418', color: '#fff' }}>
                      {d.name_acronym} · {d.last_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lap-stepper">
                <button
                  className="icon-btn"
                  onClick={() => setSelectedLap((l) => Math.max(1, l - 1))}
                  disabled={selectedLap <= 1}
                  style={{ padding: 5, border: 'none', background: 'transparent' }}
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="mono" style={{ fontSize: 12, fontWeight: 600, minWidth: 68, textAlign: 'center' }}>
                  Lap {selectedLap}/{maxLap}
                </span>
                <button
                  className="icon-btn"
                  onClick={() => setSelectedLap((l) => Math.min(maxLap, l + 1))}
                  disabled={selectedLap >= maxLap}
                  style={{ padding: 5, border: 'none', background: 'transparent' }}
                >
                  <ChevronRight size={14} />
                </button>
              </div>

              <button className="icon-btn" onClick={() => handleJumpFastestLap(driverANum)} style={{ padding: '6px 12px' }}>
                <Trophy size={13} color="#a855f7" />
                <span>Best</span>
              </button>

              {lapA?.lap_duration && lapB?.lap_duration && (
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', gap: 10 }}>
                  <span><strong style={{ color: colorA }}>{driverA.name_acronym}</strong> {formatLapTime(lapA.lap_duration)}</span>
                  <span><strong style={{ color: colorB }}>{driverB.name_acronym}</strong> {formatLapTime(lapB.lap_duration)}</span>
                </div>
              )}

              {bundle.session.session_key === 9550 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto' }}>
                  {AUSTRIA_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      className={`preset-chip ${p.hot ? 'hot' : ''}`}
                      onClick={() => {
                        setDriverANum(p.a);
                        setDriverBNum(p.b);
                        setSelectedLap(p.lap);
                      }}
                    >
                      {p.hot && <Flame size={11} />}
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ---------- LAZY-LOADED ROUTES ---------- */}
          <Suspense fallback={<ViewSkeleton />}>
            {activeTab === 'overview' && (
              <OverviewView
                bundle={bundle}
                onNavigate={setActiveTab}
                onOpenPreset={(a, b, lap) => {
                  setDriverANum(a);
                  setDriverBNum(b);
                  setSelectedLap(lap);
                  setActiveTab('battle');
                }}
              />
            )}

            {activeTab === 'battle' && driverA && driverB && (
              aligned ? (
                <BattleView
                  aligned={aligned}
                  driverA={driverA}
                  driverB={driverB}
                  colorA={colorA}
                  colorB={colorB}
                  circuitName={bundle.session.circuit_short_name}
                  selectedLap={selectedLap}
                  compA={compA}
                  compB={compB}
                  onInspectCorner={(cornerNum) => {
                    setSelectedCornerNum(cornerNum);
                    setActiveTab('corners');
                  }}
                />
              ) : (
                <ViewSkeleton
                  label={
                    telError ||
                    (loadingTel ? `Fetching telemetry for Lap ${selectedLap}…` : `Loading Lap ${selectedLap} data…`)
                  }
                />
              )
            )}

            {activeTab === 'corners' && driverA && driverB && (
              aligned ? (
                <div className="view-enter">
                  <CornerLabView
                    aligned={aligned}
                    driverA={driverA}
                    driverB={driverB}
                    colorA={colorA}
                    colorB={colorB}
                    selectedLap={selectedLap}
                    initialCornerNumber={selectedCornerNum}
                  />
                </div>
              ) : (
                <ViewSkeleton label={telError || `Loading Lap ${selectedLap} corner data…`} />
              )
            )}

            {activeTab === 'replay' && (
              bundle.loadedParts?.laps ? (
                <div className="view-enter">
                  <RaceReplayView
                    bundle={bundle}
                    driverANum={driverANum}
                    driverBNum={driverBNum}
                    onSelectPair={(a, b, lap) => {
                      setDriverANum(a);
                      setDriverBNum(b);
                      setSelectedLap(Math.min(maxLap, Math.max(1, lap)));
                      setActiveTab('battle');
                    }}
                  />
                </div>
              ) : (
                <ViewSkeleton label="Loading race timing…" />
              )
            )}

            {activeTab === 'strategy' && (
              bundle.loadedParts?.laps && bundle.loadedParts?.strategy ? (
                <div className="view-enter">
                  <StrategyView bundle={bundle} driverANum={driverANum} driverBNum={driverBNum} />
                </div>
              ) : (
                <ViewSkeleton label="Loading strategy & tyre stints…" />
              )
            )}

            {activeTab === 'h2h' && driverA && driverB && (
              bundle.loadedParts?.laps ? (
                <div className="view-enter">
                  <HeadToHeadView
                    bundle={bundle}
                    driverA={driverA}
                    driverB={driverB}
                    colorA={colorA}
                    colorB={colorB}
                    selectedLap={selectedLap}
                    onJumpToLap={(lap) => {
                      setSelectedLap(lap);
                      setActiveTab('battle');
                    }}
                  />
                </div>
              ) : (
                <ViewSkeleton label="Loading sector comparisons…" />
              )
            )}

            {activeTab === 'control' && (
              bundle.loadedParts?.events ? (
                <div className="view-enter">
                  <RaceControlView bundle={bundle} />
                </div>
              ) : (
                <ViewSkeleton label="Loading race control & team radio…" />
              )
            )}
          </Suspense>
        </main>
      </div>

      <SessionModal
        open={sessionModalOpen}
        onClose={() => setSessionModalOpen(false)}
        currentSession={bundle.session}
        onSelectSession={handleSelectSession}
      />

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        drivers={bundle.drivers}
        isAustria2024={bundle.session.session_key === 9550}
        onTab={setActiveTab}
        onPreset={(a, b, lap) => {
          setDriverANum(a);
          setDriverBNum(b);
          setSelectedLap(lap);
          setActiveTab('battle');
        }}
        onPickDriverA={(drv) => {
          setDriverANum(drv);
          setActiveTab('battle');
        }}
        onJumpCorner={(c) => {
          setSelectedCornerNum(c);
          setActiveTab('corners');
        }}
      />
    </div>
  );
};

export default App;
