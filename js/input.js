import { DEG, clamp, wrap, yawPitchOf } from './math.js';

const ACTIONABLE = '[data-action],[data-key],[data-drag]';

// One pipeline for every pointer: hand pinch, head-gaze (+ Cardboard button / dwell), mouse and touch.
// Hover only highlights. A click is press+release without travel. Drags capture their target.
export class Input {
  constructor(os) {
    this.os = os; this.pointers = new Map(); this.screenDown = false; this.momentum = [];
    const root = os.root;
    root.addEventListener('pointerdown', e => this.domDown(e));
    addEventListener('pointermove', e => this.domMove(e));
    addEventListener('pointerup', e => this.domUp(e));
    addEventListener('pointercancel', e => this.domUp(e, true));
    root.addEventListener('wheel', e => this.wheel(e), { passive: false });
    root.addEventListener('contextmenu', e => e.preventDefault());
  }

  // ---------- DOM pointer events (touch / mouse / Cardboard button) ----------
  local(e) { const eye = this.os.space.eyes[0]; return { x: e.clientX - eye.x0, y: e.clientY }; }
  domDown(e) {
    if (this.os.pendingPick) { const id = this.os.pendingPick; this.os.pendingPick = null; document.getElementById(id)?.click(); e.preventDefault(); return; }
    if (this.os.vr) { // In the headset the screen tap is the Cardboard trigger: it clicks what you look at.
      this.screenDown = true; const g = this.gaze(); if (g) { g.down = true; this.step(g, performance.now()); }
      e.preventDefault(); return;
    }
    const { x, y } = this.local(e), id = 'dom' + e.pointerId;
    const p = { id, source: e.pointerType === 'mouse' ? 'mouse' : 'touch', x, y, down: true, button: e.button };
    this.pointers.set(id, p); this.pointers.delete('mouse-hover');
    this.os.root.setPointerCapture?.(e.pointerId);
    this.step(p, performance.now());
  }
  domMove(e) {
    if (this.os.vr) return;
    const { x, y } = this.local(e), p = this.pointers.get('dom' + e.pointerId);
    if (p) { p.x = x; p.y = y; return; }
    if (e.pointerType === 'mouse') { const h = this.pointers.get('mouse-hover') || { id: 'mouse-hover', source: 'mouse', down: false }; h.x = x; h.y = y; this.pointers.set(h.id, h); }
  }
  domUp(e, cancel) {
    if (this.os.vr) { if (this.screenDown) { this.screenDown = false; const g = this.pointers.get('gaze'); if (g) { g.down = false; this.step(g, performance.now()); } } return; }
    const p = this.pointers.get('dom' + e.pointerId); if (!p) return;
    const { x, y } = this.local(e); p.x = x; p.y = y; p.down = false; if (cancel && p.cap) p.cap.cancel = true;
    this.step(p, performance.now()); this.clearHover(p); this.pointers.delete(p.id);
  }
  wheel(e) {
    e.preventDefault();
    const { x, y } = this.local(e), hit = this.os.space.pick(x, y);
    const sc = hit?.el?.closest?.('[data-scroll]');
    if (sc && hit) this.scrollTo(hit.panel, sc.dataset.scroll, (hit.panel.app.scroll[sc.dataset.scroll] ?? sc.scrollTop) + e.deltaY);
    else if (!hit) this.os.head.look(-e.deltaX * .002, 0);
  }

  // ---------- virtual pointers ----------
  // Effective targeting mode. "auto" = the hand: a pinch presses exactly where the fingers meet.
  // "gaze" (look + pinch, visionOS style) stays available in Settings.
  mode() { const m = this.os.settings.pointer; return m === 'gaze' ? 'gaze' : 'hand'; }
  gaze() {
    if (!this.os.vr && this.mode() !== 'gaze') { const g = this.pointers.get('gaze'); if (g) { this.clearHover(g); this.pointers.delete('gaze'); } return null; }
    const e = this.os.space.eyes[0];
    let g = this.pointers.get('gaze'); if (!g) { g = { id: 'gaze', source: 'gaze', down: false, x: e.w / 2, y: e.h / 2 }; this.pointers.set('gaze', g); }
    return g;
  }

