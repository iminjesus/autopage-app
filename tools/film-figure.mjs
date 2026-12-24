// The shot the app cannot take of itself.
//
// A screen recording of Volti shows pages turning, which is what a PDF
// reader does. What it cannot show is the only thing the app is for: that
// the hands never leave the keys. That needs a player in the frame.
//
// So: the app is recorded behaving exactly as it behaves, a player is drawn
// behind it, and the two are composited. The drawing is visibly a drawing —
// nobody is being shown a person who does not exist — and the turns in it
// are driven from the same list of seconds that drives the app, so the head
// leans at the moment the page actually goes over rather than near it.
//
//   node tools/film-figure.mjs                      -> /tmp/volti-film/figure.mp4
//   node tools/film-figure.mjs /tmp/out ~/King.pdf  -> with a real score in it
//
// Use a real score. The sample is four bars on a white page, which is honest
// about the app and unflattering about the music.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = process.argv[2] ?? "/tmp/volti-film";
const SCORE = process.argv[3] ?? null;
const WORK = join(OUT, "figure");
rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "inherit" });

// The app's own frame, portrait, as it sits on a stand.
const APP = { width: 834, height: 1194 };
const FILM = { width: 1920, height: 1080 };

/**
 * When the page goes over.
 *
 * One list, used twice: to drive the app and to drive the drawing. Written
 * down twice it would drift, and a head that leans a third of a second after
 * the page has already turned is a film that says the gesture does not work.
 */
const FIRST = 2.4;
const GAP = 3.1;
const TURNS = 4;
const CUES = Array.from({ length: TURNS }, (_, i) => FIRST + i * GAP);
const SECONDS = CUES[CUES.length - 1] + 2.6;

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });

/** Whatever .webm a recording context just wrote, newest by time. */
const newest = (dir) => {
  const made = readdirSync(dir)
    .filter((f) => f.endsWith(".webm"))
    .map((f) => ({ f, at: statSync(join(dir, f)).mtimeMs }))
    .sort((x, y) => x.at - y.at);
  if (!made.length) throw new Error(`nothing recorded in ${dir}`);
  return join(dir, made[made.length - 1].f);
};

// --- The app, turning its own pages ---------------------------------------
//
// A keypress rather than a gesture: a real turn needs a real face in front of
// a real camera, and this half of the frame is only the app's half. What the
// player sees is a page going over with nothing on screen having been
// touched, which is true of both.
const appDir = join(WORK, "app");
mkdirSync(appDir, { recursive: true });
{
  const ctx = await b.newContext({
    viewport: APP, deviceScaleFactor: 1, hasTouch: true,
    permissions: ["camera"], recordVideo: { dir: appDir, size: APP },
  });
  const p = await ctx.newPage();
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  if (SCORE) await p.setInputFiles("#fileInput", SCORE);
  else await p.click("#sampleBtn");
  await p.waitForFunction(() => window.__autopage?.state?.pageCount > 0, { timeout: 30000 });
  // The panel away, so the frame is the music and nothing else.
  await p.evaluate(() => window.__autopage.showMenu?.(null));
  await p.waitForTimeout(400);

  const began = Date.now();
  for (const cue of CUES) {
    const wait = cue * 1000 - (Date.now() - began);
    if (wait > 0) await p.waitForTimeout(wait);
    await p.keyboard.press("ArrowRight");
  }
  const left = SECONDS * 1000 - (Date.now() - began);
  if (left > 0) await p.waitForTimeout(left);
  await ctx.close();
  console.log(`app: ${SECONDS}s, keys pressed at ${CUES.map((c) => c.toFixed(1)).join(", ")}`);
}
const appRaw = newest(appDir);

// --- When the page actually went over -------------------------------------
//
// Read out of the recording rather than taken on trust. Playwright starts
// recording when the context is made, which is some unknowable moment before
// the page has loaded, so "the turn happened 2.4s after I pressed the key" is
// not the same as "2.4s into this file". Measuring the lead-in by the clock
// was tried and was wrong by about a second; this reads the picture.
//
// Four turns, a known distance apart, is a pattern nothing else on the screen
// makes — so the run that fits the spacing is the run of turns, and anything
// else the detector reported is discarded.
// How much of the frame has to change to count as something happening. A
// page turn on a mostly white score moves less of the picture than a cut in
// a film does, which is what this number is usually set for.
const SCENE = 0.02;

