// A preview that never starts, as against one that stopped.
//
//   "Going to the home screen and back is fine. Going to another app and
//    back doesn't work."
//
// The difference is that another app may have taken the camera, and what
// comes back is an element that never starts at all — not one that was
// running and got paused. Those want opposite treatment and were getting the
// same: `reviveCamera` calls play() and gives it three goes, two and a half
// seconds apart, before anything asks for a new camera. For a preview that
// has never shown a frame those three goes are ten seconds of nothing, and
// play() was never going to fix it.
//
// Measured here as wall-clock, because "it recovers eventually" is what the
// player has been reporting as broken for a fortnight.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({
  viewport: { width: 412, height: 915 },
  permissions: ["camera"],
});
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn) => p.evaluate(fn);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });

// One camera in the middle that comes back dead: the element is handed a
// stream whose track is live, and never produces a picture. That is what an
// app which has just had the camera leaves behind.
await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__asks = 0;
  window.__deadFrom = 2; // the second camera is the dead one
  navigator.mediaDevices.getUserMedia = async (opts) => {
    const s = await real(opts);
    if (++window.__asks === window.__deadFrom) {
      // Live track, no picture. Shadowed because readyState is read-only.
      const v = document.getElementById("camPreview");
      Object.defineProperty(v, "readyState", { get: () => 0, configurable: true });
      Object.defineProperty(v, "currentTime", { get: () => 0, configurable: true });
      window.__dead = true;
    }
    return s;
  };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
await p.waitForTimeout(900);
check((await A(() => window.__autopage.faceFrames)) > 0, "the first camera shows a picture");

// --- Away to another app, and back to a camera that never starts ----------
await A(() => {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
});
await p.waitForTimeout(300);
const wentDark = Date.now();
await A(() => {
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
});

// The dead camera gets installed, produces nothing, and has to be given up
// on and replaced. The third camera is a real one again.
await p.waitForFunction(() => window.__dead === true, null, { timeout: 20000 })
  .then(() => check(true, "the camera that comes back produces no picture at all"))
  .catch(() => check(false, "the camera that comes back produces no picture at all"));

// It stays dead until the app does something about it — healing it early is
// how the first run of this got 282ms and exercised nothing at all. The
// shadow is on the element, so it survives the app taking a new camera,
// which is exactly the real case: a new stream into a preview that still
// will not start.
await p.waitForFunction(
  () => /never produced a picture/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 15000 })
  .then(() => check(true, "the app gives up on it rather than coaxing it with play()"))
  .catch(() => check(false, "the app gives up on it rather than coaxing it with play()"));
const noticed = Date.now() - wentDark;

// Three play() attempts at two and a half seconds each before anything asks
// for a new camera is over ten seconds. Six is already generous for
// somebody standing at a music stand.
check(noticed < 6000, `and soon: ${noticed}ms from coming back`);

await A(() => {
  window.__deadFrom = 99;
  const v = document.getElementById("camPreview");
  delete v.readyState;
  delete v.currentTime;
});

await p.waitForFunction(() => {
  window.__base ??= window.__autopage.faceFrames;
  return window.__autopage.faceFrames > window.__base + 5;
}, null, { timeout: 30000 })
  .then(() => check(true, "and frames come back once a camera finally works"))
  .catch(() => check(false, "and frames come back once a camera finally works"));
const took = noticed;

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/never produced a picture/.test(log),
  `and the log says which of the two it was:\n    ${log.split("\n").find((l) => /never produced/.test(l)) ?? "(none)"}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : `a preview that never starts is replaced, not coaxed: ${took}ms`);
process.exit(bad || errs.length ? 1 : 0);
