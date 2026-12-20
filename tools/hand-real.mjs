// The hand loop, down the path a player actually takes.
//
// Every other thumb assertion hands readings to `handSignal` directly, which
// is the right way to test the holding and the latching — a thumb cannot be
// held up to a headless camera. But it means nothing in the suite ever went
// the way a player goes: tick the box, the model downloads, a timer starts,
// and frames travel from the camera to that same `handSignal`. Four faults
// this month were in a step no test walked, and this was the longest such
// step left.
//
// The cost of a second vision model on the same video is measured here too,
// because it needs the same expensive setup: the face model is already
// reading that camera thirty times a second, and that is the work this app
// exists to do. This measurement used to live in `thumbs-cost.mjs` and ran
// on a score with no chord symbols — where the loop returns at its own guard
// before the recogniser is ever asked to look. It reported a cost of nearly
// nothing, truthfully, for nothing happening.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "autopage-hand-real-"));
const chart = join(dir, "chart.pdf");
// Chords on the page, or the loop is entitled to do nothing at all.
execFileSync("python3", [`${here}make-chart-pdf.py`, chart, "--tight"]);

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const at = (k) => p.evaluate((k) => window.__autopage[k], k);

/**
 * Face frames actually processed per second, over a real eight seconds.
 *
 * Long, because this runs on a shared machine and the same build measured
 * twice came back 23% apart on the figure below. Eight seconds is what it
 * took for the two halves of one run to agree to within a few points.
 */
const faceRate = async (seconds = 8) => {
  const before = await at("faceFrames");
  const t0 = Date.now();
  await p.waitForTimeout(seconds * 1000);
  const after = await at("faceFrames");
  return (after - before) / ((Date.now() - t0) / 1000);
};

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 20000 });
await p.waitForTimeout(900); // the chord scan runs off the rendered page

// --- There are chords, so the loop has something to move -------------------
//
// Checked here and not taken on trust: the report the player reads when the
// thumb does nothing says "no chords on this score to move", and whether
// that sentence is the truth is the first question to settle.
check(await p.evaluate(() => Boolean(window.__autopage.keyChord)),
  "the chord chart really does register a chord to transpose");

await p.evaluate(() => window.__autopage.startGesture());
await p.waitForFunction(() => document.getElementById("camPreview").readyState >= 2,
  null, { timeout: 30000 });
await p.waitForTimeout(1500); // let the face loop settle before it is measured

const alone = await faceRate();
console.log(`      face alone:     ${alone.toFixed(1)} fps`);

// --- Switched on the way a player switches it on ---------------------------
const t0 = Date.now();
// Where the player finds it: the Score panel, which also has to be open for
// the box to be clickable at all.
if (!(await p.locator("#sheetScore").isVisible())) {
  await p.click("#scoreTab");
  await p.waitForTimeout(250);
}
check(await p.locator("#thumbsField").isVisible(),
  "the thumbs setting is on screen for a score that has chords");
await p.click("#thumbsOn"); // the checkbox, not setThumbs — the handler is part of the path
// Generous, because this is an 8MB fetch over whatever network the machine
// has: measured at 1.0s and at 20.2s on the same container within an hour.
await p.waitForFunction(() => window.__autopage.handReport === "watching",
  null, { timeout: 120000 });
