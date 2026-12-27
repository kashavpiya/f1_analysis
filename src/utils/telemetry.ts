import type {
  AlignedTelemetry,
  DriverLapTelemetry,
  TelemetrySample,
  TrackPoint,
} from '../types/f1';

function parseMs(iso: string): number {
  return new Date(iso).getTime();
}

function normalizeAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function interpAtTime<T extends { ms: number }>(arr: T[], ms: number): [T, T, number] {
  if (arr.length === 1 || ms <= arr[0].ms) return [arr[0], arr[0], 0];
  if (ms >= arr[arr.length - 1].ms) {
    const last = arr[arr.length - 1];
    return [last, last, 0];
  }
  let lo = 0;
  let hi = arr.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].ms <= ms) lo = mid;
    else hi = mid;
  }
  const a = arr[lo];
  const b = arr[hi];
  const span = Math.max(1, b.ms - a.ms);
  return [a, b, (ms - a.ms) / span];
}

interface ProcessedTrack {
  points: TrackPoint[];
  cumDist: number[];
  totalDist: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function buildTrackGeometry(raw: TrackPoint[]): ProcessedTrack {
  if (!raw || raw.length === 0) {
    return {
      points: [],
      cumDist: [],
      totalDist: 1,
      minX: 0,
      maxX: 1,
      minY: 0,
      maxY: 1,
      minZ: 0,
      maxZ: 1,
    };
  }
  const cumDist: number[] = [0];
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;

  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
    if (i > 0) {
      const prev = raw[i - 1];
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      cumDist.push(cumDist[i - 1] + Math.hypot(dx, dy));
    }
  }
  return {
    points: raw,
    cumDist,
    totalDist: Math.max(1, cumDist[cumDist.length - 1]),
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
  };
}

/** Smoothly sample a point on the track outline by normalized distance [0, 1] */
export function sampleTrackPoint(track: ProcessedTrack, norm: number): {
  x: number;
  y: number;
  z: number;
  heading: number;
} {
  const n = ((norm % 1) + 1) % 1;
  const pts = track.points;
  if (pts.length === 0) return { x: 0, y: 0, z: 0, heading: 0 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, z: pts[0].z, heading: 0 };

  const target = n * track.totalDist;
  let lo = 0;
  let hi = track.cumDist.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (track.cumDist[mid] <= target) lo = mid;
    else hi = mid;
  }
  const d0 = track.cumDist[lo];
  const d1 = track.cumDist[hi];
  const f = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
  const p0 = pts[lo];
  const p1 = pts[hi];

  const aheadIdx = (hi + 2) % pts.length;
  const behindIdx = (lo - 2 + pts.length) % pts.length;
  const heading = Math.atan2(pts[aheadIdx].y - pts[behindIdx].y, pts[aheadIdx].x - pts[behindIdx].x);

  return {
    x: lerp(p0.x, p1.x, f),
    y: lerp(p0.y, p1.y, f),
    z: lerp(p0.z, p1.z, f),
    heading,
  };
}

