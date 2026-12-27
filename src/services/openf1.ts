import type {
  DriverLapTelemetry,
  OpenF1Driver,
  OpenF1Lap,
  OpenF1Overtake,
  OpenF1Pit,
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
const SNAPSHOT_KEY = 9550; // 2024 Austria GP

// Fast in-memory caches
const sessionListCache = new Map<string, OpenF1Session[]>();
const telemetryCache = new Map<string, DriverLapTelemetry>();
const inFlight = new Map<string, Promise<unknown>>();

// Tiny IndexedDB persistent cache so revisiting any 2023–2026 session is instant (0ms)
const DB_NAME = 'apexwall_cache_v1';
const STORE = 'kv';
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDB(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openCacheDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, val: T): Promise<void> {
  const db = await openCacheDB();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(val, key);
  } catch {
    // ignore quota errors gracefully
  }
}

// Gentle concurrency limiter (max 2 parallel OpenF1 requests to stay under rate limits)
let lastReqAt = 0;
const MIN_GAP_MS = 180;
let queue: Promise<void> = Promise.resolve();

async function fetchOpenF1<T>(path: string, retries = 3): Promise<T> {
  const cacheKey = `of1:${path}`;
  if (inFlight.has(cacheKey)) {
    return inFlight.get(cacheKey) as Promise<T>;
  }

  const p = (async () => {
    const cached = await idbGet<T>(cacheKey);
    if (cached != null) return cached;

    const run = async (): Promise<T> => {
      for (let attempt = 0; attempt <= retries; attempt++) {
        const wait = Math.max(0, lastReqAt + MIN_GAP_MS - Date.now());
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        lastReqAt = Date.now();
        try {
          const res = await fetch(`${API_BASE}/${path}`);
          if (res.status === 429) {
            await new Promise((r) => setTimeout(r, 950 * (attempt + 1)));
            continue;
          }
          if (res.status === 404) return [] as unknown as T;
          if (!res.ok) throw new Error(`OpenF1 HTTP ${res.status}`);
          const json = await res.json();
          const out = (Array.isArray(json) ? json : []) as T;
          if (Array.isArray(out) && out.length > 0) {
            void idbSet(cacheKey, out);
          }
          return out;
        } catch (err) {
          if (attempt === retries) throw err;
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        }
      }
      return [] as unknown as T;
    };

    let result!: T;
    let err: unknown = null;
    queue = queue.then(async () => {
      try {
        result = await run();
      } catch (e) {
        err = e;
      }
    });
    await queue;
    if (err) throw err;
    return result;
  })();

  inFlight.set(cacheKey, p);
  try {
    return await p;
  } finally {
    inFlight.delete(cacheKey);
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Asset load failed: ${url}`);
  return (await res.json()) as T;
}

/** Tiny 4.7 KB gzipped core payload — instant first paint! */
export async function loadSnapshotCore(): Promise<SessionBundle> {
  const core = await fetchJson<{
    session: OpenF1Session;
    drivers: OpenF1Driver[];
    results: OpenF1Result[];
    weather: OpenF1Weather[];
    trackOutline: TrackPoint[];
  }>('/data/austria2024/core.json');

  return {
    session: core.session,
    drivers: core.drivers,
    results: core.results,
    weather: core.weather,
    trackOutline: core.trackOutline,
    laps: [],
    stints: [],
    pit: [],
    raceControl: [],
    overtakes: [],
    positions: [],
    teamRadio: [],
    telemetry: {},
    isSnapshot: true,
    loadedParts: { laps: false, strategy: false, events: false },
  };
}

/** Route-lazy loader for laps, strategy, and events (works for snapshot & live!) */
export async function ensureBundlePart(
  bundle: SessionBundle,
  part: 'laps' | 'strategy' | 'events'
): Promise<Partial<SessionBundle>> {
  const sk = bundle.session.session_key;
  if (bundle.loadedParts?.[part]) return {};

  if (bundle.isSnapshot && sk === SNAPSHOT_KEY) {
    if (part === 'laps') {
      const laps = await fetchJson<OpenF1Lap[]>('/data/austria2024/laps.json');
      return { laps, loadedParts: { ...bundle.loadedParts, laps: true } };
    }
    if (part === 'strategy') {
      const s = await fetchJson<{ stints: OpenF1Stint[]; pit: OpenF1Pit[]; weather: OpenF1Weather[] }>(
        '/data/austria2024/strategy.json'
      );
      return { ...s, loadedParts: { ...bundle.loadedParts, strategy: true } };
    }
    if (part === 'events') {
      const e = await fetchJson<{
        raceControl: OpenF1RaceControl[];
        overtakes: OpenF1Overtake[];
        teamRadio: OpenF1TeamRadio[];
      }>('/data/austria2024/events.json');
      return { ...e, loadedParts: { ...bundle.loadedParts, events: true } };
    }
  }

  // Live OpenF1 fetching — ONLY fetches the requested slice, in parallel!
  if (part === 'laps') {
    const laps = await fetchOpenF1<OpenF1Lap[]>(`laps?session_key=${sk}`);
    return { laps, loadedParts: { ...bundle.loadedParts, laps: true } };
  }
  if (part === 'strategy') {
    const [stints, pit, weather] = await Promise.all([
      fetchOpenF1<OpenF1Stint[]>(`stints?session_key=${sk}`).catch(() => []),
      fetchOpenF1<OpenF1Pit[]>(`pit?session_key=${sk}`).catch(() => []),
      fetchOpenF1<OpenF1Weather[]>(`weather?session_key=${sk}`).catch(() => []),
    ]);
    return { stints, pit, weather, loadedParts: { ...bundle.loadedParts, strategy: true } };
  }
  const [raceControl, overtakes, teamRadio] = await Promise.all([
    fetchOpenF1<OpenF1RaceControl[]>(`race_control?session_key=${sk}`).catch(() => []),
    fetchOpenF1<OpenF1Overtake[]>(`overtakes?session_key=${sk}`).catch(() => []),
    fetchOpenF1<OpenF1TeamRadio[]>(`team_radio?session_key=${sk}`).catch(() => []),
  ]);
  return {
    raceControl,
    overtakes,
    teamRadio: teamRadio.slice(-60),
    loadedParts: { ...bundle.loadedParts, events: true },
  };
}

export async function fetchSessions(year: number, sessionName: string): Promise<OpenF1Session[]> {
  const key = `${year}_${sessionName}`;
  if (sessionListCache.has(key)) return sessionListCache.get(key)!;
  const data = await fetchOpenF1<OpenF1Session[]>(
    `sessions?year=${year}&session_name=${encodeURIComponent(sessionName)}`
  );
  const filtered = data
    .filter((s) => !s.is_cancelled)
    .sort((a, b) => new Date(a.date_start).getTime() - new Date(b.date_start).getTime());
  sessionListCache.set(key, filtered);
  return filtered;
}

/**
 * Dynamically finds the most recent completed Grand Prix Race from OpenF1.
 * Checks the current calendar year first, then falls back to the previous year
 * during off-season months (Jan–Feb).
 */
export async function fetchLatestRaceSession(): Promise<OpenF1Session | null> {
  const nowMs = Date.now();
  const currentYear = new Date().getFullYear();
  for (const y of [currentYear, currentYear - 1, currentYear - 2]) {
    if (y < 2023) break;
    try {
      const list = await fetchSessions(y, 'Race');
      const completed = list.filter((s) => {
        const endMs = s.date_end ? new Date(s.date_end).getTime() : new Date(s.date_start).getTime() + 7200_000;
        return endMs <= nowMs;
      });
      if (completed.length > 0) {
        return completed[completed.length - 1];
      }
    } catch {
      continue;
    }
  }
  return null;
}

/** Super-fast live session init: fetches ONLY drivers + results + laps in parallel! */
export async function fetchSessionCore(
  session: OpenF1Session,
  onProgress?: (label: string, pct: number) => void
): Promise<SessionBundle> {
  const sk = session.session_key;
  onProgress?.('Loading drivers & timing…', 28);
  const [drivers, results, laps] = await Promise.all([
    fetchOpenF1<OpenF1Driver[]>(`drivers?session_key=${sk}`),
    fetchOpenF1<OpenF1Result[]>(`session_result?session_key=${sk}`).catch(() => []),
    fetchOpenF1<OpenF1Lap[]>(`laps?session_key=${sk}`),
  ]);

  onProgress?.('Mapping circuit GPS…', 75);
  let trackOutline: TrackPoint[] = [];
  const telemetry: Record<string, DriverLapTelemetry> = {};

  const refLap = laps
    .filter((l) => l.lap_duration && l.lap_duration > 40 && l.lap_duration < 180 && l.date_start && !l.is_pit_out_lap)
    .sort((a, b) => (a.lap_duration ?? 999) - (b.lap_duration ?? 999))[0];

  if (refLap) {
    try {
      const refTel = await fetchDriverLapTelemetry(sk, refLap.driver_number, refLap, false);
      telemetry[`${refLap.driver_number}_${refLap.lap_number}`] = refTel;
      trackOutline = refTel.location.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    } catch {
      trackOutline = [];
    }
  }

  onProgress?.('Ready', 100);
  return {
    session,
    drivers,
    results,
    laps,
    stints: [],
    pit: [],
    weather: [],
    raceControl: [],
    overtakes: [],
    positions: [],
    teamRadio: [],
    telemetry,
    trackOutline,
    isSnapshot: false,
    loadedParts: { laps: true, strategy: false, events: false },
  };
}

export async function fetchDriverLapTelemetry(
  sessionKey: number,
  driverNumber: number,
  lap: OpenF1Lap,
  isSnapshot = false
): Promise<DriverLapTelemetry> {
  const key = `${sessionKey}_${driverNumber}_${lap.lap_number}`;
  if (telemetryCache.has(key)) return telemetryCache.get(key)!;

  // Check static snapshot chunk first (6 KB gzipped, instant!)
  if (isSnapshot && sessionKey === SNAPSHOT_KEY) {
    try {
      const snapTel = await fetchJson<DriverLapTelemetry>(
        `/data/austria2024/tel/${driverNumber}_${lap.lap_number}.json`
      );
      telemetryCache.set(key, snapTel);
      return snapTel;
    } catch {
      // Fall through to live OpenF1 API if user picks a non-bundled lap!
    }
  }

  if (!lap.date_start) {
    throw new Error(`No start timestamp for #${driverNumber} Lap ${lap.lap_number}`);
  }
  const start = new Date(lap.date_start);
  const dur = lap.lap_duration && lap.lap_duration > 20 ? lap.lap_duration : 95;
  const end = new Date(start.getTime() + (dur + 1.5) * 1000);
  const sIso = encodeURIComponent(start.toISOString());
  const eIso = encodeURIComponent(end.toISOString());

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

  const [cdRaw, locRaw] = await Promise.all([
    fetchOpenF1<RawCar[]>(
      `car_data?session_key=${sessionKey}&driver_number=${driverNumber}&date>=${sIso}&date<=${eIso}`
    ),
    fetchOpenF1<RawLoc[]>(
      `location?session_key=${sessionKey}&driver_number=${driverNumber}&date>=${sIso}&date<=${eIso}`
    ),
  ]);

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