console.log(`      hand model ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
check(await at("thumbsOn"), "ticking the box starts the hand watch");
// Where to hold the thumb, which nothing said until a phone spent a morning
// reporting "no hand" at a thumb held up outside the frame.
check(await p.locator("#thumbsHint").isVisible(),
  "and says where to hold the thumb");

// --- And frames travel from the camera to handSignal -----------------------
//
// `thumbsOn` only says the box is ticked and `watching` only says a timer was
// armed. A count of frames the recogniser read is the one thing that cannot
// be true while the loop sits idle.
await p.waitForFunction(() => window.__autopage.handFrames > 0, null, { timeout: 20000 });
const seen = await at("handFrames");
check(seen > 0, `the recogniser reads the camera: ${seen} frames`);

// The fake camera shows no hand, and that is a reading like any other: it is
// `handSignal`'s own wording, so seeing it proves the frames arrived there
// rather than stopping at the recogniser.
await p.waitForFunction(() => window.__autopage.handReport === "no hand",
  null, { timeout: 20000 });
check(true, 'and what it reads reaches the decision: "no hand"');

// "no hand" alone reads the same for a thumb held up for ten seconds and a
// camera nobody is in front of. The line has to separate them.
const line = await p.evaluate(() => (document.getElementById("gestureAsym").textContent
  .split("\n").find((l) => l.trim().startsWith("hand")) ?? ""));
check(/reads|last seen/.test(line), `and says how much it has looked: "${line.trim()}"`);

// Unticking takes the hint away with it.
await p.click("#thumbsOn");
check(!(await p.locator("#thumbsHint").isVisible()), "unticking takes the hint with it");
await p.click("#thumbsOn");
// thumbsOn is set before the model is asked for, so waiting on it would start
// measuring a recogniser that is still being built — unticking closed the
// last one, and this is a second download of the same 8MB. The cost figures
// below would come out of eight seconds in which the hand did nothing.
await p.waitForFunction(() => window.__autopage.handReport === "watching",
  null, { timeout: 120000 });
await p.waitForFunction(() => window.__autopage.handFrames > 0, null, { timeout: 30000 });

// --- What that costs the thing this app exists to do -----------------------
const before = await at("handFrames");
const together = await faceRate();
const handRate = ((await at("handFrames")) - before) / 8;
console.log(`      face with hand: ${together.toFixed(1)} fps`);
console.log(`      hand:           ${handRate.toFixed(1)} fps`);

check(handRate > 1, `with the hand loop still running through the measurement: ${handRate.toFixed(1)} fps`);

const lost = (alone - together) / alone;
console.log(`      cost:           ${Math.round(lost * 100)}% of the face rate`);
check(together >= 12,
  `the face loop is not crushed by it: ${together.toFixed(1)} fps`);

// The property the design turns on, and the one a number cannot be tuned to
// fake: the hand takes a face slot rather than adding a pass of its own. One
// tick in HAND_EVERY is the hand's, so the hand rate is the face rate over
// (HAND_EVERY - 1) — a half, at three. Give it back its own timer and the two
// run free of each other: measured at 0.60 and 0.75 when they did, against
// 0.50 and 0.51 interleaved.
//
// This is asserted instead of a frame rate because the frame rate here is a
// shared machine's, and the same build measured twice came back 23 points
// apart. A ratio is the same on a busy machine and an idle one.
const share = handRate / together;
check(share < 0.58,
  `and it takes a face slot rather than adding one: hand is ${share.toFixed(2)} of face`);

// --- And again tomorrow, with nobody ticking anything -----------------------
//
// This is the state a player is in every day after the first: the box is
// remembered as checked, so it fires no `change` event, and the only thing
// that can start the loop is the camera opening. That is one line in
// `startGesture`, nothing clicks it, and it is the path everybody who uses
// this feature takes on every subsequent visit.
await p.reload({ waitUntil: "networkidle" });
check(await at("thumbsOn"), "the setting is still on after a reload");
// Nothing is asserted about the loop being idle here: the app remembers that
// it was watching and brings the camera back by itself, so "not started yet"
// is a state this test would be racing rather than checking.

await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 20000 });
await p.waitForTimeout(900);
await p.evaluate(() => window.__autopage.startGesture());
await p.waitForFunction(() => document.getElementById("camPreview").readyState >= 2,
  null, { timeout: 30000 });

await p.waitForFunction(() => window.__autopage.handFrames > 0, null, { timeout: 60000 })
  .catch(() => {});
check(await p.evaluate(() => window.__autopage.handFrames > 0),
  `the camera opening is enough to start it: "${await at("handReport")}"`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the hand loop runs end to end, and the page turn survives it");
process.exit(bad || errs.length ? 1 : 0);
