// Drives the card scanner without a camera and without the vision model.
//
// The scanner needs two things a harness does not have: a camera, and an answer from
// POST /api/vision/identify-card, which is a paid model call. Both are replaced inside the
// page, before the app loads:
//
// - getUserMedia returns a canvas stream showing one bright card-shaped rectangle on a dark
//   field, which the scanner's edge detector tracks and then scans on its own.
// - fetch answers identify-card from the fixture passed in. The request never leaves the
//   browser, so no key and no model is involved. Every other request goes through.
//
// window.__scanReplayHits counts the identify calls the stub answered.

const STUB = `
(function () {
  if (window.__scanReplayArmed) return;
  window.__scanReplayArmed = true;
  window.__scanReplayHits = 0;

  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = String(typeof input === 'string' ? input : (input && input.url) || '');
    if (url.includes('/vision/identify-card')) {
      window.__scanReplayHits++;
      return Promise.resolve(new Response(JSON.stringify(window.__scanReplay.identify), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }));
    }
    return realFetch(input, init);
  };

  const fakeCamera = function () {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 360;
    const g = c.getContext('2d');
    const draw = () => {
      g.fillStyle = '#101010';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#f4f0e6';
      g.fillRect(250, 50, 140, 196);
    };
    draw();
    setInterval(draw, 100);
    return Promise.resolve(c.captureStream(30));
  };
  if (navigator.mediaDevices) {
    navigator.mediaDevices.getUserMedia = fakeCamera;
  } else {
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: fakeCamera } });
  }
})();
`;

/**
 * Installs the fake camera and the identify-card answer for every document the driver
 * loads from here on. Selenium Chromium driver (CDP).
 *
 * @param {object} driver
 * @param {object} identify  The CardVisionResult the scanner should receive.
 */
async function armScanReplay(driver, identify) {
  if (driver.__scanReplayArmed) return;
  driver.__scanReplayArmed = true;
  await driver.sendDevToolsCommand('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__scanReplay = ' + JSON.stringify({ identify }) + ';\n' + STUB,
  });
}

/**
 * Lightning Bolt, Magic 2011 #149, as the API resolves it. Deliberately not the catalog's
 * default printing for the card, so a scan that loses the printing shows up as a
 * different set.
 */
const BOLT_M11 = {
  cardName: 'Lightning Bolt',
  collectorNumber: '149',
  setName: 'Magic 2011',
  setCode: 'm11',
  oracleId: '4457ed35-7c10-48c8-9776-456485fdf070',
  scryfallId: 'e768c957-3a1f-42f5-853a-96942f645df5',
  verified: true,
  error: null,
};

module.exports = { armScanReplay, BOLT_M11 };
