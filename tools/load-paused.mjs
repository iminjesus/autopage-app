// A play() that says yes and leaves the element paused.
//
// `load()` is specified to abort, reset readyState to HAVE_NOTHING and set
// `paused`. So the play() after it is not a tidy-up — it is the half that
// makes load() mean anything. Its result was being thrown away:
//
//     await el.camPreview.play().catch(() => {});
//
// and the player's log said what that costs:
//
//     the preview has a source and has not attached to it; load() 1
//     no data from the preview: readyState 0, paused true, track live
//
// load() called, element left paused, and the log recording it as though the
// remedy had been applied.
//
// Above it sat the same mistake again. The paused branch read
//
//     const failed = await play().then(() => "").catch(...)
//     if (!failed) return;
//
// so a play() that resolved while leaving the element paused was "worked",
// and this branch returned — for ever, never reaching load() at all, logging
// "play() worked" at a preview that had never shown a picture.
//
// That is three places in one file believing what a call returned instead of
// reading what the state became: the discarded AbortError in openCamera, the
// play() after load(), and the paused branch. The rule this test defends is
// that the element's own `paused` is the answer, not the promise.
//
// So: every play() resolves and leaves it paused, readyState stays 0, and the
// track stays live. The app must notice at each step, say so, and end up
// replacing the element rather than sitting in a branch saying it worked.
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
await p.waitForFunction(
  () => /camera on/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 30000 });

// Now break it the way the player's phone does, on whatever element is in the
// page at the time — the app replaces it, and the replacement has to be just
// as broken or the test measures the replacing rather than the diagnosing.
await p.evaluate(() => {
  window.__plays = 0;
  window.__loads = 0;
  const realPlay = HTMLMediaElement.prototype.play;
  const realLoad = HTMLMediaElement.prototype.load;
  HTMLMediaElement.prototype.play = function () {
    window.__plays++;
    return Promise.resolve(); // resolves, exactly as an aborted play does
  };
  HTMLMediaElement.prototype.load = function () {
    window.__loads++;
    return realLoad.call(this);
  };
  // Paused and empty, on every element the app can reach, for as long as it
  // takes. `realPlay` is kept only so nothing here leaks into other tests.
  window.__realPlay = realPlay;
  const brick = (v) => {
    try {
      Object.defineProperty(v, "paused", { get: () => true, configurable: true });
      Object.defineProperty(v, "readyState", { get: () => 0, configurable: true });
    } catch {}
  };
  brick(document.getElementById("camPreview"));
  new MutationObserver(() => {
    const v = document.getElementById("camPreview");
    if (v) brick(v);
  }).observe(document.body, { childList: true, subtree: true });
  localStorage.setItem("autopage.startLog", "");
});

// --- It has to stop believing the play() ---------------------------------
await p.waitForFunction(
  () => /play\(\) still paused/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 25000 })
  .then(() => check(true, "a play() that leaves the element paused is a failure, not a success"))
  .catch(() => check(false, "a play() that leaves the element paused is a failure, not a success"));

// --- And then get as far as load(), which the loop above used to prevent --
await p.waitForFunction(
  () => /has not attached to it; load\(\)/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 25000 })
  .then(() => check(true, "and the load() remedy is reached rather than looped past"))
  .catch(() => check(false, "and the load() remedy is reached rather than looped past"));

check((await A(() => window.__loads)) > 0,
  `load() is actually called: ${await A(() => window.__loads)}`);

// --- And say that load() did not work, rather than logging it as applied --
await p.waitForFunction(
  () => /load\(\) \d+ FAILED/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 25000 })
  .then(() => check(true, "a load() whose play leaves it paused is written down as failed"))
  .catch(() => check(false, "a load() whose play leaves it paused is written down as failed"));

// --- And give up on the element, having actually tried everything ---------
await p.waitForFunction(
  () => /new preview element/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 30000 })
  .then(() => check(true, "and the element is replaced once the remedies are spent"))
  .catch(() => check(false, "and the element is replaced once the remedies are spent"));

// Two load attempts, not twenty: a remedy that has not worked twice is not
// going to, and each attempt costs the player a wait.
const loads = await A(() => window.__loads);
check(loads <= 4, `load() is not tried indefinitely: ${loads} across the restarts`);

// Nothing left claiming to be busy.
const shown = await A(() =>
  document.getElementById("driveToast")?.textContent?.trim() ?? "");
check(!/Restarting the camera/.test(shown), `no stale progress message: "${shown}"`);

const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
if (bad) console.log("--- start log ---\n" + log + "\n--- end ---");
console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad ? 1 : 0);
