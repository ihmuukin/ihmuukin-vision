import { FINGERS, PALM, BONES } from './core.js';
import { clamp } from './math.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Full-hand rendering: a glowing silhouette covering the palm and all five fingers, plus the
// real camera pixels of the hand composited in front of windows (approximate landmark mask).
export class HandViz {
  constructor(os) {
    this.os = os; this.glow = document.createElement('canvas'); this.g = this.glow.getContext('2d');
    this.mask = document.createElement('canvas'); this.m = this.mask.getContext('2d'); this.version = -1; this.blur = 'filter' in this.m;
  }
  resize() {
    const e = this.os.space.eyes[0], d = this.os.space.dpr;
    for (const c of [this.glow, this.mask]) { c.width = Math.round(e.w * d); c.height = Math.round(e.h * d); }
    this.version = -1;
  }
  sil(ctx, p, grow) {
    const W = dist(p[5], p[17]), r = Math.max(4, W * .13) + grow;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); PALM.forEach((i, n) => n ? ctx.lineTo(p[i].x, p[i].y) : ctx.moveTo(p[i].x, p[i].y)); ctx.closePath(); ctx.fill();
    ctx.lineWidth = r * 1.5; ctx.stroke();
    for (const chain of FINGERS) for (let k = 0; k < chain.length - 1; k++) {
      const a = p[chain[k]], b = p[chain[k + 1]];
      ctx.lineWidth = 2 * r * (chain[0] === 1 ? 1.08 - k * .06 : 1 - k * .07);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    return r;
  }
  rebuild(hands) {
    const d = this.os.space.dpr, g = this.g, m = this.m, s = this.os.settings;
    for (const c of [g, m]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.glow.width, this.glow.height); c.setTransform(d, 0, 0, d, 0, 0); }
    this.box = null;
    for (const h of hands) {
      const p = h.eyePts; if (!p) continue;
      const W = dist(p[5], p[17]);
      // occlusion mask, a little larger than the hand
      m.fillStyle = m.strokeStyle = '#fff'; this.sil(m, p, W * .03);
      // glowing rim
      const pinch = h.gesture.pinching, tint = pinch ? '190,255,225' : '170,225,255';
      g.globalCompositeOperation = 'source-over'; g.save(); g.shadowColor = `rgba(${tint},.95)`; g.shadowBlur = 16;
      g.fillStyle = g.strokeStyle = `rgba(${tint},.95)`; this.sil(g, p, 3.2); g.restore();
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = g.strokeStyle = '#000'; const r = this.sil(g, p, 0);
      // translucent "glove" over the whole hand
      g.globalCompositeOperation = 'source-over';
      const grad = g.createLinearGradient(p[0].x, p[0].y, p[12].x, p[12].y); grad.addColorStop(0, `rgba(${tint},.10)`); grad.addColorStop(1, `rgba(${tint},.26)`);
      g.fillStyle = g.strokeStyle = grad; this.sil(g, p, 0);
      // knuckle lines and fingertip lights
      g.strokeStyle = `rgba(255,255,255,.22)`; g.lineWidth = 1.2;
      for (const chain of FINGERS) { g.beginPath(); chain.forEach((i, n) => n ? g.lineTo(p[i].x, p[i].y) : g.moveTo(p[i].x, p[i].y)); g.stroke(); }
      for (const i of [4, 8, 12, 16, 20]) { g.beginPath(); g.arc(p[i].x, p[i].y, Math.max(2.5, r * .38), 0, Math.PI * 2); g.fillStyle = i === 4 || i === 8 ? '#fff' : 'rgba(255,255,255,.7)'; g.fill(); }
      // thumb-index pinch bridge brightens as the fingers close
      const close = clamp((.5 - h.ratio) / .3, 0, 1);
      if (close > .05) { g.strokeStyle = `rgba(${tint},${.25 + close * .7})`; g.lineWidth = 2 + close * 3; g.beginPath(); g.moveTo(p[4].x, p[4].y); g.lineTo(p[8].x, p[8].y); g.stroke(); }
      if (s.skeleton) {
        g.strokeStyle = 'rgba(255,230,140,.85)'; g.lineWidth = 1.5; g.beginPath(); for (const [a, b] of BONES) { g.moveTo(p[a].x, p[a].y); g.lineTo(p[b].x, p[b].y); } g.stroke();
        g.fillStyle = '#ffe08a'; for (const q of p) { g.beginPath(); g.arc(q.x, q.y, 2.5, 0, Math.PI * 2); g.fill(); }
        g.font = '600 12px system-ui'; g.fillText(h.side + ' · 21', p[0].x + 10, p[0].y + 16);
      }
      const xs = p.map(q => q.x), ys = p.map(q => q.y), pad = W * .5 + 10;
      const b = { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad };
      this.box = this.box ? { x0: Math.min(this.box.x0, b.x0), y0: Math.min(this.box.y0, b.y0), x1: Math.max(this.box.x1, b.x1), y1: Math.max(this.box.y1, b.y1) } : b;
    }
  }
  draw(now, hands, pointers) {
    const os = this.os, sp = os.space, d = sp.dpr, s = os.settings, cam = os.camera;
    const v = os.hands.version + (hands.length ? 0 : 1e6);
    if (v !== this.version) { this.version = v; this.rebuild(hands); }
    for (const e of sp.active) {
      const o = e.occ.getContext('2d'), f = e.fx.getContext('2d');
      for (const c of [o, f]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, e.fx.width, e.fx.height); }
      const shift = e.lens + e.dBg;
      if (hands.length && this.box) {
        if (s.occlusion && cam.ready) {
          const vid = cam.video, vw = vid.videoWidth, vh = vid.videoHeight, c = Math.max(e.w / vw, e.h / vh) * s.zoom, dw = vw * c, dh = vh * c, x = (e.w - dw) / 2 + shift, y = (e.h - dh) / 2, b = this.box;
          o.setTransform(d, 0, 0, d, 0, 0); o.save(); o.beginPath(); o.rect(b.x0 + shift, b.y0, b.x1 - b.x0, b.y1 - b.y0); o.clip();
          if (cam.mirror) { o.translate(x + dw, y); o.scale(-1, 1); o.drawImage(vid, 0, 0, dw, dh); } else o.drawImage(vid, x, y, dw, dh);
          o.restore(); o.setTransform(1, 0, 0, 1, 0, 0);
          o.globalCompositeOperation = 'destination-in'; if (this.blur) o.filter = 'blur(3px)';
          o.drawImage(this.mask, shift * d, 0); o.filter = 'none'; o.globalCompositeOperation = 'source-over';
        }
        f.drawImage(this.glow, shift * d, 0);
      }
      f.setTransform(d, 0, 0, d, 0, 0);
      for (const p of pointers) this.cursor(f, e, p, now);
      const two = os.input.two;
      if (two?.a && two.b) { // two-hand resize: a bridge between the pinch points and the new size
        const sh = e.lens + sp.disparity(e, two.panel.dist);
        f.save(); f.strokeStyle = 'rgba(190,240,255,.9)'; f.lineWidth = 3; f.setLineDash([10, 8]);
        f.beginPath(); f.moveTo(two.a.x + sh, two.a.y); f.lineTo(two.b.x + sh, two.b.y); f.stroke(); f.setLineDash([]);
        for (const q of [two.a, two.b]) { f.beginPath(); f.arc(q.x + sh, q.y, 9, 0, Math.PI * 2); f.fillStyle = '#e6fbff'; f.fill(); }
        const mx = (two.a.x + two.b.x) / 2 + sh, my = (two.a.y + two.b.y) / 2 - 18, txt = Math.round(two.panel.scale / .001 * 100) + '%';
        f.font = '600 15px system-ui'; f.textAlign = 'center'; f.fillStyle = 'rgba(20,24,30,.75)'; f.beginPath(); f.roundRect(mx - 32, my - 14, 64, 26, 13); f.fill(); f.fillStyle = '#fff'; f.fillText(txt, mx, my + 5); f.restore();
      }
    }
  }
  cursor(c, e, p, now) {
    const sp = this.os.space, t = p.hit?.t || 2.2, x = p.x + e.lens + sp.disparity(e, t), y = p.y;
    const hover = !!p.hoverEl, s = this.os.settings;
    c.save();
    if (p.source === 'hand') {
      const h = p.hand, close = h ? clamp((s.pinch === 'low' ? .36 : s.pinch === 'high' ? .48 : .42) - h.ratio, 0, .3) / .3 : 0;
      const r = (hover ? 15 : 12) - close * 6;
      c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 6;
      c.strokeStyle = p.down ? '#d6ffe9' : hover ? '#ffffff' : 'rgba(255,255,255,.8)'; c.lineWidth = p.down ? 3 : 2;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke();
      c.fillStyle = p.down ? 'rgba(214,255,233,.9)' : `rgba(255,255,255,${.25 + close * .5})`; c.beginPath(); c.arc(x, y, p.down ? 5 : 3 + close * 3, 0, Math.PI * 2); c.fill();
    } else if (p.source === 'gaze') {
      // Look + pinch reticle: the ring tightens as your fingers close, fills when the pinch lands.
      const close = p.close || 0, ring = p.down ? 7 : (hover ? 12 : 9) - close * 4;
      c.fillStyle = hover || p.down ? '#fff' : 'rgba(255,255,255,.85)'; c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 4;
      c.beginPath(); c.arc(x, y, p.down ? 5 : 3, 0, Math.PI * 2); c.fill();
      if (hover || close > .05 || p.down) { c.strokeStyle = p.down ? '#d6ffe9' : `rgba(255,255,255,${.55 + close * .45})`; c.lineWidth = 2 + close; c.beginPath(); c.arc(x, y, ring, 0, Math.PI * 2); c.stroke(); }
      if (p.dwellProgress > 0) { c.strokeStyle = '#9fe8ff'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 11, -Math.PI / 2, -Math.PI / 2 + p.dwellProgress * Math.PI * 2); c.stroke(); }
    }
    if (p.holdProgress > 0) { c.strokeStyle = '#9fe8ff'; c.lineWidth = 3.5; c.beginPath(); c.arc(x, y, 22, -Math.PI / 2, -Math.PI / 2 + p.holdProgress * Math.PI * 2); c.stroke(); }
    c.restore();
  }
}
