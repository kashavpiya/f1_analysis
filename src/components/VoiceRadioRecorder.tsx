import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Mic,
  Pause,
  Play,
  Radio,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { OpenF1Driver } from '../types/f1';
import {
  deleteVoiceClip,
  playVoiceBlob,
  saveVoiceClip,
  type RadioPlaybackHandle,
  type VoiceRadioClip,
} from '../utils/voiceRadioStore';
import { formatRaceClock, hexToRgba, normalizeColor } from '../utils/f1Helpers';

interface VoiceRadioRecorderProps {
  sessionKey: number;
  drivers: OpenF1Driver[];
  clips: VoiceRadioClip[];
  onClipsChange: (clips: VoiceRadioClip[]) => void;
}

const METER_BARS = 22;
const WAVE_PREVIEW = [32, 58, 44, 82, 50, 74, 38, 92, 62, 48, 80, 42, 88, 60, 46, 70, 52, 36];

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const VoiceRadioRecorder: React.FC<VoiceRadioRecorderProps> = ({
  sessionKey,
  drivers,
  clips,
  onClipsChange,
}) => {
  const [selectedRole, setSelectedRole] = useState<string>('engineer');
  const [note, setNote] = useState('');
  const [radioFx, setRadioFx] = useState(true);

  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(METER_BARS).fill(12));
  const [error, setError] = useState<string | null>(null);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playPct, setPlayPct] = useState(0);
  const [playSec, setPlaySec] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const meterCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const timerRef = useRef(0);
  const startedAtRef = useRef(0);
  const playbackRef = useRef<RadioPlaybackHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      playbackRef.current?.stop();
      stopMeterAndStream();
      window.clearInterval(timerRef.current);
    };
  }, []);

  const stopMeterAndStream = () => {
    cancelAnimationFrame(rafRef.current);
    window.clearInterval(timerRef.current);
    if (meterCtxRef.current) {
      void meterCtxRef.current.close().catch(() => {});
      meterCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setLevels(Array(METER_BARS).fill(12));
  };

  const getRoleMeta = () => {
    if (selectedRole === 'engineer') {
      return {
        driverNumber: null,
        acronym: 'YOU',
        label: 'Pit Wall Engineer',
        teamColor: '#64d2ff',
      };
    }
    const drv = drivers.find((d) => String(d.driver_number) === selectedRole);
    if (!drv) {
      return { driverNumber: null, acronym: 'YOU', label: 'Custom Voice', teamColor: '#64d2ff' };
    }
    return {
      driverNumber: drv.driver_number,
      acronym: drv.name_acronym,
      label: `${drv.full_name} (your voice)`,
      teamColor: normalizeColor(drv.team_colour, '#64d2ff'),
    };
  };

  const persistClip = async (blob: Blob, durationSec: number) => {
    const meta = getRoleMeta();
    const clip: VoiceRadioClip = {
      id: `voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sessionKey,
      driverNumber: meta.driverNumber,
      acronym: meta.acronym,
      label: meta.label,
      note: note.trim() || 'Custom team radio test',
      teamColor: meta.teamColor,
      mimeType: blob.type || 'audio/webm',
      durationSec: Math.max(0.2, durationSec),
      createdAt: new Date().toISOString(),
      blob,
    };
    await saveVoiceClip(clip);
    onClipsChange([clip, ...clips]);
    setNote('');
  };

  const startRecording = async () => {
    setError(null);
    playbackRef.current?.stop();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording is not supported in this browser. Upload an audio file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Live input level meter
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const actx = new AudioCtx();
      meterCtxRef.current = actx;
      const analyser = actx.createAnalyser();
      analyser.fftSize = 64;
      const source = actx.createMediaStreamSource(stream);
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        analyser.getByteFrequencyData(data);
        const next: number[] = [];
        for (let i = 0; i < METER_BARS; i++) {
          const val = data[i % data.length] ?? 0;
          next.push(Math.max(10, Math.min(100, Math.round((val / 255) * 100))));
        }
        setLevels(next);
        rafRef.current = requestAnimationFrame(updateMeter);
      };
      rafRef.current = requestAnimationFrame(updateMeter);

      const mimeType = pickMimeType();
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const dur = (Date.now() - startedAtRef.current) / 1000;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        stopMeterAndStream();
        setRecording(false);
        if (blob.size > 120) {
          void persistClip(blob, dur).catch(() => setError('Could not save recording locally.'));
        }
      };

      recorderRef.current = rec;
      startedAtRef.current = Date.now();
      setRecSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecSec((Date.now() - startedAtRef.current) / 1000);
      }, 200);
      rec.start();
    } catch (err) {
      stopMeterAndStream();
      setRecording(false);
      setError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied — allow mic access or upload an audio clip.'
          : 'No microphone available — upload an audio file to test Radio FX.'
      );
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopMeterAndStream();
      setRecording(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const actx = new AudioCtx();
      const buf = await actx.decodeAudioData(await file.arrayBuffer());
      const dur = buf.duration;
      void actx.close().catch(() => {});
      await persistClip(file, dur);
    } catch {
      setError('Could not decode that audio file. Try MP3, WAV, M4A, or WebM.');
    }
  };

  const handlePlayToggle = async (clip: VoiceRadioClip) => {
    if (playingId === clip.id) {
      playbackRef.current?.stop();
      setPlayingId(null);
      setPlayPct(0);
      setPlaySec(0);
      return;
    }
    playbackRef.current?.stop();
    setError(null);
    setPlayingId(clip.id);
    setPlayPct(0);
    setPlaySec(0);
    try {
      playbackRef.current = await playVoiceBlob(
        clip.blob,
        radioFx,
        (frac, cur) => {
          setPlayPct(frac * 100);
          setPlaySec(cur);
        },
        () => {
          setPlayingId(null);
          setPlayPct(0);
          setPlaySec(0);
        }
      );
    } catch {
      setPlayingId(null);
      setError('Unable to play this clip in the current browser.');
    }
  };

  const handleDelete = async (id: string) => {
    if (playingId === id) {
      playbackRef.current?.stop();
      setPlayingId(null);
    }
    await deleteVoiceClip(id);
    onClipsChange(clips.filter((c) => c.id !== id));
  };

  const handleDownload = (clip: VoiceRadioClip) => {
    const url = URL.createObjectURL(clip.blob);
    const a = document.createElement('a');
    const ext = clip.mimeType.includes('mp4') ? 'm4a' : clip.mimeType.includes('mpeg') ? 'mp3' : clip.mimeType.includes('wav') ? 'wav' : 'webm';
    a.href = url;
    a.download = `apex-radio-${clip.acronym.toLowerCase()}.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const roleColor = getRoleMeta().teamColor;

  return (
    <div
      style={{
        padding: 14,
        borderRadius: 14,
        background: 'rgba(255,255,255,0.035)',
        border: `1px solid ${recording ? 'rgba(255,59,48,0.55)' : 'rgba(255,255,255,0.09)'}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        marginBottom: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: 9,
              display: 'grid',
              placeItems: 'center',
              background: recording ? 'rgba(255,59,48,0.2)' : 'rgba(255,255,255,0.07)',
              color: recording ? '#ff453a' : '#f5f5f7',
            }}
          >
            <Mic size={14} />
          </span>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Add your own voice</div>
            <div style={{ fontSize: 11, color: '#8e8e93', whiteSpace: 'nowrap' }}>Record &amp; test with radio FX</div>
          </div>
        </div>

        <button
          className={`pill-btn ${radioFx ? 'active' : ''}`}
          onClick={() => setRadioFx((v) => !v)}
          title="Toggle authentic F1 cockpit bandpass filter, soft compression & roger beep"
          style={{
            border: `1px solid ${radioFx ? 'rgba(100,210,255,0.45)' : 'rgba(255,255,255,0.1)'}`,
            background: radioFx ? 'rgba(100,210,255,0.14)' : 'transparent',
            color: radioFx ? '#7dd3fc' : '#a1a1aa',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <Radio size={11} />
          <span>{radioFx ? 'Radio FX on' : 'Raw voice'}</span>
        </button>
      </div>

      {/* Identity + optional note */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <select
          value={selectedRole}
          onChange={(e) => setSelectedRole(e.target.value)}
          disabled={recording}
          className="pit-select"
          style={{ padding: '7px 10px', fontSize: 12 }}
          aria-label="Voice identity"
        >
          <option value="engineer" style={{ background: '#141418' }}>YOU · Engineer</option>
          {drivers.map((d) => (
            <option key={d.driver_number} value={String(d.driver_number)} style={{ background: '#141418' }}>
              {d.name_acronym} #{d.driver_number} — {d.last_name}
            </option>
          ))}
        </select>

        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={recording}
          placeholder="Callout note (e.g. Box this lap)"
          style={{
            background: '#101014',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 10,
            color: '#f5f5f7',
            padding: '7px 10px',
            fontSize: 12,
            outline: 'none',
            width: '100%',
          }}
        />
      </div>

      {/* Live level meter + Record / Upload controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          onClick={recording ? stopRecording : startRecording}
          className="icon-btn"
          style={{
            background: recording ? '#ff3b30' : '#f5f5f7',
            borderColor: recording ? '#ff3b30' : '#f5f5f7',
            color: recording ? '#fff' : '#09090b',
            fontWeight: 600,
            padding: '6px 12px',
          }}
        >
          {recording ? <Square size={11} fill="currentColor" /> : <Mic size={12} />}
          <span>{recording ? `Stop ${fmtSec(recSec)}` : 'Record'}</span>
        </button>

        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            height: 28,
            padding: '0 8px',
            borderRadius: 999,
            background: '#0c0c10',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          {levels.map((lv, i) => (
            <div
              key={i}
              style={{
                flex: 1,
                height: `${lv}%`,
                borderRadius: 2,
                background: recording ? '#ff453a' : hexToRgba(roleColor, 0.35),
                transition: 'height 70ms ease',
              }}
            />
          ))}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          onChange={handleFileUpload}
          style={{ display: 'none' }}
        />
        <button
          className="icon-btn"
          onClick={() => fileInputRef.current?.click()}
          title="Upload an existing audio file to test with F1 Radio FX"
          style={{ padding: 7 }}
          aria-label="Upload audio clip"
        >
          <Upload size={13} />
        </button>
      </div>

      {error && (
        <div style={{ fontSize: 11.5, color: '#ff9f99', lineHeight: 1.35 }}>
          {error}
        </div>
      )}

      {/* Saved local voice recordings */}
      {clips.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.07)' }}>
          <div style={{ fontSize: 10.5, color: '#8e8e93', display: 'flex', justifyContent: 'space-between' }}>
            <span>Your saved voice clips (stored locally)</span>
            <span>{clips.length}</span>
          </div>
          {clips.map((clip) => {
            const isPlaying = playingId === clip.id;
            return (
              <div
                key={clip.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: hexToRgba(clip.teamColor, isPlaying ? 0.14 : 0.07),
                  border: `1px solid ${hexToRgba(clip.teamColor, isPlaying ? 0.55 : 0.25)}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <span style={{ color: clip.teamColor, marginRight: 5 }}>{clip.acronym}</span>
                    <span style={{ fontWeight: 400, color: '#d4d4d8' }}>{clip.note}</span>
                  </span>
                  <span className="mono" style={{ fontSize: 10, color: '#8e8e93', flexShrink: 0 }}>
                    {formatRaceClock(clip.createdAt)}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <button
                    onClick={() => void handlePlayToggle(clip)}
                    aria-label={isPlaying ? 'Pause clip' : 'Play clip'}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      border: 'none',
                      background: isPlaying ? clip.teamColor : 'rgba(255,255,255,0.12)',
                      color: '#fff',
                      display: 'grid',
                      placeItems: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {isPlaying ? <Pause size={11} fill="#fff" /> : <Play size={11} fill="#fff" style={{ marginLeft: 1 }} />}
                  </button>

                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 2, height: 18 }}>
                    {WAVE_PREVIEW.map((h, i) => {
                      const barPct = ((i + 0.5) / WAVE_PREVIEW.length) * 100;
                      const lit = isPlaying && barPct <= playPct;
                      return (
                        <div
                          key={i}
                          style={{
                            flex: 1,
                            height: `${h}%`,
                            borderRadius: 2,
                            background: lit ? clip.teamColor : 'rgba(255,255,255,0.15)',
                          }}
                        />
                      );
                    })}
                  </div>

                  <span className="mono" style={{ fontSize: 9.5, color: '#a1a1aa', minWidth: 32, textAlign: 'right' }}>
                    {fmtSec(isPlaying ? playSec : clip.durationSec)}
                  </span>

                  <button
                    onClick={() => handleDownload(clip)}
                    title="Download clip"
                    aria-label="Download clip"
                    style={{ background: 'transparent', border: 'none', color: '#a1a1aa', cursor: 'pointer', padding: 2 }}
                  >
                    <Download size={12} />
                  </button>
                  <button
                    onClick={() => void handleDelete(clip.id)}
                    title="Delete clip"
                    aria-label="Delete clip"
                    style={{ background: 'transparent', border: 'none', color: '#a1a1aa', cursor: 'pointer', padding: 2 }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
