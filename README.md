# APEXWALL — Formula 1 Telemetry & Race Engineering Studio

A broadcast-grade Formula 1 telemetry, strategy, and race replay studio powered by the live [OpenF1 API](https://openf1.org/) (2023–2026 Race, Sprint, and Qualifying sessions).

> Replaces the legacy 2024 React/Chart.js 3-bar sector comparison app with a real-time **Vite + TypeScript + React 18** pit-wall dashboard featuring animated top-down F1 car X-Ray rigs, 3D GPS elevation track maps, full 20-car race replay, strategy Gantt charts, and real team radio playback.

## Highlights

- **Live Twin F1 Car X-Ray Rig (`F1CarGraphic` + `CarXRayHUD`)**
  - Precision multi-layer top-down vector F1 car driven live by OpenF1 `car_data` & GPS curvature
  - Dynamic **front-wheel steering deflection**, **molten brake-disc heat glow**, **animated DRS rear wing flap + cyan airflow vortices**, **exhaust power plume**, **underfloor sparks**, **15-LED shift light bar**, **real-time G-Force traction circle**, **tyre compound rings**, and a **drag-race relative gap visualizer** (seconds, meters & car lengths)
- **3D GPS Track Map & Live Dual-Car Replay (`TrackMapCanvas`)**
  - True OpenF1 `(x, y, z)` circuit coordinates with toggleable **3D elevation extrusion** and **Follow Battle Camera**
  - Color modes: **Battle Dominance**, **Speed Heatmap**, **Braking / Full-Throttle Zones**, and **Elevation**
  - Click anywhere on the track (or corner jump chips `T1..T8`) to scrub both F1 cars to that exact point
- **Synchronized Multi-Channel Telemetry (`TelemetryCharts`)**
  - Interactive Speed, Time Delta, Throttle, Brake, and Gear traces + clickable **24 Mini-Sector Battle Strip** with shared crosshair scrubbing
- **Full 20-Car Race Replay (`RaceReplayView`)**
  - Entire Grand Prix animated across the real GPS circuit from real OpenF1 lap timestamps, pit stops, stints, overtakes, and Safety Car / VSC / Red Flag alerts + live FIA timing tower
- **Strategy & Tyres (`StrategyView`)**
  - Compound stint Gantt matrix, clean-lap pace degradation curves, pit stop leaderboard, and lap-by-lap position evolution chart
- **Head-to-Head & Sectors (`HeadToHeadView`)**
  - Upgraded sector/mini-sector matrix with official purple/green/yellow coding, theoretical best laps, speed traps (`I1`, `I2`, `ST`), consistency `σ`, clickable lap-by-lap delta bars, and weather evolution
- **Race Control & Team Radio (`RaceControlView`)**
  - Searchable feed of flags, incidents, overtakes, and **playable real Formula 1 team radio MP3 clips**
- **Instant First Paint + Live 2023–2026 Switching**
  - Ships with a real bundled snapshot of the **2024 Austrian Grand Prix** (including **VER vs NOR Lap 64 Clash**, Lap 63, Lap 55, Lap 10, and **RUS vs PIA Lap 68**), plus live switching to any 2023–2026 Race, Sprint, or Qualifying session directly via OpenF1 with rate-limit queueing and in-memory caching.

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

Build for production:

```bash
npm run build
npm run preview
```

## Keyboard Shortcuts (Telemetry Battle)

- `Space` — Play / Pause replay
- `←` / `→` — Step telemetry cursor backward / forward
