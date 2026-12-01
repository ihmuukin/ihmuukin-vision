// MediaPipe Hand Landmarker in a worker. Tries the GPU (WebGL2 on an OffscreenCanvas) first — several
// times faster on phones — and falls back to the CPU (WASM + XNNPACK). Reports per-frame inference time.
self.exports = {};
importScripts('./vendor/vision_bundle.js');
let tracker = null, delegate = 'CPU', files = null, failures = 0, gpuError = '', lastTs = 0;
const model = new URL('./models/hand_landmarker.task', self.location.href).href;

async function create(kind) {
  return exports.HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: model, delegate: kind },
    runningMode: 'VIDEO', numHands: 2,
    // Slightly lower than the defaults so hands are kept through motion blur and dim rooms.
    minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5,
  });
}

async function init(preferGPU) {
  files = await exports.FilesetResolver.forVisionTasks(new URL('./vendor/', self.location.href).href);
  tracker = null;
  if (preferGPU && typeof OffscreenCanvas !== 'undefined') {
    try {
      tracker = await create('GPU'); delegate = 'GPU';
      // Smoke-run once: some drivers create the context but fail on first use.
      const oc = new OffscreenCanvas(64, 64), cx = oc.getContext('2d'); cx.fillStyle = '#777'; cx.fillRect(0, 0, 64, 64);
      const probe = oc.transferToImageBitmap(); tracker.detectForVideo(probe, 1); probe.close(); lastTs = 1;
    } catch (e) { gpuError = String(e?.message || e).slice(0, 160); try { tracker?.close(); } catch { } tracker = null; }
  } else if (preferGPU) gpuError = 'no OffscreenCanvas';
  if (!tracker) { tracker = await create('CPU'); delegate = 'CPU'; }
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try { await init(data.gpu !== false); postMessage({ type: 'ready', delegate, gpuError }); }
    catch (e) { postMessage({ type: 'error', fatal: true, message: String(e.message || e) }); }
    return;
  }
  if (data.type !== 'frame') return;
  let bitmap = data.bitmap;
  try {
    if (data.frame) { // a camera VideoFrame: resize here, off the main thread, and release it at once
      try { bitmap = await createImageBitmap(data.frame, { resizeWidth: data.w, resizeHeight: data.h }); } finally { data.frame.close(); }
    }
    if (!tracker) { postMessage({ type: 'error', message: 'not ready' }); return; }
    const ts = Math.max(data.timestamp, lastTs + 1); lastTs = ts; // MediaPipe needs strictly increasing timestamps
    const t0 = performance.now(), r = tracker.detectForVideo(bitmap, ts), ms = performance.now() - t0;
    failures = 0;
    postMessage({ type: 'result', timestamp: data.timestamp, ms, delegate, hands: r.landmarks.map((points, i) => ({ points, side: r.handedness[i]?.[0]?.categoryName || 'Unknown', score: r.handedness[i]?.[0]?.score || 0 })) });
  } catch (e) {
    // A GPU that fails at run time (context lost, driver bug) is replaced by the CPU path.
    if (delegate === 'GPU' && ++failures >= 2) { try { tracker.close(); } catch { } tracker = null; try { tracker = await create('CPU'); delegate = 'CPU'; } catch { } }
    postMessage({ type: 'error', message: String(e.message || e) });
  } finally { bitmap?.close?.(); }
};
