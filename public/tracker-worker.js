// Ghost Light — marker detection Web Worker (runs on the phone).
// Loads the real js-aruco2 library served from /vendor. Classic worker (importScripts).

importScripts('/vendor/js-aruco2/cv.js', '/vendor/js-aruco2/aruco.js');

let detector = null;
function getDetector() {
  if (!detector) {
    detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12' });
  }
  return detector;
}

self.onmessage = (ev) => {
  const { width, height, buffer } = ev.data;
  const t0 = performance.now();
  const image = { width, height, data: new Uint8ClampedArray(buffer) };
  let markers = [];
  try {
    markers = getDetector().detect(image);
  } catch (e) {
    self.postMessage({ error: String(e) });
    return;
  }
  const dt = performance.now() - t0;
  self.postMessage({
    markers: markers.map((m) => ({
      id: m.id,
      hd: m.hammingDistance,
      corners: m.corners.map((c) => ({ x: c.x, y: c.y })),
    })),
    ms: dt,
  });
};
