// A camera that never answers, and an app that stops waiting for it.
//
// The report this exists for: "after the update the camera doesn't work, going
// to another app and back doesn't work either, I have to close it and open it
// again." That shape — only a restart clears it — means a piece of state in
// the page is stuck, and a reload is the only thing that wipes it.
//
// It was `starting`. Every retry path checked it and stood down while an
// attempt was in flight, which is right; but no attempt had a time limit. A
// dynamic import, a 3.7MB model fetch and getUserMedia can each hang for ever,
// and when one did, `starting` stayed set for ever and every retry stood down
// for ever with it. The watchdog stood down. The touch retry stood down.
// Coming back from another app did nothing, because the handler only resumed a
// camera that was already running.
//
// getUserMedia is the one of the three that can be made to hang on demand
// here, and it is also the realistic one: another app holding the camera.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({
  viewport: { width: 834, height: 1194 },
  permissions: ["camera"],
});
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });

// One place that counts every ask, so "it asked again" can be told apart from
// "it is still waiting on the ask it made twenty minutes ago". The counting
// has to survive giving the camera back, which is why it wraps rather than
// being thrown away with the stub.
await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__asked = 0;
  window.__answer = "hang";
  // Every stream this ever hands out, kept so the end of the test can count
  // how many of them are still running. A leaked camera is invisible from
  // the video element — it is only visible from here.
  window.__streams = [];
  const give = async (opts) => {
    const s = await real(opts);
    window.__streams.push(s);
    return s;
  };
  navigator.mediaDevices.getUserMedia = (opts) => {
    window.__asked++;
    if (window.__answer === "hang") return new Promise(() => {});
    if (window.__answer === "busy") {
      // What another app holding the camera actually throws. Not a refusal:
      // the gesture is still wanted, it just cannot have the camera yet.
      const e = new Error("Could not start video source");
      e.name = "NotReadableError";
      return Promise.reject(e);
    }
    if (window.__answer === "slow") {
      // Answers, but long after the attempt that asked has been written off.
      return new Promise((res) => setTimeout(() => res(give(opts)), 9000));
    }
    return give(opts);
  };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

const A = (fn) => p.evaluate(fn);
const st = () => A(() => ({
  running: window.__autopage.running,
  wanted: window.__autopage.gestureWanted,
  pending: window.__autopage.startPending,
  age: window.__autopage.startAge,
  asked: window.__asked,
}));

// --- A camera held by another app, over and over ------------------------------
//
// The watchdog used to allow five attempts, four seconds apart, and then stop
// for good: twenty seconds of a camera being busy cost the gesture the whole
// service, with nothing left in the page that would ever try again. Here the
// camera is busy for well past those five, and then it is free — with nobody
// touching the screen and nobody switching apps, because the point is that
// the app gets there on its own.
await A(() => { window.__answer = "busy"; });
await A(() => window.__autopage.beginWatching());

await p.waitForFunction(() => window.__autopage.retries > 5, null, { timeout: 60000 })
  .then(() => check(true, "it is still trying after the first five attempts"))
  .catch(() => check(false, "it is still trying after the first five attempts"));

let s = await st();
check(!s.running, "and the camera is still not up, because it is busy");
check(s.wanted, "the gesture is still wanted — busy is not a refusal");

await A(() => { window.__answer = "real"; });
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 60000 })
  .then(() => check(true, "when the camera comes free it starts by itself, with no reload and no tap"))
  .catch(() => check(false, "when the camera comes free it starts by itself, with no reload and no tap"));

await A(() => window.__autopage.stopGesture());

// --- A camera that never answers at all ---------------------------------------
//
// The worse one, and the one that matches the report. A rejection at least
// ends the attempt; a promise that never settles leaves `starting` set, and
// every retry path in the app stands down while it is.
// Not awaited, on purpose. beginWatching awaits the start, so awaiting it
// here would park the test for the whole sixty seconds and it would be
// looking at the state after the write-off rather than before it — which is
// how this test first passed the phase it was meant to fail.
await A(() => { window.__answer = "hang"; window.__asked = 0; });
await A(() => { window.__autopage.beginWatching(); });
await p.waitForFunction(() => window.__asked > 0, null, { timeout: 20000 });
await p.waitForTimeout(500);

s = await st();
check(!s.running, "the camera does not come up, because it never answers");
check(s.pending, "and the app is sitting on an attempt that will never finish");
check(s.wanted, "the gesture is still wanted — this is not a refusal");

