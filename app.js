import { DEG, clamp, lerp } from './js/math.js';
import { Head } from './js/head.js';
import { Space } from './js/space.js';
import { Camera, HandTracker } from './js/camera.js';
import { Input } from './js/input.js';
import { HandViz } from './js/handviz.js';
import { Environment } from './js/environment.js';
import { Keyboard } from './js/keyboard.js';
import { HomeApp, DockApp, ClockApp, EnvApp, SettingsApp, NotesApp, PhotosApp } from './js/apps/base.js';
import { BrowserApp } from './js/apps/browser.js';
import { YouTubeApp, CinemaApp } from './js/apps/media.js';
import { videoID } from './js/core.js';
import { Feedback } from './js/feedback.js';
import { Voice } from './js/voice.js';

const $ = s => document.querySelector(s);
// Older Android WebViews lack roundRect: one missing method must never stop the render loop.
for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) if (C && !C.prototype.roundRect) C.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };
const COARSE = matchMedia('(pointer: coarse)').matches;
const KEY = 'ihmuukin.vision.v5', SESSION = 'ihmuukin.vision.session';
const DEFAULTS = { env: 'passthrough', ipd: 63, depth: 1, lensShift: 0, camFov: 66, zoom: 1, winDist: 1.9, glass: !COARSE, hands: true, pointer: 'auto', sound: true, voiceLang: 'mn-MN', v: 9, pinch: 'normal', occlusion: false, skeleton: false, dwell: false, handHz: 30, smoothing: 2, camRes: 'fhd', handGPU: true, bgDepth: 4, debug: false, ytKey: '', vrRender: 'mirror' };

class VisionOS {
  constructor() {
    this.settings = { ...DEFAULTS };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { }
    if ((this.settings.v || 0) < 6) Object.assign(this.settings, { pointer: 'auto', sound: true, voiceLang: 'mn-MN' }); // v1.1: look + pinch in VR
    if ((this.settings.v || 0) < 7) Object.assign(this.settings, { handHz: 30, camRes: 'fhd', handGPU: true, glass: !COARSE }); // v1.2: phone performance defaults
    if ((this.settings.v || 0) < 8) Object.assign(this.settings, { pointer: 'auto', occlusion: false, v: 8 }); // v1.3: pinch where the fingers meet; no camera-hand cutout
    if ((this.settings.v || 0) < 9) Object.assign(this.settings, { vrRender: 'mirror', v: 9 }); // v1.5: Android app draws one rendered view for both eyes
    this.vr = false; this.mirror = false; this.dim = 0; this.dimNow = 0; this.root = $('#space'); this.hints = new Set();
    this.head = new Head(); this.space = new Space(this, $('#eyes')); this.camera = new Camera(this); this.hands = new HandTracker(this);
    this.handviz = new HandViz(this); this.env = new Environment(this); this.keyboard = new Keyboard(this); this.input = new Input(this); this.feedback = new Feedback(this); this.voice = new Voice(this);
    this.apps = { browser: new BrowserApp(this), youtube: new YouTubeApp(this), cinema: new CinemaApp(this), photos: new PhotosApp(this), notes: new NotesApp(this), clock: new ClockApp(this), env: new EnvApp(this), settings: new SettingsApp(this) };
    this.homeApp = new HomeApp(this); this.dockApp = new DockApp(this);
    this.applyClasses(); this.layout();
    addEventListener('resize', () => this.layout()); addEventListener('orientationchange', () => setTimeout(() => this.layout(), 200));
    addEventListener('keydown', e => this.key(e));
    addEventListener('message', e => this.apps.youtube.onMessage(e));
    document.addEventListener('visibilitychange', () => this.visibility());
    addEventListener('pagehide', () => { this.camera.stop(); this.hands.worker?.terminate(); });
    $('#start-vr').onclick = () => this.start(true);
    $('#start-screen').onclick = () => this.start(false);
    $('#start-hands').checked = this.settings.hands;
    this.share = this.readShare();
    if (window.IhmuukinNative) document.body.classList.add('native');
    // Android app: a pinch landed on a text field inside a web page.
    window.__nativeEdit = () => { const p = this.input.lastWebPanel; if (p && this.space.panels.get(p.id) === p) this.keyboard.openWeb(p); };
    // Android app: result of its check that the right-eye copy really shows the same picture as the left.
    window.__stereo = (state, info) => {
      this.mirrorInfo = state + (info ? ' · ' + info : '');
      if (state === 'fail') { this.mirrorFailed = true; this.setMirror(false); this.toast('Энэ утсанд нэг зурагтай VR тохирсонгүй · хоёр зурагтай горимд шилжлээ.'); }
      this.changed();
    };
    this.fps = 60; this.frames = 0; this.fpsT = performance.now(); this.slow = 0;
    requestAnimationFrame(t => this.frame(t));
  }

