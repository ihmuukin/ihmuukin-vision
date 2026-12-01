import { DEG, clamp, qMul, qAxis, qEulerYXZ, qYawPitch, heading } from './math.js';

// 3DoF head orientation from the phone gyroscope (deviceorientation), with drag-to-look fallback.
export class Head {
  constructor() {
    this.sensorQ = null; this.q = [0, 0, 0, 1]; this.offset = 0; this.dragYaw = 0; this.dragPitch = 0;
    this.enabled = false; this.last = 0; this.yaw = 0; this.pitch = 0;
    this.onOrient = e => {
      if (e.alpha == null || e.beta == null) return;
      const orient = (screen.orientation?.angle ?? window.orientation ?? 0) * DEG;
      let q = qEulerYXZ(e.beta * DEG, e.alpha * DEG, -(e.gamma || 0) * DEG);
      q = qMul(q, [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
      q = qMul(q, qAxis(0, 0, 1, -orient));
      const first = !this.sensorQ; this.sensorQ = q; this.last = performance.now();
      if (first) this.recenter();
    };
  }
  async enable() {
    if (this.enabled) return true;
    if (typeof DeviceOrientationEvent === 'undefined') return false;
    try { if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') return false; } catch { return false; }
    addEventListener('deviceorientation', this.onOrient); this.enabled = true; return true;
  }
  get sensing() { return !!this.sensorQ && performance.now() - this.last < 1500; }
  get status() { return this.sensing ? 'Гироскоп · 3DoF' : 'Чирж эргүүлэх'; }
  update() {
    this.q = this.sensing ? qMul(qAxis(0, 1, 0, this.dragYaw - this.offset), this.sensorQ) : qYawPitch(this.dragYaw, this.dragPitch);
    const h = heading(this.q); this.yaw = h.yaw; this.pitch = h.pitch;
  }
  recenter() { if (this.sensorQ) this.offset = heading(this.sensorQ).yaw; this.dragYaw = 0; this.dragPitch = 0; }
  look(dYaw, dPitch) { this.dragYaw += dYaw; this.dragPitch = clamp(this.dragPitch + dPitch, -80 * DEG, 80 * DEG); }
}
