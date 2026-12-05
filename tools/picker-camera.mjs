// Choosing a score is not a reason to fight over the camera.
//
// The player's observation: "when you do Open PDF, there's no need to
// connect the camera, is there?" There is not — and on Android it is worse
// than merely pointless. The file picker is a system screen that commonly
// offers the Camera app as one of its sources, so the one moment the app has
// least use for the camera is a moment something else may be taking it. The
// app was holding it through the picker and asking for it again every second
// and a half while the picker was up.
//
// The flag that stands the camera down is also the kind of thing that has
// gone wrong repeatedly here: a piece of state that something has to come
// along and clear. A cancelled picker fires nothing reliable, so it expires
// on a clock instead, and this checks that too — a flag that can wedge is
// the whole bug this file keeps having.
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
// The chooser is answered only when the test says to, and otherwise left
// open, because an open chooser is the state under test. Answering it
// straight away with setFiles([]) — which is what this did at first — fires
// a `change` the instant the picker opens, telling the app "they chose
// nothing, carry on": the test was defeating the behaviour it was written
// to check, and two runs of it blamed the app before the stack said
// otherwise.
let answerChooserWith = null;
p.on("filechooser", (c) => {
  if (answerChooserWith) c.setFiles(answerChooserWith).catch(() => {});
});

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn) => p.evaluate(fn);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__asked = 0;
  navigator.mediaDevices.getUserMedia = (opts) => { window.__asked++; return real(opts); };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
check(true, "the camera is running with a score open");

// --- The picker opens ------------------------------------------------------
await A(() => {
  window.__asked = 0;
  // Untrusted, so Chromium will not open a real chooser — the listeners are
  // what is under test.
  document.getElementById("fileInput").dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await p.waitForTimeout(500);

check(!(await A(() => window.__autopage.running)),
  "opening the picker puts the camera down rather than holding it");
check(await A(() => window.__autopage.gestureWanted),
  "but the gesture is still wanted — choosing a file is not turning it off");

// --- And nothing bangs on the door while it is open ------------------------
//
// Four seconds is three retry intervals. Before this, every one of them was
// another getUserMedia aimed at a camera the picker might be using.
await p.waitForTimeout(4000);
check((await A(() => window.__asked)) === 0,
  `nothing asks for the camera while the picker is up: ${await A(() => window.__asked)} asks`);

// --- Cancelled, which announces nothing ------------------------------------
//
// Taken first, because it is the case that would wedge a flag only an event
// can clear, and the picker is already open and unanswered.
check(!(await A(() => window.__autopage.running)), "cancelling starts from the same place");

// No change event and no file. A real picker takes the focus away and hands
// it back, which is all a cancelled one gives you — and the blur matters: a
// focus with no blur before it is not a picker closing, it is the picker
// opening, and treating that as "done" put the camera straight back behind
// it 150ms later.
await A(() => {
  window.dispatchEvent(new Event("blur"));
  window.dispatchEvent(new Event("focus"));
});
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 })
  .then(() => check(true, "a cancelled picker still gives the camera back"))
  .catch(() => check(false, "a cancelled picker still gives the camera back"));

// --- Chose a file ----------------------------------------------------------
//
// This time the chooser is answered, which is what a real pick does: the
// file arrives and `change` fires on its own.
// A different score from the one already loaded, so the file list really
// changes and `change` really fires. Re-choosing the same file is not a
// change, and a test that depends on one is testing the browser's
// deduplication rather than the app.
answerChooserWith = ["/workspace/autopage-app/fixtures/with-margins.pdf"];
await A(() => {
  document.getElementById("fileInput").dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 })
  .then(() => check(true, "and choosing a score gives the camera back too"))
  .catch(() => check(false, "and choosing a score gives the camera back too"));

// --- The other Open PDF ----------------------------------------------------
//
// There are two: the one on the start screen and the one in the score menu.
// Only the first was wired, so the one actually used to change scores
// mid-rehearsal kept the camera running right through the picker. A pair of
// controls that do the same thing is a pair of places to forget.
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
answerChooserWith = null;
await A(() => {
  window.__asked = 0;
  document.getElementById("swapFileInput").dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await p.waitForTimeout(2500);
check(!(await A(() => window.__autopage.running)),
  "the score menu's Open PDF stands the camera down too");
check((await A(() => window.__asked)) === 0,
  `and asks for nothing while it is open: ${await A(() => window.__asked)} asks`);

answerChooserWith = ["/workspace/autopage-app/fixtures/menuet-in-g.pdf"];
await A(() => {
  document.getElementById("swapFileInput").dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 })
  .then(() => check(true, "and gives it back when a score is chosen there"))
  .catch(() => check(false, "and gives it back when a score is chosen there"));

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the picker and the camera stay out of each other's way");
process.exit(bad || errs.length ? 1 : 0);
