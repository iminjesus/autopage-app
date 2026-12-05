// The click, and the reason it is in a score reader.
//
// A metronome is not a hard thing to write. What makes this one worth having
// inside the page turner rather than beside it is that the tempo belongs to
// the song: open the chart and the number is already right, the same way the
// key already is. So most of this is about the number following the score
// around, and the rest is about the clicks landing where they should.
//
// The timing is checked on the audio clock, not with a stopwatch. A test that
// measures when setInterval fired would be measuring the thing the look-ahead
// scheduler exists to stop mattering.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "volti-tempo-"));
const one = join(dir, "One.pdf");
const two = join(dir, "Two.pdf");
execFileSync("python3", [join(here, "make-test-pdf.py"), "One", one]);
execFileSync("python3", [join(here, "make-test-pdf.py"), "Two", two]);

const b = await chromium.launch({
  executablePath,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => { if (m.type() === "error" && !m.text().includes("XNNPACK")) errs.push(m.text()); });

let bad = 0;
const check = (ok, line) => { if (!bad && !ok) bad++; else if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// Every click the app schedules, with the audio-clock time it was booked for.
const WATCH = `
  window.__clicks = [];
  const realStart = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) {
    window.__clicks.push({ at: when ?? 0, hz: Math.round(this.frequency.value) });
    return realStart.apply(this, arguments);
  };
`;
await p.addInitScript(WATCH);

const open = async (path, name) => {
  await p.setInputFiles("#fileInput", path);
  await p.waitForFunction((n) => window.__autopage.state.name === n, name, { timeout: 20000 });
  await p.waitForTimeout(500);
};
const bpm = () => p.evaluate(() => window.__autopage.bpm);
const shown = () => p.evaluate(() => document.getElementById("bpmNow").textContent);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
await open(one, "One.pdf");

// --- It is one of the icons in the corner ---------------------------------
await p.click("#tempoTab");
await p.waitForTimeout(250);
check(await p.locator("#sheetTempo").isVisible(), "the quarter note opens a tempo");
check((await bpm()) === 120 && (await shown()) === "120",
  `a score with no tempo of its own starts at 120 (${await shown()})`);

// --- Setting it ------------------------------------------------------------
for (let i = 0; i < 4; i++) await p.click("#bpmDown");
await p.waitForTimeout(150);
check((await bpm()) === 116 && (await shown()) === "116", `down four is 116 (${await shown()})`);
for (let i = 0; i < 2; i++) await p.click("#bpmUp");
await p.waitForTimeout(150);
check((await bpm()) === 118, `and up two is 118 (${await bpm()})`);

// --- Holding a stepper runs it ---------------------------------------------
//
// 30 to 240 is two hundred taps, which is not a control. A tap still moves
// exactly one, and the click that follows a hold is swallowed — otherwise
// every hold ends one past where it was let go.
const holdFor = async (sel, ms) => {
  const box = await p.locator(sel).boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
  await p.waitForTimeout(200);
};

await p.evaluate(() => window.__autopage.setTempo(120));
await p.waitForTimeout(150);
await holdFor("#bpmUp", 1400);
const ran = await bpm();
check(ran >= 128, `holding + runs the tempo up (120 to ${ran})`);

// And it has to cross the range in a usable time: the gap between steps
// shortens, then the step itself grows to five. Rate alone took five
// seconds to get from one end to the other, which is still not a control.
await p.evaluate(() => window.__autopage.setTempo(60));
await p.waitForTimeout(150);
await holdFor("#bpmUp", 2600);
const far = await bpm();
check(far - 60 > 90, `three seconds covers most of the range (60 to ${far})`);
check(far <= 240, `and never past the top of it (${far})`);
await p.evaluate(() => window.__autopage.setTempo(130));
await p.waitForTimeout(150);

const afterHold = await bpm();
await p.waitForTimeout(300);
check((await bpm()) === afterHold, "and stops the moment it is let go");

await p.click("#bpmDown");
await p.waitForTimeout(150);
check((await bpm()) === afterHold - 1,
  `a tap still moves exactly one, after a hold (${await bpm()})`);

await holdFor("#bpmDown", 1400);
check((await bpm()) < afterHold - 8, `and holding − runs it back down (${await bpm()})`);
check((await bpm()) >= 30, `never below the bottom of the range (${await bpm()})`);

// --- Tapping it ------------------------------------------------------------
//
// The average of the last few gaps, not the last one: a hand tapping along to
// music is a few milliseconds out every time, and following only the most
// recent gap makes the number jump about while somebody is still tapping.
// Tapped from inside the page and timed there, because driving the taps over
// the wire adds tens of milliseconds to each gap and the test would then be
// measuring Playwright.
const tapping = await p.evaluate(async () => {
  const btn = document.getElementById("tapTempo");
  const at = [];
  for (let i = 0; i < 5; i++) {
    at.push(performance.now());
    btn.click();
    await new Promise((r) => setTimeout(r, 400));
  }
  const gaps = at.slice(1).map((t, i) => t - at[i]);
  return { want: 60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length), got: window.__autopage.bpm };
});
check(Math.abs(tapping.got - tapping.want) <= 2,
  `five taps are read back as the tempo they were tapped at: ${tapping.got} against ${tapping.want.toFixed(1)}`);

// --- The clicks land on the audio clock ------------------------------------
await p.evaluate(() => window.__autopage.setTempo(100));
await p.evaluate(() => { window.__clicks.length = 0; });
await p.click("#tempoPlay");
check((await p.locator("#tempoPlay").textContent()) === "Stop", "it says Stop once it is going");
await p.waitForTimeout(2600);
const booked = await p.evaluate(() => window.__clicks.slice());
await p.click("#tempoPlay");

const times = booked.map((c) => c.at);
const gaps = times.slice(1).map((t, i) => t - times[i]).filter((g) => g > 0);
const worst = gaps.length ? Math.max(...gaps.map((g) => Math.abs(g - 0.6))) : 99;
check(gaps.length >= 3, `it books clicks ahead of itself (${gaps.length} gaps in 2.6s)`);
check(worst < 0.002,
  `each one 600ms after the last, to within ${(worst * 1000).toFixed(2)}ms`);
check((await p.locator("#tempoPlay").textContent()) === "Start", "and stops when told");

// --- One of them is the downbeat ------------------------------------------
//
// Without an accent a click is a wall of identical ticks and you have to
// count the bar yourself, which is the job it was turned on to do for you.
const pattern = booked.map((c) => (c.hz === 1500 ? "D" : "."));
const accentsEvery = (marks, n) =>
  marks.length >= n + 1 && marks.every((c, i) => (c === "D") === (i % n === 0));
check(pattern.length >= 4 && pattern[0] === "D",
  `it starts on a downbeat (${pattern.join("")})`);
check(accentsEvery(pattern, 4), `and accents one beat in four: ${pattern.join("")}`);

// --- Beats to a bar --------------------------------------------------------
check(await p.locator("#beatsRow").isVisible(), "the bar length is on the panel");
await p.click("#beatsDown");
await p.waitForTimeout(150);
check((await p.evaluate(() => window.__autopage.beats)) === 3 &&
  (await p.locator("#beatsNow").textContent()) === "3",
  `down one is three to a bar (${await p.locator("#beatsNow").textContent()})`);

await p.evaluate(() => { window.__clicks.length = 0; });
await p.click("#tempoPlay");
await p.waitForTimeout(4200); // long enough for two bars of three at 100 BPM
await p.click("#tempoPlay");
const three = (await p.evaluate(() => window.__clicks.slice()))
  .map((c) => (c.hz === 1500 ? "D" : "."));
check(accentsEvery(three, 3), `and the accent follows it: ${three.join("")}`);

// It stops where a bar can still be counted at either end.
for (let i = 0; i < 6; i++) await p.click("#beatsDown");
await p.waitForTimeout(150);
check((await p.evaluate(() => window.__autopage.beats)) === 1,
  `it will not go below one beat to a bar (${await p.evaluate(() => window.__autopage.beats)})`);
for (let i = 0; i < 12; i++) await p.click("#beatsUp");
await p.waitForTimeout(150);
check((await p.evaluate(() => window.__autopage.beats)) === 8,
  `nor above eight (${await p.evaluate(() => window.__autopage.beats)})`);
await p.evaluate(() => window.__autopage.setBar(4));

// --- It keeps going with the menu shut ------------------------------------
//
// The pen is its menu; the click is not. Folding the panel away to see the
// music must not silence it, and the icon has to say it is still going.
await p.click("#tempoPlay");
await p.waitForTimeout(200);
await p.click("#tempoTab");
await p.waitForTimeout(250);
check(!(await p.locator("#sheetTempo").isVisible()) && (await p.evaluate(() => window.__autopage.ticking)),
  "closing the menu leaves the click running");
check((await p.getAttribute("#tempoTab", "aria-pressed")) === "true",
  "and the icon is lit, so the sound has a visible source");

// --- A stop button, for when the menu is shut -----------------------------
//
// The click comes out of a panel that is closed most of the time. Three taps
// to stop it is two too many in the middle of a rehearsal.
// The menu is shut and the click is running, from the section above.
check(await p.locator("#tempoStop").isVisible(),
  "closing the menu on a running click puts a stop in the corner");
check(!(await p.evaluate(() =>
  document.getElementById("tempoStop").classList.contains("is-stopped"))),
  "showing a stop, because that is what it would do");

await p.click("#tempoStop");
await p.waitForTimeout(250);
check(!(await p.evaluate(() => window.__autopage.ticking)), "tapping it stops the click");
check(await p.locator("#tempoStop").isVisible() &&
  (await p.evaluate(() =>
    document.getElementById("tempoStop").classList.contains("is-stopped"))),
  "and it turns into a play, so the next run-through is one tap");

await p.click("#tempoStop");
await p.waitForTimeout(250);
check(await p.evaluate(() => window.__autopage.ticking), "which starts it again");

await p.click("#tempoTab"); // open the menu again
await p.waitForTimeout(250);
check(await p.locator("#tempoStop").isHidden(),
  "opening the menu takes it away again — the same two buttons, spelled out");
await p.click("#tempoPlay"); // stop
await p.waitForTimeout(200);
await p.click("#tempoTab"); // and shut it
await p.waitForTimeout(200);

// --- The tempo belongs to the score ---------------------------------------
//
// This is the whole argument for the click being in here rather than in an
// app of its own: a metronome beside the score reader cannot know which song
// is on the screen.
await p.evaluate(() => { window.__autopage.setTempo(96); window.__autopage.setBar(6); });
await p.waitForTimeout(200);
await open(two, "Two.pdf");
check(!(await p.evaluate(() => window.__autopage.ticking)),
  "opening another score stops the click rather than playing the last song's tempo over it");
check(await p.locator("#tempoStop").isHidden(),
  "and takes the stop button with it — there is nothing running to stop");
check((await bpm()) === 120 && (await p.evaluate(() => window.__autopage.beats)) === 4,
  `the new score starts at its own defaults (${await bpm()}, ${await p.evaluate(() => window.__autopage.beats)} beats)`);
await p.evaluate(() => { window.__autopage.setTempo(72); window.__autopage.setBar(3); });
await p.waitForTimeout(200);

await open(one, "One.pdf");
check((await bpm()) === 96 && (await p.evaluate(() => window.__autopage.beats)) === 6,
  `coming back to the first score comes back to 96 in 6 (${await bpm()}, ${await p.evaluate(() => window.__autopage.beats)})`);
await open(two, "Two.pdf");
check((await bpm()) === 72 && (await p.evaluate(() => window.__autopage.beats)) === 3,
  `and the second to 72 in 3 (${await bpm()}, ${await p.evaluate(() => window.__autopage.beats)})`);

// And it survives the app being shut.
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount > 0, { timeout: 20000 });
await p.waitForTimeout(600);
check((await bpm()) === 72 && (await p.evaluate(() => window.__autopage.beats)) === 3,
  `a restart reopens the score at its tempo and meter (${await bpm()}, ${await p.evaluate(() => window.__autopage.beats)})`);

