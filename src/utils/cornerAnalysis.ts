import type { AlignedTelemetry, TelemetrySample } from '../types/f1';

export interface CornerLinePoint {
  sampleA: TelemetrySample;
  sampleB: TelemetrySample;
  /** meters relative to reference apex (negative = approaching, positive = exiting) */
  relDistMeters: number;
  /** lateral offset of B relative to A along A's left normal (+ = B to the left of A, - = right) in meters */
  latOffsetMeters: number;
  /** time delta A - B accumulated ONLY inside this corner window (negative => A faster through corner) */
  cornerDelta: number;
}

export interface DriverCornerMetrics {
  entrySpeed: number;
  minSpeed: number;
  minSpeedDistRel: number; // meters relative to ref apex
  exitSpeed: number;
  brakeStartRel: number | null; // meters before/after ref apex (negative = before)
  brakeEndRel: number | null; // trail-brake release point relative to ref apex
  trailBrakeMeters: number; // distance from brake start to end where brake > 10%
  throttlePickupRel: number | null; // meters after minSpeed where throttle >= 95%
  peakBrake: number;
  peakLatG: number;
  sectorTime: number; // seconds across corner window
  minPoint: TelemetrySample;
}

export interface CornerAnalysis {
  number: number;
  refNormDist: number;
  refApexDistMeters: number;
  x: number;
  y: number;
  z: number;
  /** Entry/exit indices into aligned.samplesA/B */
  startIdx: number;
  apexIdx: number;
  endIdx: number;
  points: CornerLinePoint[];
  a: DriverCornerMetrics;
  b: DriverCornerMetrics;
  /** Positive means A braked later (closer to apex) than B */
  brakeLaterDiffMeters: number;
  /** Positive means A got back on full throttle earlier (closer to apex) than B */
  earlyThrottleDiffMeters: number;
  /** Positive means A carried higher apex min speed than B */
  apexSpeedDiff: number;
  /** Positive means A exited faster than B */
  exitSpeedDiff: number;
  /** a.sectorTime - b.sectorTime (negative => A faster through this corner) */
  timeDelta: number;
  winner: 'A' | 'B' | 'TIE';
  maxLatOffsetMeters: number;
  avgAbsLatOffsetMeters: number;
  /** Direction of turn: +1 left, -1 right in world coords */
  turnSign: number;
  /** Auto-generated style tags */
  tagsA: string[];
  tagsB: string[];
  insight: string;
}

export interface LapDrivingProfile {
  lateBraker: { a: number; b: number };
  trailBraker: { a: number; b: number };
  apexSpeed: { a: number; b: number };
  throttlePickup: { a: number; b: number };
  exitSpeed: { a: number; b: number };
  cornersWonA: number;
  cornersWonB: number;
  cornersTied: number;
}

function getSliceMetrics(
  samples: TelemetrySample[],
  startIdx: number,
  endIdx: number,
  refApexDist: number
): DriverCornerMetrics {
  const slice = samples.slice(startIdx, endIdx + 1);
  const entrySpeed = slice[0]?.speed ?? 0;
  const exitSpeed = slice[slice.length - 1]?.speed ?? 0;

  let minSample = slice[0];
  let peakBrake = 0;
  let peakLatG = 0;

  for (const s of slice) {
    if (s.speed < minSample.speed) minSample = s;
    if (s.brake > peakBrake) peakBrake = s.brake;
    if (Math.abs(s.latG) > peakLatG) peakLatG = Math.abs(s.latG);
  }

  const minIdxLocal = slice.indexOf(minSample);

  // Braking point: first point BEFORE/AT min speed where brake > 12%
  let brakeStartIdx = -1;
  let brakeEndIdx = -1;
  for (let i = 0; i <= minIdxLocal; i++) {
    if (slice[i].brake >= 12) {
      if (brakeStartIdx === -1) brakeStartIdx = i;
      brakeEndIdx = i;
    }
  }
  // If braking continues slightly past min speed (trail-braking), extend brakeEndIdx
  if (brakeEndIdx !== -1) {
    for (let i = minIdxLocal + 1; i < Math.min(slice.length, minIdxLocal + 12); i++) {
      if (slice[i].brake >= 10) brakeEndIdx = i;
      else break;
    }
  }

  // Fallback if telemetry has binary/sparse brake: detect sustained deceleration drop
  if (brakeStartIdx === -1 && minIdxLocal > 3 && entrySpeed - minSample.speed > 28) {
    for (let i = 1; i <= minIdxLocal; i++) {
      if (slice[i].lonG < -1.0) {
        if (brakeStartIdx === -1) brakeStartIdx = i;
        brakeEndIdx = i;
      }
    }
  }

  const brakeStartRel = brakeStartIdx >= 0 ? slice[brakeStartIdx].distMeters - refApexDist : null;
  const brakeEndRel = brakeEndIdx >= 0 ? slice[brakeEndIdx].distMeters - refApexDist : null;
  const trailBrakeMeters =
    brakeStartIdx >= 0 && brakeEndIdx >= brakeStartIdx
      ? slice[brakeEndIdx].distMeters - slice[brakeStartIdx].distMeters
      : 0;

  // Full-throttle pickup: first point at/after min speed where throttle >= 94%
  let throttlePickupRel: number | null = null;
  for (let i = Math.max(0, minIdxLocal); i < slice.length; i++) {
    if (slice[i].throttle >= 94) {
      throttlePickupRel = slice[i].distMeters - refApexDist;
      break;
    }
  }

  const sectorTime = (slice[slice.length - 1]?.elapsed ?? 0) - (slice[0]?.elapsed ?? 0);

  return {
    entrySpeed,
    minSpeed: minSample.speed,
    minSpeedDistRel: minSample.distMeters - refApexDist,
    exitSpeed,
    brakeStartRel,
    brakeEndRel,
    trailBrakeMeters,
    throttlePickupRel,
    peakBrake,
    peakLatG,
    sectorTime,
    minPoint: minSample,
  };
}

