export interface OpenF1Session {
  session_key: number;
  meeting_key: number;
  session_type: string;
  session_name: string;
  date_start: string;
  date_end: string;
  circuit_key: number;
  circuit_short_name: string;
  country_key: number;
  country_code: string;
  country_name: string;
  location: string;
  gmt_offset: string;
  year: number;
  is_cancelled?: boolean;
}

export interface OpenF1Driver {
  session_key: number;
  meeting_key: number;
  driver_number: number;
  broadcast_name: string;
  full_name: string;
  name_acronym: string;
  team_name: string;
  team_colour: string | null;
  first_name: string;
  last_name: string;
  headshot_url: string | null;
  country_code: string | null;
}

export interface OpenF1Result {
  position: number | null;
  driver_number: number;
  number_of_laps: number | null;
  points: number | null;
  dnf: boolean;
  dns: boolean;
  dsq: boolean;
  duration: number | number[] | null;
  gap_to_leader: number | string | (number | string)[] | null;
}

export interface OpenF1Lap {
  meeting_key: number;
  session_key: number;
  driver_number: number;
  lap_number: number;
  date_start: string | null;
  duration_sector_1: number | null;
  duration_sector_2: number | null;
  duration_sector_3: number | null;
  i1_speed: number | null;
  i2_speed: number | null;
  st_speed: number | null;
  is_pit_out_lap: boolean;
  lap_duration: number | null;
  segments_sector_1: (number | null)[];
  segments_sector_2: (number | null)[];
  segments_sector_3: (number | null)[];
}

export interface OpenF1Stint {
  driver_number: number;
  stint_number: number;
  lap_start: number;
  lap_end: number;
  compound: string | null;
  tyre_age_at_start: number;
}

export interface OpenF1Pit {
  date: string;
  driver_number: number;
  lap_number: number;
  lane_duration?: number | null;
  stop_duration?: number | null;
  pit_duration?: number | null;
}

export interface OpenF1Weather {
  date: string;
  air_temperature: number;
  track_temperature: number;
  humidity: number;
  pressure: number;
  rainfall: number;
  wind_direction: number;
  wind_speed: number;
}

export interface OpenF1RaceControl {
  date: string;
  driver_number: number | null;
  lap_number: number | null;
  category: string;
  flag: string | null;
  scope: string | null;
  sector: number | null;
  message: string;
}

export interface OpenF1Overtake {
  date: string;
  overtaking_driver_number: number;
  overtaken_driver_number: number;
  position: number;
}

export interface OpenF1Position {
  date: string;
  driver_number: number;
  position: number;
}

export interface OpenF1TeamRadio {
  date: string;
  driver_number: number;
  recording_url: string;
}

export interface SlimCarData {
  t: string;
  s: number; // speed km/h
  th: number; // throttle 0-100
  b: number; // brake 0-100
  g: number; // gear 0-8
  r: number; // rpm
  d: number | null; // drs (0-14, >=10 active, null on 2026)
}

export interface SlimLocation {
  t: string;
  x: number;
  y: number;
  z: number;
}

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
}

export interface DriverLapTelemetry {
  carData: SlimCarData[];
  location: SlimLocation[];
}

export interface SessionBundle {
  session: OpenF1Session;
  drivers: OpenF1Driver[];
  results: OpenF1Result[];
  laps: OpenF1Lap[];
  stints: OpenF1Stint[];
  pit: OpenF1Pit[];
  weather: OpenF1Weather[];
  raceControl: OpenF1RaceControl[];
  overtakes: OpenF1Overtake[];
  positions: OpenF1Position[];
  teamRadio: OpenF1TeamRadio[];
  telemetry: Record<string, DriverLapTelemetry>;
  trackOutline: TrackPoint[];
  isSnapshot?: boolean;
}

export interface TelemetrySample {
  idx: number;
  normDist: number; // 0..1
  distMeters: number;
  elapsed: number; // seconds from lap start
  speed: number;
  throttle: number;
  brake: number; // normalized 0..100
  gear: number;
  rpm: number;
  drs: number | null;
  drsActive: boolean;
  x: number;
  y: number;
  z: number;
  heading: number; // radians
  steerAngle: number; // -1..1 derived from curvature
  latG: number; // lateral G estimate
  lonG: number; // longitudinal G estimate
}

export interface AlignedTelemetry {
  samplesA: TelemetrySample[];
  samplesB: TelemetrySample[];
  /** delta[i] = timeA - timeB at normDist i (negative => A ahead/faster) */
  delta: number[];
  /** trackLengthMeters estimate from GPS */
  trackLength: number;
  lapDurationA: number;
  lapDurationB: number;
  maxSpeed: number;
  hasDrsData: boolean;
  miniSectors: {
    startNorm: number;
    endNorm: number;
    winner: 'A' | 'B' | 'TIE';
    deltaSec: number;
  }[];
  corners: {
    normDist: number;
    x: number;
    y: number;
    z: number;
    number: number;
    minSpeed: number;
  }[];
}

export type AppTab = 'battle' | 'corners' | 'replay' | 'strategy' | 'h2h' | 'control';
export type TrackColorMode = 'dominance' | 'speed' | 'braking' | 'elevation';