// --- Coming back from another app ---------------------------------------------
//
// The user's own remedy, and the one that did nothing. Let the attempt go
// stale, give the camera back, and come back to the app.
await p.waitForTimeout(5200); // longer than STALE_START_MS
await A(() => { window.__answer = "real"; });
check((await st()).pending, "the stuck attempt is still in flight — a working camera alone does not clear it");

const asked = (await st()).asked;
await p.evaluate(() => {
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
});

await p.waitForFunction(() => window.__autopage.startPending === false || window.__autopage.running, null, { timeout: 5000 })
  .then(() => check(true, "coming back to the app writes the stuck attempt off"))
  .catch(() => check(false, "coming back to the app writes the stuck attempt off"));

// Snapshotted here, where it happened. Asserted at the end of the test it was
// measuring nothing: the log keeps 24 lines, and the six-second wait below
// runs enough further attempts to push the write-off out of the window. It
// only ever passed because the build was writing off healthy starts every two
// seconds, so a "gave up" line was always among the newest few. Fixing that
// bug is what revealed this one.
const atWriteOff = await A(() => localStorage.getItem("autopage.startLog") ?? "");

await p.waitForFunction(() => document.getElementById("camPreview").readyState >= 2, null, { timeout: 40000 })
  .then(() => check(true, "and the camera actually comes up, with no reload"))
  .catch(() => check(false, "and the camera actually comes up, with no reload"));

s = await st();
check(s.running, "the gesture loop is running");
check(s.asked > asked, `and it asked the camera again rather than waiting on the old ask: ${asked} -> ${s.asked}`);

const sameStream = await A(async () => {
  const v = document.getElementById("camPreview");
  const before = v.srcObject;
  try { await window.__autopage.startGesture(); } catch { /* nothing to start */ }
  return v.srcObject === before && !!before;
});
check(sameStream, "a start on a camera that is already running leaves it alone");

// --- One camera, not two ------------------------------------------------------
//
// The subtle half of writing an attempt off: the thing it was waiting on may
// still answer, minutes later, and it must not install itself behind the back
// of the attempt that replaced it. Two landmarkers, two streams and two frame
// loops, with only one of each ever stopped, is a worse bug than the one being
// fixed — and it is invisible from the video element, because the element only
// ever shows one of them.
//
// So: a camera that answers after nine seconds, written off at five.
await A(() => window.__autopage.stopGesture());
await A(() => { window.__answer = "slow"; window.__streams = []; });
await A(() => { window.__autopage.beginWatching(); });
await p.waitForFunction(() => window.__autopage.startPending, null, { timeout: 20000 });

await p.waitForTimeout(5200); // past STALE_START_MS, well short of the answer
await A(() => { window.__answer = "real"; });
await p.evaluate(() => {
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
});
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 })
  .then(() => check(true, "the replacement camera comes up while the slow one is still coming"))
  .catch(() => check(false, "the replacement camera comes up while the slow one is still coming"));

const live = () => A(() => window.__streams.filter(
  (s) => s.getVideoTracks().some((t) => t.readyState === "live")).length);
const fast = await A(() => window.__streams.indexOf(document.getElementById("camPreview").srcObject));

await p.waitForTimeout(6000); // let the written-off attempt answer
check(await A(() => window.__streams.length) > 1,
  "the attempt that was written off did answer in the end");
check((await live()) === 1, `and only one camera is left running: ${await live()} live`);
check(await A(() => window.__streams.indexOf(document.getElementById("camPreview").srcObject)) === fast,
  "the one on screen is still the replacement, not the straggler");

// --- And the log says what happened ------------------------------------------
//
// Next time it goes wrong at church, the Setup panel has to be able to say
// why, because nobody is going to be holding a laptop.
// Either form will do, because either one says the hung attempt was dealt
// with: its own stage clock timing out ("camera FAILED TimeoutError at
// camera"), or the come-back handler writing it off ("gave up on a start").
// Once the camera stage's deadline stopped being left running over play(),
// the stage clock started catching these itself and the come-back path had
// nothing left to write off — so insisting on "gave up" was insisting on a
// worse log line than the one the app now produces.
const dealt = atWriteOff.split("\n").find(
  (l) => /gave up on a start|FAILED TimeoutError at camera/.test(l));
check(Boolean(dealt), `the start log records the write-off:\n    ${dealt ?? "(none)"}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a camera that never answers no longer needs a restart");
process.exit(bad || errs.length ? 1 : 0);
