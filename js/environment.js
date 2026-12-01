import { DEG, dirFrom, mulv } from './math.js';

export const ENVIRONMENTS = {
  passthrough: { name: 'Камер', note: 'Бодит орчин', swatch: 'linear-gradient(135deg,#6d7a80,#c6d0c8)' },
  night: { name: 'Шөнө', note: 'Одтой тэнгэр', sky: [[0, '#01030a'], [.45, '#071330'], [.5, '#13284f'], [.52, '#0a1124'], [1, '#020308']], stars: 700, swatch: 'linear-gradient(160deg,#020615,#13284f)' },
  sunset: { name: 'Нар жаргах', note: 'Уулс, бүрэнхий', sky: [[0, '#1b1440'], [.32, '#5d3477'], [.44, '#e0735a'], [.5, '#ffcf8e'], [.505, '#3a2238'], [1, '#120a14']], stars: 120, sun: true, mountains: true, swatch: 'linear-gradient(170deg,#3b2a6a,#e0735a 70%,#ffcf8e)' },
  cosmos: { name: 'Сансар', note: 'Мананцар', sky: [[0, '#000005'], [1, '#05030c']], stars: 1300, nebula: true, below: true, swatch: 'radial-gradient(circle at 40% 45%,#6b3fa0,#120a28 55%,#02010a)' },
  steppe: { name: 'Тал нутаг', note: 'Хөх тэнгэр, гэр', sky: [[0, '#1d5cc4'], [.3, '#3f86dc'], [.47, '#a9d6ff'], [.5, '#d8efff'], [.502, '#9cc46a'], [.56, '#6f9e45'], [1, '#3b6526']], clouds: true, hills: true, gers: true, swatch: 'linear-gradient(175deg,#2f73d4,#a9d6ff 52%,#8bbb5c 53%,#4e7f33)' },
  studio: { name: 'Студи', note: 'Нам гүм өрөө', sky: [[0, '#202329'], [.45, '#3b3f47'], [.5, '#50555e'], [.52, '#30333a'], [1, '#121317']], floor: true, swatch: 'linear-gradient(170deg,#2a2d33,#555b64 50%,#16181c)' },
};

function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