  // ---------- lifecycle ----------
  async start(vr) {
    $('#start').hidden = true; document.body.classList.add('started'); this.feedback.unlock();
    const touch = matchMedia('(pointer: coarse)').matches;
    if (vr || touch) { try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch { } }
    if (vr) { try { await screen.orientation?.lock?.('landscape'); } catch { } }
    this.head.enable();
    this.setVR(vr, true);
    this.space.add({ id: 'dock', kind: 'dock', app: this.dockApp, w: this.dockApp.w, h: this.dockApp.h, scale: .00085, dist: 1.25, layer: 1, yaw: 0, pitch: -17.5 * DEG });
    if (!this.restoreSession()) this.openHome();
    let camOK = await this.camera.start();
    if (!camOK) { await new Promise(r => setTimeout(r, 900)); camOK = await this.camera.start(); } // cameras can be slow to release
    if (!camOK) {
      this.toast('Камер нээгдсэнгүй — орчин горимд шилжлээ. HTTPS болон камерын зөвшөөрлийг шалгана уу.');
      // Temporary: not saved, and undone as soon as the camera starts.
      if (this.settings.env === 'passthrough') { this.fallbackEnv = true; this.settings.env = 'night'; this.changed(); }
    }
    this.settings.hands = $('#start-hands').checked; this.save();
    if (camOK && this.settings.hands) this.hands.enable();
    if (this.share) { const s = this.share; this.share = null; setTimeout(() => this.openShared(s), 600); }
    this.changed();
  }
  readShare() {
    const q = new URLSearchParams(location.search), text = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
    const m = text.match(/https?:\/\/\S+/); return m ? m[0] : null;
  }
  openShared(url) { const id = videoID(url); if (id) this.openApp('youtube').play(id); else this.openApp('browser').navigate(url); }
  visibility() {
    if (document.hidden) { this.resume = { cam: !!this.camera.stream, hands: this.hands.enabled }; this.hands.disable(); this.camera.stop(); this.apps.cinema.video.pause(); }
    else if (this.resume) { const r = this.resume; this.resume = null; if (r.cam) this.camera.start().then(ok => { if (ok && r.hands) this.hands.enable(); }); }
  }
  layout() { this.space.layout(); this.handviz.resize(); $('#rotate').hidden = !(this.vr && (this.mirror ? innerWidth * 2 : innerWidth) < innerHeight); }
  // Web VR renders a DOM copy per eye. The Android app instead lays the page out for one eye and draws that
  // same picture for both eyes: identical content in each eye (pages, video, typing) and half the rendering.
  get twoEyes() { return this.vr && !this.mirror; }
  mirrorShift() { const s = this.settings; return s.lensShift + s.ipd / 2000 * s.depth * this.space.eyes[0].f / Math.max(.8, s.winDist); } // per eye, CSS px: lens centring + depth of the window plane
  syncMirror() {
    const n = window.IhmuukinNative; if (!n?.stereo) return;
    let want = this.vr && this.settings.vrRender === 'mirror' && !this.mirrorFailed;
    try { if (want && n.stereoState?.() !== 'ok') want = false; } catch { want = false; }
    const shift = want ? Math.round(this.mirrorShift() * 2) / 2 : 0;
    if (want === this.mirror && shift === this.mirrorSent) return;
    let ok = false; try { ok = !!n.stereo(want, shift); } catch { }
    this.mirrorSent = shift; this.setMirror(want && ok);
  }
  setMirror(on) {
    if (on === this.mirror) return;
    this.mirror = on; if (!on) { this.mirrorSent = null; try { window.IhmuukinNative?.stereo?.(false, 0); } catch { } }
    this.applyClasses(); this.layout(); for (const a of Object.values(this.apps)) a.onVR?.(this.vr); this.changed();
  }
  applyClasses() {
    const b = document.body.classList;
    b.toggle('vr', this.vr); b.toggle('mirror', this.mirror); b.toggle('lite', !this.settings.glass || this.autoLite);
  }

