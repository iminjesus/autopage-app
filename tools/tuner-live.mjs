// The tuner, through a real microphone.
//
// tuner.mjs checks the arithmetic against tones built in memory. This checks
// the half that arithmetic cannot: that tapping Listen opens the microphone,
// that samples arrive from it, that they reach the same arithmetic, and that
// what comes back is on the screen. Four faults this month were in a step no
// test walked, and the hand loop was the last of them.
//
// Chromium will play a file into the fake microphone, so the note being
// listened to is one this file wrote and therefore knows the pitch of.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SR = 48000;

/** A note, as a 16-bit PCM wav, because that is what Chromium will play. */
function wav(hz, seconds = 20) {
  const n = SR * seconds;
  const body = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    // Harmonics, so it is a note rather than the one signal every detector
    // gets right.
    const t = i / SR;
    const v = Math.sin(2 * Math.PI * hz * t)
      + 0.5 * Math.sin(4 * Math.PI * hz * t)
      + 0.25 * Math.sin(6 * Math.PI * hz * t);
    body.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 9000))), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + body.length, 4);
  head.write("WAVE", 8);
  head.write("fmt ", 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);   // PCM
  head.writeUInt16LE(1, 22);   // mono
  head.writeUInt32LE(SR, 24);
  head.writeUInt32LE(SR * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(body.length, 40);
  return Buffer.concat([head, body]);
}

const dir = mkdtempSync(join(tmpdir(), "autopage-tuner-"));
// A4, thirteen cents sharp: far enough out to be read as out, near enough to
// still be an A. A tuner that is only ever shown a note that is exactly
// right has not been shown anything.
const CENTS = 13;
const HZ = 440 * Math.pow(2, CENTS / 1200);
const tonePath = join(dir, "tone.wav");
writeFileSync(tonePath, wav(HZ));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({
  executablePath,
  args: [...CAMERA_ARGS, `--use-file-for-fake-audio-capture=${tonePath}%noloop`],
});
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ["microphone"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
const A = (fn) => p.evaluate(fn);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${new URL(".", import.meta.url).pathname}../fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, null, { timeout: 25000 });

// --- It is where the click is, and off until asked ------------------------
await p.click("#tempoTab");
await p.waitForTimeout(300);
check(await p.locator("#tunerBtn").isVisible(), "the tuner is in the panel the metronome is in");
check(!(await p.isVisible("#tunerBox")), "and says nothing until it is listening");
check(!(await A(() => window.__autopage.tunerOn)), "with the microphone shut");
check((await p.textContent("#tunerBtn")).trim() === "Listen",
  `the button offers to listen: "${(await p.textContent("#tunerBtn")).trim()}"`);

// --- Listening -----------------------------------------------------------
await p.click("#tunerBtn");
await p.waitForFunction(() => window.__autopage.tunerOn, null, { timeout: 15000 });
check(await p.isVisible("#tunerBox"), "tapping Listen opens the reading");

// Readings, not just a timer: the one thing that cannot be true while the
// loop sits idle.
await p.waitForFunction(() => window.__autopage.tunerReadings > 0, null, { timeout: 15000 });
check((await A(() => window.__autopage.tunerReadings)) > 0,
  `samples reach the arithmetic: ${await A(() => window.__autopage.tunerReadings)} readings`);

await p.waitForFunction(() => window.__autopage.tunerNote !== null, null, { timeout: 15000 });
const note = await A(() => window.__autopage.tunerNote);
check(note?.name === "A" && note?.octave === 4,
  `and the note comes back named: ${note ? note.name + note.octave : "nothing"}`);
check(Math.abs(note.cents - CENTS) <= 3,
  `${CENTS} cents sharp is read as ${note.cents >= 0 ? "+" : ""}${note.cents}`);

// --- On the screen, which is the whole point ------------------------------
const shown = await A(() => window.__autopage.tunerShown);
check(shown.note === "A4", `the panel says the note: "${shown.note}"`);
check(/\+\d+ cents/.test(shown.cents), `and how far off: "${shown.cents}"`);
check(!shown.inTune, "and does not call thirteen cents sharp in tune");
{
  // Sharp pushes the needle right of centre, which is the only part of this
  // anybody reads while playing.
  const at = parseFloat(shown.needle);
  check(at > 50 && at < 70, `with the needle right of centre: ${shown.needle}`);
}

// --- What it costs the page turn ------------------------------------------
//
// The thing added beside the face loop last week halved it. Measured here
// rather than assumed, by the same counter.
await p.evaluate(() => window.__autopage.startGesture());
await p.waitForFunction(() => document.getElementById("camPreview").readyState >= 2,
  null, { timeout: 30000 });
await p.waitForTimeout(1200);
const rate = async () => {
  const before = await A(() => window.__autopage.faceFrames);
  const t0 = Date.now();
  await p.waitForTimeout(6000);
  return ((await A(() => window.__autopage.faceFrames)) - before) / ((Date.now() - t0) / 1000);
};
const withTuner = await rate();
await p.click("#tunerBtn");
await p.waitForFunction(() => !window.__autopage.tunerOn, null, { timeout: 10000 });
const without = await rate();
console.log(`      face with tuner: ${withTuner.toFixed(1)} fps, without: ${without.toFixed(1)} fps`);
check(withTuner > without * 0.85,
  `listening costs the page turn almost nothing: ${Math.round((1 - withTuner / without) * 100)}%`);

// --- And stopping stops --------------------------------------------------
check(!(await p.isVisible("#tunerBox")), "stopping puts the reading away");
check((await p.textContent("#tunerBtn")).trim() === "Listen", "and offers to listen again");
{
  const was = await A(() => window.__autopage.tunerReadings);
  await p.waitForTimeout(800);
  check((await A(() => window.__autopage.tunerReadings)) === was,
    "with nothing still being read in the background");
}

// --- And it does not listen on behind a closed panel ----------------------
//
// The click carries on when the panel shuts, because that is what a click is
// for. A microphone does not: one left open behind the music is not a thing
// to find out about later.
await p.click("#tunerBtn");
await p.waitForFunction(() => window.__autopage.tunerOn, null, { timeout: 15000 });
await A(() => window.__autopage.showMenu("setup"));
await p.waitForTimeout(400);
check(!(await A(() => window.__autopage.tunerOn)),
  "leaving the panel stops the listening");
check(!(await A(() => window.__autopage.micLive)),
  "and lets go of the microphone with it");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the tuner hears the note and says how far off it is");
process.exit(bad || errs.length ? 1 : 0);
