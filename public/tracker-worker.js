// Ghost Light — marker detection Web Worker (runs on the phone).
// Loads the real js-aruco2 library served from this origin (/vendor). Classic worker.
// Returns ALL raw detections with their hamming distance; the acceptance policy (known ids,
// hamming threshold per dictionary, dedupe, >= 2 markers) lives in shared/seals.js on the
// main thread so it is identical to the tested code. Image data never leaves this worker.
// Two inputs: raw RGBA buffers (classic path) or an ImageBitmap (fast path): the worker
// rotates and scales it on an OffscreenCanvas and reads the pixels itself, so the main
// thread does no getImageData readback.

importScripts('/vendor/js-aruco2/cv.js', '/vendor/js-aruco2/aruco.js');

const SUPPORTED = ['ARUCO_MIP_36h12', 'ARUCO'];
let dictionary = 'ARUCO_MIP_36h12';
let detector = null;
let canvas = null, ctx = null;

function getDetector() {
  if (!detector) detector = new AR.Detector({ dictionaryName: dictionary });
  return detector;
}

// rotate (0/90/270) and scale the bitmap into a pw x ph upright portrait image
function readBitmap(bitmap, rot, pw, ph) {
  if (!canvas || canvas.width !== pw || canvas.height !== ph) {
    canvas = new OffscreenCanvas(pw, ph);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  ctx.save();
  if (rot === 90) { ctx.translate(pw, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(bitmap, 0, 0, ph, pw); }
  else if (rot === 270) { ctx.translate(0, ph); ctx.rotate(-Math.PI / 2); ctx.drawImage(bitmap, 0, 0, ph, pw); }
  else ctx.drawImage(bitmap, 0, 0, pw, ph);
  ctx.restore();
  bitmap.close();
  return ctx.getImageData(0, 0, pw, ph);
}

self.postMessage({ caps: { offscreen: typeof OffscreenCanvas === 'function' } });

self.onmessage = (ev) => {
  const msg = ev.data || {};
  if (msg.config) {
    const d = msg.config.dictionary;
    if (SUPPORTED.includes(d) && d !== dictionary) { dictionary = d; detector = null; }
    self.postMessage({ config: { dictionary } });
    return;
  }
  const t0 = performance.now();
  let image, width, height;
  try {
    if (msg.bitmap) {
      image = readBitmap(msg.bitmap, msg.rot, msg.pw, msg.ph);
      width = msg.pw; height = msg.ph;
    } else {
      width = msg.width; height = msg.height;
      image = { width, height, data: new Uint8ClampedArray(msg.buffer) };
    }
  } catch (e) {
    self.postMessage({ error: `readback: ${e}`, width: msg.pw || msg.width, height: msg.ph || msg.height });
    return;
  }
  let markers = [];
  try {
    markers = getDetector().detect(image);
  } catch (e) {
    self.postMessage({ error: String(e), width, height });
    return;
  }
  self.postMessage({
    width, height, dictionary,
    markers: markers.map((m) => ({
      id: m.id,
      hd: m.hammingDistance,
      corners: m.corners.map((c) => ({ x: c.x, y: c.y })),
    })),
    ms: performance.now() - t0,
  });
};
