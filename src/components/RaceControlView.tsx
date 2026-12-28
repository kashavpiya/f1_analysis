import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Radio, Flag, Zap, Volume2, Search, Play, Pause } from 'lucide-react';
import type { SessionBundle } from '../types/f1';
import { formatRaceClock, getFlagColor, hexToRgba, normalizeColor } from '../utils/f1Helpers';
import { VoiceRadioRecorder } from './VoiceRadioRecorder';
import { listVoiceClips, type VoiceRadioClip } from '../utils/voiceRadioStore';

interface RaceControlViewProps {
  bundle: SessionBundle;
}

type FeedFilter = 'all' | 'flags' | 'overtakes' | 'radio';

const WAVE_BARS = [35, 62, 48, 86, 54, 72, 40, 92, 66, 50, 78, 44, 88, 60, 42, 74, 52, 38];

const RadioAudioPlayer: React.FC<{ src: string; color: string }> = ({ src, color }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState(false);

  const toggle = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      setError(false);
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setError(true);
        setPlaying(false);
      }
    }
  };

  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        padding: '6px 9px',
        borderRadius: 8,
        background: '#0c0c10',
        border: `1px solid ${playing ? color : 'rgba(255,255,255,0.12)'}`,
      }}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onError={() => {
          setError(true);
          setPlaying(false);
        }}
      />
      <button
        onClick={toggle}
        aria-label={playing ? 'Pause team radio' : 'Play team radio'}
        style={{
          width: 26,
          height: 26,
          borderRadius: '50%',
          border: 'none',
          background: playing ? color : '#1c2333',
          color: '#fff',
          display: 'grid',
          placeItems: 'center',
          cursor: 'pointer',
          flexShrink: 0,
          boxShadow: playing ? `0 0 12px ${hexToRgba(color, 0.7)}` : 'none',
        }}
      >
        {playing ? <Pause size={12} fill="#fff" /> : <Play size={12} fill="#fff" style={{ marginLeft: 1 }} />}
      </button>

      {/* Waveform progress bar */}
      <div
        onClick={(e) => {
          if (!audioRef.current || !duration) return;
          const r = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          audioRef.current.currentTime = frac * duration;
          setCurrent(frac * duration);
        }}
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 2.5,
          height: 22,
          cursor: duration ? 'pointer' : 'default',
        }}
      >
        {WAVE_BARS.map((h, i) => {
          const barPct = ((i + 0.5) / WAVE_BARS.length) * 100;
          const active = barPct <= pct;
          return (
            <div
              key={i}
              style={{
                flex: 1,
                height: `${h}%`,
                borderRadius: 2,
                background: active ? color : playing ? '#334155' : 'rgba(255,255,255,0.12)',
                transition: 'background 120ms ease',
              }}
            />
          );
        })}
      </div>

      <span className="mono" style={{ fontSize: 10, color: error ? '#fca5a5' : '#a1a1aa', minWidth: 34, textAlign: 'right' }}>
        {error ? 'ERR' : duration > 0 ? `${fmt(current)}` : 'MP3'}
      </span>
    </div>
  );
};

