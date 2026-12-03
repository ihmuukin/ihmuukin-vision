import { DEG, clamp, wrap, dot, sub, norm, qMat, qRot, qYawPitch, transpose, mul3, mulv, col, dirFrom } from './math.js';

const NEAR = 0.12;
const DEFAULT_VFOV = 52 * DEG;

// Renders world-anchored DOM panels for one or two eyes using CSS matrix3d with a real
// pinhole projection (perspective == focal length). Hit-testing ray-casts from the head.
export class Space {
  constructor(os, root) {
    this.os = os; this.root = root; this.panels = new Map(); this.eyes = []; this.seq = 0;
    for (let i = 0; i < 2; i++) {
      const el = document.createElement('div'); el.className = 'eye'; el.dataset.eye = i;
      el.innerHTML = '<video class="cam" muted playsinline autoplay disablepictureinpicture></video><canvas class="camc"></canvas><canvas class="env"></canvas><div class="dim"></div><div class="stage"></div><canvas class="occ"></canvas><canvas class="fx"></canvas><div class="hud"><div class="toast" role="status" aria-live="polite"></div><pre class="dbg"></pre></div>';
      root.append(el);
      const q = s => el.querySelector(s);
      this.eyes.push({ i, el, video: q('.cam'), camc: q('.camc'), env: q('.env'), dim: q('.dim'), stage: q('.stage'), occ: q('.occ'), fx: q('.fx'), toast: q('.toast'), w: 1, h: 1, f: 1000, ox: 0, oy: 0, x0: 0, lens: 0, dBg: 0, pos: [0, 0, 0] });
    }
  }
  // Two DOM eyes only in web VR. In the Android app's mirror VR the page renders one eye and the app draws it twice.
  get active() { return this.os.twoEyes ? this.eyes : [this.eyes[0]]; }

