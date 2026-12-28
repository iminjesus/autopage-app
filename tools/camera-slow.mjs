// A camera that is slower than the clock it is being timed against.
//
// The report: "starting the camera, tap to..." over and over, on a Samsung
// phone, in a browser tab, with the camera permission already granted. The
// diagnostics said it outright:
//
//   camera FAILED TimeoutError at camera after 1201ms (model 0 cam 1201)
//     budget=1200 permission=granted attempt=9
//   camera FAILED TimeoutError at camera after 2142ms (model 277 cam 1864)
//     budget=1200 permission=granted attempt=2
//
// Permission granted, nothing refused, nothing hung — the camera was answering
// in about 1.5 to 1.9 seconds and the app was giving it 1.2. Every attempt was
// cut off at exactly the budget, for ever: ten attempts in twenty seconds, and
// the phone could never start the gesture again.
//
// The short budget is there for a good reason. Once permission is granted a
// getUserMedia that is going to work normally answers in a few hundred
// milliseconds, so a long wait there is a camera held by another app, and
// waiting ten seconds for it costs the person a page turn. The mistake was
// treating the budget as a fact about cameras rather than a guess about this
// one. So: a timeout with permission granted is read as a camera that was
// still working, and the budget climbs — 1200, 1800, 2700 ... up to the ten
// seconds a refused-or-busy camera gets — and the step is remembered, so a
// slow phone climbs the ladder once in its life and not once per launch.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({
  // The phone it happened on: a tab, not an installed app.
  viewport: { width: 412, height: 915 },
  permissions: ["camera"],
});
let p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// The stub, as a function so it can be reinstalled after a reload. `__delay`
// is how long this camera takes to answer; `__refuse` makes it say no.
const slowCamera = () => p.addInitScript(() => {
  window.__delay = 0;
  window.__refuse = false;
  window.__asked = 0;
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = (opts) => {
    window.__asked++;
    if (window.__refuse) {
      const e = new Error("Permission denied");
      e.name = "NotAllowedError";
      return Promise.reject(e);
    }
    const wait = window.__delay;
    if (!wait) return real(opts);
    return new Promise((res, rej) => setTimeout(() => real(opts).then(res, rej), wait));
  };
});

await slowCamera();
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

const A = (fn) => p.evaluate(fn);

// --- A camera that answers at once -------------------------------------------
//
// First, because it warms the face model. The model is loaded before the
// camera stage's clock starts, so leaving it cold here would let the first
// slow attempt spend its budget on the model instead and pass by accident.
await A(() => window.__autopage.beginWatching());
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 })
  .then(() => check(true, "a camera that answers at once comes up"))
  .catch(() => check(false, "a camera that answers at once comes up"));

check(await A(() => window.__autopage.camBudget) === 1200,
  `and it was given the short budget: ${await A(() => window.__autopage.camBudget)}ms`);
check(await A(() => window.__autopage.camSlow) === 0, "with no steps up the ladder yet");

await A(() => window.__autopage.stopGesture());

// --- The phone in the report --------------------------------------------------
//
// 1600ms: longer than the 1200 it is given, shorter than the 1800 of the next
// rung. One timeout, then it works.
await A(() => { window.__delay = 1600; window.__asked = 0; });
await A(() => { window.__autopage.beginWatching(); });

await p.waitForFunction(() => window.__autopage.camSlow > 0, null, { timeout: 40000 })
  .then(() => check(true, "a camera that runs out of time asks for more of it"))
  .catch(() => check(false, "a camera that runs out of time asks for more of it"));

check(await A(() => window.__autopage.camBudget) === 1800,
  `the budget went up one rung: ${await A(() => window.__autopage.camBudget)}ms`);

await p.waitForFunction(() => window.__autopage.running, null, { timeout: 60000 })
  .then(() => check(true, "and then the slow camera comes up, with no reload and no tap"))
  .catch(() => check(false, "and then the slow camera comes up, with no reload and no tap"));

await p.waitForFunction(() => document.getElementById("camPreview").readyState >= 2, null, { timeout: 20000 })
  .then(() => check(true, "the preview is carrying frames"))
  .catch(() => check(false, "the preview is carrying frames"));

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/asked for longer/.test(log),
  `the start log says what it did:\n    ${log.split("\n").find((l) => /asked for longer/.test(l)) ?? "(none)"}`);

// --- Once in its life, not once per launch ------------------------------------
//
// The whole point of remembering the step. Without it the phone spends the
// first two seconds of every launch failing in exactly the way it failed last
// time, which from the pew is indistinguishable from the bug.
check(await A(() => localStorage.getItem("autopage-camera-slow")) === "1",
  "the step is written down");

await A(() => window.__autopage.stopGesture());
p.removeAllListeners("pageerror");
await p.close();
p = await ctx.newPage();
p.on("pageerror", (e) => errs.push(e.message));
await slowCamera();
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => Boolean(window.__autopage), null, { timeout: 20000 });
check(await A(() => window.__autopage.camBudget) === 1800,
  `a fresh tab starts on the rung it got to: ${await A(() => window.__autopage.camBudget)}ms`);

// --- A refusal is not a slow camera -------------------------------------------
//
// The ladder must only be climbed by the one thing it is for. A camera the
// person said no to, or one another app is holding, already gets the full ten
// seconds; letting those push the rung up would quietly make every start on
// this device slower for ever, for no gain.
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
// Opening a score starts the camera by itself, and a start stands down while
// another is running — so the running one has to go before this asks again.
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
await A(() => window.__autopage.stopGesture());
await A(() => { window.__refuse = true; window.__asked = 0; });
await A(() => { window.__autopage.beginWatching(); });
await p.waitForFunction(() => window.__asked > 0, null, { timeout: 20000 });
await p.waitForTimeout(1500);
check(await A(() => window.__autopage.camSlow) === 1,
  `a refusal leaves the rung alone: ${await A(() => window.__autopage.camSlow)}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a camera that needs longer is given longer");
process.exit(bad || errs.length ? 1 : 0);
