// One trip away, not two.
//
//   "Go out once and come back and it doesn't work. So go out and come back
//    again, and it does."
//
// That is a tidy-up happening one trip too late. On the first way out the
// camera is still running, so `gestureTimer` is set and nothing is released:
// the track dies on its own while the app is away, and on the way back the
// frame loop discovers a dead track and asks for a new camera at the one
// moment Android has not finished letting go of the old one. That attempt
// sticks. On the second way out `gestureTimer` is already null and the stuck
// attempt is written off — which is precisely why the second return worked.
//
// The camera being briefly unavailable right after a return is not a bug and
// cannot be fixed from in here; it is simulated below. What has to hold is
// that one trip is enough: the app gets itself back without the player
// having to leave a second time, tap anything, or reload.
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

await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__asked = 0;
  // "busy" is what a camera that has not been let go of yet actually does.
  window.__answer = "real";
  navigator.mediaDevices.getUserMedia = (opts) => {
    window.__asked++;
    if (window.__answer === "busy") {
      const e = new Error("Could not start video source");
      e.name = "NotReadableError";
      return Promise.reject(e);
    }
    if (window.__answer === "hang") return new Promise(() => {});
    return real(opts);
  };
  // The app is not told it is visible again until the test says so, so that
  // "came back" and "the camera is free" can be moved independently.
  window.__setVisibility = (v) => {
    Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
check(true, "the camera is running before the player leaves");

// --- Away ------------------------------------------------------------------
//
// Android ends the track when the app goes; the app is told it is hidden.
await A(() => {
  // Hangs rather than refuses. A refusal comes straight back and the next
  // try is only a retry interval away; a camera the system has not finished
  // letting go of just does not answer, and that is the punishing case —
  // the one where the budget, not the retry interval, sets how long the
  // player stands there.
  window.__answer = "hang";
  window.__setVisibility("hidden");
  document.getElementById("camPreview").srcObject?.getTracks().forEach((t) => t.stop());
});
await p.waitForTimeout(400);

check(!(await A(() => window.__autopage.running)),
  "going away puts the camera down rather than leaving a dead one running");
check(await A(() => window.__autopage.gestureWanted),
  "but the gesture is still wanted — leaving an app is not turning it off");

// --- Back, once ------------------------------------------------------------
//
// The camera is still busy for a moment, the way it is on a real return.
await A(() => { window.__asked = 0; window.__setVisibility("visible"); });
await p.waitForFunction(() => window.__asked > 0, null, { timeout: 10000 })
  .then(() => check(true, "coming back asks for the camera straight away"))
  .catch(() => check(false, "coming back asks for the camera straight away"));

// Let go of it a moment later, as the system does. The ask already in
// flight never answers — nothing can un-hang it — so getting the camera back
// depends entirely on how soon the app gives up on that ask and tries again.
await p.waitForTimeout(1200);
await A(() => { window.__answer = "real"; });

// Six seconds, which is already generous for somebody standing at a stand.
// The point of the number is that it is shorter than the old path could
// manage: a ten-second budget plus a four-second wait is fourteen before the
// second ask. "It recovers eventually" is what the player has been
// describing as broken.
const back = Date.now();
await p.waitForFunction(() => {
  const t = document.getElementById("camPreview").srcObject?.getVideoTracks?.()[0];
  return window.__autopage.running && t && t.readyState === "live";
}, null, { timeout: 6000 })
  .then(() => check(true, `and one trip away is enough, soon enough: ${Date.now() - back}ms`))
  .catch(() => check(false, `and one trip away is enough, soon enough: still nothing after ${Date.now() - back}ms`));

const moved = await A(async () => {
  const v = document.getElementById("camPreview");
  const was = v.currentTime;
  await new Promise((r) => setTimeout(r, 700));
  return v.currentTime !== was;
});
check(moved, "with the picture moving, not a frozen frame from before");

// --- And a start that spans a trip is not left in the way -------------------
await A(() => { window.__answer = "hang"; });
await A(() => window.__autopage.stopGesture("the test is setting up"));
await A(() => { window.__autopage.beginWatching(); });
await p.waitForFunction(() => window.__autopage.startPending, null, { timeout: 15000 });

await A(() => { window.__setVisibility("hidden"); });
await p.waitForTimeout(300);
await A(() => { window.__answer = "real"; window.__setVisibility("visible"); });

await p.waitForFunction(() => window.__autopage.running, null, { timeout: 25000 })
  .then(() => check(true, "a start left hanging across a trip does not block the return"))
  .catch(() => check(false, "a start left hanging across a trip does not block the return"));

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "one trip away is enough");
process.exit(bad || errs.length ? 1 : 0);
