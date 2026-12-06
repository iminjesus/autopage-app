// Not "does it come back" — how long the player stands there.
//
// From the phone, five launches, five successes. Three in 361ms, 397ms and
// 550ms. Two like this:
//
//   22:16:24  — app started —   →  model built in 281ms
//               ... five seconds of nothing ...
//   22:16:29  gave up on a start that outlived its deadline while the app was away
//   22:16:30  camera on (attempt 3, 110ms)
//
// Six seconds from opening the app to the gesture working. Nothing is
// broken in that log and the player is still right that it is unusable:
// six seconds of a dead camera in front of a music stand is the same
// experience as a camera that never starts, and "it recovers eventually"
// is what has been getting reported as broken this whole time.
//
// So the thing to hold is a clock, not an outcome. The first ask after a
// launch hangs — the previous instance of the app has not let go of the
// camera yet — and the question is how quickly the app stops waiting on it.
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

// The first ask hangs and its deadline never fires, which is what a launch
// whose predecessor still holds the camera looks like from in here: the
// timers were frozen across the swap.
await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  let asks = 0;
  const realTimeout = window.setTimeout.bind(window);
  // Deadlines are not delivered while the app is being swapped in. Keyed on
  // a flag rather than on the ask count, because the deadline is created
  // *after* its ask — counting asks meant the freeze was already lifted by
  // the time the thing it was meant to freeze existed, so the first run of
  // this measured the ordinary timeout path and not the clock at all.
  let frozen = true;
  window.setTimeout = (fn, ms, ...rest) =>
    frozen && ms >= 300 ? 0 : realTimeout(fn, ms, ...rest);
  navigator.mediaDevices.getUserMedia = (opts) => {
    if (++asks === 1) return new Promise(() => {}); // the old instance still has it
    frozen = false;
    return real(opts);
  };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

const opened = Date.now();
await p.waitForFunction(() => {
  const t = document.getElementById("camPreview").srcObject?.getVideoTracks?.()[0];
  return window.__autopage.running && t && t.readyState === "live";
}, null, { timeout: 20000 }).catch(() => {});
const took = Date.now() - opened;

check(await A(() => window.__autopage.running), "the camera comes up after a start that hung");

// Three seconds. The old path could not do it: a 2.5s budget that cannot
// tick, plus 1.5s of slack, plus another 1.5s because the watchdog wrote the
// attempt off and then waited a whole further interval before asking again.
check(took < 3000, `and soon enough to be worth having: ${took}ms from the score opening`);

const moved = await A(async () => {
  const v = document.getElementById("camPreview");
  const was = v.currentTime;
  await new Promise((r) => setTimeout(r, 700));
  return v.currentTime !== was;
});
check(moved, "with the picture moving");

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/outlived its \w+ deadline/.test(log), "and the log says the hung ask was written off");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : `a hung first ask costs ${took}ms, not six seconds`);
process.exit(bad || errs.length ? 1 : 0);
