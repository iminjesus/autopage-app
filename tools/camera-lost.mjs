// The camera another app took, and would not give back.
//
// Reported from an Android phone, after the fix that was supposed to end this:
//
//   "After the update it still doesn't work. Going to another app and coming
//    back doesn't work. Then going away and coming back again, it works. I
//    never closed it. When it works a camera indicator shows top-right for
//    about a second. When it doesn't, no camera indicator at all."
//
// No camera indicator means no camera was ever acquired, and recovering
// without a restart means some request eventually answered. Both point at the
// *recovery* path rather than the cold-start one — and that path had the same
// defect the cold start just had, which is why fixing one did not fix this.
//
// Android ends the camera track when the app goes away. On the way back the
// frame loop sees an ended track and called `reviveCamera`, which asked for a
// camera *itself*: a second getUserMedia with no time limit, no attempt token
// and nothing to retry it. When it hung, `reviving` stayed true for ever — its
// `finally` never runs — and the frame loop was still installed, so
// `gestureTimer` told startGesture, the retry watchdog and the
// come-back-to-the-app handler all three that the gesture was running.
//
// So this is the shape to hold it to: the camera goes away while a new one
// cannot be had, and the app must (a) admit it is not running, (b) keep
// asking, and (c) come up by itself when the camera is free — with no reload,
// no tap, and no second trip to another app.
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

await p.evaluate(() => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__asked = 0;
  window.__answer = "real";
  window.__streams = [];
  navigator.mediaDevices.getUserMedia = async (opts) => {
    window.__asked++;
    if (window.__answer === "hang") return new Promise(() => {});
    const s = await real(opts);
    window.__streams.push(s);
    return s;
  };
});

await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

await A(() => window.__autopage.startGesture());
await p.waitForFunction(() => window.__autopage.running, null, { timeout: 40000 });
await p.waitForTimeout(600);
check(await A(() => window.__autopage.running), "the camera is running to start with");

// --- Another app takes it, and will not hand one back -----------------------
await A(() => { window.__answer = "hang"; window.__asked = 0; });
await A(() => {
  const v = document.getElementById("camPreview");
  v.srcObject.getTracks().forEach((t) => t.stop()); // what Android does
});

await p.waitForFunction(() => window.__asked > 0, null, { timeout: 15000 })
  .then(() => check(true, "losing the camera makes the app ask for one again"))
  .catch(() => check(false, "losing the camera makes the app ask for one again"));

// The lie that hid all of this. `gestureTimer` stayed installed, so the app
// reported a running gesture while the loop span on a frozen picture — and
// every recovery path stood down because of it.
await p.waitForFunction(() => window.__autopage.running === false, null, { timeout: 20000 })
  .then(() => check(true, "and the app admits the gesture is not running"))
  .catch(() => check(false, "and the app admits the gesture is not running"));

// --- It keeps asking --------------------------------------------------------
//
// One request that hangs for ever used to be the end of it.
const asked1 = await A(() => window.__asked);
await p.waitForFunction((n) => window.__asked > n, asked1, { timeout: 40000 })
  .then(() => check(true, "it asks again rather than waiting on a request that hung"))
  .catch(() => check(false, "it asks again rather than waiting on a request that hung"));

// --- The camera comes free --------------------------------------------------
//
// Nobody taps, nobody reloads, nobody goes to another app and back.
await A(() => { window.__answer = "real"; });

// Not `running`, and not readyState. Both of those are satisfied by the
// wreckage: `running` only means the frame loop is installed, which was the
// lie this whole bug hid behind, and a revoked camera leaves the element at
// readyState 4 offering its last frame for ever. The question is whether a
// *new, live* camera is on screen.
await p.waitForFunction(() => {
  const t = document.getElementById("camPreview").srcObject?.getVideoTracks?.()[0];
  return window.__autopage.running && t && t.readyState === "live";
}, null, { timeout: 60000 })
  .then(() => check(true, "and when the camera is free again a live one comes up by itself"))
  .catch(() => check(false, "and when the camera is free again a live one comes up by itself"));

check(await A(() => window.__streams.length) > 1,
  `a second camera was actually acquired, not the dead one re-reported: ${await A(() => window.__streams.length)} handed out`);

// The picture has to be moving, not merely present.
const moved = await A(async () => {
  const v = document.getElementById("camPreview");
  const was = v.currentTime;
  await new Promise((r) => setTimeout(r, 700));
  return v.currentTime !== was;
});
check(moved, "with the picture actually moving, not one frozen frame");

// --- Nothing left holding the device ----------------------------------------
//
// The requests that were given up on answer in the end. A live camera nobody
// is holding is why the *next* attempt cannot have one, which is how one hang
// turns into a run of them.
await p.waitForTimeout(1500);
const live = await A(() => window.__streams.filter(
  (s) => s.getVideoTracks().some((t) => t.readyState === "live")).length);
check(live === 1, `exactly one camera is running at the end: ${live} live`);

// --- And the log says where it got stuck ------------------------------------
//
// This is what has to come off the phone next time instead of a theory.
const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
// Every stop carries its reason now. The camera going off is the most
// important thing that can happen to this feature, and for four rounds it
// left no trace: a log that said "camera on" next to a panel that said
// "camera off", with nothing in between naming who turned it off.
check(/camera off: the stream ended/.test(log), "the log records why the camera went off");
// Not just the stage: the time that stage actually spent. The stage that
// failed never recorded its own, so a camera that sat there for ten seconds
// was written down as "cam 0" — the one number that would have said whether
// it was slow or stuck.
const stuck = log.split("\n").find((l) => /at camera/.test(l)) ?? "(none)";
check(/at camera after \d+ms/.test(log), `and which stage it got stuck at:\n    ${stuck}`);
check(/cam (\d{4,})\)/.test(stuck),
  "and how long that stage really sat there, not a zero");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a camera lost to another app comes back without a restart");
process.exit(bad || errs.length ? 1 : 0);
