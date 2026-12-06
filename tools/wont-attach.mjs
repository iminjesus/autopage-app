// A source it will not attach to.
//
// Round ten, and the state the log finally shows plainly:
//
//   no data from the preview: readyState 0, paused false, track live
//
// Live track, not muted. Element playing, not paused. Fresh element, fresh
// stream. And `readyState 0` — HAVE_NOTHING — which is a media element that
// has a perfectly good source and has simply never gone and attached to it.
//
// `load()` is the documented way to make one select its resource again, and
// this app had never called it. The two rounds before this one concluded
// instead that the element was beyond help and replaced it; both were
// wrong, and replacing it cost a second and a half each time it happened.
//
// The second thing here is smaller and entirely mine: `replaceWith` on an
// element with no parent does nothing at all, which would leave the app
// holding a detached <video> that can never decode — the same bug once
// more, caused by the fix for it.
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

// readyState stays 0 until load() is called, and then the element behaves.
// The track stays live and unmuted throughout, and the element stays
// playing — every other check this app makes reports health, which is the
// whole difficulty.
await p.evaluate(() => {
  const v = document.getElementById("camPreview");
  window.__loads = 0;
  window.__attached = false;
  Object.defineProperty(v, "readyState", {
    get: () => (window.__attached ? 4 : 0),
    configurable: true,
  });
  const realLoad = v.load.bind(v);
  v.load = () => {
    window.__loads++;
    window.__attached = true; // this is what load() is for
    try { realLoad(); } catch { /* fine */ }
  };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

await p.waitForFunction(
  () => /has not attached to it/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 25000 })
  .then(() => check(true, "an element that will not attach to its source is recognised"))
  .catch(() => check(false, "an element that will not attach to its source is recognised"));

check((await A(() => window.__loads)) > 0,
  `and load() is called, which this app never did: ${await A(() => window.__loads)}`);

await p.waitForFunction(() => {
  window.__base ??= window.__autopage.faceFrames;
  return window.__autopage.faceFrames > window.__base + 5;
}, null, { timeout: 30000 })
  .then(() => check(true, "and frames arrive without replacing the element or the camera"))
  .catch(() => check(false, "and frames arrive without replacing the element or the camera"));

check(!(await A(() => /new preview element/.test(localStorage.getItem("autopage.startLog") ?? ""))),
  "and the element was not thrown away to get there");

// --- And the swap, when it is needed, must actually put it in the page ---
const swapped = await A(() => {
  const v = document.getElementById("camPreview");
  v.remove(); // detached, as a swap of an already-removed element leaves it
  window.__autopage.freshPreview("the test is checking the swap");
  const now = document.getElementById("camPreview");
  return { connected: !!now && now.isConnected, same: now === v };
});
check(swapped.connected && !swapped.same,
  "a replacement element is put into the page even when the old one had been removed");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "an element that will not attach is reloaded, not replaced");
process.exit(bad || errs.length ? 1 : 0);
