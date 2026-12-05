// A preview with a live track and no picture.
//
// Three builds running, the player's panel said the same thing:
//
//   page 1/3   camera on
//   gesture tilt   face never (20s)   free   frames 0
//   seeing: gesture starting the camera… 0s      ← stale, from before it started
//
// `frames 0` with an empty log. The camera was open and the track was live,
// and every single pass of the frame loop turned round at
//
//   if (video.readyState < 2) return;
//
// before anything was counted, revived or written down — because both
// watchdogs that would have noticed sit below that line. A bare `return` in
// a loop that runs thirty times a second is not a guard, it is a place for a
// fault to live for ever.
//
// Simulated the way it presents: a stream whose track is live while the
// element never produces data.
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
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
await p.waitForTimeout(800);
check((await A(() => window.__autopage.faceFrames)) > 0, "frames are being read to begin with");

// --- The element stops producing data, the track stays live ---------------
await A(() => {
  const v = document.getElementById("camPreview");
  // readyState is read-only, so it is shadowed. The track is untouched and
  // stays live, which is the whole point: every other check still passes.
  Object.defineProperty(v, "readyState", { get: () => 0, configurable: true });
});

const before = await A(() => window.__autopage.faceFrames);
await p.waitForTimeout(1200);
check((await A(() => window.__autopage.faceFrames)) === before,
  "and then stop, with the track still live and nothing else looking wrong");

// --- Which has to be noticed ----------------------------------------------
await p.waitForFunction(
  () => /no data from the preview/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 15000 })
  .then(() => check(true, "the app notices a preview that is not producing anything"))
  .catch(() => check(false, "the app notices a preview that is not producing anything"));

// --- And acted on ----------------------------------------------------------
//
// reviveCamera plays it, and after a few goes hands over to a full restart.
// Either way the camera must come back on its own once the element is well.
await A(() => {
  const v = document.getElementById("camPreview");
  delete v.readyState; // the shadow goes; the element is healthy again
});

await p.waitForFunction(() => {
  const n = window.__autopage.faceFrames;
  window.__was ??= n;
  return n > window.__was;
}, null, { timeout: 30000 })
  .then(() => check(true, "and frames come back without anybody leaving the app"))
  .catch(() => check(false, "and frames come back without anybody leaving the app"));

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/readyState \d/.test(log),
  `and the log says what the element was doing:\n    ${log.split("\n").find((l) => /no data/.test(l)) ?? "(none)"}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a preview with no picture does not sit there for ever");
process.exit(bad || errs.length ? 1 : 0);
