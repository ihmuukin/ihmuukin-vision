import { GestureMachine, LandmarkFilter, handGeometry } from './core.js';

const MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

export class Camera {
  constructor(os) { this.os = os; this.stream = null; this.mirror = false; this.starting = null; this.fps = 0; this.frames = 0; this.fpsT = performance.now(); }
  get video() { return this.os.space.eyes[0].video; }
  get ready() { const v = this.video; return !!this.stream && v.readyState >= 2 && v.videoWidth > 0; }
  get label() { const v = this.video; return this.ready ? `${v.videoWidth}×${v.videoHeight} · ${Math.round(this.fps)} fps${this.focus ? ' · ' + this.focus : ''}` : 'асаагүй'; }
  start() {
    if (this.stream) return Promise.resolve(true);
    if (this.starting) return this.starting;
    this.starting = (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera API needs HTTPS');
        // Full HD keeps the passthrough sharp when one eye shows a crop of the frame; HD is lighter.
        const fhd = this.os.settings.camRes !== 'hd';
        this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: fhd ? 1920 : 1280 }, height: { ideal: fhd ? 1080 : 720 }, frameRate: { ideal: 30 } }, audio: false });
        const track = this.stream.getVideoTracks()[0], s = track?.getSettings?.() || {};
        // Rear phone cameras are shown as-is; desktop webcams are mirrored like a mirror.
        this.mirror = s.facingMode ? s.facingMode === 'user' : !MOBILE;
        this.tune(track);
        await this.attach(); document.body.classList.add('camera-live'); this.os.cameraStarted?.(); this.count(); return true;
      } catch (e) { this.error = e; this.stop(); return false; } finally { this.starting = null; }
    })();
    return this.starting;
  }
  // Continuous autofocus / exposure / white balance: hands 30–50 cm away stay sharp, which also helps tracking.
  tune(track) {
    try {
      const caps = track?.getCapabilities?.() || {}, adv = {};
      for (const k of ['focusMode', 'exposureMode', 'whiteBalanceMode']) if (caps[k]?.includes?.('continuous')) adv[k] = 'continuous';
      this.focus = adv.focusMode ? 'autofocus' : '';
      if (Object.keys(adv).length) track.applyConstraints({ advanced: [adv] }).catch(() => { this.focus = ''; });
    } catch { }
  }
  count() {
    const v = this.video; if (!v.requestVideoFrameCallback) return;
    const tick = () => { if (!this.stream) return; this.frames++; const n = performance.now(); if (n - this.fpsT >= 1000) { this.fps = this.frames * 1000 / (n - this.fpsT); this.frames = 0; this.fpsT = n; } v.requestVideoFrameCallback(tick); };
    v.requestVideoFrameCallback(tick);
  }
  async restart() { const hands = this.os.hands.enabled; this.stop(); const ok = await this.start(); if (ok && hands && !this.os.hands.enabled) this.os.hands.enable(); return ok; }
  // One <video> holds the stream (decoding + hand frames); both eyes paint it into canvases (Space.drawCamera).
  async attach() {
    const v = this.video;
    for (const e of this.os.space.eyes) if (e.video !== v && e.video.srcObject) e.video.srcObject = null;
    if (v.srcObject !== this.stream) v.srcObject = this.stream;
    try { await v.play(); } catch { }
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

const GRACE = 380; // ms a hand may go undetected before it is dropped (keeps pinches and drags alive)

// MediaPipe Hand Landmarker (21 points x 2 hands) running locally in a worker.
export class HandTracker {
  constructor(os) {
    this.os = os; this.worker = null; this.ready = false; this.busy = false; this.enabled = false; this.loading = null;
    this.states = new Map(); this.fps = 0; this.count = 0; this.fpsTime = performance.now(); this.lastSubmit = 0; this.lastVideo = -1; this.version = 0;
    this.status = 'Унтраалттай'; this.delegate = ''; this.inferMs = 0; this.totalResults = 0;
  }
  async enable() {
    if (this.enabled) return true;
    if (!await this.os.camera.start()) { this.os.toast('Камер нээгдсэнгүй. Камерын зөвшөөрлийг шалгана уу.'); return false; }
    if (!this.ready) {
      if (!this.loading) {
        this.status = 'Загвар ачаалж байна…'; this.os.toast('Гар таних загварыг ачаалж байна…');
        this.loading = new Promise((resolve, reject) => {
          this.worker = new Worker('./hand-worker.js');
          const timeout = setTimeout(() => reject(Error('Model timeout')), 60000);
          this.worker.onmessage = ({ data }) => {
            if (data.type === 'ready') { clearTimeout(timeout); this.ready = true; this.delegate = data.delegate; this.gpuError = data.gpuError || ''; resolve(); }
            else if (data.type === 'error') { this.busy = false; if (data.fatal || !this.ready) { clearTimeout(timeout); reject(Error(data.message)); } }
            else if (data.type === 'result') {
              this.busy = false; this.delegate = data.delegate || this.delegate;
              this.inferMs = this.inferMs ? this.inferMs * .9 + data.ms * .1 : data.ms;
              this.tune(data);
              const rt = performance.now() - data.timestamp; this.rtMs = this.rtMs ? this.rtMs * .9 + rt * .1 : rt;
              this.consume(data);
            }
          };
          this.worker.onerror = e => { clearTimeout(timeout); reject(Error(e.message || 'worker')); };
          this.worker.postMessage({ type: 'init', gpu: this.os.settings.handGPU !== false });
        }).finally(() => { this.loading = null; });
      }
      try { await this.loading; } catch (e) {
        this.worker?.terminate(); this.worker = null; this.ready = false; this.status = 'Алдаа: ' + e.message;
        this.os.toast('Гар таних загвар ачаалагдсангүй.'); return false;
      }
    }
    this.enabled = true; this.status = 'Гараа камерт харуулна уу'; document.body.classList.add('hands-on');
    this.os.toast('Гар таних идэвхтэй (' + (this.delegate === 'GPU' ? 'GPU' : 'CPU') + ') · Эрхий ба долоовор хуруугаа чимхэж сонгоно.'); this.os.changed();
    return true;
  }
  // Phones differ: on first use, time the GPU and (if it is slow) the CPU path, keep the faster one, remember it.
  tune(data) {
    const s = this.os.settings; if (s.handTuned || this.tuning === 'switching') return;
    const t = this.tuning || (this.tuning = { n: 0, sum: 0 }); t.n++;
    if (t.n <= 15) return; // warm-up (shader compilation, caches)
    t.sum += data.ms; if (t.n < 55) return;
    const avg = t.sum / (t.n - 15), d = data.delegate;
    if (d === 'GPU' && !t.cpu && avg > 40) { t.gpu = avg; this.tuning = 'switching'; s.handGPU = false; this.reload().then(() => { this.tuning = { n: 0, sum: 0, gpu: t.gpu, cpu: true }; }); return; }
    if (d === 'CPU' && t.cpu) {
      const useGPU = t.gpu < avg * .85; s.handTuned = true; s.handGPU = useGPU; this.os.save();
      this.os.toast(`Гар таних хурд тохирууллаа: GPU ${Math.round(t.gpu)} мс · CPU ${Math.round(avg)} мс → ${useGPU ? 'GPU' : 'CPU'}`);
      if (useGPU) { this.tuning = 'switching'; this.reload().then(() => { this.tuning = null; }); } else this.tuning = null;
      return;
    }
    s.handTuned = true; this.os.save(); this.tuning = null; // GPU is fast enough (or GPU unavailable): keep it
  }
  disable() {
    this.enabled = false; this.clear(); document.body.classList.remove('hands-on'); this.status = 'Унтраалттай'; this.os.changed();
  }
  async reload() { const on = this.enabled; this.disable(); this.worker?.terminate(); this.worker = null; this.ready = false; if (on) await this.enable(); }
  clear() { for (const h of this.states.values()) h.gesture.step({ tracked: false, now: performance.now() }); this.states.clear(); this.version++; }
  drop(side, h, now) { h.gesture.step({ tracked: false, now }); h.lost = true; this.states.delete(side); this.version++; }
  consume(data) {
    if (!this.enabled || performance.now() - data.timestamp > 600) return;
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
      h.score = raw.score; h.lastSeen = data.timestamp; h.missing = false;
      Object.assign(h, handGeometry(h.points, aspect));
      const sens = { low: [.22, .36], normal: [.28, .42], high: [.34, .48] }[s.pinch] || [.28, .42];
      h.gesture.step({ ratio: h.ratio, now: data.timestamp, down: sens[0], up: sens[1] });
    }
    // A hand missed for a frame or two keeps its last pose and pinch state instead of resetting.
    for (const [side, h] of this.states) if (!seen.has(side)) { if (data.timestamp - h.lastSeen > GRACE) this.drop(side, h, data.timestamp); else h.missing = true; }
    this.version++; this.count++; this.totalResults++;
    const now = performance.now(); if (now - this.fpsTime > 1000) { this.fps = this.count * 1000 / (now - this.fpsTime); this.count = 0; this.fpsTime = now; }
    this.status = this.states.size ? this.states.size + ' гар' : 'Гараа камерт харуулна уу';
  }
  active(now) {
    for (const [side, h] of this.states) if (now - h.lastSeen > GRACE + 120) this.drop(side, h, now);
    return [...this.states.values()];
  }
  async update(now) {
    const v = this.os.camera.video, hz = Math.min(this.os.settings.handHz, this.cap || 60);
    if (this.busy && now - this.lastSubmit > 1500) this.busy = false; // watchdog: never stall on a lost frame
    if (!this.enabled || !this.ready || this.busy || v.readyState < 2 || now - this.lastSubmit < 850 / hz || v.currentTime === this.lastVideo || document.hidden) return;
    this.busy = true; this.lastSubmit = now; this.lastVideo = v.currentTime;
    const w = this.inputW || 384, h = Math.round(w * v.videoHeight / v.videoWidth);
    try {
      // Hand the GPU frame to the worker (it resizes there); fall back to a resized bitmap made here.
      if (typeof VideoFrame === 'function' && this.videoFrames !== false) {
        try { const frame = new VideoFrame(v, { timestamp: Math.round(now * 1000) }); this.worker.postMessage({ type: 'frame', frame, w, h, timestamp: now }, [frame]); return; }
        catch { this.videoFrames = false; }
      }
      const bitmap = await createImageBitmap(v, { resizeWidth: w, resizeHeight: h });
      if (!this.enabled) { bitmap.close(); this.busy = false; return; }
      this.worker.postMessage({ type: 'frame', bitmap, timestamp: now }, [bitmap]);
    } catch { this.busy = false; }
  }
  // Test-only path: feed synthetic landmark sets through the same filter + gesture pipeline.
  inject(hands, timestamp = performance.now()) {
    this.consume({ timestamp, hands: hands.map(h => ({ points: h.points, side: h.side || 'Right', score: 1 })) });
  }
}
