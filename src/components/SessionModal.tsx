import React, { useEffect, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { OpenF1Session } from '../types/f1';
import { fetchSessions } from '../services/openf1';
import { getShortCountryCode } from '../utils/f1Helpers';

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from(
  { length: Math.max(1, CURRENT_YEAR - 2023 + 1) },
  (_, i) => CURRENT_YEAR - i
);
const SESSION_TYPES = ['Race', 'Qualifying', 'Sprint'];

interface SessionModalProps {
  open: boolean;
  onClose: () => void;
  currentSession: OpenF1Session;
  onSelectSession: (session: OpenF1Session) => void;
}

export const SessionModal: React.FC<SessionModalProps> = ({
  open,
  onClose,
  currentSession,
  onSelectSession,
}) => {
  const [year, setYear] = useState(currentSession.year);
  const [sessionType, setSessionType] = useState(currentSession.session_name);
  const [sessions, setSessions] = useState<OpenF1Session[]>([currentSession]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetchSessions(year, sessionType)
      .then((list) => {
        if (!cancelled) setSessions(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, year, sessionType]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 180,
        background: 'rgba(0,0,0,0.62)',
        backdropFilter: 'blur(14px)',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(540px, 94vw)',
          maxHeight: '82vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'rgba(20,20,24,0.96)',
          border: '1px solid var(--hairline-strong)',
          borderRadius: 20,
          boxShadow: '0 28px 80px rgba(0,0,0,0.75)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--hairline)' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.02em' }}>Select session</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Live OpenF1 catalog · 2023–2026</div>
          </div>
          <button className="icon-btn" onClick={onClose} style={{ padding: 6 }} aria-label="Close session picker">
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: '14px 20px', borderBottom: '1px solid var(--hairline)' }}>
          <div className="pit-select-wrap">
            <select className="pit-select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {YEARS.map((y) => (
                <option key={y} value={y} style={{ background: '#141418' }}>{y} Season</option>
              ))}
            </select>
            <ChevronDown size={14} className="pit-select-chevron" />
          </div>
          <div className="pit-select-wrap">
            <select className="pit-select" value={sessionType} onChange={(e) => setSessionType(e.target.value)}>
              {SESSION_TYPES.map((t) => (
                <option key={t} value={t} style={{ background: '#141418' }}>{t}</option>
              ))}
            </select>
            <ChevronDown size={14} className="pit-select-chevron" />
          </div>
        </div>

        <div style={{ overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {loading && sessions.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Loading calendar…</div>
          ) : (
            sessions.map((s) => {
              const active = s.session_key === currentSession.session_key;
              return (
                <button
                  key={s.session_key}
                  onClick={() => {
                    onSelectSession(s);
                    onClose();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 14px',
                    borderRadius: 12,
                    border: active ? '1px solid rgba(255,255,255,0.2)' : '1px solid transparent',
                    background: active ? 'rgba(255,255,255,0.09)' : 'transparent',
                    color: '#fff',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 0.14s',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                      {s.country_name} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>· {s.circuit_short_name}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {s.session_name} · {s.date_start.slice(0, 10)}
                    </div>
                  </div>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {getShortCountryCode(s.country_name)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