  setVR(on, silent) {
    this.vr = !!on; this.applyClasses(); this.syncMirror(); this.layout();
    try { window.IhmuukinNative?.orientation?.(on ? 'landscape' : 'any'); window.IhmuukinNative?.blockSystemKeyboard?.(!!on); } catch { } // Android app: landscape, no system keyboard in the headset
    if (on) { this.head.enable(); this.camera.attach(); if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => { }); }
    for (const a of Object.values(this.apps)) a.onVR?.(on);
    if (!silent) this.toast(on ? 'VR горим · утсаа VR шилэнд хэвтээ байрлуулна уу' : 'Дэлгэцийн горим');
    this.changed();
  }

  // ---------- windows ----------
  openApp(id) {
    const app = this.apps[id]; if (!app) return null;
    let p = this.space.panels.get(id);
    if (p?.closing) { this.space.remove(p); p = null; }
    if (p) { this.space.focus(p); if (Math.abs(Math.atan2(Math.sin(p.yaw - this.head.yaw), Math.cos(p.yaw - this.head.yaw))) > 45 * DEG) { p.yaw = this.head.yaw; p.pitch = clamp(this.head.pitch, -.3, .3); } }
    else {
      const pitch = clamp(this.head.pitch, -18 * DEG, 18 * DEG) + 2 * DEG, spot = this.space.freeSpot(this.head.yaw, pitch, app.w, this.settings.winDist);
      p = this.space.add({ id, kind: 'window', app, w: app.w, h: app.h, chrome: 76, pad: 96, scale: .001, dist: spot.dist, pitch, yaw: spot.yaw });
      app.onOpen?.(); this.feedback.open();
    }
    this.closeHome(); this.saveSession(); return app;
  }
  closePanel(p) {
    if (!p) return;
    if (this.keyboard.target?.app === p.app) this.keyboard.close();
    p.app.onClose?.(); this.space.close(p); this.feedback.close(); this.changed(); this.saveSession();
  }
  openHome() {
    const old = this.space.panels.get('home'); if (old && !old.closing) return; if (old) this.space.remove(old);
    this.space.add({ id: 'home', kind: 'home', app: this.homeApp, w: this.homeApp.w, h: this.homeApp.h, scale: .00092, dist: 1.6, layer: 1, yaw: this.head.yaw, pitch: clamp(this.head.pitch, -15 * DEG, 15 * DEG) + 3 * DEG });
    document.body.classList.add('home-open'); this.dockApp.invalidate();
  }
  closeHome() { const p = this.space.panels.get('home'); if (p && !p.closing) { this.space.close(p); document.body.classList.remove('home-open'); this.dockApp.invalidate(); } }
  toggleHome() { const p = this.space.panels.get('home'); p && !p.closing ? this.closeHome() : this.openHome(); }
  // Windows come back where you left them (relative to "forward" after recenter).
  saveSession() {
    clearTimeout(this.sessionTimer);
    this.sessionTimer = setTimeout(() => {
      const wins = [...this.space.panels.values()].filter(p => p.kind === 'window' && !p.closing).sort((a, b) => a.focus - b.focus).map(p => ({ id: p.id, yaw: +p.yaw.toFixed(4), pitch: +p.pitch.toFixed(4), dist: +p.dist.toFixed(3), scale: +p.scale.toFixed(6) }));
      const b = this.apps.browser;
      try { localStorage.setItem(SESSION, JSON.stringify({ wins, browser: { url: b.url, hist: b.hist.slice(-20), idx: Math.min(b.idx, 19) } })); } catch { }
    }, 400);
  }
  restoreSession() {
    let s; try { s = JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch { }
    if (!s?.wins?.length) return false;
    const b = this.apps.browser; if (s.browser?.url) Object.assign(b, { url: s.browser.url, hist: s.browser.hist || [s.browser.url], idx: s.browser.idx ?? 0 });
    for (const w of s.wins) { if (!this.apps[w.id]) continue; this.openApp(w.id); const p = this.space.panels.get(w.id); if (p) Object.assign(p, { yaw: w.yaw, pitch: w.pitch, dist: w.dist, scale: w.scale }); }
    this.toast('Өмнөх цонхнуудыг сэргээлээ · Нүүр цэс: доод самбар эсвэл хоосон зайд чимхээд барих');
    return true;
  }
  arrange() {
    const wins = [...this.space.panels.values()].filter(p => p.kind === 'window'); const n = wins.length;
    wins.forEach((p, i) => { p.yaw = this.head.yaw + (i - (n - 1) / 2) * 36 * DEG; p.pitch = 0; p.dist = this.settings.winDist; p.scale = .001; });
  }

  // ---------- actions ----------
  activate(el, pointer) {
    const action = el.dataset.action; if (!action) return;
    const pEl = el.closest('[data-panel]'), panel = pEl && this.space.panels.get(pEl.dataset.panel);
    if (action === 'win.close') return this.closePanel(panel);
    if (action.startsWith('win.scroll:')) return this.scrollWindow(panel, Number(action.slice(11)));
    if (action === 'focus') { panel?.app.onFocus?.(el.dataset.field); return this.keyboard.open(panel.app, el.dataset.field); }
    if (action.startsWith('open:')) return this.openApp(action.slice(5));
    if (action.startsWith('sys:')) return this.system(action.slice(4));
    panel?.app.onAction?.(action, el.dataset, { pointer, el });
  }
  system(cmd) {
    if (cmd === 'home') this.toggleHome();
    else if (cmd === 'recenter') { this.head.recenter(); this.toast('Төвлөрүүллээ · цонхнууд таны урд'); }
    else if (cmd === 'arrange') { this.arrange(); this.saveSession(); }
    else if (cmd === 'voice') this.voice.listen('command');
    else if (cmd === 'vr') this.setVR(!this.vr);
    else if (cmd === 'env') this.setSetting('env', this.settings.env === 'passthrough' ? (this.lastEnv || 'night') : 'passthrough');
    else if (cmd === 'hands') {
      if (this.hands.enabled) { this.hands.disable(); this.settings.hands = false; this.save(); }
      else { this.settings.hands = true; this.save(); this.hands.enable().then(() => this.changed()); }
    }
    this.changed();
  }
  setSetting(k, v) {
    if (k === 'env') this.fallbackEnv = false;
    if (k === 'env' && v !== 'passthrough') this.lastEnv = v;
    this.settings[k] = v; this.save(); this.applyClasses();
    if (k === 'winDist') for (const p of this.space.panels.values()) if (p.kind === 'window') p.dist = v;
    if (k === 'camRes') this.camera.restart();
    if (k === 'handGPU') { this.settings.handTuned = true; this.save(); this.hands.reload().then(() => this.changed()); } // a manual choice wins over auto-tuning
    if (k === 'glass') this.autoLite = false, this.applyClasses();
    if (k === 'vrRender' && v === 'mirror') { this.mirrorFailed = false; try { window.IhmuukinNative?.stereoReset?.(); } catch { } }
    if (['ipd', 'depth', 'lensShift', 'winDist', 'vrRender'].includes(k)) this.syncMirror();
    this.changed();
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.fallbackEnv ? { ...this.settings, env: 'passthrough' } : this.settings)); } catch { } }
  changed() { this.apps.settings.invalidate(); this.apps.env.invalidate(); this.homeApp.invalidate(); this.dockApp.invalidate(); this.keyboard.dirty = true; }
  setDim(v) { this.dim = v; }
  // ---------- right-side scroll strip ----------
  scrollTarget(p) {
    const root = p?.els[0]; if (!root) return null;
    if (window.IhmuukinNative?.swipe) { const f = root.querySelector('.b-web iframe'); if (f && f.offsetParent) return { type: 'iframe', el: f }; }
    for (const el of root.querySelectorAll('[data-scroll]')) if (el.offsetParent && el.scrollHeight > el.clientHeight + 4) return { type: 'own', name: el.dataset.scroll, el };
    return null;
  }
  // On-screen rectangle (centre + height) of an element of a panel, in one eye.
  screenRect(p, el, eye) {
    const root = el.closest('[data-panel]') || p.els[0]; let x = 0, y = 0, n = el; while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) { x -= a.scrollLeft; y -= a.scrollTop; }
    const c = this.space.screenPoint(p, x + el.offsetWidth / 2, y + el.offsetHeight / 2, eye), t = this.space.screenPoint(p, x + el.offsetWidth / 2, y, eye), b = this.space.screenPoint(p, x + el.offsetWidth / 2, y + el.offsetHeight, eye);
    return c && t && b ? { x: c.x, y: c.y, h: Math.abs(b.y - t.y) } : null;
  }
  // Swipe a web page in every eye copy (one after the other: two fingers at once would be a pinch-zoom).
  webSwipe(p, el, dy, ms = 220) {
    const n = window.IhmuukinNative; if (!n?.swipe) return;
    this.space.active.forEach((e, i) => {
      const r = this.screenRect(p, i ? p.els[1].querySelector('.b-web iframe') || el : el, e.i); if (!r) return;
      if (document.elementFromPoint(r.x, r.y)?.tagName !== 'IFRAME') return; // never let a synthetic touch hit our own UI
      setTimeout(() => n.swipe(r.x, r.y - dy / 2, 0, dy, ms), i * (ms + 80));
    });
  }
  scrollWindow(p, dir) {
    const t = this.scrollTarget(p); if (!t) return this.toast('Энэ цонхонд гүйлгэх зүйл алга.');
    if (t.type === 'own') this.input.scrollTween(p, t.name, (p.app.scroll[t.name] ?? t.el.scrollTop) + dir * t.el.clientHeight * .8);
    else { const r = this.screenRect(p, t.el, 0); if (r) this.webSwipe(p, t.el, -dir * r.h * .55); }
  }
  updateScrollbars(now) {
    if (now - (this.sbT || 0) < 120) return; this.sbT = now;
    for (const p of this.space.panels.values()) {
      if (p.kind !== 'window') continue;
      const t = this.scrollTarget(p), key = !t ? 'none' : t.type === 'iframe' ? 'web' : (() => { const el = t.el, max = el.scrollHeight - el.clientHeight, h = Math.max(.12, el.clientHeight / el.scrollHeight); return (h * 100).toFixed(1) + '|' + ((1 - h) * (max ? el.scrollTop / max : 0) * 100).toFixed(1); })();
      if (p.sbKey === key) continue; p.sbKey = key;
      for (const root of p.els) {
        const s = root.querySelector('.vscroll'), th = s?.querySelector('.vthumb'); if (!th) continue;
        s.classList.toggle('none', key === 'none'); s.classList.toggle('web', key === 'web');
        if (key !== 'none' && key !== 'web') { const [h, top] = key.split('|'); th.style.height = h + '%'; th.style.top = top + '%'; } else { th.style.height = '34%'; th.style.top = '33%'; }
      }
    }
  }
  cameraStarted() { if (this.fallbackEnv) { this.fallbackEnv = false; this.settings.env = 'passthrough'; this.changed(); } }
  pickFile(id, pointer) {
    // File choosers need a real screen touch (browser security). A Cardboard button press counts.
    if (navigator.userActivation && !navigator.userActivation.isActive) { this.toast('Файл сонгохын тулд дэлгэцэнд нэг хүрнэ үү (эсвэл VR шилний товч).'); this.pendingPick = id; return; }
    document.getElementById(id).click();
  }
  toast(msg) {
    clearTimeout(this.toastTimer);
    for (const e of this.space.eyes) { e.toast.textContent = msg; e.toast.classList.add('show'); }
    this.toastTimer = setTimeout(() => this.space.eyes.forEach(e => e.toast.classList.remove('show')), 4200);
  }
  hint(key, msg) { if (this.hints.has(key)) return; this.hints.add(key); this.toast(msg); }

  key(e) {
    if (this.keyboard.physical(e)) { e.preventDefault(); return; }
    if (!document.body.classList.contains('started')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { if (this.vr) this.setVR(false); }
    else if (k === 'h') this.toggleHome();
    else if (k === 'm') this.system('voice');
    else if (k === 'r') this.system('recenter');
    else if (k === 'v') this.setVR(!this.vr);
    else if (k === 'arrowleft') this.head.look(.08, 0); else if (k === 'arrowright') this.head.look(-.08, 0);
    else if (k === 'arrowup') this.head.look(0, .06); else if (k === 'arrowdown') this.head.look(0, -.06);
  }

  // ---------- frame loop ----------
  frame(now) {
    requestAnimationFrame(t => this.frame(t)); // scheduled first: an error in one frame can never freeze the app
    const t0 = performance.now();
    try { this.tick(now); }
    catch (e) {
      this.errors = (this.errors || 0) + 1; this.lastError = String(e?.message || e); console.error(e);
      if (!this.errorShown) { this.errorShown = true; this.toast('Алдаа гарсан ч үргэлжилж байна: ' + this.lastError); }
    }
    this.jsMs = (this.jsMs || 0) * .95 + (performance.now() - t0) * .05;
  }
  tick(now) {
    this.head.update();
    this.hands.update(now);
    const hands = this.hands.enabled ? this.hands.active(now) : [];
    const eye0 = this.space.eyes[0];
    for (const h of hands) {
      // Dead reckoning: results arrive at 15–30 Hz and are ~50–150 ms old; move the drawn hand on with its
      // measured velocity (capped) so it stays under the real hand and glides at the display rate.
      const lag = clamp((now - h.lastSeen) / 1000, 0, .12), sp = h.filter?.speed;
      const pts = sp ? h.points.map((p, i) => ({ x: p.x + sp[i].x * lag * .8, y: p.y + sp[i].y * lag * .8, z: p.z })) : h.points;
      h.eyePts = pts.map(p => this.camera.toEye(p, eye0));
      h.alpha = h.missing ? clamp(1 - (now - h.lastSeen - 60) / 260, 0, 1) : 1; // fade out instead of freezing
      const raw = { x: (h.eyePts[4].x + h.eyePts[8].x) / 2, y: (h.eyePts[4].y + h.eyePts[8].y) / 2 }, g = h.gesture;
      // The pinch point is the cursor; it is held still while the fingers close so the target cannot slip.
      const hold = g.phase === 'Pinch candidate' || (g.pinching && now - g.pressTime < 140);
      if (!h.cursor) h.cursor = raw; else if (!hold) h.cursor = { x: lerp(h.cursor.x, raw.x, .55), y: lerp(h.cursor.y, raw.y, .55) };
      h.palmPx = Math.hypot(h.eyePts[5].x - h.eyePts[17].x, h.eyePts[5].y - h.eyePts[17].y);
    }
    // Pointer hit-tests run before this frame's style writes, so elementFromPoint never forces a relayout.
    this.input.update(now, hands);
    this.space.render();
    for (const p of this.space.panels.values()) p.app.frame?.(now);
    this.updateScrollbars(now);
    if (this.keyboard.dirty && this.space.panels.get('keyboard')) { this.keyboard.dirty = false; this.space.paint(this.space.panels.get('keyboard')); }
    this.env.draw();
    this.dimNow += (this.dim - this.dimNow) * .08;
    for (const e of this.space.active) { const o = this.dimNow.toFixed(3); if (e.dim.style.opacity !== o) e.dim.style.opacity = o; }
    const pointers = [...this.input.pointers.values()].filter(p => p.source !== 'mouse' && p.source !== 'touch');
    this.handviz.draw(now, hands, pointers);
    this.stats(now, hands);
  }
  stats(now, hands) {
    this.frames++; this.frameNo = (this.frameNo || 0) + 1;
    if (now - this.fpsT < 1000) return;
    this.fps = this.frames * 1000 / (now - this.fpsT); this.frames = 0; this.fpsT = now;
    if (document.body.classList.contains('started') && this.settings.glass && !this.autoLite) {
      this.slow = this.fps < 24 ? this.slow + 1 : 0;
      if (this.slow >= 4) { this.autoLite = true; this.applyClasses(); this.toast('Хурд сайжруулахын тулд шилэн эффектийг хөнгөрүүллээ.'); }
    }
    // Only throttle hand tracking while rendering is really struggling, and lift it again when it recovers.
    this.lowFps = this.fps < 22 ? (this.lowFps || 0) + 1 : 0;
    this.hands.cap = this.lowFps >= 2 && document.body.classList.contains('started') ? 15 : null;
    this.syncMirror(); // the eye focal length changes once the camera starts: keep the native eye offset in step
    const dbg = this.settings.debug ? [`${this.fps.toFixed(0)} FPS · JS ${this.jsMs.toFixed(1)} ms · ${this.vr ? (this.mirror ? 'VR · нэг зураг' : 'VR · хоёр зураг') : 'mono'}${this.mirrorInfo ? ' (' + this.mirrorInfo + ')' : ''}${this.autoLite || !this.settings.glass ? ' · lite' : ''}${this.errors ? ' · алдаа ' + this.errors + ': ' + this.lastError : ''}`,
      `Гар: ${this.hands.delegate || '-'} · ${this.hands.inferMs.toFixed(0)} ms · ${this.hands.fps.toFixed(0)} Hz · Камер ${this.camera.label}`, this.head.status + ` · yaw ${(this.head.yaw / DEG).toFixed(0)}° pitch ${(this.head.pitch / DEG).toFixed(0)}°`, 'Гар: ' + this.hands.status, ...hands.map(h => `${h.side}: ${h.gesture.phase} · pinch ${h.ratio.toFixed(2)}`)].join('\n') : '';
    for (const e of this.space.eyes) { const el = e.el.querySelector('.dbg'); if (el && el.textContent !== dbg) el.textContent = dbg; }
  }
}

const os = new VisionOS();
// Test hook for local development and the Android app (tests/browser-smoke.cjs, tests/apk-check.cjs); not exposed on the public website.
if (['localhost', '127.0.0.1'].includes(location.hostname) || window.IhmuukinNative) window.__vision = os;
