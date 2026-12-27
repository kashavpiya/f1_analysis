import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Crosshair,
  Flame,
  Flag,
  Layers,
  Loader2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Search,
  Thermometer,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  AppTab,
  DriverLapTelemetry,
  OpenF1Session,
  SessionBundle,
  TrackColorMode,
} from './types/f1';
import {
  fetchDriverLapTelemetry,
  fetchSessionBundle,
  fetchSessions,
  getBundledAustriaSnapshot,
} from './services/openf1';
import { alignDualTelemetry } from './utils/telemetry';
import {
  ensureDistinctColors,
  formatLapTime,
  getDriverAvatar,
  getDriverCompoundForLap,
  getShortCountryCode,
  normalizeColor,
} from './utils/f1Helpers';
import { TrackMapCanvas } from './components/TrackMapCanvas';
import { CarXRayHUD } from './components/CarXRayHUD';
import { TelemetryCharts } from './components/TelemetryCharts';
import { CornerLabView } from './components/CornerLabView';
import { CommandPalette } from './components/CommandPalette';
import { F1EngineSynth } from './utils/engineSynth';
import { RaceReplayView } from './components/RaceReplayView';
import { StrategyView } from './components/StrategyView';
import { HeadToHeadView } from './components/HeadToHeadView';
import { RaceControlView } from './components/RaceControlView';

const YEARS = [2026, 2025, 2024, 2023];
const SESSION_TYPES = ['Race', 'Qualifying', 'Sprint'];

const SNAPSHOT_PRESETS = [
  { label: 'VER vs NOR · L64 Clash', a: 1, b: 4, lap: 64, hot: true },
  { label: 'VER vs NOR · L63 Battle', a: 1, b: 4, lap: 63, hot: false },
  { label: 'VER vs NOR · L55 Charge', a: 1, b: 4, lap: 55, hot: false },
  { label: 'VER vs NOR · L10 Clean', a: 1, b: 4, lap: 10, hot: false },
  { label: 'RUS vs PIA · L68 Finish', a: 63, b: 81, lap: 68, hot: false },
];

