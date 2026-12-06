// A live track that hands over nothing.
//
// Round nine of the same report, and the log that named it:
//
//   no data from the preview: readyState 0, paused false
//   new preview element: a new stream did not wake the old element
//   camera off: the preview never produced a picture
//   ... attempts 8 through 15, eleven seconds, two new elements ...
//
// A fresh element, a fresh stream, play() working, and readyState 0. The
// element was fine and the camera was fine. The *track* was muted.
//
// `MediaStreamTrack.muted` means the source cannot provide data at the
// moment, and on Android it is what another app holding the camera looks
// like from in here. Nothing in app.js had ever read that flag — so every
// round treated it as a broken stream and threw it away, which is worse
// than doing nothing: a muted track un-mutes by itself the moment the
// camera is free, and tearing it down to ask for another one that is also
// muted is a loop with no exit.
//
// What this holds: a muted track is waited on, not replaced, and the app
// comes back on its own the moment it un-mutes.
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

// Every track comes back muted, and the element reports no data — which is
// what a muted track does. Counting the cameras handed out, because the
// fault being fixed is that the app kept asking for more of them.
await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__streams = 0;
  window.__muted = true;
  navigator.mediaDevices.getUserMedia = async (opts) => {
    window.__streams++;
    const s = await real(opts);
    for (const t of s.getVideoTracks()) {
      Object.defineProperty(t, "muted", { get: () => window.__muted, configurable: true });
    }
    const v = document.getElementById("camPreview");
    Object.defineProperty(v, "readyState", { get: () => (window.__muted ? 0 : 4), configurable: true });
    return s;
  };
  window.__unmute = () => {
    window.__muted = false;
    const v = document.getElementById("camPreview");
    for (const t of (v.srcObject?.getVideoTracks?.() ?? [])) t.dispatchEvent(new Event("unmute"));
  };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// --- It has to name the state -------------------------------------------
await p.waitForFunction(
  () => /track is muted/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 25000 })
  .then(() => check(true, "a muted track is recognised, not mistaken for a broken one"))
  .catch(() => check(false, "a muted track is recognised, not mistaken for a broken one"));

// --- And then leave it alone --------------------------------------------
//
// The whole fault: eight cameras in eleven seconds, each muted because the
// other app still had it, each thrown away before it could un-mute.
const after = await A(() => window.__streams);
await p.waitForTimeout(6000);
const later = await A(() => window.__streams);
check(later === after,
  `and is waited on rather than replaced: ${after} cameras taken, still ${later} six seconds on`);

// The card, not the toast: setCardMessage writes to #gestureStatus, which
// is the thing on the score that a player actually looks at.
check(await A(() => {
  const g = document.getElementById("gestureStatus");
  return !!g && !g.hidden && g.textContent.includes("Another app");
}), `with the card saying why, rather than nothing: ${await A(() => document.getElementById("gestureStatus")?.textContent ?? "")}`);

// --- Until the other app lets go ----------------------------------------
await A(() => window.__unmute());

await p.waitForFunction(() => {
  window.__base ??= window.__autopage.faceFrames;
  return window.__autopage.faceFrames > window.__base + 5;
}, null, { timeout: 30000 })
  .then(() => check(true, "and it comes back by itself the moment the track un-mutes"))
  .catch(() => check(false, "and it comes back by itself the moment the track un-mutes"));

check(await A(() => /un-muted/.test(localStorage.getItem("autopage.startLog") ?? "")),
  "and says so");

const left = await A(() => {
  const g = document.getElementById("gestureStatus");
  return g && !g.hidden ? g.textContent.trim() : "";
});
check(!left, `and takes the message back down: ${JSON.stringify(left)}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a muted track is waited for, not thrown away");
process.exit(bad || errs.length ? 1 : 0);
