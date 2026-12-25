// The camera says no for a reason that is not a refusal.
//
// NotAllowedError is two different answers wearing one name. One is the
// person saying no. The other is Safari declining because the page asked
// without anybody having touched it yet — which is what a launch is, and
// what Check for update is, since it reloads the page by itself.
//
// Treating the second as the first switched the retry watchdog off for good,
// and the gesture stayed dead until the app was closed and opened again.
// That is the "sometimes it does nothing at all when I first open it" that no
// amount of work on the tilt maths was ever going to fix.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const p = await (await b.newContext({ viewport: { width: 834, height: 1194 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForFunction(() => window.__autopage.running, { timeout: 90000 });
check(true, "the camera starts normally to begin with");

/** Make getUserMedia refuse, and say what the permission actually is. */
const refuse = (permission) => p.evaluate((state) => {
  window.__realGUM ??= navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async () => {
    throw Object.assign(new Error("The request is not allowed by the user agent"), {
      name: "NotAllowedError",
    });
  };
  window.__realPerm ??= navigator.permissions?.query?.bind(navigator.permissions);
  navigator.permissions.query = async (d) =>
    d?.name === "camera" ? { state } : window.__realPerm(d);
}, permission);

const allow = () => p.evaluate(() => {
  if (window.__realGUM) navigator.mediaDevices.getUserMedia = window.__realGUM;
  if (window.__realPerm) navigator.permissions.query = window.__realPerm;
});

const look = () => p.evaluate(() => ({
  running: window.__autopage.running,
  wanted: window.__autopage.gestureWanted,
  armed: window.__autopage.touchRetryArmed,
}));

// --- Refused, but the permission is granted: not a refusal -----------------
await p.evaluate(() => window.__autopage.stopGesture());
await refuse("granted");
await p.evaluate(() => window.__autopage.beginWatching());
await p.waitForTimeout(600);

let s = await look();
check(!s.running, "the camera does not come up");
check(s.wanted, "but the app has not given up on it");
check(s.armed, "and it is waiting for the player to touch something");

// A tap is all the activation Safari was missing.
await allow();
await p.mouse.click(417, 900);
await p.waitForFunction(() => window.__autopage.running, { timeout: 60000 })
  .then(() => check(true, "one tap anywhere and the gesture starts"))
  .catch(() => check(false, "one tap anywhere and the gesture starts"));

// --- And it writes down what happened -------------------------------------
//
// By the time anybody looks into "it did not work when I opened it", the app
// has been restarted, which is the one action that destroys the evidence.
// So the start is recorded and survives the restart.
// The report, not the panel. The record of launches is deliberately not on
// screen any more — "세팅에 히스토리 남는것들 다 숨겨줘" — and it is still
// what Copy diagnostics sends, which is the thing this check is about.
const log = await p.evaluate(() => window.__autopage.diagText());
// The stage is part of this now. "The camera did not start" is what the
// player can already see; which of the four stages it stopped at, and how
// long it sat there, is what says what to fix — and it has to come off their
// own phone rather than out of a theory. Three rounds of the recurring
// camera bug were spent reasoning about which await was hanging because the
// log could not say.
check(/camera FAILED NotAllowedError at camera after \d+ms \(model \d+ cam \d+\) budget=\d+ permission=granted/.test(log),
  `the failure is written down with its reason, stage and wait: ${JSON.stringify((log.match(/camera FAILED[^\n]*/) ?? [""])[0])}`);
check(/camera on/.test(log), "and so is the recovery");
check(log.includes("2026-"), "each line says which build it was");

// It has to still be there after a reload, because that is when it is read.
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
const kept = await p.evaluate(() => window.__autopage.diagText());
check(/camera FAILED/.test(kept), "and it survives a restart, which is the whole point");

// --- Actually refused: do not pester --------------------------------------
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.evaluate(() => window.__autopage.stopGesture());
await refuse("denied");
await p.evaluate(() => window.__autopage.beginWatching());
await p.waitForTimeout(600);

s = await look();
check(!s.running && !s.wanted, "a real refusal is taken as an answer");
check(!s.armed, "and nothing waits to ask again");

await p.mouse.click(417, 900);
await p.waitForTimeout(800);
check(!(await look()).running, "tapping does not reopen a camera somebody said no to");
check(await p.locator("#allowBtn").isVisible(), "the Allow button is there to change their mind");

console.log("ERRORS:", errs.length ? errs : "none");
await allow();
await b.close();
console.log(bad ? `${bad} FAILED` : "a camera refused for want of a tap is not a camera refused");
process.exit(bad || errs.length ? 1 : 0);
