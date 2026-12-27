# Apex — Formula 1 Telemetry Studio

A fast, modern Formula 1 telemetry, corner analysis, strategy, and race replay studio powered by the live [OpenF1 API](https://openf1.org/) (2023–2026 Race, Sprint, and Qualifying sessions).

> Complete rebuild of the legacy CRA/Chart.js 3-bar comparison app into a code-split **Vite + TypeScript + React 18** studio with an obsidian frosted-glass interface, lazy route loading, persistent IndexedDB caching, and animated Canvas/SVG car graphics.

## Workspaces

- **Overview (`#/`)** — Minimal race hero, circuit outline preview, podium chips, weather, and quick-launch Bento grid.
- **Telemetry Battle (`#/battle`)** — Live 60fps dual-car replay (isolated inside `BattleView.tsx` so the shell never re-renders during playback), 3D GPS elevation track map, animated top-down SVG F1 car X-Ray rigs (steering, brake heat glow, DRS flap, sparks, 15-LED shift lights, G-force circle, drag-race gap strip), synchronized Speed/Delta/Throttle/Brake/Gear traces, 24 mini-sectors, and optional Web Audio V6 engine synth (`Mute`/`SFX`).
- **Corner Lab (`#/corners`)** — Zoomed auto-rotated racing-line canvas with apex kerbs, braking/apex/100%-throttle callout pins, `Lines` vs `Brake/Thr` and `Δ ×2.5` offset modes, slow-motion F1 car playback, driving-style tags, 5 corner traces, lap-wide Driving Style DNA bars, and clickable `T1..Tn` cheat sheet.
- **Race Replay (`#/replay`)** — Full-grid 20-car animation driven by real OpenF1 lap timestamps, pit stops, overtakes, and Safety Car / VSC / Red Flag alerts with a clickable live timing tower.
- **Strategy & Tyres (`#/strategy`)** — Compound stint Gantt matrix, clean-lap pace degradation curves, inverted pit stop leaderboard, position evolution chart, full-field median clean-lap pace box plot, and physics-seeded **Pit Strategy & Undercut Simulator** with optimal stop solver.
- **Compare (`#/compare`)** — Driver headshots, best/theoretical laps, consistency `σ`, speed traps (`I1`, `I2`, `ST`), official purple/green/yellow mini-sectors, outlier-capped lap-by-lap delta bars, and weather evolution.
- **Race Control (`#/control`)** — Searchable flags, incidents, overtakes, and real Formula 1 MP3 team radio clips in a custom dark waveform audio player.

## Performance Highlights

- **Initial app JS (gzip)**: `14.22 kB` (`+43.23 kB` vendor chunk)
- **Initial snapshot payload (gzip)**: `4.7 kB` (`public/data/austria2024/core.json`)
- **Route-level code splitting**: 7 lazy JS chunks loaded on demand via hash routing
- **Route-lazy OpenF1 data + IndexedDB cache + parallel `Promise.all` fetching**
- **Lightweight AVIF driver headshots** (`loading="lazy" decoding="async"`)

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

## Shortcuts

- `⌘K` / `Ctrl+K` — Open Quick Command Palette
- `Space` — Play / Pause telemetry playback
- `←` / `→` — Step telemetry cursor backward / forward
