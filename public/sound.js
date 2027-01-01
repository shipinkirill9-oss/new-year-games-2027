// Synthesized festive holiday chimes via Web Audio API (100% offline, no audio files needed)
class FestiveSound {
  constructor() {
    this.muted = false;
    this.ctx = null;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone(freq, startOffset, duration, type = 'sine', gainVal = 0.08) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  play(type) {
    if (this.muted) return;
    switch (type) {
      case 'join':
        this._tone(523.25, 0, 0.14, 'triangle', 0.07);
        this._tone(659.25, 0.08, 0.18, 'triangle', 0.07);
        break;
      case 'start':
        this._tone(523.25, 0, 0.15, 'triangle', 0.08);
        this._tone(659.25, 0.1, 0.15, 'triangle', 0.08);
        this._tone(783.99, 0.2, 0.25, 'triangle', 0.09);
        this._tone(1046.5, 0.32, 0.35, 'sine', 0.08);
        break;
      case 'dice':
        [320, 410, 360, 490, 580].forEach((f, i) => {
          this._tone(f, i * 0.055, 0.06, 'triangle', 0.06);
        });
        break;
      case 'step':
        this._tone(620 + Math.random() * 90, 0, 0.09, 'sine', 0.055);
        break;
      case 'bonus':
        this._tone(659.25, 0, 0.12, 'sine', 0.08);
        this._tone(783.99, 0.09, 0.12, 'sine', 0.08);
        this._tone(1046.5, 0.18, 0.28, 'triangle', 0.09);
        break;
      case 'sabotage':
        this._tone(440, 0, 0.12, 'sawtooth', 0.04);
        this._tone(349.23, 0.11, 0.18, 'sawtooth', 0.04);
        break;
      case 'vote':
        this._tone(587.33, 0, 0.16, 'sine', 0.07);
        this._tone(440, 0.14, 0.22, 'sine', 0.07);
        break;
      case 'reveal':
        this._tone(293.66, 0, 0.22, 'triangle', 0.09);
        this._tone(369.99, 0.18, 0.22, 'triangle', 0.09);
        this._tone(440, 0.36, 0.4, 'triangle', 0.1);
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach((f, i) => {
          this._tone(f, i * 0.12, i === 5 ? 0.55 : 0.18, 'triangle', 0.09);
        });
        break;
      default:
        break;
    }
  }
}

export const sfx = new FestiveSound();
