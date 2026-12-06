// A play() that never answers, and the cameras that pile up behind it.
//
// From the player's phone, with the stage clocks finally telling the truth:
//
//   13:16:54  — app started (online) —
//   13:16:55  model built in 290ms
//   13:16:59  gave up on a start that outlived its play deadline by 758ms
//   13:17:02  gave up on a start that outlived its play deadline by 430ms
//   13:17:06  gave up on a start that outlived its play deadline by 1092ms
//   13:17:06  camera on (attempt 5, 151ms = model 1 + cam 149)
//   13:17:09  the preview has a source and has not attached to it; load() 1
//   13:17:09  load() 1 FAILED: AbortError
//   13:17:10  no data from the preview: readyState 0, paused true, track live
//
// play() is not slow. It never returns at all: three attempts written off
// past a three-second deadline. And an attempt parked on `await play()` has
// not reached its own token check, its own catch, or its own discard() — so
// the camera it opened a moment earlier is never given back. Three abandoned
// attempts, three live cameras nobody is holding, and then a fourth stream
// handed to an element that reports `track live` and `readyState 0` for ever.
//
// That is the shape of every log in this bug: fine at first, then wedged
// until the app is closed. Closing it is what stops the leaked cameras.
//
// This test measures the leak directly: how many live tracks exist after
// play() has hung a few times. A camera nobody is holding is a bug whatever
// the device then does about it.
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

// Every stream the page is ever given, so a leak can be counted rather than
// inferred. Installed before the app runs.
await p.addInitScript(() => {
  window.__streams = [];
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    const s = await real(c);
    window.__streams.push(s);
    return s;
  };
  // play() hangs: a promise that is never settled, which is what the player's
  // phone does. Switched off by __hang so the recovery can be checked too.
  window.__hang = true;
  window.__plays = 0;
  const realPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    window.__plays++;
    if (!window.__hang) return realPlay.call(this);
    return new Promise(() => {});
  };
});

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// Let it write off a few attempts on the play deadline, as the log shows.
// Either wording will do: the play stage's own clock rejecting it
// ("camera FAILED TimeoutError at play"), or the watchdog writing the whole
// start off ("outlived its play deadline"). Once play() was bounded by
// atMost the stage clock got there first, which is the better of the two —
// it names the stage, records the time, and runs the attempt's own cleanup.
await p.waitForFunction(
  () => (localStorage.getItem("autopage.startLog") ?? "").split("\n")
    .filter((l) => /TimeoutError at play|outlived its play deadline/.test(l))
    .length >= 3,
  null, { timeout: 40000 })
  .then(() => check(true, "a play() that never answers is written off by its own clock"))
  .catch(() => check(false, "a play() that never answers is written off by its own clock"));

const live = () => A(() => window.__streams.filter(
  (s) => s.getVideoTracks().some((t) => t.readyState === "live")).length);
const got = await A(() => window.__streams.length);
const alive = await live();

// The heart of it. However many cameras were opened, at most one may still be
// running: the one the app is actually using, if any.
check(alive <= 1, `an abandoned attempt gives its camera back: ${got} opened, ${alive} still live`);

// --- And it still recovers once play() works -----------------------------
await A(() => { window.__hang = false; });
await p.waitForFunction(
  () => window.__autopage.running &&
        document.getElementById("camPreview").readyState >= 2,
  null, { timeout: 40000 })
  .then(() => check(true, "and the camera comes up once play() answers again"))
  .catch(() => check(false, "and the camera comes up once play() answers again"));

check((await live()) === 1, `with exactly one camera running at the end: ${await live()} live`);

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
// A hung play must read as a hung play, not as a success with no frames.
check(/at play after \d+ms/.test(log) || /outlived its play deadline/.test(log),
  "and the log names play as the stage that failed");

// And the element must be the thing that gets replaced, because the element
// is what is broken: a camera that opens in 3ms and then will not play is not
// a camera fault, and asking the device for another one changes nothing. This
// is the loop that needed the app closed to escape.
check(/new preview element/.test(log),
  "a play() that never answers twice gets a new element, not another camera");

if (bad) console.log("--- start log ---\n" + log + "\n--- end ---");
console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad ? 1 : 0);
