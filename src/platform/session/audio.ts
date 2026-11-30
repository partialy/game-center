import type { SoundEventKind } from '../games/contracts';

/**
 * 轻量级程序化 Web Audio 音效合成器：无需外部音频文件，
 * 支持静音开关及 ±8% 音高微调，在无音频设备或无头环境中安全降级。
 */
const AUDIO_STORAGE_KEY = 'local_arena_audio_v1';

class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 100;

  constructor() {
    this.loadPreferences();
  }

  private loadPreferences(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage?.getItem(AUDIO_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { muted?: unknown; volume?: unknown };
      if (typeof parsed.muted === 'boolean') this.muted = parsed.muted;
      if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
        this.volume = Math.max(0, Math.min(100, Math.round(parsed.volume)));
      }
    } catch {
      // 忽略无存储权限环境
    }
  }

  private savePreferences(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage?.setItem(
        AUDIO_STORAGE_KEY,
        JSON.stringify({ muted: this.muted, volume: this.volume })
      );
    } catch {
      // 忽略配额或隐私限制
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.savePreferences();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.savePreferences();
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(next: number): number {
    const clamped = Number.isFinite(next) ? Math.max(0, Math.min(100, Math.round(next))) : 100;
    this.volume = clamped;
    this.savePreferences();
    return this.volume;
  }

  resetDefaults(): void {
    this.muted = false;
    this.volume = 100;
    this.savePreferences();
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || this.volume <= 0 || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  play(kind: SoundEventKind): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const pitchJitter = 0.92 + Math.random() * 0.16;

    switch (kind) {
      case 'fire_normal':
        this.tone(ctx, now, 'triangle', 260 * pitchJitter, 110 * pitchJitter, 0.085, 0.13);
        break;
      case 'fire_shotgun':
        this.tone(ctx, now, 'sawtooth', 220 * pitchJitter, 70, 0.14, 0.16);
        this.noiseBurst(ctx, now, 0.1, 0.12);
        break;
      case 'fire_laser':
        this.tone(ctx, now, 'sine', 960 * pitchJitter, 340, 0.18, 0.14);
        this.tone(ctx, now, 'triangle', 1420 * pitchJitter, 580, 0.14, 0.07);
        break;
      case 'fire_homing':
        this.tone(ctx, now, 'sawtooth', 320, 620, 0.16, 0.1);
        break;
      case 'fire_frag':
        this.tone(ctx, now, 'square', 200 * pitchJitter, 95, 0.13, 0.11);
        break;
      case 'place_mine':
        this.tone(ctx, now, 'sine', 420, 260, 0.09, 0.12);
        break;
      case 'bounce':
        this.tone(ctx, now, 'sine', 540 * pitchJitter, 420 * pitchJitter, 0.045, 0.055);
        break;
      case 'cancel_bullet':
        this.tone(ctx, now, 'triangle', 680 * pitchJitter, 240, 0.06, 0.08);
        break;
      case 'pickup':
        this.tone(ctx, now, 'sine', 520, 780, 0.1, 0.12);
        this.tone(ctx, now + 0.07, 'sine', 780, 1040, 0.11, 0.1);
        break;
      case 'shield_break':
        this.tone(ctx, now, 'sawtooth', 620, 180, 0.18, 0.14);
        this.noiseBurst(ctx, now, 0.12, 0.1);
        break;
      case 'explosion':
        this.tone(ctx, now, 'sawtooth', 140, 38, 0.28, 0.22);
        this.noiseBurst(ctx, now, 0.24, 0.18);
        break;
      case 'countdown_tick':
        this.tone(ctx, now, 'sine', 520, 520, 0.07, 0.09);
        break;
      case 'countdown_go':
        this.tone(ctx, now, 'triangle', 740, 980, 0.16, 0.13);
        break;
      case 'round_win':
        this.tone(ctx, now, 'triangle', 523.25, 523.25, 0.12, 0.12);
        this.tone(ctx, now + 0.1, 'triangle', 659.25, 659.25, 0.14, 0.12);
        this.tone(ctx, now + 0.2, 'triangle', 783.99, 783.99, 0.22, 0.13);
        break;
      case 'round_draw':
        this.tone(ctx, now, 'sine', 392, 349.23, 0.24, 0.11);
        break;
      case 'match_win':
        this.tone(ctx, now, 'triangle', 523.25, 523.25, 0.12, 0.13);
        this.tone(ctx, now + 0.11, 'triangle', 659.25, 659.25, 0.12, 0.13);
        this.tone(ctx, now + 0.22, 'triangle', 783.99, 783.99, 0.14, 0.13);
        this.tone(ctx, now + 0.34, 'triangle', 1046.5, 1046.5, 0.32, 0.14);
        break;
      case 'stick_punch':
        this.tone(ctx, now, 'triangle', 220 * pitchJitter, 75, 0.07, 0.16);
        this.noiseBurst(ctx, now, 0.05, 0.1);
        break;
      case 'stick_kick':
        this.tone(ctx, now, 'sawtooth', 190 * pitchJitter, 58, 0.11, 0.2);
        this.noiseBurst(ctx, now, 0.08, 0.14);
        break;
      case 'stick_sword':
        this.tone(ctx, now, 'sawtooth', 880 * pitchJitter, 310, 0.11, 0.13);
        this.tone(ctx, now + 0.015, 'triangle', 1320 * pitchJitter, 540, 0.09, 0.09);
        break;
      case 'stick_sword_clang':
        // 清脆金属「叮」声：高频基音 + 钢刃泛音余韵
        this.tone(ctx, now, 'sine', 1920 * pitchJitter, 1840 * pitchJitter, 0.24, 0.17);
        this.tone(ctx, now, 'triangle', 2960 * pitchJitter, 2810 * pitchJitter, 0.16, 0.11);
        this.tone(ctx, now, 'sine', 4250 * pitchJitter, 3900 * pitchJitter, 0.065, 0.07);
        break;
      case 'stick_pistol':
        this.tone(ctx, now, 'square', 460 * pitchJitter, 90, 0.08, 0.18);
        this.noiseBurst(ctx, now, 0.075, 0.16);
        break;
      case 'stick_grenade_throw':
        this.tone(ctx, now, 'triangle', 380 * pitchJitter, 185 * pitchJitter, 0.085, 0.13);
        this.tone(ctx, now + 0.01, 'sine', 620 * pitchJitter, 420 * pitchJitter, 0.045, 0.07);
        break;
      case 'stick_rocket':
        this.tone(ctx, now, 'sawtooth', 160 * pitchJitter, 280, 0.18, 0.14);
        this.noiseBurst(ctx, now, 0.18, 0.13);
        break;
      case 'stick_heal':
        this.tone(ctx, now, 'sine', 523.25, 659.25, 0.1, 0.13);
        this.tone(ctx, now + 0.08, 'sine', 659.25, 987.77, 0.14, 0.13);
        break;
      case 'stick_jump':
        this.tone(ctx, now, 'sine', 240 * pitchJitter, 520 * pitchJitter, 0.085, 0.1);
        break;
      case 'stick_swap':
        this.tone(ctx, now, 'triangle', 420 * pitchJitter, 680 * pitchJitter, 0.065, 0.11);
        break;
      case 'stick_hit_heavy':
        this.tone(ctx, now, 'sawtooth', 145 * pitchJitter, 42, 0.14, 0.24);
        this.noiseBurst(ctx, now, 0.11, 0.19);
        break;
      case 'stick_block_break':
        this.tone(ctx, now, 'square', 130 * pitchJitter, 50, 0.12, 0.14);
        this.noiseBurst(ctx, now, 0.14, 0.14);
        break;
      case 'sheep_pick':
        this.tone(ctx, now, 'sine', 540 * pitchJitter, 780 * pitchJitter, 0.055, 0.11);
        break;
      case 'sheep_match':
        this.tone(ctx, now, 'triangle', 587.33 * pitchJitter, 880, 0.09, 0.14);
        this.tone(ctx, now + 0.055, 'sine', 880, 1174.66, 0.14, 0.12);
        break;
      case 'sheep_tool':
        this.tone(ctx, now, 'triangle', 440, 660, 0.08, 0.12);
        this.tone(ctx, now + 0.06, 'sine', 660, 880, 0.09, 0.1);
        break;
      case 'sheep_fail':
        this.tone(ctx, now, 'sawtooth', 310, 140, 0.22, 0.13);
        this.tone(ctx, now + 0.16, 'sawtooth', 220, 95, 0.28, 0.12);
        break;
      case 'sheep_level_clear':
        this.tone(ctx, now, 'triangle', 523.25, 523.25, 0.11, 0.13);
        this.tone(ctx, now + 0.09, 'triangle', 659.25, 659.25, 0.11, 0.13);
        this.tone(ctx, now + 0.18, 'triangle', 783.99, 783.99, 0.13, 0.13);
        this.tone(ctx, now + 0.28, 'sine', 1046.5, 1046.5, 0.26, 0.14);
        break;
      case 'runner_jump':
        this.tone(ctx, now, 'sine', 280 * pitchJitter, 580 * pitchJitter, 0.09, 0.12);
        break;
      case 'runner_double_jump':
        this.tone(ctx, now, 'triangle', 440 * pitchJitter, 860 * pitchJitter, 0.11, 0.13);
        this.tone(ctx, now + 0.03, 'sine', 660 * pitchJitter, 1040 * pitchJitter, 0.08, 0.08);
        break;
      case 'runner_switch':
        this.tone(ctx, now, 'sine', 520 * pitchJitter, 780 * pitchJitter, 0.055, 0.1);
        this.tone(ctx, now + 0.02, 'triangle', 920 * pitchJitter, 640 * pitchJitter, 0.055, 0.07);
        break;
      case 'runner_fast_fall':
        this.tone(ctx, now, 'sawtooth', 420 * pitchJitter, 140 * pitchJitter, 0.11, 0.09);
        break;
      case 'runner_land':
        this.tone(ctx, now, 'triangle', 150 * pitchJitter, 75, 0.065, 0.11);
        break;
      case 'runner_coin':
        this.tone(ctx, now, 'sine', 987.77 * pitchJitter, 1318.51 * pitchJitter, 0.09, 0.12);
        this.tone(ctx, now + 0.045, 'triangle', 1567.98 * pitchJitter, 1975.53 * pitchJitter, 0.1, 0.08);
        break;
      case 'runner_boost':
        this.tone(ctx, now, 'sawtooth', 360 * pitchJitter, 1180 * pitchJitter, 0.22, 0.11);
        this.tone(ctx, now + 0.05, 'triangle', 680 * pitchJitter, 1520 * pitchJitter, 0.24, 0.11);
        this.noiseBurst(ctx, now, 0.16, 0.08);
        break;
      case 'runner_death':
        this.tone(ctx, now, 'sawtooth', 260, 62, 0.26, 0.2);
        this.noiseBurst(ctx, now, 0.22, 0.18);
        break;
      case 'runner_clear':
        this.tone(ctx, now, 'triangle', 523.25, 523.25, 0.11, 0.13);
        this.tone(ctx, now + 0.09, 'triangle', 659.25, 659.25, 0.11, 0.13);
        this.tone(ctx, now + 0.18, 'triangle', 783.99, 783.99, 0.12, 0.13);
        this.tone(ctx, now + 0.28, 'sine', 1046.5, 1318.51, 0.3, 0.15);
        break;
      case 'arrow_shoot':
        this.tone(ctx, now, 'triangle', 640 * pitchJitter, 240 * pitchJitter, 0.05, 0.065);
        break;
      case 'arrow_sword_cast':
        this.tone(ctx, now, 'sine', 1120 * pitchJitter, 1680 * pitchJitter, 0.08, 0.07);
        this.tone(ctx, now + 0.02, 'triangle', 840 * pitchJitter, 520 * pitchJitter, 0.09, 0.055);
        break;
      case 'arrow_step':
        this.tone(ctx, now, 'sine', 340 * pitchJitter, 490 * pitchJitter, 0.05, 0.08);
        break;
      case 'arrow_hit':
        this.tone(ctx, now, 'triangle', 280 * pitchJitter, 110 * pitchJitter, 0.05, 0.08);
        break;
      case 'arrow_gate_good':
        this.tone(ctx, now, 'sine', 587.33, 880, 0.09, 0.12);
        this.tone(ctx, now + 0.06, 'triangle', 880, 1174.66, 0.12, 0.11);
        break;
      case 'arrow_gate_risk':
        this.tone(ctx, now, 'sawtooth', 420, 620, 0.1, 0.11);
        this.tone(ctx, now + 0.07, 'triangle', 310, 190, 0.12, 0.1);
        break;
      case 'arrow_levelup':
        this.tone(ctx, now, 'triangle', 523.25, 659.25, 0.09, 0.13);
        this.tone(ctx, now + 0.08, 'triangle', 659.25, 783.99, 0.1, 0.13);
        this.tone(ctx, now + 0.16, 'sine', 1046.5, 1318.51, 0.22, 0.14);
        break;
      case 'arrow_boss_warn':
        this.tone(ctx, now, 'sawtooth', 165, 92, 0.28, 0.16);
        this.tone(ctx, now + 0.14, 'sawtooth', 145, 74, 0.3, 0.16);
        break;
      case 'arrow_boss_down':
        this.tone(ctx, now, 'sawtooth', 240, 65, 0.28, 0.18);
        this.noiseBurst(ctx, now, 0.24, 0.16);
        this.tone(ctx, now + 0.16, 'triangle', 659.25, 1046.5, 0.28, 0.15);
        break;
      case 'arrow_hurt':
        this.tone(ctx, now, 'sawtooth', 210, 75, 0.16, 0.18);
        this.noiseBurst(ctx, now, 0.11, 0.14);
        break;
      case 'arrow_victory':
        this.tone(ctx, now, 'triangle', 523.25, 523.25, 0.11, 0.14);
        this.tone(ctx, now + 0.1, 'triangle', 659.25, 659.25, 0.11, 0.14);
        this.tone(ctx, now + 0.2, 'triangle', 783.99, 783.99, 0.13, 0.14);
        this.tone(ctx, now + 0.32, 'sine', 1046.5, 1318.51, 0.34, 0.16);
        break;
      case 'arrow_defeat':
        this.tone(ctx, now, 'sawtooth', 260, 120, 0.24, 0.15);
        this.tone(ctx, now + 0.18, 'sawtooth', 180, 68, 0.32, 0.15);
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    startTime: number,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number
  ): void {
    const scaledGain = Math.max(0.0002, gainPeak * (this.volume / 100));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), startTime + duration);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(scaledGain, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private noiseBurst(ctx: AudioContext, startTime: number, duration: number, gainPeak: number): void {
    const scaledGain = Math.max(0.0002, gainPeak * (this.volume / 100));
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, startTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(scaledGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(startTime);
  }
}

export const soundEngine = new ProceduralAudio();
