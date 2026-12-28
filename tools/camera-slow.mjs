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
  window.__onlyPlain = false;
  window.__hang = false;
  window.__asked = 0;
  window.__askedFor = [];
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = (opts) => {
    window.__asked++;
    if (window.__refuse) {
      const e = new Error("Permission denied");
      e.name = "NotAllowedError";
      return Promise.reject(e);
    }
    window.__askedFor.push(JSON.stringify(opts?.video ?? null));
    // Nothing at all, ever: the shape the report's log actually has.
    if (window.__hang) return new Promise(() => {});
    // A camera that will only answer the plainest request there is. Asking it
    // for 720p from the front camera gets silence, for ever.
    if (window.__onlyPlain) {
      if (opts?.video !== true) return new Promise(() => {});
      return real({ video: true });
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

// --- A camera that is not slow, but will not answer this question ------------
//
// The second report, with the budget already at the top of its ladder:
//
//   camera FAILED TimeoutError at camera after 9117ms (model 0 cam 9116)
//     budget=10000 permission=granted attempt=7
//
// Ten seconds, permission granted, nothing refused, nothing to show for it.
// A request that does not answer in ten seconds is not a slow camera; waiting
// longer is not the answer to it, and there is nothing longer to wait anyway.
// So once the clock has nothing left to give, the request itself gets
// simpler: 720p from the front camera, then the front camera, then a camera.
await A(() => window.__autopage.stopGesture());
p.removeAllListeners("pageerror");
await p.close();
p = await ctx.newPage();
p.on("pageerror", (e) => errs.push(e.message));
await slowCamera();
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
// At the top of the time ladder already, which is where that phone was.
await A(() => {
  localStorage.setItem("autopage-camera-slow", "6");
  localStorage.removeItem("autopage-camera-ask");
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => Boolean(window.__autopage), null, { timeout: 20000 });
check(await A(() => window.__autopage.camBudget) === 10000,
  `the clock has nothing left to give: ${await A(() => window.__autopage.camBudget)}ms`);

// The app reopens the last score by itself and starts the camera with it, so
// the camera is already up before this can make it difficult. Let that happen
// and then take it away: otherwise the wait below is satisfied by the start
// the reload did, which is how this first passed while measuring nothing.
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 60000 });
await A(() => window.__autopage.stopGesture());
await A(() => { window.__onlyPlain = true; window.__askedFor = []; });
await A(() => { window.__autopage.beginWatching(); });

await p.waitForFunction(() => window.__autopage.running, null, { timeout: 180000 })
  .then(() => check(true, "it gets to a camera that will open, by asking for less"))
  .catch(() => check(false, "it gets to a camera that will open, by asking for less"));

const tried = await A(() => window.__askedFor);
check(tried.some((t) => /1280/.test(t)), `it asked for 720p first: ${tried[0]}`);
check(tried.some((t) => t === "true"), "and plain video in the end");
check(await A(() => localStorage.getItem("autopage-camera-ask")) === "2",
  "the rung it got to is written down, so the next launch starts there");

const ladder = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/asking for front/.test(ladder) && /asking for any camera/.test(ladder),
  "the log names each thing it tried");
if (process.env.DEBUG) {
  console.log("asked for:", tried);
  console.log("ask rung:", await A(() => localStorage.getItem("autopage-camera-ask")));
  console.log(ladder.split("\n").slice(0, 18).join("\n"));
}

// --- A tap does not undo the tap before it -----------------------------------
//
// From the report's log, three times in nine seconds:
//
//   gave up on a start that a tap can ask for the camera and a timer cannot
//   camera retry on a tap
//   trying (attempt 7)
//
// Somebody tapping every three seconds because nothing is happening was
// throwing away a camera request every three seconds — one that had nine
// seconds still to run, and that had to reach its own deadline for the app to
// learn the wait had run out and try asking for something different. Taking
// over a start a *timer* made is still right: it has no user activation and
// cannot succeed where a tap can. Taking over one a tap made is not.
await A(() => window.__autopage.stopGesture());
await A(() => { window.__hang = true; window.__asked = 0; });
await A(() => { window.__autopage.beginWatching(); });
await p.waitForFunction(() => window.__autopage.startPending, null, { timeout: 20000 });

await p.mouse.click(206, 500);
await p.waitForFunction(() => window.__asked >= 2, null, { timeout: 10000 })
  .then(() => check(true, "a tap takes over a start that a timer made"))
  .catch(() => check(false, "a tap takes over a start that a timer made"));

const askedOnce = await A(() => window.__asked);
await p.waitForTimeout(3300); // past the tap rate limit, well short of the budget
await p.mouse.click(206, 500);
await p.waitForTimeout(600);
check(await A(() => window.__asked) === askedOnce,
  `a second tap leaves the first tap's start alone: ${await A(() => window.__asked)} asks, was ${askedOnce}`);
check(/already being asked, with a tap behind it/.test(
  await A(() => localStorage.getItem("autopage.startLog") ?? "")), "and the log says why");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a camera that needs longer is given longer");
process.exit(bad || errs.length ? 1 : 0);
