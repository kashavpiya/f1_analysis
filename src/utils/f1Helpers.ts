import type { OpenF1Driver, OpenF1Lap, OpenF1Stint } from '../types/f1';

export const COMPOUND_META: Record<
  string,
  { color: string; ring: string; label: string; short: string; bg: string }
> = {
  SOFT: { color: '#EF4444', ring: '#FF4545', label: 'Soft', short: 'S', bg: 'rgba(239,68,68,0.18)' },
  MEDIUM: { color: '#EAB308', ring: '#FACC15', label: 'Medium', short: 'M', bg: 'rgba(234,179,8,0.18)' },
  HARD: { color: '#E5E7EB', ring: '#F3F4F6', label: 'Hard', short: 'H', bg: 'rgba(229,231,235,0.16)' },
  INTERMEDIATE: { color: '#22C55E', ring: '#34D399', label: 'Inter', short: 'I', bg: 'rgba(34,197,94,0.18)' },
  WET: { color: '#38BDF8', ring: '#60A5FA', label: 'Wet', short: 'W', bg: 'rgba(56,189,248,0.18)' },
  UNKNOWN: { color: '#64748B', ring: '#94A3B8', label: 'Unknown', short: '?', bg: 'rgba(100,116,139,0.18)' },
};

export function getCompoundMeta(compound: string | null | undefined) {
  if (!compound) return COMPOUND_META.UNKNOWN;
  const key = compound.toUpperCase();
  return COMPOUND_META[key] ?? COMPOUND_META.UNKNOWN;
}

export function normalizeColor(hex: string | null | undefined, fallback = '#38BDF8'): string {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  return `#${cleaned.toUpperCase()}`;
}

export function ensureDistinctColors(colorA: string, colorB: string): [string, string] {
  const hexToRgb = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [r1, g1, b1] = hexToRgb(colorA);
  const [r2, g2, b2] = hexToRgb(colorB);
  const dist = Math.hypot(r1 - r2, g1 - g2, b1 - b2);
  if (dist < 65) {
    // Teammates or nearly identical colors: lift B to vivid electric amber/cyan contrast
    const alt = colorA.toUpperCase() === '#3671C6' || b1 > r1 + 40 ? '#F59E0B' : '#22D3EE';
    return [colorA, alt];
  }
  return [colorA, colorB];
}

export function formatLapTime(seconds: number | null | undefined): string {
  if (seconds == null || !isFinite(seconds) || seconds <= 0) return '--:--.---';
  const mins = Math.floor(seconds / 60);
  const secs = seconds - mins * 60;
  return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
}

export function formatSectorTime(seconds: number | null | undefined): string {
  if (seconds == null || !isFinite(seconds) || seconds <= 0) return '--.---';
  return seconds.toFixed(3);
}

export function formatDelta(seconds: number | null | undefined, showSign = true): string {
  if (seconds == null || !isFinite(seconds)) return '0.000s';
  const sign = showSign ? (seconds > 0.0005 ? '+' : seconds < -0.0005 ? '-' : '±') : '';
  return `${sign}${Math.abs(seconds).toFixed(3)}s`;
}

export function formatRaceClock(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    return d.toISOString().substring(11, 19);
  } catch {
    return '--:--:--';
  }
}

export function getDriverCompoundForLap(
  stints: OpenF1Stint[],
  driverNumber: number,
  lapNumber: number
): { compound: string; age: number; stintNumber: number } {
  const stint = stints.find(
    (s) =>
      s.driver_number === driverNumber &&
      lapNumber >= s.lap_start &&
      (lapNumber <= s.lap_end || s.lap_end === 0)
  );
  if (!stint) return { compound: 'UNKNOWN', age: 0, stintNumber: 0 };
  return {
    compound: stint.compound || 'UNKNOWN',
    age: Math.max(0, stint.tyre_age_at_start + (lapNumber - stint.lap_start)),
    stintNumber: stint.stint_number,
  };
}

// Lightweight AVIF driver headshots (~4x smaller than PNG; loaded lazily per driver)
const localHeadshots: Record<string, string> = {
  maxver01: new URL('../assets/maxver01.avif', import.meta.url).href,
  serper01: new URL('../assets/serper01.avif', import.meta.url).href,
  lannor01: new URL('../assets/lannor01.avif', import.meta.url).href,
  oscpia01: new URL('../assets/oscpia01.avif', import.meta.url).href,
  lewham01: new URL('../assets/lewham01.avif', import.meta.url).href,
  georus01: new URL('../assets/georus01.avif', import.meta.url).href,
  chalec01: new URL('../assets/chalec01.avif', import.meta.url).href,
  carsai01: new URL('../assets/carsai01.avif', import.meta.url).href,
  feralo01: new URL('../assets/feralo01.avif', import.meta.url).href,
  lanstr01: new URL('../assets/lanstr01.avif', import.meta.url).href,
  alealb01: new URL('../assets/alealb01.avif', import.meta.url).href,
  fracol01: new URL('../assets/fracol01.avif', import.meta.url).href,
  danric01: new URL('../assets/danric01.avif', import.meta.url).href,
  yuktsu01: new URL('../assets/yuktsu01.avif', import.meta.url).href,
  guazho01: new URL('../assets/guazho01.avif', import.meta.url).href,
  valbot01: new URL('../assets/valbot01.avif', import.meta.url).href,
  kevmag01: new URL('../assets/kevmag01.avif', import.meta.url).href,
  nichul01: new URL('../assets/nichul01.avif', import.meta.url).href,
  piegas01: new URL('../assets/piegas01.avif', import.meta.url).href,
  estoco01: new URL('../assets/estoco01.avif', import.meta.url).href,
  logsar01: new URL('../assets/logsar01.avif', import.meta.url).href,
  olibea01: new URL('../assets/olibea01.avif', import.meta.url).href,
  lialaw01: new URL('../assets/lialaw01.avif', import.meta.url).href,
};