export const App: React.FC = () => {
  const initialBundle = useMemo(() => getBundledAustriaSnapshot(), []);

  const [bundle, setBundle] = useState<SessionBundle>(initialBundle);
  const [year, setYear] = useState<number>(2024);
  const [sessionType, setSessionType] = useState<string>('Race');
  const [sessions, setSessions] = useState<OpenF1Session[]>([initialBundle.session]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [loadStatus, setLoadStatus] = useState({ label: '', pct: 0 });
  const [apiError, setApiError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('battle');
  const [selectedCornerNum, setSelectedCornerNum] = useState<number | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const synthRef = useRef<F1EngineSynth | null>(null);
  const [driverANum, setDriverANum] = useState<number>(1); // VER
  const [driverBNum, setDriverBNum] = useState<number>(4); // NOR
  const [selectedLap, setSelectedLap] = useState<number>(63);
  const [trackColorMode, setTrackColorMode] = useState<TrackColorMode>('dominance');

  const [telemetryMap, setTelemetryMap] = useState<Record<string, DriverLapTelemetry>>(
    initialBundle.telemetry
  );
  const [loadingTel, setLoadingTel] = useState(false);
  const [telError, setTelError] = useState<string | null>(null);

  // Playback state for Telemetry Battle
  const [cursorIdx, setCursorIdx] = useState(42);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playSpeed, setPlaySpeed] = useState(1);
  const progressFloatRef = useRef(42);

  // Fetch session catalog for selected year & type
  const loadSessionCatalog = useCallback(async (y: number, type: string) => {
    try {
      const list = await fetchSessions(y, type);
      if (list.length > 0) setSessions(list);
    } catch {
      // Keep current list gracefully if offline
    }
  }, []);

  useEffect(() => {
    loadSessionCatalog(year, sessionType);
  }, [year, sessionType, loadSessionCatalog]);

  const handleSelectSession = async (sessionKey: number) => {
    const target = sessions.find((s) => s.session_key === sessionKey);
    if (!target) return;
    setLoadingSession(true);
    setApiError(null);
    setTelError(null);
    setLoadStatus({ label: `Connecting to OpenF1 (${target.country_name} ${target.year})...`, pct: 6 });

    try {
      const nextBundle = await fetchSessionBundle(target, (label, pct) => {
        setLoadStatus({ label, pct });
      });
      setBundle(nextBundle);
      setTelemetryMap(nextBundle.telemetry);

      // Pick top 2 finishers / drivers & a juicy mid-race or fastest lap
      const sortedRes = [...nextBundle.results].sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
      const dA = sortedRes[0]?.driver_number ?? nextBundle.drivers[0]?.driver_number ?? 1;
      const dB = sortedRes[1]?.driver_number ?? nextBundle.drivers[1]?.driver_number ?? 4;
      setDriverANum(dA);
      setDriverBNum(dB);

      // Choose a valid cached lap or fastest clean lap
      const cachedKeys = Object.keys(nextBundle.telemetry);
      let nextLap = 10;
      if (cachedKeys.length > 0) {
        const [, ln] = cachedKeys[0].split('_').map(Number);
        if (ln > 0) nextLap = ln;
      } else {
        const maxL = Math.max(2, ...nextBundle.laps.map((l) => l.lap_number));
        nextLap = Math.min(10, Math.max(2, Math.floor(maxL * 0.4)));
      }
      setSelectedLap(nextLap);
      setCursorIdx(0);
      progressFloatRef.current = 0;
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to load session from OpenF1');
    } finally {
      setLoadingSession(false);
    }
  };

  const driverA = useMemo(
    () => bundle.drivers.find((d) => d.driver_number === driverANum) ?? bundle.drivers[0],
    [bundle.drivers, driverANum]
  );
  const driverB = useMemo(
    () => bundle.drivers.find((d) => d.driver_number === driverBNum) ?? bundle.drivers[1] ?? bundle.drivers[0],
    [bundle.drivers, driverBNum]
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
    () => Math.max(2, ...bundle.laps.map((l) => l.lap_number)),
    [bundle.laps]
  );

  const lapA = useMemo(
    () => bundle.laps.find((l) => l.driver_number === driverA?.driver_number && l.lap_number === selectedLap),
    [bundle.laps, driverA, selectedLap]
  );
  const lapB = useMemo(
    () => bundle.laps.find((l) => l.driver_number === driverB?.driver_number && l.lap_number === selectedLap),
    [bundle.laps, driverB, selectedLap]
  );

  // Ensure telemetry is loaded for driverA & driverB on selectedLap
  useEffect(() => {
    if (!driverA || !driverB || !lapA || !lapB) {
      setLoadingTel(false);
      return;
    }
    const keyA = `${driverA.driver_number}_${selectedLap}`;
    const keyB = `${driverB.driver_number}_${selectedLap}`;
    if (telemetryMap[keyA] && telemetryMap[keyB]) {
      setLoadingTel(false);
      setTelError(null);
      return;
    }
    let cancelled = false;
    setLoadingTel(true);
    setTelError(null);

    const run = async () => {
      try {
        const next: Record<string, DriverLapTelemetry> = {};
        if (!telemetryMap[keyA]) {
          next[keyA] = await fetchDriverLapTelemetry(bundle.session.session_key, driverA.driver_number, lapA);
        }
        if (!telemetryMap[keyB]) {
          next[keyB] = await fetchDriverLapTelemetry(bundle.session.session_key, driverB.driver_number, lapB);
        }
        if (!cancelled) {
          setTelemetryMap((prev) => ({ ...prev, ...next }));
        }
      } catch (err) {
        if (!cancelled) {
          setTelError(err instanceof Error ? err.message : 'Unable to fetch telemetry for this lap');
        }
      } finally {
        if (!cancelled) setLoadingTel(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [bundle.session.session_key, driverA, driverB, lapA, lapB, selectedLap, telemetryMap]);

  const aligned = useMemo(() => {
    if (!driverA || !driverB) return null;
    const keyA = `${driverA.driver_number}_${selectedLap}`;
    const keyB = `${driverB.driver_number}_${selectedLap}`;
    return alignDualTelemetry(
      telemetryMap[keyA],
      lapA?.date_start ?? null,
      lapA?.lap_duration ?? null,
      telemetryMap[keyB],
      lapB?.date_start ?? null,
      lapB?.lap_duration ?? null,
      300
    );
  }, [driverA, driverB, lapA, lapB, selectedLap, telemetryMap]);

  // Smooth 60fps playback loop on Telemetry Battle
  useEffect(() => {
    if (!isPlaying || !aligned || activeTab !== 'battle') return;
    const n = aligned.samplesA.length;
    const lapDur = Math.max(40, aligned.lapDurationA);
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      // 1x = real-time lap speed (feels authentic & super readable on screen!)
      const advance = ((dt * playSpeed) / lapDur) * (n - 1) * 2.2;
      let next = progressFloatRef.current + advance;
      if (next >= n - 1) next = 0;
      progressFloatRef.current = next;
      setCursorIdx(Math.round(next));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [activeTab, aligned, isPlaying, playSpeed]);

  // Space bar play/pause + arrows + Cmd/Ctrl+K command palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space' && activeTab === 'battle') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowRight' && aligned && activeTab === 'battle') {
        setIsPlaying(false);
        setCursorIdx((i) => {
          const next = Math.min(aligned.samplesA.length - 1, i + 4);
          progressFloatRef.current = next;
          return next;
        });
      } else if (e.code === 'ArrowLeft' && aligned && activeTab === 'battle') {
        setIsPlaying(false);
        setCursorIdx((i) => {
          const next = Math.max(0, i - 4);
          progressFloatRef.current = next;
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab, aligned]);

  // Cleanup Web Audio engine synth on unmount
  useEffect(() => {
    return () => {
      synthRef.current?.dispose();
    };
  }, []);

  const toggleEngineAudio = () => {
    if (!synthRef.current) synthRef.current = new F1EngineSynth();
    if (audioOn) {
      synthRef.current.stop();
      setAudioOn(false);
    } else {
      synthRef.current.start();
      setAudioOn(true);
    }
  };

  const handleSeek = (idx: number) => {
    progressFloatRef.current = idx;
    setCursorIdx(idx);
  };

  const handleJumpFastestLap = (drvNum: number) => {
    const best = bundle.laps
      .filter((l) => l.driver_number === drvNum && l.lap_duration && l.lap_duration > 40 && !l.is_pit_out_lap)
      .sort((a, b) => (a.lap_duration ?? 999) - (b.lap_duration ?? 999))[0];
    if (best) {
      setSelectedLap(best.lap_number);
      handleSeek(0);
    }
  };

  const latestWeather = bundle.weather[bundle.weather.length - 1];
  const compA = getDriverCompoundForLap(bundle.stints, driverA?.driver_number ?? 0, selectedLap);
  const compB = getDriverCompoundForLap(bundle.stints, driverB?.driver_number ?? 0, selectedLap);

  const curIdxClamped = aligned ? Math.min(aligned.samplesA.length - 1, Math.max(0, cursorIdx)) : 0;
  const sampleA = aligned?.samplesA[curIdxClamped];
  const sampleB = aligned?.samplesB[curIdxClamped];
  const curDelta = aligned?.delta[curIdxClamped] ?? 0;

  // Drive live F1 engine synth from telemetry when AUDIO is enabled
  useEffect(() => {
    if (!synthRef.current) return;
    synthRef.current.update(
      sampleA?.rpm ?? 0,
      sampleA?.throttle ?? 0,
      sampleA?.brake ?? 0,
      sampleA?.gear ?? 0,
      audioOn && isPlaying && activeTab === 'battle' && !!sampleA
    );
  }, [activeTab, audioOn, isPlaying, sampleA]);

  return (
    <div className="app-shell">
      {/* ---------- TOP PIT WALL BAR ---------- */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <Zap size={17} color="#fff" fill="#fff" />
            </div>
            <div>
              <div className="brand-title">
                APEX<span>WALL</span>
              </div>
              <div className="brand-sub">F1 Telemetry Studio</div>
            </div>
          </div>

          <div className="session-controls">
            {/* Year Selector */}
            <div className="pit-select-wrap">
              <select
                className="pit-select mono"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                aria-label="Season year"
              >
                {YEARS.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <ChevronDown size={13} className="pit-select-chevron" />
            </div>

            {/* Session Type */}
            <div className="pit-select-wrap">
              <select
                className="pit-select"
                value={sessionType}
                onChange={(e) => setSessionType(e.target.value)}
                aria-label="Session type"
              >
                {SESSION_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <ChevronDown size={13} className="pit-select-chevron" />
            </div>

            {/* Grand Prix Selector */}
            <div className="pit-select-wrap">
              <select
                className="pit-select"
                value={bundle.session.session_key}
                onChange={(e) => handleSelectSession(Number(e.target.value))}
                aria-label="Grand Prix"
                style={{ minWidth: 200 }}
              >
                {!sessions.some((s) => s.session_key === bundle.session.session_key) && (
                  <option value={bundle.session.session_key}>
                    {getShortCountryCode(bundle.session.country_name)} · {bundle.session.country_name} ({bundle.session.circuit_short_name})
                  </option>
                )}
                {sessions.map((s) => (
                  <option key={s.session_key} value={s.session_key}>
                    {getShortCountryCode(s.country_name)} · {s.country_name} ({s.circuit_short_name})
                  </option>
                ))}
              </select>
              <ChevronDown size={13} className="pit-select-chevron" />
            </div>

            <span className={`live-badge ${bundle.isSnapshot ? 'snapshot' : ''}`}>
              <span className="pulse-dot" />
              {bundle.isSnapshot ? 'Bundled Snapshot · Live Ready' : 'OpenF1 Live Data'}
            </span>

            <button
              className="icon-btn"
              onClick={() => setCmdOpen(true)}
              title="Open Quick Command Palette (Cmd+K)"
              style={{ padding: '5px 9px', gap: 6 }}
            >
              <Search size={12} />
              <span>Jump</span>
              <span style={{ fontSize: 9.5, color: '#64748b', border: '1px solid #2b354b', borderRadius: 4, padding: '0 4px' }}>⌘K</span>
            </button>
          </div>

          {latestWeather && (
            <div className="weather-strip">
              <span className="weather-item" title="Track temperature">
                <Thermometer size={12} color="#f97316" />
                {latestWeather.track_temperature.toFixed(0)}°C TRK
              </span>
              <span className="weather-item" title="Air temperature">
                <span style={{ color: '#38bdf8' }}>{latestWeather.air_temperature.toFixed(0)}°C AIR</span>
              </span>
              <span className="weather-item" title="Wind speed">
                <Wind size={12} color="#94a3b8" />
                {latestWeather.wind_speed.toFixed(1)}m/s
              </span>
              {latestWeather.rainfall > 0 && (
                <span className="weather-item" style={{ color: '#38bdf8' }}>
                  <CloudRain size={12} /> WET
                </span>
              )}
            </div>
          )}
        </div>
      </header>

      {/* ---------- NAVIGATION TABS ---------- */}
      <div className="nav-row">
        <nav className="tabs" aria-label="Dashboard views">
          {(
            [
              { id: 'battle', label: 'Telemetry Battle', icon: Activity },
              { id: 'corners', label: 'Corner Lab', icon: Crosshair },
              { id: 'replay', label: '20-Car Replay', icon: Flag },
              { id: 'strategy', label: 'Strategy & Tyres', icon: Layers },
              { id: 'h2h', label: 'Head-to-Head', icon: Users },
              { id: 'control', label: 'Race Control & Radio', icon: Radio },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={15} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mono" style={{ fontSize: 11, color: '#7e8aa3' }}>
          {bundle.session.year} {bundle.session.country_name.toUpperCase()} GP · {bundle.session.circuit_short_name.toUpperCase()} · {bundle.session.session_name.toUpperCase()}
        </div>
      </div>

      {/* ---------- MAIN WORKSPACE ---------- */}
      <main className="main-container">
        {loadingSession && (
          <div className="loading-banner">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="mono" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8, color: '#7dd3fc' }}>
                <Loader2 size={14} className="spin" />
                {loadStatus.label}
              </span>
              <span className="mono" style={{ fontSize: 11, color: '#9aa5bb' }}>{loadStatus.pct}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${loadStatus.pct}%` }} />
            </div>
          </div>
        )}

        {apiError && (
          <div
            className="mono"
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: 'rgba(239,68,68,0.12)',
              border: '1px solid rgba(239,68,68,0.4)',
              color: '#fca5a5',
              fontSize: 12,
              marginBottom: 14,
            }}
          >
            {apiError}
          </div>
        )}

        {/* Driver & Lap Selector Bar */}
        {driverA && driverB && (
          <div className="driver-bar">
            {/* Driver A */}
            <div className="driver-picker" style={{ borderColor: `${colorA}88` }}>
              <span className="driver-picker-swatch" style={{ background: colorA }} />
              {getDriverAvatar(driverA) && (
                <img src={getDriverAvatar(driverA)!} alt={driverA.full_name} className="driver-avatar-sm" />
              )}
              <select
                value={driverANum}
                onChange={(e) => setDriverANum(Number(e.target.value))}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#fff',
                  fontFamily: 'var(--font-display)',
                  fontSize: 17,
                  fontWeight: 800,
                  cursor: 'pointer',
                  outline: 'none',
                }}
              >
                {bundle.drivers.map((d) => (
                  <option key={d.driver_number} value={d.driver_number} style={{ background: '#10131c', color: '#fff' }}>
                    #{d.driver_number} {d.name_acronym} — {d.last_name}
                  </option>
                ))}
              </select>
            </div>

            <span className="vs-pill">VS</span>

            {/* Driver B */}
            <div className="driver-picker" style={{ borderColor: `${colorB}88` }}>
              <span className="driver-picker-swatch" style={{ background: colorB }} />
              {getDriverAvatar(driverB) && (
                <img src={getDriverAvatar(driverB)!} alt={driverB.full_name} className="driver-avatar-sm" />
              )}
              <select
                value={driverBNum}
                onChange={(e) => setDriverBNum(Number(e.target.value))}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#fff',
                  fontFamily: 'var(--font-display)',
                  fontSize: 17,
                  fontWeight: 800,
                  cursor: 'pointer',
                  outline: 'none',
                }}
              >
                {bundle.drivers.map((d) => (
                  <option key={d.driver_number} value={d.driver_number} style={{ background: '#10131c', color: '#fff' }}>
                    #{d.driver_number} {d.name_acronym} — {d.last_name}
                  </option>
                ))}
              </select>
            </div>

            {/* Lap Stepper */}
            <div className="lap-stepper">
              <button
                className="icon-btn"
                onClick={() => setSelectedLap((l) => Math.max(1, l - 1))}
                disabled={selectedLap <= 1}
                style={{ padding: '5px 7px', border: 'none' }}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="mono" style={{ fontSize: 12, fontWeight: 700, minWidth: 66, textAlign: 'center' }}>
                LAP {selectedLap}/{maxLap}
              </span>
              <button
                className="icon-btn"
                onClick={() => setSelectedLap((l) => Math.min(maxLap, l + 1))}
                disabled={selectedLap >= maxLap}
                style={{ padding: '5px 7px', border: 'none' }}
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <button
              className="icon-btn"
              onClick={() => handleJumpFastestLap(driverANum)}
              title={`Jump to ${driverA.name_acronym}'s fastest lap`}
            >
              <Trophy size={13} color="#a855f7" />
              <span>{driverA.name_acronym} BEST</span>
            </button>

            <div className="mono" style={{ fontSize: 11, color: '#9aa5bb', display: 'flex', gap: 10 }}>
              <span>
                <strong style={{ color: colorA }}>{driverA.name_acronym}</strong> {formatLapTime(lapA?.lap_duration)}
              </span>
              <span>
                <strong style={{ color: colorB }}>{driverB.name_acronym}</strong> {formatLapTime(lapB?.lap_duration)}
              </span>
            </div>

            {/* Iconic bundled instant presets on Austria 2024 */}
            {bundle.session.session_key === 9550 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto' }}>
                {SNAPSHOT_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    className={`preset-chip ${p.hot ? 'hot' : ''}`}
                    onClick={() => {
                      setDriverANum(p.a);
                      setDriverBNum(p.b);
                      setSelectedLap(p.lap);
                      handleSeek(0);
                      setActiveTab('battle');
                    }}
                  >
                    {p.hot && <Flame size={10} style={{ display: 'inline', marginRight: 3, verticalAlign: -1 }} />}
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ---------- TAB 1: TELEMETRY BATTLE ---------- */}
        {activeTab === 'battle' && driverA && driverB && (
          <>
            {loadingTel && (
              <div className="loading-banner" style={{ borderColor: 'rgba(168,85,247,0.4)' }}>
                <span className="mono" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8, color: '#d8b4fe' }}>
                  <Loader2 size={14} className="spin" />
                  Downloading high-frequency car_data &amp; GPS telemetry for Lap {selectedLap}...
                </span>
              </div>
            )}

            {telError && !aligned && (
              <div className="panel empty-state">
                <p style={{ color: '#fca5a5' }}>{telError}</p>
                <p className="mono" style={{ fontSize: 11, color: '#64748b' }}>
                  Try a different lap or switch back to Austria 2024 snapshot presets.
                </p>
              </div>
            )}

            {aligned && sampleA && sampleB ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="battle-grid">
                  {/* Left: Track Map + Playback Bar */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                    <TrackMapCanvas
                      aligned={aligned}
                      driverA={driverA}
                      driverB={driverB}
                      colorA={colorA}
                      colorB={colorB}
                      cursorIdx={curIdxClamped}
                      onSeekIdx={handleSeek}
                      colorMode={trackColorMode}
                      onColorModeChange={setTrackColorMode}
                      circuitName={bundle.session.circuit_short_name}
                      onInspectCorner={(cornerNum) => {
                        setSelectedCornerNum(cornerNum);
                        setActiveTab('corners');
                      }}
                    />
                    <div className="playback-bar">
                      <button
                        className="icon-btn primary"
                        onClick={() => setIsPlaying((p) => !p)}
                        title="Space bar toggles play/pause"
                      >
                        {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                        <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
                      </button>
                      <button
                        className="icon-btn"
                        onClick={() => handleSeek(0)}
                        title="Reset to start/finish line"
                      >
                        <RotateCcw size={13} />
                      </button>
                      <input
                        type="range"
                        className="scrubber-range"
                        min={0}
                        max={aligned.samplesA.length - 1}
                        value={curIdxClamped}
                        onChange={(e) => handleSeek(Number(e.target.value))}
                      />
                      <div className="pill-group">
                        {[0.5, 1, 2, 4].map((sp) => (
                          <button
                            key={sp}
                            className={`pill-btn ${playSpeed === sp ? 'active' : ''}`}
                            onClick={() => setPlaySpeed(sp)}
                          >
                            {sp}x
                          </button>
                        ))}
                      </div>
                      <button
                        className={`icon-btn ${audioOn ? 'active' : ''}`}
                        onClick={toggleEngineAudio}
                        title={`Toggle live F1 V6 engine synth (${driverA.name_acronym} RPM/throttle)`}
                        style={{ padding: '6px 9px' }}
                      >
                        {audioOn ? <Volume2 size={13} color="#4ade80" /> : <VolumeX size={13} />}
                        <span>{audioOn ? 'SFX' : 'MUTE'}</span>
                      </button>
                      <span className="mono" style={{ fontSize: 11, color: '#9aa5bb', minWidth: 52, textAlign: 'right' }}>
                        {sampleA.elapsed.toFixed(1)}s
                      </span>
                    </div>
                  </div>

                  {/* Right: Live Twin F1 Car X-Ray Rig */}
                  <div className="panel panel-carbon" style={{ padding: 12 }}>
                    <div className="panel-header" style={{ marginBottom: 8 }}>
                      <div>
                        <div className="panel-title">
                          <span className="accent-bar" />
                          <span>Live Twin Car X-Ray</span>
                        </div>
                        <div className="panel-sub">Steering · Brake glow · DRS flap · G-Force · Shift LEDs</div>
                      </div>
                      <span className="mono" style={{ fontSize: 10, color: '#64748b' }}>
                        LAP {selectedLap}
                      </span>
                    </div>
                    <CarXRayHUD
                      driverA={driverA}
                      driverB={driverB}
                      colorA={colorA}
                      colorB={colorB}
                      sampleA={sampleA}
                      sampleB={sampleB}
                      deltaSec={curDelta}
                      compoundA={compA.compound}
                      compoundB={compB.compound}
                      ageA={compA.age}
                      ageB={compB.age}
                      hasDrsData={aligned.hasDrsData}
                    />
                  </div>
                </div>

                {/* Bottom: Full-width Synchronized Telemetry Traces */}
                <TelemetryCharts
                  aligned={aligned}
                  driverA={driverA}
                  driverB={driverB}
                  colorA={colorA}
                  colorB={colorB}
                  cursorIdx={curIdxClamped}
                  onSeekIdx={handleSeek}
                />
              </div>
            ) : (
              !loadingTel &&
              !telError && (
                <div className="panel empty-state">
                  <Loader2 size={22} className="spin" color="#38bdf8" />
                  <p>Aligning high-frequency telemetry samples…</p>
                </div>
              )
            )}
          </>
        )}

        {/* ---------- TAB 2: CORNER-BY-CORNER RACING LINE LAB ---------- */}
        {activeTab === 'corners' && driverA && driverB && (
          aligned ? (
            <CornerLabView
              aligned={aligned}
              driverA={driverA}
              driverB={driverB}
              colorA={colorA}
              colorB={colorB}
              selectedLap={selectedLap}
              initialCornerNumber={selectedCornerNum}
            />
          ) : (
            <div className="panel empty-state">
              {loadingTel ? (
                <>
                  <Loader2 size={22} className="spin" color="#38bdf8" />
                  <p>Loading high-frequency telemetry for Lap {selectedLap}…</p>
                </>
              ) : (
                <p>{telError || 'Select a lap with GPS & car telemetry data to analyze corners.'}</p>
              )}
            </div>
          )
        )}

        {/* ---------- TAB 3: FULL-GRID 20-CAR REPLAY ---------- */}
        {activeTab === 'replay' && (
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
        )}

        {/* ---------- TAB 3: STRATEGY & TYRES ---------- */}
        {activeTab === 'strategy' && (
          <StrategyView bundle={bundle} driverANum={driverANum} driverBNum={driverBNum} />
        )}

        {/* ---------- TAB 4: HEAD-TO-HEAD & SECTORS ---------- */}
        {activeTab === 'h2h' && driverA && driverB && (
          <HeadToHeadView
            bundle={bundle}
            driverA={driverA}
            driverB={driverB}
            colorA={colorA}
            colorB={colorB}
            selectedLap={selectedLap}
            onJumpToLap={(lap) => {
              setSelectedLap(lap);
              handleSeek(0);
              setActiveTab('battle');
            }}
          />
        )}

        {/* ---------- TAB 5: RACE CONTROL & RADIO ---------- */}
        {activeTab === 'control' && <RaceControlView bundle={bundle} />}
      </main>

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        drivers={bundle.drivers}
        isAustria2024={bundle.session.session_key === 9550}
        onTab={(t) => setActiveTab(t)}
        onPreset={(a, b, lap) => {
          setDriverANum(a);
          setDriverBNum(b);
          setSelectedLap(lap);
          handleSeek(0);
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
