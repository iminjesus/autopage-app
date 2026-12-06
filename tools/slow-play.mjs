// The app killing its own successful starts, and blaming the background.
//
// Twenty-one rounds of this bug, and the line that finally gave it away was
// one the app wrote about itself. From the player's phone, newest last:
//
//   12:36:38  — app started (online) —
//   12:36:38  trying (attempt 1)
//   12:36:39  model built in 264ms (import 21 wasm 4 create 239)
//   12:36:41  gave up on a start that outlived its deadline while the app was away
//   12:36:41  trying (attempt 3)
//   12:36:43  gave up on a start that outlived its deadline while the app was away
//   12:36:43  trying (attempt 4)
//   12:36:45  gave up on a start that outlived its deadline while the app was away
//   12:36:45  trying (attempt 5)
//   12:36:45  camera on (attempt 5, 131ms = model 0 + cam 129, budget 1200, perm granted)
//
// The app was never away. It had just been opened and was on screen the whole
// time, with somebody watching it. And the camera was opening in 131ms.
//
// `startDeadline` was a *per-stage* clock that nothing cleared when the stage
// ended. With the permission granted the camera stage's budget is 1200ms, so
// after the camera answered — in 129ms — that same 1200ms deadline went on
// timing `play()`, the track listeners and the frame-loop install. A slow
// play() is this phone's actual fault, so the watchdog fired exactly when the
// camera had just succeeded: it bumped the token, the attempt discarded the
// live stream it was holding, and no "camera on" and no failure was logged.
// The start simply vanished, three times, and each disappearance was recorded
// as the app having been in the background — which is where five rounds of
// looking at visibilitychange and pagehide went.
//
// So the fault fed itself: the worse play() got, the more certainly the app
// destroyed the working camera underneath it.
//
// Here play() takes 2.5s — past 1200 + 400 of slack, inside the 3000ms the
// play stage now has. The camera must come on, and nothing may be written off.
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

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// First, get the app into the state the player's phone is actually in.
//
// The budget in the log is 1200ms, and that is the *short* budget — the one
// used only once `navigator.permissions.query` has come back granted. On a
// cold first start the query has not resolved yet, so the camera stage gets
// the full 10000ms and a slow play() fits inside it comfortably. Written
// without this wait, this test passed on the broken build: it was measuring
// the wrong budget, which is the fourth time in this project a test has
// quietly tested nothing. So: wait for a real camera, and for the log to
// show the short budget, before arranging anything.
await p.waitForFunction(
  () => /camera on[^\n]*budget 1200[^\n]*perm granted/.test(
    localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 30000 })
  .then(() => check(true, "the app reaches the short budget the player's phone uses"))
  .catch(() => check(false, "the app reaches the short budget the player's phone uses"));

// Now a play() that answers correctly but slowly: 2.5s, past the 1200 + 400
// of slack the watchdog allows, inside the 3000ms the play stage now has.
// Only the first one — the point is a single slow play on a start that is
// otherwise perfectly healthy, which is what the player's phone does.
await p.evaluate(() => {
  window.__slowed = 0;
  const real = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    // Four of them, not one. Slowing a single play let the broken build
    // escape on its next attempt and the test called that a pass — it had
    // reproduced the fault exactly and then scored it green, because the
    // assertions were on "did a camera ever come on" rather than on "did
    // the app throw away a working one". Four means the retry does not
    // rescue it, which is the player's log: five attempts in seven seconds.
    if (window.__slowed++ > 3) return real.call(this);
    return new Promise((done, fail) => {
      setTimeout(() => real.call(this).then(done, fail), 2500);
    });
  };
});

// A restart, which is what every one of the player's attempts was.
await A(() => {
  localStorage.setItem("autopage.startLog", "");
  window.__autopage.stopGesture("the test is arranging a slow play");
  window.__autopage.beginWatching();
});

const began = Date.now();
await p.waitForFunction(
  () => /camera on/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 30000 })
  .then(() => check(true, `the camera comes on through a slow play: ${Date.now() - began}ms`))
  .catch(() => check(false, "the camera comes on through a slow play"));

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");

// The heart of it. The camera opens in milliseconds; the only thing that can
// stop this start is the app writing it off. Matched loosely enough to catch
// the old wording too — the first version of this check only knew the new
// message, so it watched the fault happen and reported green.
const offs = log.match(/gave up on a start that[^\n]*/g) ?? [];
check(offs.length === 0,
  offs.length
    ? `a healthy foreground start is not written off: ${offs.length} were — ${offs[0]}`
    : "a healthy foreground start is not written off");

// And no write-off may ever claim the background it cannot know about.
check(!/while the app was away/.test(log),
  "nothing blames a background that did not happen");

// The camera that opened must be the one running, not a later one that got
// lucky. One slow play, one camera: the stub slowed four and only the first
// should have been spent.
const slowed = await A(() => window.__slowed);
check(slowed === 1, `the first camera is kept rather than retried: ${slowed} play(s)`);

// Not stuck on a progress message either: the player watched "Restarting the
// camera…" sit there permanently, which is what a write-off used to leave.
const shown = await A(() =>
  document.getElementById("driveToast")?.textContent?.trim() ?? "");
check(!/[Ss]tarting the camera/.test(shown), `no stale progress message: "${shown}"`);

// The camera is not "on" because a line said so: the frame loop is running
// and the element has pictures in it. faceFrames is no use here — a fake
// camera has no face in it — so this is the element's own readyState.
check(await A(() => window.__autopage.running), "the frame loop is running");
// Waited for, not sampled. The start no longer blocks on the element having a
// picture — awaiting play() was what stranded attempts and leaked cameras —
// so the picture arrives shortly after the camera is installed rather than
// before it is declared on.
await p.waitForFunction(
  () => document.getElementById("camPreview").readyState >= 2,
  null, { timeout: 15000 })
  .then(() => check(true, "and the preview gets a picture"))
  .catch(() => check(false, "and the preview gets a picture"));

// Nor is a start still sitting in flight behind all that.
check(!(await A(() => window.__autopage.startPending)),
  "no start left hanging in flight");

// The log itself, when something is wrong with it. Printed only then: this
// is the evidence that settles what happened, and it is noise otherwise.
if (bad) console.log("--- start log ---\n" + log + "\n--- end ---");
console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad ? 1 : 0);
