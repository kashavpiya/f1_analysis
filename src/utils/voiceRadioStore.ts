export interface VoiceRadioClip {
  id: string;
  sessionKey: number;
  driverNumber: number | null;
  acronym: string;
  label: string;
  note: string;
  teamColor: string;
  mimeType: string;
  durationSec: number;
  createdAt: string;
  blob: Blob;
}

const DB_NAME = 'apex_voice_radio_v1';
const STORE = 'clips';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: 'id' });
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

export async function listVoiceClips(): Promise<VoiceRadioClip[]> {
  const db = await openDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => {
        const items = (req.result as VoiceRadioClip[]) ?? [];
        items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveVoiceClip(clip: VoiceRadioClip): Promise<void> {
  const db = await openDB();
  if (!db) return;
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(clip);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    } catch (err) {
      reject(err);
    }
  });
}

export async function deleteVoiceClip(id: string): Promise<void> {
  const db = await openDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function makeSoftClipCurve(amount = 8): Float32Array<ArrayBuffer> {
  const samples = 256;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
  }
  return curve;
}

function playBeep(ctx: AudioContext, dest: AudioNode, at: number, freq: number, dur = 0.065) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(0.08, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(at);
  osc.stop(at + dur + 0.01);
}

export interface RadioPlaybackHandle {
  stop: () => void;
}

/**
 * Plays a recorded Blob either raw OR through an authentic F1 pit-wall radio chain:
 *  - High-pass (340 Hz) + low-pass (3100 Hz) cockpit bandpass
 *  - Mild soft-clipping overdrive for headset punch
 *  - Subtle filtered cockpit radio static bed
 *  - Start/end F1 roger chirp tones
 */
export async function playVoiceBlob(
  blob: Blob,
  radioFx: boolean,
  onProgress: (frac: number, currentSec: number, totalSec: number) => void,
  onDone: () => void
): Promise<RadioPlaybackHandle> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const arrayBuf = await blob.arrayBuffer();
  const audioBuf = await ctx.decodeAudioData(arrayBuf);
  const totalSec = audioBuf.duration;

  let stopped = false;
  let raf = 0;

  const src = ctx.createBufferSource();
  src.buffer = audioBuf;

  let noiseSrc: AudioBufferSourceNode | null = null;
  const startAt = ctx.currentTime + (radioFx ? 0.09 : 0.01);

  if (radioFx) {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 340;
    hp.Q.value = 0.85;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3100;
    lp.Q.value = 1.25;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(7.5);
    shaper.oversample = '2x';

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 5.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.09;

    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 1.35;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(shaper);
    shaper.connect(comp);
    comp.connect(voiceGain);
    voiceGain.connect(ctx.destination);

    // Subtle radio static bed
    const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * (totalSec + 0.16)));
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) ch[i] = (Math.random() * 2 - 1) * 0.018;

    noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const noiseBp = ctx.createBiquadFilter();
    noiseBp.type = 'bandpass';
    noiseBp.frequency.value = 1600;
    noiseBp.Q.value = 0.9;
    noiseSrc.connect(noiseBp);
    noiseBp.connect(ctx.destination);
    noiseSrc.start(ctx.currentTime);
    noiseSrc.stop(startAt + totalSec + 0.08);

    // Iconic pit-wall chirp open & close
    playBeep(ctx, ctx.destination, ctx.currentTime + 0.01, 1480, 0.055);
    playBeep(ctx, ctx.destination, startAt + totalSec + 0.01, 1080, 0.065);
  } else {
    src.connect(ctx.destination);
  }

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    try {
      src.stop();
    } catch {
      // already stopped
    }
    try {
      noiseSrc?.stop();
    } catch {
      // already stopped
    }
    void ctx.close().catch(() => {});
    onDone();
  };

  src.onended = () => {
    window.setTimeout(cleanup, radioFx ? 110 : 0);
  };

  src.start(startAt);

  const tick = () => {
    if (stopped) return;
    const elapsed = Math.max(0, Math.min(totalSec, ctx.currentTime - startAt));
    onProgress(totalSec > 0 ? elapsed / totalSec : 0, elapsed, totalSec);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return { stop: cleanup };
}