// Procedural 360° environments rendered per eye from the head orientation (directions at infinity).
export class Environment {
  constructor(os) {
    this.os = os; const r = rng(7);
    this.stars = Array.from({ length: 1300 }, () => { const yaw = r() * Math.PI * 2, el = Math.asin(r() * 2 - 1); return { d: dirFrom(yaw, el), up: el > 0, s: r() < .06 ? 2 : r() < .3 ? 1.4 : 1, a: .35 + r() * .65 }; });
    this.ridge = (az, k) => (3 + 2.4 * Math.sin(az * 3 + k) + 1.6 * Math.sin(az * 7 + k * 2) + .8 * Math.sin(az * 13 + k * 3)) * DEG * (k ? .75 : 1.25);
    this.hill = (az, k) => (k === 2 ? 2.2 + 1.6 * Math.sin(az * 2 + 1) + 1.1 * Math.sin(az * 5 + 2) + .5 * Math.sin(az * 11) : k === 1 ? 1 + .9 * Math.sin(az * 3 + 4) + .5 * Math.sin(az * 7 + 1) : .2 + .5 * Math.sin(az * 4 + 2) + .3 * Math.sin(az * 9)) * DEG;
    this.clouds = Array.from({ length: 16 }, () => ({ az: r() * Math.PI * 2, el: (8 + r() * 26) * DEG, w: (5 + r() * 9) * DEG, h: (1.4 + r() * 1.6) * DEG, puffs: Array.from({ length: 6 }, () => [r() - .5, r() * .7, .45 + r() * .55]) }));
    this.gers = [[.32, 1.7], [.42, 1.3], [-1.1, 1.5], [2.6, 1.8]];
  }
  draw() {
    const os = this.os, id = os.settings.env, env = ENVIRONMENTS[id] || ENVIRONMENTS.passthrough;
    document.body.classList.toggle('immersive', id !== 'passthrough');
    if (id === 'passthrough') return;
    for (const e of os.space.active) this.drawEye(e, env);
  }
  proj(e, d) { const c = mulv(e.Rv, d); if (c[2] > -.02) return null; return [e.ox + e.f * c[0] / -c[2], e.oy - e.f * c[1] / -c[2]]; }
  drawEye(e, env) {
    const c = e.env.getContext('2d'), W = e.env.width, H = e.env.height, head = this.os.head;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over';
    const L = this.proj(e, dirFrom(head.yaw + .3, 0)), R = this.proj(e, dirFrom(head.yaw - .3, 0));
    if (L && R) {
      const ang = Math.atan2(R[1] - L[1], R[0] - L[0]), span = e.f * 4;
      c.save(); c.translate(L[0], L[1]); c.rotate(ang);
      const g = c.createLinearGradient(0, -span, 0, span); for (const [o, col] of env.sky) g.addColorStop(o, col);
      c.fillStyle = g; c.fillRect(-W * 3, -span, W * 6, span * 2); c.restore();
    } else { c.fillStyle = head.pitch > 0 ? env.sky[0][1] : env.sky[env.sky.length - 1][1]; c.fillRect(0, 0, W, H); }
    if (env.nebula) {
      c.globalCompositeOperation = 'lighter';
      for (const [yaw, el, rad, col] of [[.3, .15, .9, '120,60,200'], [-.5, -.1, .7, '40,110,220'], [1.4, .35, .8, '220,70,140'], [2.8, -.2, 1, '60,180,200']]) {
        const p = this.proj(e, dirFrom(yaw, el)); if (!p) continue; const r = e.f * rad;
        const g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r); g.addColorStop(0, `rgba(${col},.35)`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
      }
      c.globalCompositeOperation = 'source-over';
    }
    const time = performance.now() / 1000;
    if (env.stars) {
      for (let i = 0; i < env.stars; i++) {
        const s = this.stars[i]; if (!s.up && !env.below) continue;
        const p = this.proj(e, s.d); if (!p || p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) continue;
        c.fillStyle = `rgba(255,255,255,${s.a * (.72 + .28 * Math.sin(time * (1 + i % 5) + i))})`; c.fillRect(p[0], p[1], s.s, s.s);
      }
    }
    if (env.clouds) for (const cl of this.clouds) this.cloud(c, e, cl, time);
    if (env.clouds) {
      const p = this.proj(e, dirFrom(-.9, 38 * DEG));
      if (p) { const r = e.f * .35, g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r); g.addColorStop(0, 'rgba(255,255,250,1)'); g.addColorStop(.08, 'rgba(255,252,235,.95)'); g.addColorStop(.3, 'rgba(255,250,220,.25)'); g.addColorStop(1, 'rgba(255,250,220,0)'); c.fillStyle = g; c.fillRect(p[0] - r, p[1] - r, r * 2, r * 2); }
    }
    if (env.sun) {
      const p = this.proj(e, dirFrom(.35, 2.5 * DEG));
      if (p) { const r = e.f * .45, g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r); g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(.06, 'rgba(255,215,150,.9)'); g.addColorStop(.25, 'rgba(255,150,90,.35)'); g.addColorStop(1, 'rgba(255,120,80,0)'); c.fillStyle = g; c.fillRect(p[0] - r, p[1] - r, r * 2, r * 2); }
    }
    if (env.mountains) for (const [k, col] of [[1, 'rgba(70,40,80,.9)'], [0, 'rgba(28,16,34,1)']]) this.ridgeLayer(c, e, az => this.ridge(az, k), col);
    if (env.hills) {
      for (const [k, col] of [[2, 'rgba(116,150,190,.85)'], [1, '#7fae52'], [0, '#5c8f3a']]) this.ridgeLayer(c, e, az => this.hill(az, k), col);
      if (env.gers) for (const [az, size] of this.gers) this.ger(c, e, az, size);
    }
    if (env.floor) {
      c.strokeStyle = 'rgba(255,255,255,.08)'; c.lineWidth = 1;
      for (const R of [1.5, 3, 5, 8, 13]) this.loop(c, e, a => [Math.sin(a) * R, -1.5, -Math.cos(a) * R]);
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) { const p = this.proj(e, [Math.sin(a) * 1.5, -1.5, -Math.cos(a) * 1.5]), q = this.proj(e, [Math.sin(a) * 13, -1.5, -Math.cos(a) * 13]); if (p && q) { c.beginPath(); c.moveTo(...p); c.lineTo(...q); c.stroke(); } }
    }
  }
  loop(c, e, fn) {
    c.beginPath(); let pen = false;
    for (let a = 0; a <= Math.PI * 2 + .01; a += Math.PI / 48) { const p = this.proj(e, fn(a)); if (!p) { pen = false; continue; } pen ? c.lineTo(...p) : c.moveTo(...p); pen = true; }
    c.stroke();
  }
  sprite(key, draw) { this.sprites ??= {}; if (!this.sprites[key]) { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); this.sprites[key] = c; } return this.sprites[key]; }
  puff() { return this.sprite('puff', g => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,.85)'); r.addColorStop(.6, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }); }
  cloud(c, e, cl, time) {
    const az = cl.az + time * .004, p = this.proj(e, dirFrom(az, cl.el)); if (!p) return;
    const w = e.f * Math.tan(cl.w), h = e.f * Math.tan(cl.h);
    if (p[0] < -w || p[0] > e.env.width + w || p[1] < -h * 2 || p[1] > e.env.height + h) return;
    const img = this.puff();
    for (const [dx, dy, r] of cl.puffs) { const x = p[0] + dx * w, y = p[1] - dy * h, rr = r * h * 1.6; c.drawImage(img, x - rr * 1.5, y - rr, rr * 3, rr * 2); }
  }
  // A Mongolian ger standing on the near hills, drawn from angular offsets so it stays world-locked.
  ger(c, e, az, size) {
    const base = this.hill(az, 0) - .15 * DEG, w = 1.2 * DEG * size, wall = .38 * DEG * size, roof = .3 * DEG * size;
    const P = (dx, dy) => this.proj(e, dirFrom(az + dx, base + dy));
    const pts = [P(-w / 2, 0), P(-w / 2, wall), P(-w * .3, wall + roof * .7), P(0, wall + roof), P(w * .3, wall + roof * .7), P(w / 2, wall), P(w / 2, 0)];
    if (pts.some(q => !q)) return;
    c.beginPath(); pts.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q)); c.closePath(); c.fillStyle = '#f4f1ea'; c.fill();
    const roofPts = [P(-w / 2, wall), P(-w * .3, wall + roof * .7), P(0, wall + roof), P(w * .3, wall + roof * .7), P(w / 2, wall)];
    c.beginPath(); roofPts.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q)); c.lineTo(...P(w / 2, wall * .82)); c.lineTo(...P(-w / 2, wall * .82)); c.closePath(); c.fillStyle = '#d8d2c4'; c.fill();
    const band = [P(-w / 2, wall * .45), P(w / 2, wall * .45), P(w / 2, wall * .55), P(-w / 2, wall * .55)];
    c.beginPath(); band.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q)); c.fillStyle = '#3d6fb8'; c.fill();
    const door = [P(-w * .07, 0), P(-w * .07, wall * .62), P(w * .07, wall * .62), P(w * .07, 0)];
    c.beginPath(); door.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q)); c.fillStyle = '#c0392b'; c.fill();
  }
  ridgeLayer(c, e, fn, col) {
    let run = [];
    const flush = () => {
      if (run.length > 1) { c.beginPath(); run.forEach(([t], i) => i ? c.lineTo(...t) : c.moveTo(...t)); for (let i = run.length - 1; i >= 0; i--) c.lineTo(...run[i][1]); c.closePath(); c.fillStyle = col; c.fill(); }
      run = [];
    };
    for (let az = 0; az <= Math.PI * 2 + .001; az += 2 * DEG) {
      const top = this.proj(e, dirFrom(az, fn(az))), bottom = this.proj(e, dirFrom(az, -35 * DEG));
      if (top && bottom) run.push([top, bottom]); else flush();
    }
    flush();
  }
}
