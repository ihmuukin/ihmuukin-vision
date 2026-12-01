// Small synthesized UI sounds and phone vibration, like visionOS tap/keyboard feedback.
export class Feedback {
  constructor(os) { this.os = os; this.lastHover = 0; }
  unlock() { try { this.ctx ??= new (window.AudioContext || window.webkitAudioContext)(); this.ctx.resume(); } catch { } }
  get on() { return this.os.settings.sound !== false && this.ctx && this.ctx.state === 'running'; }
  tone(f1, f2, dur, gain, type = 'sine') {
    if (!this.on) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .004); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + .02);
  }
  buzz(ms) { if (this.os.settings.sound === false) return; try { navigator.vibrate?.(ms); } catch { } }
  tap() { this.tone(1900, 1300, .06, .07); this.buzz(12); }
  key() { this.tone(2600, 2100, .035, .045); this.buzz(6); }
  hover() { const n = performance.now(); if (n - this.lastHover < 70) return; this.lastHover = n; this.tone(3200, 3000, .018, .012); }
  open() { this.tone(480, 900, .2, .05); }
  close() { this.tone(760, 400, .16, .04); }
  listen() { this.tone(660, 1320, .14, .05, 'triangle'); this.buzz(15); }
}
