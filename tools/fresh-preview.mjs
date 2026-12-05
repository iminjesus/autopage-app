// When a new camera is not enough, a new element.
//
// From the phone, inside five seconds:
//
//   09:02:23  camera on (attempt 3, 96ms)
//   09:02:25  camera off: the preview never produced a picture
//   09:02:25  trying (attempt 4)
//   09:02:26  camera retry on a tap → trying (attempt 5)
//   09:02:28  trying (attempt 6)
//   ...and still   video rs0 t0.0   frames 0
//
// The detection works and the cure does not: every replacement stream is
// equally blind. What does cure it is closing the app and opening it again.
// The difference between those two is not the camera and not the stream —
// it is the <video> element, which a reload rebuilds and a restart does not.
//
// So after a replacement stream has failed to wake it, the element is
// replaced as well. This checks that the element really is a new one, that
// nothing else broke by swapping it, and that frames return.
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

// The element is poisoned, not the camera: whatever stream it is handed, it
// reports nothing. Exactly the state the phone gets into. A *new* element
// is clean, which is the only way out and the thing being tested.
// Poisoned before the camera ever opens, which is the shape on the phone:
// the element is blind from its first frame, not a working one that went
// bad. Poisoning a healthy camera instead makes the app spend three play()
// attempts first, which is a different and much slower path — the first
// version of this test measured that one and reported failure for it.
await p.evaluate(() => {
  const v = document.getElementById("camPreview");
  v.__original = true;
  Object.defineProperty(v, "readyState", { get: () => 0, configurable: true });
  Object.defineProperty(v, "currentTime", { get: () => 0, configurable: true });
  v.__poisoned = true;
});

const died = Date.now();
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

await p.waitForFunction(
  () => /never produced a picture/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 30000 })
  .then(() => check(true, "the app notices the preview is showing nothing"))
  .catch(() => check(false, "the app notices the preview is showing nothing"));

// A new camera lands in the same poisoned element and is just as blind, and
// that is the point: the app has to stop blaming the camera.
await p.waitForFunction(
  () => /new preview element/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 30000 })
  .then(() => check(true, "and after a new stream does not help, builds a new element"))
  .catch(() => check(false, "and after a new stream does not help, builds a new element"));
const swapped = Date.now() - died;

const fresh = await A(() => {
  const v = document.getElementById("camPreview");
  return { original: v.__original === true, poisoned: v.__poisoned === true,
           inline: v.hasAttribute("playsinline"), muted: v.muted, hidden: v.hidden };
});
check(!fresh.original && !fresh.poisoned, "which really is a different element");
check(fresh.inline && fresh.muted, "carrying the attributes a camera preview needs");
check(fresh.hidden, "and still hidden, as it was");

await p.waitForFunction(() => {
  window.__base ??= window.__autopage.faceFrames;
  return window.__autopage.faceFrames > window.__base + 5;
}, null, { timeout: 30000 })
  .then(() => check(true, "and frames come back, with nobody closing the app"))
  .catch(() => check(false, "and frames come back, with nobody closing the app"));

// Two blind cameras at two and a half seconds each, then the swap. Ten is
// generous for that and still far short of "close the app and open it
// again", which is what the player has been doing instead.
check(swapped < 10000, `all of it inside a reasonable wait: ${swapped}ms`);

// A swapped element must still be the one everything else reads from.
check(await A(() => document.getElementById("camPreview") === document.querySelector("video.cam")),
  "and the rest of the app is looking at the same one");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : `a dead preview is rebuilt, not re-fed: ${swapped}ms`);
process.exit(bad || errs.length ? 1 : 0);
