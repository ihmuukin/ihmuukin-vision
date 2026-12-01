import { GestureMachine, LandmarkFilter, handGeometry } from './core.js';

export class Camera {
  constructor(os) { this.os = os; this.stream = null; this.mirror = false; this.starting = null; }
  get video() { return this.os.space.eyes[0].video; }
  get ready() { const v = this.video; return !!this.stream && v.readyState >= 2 && v.videoWidth > 0; }
  start() {
    if (this.stream) return Promise.resolve(true);
    if (this.starting) return this.starting;
    this.starting = (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera API needs HTTPS');
        this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }, audio: false });
        const s = this.stream.getVideoTracks()[0]?.getSettings?.() || {};
        // Rear phone cameras are shown as-is; desktop webcams are mirrored like a mirror.
        this.mirror = s.facingMode ? s.facingMode === 'user' : !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
        await this.attach(); document.body.classList.add('camera-live'); this.os.cameraStarted?.(); return true;
      } catch (e) { this.error = e; this.stop(); return false; } finally { this.starting = null; }
    })();
    return this.starting;
  }
  async attach() {
    for (const e of this.os.space.eyes) {
      const v = e.video;
      if (v.srcObject !== this.stream) v.srcObject = this.stream;
      v.classList.toggle('mirror', this.mirror);
      try { await v.play(); } catch { }
    }
  }
  stop() {
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null;
    for (const e of this.os.space.eyes) e.video.srcObject = null;
    document.body.classList.remove('camera-live');
  }
  // Normalised camera image point -> pixel position inside an eye viewport (object-fit: cover).
  toEye(p, eye) {
    const v = this.video, vw = v.videoWidth || 1280, vh = v.videoHeight || 720, z = this.os.settings.zoom;
    const c = Math.max(eye.w / vw, eye.h / vh) * z, dw = vw * c, dh = vh * c;
    return { x: (eye.w - dw) / 2 + (this.mirror ? 1 - p.x : p.x) * dw, y: (eye.h - dh) / 2 + p.y * dh };
  }
}

// MediaPipe Hand Landmarker (21 points x 2 hands) running locally in a worker.
export class HandTracker {
  constructor(os) {
    this.os = os; this.worker = null; this.ready = false; this.busy = false; this.enabled = false; this.loading = null;
    this.states = new Map(); this.fps = 0; this.count = 0; this.fpsTime = performance.now(); this.lastSubmit = 0; this.lastVideo = -1; this.version = 0;
    this.status = 'Унтраалттай';
  }
  async enable() {
    if (this.enabled) return true;
    if (!await this.os.camera.start()) { this.os.toast('Камер нээгдсэнгүй. Камерын зөвшөөрлийг шалгана уу.'); return false; }
    if (!this.ready) {
      if (!this.loading) {
        this.status = 'Загвар ачаалж байна…'; this.os.toast('Гар таних загварыг ачаалж байна…');
        this.loading = new Promise((resolve, reject) => {
          this.worker = new Worker('./hand-worker.js');
          const timeout = setTimeout(() => reject(Error('Model timeout')), 45000);
          this.worker.onmessage = ({ data }) => {
            if (data.type === 'ready') { clearTimeout(timeout); this.ready = true; resolve(); }
            else if (data.type === 'error') { clearTimeout(timeout); this.busy = false; reject(Error(data.message)); }
            else if (data.type === 'result') { this.busy = false; this.consume(data); }
          };
          this.worker.onerror = e => { clearTimeout(timeout); reject(Error(e.message || 'worker')); };
          this.worker.postMessage({ type: 'init' });
        }).finally(() => { this.loading = null; });
      }
      try { await this.loading; } catch (e) {
        this.worker?.terminate(); this.worker = null; this.ready = false; this.status = 'Алдаа: ' + e.message;
        this.os.toast('Гар таних загвар ачаалагдсангүй.'); return false;
      }
    }
    this.enabled = true; this.status = 'Гараа камерт харуулна уу'; document.body.classList.add('hands-on');
    this.os.toast('Гар таних идэвхтэй · Долоовор ба эрхий хуруугаа чимхэж сонгоно.'); this.os.changed();
    return true;
  }
  disable() {
    this.enabled = false; this.clear(); document.body.classList.remove('hands-on'); this.status = 'Унтраалттай'; this.os.changed();
  }
  clear() { for (const h of this.states.values()) h.gesture.step({ tracked: false, now: performance.now() }); this.states.clear(); this.version++; }
  consume(data) {
    if (!this.enabled || performance.now() - data.timestamp > 400) return;
    const seen = new Set(), s = this.os.settings, v = this.os.camera.video, aspect = (v.videoWidth || 16) / (v.videoHeight || 9);
    for (const raw of data.hands) {
      if (raw.points?.length !== 21) continue;
      // Keep identity by proximity so two hands never swap state machines mid-pinch.
      const near = [...this.states.values()].filter(h => !seen.has(h.side) && h.points)
        .map(h => [h, Math.hypot(h.points[0].x - raw.points[0].x, h.points[0].y - raw.points[0].y)]).sort((a, b) => a[1] - b[1])[0];
      let side = near && near[1] < .25 ? near[0].side : raw.side;
      if (seen.has(side) || (!near && this.states.has(side))) side = raw.side + '2';
      seen.add(side);
      let h = this.states.get(side);
      if (!h) { h = { side, filter: new LandmarkFilter(), gesture: new GestureMachine() }; this.states.set(side, h); }
      h.points = h.filter.apply(raw.points, data.timestamp, s.smoothing);
      h.score = raw.score; h.lastSeen = data.timestamp;
      Object.assign(h, handGeometry(h.points, aspect));
      const sens = { low: [.22, .36], normal: [.28, .42], high: [.34, .48] }[s.pinch] || [.28, .42];
      h.gesture.step({ ratio: h.ratio, now: data.timestamp, down: sens[0], up: sens[1] });
    }
    for (const [side, h] of this.states) if (!seen.has(side)) { h.gesture.step({ tracked: false, now: data.timestamp }); h.lost = true; this.states.delete(side); }
    this.version++; this.count++;
    const now = performance.now(); if (now - this.fpsTime > 1000) { this.fps = this.count * 1000 / (now - this.fpsTime); this.count = 0; this.fpsTime = now; }
    this.status = this.states.size ? this.states.size + ' гар' : 'Гараа камерт харуулна уу';
  }
  active(now) {
    for (const [side, h] of this.states) if (now - h.lastSeen > 300) { h.gesture.step({ tracked: false, now }); this.states.delete(side); this.version++; }
    return [...this.states.values()];
  }
  async update(now) {
    const v = this.os.camera.video, hz = Math.min(this.os.settings.handHz, this.cap || 60);
    if (!this.enabled || !this.ready || this.busy || v.readyState < 2 || now - this.lastSubmit < 1000 / hz || v.currentTime === this.lastVideo || document.hidden) return;
    this.busy = true; this.lastSubmit = now; this.lastVideo = v.currentTime;
    try {
      const w = 480, bitmap = await createImageBitmap(v, { resizeWidth: w, resizeHeight: Math.round(w * v.videoHeight / v.videoWidth) });
      if (!this.enabled) { bitmap.close(); this.busy = false; return; }
      this.worker.postMessage({ type: 'frame', bitmap, timestamp: now }, [bitmap]);
    } catch { this.busy = false; }
  }
  // Test-only path: feed synthetic landmark sets through the same filter + gesture pipeline.
  inject(hands, timestamp = performance.now()) {
    this.consume({ timestamp, hands: hands.map(h => ({ points: h.points, side: h.side || 'Right', score: 1 })) });
  }
}
