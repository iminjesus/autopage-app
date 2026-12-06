// readyState 0, paused true.
//
// The line that ended it, from the player's phone:
//
//   no data from the preview: readyState 0, paused true
//   new preview element: a new stream did not wake the old element
//   camera off: the preview never produced a picture
//   ... attempts 4 through 11, in nine seconds, all of it ...
//
// The element was not broken, not blind, not waiting on a camera. It was
// *paused*. `play()` is the whole of the cure, and the round before this one
// had just taken `play()` away from exactly this case — on the reasoning
// that an element which has never shown a picture will not be talked round
// by it. True of a preview the browser has given up on; false of one that
// nobody ever started; and it removed the only remedy the second kind has.
//
// So: a paused preview is played, before any conclusion is drawn about it,
// and a play() that leaves the element paused is a failure rather than a
// success with an AbortError in it.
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

// Every play() is swallowed and the element left paused, exactly as an
// aborted one does. Counted, so "it tried again" can be told from "it gave
// up". The real element is restored once the app has had to cope.
await p.evaluate(() => {
  const v = document.getElementById("camPreview");
  window.__plays = 0;
  window.__realPlay = HTMLMediaElement.prototype.play;
  window.__refuse = true;
  HTMLMediaElement.prototype.play = function () {
    window.__plays++;
    if (!window.__refuse) return window.__realPlay.call(this);
    // Resolves, like a play that was superseded, and leaves it paused.
    return Promise.resolve();
  };
  Object.defineProperty(v, "paused", { get: () => window.__refuse, configurable: true });
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// --- It has to notice the pause, and say so ------------------------------
await p.waitForFunction(
  () => /preview was paused/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 25000 })
  .then(() => check(true, "a paused preview is recognised as paused"))
  .catch(() => check(false, "a paused preview is recognised as paused"));

check((await A(() => window.__plays)) > 1,
  `and played rather than written off: ${await A(() => window.__plays)} attempts`);

// --- And the log admits the preview never played -------------------------
//
// This used to be asserted on the "camera on" line, which carried a PLAY
// note taken from the awaited play(). Nothing awaits play() any more: doing
// so stranded attempts on a promise that never settles and leaked a live
// camera every time. The admission now comes from the frame loop, which is
// the only thing that can see whether the element is actually producing
// pictures — and it is a better witness, because it keeps watching.
const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
const said = log.split("\n").find((l) => /preview was paused|PLAY /.test(l));
check(Boolean(said),
  `the log admits the preview never played:\n    ${said ?? "(none)"}`);

// --- Once it will play, everything comes back ----------------------------
await A(() => {
  window.__refuse = false;
  HTMLMediaElement.prototype.play = window.__realPlay;
  const v = document.getElementById("camPreview");
  delete v.paused;
});

await p.waitForFunction(() => {
  window.__base ??= window.__autopage.faceFrames;
  return window.__autopage.faceFrames > window.__base + 5;
}, null, { timeout: 40000 })
  .then(() => check(true, "and frames arrive once it will play, with nobody closing the app"))
  .catch(() => check(false, "and frames arrive once it will play, with nobody closing the app"));

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a paused preview gets played, not diagnosed");
process.exit(bad || errs.length ? 1 : 0);
