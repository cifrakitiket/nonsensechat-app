class DesktopSoundEngine {
  private ctx: AudioContext | null = null;
  private activeAudio: HTMLAudioElement | null = null;

  private getCtx(): AudioContext | null {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'sine', delay = 0, vol = 0.08) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  public playMessageTone(toneId = 'default') {
    if (toneId === 'silent') return;
    if (toneId === 'crystal') {
      this.tone(1046, 0.14, 'sine', 0, 0.06);
      this.tone(1318, 0.18, 'sine', 0.08, 0.05);
      return;
    }
    if (toneId === 'retro') {
      this.tone(587, 0.08, 'square', 0, 0.04);
      this.tone(880, 0.12, 'square', 0.07, 0.04);
      return;
    }
    if (toneId === 'soft') {
      this.tone(440, 0.18, 'triangle', 0, 0.06);
      this.tone(554, 0.22, 'triangle', 0.09, 0.05);
      return;
    }
    this.tone(660, 0.09, 'sine', 0, 0.06);
    this.tone(990, 0.14, 'sine', 0.06, 0.05);
  }

  public playPrefixSound(soundSource?: string) {
    if (!soundSource) return;
    if (soundSource.startsWith('http') || soundSource.startsWith('data:audio')) {
      try {
        if (this.activeAudio) {
          this.activeAudio.pause();
        }
        this.activeAudio = new Audio(soundSource);
        this.activeAudio.volume = 0.65;
        this.activeAudio.play().catch(() => {});
        return;
      } catch {}
    }

    const id = soundSource.replace(/^preset:/i, '').toLowerCase();
    switch (id) {
      case 'coin':
        this.tone(987, 0.08, 'square', 0, 0.045);
        this.tone(1318, 0.22, 'square', 0.08, 0.045);
        break;
      case 'magic':
        [523, 659, 784, 1046, 1318].forEach((f, idx) => this.tone(f, 0.14, 'sine', idx * 0.055, 0.05));
        break;
      case 'victory':
        this.tone(523, 0.11, 'triangle', 0, 0.06);
        this.tone(659, 0.11, 'triangle', 0.11, 0.06);
        this.tone(784, 0.11, 'triangle', 0.22, 0.06);
        this.tone(1046, 0.30, 'triangle', 0.33, 0.07);
        break;
      case 'nom':
        this.tone(240, 0.09, 'sawtooth', 0, 0.05);
        this.tone(360, 0.10, 'triangle', 0.09, 0.05);
        break;
      case 'meow':
        this.tone(620, 0.15, 'triangle', 0, 0.06);
        this.tone(820, 0.20, 'sine', 0.10, 0.05);
        break;
      case 'laser':
        this.tone(1100, 0.10, 'sawtooth', 0, 0.045);
        this.tone(380, 0.14, 'sawtooth', 0.07, 0.045);
        break;
      case 'punch':
        this.tone(140, 0.14, 'triangle', 0, 0.11);
        this.tone(80, 0.18, 'sine', 0.03, 0.10);
        break;
      case 'bell':
        this.tone(1568, 0.36, 'sine', 0, 0.06);
        this.tone(2093, 0.28, 'sine', 0.03, 0.03);
        break;
      case 'pop':
        this.tone(420, 0.06, 'sine', 0, 0.07);
        this.tone(720, 0.07, 'sine', 0.04, 0.05);
        break;
      case 'blip':
        this.tone(880, 0.07, 'square', 0, 0.04);
        break;
      case 'cyber':
        this.tone(320, 0.10, 'sawtooth', 0, 0.04);
        this.tone(640, 0.12, 'sawtooth', 0.07, 0.04);
        this.tone(960, 0.15, 'sine', 0.14, 0.04);
        break;
      case 'tada':
        this.tone(587, 0.12, 'triangle', 0, 0.06);
        this.tone(880, 0.34, 'triangle', 0.12, 0.07);
        break;
      default:
        this.tone(740, 0.12, 'sine', 0, 0.05);
        break;
    }
  }
}

export const soundEngine = new DesktopSoundEngine();
