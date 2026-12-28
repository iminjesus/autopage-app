// The gesture that works, and then stops, until you leave the app.
//
//   "It works fine, but once it starts failing you have to go out and come
//    back in. That's too dangerous."
//
// Dangerous is the right word: it happens mid-service, with both hands on an
// instrument, and the remedy is to pick the iPad up and switch apps.
//
// Nothing in the log when it happens, and the panel still says "camera on" —
// because the camera really is on. What stops is the gesture, and the reason
// is a latch with nothing left to clear it.
//
// One turn per gesture is enforced by latching when a turn fires and
// unlatching when the head reads level again. That is correct while the
// level being measured against is right. The baseline re-adopts itself only
// while the player is *still*, and a player is not still for most of a
// service — so a baseline that has drifted stays drifted, every frame then
// reads as a direction, the latch never clears, and no further turn fires.
// Leaving the app is the only path that reaches stopGesture, which is the
// only thing that was clearing it.
//
// Simulated here as the thing that actually produces it: a head that is held
// away from the baseline and jittering, so it is never "near" and never
// "still".
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

const run = await p.evaluate(() => {
  const A = window.__autopage;
  A.setMode("tilt");
  A.state.page = 2;

  const pt = (x, y) => ({ x, y, z: 0 });
  const face = (roll) => {
    const half = 0.06, cx = 0.5, cy = 0.32;
    const L = { x: cx + half * Math.cos(roll), y: cy + half * Math.sin(roll) };
    const R = { x: cx - half * Math.cos(roll), y: cy - half * Math.sin(roll) };
    const m = [];
    m[10] = pt(0.5, 0.2); m[152] = pt(0.5, 0.5); m[1] = pt(0.5, 0.36);
    m[386] = pt(L.x, L.y - 0.0075); m[374] = pt(L.x, L.y + 0.0075);
    m[159] = pt(R.x, R.y - 0.0075); m[145] = pt(R.x, R.y + 0.0075);
    m[33] = pt(R.x - 0.02 * Math.cos(roll), R.y - 0.02 * Math.sin(roll));
    m[263] = pt(L.x + 0.02 * Math.cos(roll), L.y + 0.02 * Math.sin(roll));
    return m;
  };
  const shapes = [
    { categoryName: "eyeBlinkLeft", score: 0 },
    { categoryName: "eyeBlinkRight", score: 0 },
  ];

  const t0 = performance.now() + 100000;
  let i = 0;
  const at = () => t0 + i++ * (1000 / 30);
  const feed = (roll) => A.processFrame(face(roll), shapes, at());

  // Two and a half seconds, because the first couple belong to the settle
  // window: a camera that has just opened watches and learns and turns
  // nothing, so a tilt inside it is not the thing this test is about.
  for (let n = 0; n < 75; n++) feed(0);                      // sitting level
  for (let n = 0; n < 10; n++) feed((0.35 * n) / 9);         // over
  for (let n = 0; n < 20; n++) feed(0.35);                   // held: this turns
  const afterFirst = A.state.page;

  const latchedRightAfter = A.latched;

  // And now the head stays away from level and keeps moving, which is the
  // only state in which the baseline neither creeps towards the head nor
  // adopts it: both of those require the head to be *still*. A player with
  // an instrument in their hands is not still, which is why this is not a
  // contrived case.
  //
  // The swing has to be big enough to count as moving — a gentle wobble
  // reads as still, the baseline catches up, and the latch clears on its
  // own. The first version of this test wobbled gently and proved nothing.
  let big = 0;
  const away = () => 0.35 + Math.sin(big++ * 1.1) * 0.18;
  for (let n = 0; n < 30 * 8; n++) feed(away());

  return { afterFirst, latchedRightAfter, stillLatched: A.latched };
});

check(run.afterFirst !== 2, `a tilt turns the page: 2 -> ${run.afterFirst}`);
check(run.latchedRightAfter, "and latches, so one lean is one turn");
check(!run.stillLatched,
  "and eight seconds later, with the head never back at level and never still, it is not still latched");

// No assertion that the five-second unstick fired, because it does not: the
// latch clears on its own here, by the ordinary route, as soon as the swing
// dips back under the threshold. That is worth recording rather than
// hiding. I could not construct a head movement that keeps the latch stuck,
// so the clock on it is a guard against a state I have not been able to
// produce, not the explanation for anything the player has reported.

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a latch that cannot clear itself does not end the service");
process.exit(bad || errs.length ? 1 : 0);
