import type { VehicleType } from '../game/types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private paused = false;
  private sirenPhase = 0;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    this.syncMasterGain();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncMasterGain();
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted || this.paused ? 0 : 0.32;
      this.masterGain.connect(this.ctx.destination);
      this.createNoiseBuffer();
      this.setupContinuousLoops();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.syncMasterGain();
  }

  private syncMasterGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const target = this.muted || this.paused ? 0 : 0.32;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr * 0.6, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private setupContinuousLoops(): void {
    if (!this.ctx || !this.masterGain) return;

    // Continuous vehicle engine synth
    const engFilter = this.ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 260;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 65;

    this.engineSubOsc = this.ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 32.5;

    this.engineOsc.connect(engFilter);
    this.engineSubOsc.connect(engFilter);
    engFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc.start();
    this.engineSubOsc.start();

    // Continuous two-tone police siren
    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 660;
    this.sirenOsc.connect(this.sirenGain);
    this.sirenGain.connect(this.masterGain);
    this.sirenOsc.start();
  }

  updateContinuous(
    dt: number,
    inVehicle: boolean,
    vehicleType: VehicleType | null,
    speed: number,
    isDrifting: boolean,
    wantedStars: number,
    nearestPoliceDist: number,
    timeScale: number,
  ): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc || !this.sirenGain || !this.sirenOsc) {
      return;
    }
    const now = this.ctx.currentTime;

    if (inVehicle && vehicleType) {
      const baseHz =
        vehicleType === 'motorbike'
          ? 110
          : vehicleType === 'sports'
            ? 84
            : vehicleType === 'truck' || vehicleType === 'armored_van'
              ? 48
              : 66;
      const pitchScale = timeScale < 0.7 ? 0.68 : 1.0;
      const freq = (baseHz + Math.min(speed, 45) * 3.8) * pitchScale;
      this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
      this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.16 + Math.min(speed / 60, 0.14), now, 0.06);

      if (isDrifting && speed > 7 && Math.random() < 0.25) {
        this.playDriftScreech();
      }
    } else {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
    }

    if (wantedStars > 0 && nearestPoliceDist < 120) {
      this.sirenPhase += dt * (wantedStars >= 3 ? 4.4 : 3.2);
      const wail = 640 + Math.sin(this.sirenPhase) * 240;
      const proximity = Math.max(0, 1 - nearestPoliceDist / 120);
      this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
      this.sirenGain.gain.setTargetAtTime(proximity * 0.11, now, 0.08);
    } else {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.1);
    }
  }

  private playDriftScreech(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1750 + Math.random() * 350;
    bp.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.13);
  }

  playSfx(
    sfx:
      | 'pistol'
      | 'smg'
      | 'reload'
      | 'impact'
      | 'ability'
      | 'ui'
      | 'cash'
      | 'mission_win'
      | 'mission_fail'
      | 'door'
      | 'alarm'
      | 'checkpoint',
  ): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.92 + Math.random() * 0.16;

    switch (sfx) {
      case 'pistol':
      case 'smg': {
        if (this.noiseBuffer) {
          const src = this.ctx.createBufferSource();
          src.buffer = this.noiseBuffer;
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'bandpass';
          filter.frequency.value = (sfx === 'pistol' ? 920 : 1350) * pitchJitter;
          const gain = this.ctx.createGain();
          const dur = sfx === 'pistol' ? 0.14 : 0.085;
          gain.gain.setValueAtTime(sfx === 'pistol' ? 0.42 : 0.28, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
          src.connect(filter);
          filter.connect(gain);
          gain.connect(this.masterGain);
          src.start(now);
          src.stop(now + dur + 0.01);
        }
        const punch = this.ctx.createOscillator();
        const pg = this.ctx.createGain();
        punch.type = 'triangle';
        punch.frequency.setValueAtTime((sfx === 'pistol' ? 210 : 280) * pitchJitter, now);
        punch.frequency.exponentialRampToValueAtTime(55, now + 0.08);
        pg.gain.setValueAtTime(0.35, now);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        punch.connect(pg);
        pg.connect(this.masterGain);
        punch.start(now);
        punch.stop(now + 0.1);
        break;
      }
      case 'reload': {
        this.tone(420, 320, 0.07, 'square', 0.12, 0);
        this.tone(620, 760, 0.08, 'triangle', 0.15, 0.14);
        break;
      }
      case 'impact': {
        this.tone(135 * pitchJitter, 42, 0.16, 'sawtooth', 0.3, 0);
        break;
      }
      case 'ability': {
        this.tone(320, 880, 0.28, 'sine', 0.24, 0);
        this.tone(480, 1120, 0.32, 'triangle', 0.18, 0.06);
        break;
      }
      case 'ui': {
        this.tone(580, 740, 0.06, 'sine', 0.12, 0);
        break;
      }
      case 'cash': {
        this.tone(740, 880, 0.09, 'triangle', 0.18, 0);
        this.tone(988, 1318, 0.16, 'triangle', 0.2, 0.08);
        break;
      }
      case 'checkpoint': {
        this.tone(523, 784, 0.12, 'triangle', 0.18, 0);
        break;
      }
      case 'door': {
        this.tone(190, 95, 0.09, 'triangle', 0.2, 0);
        break;
      }
      case 'alarm': {
        this.tone(880, 620, 0.18, 'sawtooth', 0.18, 0);
        this.tone(880, 620, 0.18, 'sawtooth', 0.18, 0.22);
        break;
      }
      case 'mission_win': {
        this.tone(523, 523, 0.14, 'triangle', 0.22, 0);
        this.tone(659, 659, 0.14, 'triangle', 0.22, 0.13);
        this.tone(784, 1046, 0.32, 'triangle', 0.24, 0.26);
        break;
      }
      case 'mission_fail': {
        this.tone(330, 260, 0.2, 'sawtooth', 0.2, 0);
        this.tone(240, 155, 0.35, 'sawtooth', 0.22, 0.2);
        break;
      }
    }
  }

  private tone(
    startHz: number,
    endHz: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay: number,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startHz, now);
    if (endHz !== startHz) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
