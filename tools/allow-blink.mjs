// "allow camera 가 자꾸 화면에서 깜박 깜박 나옴"
//
// The Allow Camera button, appearing and disappearing on the player's screen
// every three seconds, while they were trying to read music.
//
// `beginWatching` hides it at the top of every attempt and the failure path
// showed it again at the bottom — for every failure there is. With an attempt
// failing every three seconds that is a strobe. And it was a lie as well as a
// flicker: tapping Allow does nothing at all for a preview that will not
// attach to its source, which is what every one of those failures was. The
// permission was granted throughout; the log says so on every line.
//
// Two separate faults met here. The other was the failure being reported once
// per *caller*: `startGesture` hands every caller the same in-flight promise,
// so two overlapping `beginWatching` calls both land in the catch. The
// player's log has the same failure twice to the millisecond —
//
//   camera FAILED TimeoutError at play after 3311ms ... attempt=2
//   camera FAILED TimeoutError at play after 3311ms ... attempt=2
//   new preview element: play() never answered twice
//
// — and that double-counted `playTimeouts`, so "never answered twice" fired
// after one real timeout and the element was thrown away for nothing.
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

// The element never gets a picture, with the permission granted throughout —
// the player's exact situation.
await p.addInitScript(() => {
  window.__shownAllow = 0;
  window.__break = true;
  // A camera the device will not hand over, with the permission granted
  // throughout. That is the shape of every failure in the player's log —
  // nothing a tap on Allow can do anything about — and a hung play() will no
  // longer do here, because nothing waits on play() any more: the camera
  // installs and the frame loop takes over, so no attempt fails at all.
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    if (!window.__break) return real(c);
    const err = new Error("Could not start video source");
    err.name = "NotReadableError";
    throw err;
  };
  addEventListener("DOMContentLoaded", () => {
    // Count every transition of the Allow button from hidden to shown: that
    // is what a blink is, and it is what the player was watching.
    const btn = document.getElementById("allowBtn");
    if (btn) {
      let was = btn.hidden;
      new MutationObserver(() => {
        if (was && !btn.hidden) window.__shownAllow++;
        was = btn.hidden;
      }).observe(btn, { attributes: true, attributeFilter: ["hidden"] });
    }
  });
});

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// Long enough for several failures — the player saw it blinking for as long
// as they watched.
await p.waitForFunction(
  () => (localStorage.getItem("autopage.startLog") ?? "")
    .split("\n").filter((l) => /camera FAILED/.test(l)).length >= 3,
  null, { timeout: 45000 })
  .then(() => check(true, "several attempts fail, as on the phone"))
  .catch(() => check(false, "several attempts fail, as on the phone"));

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");

// --- The blink ------------------------------------------------------------
const blinks = await A(() => window.__shownAllow);
check(blinks === 0,
  `the Allow button does not blink while the permission is granted: ${blinks} appearances`);
check(await A(() => document.getElementById("allowBtn").hidden),
  "and is not left on screen offering something that cannot help");

// --- One report per failure ----------------------------------------------
//
// Two overlapping callers, which is what the phone had. `startGesture` hands
// both the same in-flight promise — that is its whole job — so both land in
// the catch and both run everything in it. Written without this the check
// passed on the broken build, because nothing in the test ever called
// `beginWatching` twice at once: a seventh test in this project measuring
// nothing.
await A(() => {
  localStorage.setItem("autopage.startLog", "");
  window.__autopage.beginWatching();
  window.__autopage.beginWatching();
});
await p.waitForFunction(
  () => /camera FAILED/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 30000 }).catch(() => {});
const twice = await A(() => localStorage.getItem("autopage.startLog") ?? "");
const pair = twice.split("\n").filter((l) => /camera FAILED/.test(l));
check(pair.length <= 1,
  `two callers of one attempt report it once: ${pair.length} failure line(s)`);

const fails = log.split("\n").filter((l) => /camera FAILED/.test(l));
const dupes = fails.filter((l, i) => fails.indexOf(l) !== i);
check(dupes.length === 0,
  dupes.length
    ? `each failure is reported once, not once per caller: ${dupes.length} duplicate(s)`
    : "each failure is reported once, not once per caller");

// --- And it recovers ------------------------------------------------------
await A(() => { window.__break = false; });
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 })
  .then(() => check(true, "and the camera comes up once the element works again"))
  .catch(() => check(false, "and the camera comes up once the element works again"));

if (bad) console.log("--- start log ---\n" + log + "\n--- end ---");
console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad ? 1 : 0);
