import { clamp } from './math.js';

export const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [17, 0]];
export const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
export const PALM = [0, 1, 2, 5, 9, 13, 17];

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Pinch state machine: hover never clicks; a pinch must be held briefly, release needs hysteresis,
// and a hand that (re)appears already pinched must open once before it can click.
export class GestureMachine {
  constructor() { this.reset(); this.armed = false; }
  reset() { this.pinching = false; this.candidate = -1; this.releaseSince = -1; this.phase = 'Idle'; this.pressed = false; this.released = false; this.pressTime = 0; }
  step({ tracked = true, ratio = 1, now, down = .28, up = .42, confirm = 90 }) {
    this.pressed = this.released = false;
    if (!tracked || !Number.isFinite(ratio)) { const was = this.pinching; this.reset(); this.released = was; this.armed = false; return this; }
    if (!this.armed) { if (ratio > up) this.armed = true; else { this.phase = 'Open hand to start'; return this; } }
    if (!this.pinching) {
      if (ratio < down) {
        if (this.candidate < 0) this.candidate = now;
        this.phase = 'Pinch candidate';
        if (now - this.candidate >= confirm) { this.pinching = this.pressed = true; this.candidate = -1; this.pressTime = now; }
      } else { this.candidate = -1; this.phase = 'Pointing'; }
    } else if (ratio > up) {
      if (this.releaseSince < 0) this.releaseSince = now;
      if (now - this.releaseSince >= 50) { this.pinching = false; this.released = true; this.releaseSince = -1; }
    } else this.releaseSince = -1;
    if (this.pinching) this.phase = 'Pinching';
    if (this.released) this.phase = 'Released';
    return this;
  }
}

// One-Euro style per-landmark filter.
export class LandmarkFilter {
  constructor() { this.reset(); }
  reset() { this.values = null; this.raw = null; this.speed = null; this.time = 0; }
  apply(points, time, cutoff = 2) {
    if (!this.values || time - this.time > 250) {
      this.values = points.map(p => ({ x: p.x, y: p.y, z: p.z || 0 })); this.raw = points.map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
      this.speed = points.map(() => ({ x: 0, y: 0, z: 0 })); this.time = time; return this.values;
    }
    const dt = clamp((time - this.time) / 1000, .001, .2), alpha = f => 1 / (1 + 1 / (2 * Math.PI * f * dt)); this.time = time;
    points.forEach((p, i) => {
      for (const a of ['x', 'y', 'z']) {
        const v = p[a] || 0;
        this.speed[i][a] += ((v - this.raw[i][a]) / dt - this.speed[i][a]) * alpha(1);
        this.raw[i][a] = v;
        this.values[i][a] += (v - this.values[i][a]) * alpha(cutoff + 3 * Math.abs(this.speed[i][a]));
      }
    });
    return this.values;
  }
}

export function handGeometry(p, aspect = 1) {
  const d = (a, b) => Math.hypot((p[a].x - p[b].x) * aspect, p[a].y - p[b].y, (p[a].z - p[b].z) * aspect);
  const size = Math.max(.02, d(5, 17));
  const extended = (tip, joint) => d(tip, 0) > d(joint, 0) * 1.16;
  return { size, ratio: d(4, 8) / size, open: [[8, 6], [12, 10], [16, 14], [20, 18]].every(([a, b]) => extended(a, b)) };
}

// Address-bar parsing. Plain words become an embeddable Google search.
export function safeURL(value) {
  value = String(value || '').trim();
  if (!value) throw Error('empty');
  if (!/^https?:\/\//i.test(value)) value = /^[\w-]+(\.[\w-]+)+([/:?#]|$)/i.test(value) ? 'https://' + value : 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(value);
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw Error('HTTP(S) only');
  if (/(^|\.)google\.[a-z.]+$/.test(url.hostname) && !url.searchParams.has('igu')) url.searchParams.set('igu', '1');
  return url.href;
}

export function videoID(value) {
  value = String(value || '').trim();
  if (/^[\w-]{11}$/.test(value)) return value;
  try {
    const u = new URL(value.startsWith('http') ? value : 'https://' + value);
    if (u.hostname === 'youtu.be') return videoID(u.pathname.slice(1, 12));
    if (/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) {
      const v = u.searchParams.get('v'); if (v) return videoID(v);
      const m = u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]{11})/); if (m) return m[2];
    }
  } catch { }
  return null;
}

// Mongolian clock/date text without relying on the browser's (often missing) mn locale data.
const WEEKDAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
export const hhmm = (d = new Date(), tz) => {
  if (tz) { try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d); } catch { return '--:--'; } }
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
};
export const mnDate = (d = new Date(), year = false) => `${WEEKDAYS[d.getDay()]} гараг · ${year ? d.getFullYear() + ' оны ' : ''}${d.getMonth() + 1}-р сарын ${d.getDate()}`;
export const mnShort = d => `${d.getMonth() + 1}/${d.getDate()} ${hhmm(d)}`;

export const fmtTime = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