/** Build a single driver's telemetry resampled onto N uniform distance points [0..1] */
function buildDriverTrackSeries(
  raw: DriverLapTelemetry,
  startIso: string | null,
  lapDurationHint: number | null,
  numPoints: number
): { samples: TelemetrySample[]; totalDistMeters: number; duration: number; hasDrs: boolean } | null {
  if (!raw || raw.carData.length < 10) return null;

  const cd = raw.carData
    .map((c) => ({ ...c, ms: parseMs(c.t) }))
    .sort((a, b) => a.ms - b.ms);
  const loc = raw.location
    .map((l) => ({ ...l, ms: parseMs(l.t) }))
    .sort((a, b) => a.ms - b.ms);

  const startMs = startIso ? parseMs(startIso) : cd[0].ms;
  const endMs = lapDurationHint
    ? startMs + lapDurationHint * 1000
    : Math.max(cd[cd.length - 1].ms, startMs + 60000);
  const duration = Math.max(10, (endMs - startMs) / 1000);

  // Sample densely by time (every 100ms) to integrate distance from speed cleanly
  const dt = 100; // ms
  const timeSteps: {
    elapsed: number;
    distMeters: number;
    speed: number;
    throttle: number;
    brake: number;
    gear: number;
    rpm: number;
    drs: number | null;
    x: number;
    y: number;
    z: number;
  }[] = [];

  let cumMeters = 0;
  let hasDrs = false;

  for (let ms = startMs; ms <= endMs; ms += dt) {
    const [c0, c1, cf] = interpAtTime(cd, ms);
    const speed = lerp(c0.s ?? 0, c1.s ?? 0, cf);
    const throttle = lerp(c0.th ?? 0, c1.th ?? 0, cf);
    const brakeRaw = cf < 0.5 ? c0.b : c1.b;
    const brake = brakeRaw > 1 ? Math.min(100, brakeRaw) : brakeRaw > 0 ? 100 : 0;
    const gear = Math.round(cf < 0.5 ? c0.g ?? 0 : c1.g ?? 0);
    const rpm = lerp(c0.r ?? 0, c1.r ?? 0, cf);
    const drs = cf < 0.5 ? c0.d : c1.d;
    if (drs !== null && drs !== undefined) hasDrs = true;

    let x = 0,
      y = 0,
      z = 0;
    if (loc.length > 0) {
      const [l0, l1, lf] = interpAtTime(loc, ms);
      x = lerp(l0.x, l1.x, lf);
      y = lerp(l0.y, l1.y, lf);
      z = lerp(l0.z, l1.z, lf);
    }

    if (timeSteps.length > 0) {
      const prevSpeed = timeSteps[timeSteps.length - 1].speed;
      // trapezoid integration km/h -> m/s
      cumMeters += ((prevSpeed + speed) / 2 / 3.6) * (dt / 1000);
    }

    timeSteps.push({
      elapsed: (ms - startMs) / 1000,
      distMeters: cumMeters,
      speed,
      throttle,
      brake,
      gear,
      rpm,
      drs: drs ?? null,
      x,
      y,
      z,
    });
  }

  const totalDistMeters = Math.max(100, cumMeters);

  // Resample onto uniform distance grid [0..1]
  const samples: TelemetrySample[] = [];
  let cursor = 0;
  for (let i = 0; i < numPoints; i++) {
    const normDist = i / (numPoints - 1);
    const targetDist = normDist * totalDistMeters;
    while (cursor < timeSteps.length - 2 && timeSteps[cursor + 1].distMeters < targetDist) {
      cursor++;
    }
    const a = timeSteps[cursor];
    const b = timeSteps[Math.min(cursor + 1, timeSteps.length - 1)];
    const span = Math.max(1e-4, b.distMeters - a.distMeters);
    const f = Math.max(0, Math.min(1, (targetDist - a.distMeters) / span));

    const drs = f < 0.5 ? a.drs : b.drs;
    const drsActive = drs != null && drs >= 10;

    samples.push({
      idx: i,
      normDist,
      distMeters: targetDist,
      elapsed: lerp(a.elapsed, b.elapsed, f),
      speed: lerp(a.speed, b.speed, f),
      throttle: Math.max(0, Math.min(100, lerp(a.throttle, b.throttle, f))),
      brake: Math.max(0, Math.min(100, lerp(a.brake, b.brake, f))),
      gear: f < 0.5 ? a.gear : b.gear,
      rpm: lerp(a.rpm, b.rpm, f),
      drs,
      drsActive,
      x: lerp(a.x, b.x, f),
      y: lerp(a.y, b.y, f),
      z: lerp(a.z, b.z, f),
      heading: 0,
      steerAngle: 0,
      latG: 0,
      lonG: 0,
    });
  }

  // Derive heading, steering angle, longitudinal G, and lateral G
  for (let i = 0; i < numPoints; i++) {
    const prev = samples[Math.max(0, i - 2)];
    const next = samples[Math.min(numPoints - 1, i + 2)];
    samples[i].heading = Math.atan2(next.y - prev.y, next.x - prev.x);

    const dtSec = Math.max(0.05, next.elapsed - prev.elapsed);
    const dvMs = (next.speed - prev.speed) / 3.6;
    const rawLonG = dvMs / dtSec / 9.81;
    samples[i].lonG = Math.max(-6, Math.min(2.5, rawLonG));
  }

  for (let i = 0; i < numPoints; i++) {
    const prev = samples[Math.max(0, i - 2)];
    const next = samples[Math.min(numPoints - 1, i + 2)];
    const dHeading = normalizeAngleDiff(next.heading, prev.heading);
    const dtSec = Math.max(0.05, next.elapsed - prev.elapsed);
    const vMs = samples[i].speed / 3.6;
    const omega = dHeading / dtSec; // rad/s
    // lateral accel = v * omega (note: sign flipped if screen Y is inverted, handled in display)
    const rawLatG = (vMs * omega) / 9.81;
    samples[i].latG = Math.max(-5.8, Math.min(5.8, rawLatG));
    samples[i].steerAngle = Math.max(-1, Math.min(1, dHeading * 3.8));
  }

  // Smooth steering/latG slightly for buttery car animations
  for (let pass = 0; pass < 2; pass++) {
    const sCopy = samples.map((s) => s.steerAngle);
    const gCopy = samples.map((s) => s.latG);
    const lgCopy = samples.map((s) => s.lonG);
    for (let i = 1; i < numPoints - 1; i++) {
      samples[i].steerAngle = (sCopy[i - 1] + sCopy[i] * 2 + sCopy[i + 1]) / 4;
      samples[i].latG = (gCopy[i - 1] + gCopy[i] * 2 + gCopy[i + 1]) / 4;
      samples[i].lonG = (lgCopy[i - 1] + lgCopy[i] * 2 + lgCopy[i + 1]) / 4;
    }
  }

  return { samples, totalDistMeters, duration, hasDrs };
}