// --- And it costs the page turn nothing -----------------------------------
//
// A turn is this app's whole job. The scheduler wakes 40 times a second; if
// that were enough to be felt, the click would have cost more than it is
// worth.
// On a score with somewhere to turn to — the one-page fixtures above cannot
// fail this check, which would make it pass for the wrong reason.
await open("/workspace/autopage-app/fixtures/menuet-in-g.pdf", "menuet-in-g.pdf");
await p.waitForTimeout(400);
await p.click("#tempoTab");
await p.waitForTimeout(200);
await p.click("#tempoPlay");
await p.waitForTimeout(300);
await p.click("#tempoTab");
await p.waitForTimeout(200);
const turn = await p.evaluate(async () => {
  const was = window.__autopage.state.page;
  const t0 = performance.now();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  for (let i = 0; i < 200 && window.__autopage.state.page === was; i++) {
    await new Promise((r) => requestAnimationFrame(r));
  }
  return { ms: performance.now() - t0, page: window.__autopage.state.page, was };
});
check(turn.page !== turn.was && turn.ms < 400,
  `a turn while it is ticking is still a turn (${turn.ms.toFixed(0)}ms, page ${turn.was} to ${turn.page})`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the click is accurate, and the tempo follows the score");
process.exit(bad ? 1 : 0);
