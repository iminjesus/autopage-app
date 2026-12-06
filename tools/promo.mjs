// Screen footage for a sixty-second film about this app.
//
// Not the film. The shot that sells a hands-free page turner is a player
// with both hands on the instrument and the page going by itself, and that
// needs a person, a piano and a camera. What a script can make is the other
// half: clean, repeatable footage of the app doing the things the voice-over
// claims, to cut in between the shots of the player.
//
// Repeatable is the point. The panel moves every few days, and footage that
// has to be re-recorded by hand after every change is footage that quietly
// goes out of date and starts advertising a version nobody has.
//
// Each scene prints its own timing so the edit can be cut against it.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { mkdirSync, readdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = process.argv[2] ?? "/tmp/volti-promo";
mkdirSync(OUT, { recursive: true });

// Tablet portrait, which is what it is used on, at a size that survives
// being posted somewhere.
const SIZE = { width: 834, height: 1194 };

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({
  viewport: SIZE,
  deviceScaleFactor: 1,
  hasTouch: true,
  permissions: ["camera"],
  recordVideo: { dir: OUT, size: SIZE },
});
const p = await ctx.newPage();
const t0 = Date.now();
const at = (what) => console.log(`${String(((Date.now() - t0) / 1000).toFixed(1)).padStart(5)}s  ${what}`);
const beat = (ms) => p.waitForTimeout(ms);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await beat(1800);
at("the first screen — one button, and it says which gesture");

// --- A score, opened ------------------------------------------------------
await p.click("#sampleBtn");
await p.waitForFunction(() => window.__autopage?.state?.pageCount > 0, { timeout: 30000 });
await beat(1600);
at("a score on the screen, filling it");

// --- Pages turning with nothing touching the glass ------------------------
//
// A keypress, which leaves no mark on the screen: no tap ripple, no cursor,
// no control lighting up. The real turn comes from a face the browser here
// has not got, and the film supplies the face — these frames are what is cut
// *under* that shot, so what matters is that nothing visible causes them.
for (const n of [2, 3, 4]) {
  await p.keyboard.press("ArrowRight");
  await beat(1500);
  at(`page ${n} — nothing on screen caused that`);
}
for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowLeft");
await beat(900);

// --- The practice loop, climbing by itself --------------------------------
await p.click("#tempoTab");
await beat(900);
await p.locator("#sheetTempo .panel-body").evaluate((e) => { e.scrollTop = 420; });
await beat(700);
at("the practice loop: a passage, a tempo to start at, one to reach");

await p.evaluate(() => {
  const a = window.__autopage;
  a.setLoopPlan({ name: "bars 33-40", bars: 2, fromBpm: 60, toBpm: 84, step: 4, repsPerStep: 2 });
  a.startLoop();
});
// Beaten through by hand so a quarter of an hour of practice fits in eight
// seconds of film. The arithmetic is the app's; only the clock is hurried.
for (let i = 0; i < 90; i++) {
  await p.evaluate(() => window.__autopage.loopBeat());
  await p.waitForTimeout(90);
}
at("the tempo climbed on its own while the player played");
await beat(1200);

// --- A teacher's markings, landing on your own copy -----------------------
await p.click("#scoreTab");
await beat(800);
await p.evaluate(() => {
  const a = window.__autopage;
  a.marks.set(1, [{ c: "#2f6feb", w: 0.004, p: [0.18, 0.28, 0.30, 0.30, 0.42, 0.28] }]);
  a.render?.();
});
await beat(1200);
at("your own writing");

await p.evaluate(() => {
  const a = window.__autopage;
  a.mergeMarks(a.readMarksFile(JSON.stringify({
    kind: "marks", volti: 1, from: "Mrs Kim",
    score: { id: a.state.scoreId, name: "sample", pages: a.state.pageCount },
    pages: { 1: [{ c: "#d4303a", w: 0.005, p: [0.20, 0.40, 0.34, 0.43, 0.48, 0.40] },
                 { c: "#d4303a", w: 0.005, p: [0.52, 0.39, 0.58, 0.46] }] },
  })));
});
await beat(2600);
at("your teacher's, on the same page, in ink you can rub out");

await beat(1200);
await ctx.close();
await b.close();

// Newest by modification time, and never the output name itself: sorting by
// name picked "volti-screen.webm" over "page@<hash>.webm" and renamed an
// empty leftover onto itself, leaving a zero-byte file where the footage
// should have been.
const made = readdirSync(OUT)
  .filter((f) => f.endsWith(".webm") && f !== "volti-screen.webm")
  .map((f) => ({ f, at: statSync(join(OUT, f)).mtimeMs }))
  .sort((a, c) => a.at - c.at);
const last = made[made.length - 1]?.f;
if (last) {
  renameSync(join(OUT, last), join(OUT, "volti-screen.webm"));
  console.log(`\nfootage: ${join(OUT, "volti-screen.webm")}`);
}