/** Auto-detect corners from local speed minima along the lap */
function detectCorners(samples: TelemetrySample[]) {
  const corners: AlignedTelemetry['corners'] = [];
  const win = 9;
  for (let i = win; i < samples.length - win; i++) {
    const s = samples[i].speed;
    if (s > 245) continue;
    let isMin = true;
    for (let k = -win; k <= win; k++) {
      if (k !== 0 && samples[i + k].speed < s) {
        isMin = false;
        break;
      }
    }
    if (!isMin) continue;
    // Check there's meaningful deceleration nearby
    const peakNearby = Math.max(
      samples[Math.max(0, i - 14)].speed,
      samples[Math.min(samples.length - 1, i + 14)].speed
    );
    if (peakNearby - s < 25) continue;
    // Minimum spacing between detected corners
    if (corners.length > 0 && samples[i].normDist - corners[corners.length - 1].normDist < 0.055) {
      if (s < corners[corners.length - 1].minSpeed) {
        corners[corners.length - 1] = {
          normDist: samples[i].normDist,
          x: samples[i].x,
          y: samples[i].y,
          z: samples[i].z,
          number: corners.length,
          minSpeed: Math.round(s),
        };
      }
      continue;
    }
    corners.push({
      normDist: samples[i].normDist,
      x: samples[i].x,
      y: samples[i].y,
      z: samples[i].z,
      number: corners.length + 1,
      minSpeed: Math.round(s),
    });
  }
  return corners.slice(0, 14);
}

export function alignDualTelemetry(
  rawA: DriverLapTelemetry | undefined,
  startIsoA: string | null,
  durA: number | null,
  rawB: DriverLapTelemetry | undefined,
  startIsoB: string | null,
  durB: number | null,
  numPoints = 320
): AlignedTelemetry | null {
  const resA = rawA ? buildDriverTrackSeries(rawA, startIsoA, durA, numPoints) : null;
  const resB = rawB ? buildDriverTrackSeries(rawB, startIsoB, durB, numPoints) : null;
  if (!resA || !resB) return null;

  const delta = resA.samples.map((sa, i) => sa.elapsed - resB.samples[i].elapsed);
  const maxSpeed = Math.max(
    ...resA.samples.map((s) => s.speed),
    ...resB.samples.map((s) => s.speed),
    300
  );

  // 24 mini-sectors across the lap
  const msCount = 24;
  const miniSectors: AlignedTelemetry['miniSectors'] = [];
  for (let m = 0; m < msCount; m++) {
    const i0 = Math.floor((m / msCount) * (numPoints - 1));
    const i1 = Math.floor(((m + 1) / msCount) * (numPoints - 1));
    const tA = resA.samples[i1].elapsed - resA.samples[i0].elapsed;
    const tB = resB.samples[i1].elapsed - resB.samples[i0].elapsed;
    const diff = tA - tB;
    miniSectors.push({
      startNorm: i0 / (numPoints - 1),
      endNorm: i1 / (numPoints - 1),
      winner: Math.abs(diff) < 0.008 ? 'TIE' : diff < 0 ? 'A' : 'B',
      deltaSec: diff,
    });
  }

  return {
    samplesA: resA.samples,
    samplesB: resB.samples,
    delta,
    trackLength: (resA.totalDistMeters + resB.totalDistMeters) / 2,
    lapDurationA: resA.duration,
    lapDurationB: resB.duration,
    maxSpeed,
    hasDrsData: resA.hasDrs || resB.hasDrs,
    miniSectors,
    corners: detectCorners(resA.samples),
  };
}