  update(now, hands) {
    const os = this.os, gazeMode = this.mode() === 'gaze', e = os.space.eyes[0];
    const g = this.gaze();
    const live = new Set(['gaze']);
    if (!gazeMode) for (const h of hands) {
      if (!h.cursor) continue;
      const id = 'hand:' + h.side; live.add(id);
      const p = this.pointers.get(id) || { id, source: 'hand', down: false };
      p.x = h.cursor.x; p.y = h.cursor.y; p.down = h.gesture.pinching; p.hand = h;
      this.pointers.set(id, p);
    }
    if (g) {
      const pinching = hands.filter(h => h.gesture.pinching && h.cursor);
      g.down = this.screenDown || (gazeMode && pinching.length > 0);
      let x = e.w / 2, y = e.h / 2;
      // Look at it, pinch anywhere, then move the pinched hand: the pointer follows the hand from where you looked.
      if (gazeMode && g.down && !this.screenDown) {
        const h = pinching.includes(g.anchorHand) ? g.anchorHand : pinching[0];
        if (h !== g.anchorHand) { g.anchorHand = h; g.anchor = { x: h.cursor.x, y: h.cursor.y }; g.base = { x: g.x ?? x, y: g.y ?? y }; }
        x = g.base.x + (h.cursor.x - g.anchor.x) * 1.5; y = g.base.y + (h.cursor.y - g.anchor.y) * 1.5; g.hand = h;
      } else { g.anchorHand = null; g.hand = null; if (!g.down && g.wasDown) { x = g.x; y = g.y; } } // release where the drag ended
      g.x = x; g.y = y;
      const up = { low: .36, normal: .42, high: .48 }[os.settings.pinch] || .42;
      g.close = gazeMode ? Math.max(0, ...hands.map(h => clamp((up - h.ratio) / .3, 0, 1))) : 0;
      // With hands in view the head reticle stays quiet (no hover, not drawn); it still serves the Cardboard button.
      g.passive = !gazeMode && hands.length > 0 && !this.screenDown && !g.cap;
    }
    this.twoHands(hands);
    for (const p of [...this.pointers.values()]) {
      if (p.source === 'hand' && !live.has(p.id)) { if (p.cap) p.cap.cancel = true; p.down = false; this.step(p, now); this.clearHover(p); this.pointers.delete(p.id); continue; }
      this.step(p, now);
    }
    this.runMomentum(now);
  }

  // Two pinching hands scale the window you are pointing at (spread apart = bigger).
  twoHands(hands) {
    const pin = hands.filter(h => h.gesture.pinching && h.cursor);
    if (pin.length < 2) { if (this.two) { this.two = null; this.os.saveSession(); this.os.changed(); } return; }
    const [a, b] = pin, d = Math.hypot(a.cursor.x - b.cursor.x, a.cursor.y - b.cursor.y);
    if (!this.two) {
      // The window between your hands (or, in look mode, the one you look at); else whichever a hand points at.
      const g = this.pointers.get('gaze'), mid = this.mode() === 'gaze' && g ? g.hit : this.os.space.pick((a.cursor.x + b.cursor.x) / 2, (a.cursor.y + b.cursor.y) / 2);
      const focused = [...this.os.space.panels.values()].filter(p => p.kind === 'window' && !p.closing && p.m[0]?.ok).sort((a, b) => b.focus - a.focus)[0];
      const panel = [mid?.panel, ...[...this.pointers.values()].map(p => p.cap?.panel || p.hit?.panel), focused].find(p => p && p.kind === 'window');
      if (!panel) return;
      for (const p of this.pointers.values()) if (p.cap) { p.cap.cancel = true; p.cap.kind = 'two'; }
      this.two = { panel, d0: Math.max(30, d), s0: panel.scale };
    }
    const t = this.two; t.a = a.cursor; t.b = b.cursor;
    t.panel.scale = clamp(t.s0 * d / t.d0, t.panel.app.minScale || .00045, t.panel.app.maxScale || .0024);
  }

  step(p, now) {
    const sp = this.os.space;
    if (p.passive && !p.down && !p.wasDown) { if (p.hoverEl || p.hoverPanel) this.clearHover(p); p.hit = null; return; }
    const hit = sp.pick(p.x, p.y); p.hit = hit;
    if (p.down && !p.wasDown) this.press(p, hit, now);
    else if (p.down && p.cap) this.drag(p, now);
    else if (!p.down && p.wasDown) this.release(p, now);
    p.wasDown = p.down;
    const target = p.cap?.el || hit?.el?.closest?.(ACTIONABLE) || null;
    this.setHover(p, target, hit);
    if (p.hoverEl && hit && hit.panel === p.hoverPanel && p.source !== 'touch') this.light(p, hit);
    if (p.source === 'gaze' && this.os.settings.dwell && !p.down) this.dwell(p, target, now);
  }

