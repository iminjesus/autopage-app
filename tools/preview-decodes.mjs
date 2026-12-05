// A hidden camera preview still has to be a rendered one.
//
// From the player's phone, with the camera fifteen seconds old:
//
//   gesture tilt   face never (15s)   free   frames 0
//   seeing: gesture starting the camera… 0s
//   page 2/3 camera on
//
// `frames 0`. The camera was open, the track was live, the panel said
// "camera on", and the frame loop had never once got as far as reading a
// frame. That is not a camera fault and nothing above it in the loop could
// see anything wrong.
//
// The preview is `hidden`, which is `display: none`, and a video that is not
// rendered is a video Chromium on Android is within its rights to stop
// decoding. The gesture reads its frames straight out of that element. So it
// stays in the rendering tree — two pixels, nearly transparent, in a corner.
//
// Headless Chromium will not reproduce Android's decision to stop decoding,
// so this does not attempt to. What it holds is the property that was
// silently lost and would be silently lost again by anyone tidying the CSS:
// the element is laid out, has a size, and is delivering frames while the
// app considers it hidden.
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

const shown = await A(() => !document.getElementById("camPreview").hidden);
check(!shown, "the preview is hidden, as it is for the whole of a service");

const box = await A(() => {
  const v = document.getElementById("camPreview");
  const s = getComputedStyle(v);
  const r = v.getBoundingClientRect();
  return { display: s.display, w: r.width, h: r.height, opacity: Number(s.opacity) };
});
check(box.display !== "none", `and still rendered rather than display:none: ${box.display}`);
check(box.w > 0 && box.h > 0, `with a real size, so it is laid out: ${box.w}x${box.h}`);
check(box.opacity > 0, `and not fully transparent, which invites the same optimisation: ${box.opacity}`);
check(box.w <= 4 && box.h <= 4, `but small enough that nobody sees it: ${box.w}x${box.h}`);

// --- The thing that actually matters -----------------------------------
//
// Frames reaching the gesture. `frames 0` on the phone is this number.
await p.waitForTimeout(1500);
const first = await A(() => window.__autopage.faceFrames);
await p.waitForTimeout(1500);
const second = await A(() => window.__autopage.faceFrames);
check(first > 0, `the frame loop is reading frames, not standing still: ${first}`);
check(second > first, `and keeps reading them: ${first} -> ${second}`);

const moving = await A(async () => {
  const v = document.getElementById("camPreview");
  const was = v.currentTime;
  await new Promise((r) => setTimeout(r, 700));
  return v.currentTime > was;
});
check(moving, "and the hidden element's own clock is running");

// --- And the message does not outlive what it was about ------------------
await A(() => window.__autopage.stopGesture("the test is checking the message"));
await A(() => { window.__autopage.beginWatching(); });
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
await p.waitForTimeout(400);
const toast = await A(() => {
  const t = document.getElementById("driveToast");
  return t && !t.hidden ? t.textContent.trim() : "";
});
check(!toast, `nothing is left on screen once the camera is up: ${JSON.stringify(toast)}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a hidden preview is still a decoding one");
process.exit(bad || errs.length ? 1 : 0);