function turnsIn(file) {
  // showinfo prints to stderr, which execFileSync's return value is not.
  // Read as stdout once and the detector silently finds nothing at all,
  // which looks exactly like a recording with no turns in it.
  const r = spawnSync("ffmpeg",
    ["-v", "info", "-i", file, "-vf", `select='gt(scene,${SCENE})',showinfo`, "-f", "null", "-"],
    { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  const seen = [...String(r.stderr ?? "").matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
  /**
   * The longest chain of changes a turn's distance apart.
   *
   * Not "is there something near first + n*GAP": extrapolating from a
   * candidate lets each step drift a little within tolerance, and a run of
   * three real turns then matched an anchor half a second before the first
   * of them — the loading flicker. Chained from each detection to the next
   * actual one, a wrong anchor cannot reach the second link.
   */
  const SLACK = 0.3;
  let best = [];
  for (const t of seen) {
    const chain = [t];
    for (;;) {
      const want = chain[chain.length - 1] + GAP;
      const next = seen.find((x) => Math.abs(x - want) < SLACK);
      if (next === undefined) break;
      chain.push(next);
    }
    if (chain.length > best.length) best = chain;
  }
  // Two is a coincidence; three is the pattern nothing else on this screen
  // makes. The last turn often goes undetected — the final page of a score
  // can be nearly empty — so four are not required.
  if (best.length < 3) return { first: null, seen };
  return { first: best[0], seen, chain: best };
}
const { first: firstTurn, seen: scenes, chain } = turnsIn(appRaw);
if (firstTurn === null) {
  console.error(`could not find ${TURNS} turns ${GAP}s apart in the recording.`);
  console.error(`scene changes at: ${scenes.map((t) => t.toFixed(2)).join(", ")}`);
  process.exit(1);
}
const appStart = Math.max(0, firstTurn - FIRST);
console.log(`app: turns seen at ${chain.map((t) => t.toFixed(2)).join(", ")}`
  + `, so the shot starts at ${appStart.toFixed(2)}s`);

// --- The player, drawn ----------------------------------------------------
//
// Frames asked for by name, not a recording. Each one says which second it
// is, so the drawn clock cannot drift against the app's however long the
// page took to load.
const FPS = 30;
const framesDir = join(WORK, "frames");
mkdirSync(framesDir, { recursive: true });
let screen;
{
  const ctx = await b.newContext({ viewport: FILM, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const url = new URL("./film-figure.html", import.meta.url).pathname;
  const total = Math.round(SECONDS * FPS);
  for (let i = 0; i < total; i++) {
    const at = (i / FPS).toFixed(4);
    await p.goto(`file://${url}?cues=${CUES.join(",")}&secs=${SECONDS}&at=${at}`,
      { waitUntil: "load" });
    // Drawn before it is photographed. The scene is painted from a
    // requestAnimationFrame, so a screenshot taken the moment the page loads
    // catches it before anything has moved — every frame came out as the
    // opening pose and the head never leaned at all, in a film whose only
    // claim is that it leans at the right moment.
    await p.waitForFunction(() => window.FIGURE_DONE === true, null, { timeout: 10000 });
    if (i === 0) screen = await p.evaluate(() => window.SCREEN);
    await p.screenshot({ path: join(framesDir, `f${String(i).padStart(5, "0")}.png`) });
    if (i % 60 === 0) process.stdout.write(`\rfigure: ${i}/${total} frames`);
  }
  await ctx.close();
  console.log(`\rfigure: ${total} frames at ${FPS}fps, screen at ${JSON.stringify(screen)}`);
}
await b.close();

// --- One frame, both halves ------------------------------------------------
//
// The app is scaled to the height of the drawn screen and centred in it.
// Height rather than width: the stand holds a portrait tablet and the music
// is what has to be legible, so a few pixels of black at the sides is the
// right thing to lose.
const out = join(OUT, "figure.mp4");
mkdirSync(OUT, { recursive: true });
ff(
  "-framerate", String(FPS), "-i", join(framesDir, "f%05d.png"),
  "-i", appRaw,
  "-filter_complex",
  [
    `[1:v]trim=start=${appStart.toFixed(3)},setpts=PTS-STARTPTS,`
      + `scale=-2:${screen.h},setsar=1[app]`,
    `[0:v][app]overlay=x=${screen.x}+(${screen.w}-overlay_w)/2:y=${screen.y}:shortest=1[v]`,
    `[v]fps=${FPS},format=yuv420p[out]`,
  ].join(";"),
  "-map", "[out]",
  "-movflags", "+faststart",
  "-c:v", "libx264", "-preset", "slow", "-crf", "20",
  out
);

const seconds = execFileSync("ffprobe",
  ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out],
  { encoding: "utf-8" }).trim();
console.log(`\n${out}  (${Number(seconds).toFixed(1)}s, ${FILM.width}x${FILM.height})`);
console.log("the hands stay on the keys; the page goes over anyway");
