import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { AlignedTelemetry, OpenF1Driver, TrackColorMode } from '../types/f1';
import { TrackMapCanvas } from './TrackMapCanvas';
import { CarXRayHUD } from './CarXRayHUD';
import { TelemetryCharts } from './TelemetryCharts';
import { F1EngineSynth } from '../utils/engineSynth';

interface BattleViewProps {
  aligned: AlignedTelemetry;
  driverA: OpenF1Driver;
  driverB: OpenF1Driver;
  colorA: string;
  colorB: string;
  circuitName: string;
  selectedLap: number;
  compA: { compound: string; age: number };
  compB: { compound: string; age: number };
  onInspectCorner: (cornerNum: number) => void;
}

/**
 * Owns the 60fps playback loop locally so the app shell, sidebar, topbar,
 * and driver selectors re-render ZERO times during telemetry animation.
 */
export const BattleView: React.FC<BattleViewProps> = ({
  aligned,
  driverA,
  driverB,
  colorA,
  colorB,
  circuitName,
  selectedLap,
  compA,
  compB,
  onInspectCorner,
}) => {
  const [cursorIdx, setCursorIdx] = useState(42);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playSpeed, setPlaySpeed] = useState(1);
  const [colorMode, setColorMode] = useState<TrackColorMode>('dominance');
  const [audioOn, setAudioOn] = useState(false);

  const floatRef = useRef(42);
  const synthRef = useRef<F1EngineSynth | null>(null);

  useEffect(() => {
    floatRef.current = 0;
    setCursorIdx(0);
  }, [aligned]);

  useEffect(() => {
    if (!isPlaying) return;
    const n = aligned.samplesA.length;
    const lapDur = Math.max(40, aligned.lapDurationA);
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      let next = floatRef.current + ((dt * playSpeed) / lapDur) * (n - 1) * 2.2;
      if (next >= n - 1) next = 0;
      floatRef.current = next;
      setCursorIdx(Math.round(next));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [aligned, isPlaying, playSpeed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') {
        setIsPlaying(false);
        setCursorIdx((i) => {
          const next = Math.min(aligned.samplesA.length - 1, i + 4);
          floatRef.current = next;
          return next;
        });
      } else if (e.code === 'ArrowLeft') {
        setIsPlaying(false);
        setCursorIdx((i) => {
          const next = Math.max(0, i - 4);
          floatRef.current = next;
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aligned.samplesA.length]);

  useEffect(() => {
    return () => {
      synthRef.current?.dispose();
    };
  }, []);

  const idx = Math.min(aligned.samplesA.length - 1, Math.max(0, cursorIdx));
  const sampleA = aligned.samplesA[idx];
  const sampleB = aligned.samplesB[idx];
  const curDelta = aligned.delta[idx] ?? 0;

  useEffect(() => {
    if (!synthRef.current) return;
    synthRef.current.update(
      sampleA.rpm,
      sampleA.throttle,
      sampleA.brake,
      sampleA.gear,
      audioOn && isPlaying
    );
  }, [audioOn, isPlaying, sampleA]);

  const handleSeek = (next: number) => {
    floatRef.current = next;
    setCursorIdx(next);
  };

  const toggleAudio = () => {
    if (!synthRef.current) synthRef.current = new F1EngineSynth();
    if (audioOn) {
      synthRef.current.stop();
      setAudioOn(false);
    } else {
      synthRef.current.start();
      setAudioOn(true);
    }
  };

  return (
    <div className="view-enter" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="battle-grid">
        <div>
          <TrackMapCanvas
            aligned={aligned}
            driverA={driverA}
            driverB={driverB}
            colorA={colorA}
            colorB={colorB}
            cursorIdx={idx}
            onSeekIdx={handleSeek}
            colorMode={colorMode}
            onColorModeChange={setColorMode}
            circuitName={circuitName}
            onInspectCorner={onInspectCorner}
          />
          <div className="playback-bar">
            <button className="icon-btn primary" onClick={() => setIsPlaying((p) => !p)} title="Space toggles play/pause">
              {isPlaying ? <Pause size={13} /> : <Play size={13} />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button className="icon-btn" onClick={() => handleSeek(0)} title="Restart lap" style={{ padding: 7 }}>
              <RotateCcw size={13} />
            </button>
            <input
              type="range"
              className="scrubber-range"
              min={0}
              max={aligned.samplesA.length - 1}
              value={idx}
              onChange={(e) => handleSeek(Number(e.target.value))}
            />
            <div className="pill-group">
              {[0.5, 1, 2, 4].map((sp) => (
                <button key={sp} className={`pill-btn ${playSpeed === sp ? 'active' : ''}`} onClick={() => setPlaySpeed(sp)}>
                  {sp}x
                </button>
              ))}
            </div>
            <button
              className={`icon-btn ${audioOn ? 'active' : ''}`}
              onClick={toggleAudio}
              title={`Toggle live F1 V6 engine synth (${driverA.name_acronym})`}
              style={{ padding: '6px 10px' }}
            >
              {audioOn ? <Volume2 size={13} color="#30d158" /> : <VolumeX size={13} />}
              <span>{audioOn ? 'SFX' : 'Mute'}</span>
            </button>
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', minWidth: 46, textAlign: 'right' }}>
              {sampleA.elapsed.toFixed(1)}s
            </span>
          </div>
        </div>

        <div className="panel" style={{ padding: 16 }}>
          <div className="panel-header" style={{ marginBottom: 12 }}>
            <div>
              <div className="panel-title">Live car telemetry</div>
              <div className="panel-sub">
                Steering, brake heat, {aligned.hasDrsData ? 'DRS' : 'active aero'}, G-force &amp; gap
              </div>
            </div>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Lap {selectedLap}
            </span>
          </div>
          <CarXRayHUD
            driverA={driverA}
            driverB={driverB}
            colorA={colorA}
            colorB={colorB}
            sampleA={sampleA}
            sampleB={sampleB}
            deltaSec={curDelta}
            compoundA={compA.compound}
            compoundB={compB.compound}
            ageA={compA.age}
            ageB={compB.age}
            hasDrsData={aligned.hasDrsData}
          />
        </div>
      </div>

      <TelemetryCharts
        aligned={aligned}
        driverA={driverA}
        driverB={driverB}
        colorA={colorA}
        colorB={colorB}
        cursorIdx={idx}
        onSeekIdx={handleSeek}
      />
    </div>
  );
};

export default BattleView;