  layout() {
    const vr = this.os.twoEyes, W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, this.os.vr ? 1 : 1.25); // overlay canvases: enough for glows and cursors
    this.dpr = dpr;
    this.eyes.forEach((e, i) => {
      e.w = vr ? W / 2 : W; e.h = H; e.x0 = vr ? i * W / 2 : 0;
      e.el.style.left = e.x0 + 'px'; e.el.style.width = e.w + 'px'; e.el.hidden = !(vr || i === 0);
      for (const c of [e.occ, e.fx]) { c.width = Math.round(e.w * dpr); c.height = Math.round(e.h * dpr); }
      e.env.width = Math.round(e.w); e.env.height = Math.round(e.h);
      const cd = Math.min(devicePixelRatio || 1, 2); e.camc.width = Math.round(e.w * cd); e.camc.height = Math.round(e.h * cd); e.camKey = '';
      e.stage.style.perspective = '1000px';
    });
  }

  // Per-frame camera parameters shared by projection, picking and hand mapping.
  updateEyes() {
    const os = this.os, s = os.settings, q = os.head.q, vr = os.twoEyes, cam = os.camera;
    const R = qMat(q), Rv = transpose(R);
    for (const e of this.eyes) {
      if (cam.ready) {
        const v = cam.video, vw = v.videoWidth, vh = v.videoHeight, c = Math.max(e.w / vw, e.h / vh) * s.zoom;
        e.f = (Math.max(vw, vh) / 2) / Math.tan(s.camFov * DEG / 2) * c;
      } else e.f = (e.h / 2) / Math.tan(DEFAULT_VFOV / 2);
      const side = vr ? (e.i ? 1 : -1) : 0, half = s.ipd / 2000 * s.depth;
      e.pos = qRot(q, [side * half, 0, 0]); e.Rv = Rv;
      e.lens = vr ? (e.i ? -1 : 1) * s.lensShift : 0;
      e.ox = e.w / 2 + e.lens; e.oy = e.h / 2;
      // Mono passthrough is placed at a fixed far depth; virtual windows get true parallax in front of it.
      e.dBg = vr ? (e.i ? -1 : 1) * half * e.f / s.bgDepth : 0;
      const persp = e.f.toFixed(2) + 'px|' + e.ox.toFixed(1) + 'px ' + e.oy.toFixed(1) + 'px';
      if (e.__p !== persp) { e.__p = persp; const [a, b] = persp.split('|'); e.stage.style.perspective = a; e.stage.style.perspectiveOrigin = b; }
    }
    this.drawCamera();
  }
  // Passthrough is painted into a canvas per eye from the single camera <video>. Some Android WebViews
  // show a camera <video> as black (two elements on one stream, transformed video layers); canvas draws work.
  drawCamera() {
    const os = this.os, cam = os.camera, s = os.settings, v = cam.video, show = cam.ready && s.env === 'passthrough';
    for (const e of this.active) {
      const shift = e.lens + e.dBg, key = show ? v.currentTime + '|' + shift.toFixed(1) + '|' + e.camc.width + '|' + s.zoom + '|' + cam.mirror : 'off';
      if (e.camKey === key) continue; e.camKey = key;
      const c = e.camc.getContext('2d', { alpha: false }), d = e.camc.width / e.w;
      c.setTransform(d, 0, 0, d, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, e.w, e.h);
      if (!show) continue;
      const vw = v.videoWidth, vh = v.videoHeight, k = Math.max(e.w / vw, e.h / vh) * s.zoom, dw = vw * k, dh = vh * k, x = (e.w - dw) / 2 + shift, y = (e.h - dh) / 2;
      if (cam.mirror) { c.translate(x + dw, y); c.scale(-1, 1); c.drawImage(v, 0, 0, dw, dh); } else c.drawImage(v, x, y, dw, dh);
    }
  }
  // Horizontal disparity (px) for a point `t` metres away, for drawing 2D overlays at the right depth.
  disparity(e, t) { return this.os.twoEyes ? (e.i ? -1 : 1) * this.os.settings.ipd / 2000 * this.os.settings.depth * e.f / Math.max(.2, t) : 0; }

  add(spec) {
    const p = Object.assign({ yaw: 0, pitch: 0, dist: 1.8, scale: .001, chrome: 0, layer: 0, els: [], m: [], visible: true }, spec);
    p.htot = p.h + p.chrome; p.focus = ++this.seq; p.born = performance.now(); p.anim = 0;
    for (const e of this.eyes) {
      const el = document.createElement('div');
      el.className = 'panel ' + p.kind; el.dataset.panel = p.id;
      el.style.width = p.w + 'px'; el.style.height = p.htot + 'px';
      el.innerHTML = p.app.shell(e.i, p);
      e.stage.append(el); p.els[e.i] = el;
    }
    this.panels.set(p.id, p);
    p.app.panel = p; p.app.dirty = true;
    for (const e of this.eyes) p.app.mountLive?.(e.i, p.els[e.i]);
    return p;
  }
  remove(p) { if (!p) return; p.els.forEach(el => el.remove()); if (this.panels.get(p.id) === p) this.panels.delete(p.id); }
  // Animated close: fades and shrinks, then removes. A closing panel is no longer pickable.
  close(p) { if (p && !p.closing) p.closing = performance.now(); }
  focus(p) { if (p) p.focus = ++this.seq; }

  pose(p) {
    p.R = qMat(qYawPitch(p.yaw, p.pitch + (p.tilt || 0)));
    p.c = dirFrom(p.yaw, p.pitch).map(v => v * p.dist);
  }

  render() {
    this.updateEyes();
    const list = [...this.panels.values()];
    const now = performance.now();
    for (const p of list) {
      if (p.closing) { const t = (now - p.closing) / 200; if (t >= 1) { this.remove(p); continue; } p.anim = 1 - t * t; }
      else { const t = Math.min(1, (now - p.born) / 380); p.anim = 1 - Math.pow(1 - t, 3); }
      p.app.follow?.(p); this.pose(p);
      const o = p.anim >= 1 ? '' : p.anim.toFixed(3); for (const el of p.els) if (el.style.opacity !== o) el.style.opacity = o;
    }
    list.splice(0, list.length, ...list.filter(p => this.panels.has(p.id) && this.panels.get(p.id) === p));
    for (const e of this.eyes) {
      const on = this.os.twoEyes || e.i === 0;
      for (const p of list) {
        const el = p.els[e.i];
        if (!on || !p.visible) { p.m[e.i] = null; if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'; continue; }
        const r = this.matrix(p, e); p.m[e.i] = r;
        if (!r.ok) { if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'; continue; }
        if (el.style.visibility) el.style.visibility = '';
        if (el.__t !== r.css) { el.style.transform = r.css; el.__t = r.css; }
      }
    }
    // Painter's order: layer, then distance, then most recently focused.
    const key = p => p.layer * 1000 - (p.m[0]?.depth ?? 99) + (p.focus === this.seq ? .25 : 0);
    list.sort((a, b) => key(a) - key(b)).forEach((p, i) => { const z = String(i + 1); for (const el of p.els) if (el.style.zIndex !== z) el.style.zIndex = z; });
    for (const p of list) if (p.app.dirty) this.paint(p);
  }

  matrix(p, e) {
    const s = p.scale * (.88 + .12 * (p.anim ?? 1)), W = p.w, H = p.h, G = mul3(e.Rv, p.R), t = mulv(e.Rv, sub(p.c, e.pos));
    const g0 = col(G, 0), g1 = col(G, 1), g2 = col(G, 2);
    const t2 = [0, 1, 2].map(i => t[i] - g0[i] * s * W / 2 + g1[i] * s * H / 2);
    const b0 = g0.map(v => v * s), b1 = g1.map(v => -v * s), b2 = g2.map(v => v * s);
    let depth = Infinity, ok = true;
    for (const [u, v] of [[0, 0], [W, 0], [0, p.htot], [W, p.htot]]) { const z = t2[2] + u * b0[2] + v * b1[2]; if (z > -NEAR) ok = false; depth = Math.min(depth, -z); }
    const k = e.f;
    const m = [k * b0[0], -k * b0[1], k * b0[2], 0, k * b1[0], -k * b1[1], k * b1[2], 0, k * b2[0], -k * b2[1], k * b2[2], 0, e.ox + k * t2[0], e.oy - k * t2[1], e.f + k * t2[2], 1];
    return { ok, depth: -t2[2] - b0[2] * W / 2 - b1[2] * p.htot / 2, css: 'matrix3d(' + m.map(v => +v.toFixed(5)).join(',') + ')', t2, b0, b1 };
  }

  // Ray from the head centre through an eye-viewport pixel (cyclopean coordinates).
  ray(x, y) { const e = this.eyes[0]; return norm(qRot(this.os.head.q, [(x - e.w / 2) / e.f, -(y - e.h / 2) / e.f, -1])); }

  hitPanel(p, d) {
    if (!p.R) return null;
    const n = col(p.R, 2), den = dot(d, n); if (den > -1e-4) return null;
    const t = dot(p.c, n) / den; if (t <= 0) return null;
    const rel = sub(d.map(v => v * t), p.c);
    const sc = p.scale * (.88 + .12 * (p.anim ?? 1));
    return { panel: p, t, u: dot(rel, col(p.R, 0)) / sc + p.w / 2, v: p.h / 2 - dot(rel, col(p.R, 1)) / sc };
  }

  pick(x, y, only) {
    const d = this.ray(x, y);
    if (only) return this.hitPanel(only, d);
    let best = null;
    for (const p of this.panels.values()) {
      if (!p.visible || p.closing || !p.m[0]?.ok) continue;
      const h = this.hitPanel(p, d);
      const pad = p.pad || 0; // windows have a grab margin around the glass (edges and corners move them)
      if (!h || h.u < -pad || h.u > p.w + pad || h.v < -pad || h.v > p.htot) continue;
      const rank = h.t - p.layer * 10 - p.focus * 1e-6;
      if (!best || rank < best.rank) best = Object.assign(h, { rank });
    }
    if (best) best.el = this.elementAt(best);
    return best;
  }

  // Map a panel-local point to the left/mono eye and ask the browser which element is there.
  screenPoint(p, u, v, eyeIndex = 0) {
    const e = this.eyes[eyeIndex], m = p.m[eyeIndex]; if (!m) return null;
    const c = [0, 1, 2].map(i => m.t2[i] + u * m.b0[i] + v * m.b1[i]); if (c[2] > -NEAR) return null;
    return { x: e.x0 + e.ox + e.f * c[0] / -c[2], y: e.oy - e.f * c[1] / -c[2] };
  }
  elementAt(hit) {
    const p = hit.panel;
    // Outside the glass, in the grab margin: the edge handle (its overflow is not reliably hit-tested).
    if (p.pad && (hit.u < 0 || hit.u > p.w || hit.v < 0)) {
      // the right-side scroll strip lives in the margin: hit-test its parts by layout
      const s = p.els[0].querySelector('.vscroll');
      if (s && hit.u >= s.offsetLeft - 8 && hit.u <= s.offsetLeft + s.offsetWidth + 40 && hit.v >= s.offsetTop - 8 && hit.v <= s.offsetTop + s.offsetHeight + 8)
        for (const ch of s.children) if (hit.v <= s.offsetTop + ch.offsetTop + ch.offsetHeight + 4) return ch;
      return p.els[0].querySelector('.edge') || p.els[0];
    }
    const s = this.screenPoint(p, hit.u, hit.v); if (!s) return null;
    const el = document.elementFromPoint(s.x, s.y);
    return el && hit.panel.els[0].contains(el) ? el : hit.panel.els[0];
  }

  // The same element in every eye copy (both copies share one DOM structure).
  twins(el) {
    const root = el?.closest?.('[data-panel]'); if (!root) return el ? [el] : [];
    const p = this.panels.get(root.dataset.panel); if (!p) return [el];
    const path = []; for (let n = el; n && n !== root; n = n.parentElement) path.unshift([...n.parentElement.children].indexOf(n));
    return p.els.map(r => path.reduce((n, i) => n?.children[i], r)).filter(Boolean);
  }

  paint(p) {
    const app = p.app; app.dirty = false;
    const regions = app.regions?.() || {};
    for (const el of p.els) {
      for (const [name, html] of Object.entries(regions)) {
        const node = el.querySelector(`[data-region="${name}"]`);
        if (node && node.__h !== html) { node.innerHTML = html; node.__h = html; }
      }
      app.decorate?.(el);
    }
    this.syncScroll(p);
  }
  syncScroll(p) {
    for (const [name, top] of Object.entries(p.app.scroll || {})) for (const el of p.els) { const s = el.querySelector(`[data-scroll="${name}"]`); if (s && Math.abs(s.scrollTop - top) > .5) s.scrollTop = top; }
  }
  // Placement for a new window (visionOS-like): always in front of you. If that spot is taken the
  // new window comes slightly closer and a little to the side, so it overlaps in front instead of off-screen.
  freeSpot(yaw, pitch, w, dist) {
    const half = Math.atan(w * .001 / 2 / dist), taken = [...this.panels.values()].filter(p => p.kind === 'window' && !p.closing);
    const blockedAt = y => taken.filter(p => Math.abs(wrap(p.yaw - y)) < half + Math.atan(p.w * p.scale / 2 / p.dist) * .8 && Math.abs(p.pitch - pitch) < 15 * DEG);
    const blocking = blockedAt(yaw);
    if (!blocking.length) return { yaw, dist };
    // In the headset you can turn your head: put the new window beside the others instead of stacking them.
    if (this.os.vr) for (const k of [1, -1, 2, -2]) { const y = yaw + k * (half * 2 + 3 * DEG); if (!blockedAt(y).length) return { yaw: y, dist }; }
    const nearest = Math.min(...blocking.map(p => p.dist));
    return { yaw: yaw + (blocking.length % 2 ? 5 : -5) * DEG, dist: Math.max(1.05, nearest - .3) };
  }
  clampPitch(v) { return clamp(v, -70 * DEG, 70 * DEG); }
}
