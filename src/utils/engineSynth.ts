/**
 * Lightweight Web Audio F1 V6 Turbo-Hybrid telemetry synthesizer.
 * Driven strictly by real OpenF1 `rpm`, `throttle`, `brake`, and `gear` samples.
 * Stays muted until the user explicitly toggles AUDIO ON (browser autoplay safe).
 */
export class F1EngineSynth {
  private ctx: AudioContext | null = null;
  private oscMain: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscTurbo: OscillatorNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private turboGain: GainNode | null = null;
  private lastGear = 0;
  public enabled = false;

  public start() {
    if (this.enabled) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1200;
      filter.Q.value = 4.5;

      const master = ctx.createGain();
      master.gain.value = 0.0;

      const oscMain = ctx.createOscillator();
      oscMain.type = 'sawtooth';
      oscMain.frequency.value = 260;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.value = 130;

      const oscTurbo = ctx.createOscillator();
      oscTurbo.type = 'sine';
      oscTurbo.frequency.value = 1800;

      const turboGain = ctx.createGain();
      turboGain.gain.value = 0.0;

      oscMain.connect(filter);
      oscSub.connect(filter);
      filter.connect(master);
      oscTurbo.connect(turboGain);
      turboGain.connect(master);
      master.connect(ctx.destination);

      oscMain.start();
      oscSub.start();
      oscTurbo.start();

      this.oscMain = oscMain;
      this.oscSub = oscSub;
      this.oscTurbo = oscTurbo;
      this.filter = filter;
      this.masterGain = master;
      this.turboGain = turboGain;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.enabled = true;
  }

  public stop() {
    this.enabled = false;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  public update(rpm: number, throttle: number, brake: number, gear: number, active: boolean) {
    if (!this.enabled || !this.ctx || !this.oscMain || !this.oscSub || !this.oscTurbo || !this.filter || !this.masterGain || !this.turboGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || rpm < 500) {
      this.masterGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    // 1.6L V6 firing frequency = RPM / 60 * 3
    const baseFreq = Math.max(85, Math.min(720, (rpm / 60) * 3.0));
    const thrNorm = Math.max(0, Math.min(1, throttle / 100));
    const brkNorm = Math.max(0, Math.min(1, brake / 100));

    // Brief gearshift blip/cut for realism
    if (gear !== this.lastGear && this.lastGear > 0 && gear > 0) {
      this.masterGain.gain.setValueAtTime(0.025, now);
      this.masterGain.gain.linearRampToValueAtTime(0.075 + thrNorm * 0.05, now + 0.055);
    }
    this.lastGear = gear;

    this.oscMain.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
    this.oscTurbo.frequency.setTargetAtTime(1100 + (rpm / 13000) * 1900, now, 0.05);

    this.filter.frequency.setTargetAtTime(480 + thrNorm * 1950 + brkNorm * 220, now, 0.04);
    const vol = 0.03 + thrNorm * 0.065 + (brkNorm > 0.2 ? 0.015 : 0);
    this.masterGain.gain.setTargetAtTime(vol, now, 0.04);
    this.turboGain.gain.setTargetAtTime(thrNorm * 0.018, now, 0.06);
  }

  public dispose() {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
