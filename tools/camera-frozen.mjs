// The deadline that does not tick while the app is away.
//
// From the player's log, the moment they captured as "it isn't working":
//
//   19:13:51  — app started (online) —
//   19:13:51  trying (attempt 1)
//   19:13:51  model built in 214ms (import 20 wasm 4 create 190)
//             ... nothing at all ...
//   19:14:03  gave up on a start that a tap can ask for the camera ...
//   19:14:03  camera on (attempt 3, 197ms = model 1 + cam 194)
//
// The attempt got through the model in 214ms and then sat in the camera
// stage for twelve seconds without its ten-second deadline ever firing. It
// could not fire: deadlines are setTimeouts and setTimeouts do not run while
// the app is in the background, which is exactly where the phone was. So the
// attempt stayed "in flight", and every retry path stands down for an
// attempt in flight — the watchdog, and coming back. A tap rescued it, and
// only because a tap had just been taught to.
//
// Relying on a tap is not a fix. The clock is the thing that keeps time while
// the timers are stopped, so anything that runs afterwards can ask it.
//
// Freezing a real timer is not something Playwright can do, so the freeze is
// simulated the way it actually behaves: setTimeout stops delivering.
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

// A camera that never answers, and a way to stop the clock without stopping
// the interval that has to notice — which is what a backgrounded app is:
// pending work frozen, and then everything running again on the way back.
await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__asked = 0;
  window.__answer = "real";
  navigator.mediaDevices.getUserMedia = (opts) => {
    window.__asked++;
    if (window.__answer === "hang") return new Promise(() => {});
    return real(opts);
  };

  // Deadlines stop being delivered, exactly as they do in the background.
  // Everything else — the retry interval — is left alone, because on the way
  // back it is running again and is the thing that has to catch this.
  const realTimeout = window.setTimeout.bind(window);
  // Anything that could be a stage deadline. The threshold has to track the
  // budget actually in use — it was five seconds, written when the camera
  // stage had ten, and once the stage dropped to 2.5s the freeze stopped
  // covering the very thing it exists to freeze, so the deadline fired
  // normally and the test stopped testing anything. A real background
  // freezes every timer, so erring wide is also the truthful direction.
  window.__freezeDeadlines = () => {
    window.setTimeout = (fn, ms, ...rest) =>
      ms >= 300 ? 0 : realTimeout(fn, ms, ...rest);
  };
  window.__thawDeadlines = () => { window.setTimeout = realTimeout; };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
check(true, "the camera is running to start with");

// --- Away, mid-start, with the deadline frozen ------------------------------
await A(() => window.__autopage.stopGesture("the test is setting up"));
await A(() => { window.__answer = "hang"; window.__freezeDeadlines(); window.__asked = 0; });
await A(() => { window.__autopage.beginWatching(); });

await p.waitForFunction(() => window.__autopage.startPending, null, { timeout: 20000 })
  .then(() => check(true, "a start is in flight, asking a camera that will not answer"))
  .catch(() => check(false, "a start is in flight, asking a camera that will not answer"));

// No fixed wait here any more. It used to sit between the deadline and the
// clock that catches it, which meant the assertion had to be re-tuned every
// time either constant moved — and twice it was not, so the test quietly
// stopped testing anything. What proves the freeze mattered is the log line
// at the end: only the clock writes that one.
check(await A(() => window.__autopage.startPending),
  `a start is in flight with its deadline frozen: ${await A(() => window.__autopage.startAge)}ms old`);

// --- Back, with nobody tapping anything -------------------------------------
//
// No tap, and no visibilitychange either: this phone does not always send one
// on the way in, and that is the whole reason a tap was the only thing that
// worked. The retry watchdog is running again, and it has to be enough.
await A(() => { window.__answer = "real"; window.__thawDeadlines(); });

await p.waitForFunction(() => window.__autopage.startPending === false, null, { timeout: 30000 })
  .then(() => check(true, "the stuck attempt is written off by the clock, with no tap and no visibility event"))
  .catch(() => check(false, "the stuck attempt is written off by the clock, with no tap and no visibility event"));

await p.waitForFunction(() => window.__autopage.running, null, { timeout: 60000 })
  .then(() => check(true, "and the camera comes up on its own"))
  .catch(() => check(false, "and the camera comes up on its own"));

const live = await A(() => {
  const t = document.getElementById("camPreview").srcObject?.getVideoTracks?.()[0];
  return !!t && t.readyState === "live";
});
check(live, "with a live camera on screen, not the wreckage of the one that hung");

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
// The stage is named now, and the background is only blamed when it really
// happened. This test freezes an attempt with no visibility event at all, so
// the honest ending is "with the app on screen" — and that distinction is the
// whole of round twenty-two: the old message asserted the background for every
// expiry there was, including the ones it caused itself in the foreground.
check(/outlived its \w+ deadline by \d+ms with the app on screen/.test(log),
  `and the log says why it was written off:\n    ${log.split("\n").find((l) => /outlived/.test(l)) ?? "(none)"}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a deadline that could not tick is caught by the clock instead");
process.exit(bad || errs.length ? 1 : 0);