  setHover(p, el, hit) {
    const panel = hit?.panel || p.cap?.panel || null;
    if (p.hoverPanel !== panel) { p.hoverPanel?.els.forEach(e => e.classList.remove('hovered')); panel?.els.forEach(e => e.classList.add('hovered')); p.hoverPanel = panel; }
    if (p.hoverEl === el) return;
    this.clearHover(p, true);
    p.hoverEl = el; p.hoverTwins = el ? this.os.space.twins(el) : [];
    p.hoverTwins.forEach(t => t.classList.add('hov'));
    if (el && (p.source === 'hand' || p.source === 'gaze')) this.os.feedback.hover();
  }
  // visionOS-like hover: a soft light spot that follows the pointer across the hovered control.
  light(p, hit) {
    const el = p.hoverEl, root = hit.panel.els[0]; if (!root.contains(el)) return;
    let x = 0, y = 0, n = el; while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) { x -= a.scrollLeft; y -= a.scrollTop; }
    const hx = Math.round(clamp((hit.u - x) / (el.offsetWidth || 1), 0, 1) * 100) + '%', hy = Math.round(clamp((hit.v - y) / (el.offsetHeight || 1), 0, 1) * 100) + '%';
    if (p.hx === hx && p.hy === hy) return; p.hx = hx; p.hy = hy;
    for (const t of p.hoverTwins) { t.style.setProperty('--hx', hx); t.style.setProperty('--hy', hy); }
  }
  clearHover(p, keepPanel) {
    p.hoverTwins?.forEach(t => t.classList.remove('hov')); p.hoverTwins = []; p.hoverEl = null;
    if (!keepPanel) { p.hoverPanel?.els.forEach(e => e.classList.remove('hovered')); p.hoverPanel = null; }
  }

  dwell(p, target, now) {
    if (!target || target !== p.dwellEl) { p.dwellEl = target; p.dwellStart = now; p.dwellProgress = 0; return; }
    p.dwellProgress = clamp((now - p.dwellStart) / 1300, 0, 1);
    if (p.dwellProgress >= 1) { p.dwellStart = now + 900; p.dwellProgress = 0; this.activate(target, p); }
  }

  rayAngles(p) { return yawPitchOf(this.os.space.ray(p.x, p.y)); }

  press(p, hit, now) {
    const os = this.os, el = hit?.el, panel = hit?.panel || null;
    if (panel) os.space.focus(panel);
    const actionEl = el?.closest?.(ACTIONABLE) || null;
    const c = { panel, el: actionEl, iframe: el?.tagName === 'IFRAME' ? el : null, scroller: el?.closest?.('[data-scroll]') || null, u0: hit?.u, v0: hit?.v, x0: p.x, y0: p.y, lx: p.x, ly: p.y, t0: now, moved: false, kind: 'tap' };
    p.cap = c;
    if (this.two) { c.cancel = true; c.kind = 'two'; return; }
    if (!panel) { c.kind = p.source === 'hand' || p.source === 'gaze' ? 'hold' : 'look'; return; }
    const a = actionEl?.dataset || {};
    if (a.key) { c.kind = 'key'; c.repeat = now + 420; os.keyboard.press(a.key); }
    else if (a.action === 'win.move') { const r = this.rayAngles(p); Object.assign(c, { kind: 'move', ry: r.yaw, rp: r.pitch, py: panel.yaw, pp: panel.pitch, pd: panel.dist, size0: p.hand?.palmPx }); }
    else if (a.action === 'win.resize') { c.kind = 'resize'; c.s0 = panel.scale; }
    else if (a.drag === 'vscroll') this.vscrollStart(c, p, actionEl);
    else if (a.drag) { c.kind = 'scrub'; panel.app.onDrag?.(a.drag, hit, 'start', actionEl); }
    else if (!actionEl && !c.iframe && !c.scroller && panel.kind === 'window') {
      // Pinch on a window's empty area (title, background, margins): drag to move it.
      const r = this.rayAngles(p); Object.assign(c, { kind: 'body', ry: r.yaw, rp: r.pitch, py: panel.yaw, pp: panel.pitch, pd: panel.dist, size0: p.hand?.palmPx });
    }
    if (actionEl) os.space.twins(actionEl).forEach(t => t.classList.add('press'));
  }

  drag(p, now) {
    const os = this.os, c = p.cap, sp = os.space, dx = p.x - c.x0, dy = p.y - c.y0;
    if (!c.moved && Math.hypot(dx, dy) > (p.source === 'hand' ? 22 : 9)) c.moved = true;
    switch (c.kind) {
      case 'look': {
        const f = sp.eyes[0].f; os.head.look((p.x - c.lx) / f, (p.y - c.ly) / f); break;
      }
      case 'hold':
        p.holdProgress = c.moved || c.done ? 0 : clamp((now - c.t0 - 150) / 600, 0, 1);
        if (p.holdProgress >= 1 && !c.done) { c.done = true; p.holdProgress = 0; os.toggleHome(); }
        break;
      case 'body': if (!c.moved) break; c.kind = 'move'; // falls through once the pinch travels
      case 'move': {
        const r = this.rayAngles(p), pn = c.panel;
        pn.yaw = c.py + wrap(r.yaw - c.ry); pn.pitch = sp.clampPitch(c.pp + (r.pitch - c.rp));
        // Bringing the hand towards the camera makes it larger: pull the window closer (and push away).
        if (p.hand && c.size0 && p.hand.palmPx) {
          // damped: only a clear change in hand size moves the window nearer/farther, and gently
          const k = c.size0 / p.hand.palmPx, target = clamp(c.pd * Math.pow(k, .8), .8, 3.5);
          if (Math.abs(k - 1) > .22) pn.dist += (target - pn.dist) * .06;
        }
        break;
      }
      case 'resize': c.panel.scale = clamp(c.s0 * Math.exp((dx + dy) / 380), c.panel.app.minScale || .00045, c.panel.app.maxScale || .0024); break;
      case 'scrub': { const h = sp.pick(p.x, p.y, c.panel); if (h) c.panel.app.onDrag?.(c.el.dataset.drag, h, 'move', c.el); break; }
      case 'key':
        if (c.el?.dataset.key === 'back' && now > c.repeat) { c.repeat = now + 70; os.keyboard.press('back'); }
        break;
      case 'tap':
        if (c.moved && c.iframe && window.IhmuukinNative?.touch) { this.webDragStart(c, p); break; }
        if (c.moved && c.scroller) { c.kind = 'scroll'; c.st0 = c.panel.app.scroll[c.scroller.dataset.scroll] ?? c.scroller.scrollTop; c.vel = 0; c.lastV = c.v0; c.lastT = now; }
        break;
      case 'webdrag': this.webDragMove(c, p, now); break;
      case 'vscroll': this.vscrollMove(c, p, now); break;
      case 'scroll': {
        const h = sp.pick(p.x, p.y, c.panel); if (!h) break;
        const name = c.scroller.dataset.scroll;
        this.scrollTo(c.panel, name, c.st0 - (h.v - c.v0));
        const dt = Math.max(1, now - c.lastT); c.vel = c.vel * .6 + ((h.v - c.lastV) / dt) * .4; c.lastV = h.v; c.lastT = now;
        break;
      }
    }
    c.lx = p.x; c.ly = p.y;
  }

  release(p, now) {
    const c = p.cap; p.cap = null; p.holdProgress = 0; if (!c) return;
    if (c.el) this.os.space.twins(c.el).forEach(t => t.classList.remove('press'));
    if (c.cancel) return;
    if (c.kind === 'tap' && !c.moved) {
      if (c.el) this.activate(c.el, p);
      else if (c.iframe) this.iframeTap(c, p);
    } else if (c.kind === 'scroll' && Math.abs(c.vel) > .15) this.momentum.push({ panel: c.panel, name: c.scroller.dataset.scroll, v: -c.vel * 1000, t: now });
    else if (c.kind === 'webdrag') this.webDragEnd(c, p, now);
    else if (c.kind === 'vscroll') { if (c.web) this.webDragEnd(c, p, now); else this.os.saveSession(); }
    else if (c.kind === 'scrub') { const h = this.os.space.pick(p.x, p.y, c.panel); c.panel.app.onDrag?.(c.el.dataset.drag, h, 'end', c.el); }
    else if (c.kind === 'move' || c.kind === 'resize') { this.os.changed(); this.os.saveSession(); }
  }

  activate(el, p) { this.os.feedback.tap(); this.os.activate(el, p); }

  // Cross-origin page content cannot receive synthetic clicks from a web page. A native shell may provide a tap bridge.
  iframeTap(c, p) {
    const bridge = window.IhmuukinNative; this.lastWebPanel = c.panel;
    if (bridge?.tap) {
      for (const e of this.os.space.active) { const s = this.os.space.screenPoint(c.panel, c.u0, c.v0, e.i); if (s) bridge.tap(s.x, s.y); }
      return;
    }
    this.os.hint('iframe', 'Вэб хуудсан доторх холбоосыг дэлгэцэн дээр хуруугаараа дарна уу. Чимхээд чирвэл гүйлгэнэ.');
  }

  // ---- web pages in the Android app: a live one-finger drag in the left/mono copy, replayed in the right copy ----
  webDragStart(c, p, viaStrip) {
    const n = window.IhmuukinNative, f = c.iframe || c.webEl, s = viaStrip ? this.os.screenRect(c.panel, f, 0) : this.os.space.screenPoint(c.panel, c.u0, c.v0, 0);
    if (!s || document.elementFromPoint(s.x, s.y)?.tagName !== 'IFRAME') { c.kind = 'none'; return; }
    c.kind = viaStrip ? 'vscroll' : 'webdrag'; c.web = { sx: s.x, sy: s.y, x0: p.x, y0: p.y, t0: performance.now(), dx: 0, dy: 0, gain: viaStrip ? -2.5 : 1 };
    n.touch('down', s.x, s.y);
  }
  webDragMove(c, p) {
    const w = c.web; if (!w) return;
    w.dx = c.kind === 'vscroll' ? 0 : (p.x - w.x0) * w.gain; w.dy = (p.y - w.y0) * w.gain;
    window.IhmuukinNative.touch('move', w.sx + w.dx, w.sy + w.dy);
  }
  webDragEnd(c) {
    const w = c.web; if (!w) return; const n = window.IhmuukinNative;
    n.touch('up', w.sx + w.dx, w.sy + w.dy);
    if (this.os.twoEyes && Math.abs(w.dy) > 4) { // replay in the right-eye copy so both eyes show the same scroll
      const f1 = c.panel.els[1]?.querySelector('.b-web iframe'), r = f1 && this.os.screenRect(c.panel, f1, 1);
      if (r && document.elementFromPoint(r.x, r.y)?.tagName === 'IFRAME') setTimeout(() => n.swipe(r.x, r.y - w.dy / 2, 0, w.dy, clamp(performance.now() - w.t0, 120, 400)), 60);
    }
  }
  vscrollStart(c, p, el) {
    c.kind = 'vscroll'; c.track = el; const t = this.os.scrollTarget(c.panel); c.target = t;
    if (t?.type === 'iframe') { c.webEl = t.el; this.webDragStart(c, p, true); return; }
    if (t) this.vscrollMove(c, p);
  }
  vscrollMove(c, p) {
    if (c.web) return this.webDragMove(c, p);
    const t = c.target, h = t && this.os.space.pick(p.x, p.y, c.panel); if (!h) return;
    const s = c.track.parentElement, top = s.offsetTop + c.track.offsetTop, frac = clamp((h.v - top) / c.track.offsetHeight, 0, 1);
    this.scrollTo(c.panel, t.name, frac * (t.el.scrollHeight - t.el.clientHeight));
  }
  scrollTween(panel, name, to) {
    const el = panel.els[0].querySelector(`[data-scroll="${name}"]`); if (!el) return;
    this.tweens = (this.tweens || []).filter(t => !(t.panel === panel && t.name === name));
    this.tweens.push({ panel, name, from: panel.app.scroll[name] ?? el.scrollTop, to: clamp(to, 0, el.scrollHeight - el.clientHeight), t0: performance.now() });
  }
  scrollTo(panel, name, top) {
    const els = panel.els.map(e => e.querySelector(`[data-scroll="${name}"]`)).filter(Boolean); if (!els.length) return;
    const max = Math.max(0, els[0].scrollHeight - els[0].clientHeight);
    top = clamp(top, 0, max); panel.app.scroll[name] = top; els.forEach(e => { e.scrollTop = top; });
  }
  runMomentum(now) {
    this.tweens = (this.tweens || []).filter(t => { const k = clamp((now - t.t0) / 260, 0, 1), e = 1 - Math.pow(1 - k, 3); this.scrollTo(t.panel, t.name, t.from + (t.to - t.from) * e); return k < 1; });
    this.momentum = this.momentum.filter(m => {
      const dt = Math.min(.05, (now - m.t) / 1000); m.t = now; if (!this.os.space.panels.has(m.panel.id)) return false;
      const cur = m.panel.app.scroll[m.name] ?? 0; this.scrollTo(m.panel, m.name, cur + m.v * dt); m.v *= Math.pow(.05, dt);
      return Math.abs(m.v) > 25;
    });
  }
  primary() { return [...this.pointers.values()].find(p => p.source === 'hand') || this.pointers.get('gaze') || null; }
}