export function getLocalHeadshot(driver: OpenF1Driver | undefined): string | null {
  if (!driver) return null;
  const f3 = (driver.first_name || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 3);
  const l3 = (driver.last_name || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 3);
  const key = `${f3}${l3}01`;
  return localHeadshots[key] ?? null;
}

export function getDriverAvatar(driver: OpenF1Driver | undefined): string | null {
  if (!driver) return null;
  return getLocalHeadshot(driver) || driver.headshot_url || null;
}

export function segmentColor(code: number | null | undefined): string {
  switch (code) {
    case 2051:
      return '#A855F7'; // overall best (purple)
    case 2049:
      return '#22C55E'; // personal best (green)
    case 2048:
      return '#EAB308'; // slower (yellow)
    case 2064:
      return '#38BDF8'; // pit lane
    default:
      return '#334155'; // no data / inactive
  }
}

export function segmentLabel(code: number | null | undefined): string {
  switch (code) {
    case 2051:
      return 'Overall Best';
    case 2049:
      return 'Personal Best';
    case 2048:
      return 'Yellow';
    case 2064:
      return 'Pit Lane';
    default:
      return 'N/A';
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function speedToColor(speed: number, minSpeed = 60, maxSpeed = 340): string {
  const t = Math.max(0, Math.min(1, (speed - minSpeed) / Math.max(1, maxSpeed - minSpeed)));
  // Smooth motorsport heatmap: deep violet/blue -> cyan -> emerald -> yellow -> red/white
  const stops = [
    [0.0, [56, 70, 220]],
    [0.25, [14, 165, 233]],
    [0.5, [34, 197, 94]],
    [0.75, [250, 204, 21]],
    [1.0, [239, 68, 68]],
  ] as const;
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / (t1 - t0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * f);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * f);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * f);
      return `rgb(${r},${g},${b})`;
    }
  }
  return 'rgb(239,68,68)';
}

export function getCleanLaps(laps: OpenF1Lap[], driverNumber?: number): OpenF1Lap[] {
  const filtered = laps.filter(
    (l) =>
      (driverNumber == null || l.driver_number === driverNumber) &&
      l.lap_duration != null &&
      l.lap_duration > 40 &&
      l.lap_duration < 200 &&
      !l.is_pit_out_lap
  );
  if (filtered.length < 4) return filtered;
  const sorted = [...filtered].map((l) => l.lap_duration!).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return filtered.filter((l) => l.lap_duration! < median * 1.12);
}

export function computeStdDev(nums: number[]): number {
  if (nums.length < 2) return 0;
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.reduce((a, b) => a + (b - mean) ** 2, 0) / nums.length;
  return Math.sqrt(variance);
}

export function getFlagColor(flag: string | null | undefined, message = ''): string {
  const f = (flag || '').toUpperCase();
  const m = message.toUpperCase();
  if (f.includes('RED') || m.includes('RED FLAG')) return '#EF4444';
  if (f.includes('YELLOW') || m.includes('SAFETY CAR') || m.includes('VSC')) return '#EAB308';
  if (f.includes('GREEN') || f.includes('CLEAR')) return '#22C55E';
  if (f.includes('BLUE')) return '#38BDF8';
  if (f.includes('CHEQUERED')) return '#F8FAFC';
  if (m.includes('DRS')) return '#A855F7';
  if (m.includes('PENALTY') || m.includes('DELETED') || m.includes('INCIDENT')) return '#F97316';
  return '#64748B';
}

export function getShortCountryCode(name: string): string {
  const map: Record<string, string> = {
    Australia: 'AUS',
    Austria: 'AUT',
    Azerbaijan: 'AZE',
    Bahrain: 'BHR',
    Belgium: 'BEL',
    Brazil: 'BRA',
    Canada: 'CAN',
    China: 'CHN',
    Hungary: 'HUN',
    Italy: 'ITA',
    Japan: 'JPN',
    Mexico: 'MEX',
    Monaco: 'MON',
    Netherlands: 'NED',
    Qatar: 'QAT',
    'Saudi Arabia': 'KSA',
    Singapore: 'SGP',
    Spain: 'ESP',
    'United Arab Emirates': 'UAE',
    'United Kingdom': 'GBR',
    'United States': 'USA',
  };
  return map[name] || name.slice(0, 3).toUpperCase();
}