/**
 * Computes deep corner-by-corner braking, apex, throttle pickup, exit,
 * and lateral racing-line offset analytics from aligned lap telemetry.
 */
export function analyzeAllCorners(
  aligned: AlignedTelemetry,
  acronymA: string,
  acronymB: string
): CornerAnalysis[] {
  const n = aligned.samplesA.length;
  if (n < 30 || aligned.corners.length === 0) return [];

  const metersPerSample = aligned.trackLength / Math.max(1, n - 1);
  // Window: ~185m before apex, ~165m after apex (clamped nicely for short tracks)
  const preSamples = Math.max(10, Math.round(185 / metersPerSample));
  const postSamples = Math.max(10, Math.round(165 / metersPerSample));

  return aligned.corners.map((corner) => {
    const apexIdx = Math.max(
      2,
      Math.min(n - 3, Math.round(corner.normDist * (n - 1)))
    );
    const startIdx = Math.max(0, apexIdx - preSamples);
    const endIdx = Math.min(n - 1, apexIdx + postSamples);
    const refApexDist = aligned.samplesA[apexIdx].distMeters;

    const mA = getSliceMetrics(aligned.samplesA, startIdx, endIdx, refApexDist);
    const mB = getSliceMetrics(aligned.samplesB, startIdx, endIdx, refApexDist);

    const startElapsedA = aligned.samplesA[startIdx].elapsed;
    const startElapsedB = aligned.samplesB[startIdx].elapsed;

    // Estimate average turn sign (left vs right) around the apex
    let latGSum = 0;
    for (let i = Math.max(startIdx, apexIdx - 5); i <= Math.min(endIdx, apexIdx + 5); i++) {
      latGSum += aligned.samplesA[i].latG;
    }
    const turnSign = latGSum >= 0 ? 1 : -1;

    // Compute lateral line offset in meters (OpenF1 x,y,z are in decimetres => divide by 10!)
    const points: CornerLinePoint[] = [];
    let maxLatOff = 0;
    let absLatSum = 0;

    for (let i = startIdx; i <= endIdx; i++) {
      const sa = aligned.samplesA[i];
      const sb = aligned.samplesB[i];
      const prev = aligned.samplesA[Math.max(0, i - 1)];
      const next = aligned.samplesA[Math.min(n - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const tLen = Math.max(1e-5, Math.hypot(tx, ty));
      // Left-hand unit normal
      const nx = -ty / tLen;
      const ny = tx / tLen;
      // Offset B - A projected onto normal (decimetres -> meters)
      const latOffsetMeters = ((sb.x - sa.x) * nx + (sb.y - sa.y) * ny) / 10;
      const clampedLat = Math.max(-18, Math.min(18, latOffsetMeters));
      if (Math.abs(clampedLat) > Math.abs(maxLatOff)) maxLatOff = clampedLat;
      absLatSum += Math.abs(clampedLat);

      const relDistMeters = sa.distMeters - refApexDist;
      const cornerDelta =
        sa.elapsed - startElapsedA - (sb.elapsed - startElapsedB);

      points.push({
        sampleA: sa,
        sampleB: sb,
        relDistMeters,
        latOffsetMeters: clampedLat,
        cornerDelta,
      });
    }

    const brakeLaterDiffMeters =
      mA.brakeStartRel != null && mB.brakeStartRel != null
        ? mA.brakeStartRel - mB.brakeStartRel // less negative => closer to apex => braked later
        : 0;
    const earlyThrottleDiffMeters =
      mA.throttlePickupRel != null && mB.throttlePickupRel != null
        ? mB.throttlePickupRel - mA.throttlePickupRel // smaller => earlier => positive favors A
        : 0;
    const apexSpeedDiff = mA.minSpeed - mB.minSpeed;
    const exitSpeedDiff = mA.exitSpeed - mB.exitSpeed;
    const timeDelta = mA.sectorTime - mB.sectorTime;
    const winner: 'A' | 'B' | 'TIE' =
      Math.abs(timeDelta) < 0.012 ? 'TIE' : timeDelta < 0 ? 'A' : 'B';

    const tagsA: string[] = [];
    const tagsB: string[] = [];
    if (brakeLaterDiffMeters > 4.5) tagsA.push('LATE BRAKER');
    else if (brakeLaterDiffMeters < -4.5) tagsB.push('LATE BRAKER');
    if (brakeLaterDiffMeters < -4.5 && exitSpeedDiff > 1.8) tagsA.push('EARLY-BRAKE / EXIT');
    if (brakeLaterDiffMeters > 4.5 && exitSpeedDiff < -1.8) tagsB.push('EARLY-BRAKE / EXIT');

    if (apexSpeedDiff > 2.2) tagsA.push('HIGHER APEX');
    else if (apexSpeedDiff < -2.2) tagsB.push('HIGHER APEX');

    if (earlyThrottleDiffMeters > 5.5) tagsA.push('EARLY THROTTLE');
    else if (earlyThrottleDiffMeters < -5.5) tagsB.push('EARLY THROTTLE');

    if (exitSpeedDiff > 2.2) tagsA.push('BETTER EXIT');
    else if (exitSpeedDiff < -2.2) tagsB.push('BETTER EXIT');

    if (mA.trailBrakeMeters - mB.trailBrakeMeters > 8) tagsA.push('TRAIL BRAKE');
    else if (mB.trailBrakeMeters - mA.trailBrakeMeters > 8) tagsB.push('TRAIL BRAKE');

    // Build crisp race-engineer insight sentence
    const parts: string[] = [];
    if (Math.abs(brakeLaterDiffMeters) > 3.5) {
      const who = brakeLaterDiffMeters > 0 ? acronymA : acronymB;
      parts.push(`${who} brakes ${Math.abs(brakeLaterDiffMeters).toFixed(0)}m later`);
    }
    if (Math.abs(apexSpeedDiff) > 1.8) {
      const who = apexSpeedDiff > 0 ? acronymA : acronymB;
      parts.push(`${who} carries +${Math.abs(apexSpeedDiff).toFixed(1)} km/h apex`);
    }
    if (Math.abs(earlyThrottleDiffMeters) > 4.5) {
      const who = earlyThrottleDiffMeters > 0 ? acronymA : acronymB;
      parts.push(`${who} hits 100% throttle ${Math.abs(earlyThrottleDiffMeters).toFixed(0)}m earlier`);
    }
    if (Math.abs(exitSpeedDiff) > 1.8) {
      const who = exitSpeedDiff > 0 ? acronymA : acronymB;
      parts.push(`${who} exits +${Math.abs(exitSpeedDiff).toFixed(1)} km/h faster`);
    }

    const winText =
      winner === 'TIE'
        ? 'Virtually dead even through this corner.'
        : `${winner === 'A' ? acronymA : acronymB} gains ${Math.abs(timeDelta).toFixed(3)}s overall here.`;

    const insight = parts.length > 0 ? `${parts.join(', ')} — ${winText}` : winText;

    return {
      number: corner.number,
      refNormDist: corner.normDist,
      refApexDistMeters: refApexDist,
      x: corner.x,
      y: corner.y,
      z: corner.z,
      startIdx,
      apexIdx,
      endIdx,
      points,
      a: mA,
      b: mB,
      brakeLaterDiffMeters,
      earlyThrottleDiffMeters,
      apexSpeedDiff,
      exitSpeedDiff,
      timeDelta,
      winner,
      maxLatOffsetMeters: maxLatOff,
      avgAbsLatOffsetMeters: absLatSum / Math.max(1, points.length),
      turnSign,
      tagsA,
      tagsB,
      insight,
    };
  });
}

/** Aggregate driving-style DNA across every corner on the lap (0..100 normalized comparison) */
export function buildLapDrivingProfile(corners: CornerAnalysis[]): LapDrivingProfile {
  if (corners.length === 0) {
    return {
      lateBraker: { a: 50, b: 50 },
      trailBraker: { a: 50, b: 50 },
      apexSpeed: { a: 50, b: 50 },
      throttlePickup: { a: 50, b: 50 },
      exitSpeed: { a: 50, b: 50 },
      cornersWonA: 0,
      cornersWonB: 0,
      cornersTied: 0,
    };
  }

  const avg = (vals: number[]) => vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
  const toPair = (diff: number, scale: number) => {
    const shift = Math.max(-38, Math.min(38, (diff / scale) * 38));
    return { a: Math.round(50 + shift), b: Math.round(50 - shift) };
  };

  return {
    lateBraker: toPair(avg(corners.map((c) => c.brakeLaterDiffMeters)), 10),
    trailBraker: toPair(avg(corners.map((c) => c.a.trailBrakeMeters - c.b.trailBrakeMeters)), 18),
    apexSpeed: toPair(avg(corners.map((c) => c.apexSpeedDiff)), 4.5),
    throttlePickup: toPair(avg(corners.map((c) => c.earlyThrottleDiffMeters)), 12),
    exitSpeed: toPair(avg(corners.map((c) => c.exitSpeedDiff)), 4.5),
    cornersWonA: corners.filter((c) => c.winner === 'A').length,
    cornersWonB: corners.filter((c) => c.winner === 'B').length,
    cornersTied: corners.filter((c) => c.winner === 'TIE').length,
  };
}
