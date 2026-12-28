// A sixty-second film, assembled.
//
// Not footage to hand to an editor: the finished thing, cut to length, so it
// can be sent to somebody today. Five cards carry the words and three clips
// show the app doing what the cards claim.
//
// Scripted end to end because the panel moves every few days, and a film
// re-cut by hand after each change is a film that quietly starts advertising
// a version nobody has. Re-run it and the cut is current.
//
//   node tools/film.mjs                        -> /tmp/volti-film/volti-60s.mp4
//   node tools/film.mjs /tmp/out ~/King.pdf    -> with a real score in it
//
// Use a real score. The test fixture is four bars of Petzold on a mostly
// white page, which is honest about the app and unflattering about the
// music: a worship chart with chords, lyrics and some ink on it fills the
// frame and looks like the thing somebody actually plays from.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = process.argv[2] ?? "/tmp/volti-film";
const SCORE = process.argv[3] ?? null;
const CLIPS = join(OUT, "clips");
mkdirSync(CLIPS, { recursive: true });
const SIZE = { width: 834, height: 1194 };
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "inherit" });

/** The cut. Cards are held stills; clips are trimmed to exactly this long. */
const CUT = [
  { card: 1, hold: 5 },
  { card: 2, hold: 3 },
  { clip: "turning", seconds: 14 },
  { card: 3, hold: 3 },
  { clip: "markings", seconds: 10 },
  { card: 4, hold: 3 },
  { clip: "practice", seconds: 14 },
  { card: 5, hold: 3 },
  { card: 6, hold: 5 },
];

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });

// --- The cards ------------------------------------------------------------
{
  const ctx = await b.newContext({ viewport: SIZE, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  // Every card the cut asks for, so that adding one to the deck is a change
  // in two places and not three.
  for (const n of [...new Set(CUT.filter((s) => s.card).map((s) => s.card))]) {
    // From the repository, not the output directory: the words are part of
    // the film and belong with the code that cuts it.
    await p.goto(`file://${new URL("./film-cards.html", import.meta.url).pathname}?card=${n}`,
      { waitUntil: "networkidle" });
    await p.waitForTimeout(250);
    await p.screenshot({ path: join(CLIPS, `card${n}.png`) });
  }
  await ctx.close();
  console.log("cards rendered");
}

/**
 * One clip of the app, recorded on its own.
 *
 * Separately rather than as one long take, because a cut needs each piece to
 * be exactly as long as the card before it promised — and trimming one
 * recording into three is how an edit ends up a third of a second out and
 * looks it.
 */
async function clip(name, run) {
  const dir = join(CLIPS, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const ctx = await b.newContext({
    viewport: SIZE, deviceScaleFactor: 1, hasTouch: true,
    permissions: ["camera"], recordVideo: { dir, size: SIZE },
  });
  const p = await ctx.newPage();
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  if (SCORE) await p.setInputFiles("#fileInput", SCORE);
  else await p.click("#sampleBtn");
  await p.waitForFunction(() => window.__autopage?.state?.pageCount > 0, { timeout: 30000 });
  await p.waitForTimeout(500);
  const began = Date.now();
  await run(p);
  await ctx.close();
  // Newest by time, never by name: sorting by name once renamed an empty
  // leftover onto itself and left a zero-byte file where the footage was.
  const made = readdirSync(dir)
    .filter((f) => f.endsWith(".webm"))
    .map((f) => ({ f, at: statSync(join(dir, f)).mtimeMs }))
    .sort((x, y) => x.at - y.at);
  const raw = join(dir, made[made.length - 1].f);
  console.log(`${name}: ${((Date.now() - began) / 1000).toFixed(1)}s recorded`);
  return raw;
}

// --- One: the page turns and nothing on screen caused it -------------------
const turning = await clip("turning", async (p) => {
  await p.waitForTimeout(2600);
  for (let i = 0; i < 4; i++) {
    // A keypress leaves no ripple, no cursor and no control lit. The real
    // turn needs a face; this is the half of the frame the app is in.
    await p.keyboard.press("ArrowRight");
    await p.waitForTimeout(2900);
  }
  await p.waitForTimeout(1200);
});

// --- Two: the tempo climbing by itself -------------------------------------
const practice = await clip("practice", async (p) => {
  await p.click("#tempoTab");
  await p.waitForTimeout(700);
  await p.locator("#sheetTempo .panel-body").evaluate((e) => { e.scrollTop = 430; });
  await p.waitForTimeout(1800);
  await p.evaluate(() => {
    const a = window.__autopage;
    a.setLoopPlan({ name: "bars 33-40", bars: 2, fromBpm: 60, toBpm: 96, step: 4, repsPerStep: 2 });
    a.startLoop();
  });
  // Hurried, so a quarter of an hour of practice fits in the cut. The
  // arithmetic is the app's; only the clock is pushed along.
  for (let i = 0; i < 150; i++) {
    await p.evaluate(() => window.__autopage.loopBeat());
    await p.waitForTimeout(85);
  }
  await p.waitForTimeout(1400);
});

// --- Three: your writing, then theirs --------------------------------------
const markings = await clip("markings", async (p) => {
  await p.waitForTimeout(900);
  await p.evaluate(() => {
    const a = window.__autopage;
    a.marks.set(1, [{ c: "#2f6feb", w: 0.0045, p: [0.17, 0.30, 0.29, 0.32, 0.41, 0.30] }]);
    a.render?.();
  });
  await p.waitForTimeout(3200);
  await p.evaluate(() => {
    const a = window.__autopage;
    a.mergeMarks(a.readMarksFile(JSON.stringify({
      kind: "marks", volti: 1, from: "Mrs Kim",
      score: { id: a.state.scoreId, name: "sample", pages: a.state.pageCount },
      pages: { 1: [
        { c: "#d4303a", w: 0.0055, p: [0.19, 0.44, 0.33, 0.47, 0.47, 0.44] },
        { c: "#d4303a", w: 0.0055, p: [0.52, 0.43, 0.59, 0.50] },
      ] },
    })));
  });
  await p.waitForTimeout(5200);
});

await b.close();

// --- Cut it together --------------------------------------------------------
//
// Everything is normalised to one codec, size and frame rate first. Concat
// refuses to join streams that disagree, and a still held by `-loop` is not
// the same kind of stream as a screen recording however alike they look.
const raws = { turning, practice, markings };
const parts = [];
CUT.forEach((step, i) => {
  const out = join(CLIPS, `part${String(i).padStart(2, "0")}.mp4`);
  if (step.card) {
    ff("-loop", "1", "-t", String(step.hold), "-i", join(CLIPS, `card${step.card}.png`),
       "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p",
       "-vf", `scale=${SIZE.width}:${SIZE.height}`, out);
  } else {
    // From a second in: the first frames of a recording are the page still
    // settling, which is not what the card just promised.
    ff("-ss", "1", "-t", String(step.seconds), "-i", raws[step.clip],
       "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p",
       "-vf", `scale=${SIZE.width}:${SIZE.height}`, out);
  }
  parts.push(out);
});

const list = join(CLIPS, "parts.txt");
writeFileSync(list, parts.map((f) => `file '${f}'`).join("\n"));
const film = join(OUT, "volti-60s.mp4");
ff("-f", "concat", "-safe", "0", "-i", list, "-c", "copy", film);

const length = execFileSync("ffprobe", [
  "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", film,
]).toString().trim();
console.log(`\nfilm: ${film}  (${Number(length).toFixed(1)}s)`);