export const RaceControlView: React.FC<RaceControlViewProps> = ({ bundle }) => {
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [query, setQuery] = useState('');
  const [voiceClips, setVoiceClips] = useState<VoiceRadioClip[]>([]);

  useEffect(() => {
    let cancelled = false;
    listVoiceClips()
      .then((items) => {
        if (!cancelled) setVoiceClips(items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const drvMap = useMemo(
    () => new Map(bundle.drivers.map((d) => [d.driver_number, d])),
    [bundle.drivers]
  );

  const mergedEvents = useMemo(() => {
    const items: {
      id: string;
      type: 'flag' | 'overtake' | 'radio';
      date: string;
      ms: number;
      lap?: number | null;
      title: string;
      detail: string;
      color: string;
      audioUrl?: string;
    }[] = [];

    bundle.raceControl.forEach((rc, i) => {
      items.push({
        id: `rc-${i}`,
        type: 'flag',
        date: rc.date,
        ms: new Date(rc.date).getTime(),
        lap: rc.lap_number,
        title: rc.flag || rc.category || 'RACE CONTROL',
        detail: rc.message,
        color: getFlagColor(rc.flag, rc.message),
      });
    });

    bundle.overtakes.forEach((ov, i) => {
      const a = drvMap.get(ov.overtaking_driver_number);
      const b = drvMap.get(ov.overtaken_driver_number);
      items.push({
        id: `ov-${i}`,
        type: 'overtake',
        date: ov.date,
        ms: new Date(ov.date).getTime(),
        title: `OVERTAKE · P${ov.position}`,
        detail: `${a?.full_name || '#' + ov.overtaking_driver_number} passed ${b?.full_name || '#' + ov.overtaken_driver_number}`,
        color: normalizeColor(a?.team_colour, '#facc15'),
      });
    });

    bundle.teamRadio.forEach((tr, i) => {
      const d = drvMap.get(tr.driver_number);
      items.push({
        id: `rad-${i}`,
        type: 'radio',
        date: tr.date,
        ms: new Date(tr.date).getTime(),
        title: `TEAM RADIO · ${d?.name_acronym || '#' + tr.driver_number}`,
        detail: `${d?.full_name || 'Driver'} (${d?.team_name || ''})`,
        color: normalizeColor(d?.team_colour, '#38bdf8'),
        audioUrl: tr.recording_url,
      });
    });

    const q = query.trim().toLowerCase();
    return items
      .filter((it) => {
        if (filter === 'flags' && it.type !== 'flag') return false;
        if (filter === 'overtakes' && it.type !== 'overtake') return false;
        if (filter === 'radio' && it.type !== 'radio') return false;
        if (q && !it.detail.toLowerCase().includes(q) && !it.title.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.ms - a.ms);
  }, [bundle, drvMap, filter, query]);

  const radioClips = useMemo(
    () =>
      [...bundle.teamRadio]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 18),
    [bundle.teamRadio]
  );

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(290px, 0.85fr)', gap: 14, alignItems: 'start' }}>
      {/* Unified Event Feed */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <span className="accent-bar" />
              <span>Race Control, Overtakes & Events</span>
            </div>
            <div className="panel-sub">{mergedEvents.length} events synced from OpenF1</div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="pill-group">
              {(['all', 'flags', 'overtakes', 'radio'] as FeedFilter[]).map((f) => (
                <button key={f} className={`pill-btn ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                  {f}
                </button>
              ))}
            </div>
            <div style={{ position: 'relative' }}>
              <Search size={12} color="#71717a" style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search driver / penalty..."
                style={{
                  background: '#101014',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 7,
                  color: '#f1f5f9',
                  padding: '5px 8px 5px 25px',
                  fontSize: 11.5,
                  outline: 'none',
                  width: 175,
                }}
              />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 620, overflowY: 'auto', paddingRight: 4 }}>
          {mergedEvents.slice(0, 160).map((ev) => (
            <div
              key={ev.id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                padding: '9px 12px',
                borderRadius: 9,
                background: '#101014',
                border: '1px solid rgba(255,255,255,0.08)',
                borderLeft: `3px solid ${ev.color}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span
                  className="mono"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 10,
                    fontWeight: 700,
                    color: ev.color,
                  }}
                >
                  {ev.type === 'flag' ? <Flag size={11} /> : ev.type === 'overtake' ? <Zap size={11} /> : <Radio size={11} />}
                  {ev.title}
                </span>
                <span className="mono" style={{ fontSize: 10, color: '#71717a' }}>
                  {ev.lap ? `L${ev.lap} · ` : ''}
                  {formatRaceClock(ev.date)} UTC
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: '#e2e8f0' }}>{ev.detail}</div>
              {ev.audioUrl && <RadioAudioPlayer src={ev.audioUrl} color={ev.color} />}
            </div>
          ))}
        </div>
      </div>

      {/* Dedicated Team Radio Desk */}
      <div className="panel panel-carbon">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Volume2 size={16} color="#38bdf8" />
              <span>Team Radio Desk</span>
            </div>
            <div className="panel-sub">Real broadcast audio from Formula 1 live timing</div>
          </div>
        </div>

        {radioClips.length === 0 ? (
          <>
            <VoiceRadioRecorder
              sessionKey={bundle.session.session_key}
              drivers={bundle.drivers}
              clips={voiceClips}
              onClipsChange={setVoiceClips}
            />
            <div className="empty-state" style={{ padding: '20px 12px' }}>No broadcast team radio clips available for this session.</div>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 620, overflowY: 'auto' }}>
            <VoiceRadioRecorder
              sessionKey={bundle.session.session_key}
              drivers={bundle.drivers}
              clips={voiceClips}
              onClipsChange={setVoiceClips}
            />
            {radioClips.map((tr, i) => {
              const drv = drvMap.get(tr.driver_number);
              const col = normalizeColor(drv?.team_colour, '#38bdf8');
              return (
                <div
                  key={`${tr.recording_url}-${i}`}
                  style={{
                    padding: '9px 11px',
                    borderRadius: 10,
                    background: `linear-gradient(135deg, ${hexToRgba(col, 0.14)}, rgba(10,13,20,0.94))`,
                    border: `1px solid ${hexToRgba(col, 0.4)}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="display" style={{ fontSize: 15, fontWeight: 800, color: '#fff' }}>
                      {drv?.name_acronym || `#${tr.driver_number}`} <span style={{ color: col, fontSize: 12 }}>#{tr.driver_number}</span>
                    </span>
                    <span className="mono" style={{ fontSize: 10, color: '#a1a1aa' }}>
                      {formatRaceClock(tr.date)}
                    </span>
                  </div>
                  <RadioAudioPlayer src={tr.recording_url} color={col} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
