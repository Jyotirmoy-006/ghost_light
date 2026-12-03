// Ghost Light — marker detection Web Worker (runs on the phone).
// Loads the real js-aruco2 library served from this origin (/vendor). Classic worker.
// Returns ALL raw detections with their hamming distance; the acceptance policy (known ids,
// hamming threshold per dictionary, dedupe, >= 2 markers) lives in shared/seals.js on the
// main thread so it is identical to the tested code. Image data never leaves this worker.

importScripts('/vendor/js-aruco2/cv.js', '/vendor/js-aruco2/aruco.js');

const SUPPORTED = ['ARUCO_MIP_36h12', 'ARUCO'];
let dictionary = 'ARUCO_MIP_36h12';
let detector = null;

function getDetector() {
  if (!detector) detector = new AR.Detector({ dictionaryName: dictionary });
  return detector;
}

self.onmessage = (ev) => {
  const msg = ev.data || {};
  if (msg.config) {
    const d = msg.config.dictionary;
    if (SUPPORTED.includes(d) && d !== dictionary) { dictionary = d; detector = null; }
    self.postMessage({ config: { dictionary } });
    return;
  }
  const { width, height, buffer } = msg;
  const t0 = performance.now();
  let markers = [];
  try {
    markers = getDetector().detect({ width, height, data: new Uint8ClampedArray(buffer) });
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
