import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Crosshair, Flag, Flame, Layers, Radio, Search, Users } from 'lucide-react';
import type { AppTab, OpenF1Driver } from '../types/f1';
import { normalizeColor } from '../utils/f1Helpers';

interface CommandAction {
  id: string;
  label: string;
  group: string;
  color?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  drivers: OpenF1Driver[];
  isAustria2024: boolean;
  onTab: (tab: AppTab) => void;
  onPreset: (a: number, b: number, lap: number) => void;
  onPickDriverA: (drv: number) => void;
  onJumpCorner: (cornerNum: number) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  drivers,
  isAustria2024,
  onTab,
  onPreset,
  onPickDriverA,
  onJumpCorner,
}) => {
  const [query, setQuery] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const list: CommandAction[] = [
      { id: 't-battle', label: 'Telemetry Battle', group: 'Views', icon: <Activity size={14} />, run: () => onTab('battle') },
      { id: 't-corners', label: 'Corner Lab (Braking & Racing Lines)', group: 'Views', icon: <Crosshair size={14} />, run: () => onTab('corners') },
      { id: 't-replay', label: 'Full-Grid 20-Car Replay', group: 'Views', icon: <Flag size={14} />, run: () => onTab('replay') },
      { id: 't-strategy', label: 'Strategy, Tyres & Undercut Simulator', group: 'Views', icon: <Layers size={14} />, run: () => onTab('strategy') },
      { id: 't-h2h', label: 'Head-to-Head & Sectors', group: 'Views', icon: <Users size={14} />, run: () => onTab('h2h') },
      { id: 't-control', label: 'Race Control & Team Radio', group: 'Views', icon: <Radio size={14} />, run: () => onTab('control') },
    ];

    if (isAustria2024) {
      list.push(
        { id: 'p-64', label: 'VER vs NOR · Lap 64 Clash', group: 'Highlights', color: '#ef4444', icon: <Flame size={14} color="#ef4444" />, run: () => onPreset(1, 4, 64) },
        { id: 'p-63', label: 'VER vs NOR · Lap 63 Battle', group: 'Highlights', icon: <Activity size={14} color="#38bdf8" />, run: () => onPreset(1, 4, 63) },
        { id: 'p-55', label: 'VER vs NOR · Lap 55 Charge', group: 'Highlights', icon: <Activity size={14} color="#38bdf8" />, run: () => onPreset(1, 4, 55) },
        { id: 'p-68', label: 'RUS vs PIA · Lap 68 Finish', group: 'Highlights', icon: <Flag size={14} color="#22c55e" />, run: () => onPreset(63, 81, 68) }
      );
    }

    for (let c = 1; c <= 10; c++) {
      list.push({
        id: `c-${c}`,
        label: `Zoom Turn ${c} in Corner Lab`,
        group: 'Corners',
        icon: <Crosshair size={13} color="#a855f7" />,
        run: () => onJumpCorner(c),
      });
    }

    drivers.forEach((d) => {
      list.push({
        id: `d-${d.driver_number}`,
        label: `Focus #${d.driver_number} ${d.name_acronym} — ${d.full_name} (${d.team_name})`,
        group: 'Drivers',
        color: normalizeColor(d.team_colour),
        icon: <span style={{ width: 9, height: 9, borderRadius: '50%', background: normalizeColor(d.team_colour), display: 'inline-block' }} />,
        run: () => onPickDriverA(d.driver_number),
      });
    });

    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 18);
    return list.filter((a) => a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q)).slice(0, 16);
  }, [drivers, isAustria2024, onJumpCorner, onPickDriverA, onPreset, onTab, query]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        background: 'rgba(4, 6, 10, 0.72)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
        paddingTop: '11vh',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(580px, 92vw)',
          background: '#141418',
          border: '1px solid rgba(255,255,255,0.16)',
          borderRadius: 14,
          boxShadow: '0 24px 64px rgba(0,0,0,0.85)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <Search size={16} color="#a1a1aa" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((i) => Math.min(actions.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && actions[idx]) {
                actions[idx].run();
                onClose();
              }
            }}
            placeholder="Jump to view, driver, turn (T3), or highlight..."
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              color: '#fff',
              fontSize: 14,
              outline: 'none',
              fontFamily: 'var(--font-sans)',
            }}
          />
          <span className="mono" style={{ fontSize: 10, color: '#71717a', padding: '2px 6px', borderRadius: 4, border: '1px solid rgba(255,255,255,0.12)' }}>
            ESC
          </span>
        </div>

        <div style={{ maxHeight: 360, overflowY: 'auto', padding: 6 }}>
          {actions.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#71717a', fontSize: 13 }}>No matching commands.</div>
          ) : (
            actions.map((a, i) => (
              <button
                key={a.id}
                onMouseEnter={() => setIdx(i)}
                onClick={() => {
                  a.run();
                  onClose();
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: 'none',
                  background: i === idx ? 'rgba(225,6,0,0.2)' : 'transparent',
                  color: i === idx ? '#fff' : '#cbd5e1',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: 12.5,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  {a.icon}
                  <span>{a.label}</span>
                </span>
                <span className="mono" style={{ fontSize: 9.5, color: '#71717a', textTransform: 'uppercase' }}>
                  {a.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
