import austriaSnapshotRaw from '../data/austria2024.json';
import type {
  DriverLapTelemetry,
  OpenF1Driver,
  OpenF1Lap,
  OpenF1Overtake,
  OpenF1Pit,
  OpenF1Position,
  OpenF1RaceControl,
  OpenF1Result,
  OpenF1Session,
  OpenF1Stint,
  OpenF1TeamRadio,
  OpenF1Weather,
  SessionBundle,
  SlimCarData,
  SlimLocation,
  TrackPoint,
} from '../types/f1';

const API_BASE = 'https://api.openf1.org/v1';

// In-memory cache
const sessionListCache = new Map<string, OpenF1Session[]>();
const bundleCache = new Map<number, SessionBundle>();
const telemetryCache = new Map<string, DriverLapTelemetry>();

// Simple rate-limited request queue (OpenF1 free tier dislikes bursts)
let lastRequestAt = 0;
const MIN_SPACING_MS = 280;
let queue: Promise<void> = Promise.resolve();

async function fetchOpenF1<T>(path: string, retries = 3): Promise<T> {
  const execute = async (): Promise<T> => {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const wait = Math.max(0, lastRequestAt + MIN_SPACING_MS - Date.now());
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastRequestAt = Date.now();
      try {
        const res = await fetch(`${API_BASE}/${path}`);
        if (res.status === 429) {
          const backoff = 1200 * (attempt + 1);
          await new Promise((r) => setTimeout(r, backoff));
          continue;
        }
        if (res.status === 404) {
          return [] as unknown as T;
        }
        if (!res.ok) {
          throw new Error(`OpenF1 HTTP ${res.status} on ${path}`);
        }
        const json = await res.json();
        return (Array.isArray(json) ? json : []) as T;
      } catch (err) {
        if (attempt === retries) throw err;
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
    return [] as unknown as T;
  };

  let result!: T;
  let caught: unknown = null;
  queue = queue.then(async () => {
    try {
      result = await execute();
    } catch (e) {
      caught = e;
    }
  });
  await queue;
  if (caught) throw caught;
  return result;
}

export function getBundledAustriaSnapshot(): SessionBundle {
  const snap = austriaSnapshotRaw as unknown as SessionBundle;
  const bundle: SessionBundle = { ...snap, isSnapshot: true };
  bundleCache.set(bundle.session.session_key, bundle);
  Object.entries(bundle.telemetry).forEach(([k, v]) => {
    telemetryCache.set(`${bundle.session.session_key}_${k}`, v);
  });
  return bundle;
}

export async function fetchSessions(year: number, sessionName: string): Promise<OpenF1Session[]> {
  const cacheKey = `${year}_${sessionName}`;
  if (sessionListCache.has(cacheKey)) {
    return sessionListCache.get(cacheKey)!;
  }
  const data = await fetchOpenF1<OpenF1Session[]>(
    `sessions?year=${year}&session_name=${encodeURIComponent(sessionName)}`
  );
  const filtered = data
    .filter((s) => !s.is_cancelled)
    .sort((a, b) => new Date(a.date_start).getTime() - new Date(b.date_start).getTime());
  sessionListCache.set(cacheKey, filtered);
  return filtered;
}

export async function fetchSessionBundle(
  session: OpenF1Session,
  onProgress?: (label: string, pct: number) => void
): Promise<SessionBundle> {
  const sk = session.session_key;
  if (bundleCache.has(sk)) {
    onProgress?.('Loaded from cache', 100);
    return bundleCache.get(sk)!;
  }

  onProgress?.('Fetching drivers & classification...', 12);
  const drivers = await fetchOpenF1<OpenF1Driver[]>(`drivers?session_key=${sk}`);
  const results = await fetchOpenF1<OpenF1Result[]>(`session_result?session_key=${sk}`).catch(() => []);

  onProgress?.('Fetching lap timing & sectors...', 30);
  const laps = await fetchOpenF1<OpenF1Lap[]>(`laps?session_key=${sk}`);

  onProgress?.('Fetching tyre stints & pit stops...', 48);
  const stints = await fetchOpenF1<OpenF1Stint[]>(`stints?session_key=${sk}`).catch(() => []);
  const pit = await fetchOpenF1<OpenF1Pit[]>(`pit?session_key=${sk}`).catch(() => []);

  onProgress?.('Fetching race control, weather & overtakes...', 66);
  const weather = await fetchOpenF1<OpenF1Weather[]>(`weather?session_key=${sk}`).catch(() => []);
  const raceControl = await fetchOpenF1<OpenF1RaceControl[]>(`race_control?session_key=${sk}`).catch(() => []);
  const overtakes = await fetchOpenF1<OpenF1Overtake[]>(`overtakes?session_key=${sk}`).catch(() => []);
  const positions = await fetchOpenF1<OpenF1Position[]>(`position?session_key=${sk}`).catch(() => []);
  const teamRadio = await fetchOpenF1<OpenF1TeamRadio[]>(`team_radio?session_key=${sk}`).catch(() => []);

  // Build track outline from the fastest valid lap of the top driver
  onProgress?.('Mapping circuit GPS geometry...', 84);
  let trackOutline: TrackPoint[] = [];
  const validLaps = laps
    .filter((l) => l.lap_duration && l.lap_duration > 40 && l.lap_duration < 180 && l.date_start && !l.is_pit_out_lap)
    .sort((a, b) => (a.lap_duration ?? 999) - (b.lap_duration ?? 999));

  const telemetry: Record<string, DriverLapTelemetry> = {};

  if (validLaps.length > 0) {
    const refLap = validLaps[0];
    try {
      const refTel = await fetchDriverLapTelemetry(sk, refLap.driver_number, refLap);
      telemetry[`${refLap.driver_number}_${refLap.lap_number}`] = refTel;
      trackOutline = refTel.location.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    } catch {
      trackOutline = [];
    }
  }

  onProgress?.('Ready', 100);

  const bundle: SessionBundle = {
    session,
    drivers,
    results,
    laps,
    stints,
    pit,
    weather,
    raceControl,
    overtakes,
    positions,
    teamRadio: teamRadio.slice(-60),
    telemetry,
    trackOutline,
    isSnapshot: false,
  };
  bundleCache.set(sk, bundle);
  return bundle;
}

export async function fetchDriverLapTelemetry(
  sessionKey: number,
  driverNumber: number,
  lap: OpenF1Lap
): Promise<DriverLapTelemetry> {
  const key = `${sessionKey}_${driverNumber}_${lap.lap_number}`;
  if (telemetryCache.has(key)) {
    return telemetryCache.get(key)!;
  }
  if (!lap.date_start) {
    throw new Error(`No start timestamp for driver #${driverNumber} lap ${lap.lap_number}`);
  }
  const start = new Date(lap.date_start);
  const dur = lap.lap_duration && lap.lap_duration > 20 ? lap.lap_duration : 95;
  const end = new Date(start.getTime() + (dur + 1.5) * 1000);
  const sIso = start.toISOString();
  const eIso = end.toISOString();

  interface RawCar {
    date: string;
    speed: number;
    throttle: number;
    brake: number;
    n_gear: number;
    rpm: number;
    drs: number | null;
  }
  interface RawLoc {
    date: string;
    x: number;
    y: number;
    z: number;
  }

  const cdRaw = await fetchOpenF1<RawCar[]>(
    `car_data?session_key=${sessionKey}&driver_number=${driverNumber}&date>=${encodeURIComponent(sIso)}&date<=${encodeURIComponent(eIso)}`
  );
  const locRaw = await fetchOpenF1<RawLoc[]>(
    `location?session_key=${sessionKey}&driver_number=${driverNumber}&date>=${encodeURIComponent(sIso)}&date<=${encodeURIComponent(eIso)}`
  );

  const carData: SlimCarData[] = cdRaw.map((c) => ({
    t: c.date,
    s: c.speed,
    th: c.throttle,
    b: c.brake,
    g: c.n_gear,
    r: c.rpm,
    d: c.drs ?? null,
  }));
  const location: SlimLocation[] = locRaw.map((l) => ({
    t: l.date,
    x: l.x,
    y: l.y,
    z: l.z,
  }));

  const tel: DriverLapTelemetry = { carData, location };
  telemetryCache.set(key, tel);
  return tel;
}
