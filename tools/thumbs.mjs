// Changing key with a thumb, mid-song.
//
// A set goes up a tone for the last chorus, and that happens with both hands
// busy and the Setup panel three taps away. A thumb to the camera is the one
// signal a player can give without stopping.
//
// It is held to a stricter standard than a page turn, because it costs more
// to get wrong: a page turned by mistake is turned back, while a key changed
// by mistake rewrites every chord on the stand mid-chorus. What is tested
// here is that strictness — the holding, the letting go, the undo — and not
// whether Google's model knows a thumb when it sees one. A thumb cannot be
// held up to a headless camera, so the readings are handed in directly.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "autopage-thumbs-"));
const chart = join(dir, "chart.pdf");
execFileSync("python3", [`${here}make-chart-pdf.py`, chart, "--tight"]);

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// Read from the app rather than written down here, so the two cannot drift.
/** Feed readings in, at the rate the hand loop runs. */
const hand = (what, ms, score = 0.9) => p.evaluate(({ what, ms, score, HOLD }) => {
  const A = window.__autopage;
  const start = (window.__handClock = (window.__handClock ?? 0) + 2000);
  let fired = 0;
  for (let t = 0; t <= ms; t += 1000 / 6) {
    fired += A.handSignal(what ? { categoryName: what, score } : null, start + t);
  }
  window.__handClock = start + ms;
  return fired;
}, { what, ms, score, HOLD });
const shift = () => p.evaluate(() => window.__autopage.keyShift);
const band = () => p.evaluate(() => {
  const el = document.getElementById("keyBand");
  return el && !el.hidden ? el.textContent : "";
});
/**
 * The band, once it has something to say.
 *
 * What it says is decided where the page is drawn, which is a redraw after
 * the key changes — so reading it in the same breath as the gesture reads it
 * before it has been written. And it is only up for a second or so, so this
 * keeps the first thing it said rather than looking again later and finding
 * it gone.
 */
const bandSoon = async () => {
  for (let i = 0; i < 40; i++) {
    const said = await band();
    if (said) return said;
    await p.waitForTimeout(50);
  }
  return "";
};

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
// Read from the app rather than written down here, so the two cannot drift.
const HOLD = await p.evaluate(() => window.__autopage.thumbHoldMs);
await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
await p.waitForTimeout(900);

// --- Off by default, and nothing fetched for it ----------------------------
check(!(await p.evaluate(() => window.__autopage.thumbsOn)),
  "the hand is not watched until somebody asks for it");
const asked = [];
await p.route("**/gesture_recognizer.task", (r) => { asked.push(1); r.continue(); });
await p.waitForTimeout(300);
check(asked.length === 0, "and the 8MB model is not fetched by a page that only wanted a PDF");

// Switched on in the test without the model: the decision is what is on trial.
await p.evaluate(() => { window.__autopage.thumbsTestOnly = true; });
await p.evaluate(() => { document.getElementById("thumbsOn").checked = true; });

// --- It says what it is seeing ---------------------------------------------
//
// A gesture nobody can watch failing is a gesture nobody can report. The
// first thing this feature produced was "I ticked the box and nothing
// happens", which is unanswerable without a readout.
const report = () => p.evaluate(() => window.__autopage.handReport);
const diagLine = () => p.evaluate(() => {
  const t = document.getElementById("gestureAsym").textContent;
  return t.split("\n").find((l) => l.startsWith("hand")) ?? "";
});
await hand(null, 200);
check((await report()) === "no hand", `it says when there is no hand: "${await report()}"`);
await hand("Thumb_Up", 160);
check((await report()).includes("Thumb_Up 0.90"), `and what it saw: "${await report()}"`);
check((await report()).includes("holding") || (await report()).includes("held"),
  "and that it is waiting for it to be held");
await hand(null, 200);
// Long enough for a second reading at the six a second this helper steps at,
// and still short of the hold — so it has to leave room for one 167ms step
// inside HOLD, whatever HOLD is set to.
await hand("Thumb_Up", HOLD - 100);
check(new RegExp(`held \\d+/${HOLD}ms`).test(await report()),
  `with how far through: "${await report()}"`);
await hand(null, 200);
await hand("Thumb_Up", 160, 0.4);
check((await report()).includes("needs 0.7"),
  `a reading too weak to act on says so rather than nothing: "${await report()}"`);
await hand(null, 300);
await p.evaluate(() => { window.__autopage.handSignal(null, 0); });

// --- One thumb, one tone ---------------------------------------------------
//
// Lopsided on purpose: up for the last chorus is a tone almost every time, so
// asking for it twice would be asking twice for the only thing anybody wants.
check((await hand("Thumb_Up", HOLD + 200)) === 2, "a thumb held up counts once");
check((await shift()) === 2, `and raises the chords a tone — D to E: ${await shift()}`);

// --- Held, not repeated -----------------------------------------------------
//
// The reason for the latch. A thumb held up while somebody thinks about it
// would otherwise walk the key up a tone at a time.
check((await hand("Thumb_Up", 4000)) === 0, "holding it there does not keep going");
check((await report()).includes("put your hand down"),
  `and says why nothing more is happening: "${await report()}"`);
check((await shift()) === 2, `the key stayed where it was put: ${await shift()}`);

// --- Twice is a tone, which is what is actually asked for -------------------
await hand(null, 400);                       // hand down
check((await hand("Thumb_Up", HOLD + 200)) === 2, "a second thumb counts again");
check((await shift()) === 4, `and takes it another tone: ${await shift()}`);
const went = await bandSoon();
check(went.includes("Chords in C"), `the screen says where it went: "${went}"`);

// --- Too brief is not a request --------------------------------------------
await hand(null, 400);
check((await hand("Thumb_Up", 300)) === 0, "a thumb that flashes past is not a request");
check((await shift()) === 4, "so the key does not move");

// --- Nor is a half-sure reading --------------------------------------------
await hand(null, 400);
check((await hand("Thumb_Up", HOLD + 400, 0.4)) === 0, "nor is a reading the model is unsure of");
check((await shift()) === 4, "and the key still does not move");

// --- Down, which is there in case ------------------------------------------
await hand(null, 400);
// Down is a semitone, not a tone: it is the rarer move and a smaller
// correction when it is wanted at all.
check((await hand("Thumb_Down", HOLD + 200)) === -1, "a thumb down lowers it");
check((await shift()) === 3, `by a semitone, not a tone: ${await shift()}`);

// Down used to be a tick of its own, and so did the walk up the white notes.
// Three boxes for one gesture, two of which nobody would ever find a reason
// to clear. It is one box now, and this is what it does.

// --- The undo ---------------------------------------------------------------
//
// The one bad outcome is a key changed by a hand that was not asking. The
// band is already the thing on screen saying it happened, so it is also the
// way back.
const offer = await bandSoon();
check(offer.includes("tap to undo"), `the band offers the way back: "${offer}"`);
// Clicked in the page rather than through the mouse. The band is up for a
// second or so by design, and a test that has to beat that clock is a test
// that fails on a loaded machine for a reason that has nothing to do with
// the band. That it was up, and said so, is what `bandSoon` just checked.
await p.evaluate(() => document.getElementById("keyBand").click());
await p.waitForTimeout(700);
check((await shift()) === 0, "tapping it puts the chart back in its printed key");
check(!(await band()), "and the band goes with it");

// --- A score with no chords ------------------------------------------------
//
// A thumb used to be seen here, counted, and then told there was nothing to
// move. The notes move now, and a score with no chord symbols on it is most
// of the music anybody practises — it is the piano part, not the exception.
await p.setInputFiles("#fileInput", `${here}../fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(900);
await hand(null, 400);
const noChords = await hand("Thumb_Up", HOLD + 400);
check(noChords > 0, `a thumb at a score with no chords moves it (${noChords})`);
check((await shift()) === noChords,
  `and the score goes where the thumb said (${await shift()})`);

// --- And the ladder is climbed from the printed key ------------------------
//
// The step is a tone, except out of E and B where a tone lands on six
// sharps and a semitone lands on a white note. Which key the page is in used
// to be read off the first chord symbol, so a score with none was assumed to
// be in C and stepped a tone whatever it was really in. The stave's own key
// signature is printed evidence and is read now.
await p.setInputFiles("#fileInput", `${here}../fixtures/piano-in-e.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
await p.waitForTimeout(1200);
const inE = await p.evaluate(async () => {
  const k = await window.__autopage.readStaffKey();
  return { key: k, step: window.__autopage.thumbUpSteps };
});
check(inE.key === "E", `four sharps and no chord symbols reads as E: ${inE.key}`);
check(inE.step === 1,
  `so the thumb steps a semitone, to F rather than six sharps: ${inE.step}`);
await hand(null, 400);
const stepped = await hand("Thumb_Up", HOLD + 400);
check(stepped === 1 && (await shift()) === 1,
  `and that is what the hand does (${stepped}, now ${await shift()})`);

// --- And reading it is not something the camera waits for ------------------
//
// The reading is a render of the page at three pixels to the point, tens of
// milliseconds of the one thread the camera also starts on. Asked for from
// render(), it was asked for again on every call that reached it — the
// camera's own retry calls render() when it fails, so the main thread read
// the page over and over while the screen said "Starting the camera…".
//
// Once per page, in a gap, and never two at a time.
const wasScore = await p.evaluate(() => window.__autopage.state.scoreId);
await p.setInputFiles("#fileInput", `${here}../fixtures/nocturne-in-e-flat.pdf`);
await p.waitForFunction((was) => window.__autopage.state.scoreId !== was && window.__autopage.state.pageCount > 0,
  wasScore, { timeout: 20000 });
await p.waitForTimeout(400);
const racing = await p.evaluate(async () => {
  const a = window.__autopage;
  const was = a.staffKeyReads;
  // Five at once, which is what the camera's retry produced: every failure
  // calls render(), and render() asked for this.
  const keys = await Promise.all([1, 2, 3, 4, 5].map(() => a.readStaffKey()));
  return { was, now: a.staffKeyReads, keys };
});
check(racing.now - racing.was === 1,
  `five askings read the page once (${racing.now - racing.was})`);
check(new Set(racing.keys).size === 1 && racing.keys[0] === "Eb",
  `and all five get the same answer: ${[...new Set(racing.keys)].join(" ")}`);

const reads = await p.evaluate(() => window.__autopage.staffKeyReads);
for (let i = 0; i < 4; i++) {
  await p.evaluate(() => window.__autopage.render());
  await p.waitForTimeout(120);
}
check((await p.evaluate(() => window.__autopage.staffKeyReads)) === reads,
  `and drawing the page again does not read it again (${reads} readings, still)`);

// --- And the line is there before it is switched on ------------------------
//
// An empty space answered two different questions — "you have not turned
// this on" and "you turned it on and it is broken" — and the second is the
// one somebody is looking at the panel to ask.
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.removeItem("autopage-thumbs"));
await p.reload({ waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
await p.evaluate(() => window.__autopage.startGesture());
await p.waitForFunction(() => document.getElementById("camPreview").readyState >= 2, null, { timeout: 30000 });
await p.waitForTimeout(1500);
check((await diagLine()).includes("tick"),
  `a chart with chords says how to switch it on: "${await diagLine()}"`);

await p.setInputFiles("#fileInput", `${here}../fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(1500);
check((await diagLine()).includes("tick"),
  `and so does one without them, because it moves too: "${await diagLine()}"`);

// --- The ladder up stays on keys a band can read ---------------------------
//
// Up a tone from E is F#, six sharps, and from B is C#, seven. Those are the
// two places the scale has its own semitone, so a thumb follows the scale
// instead of the interval and the ladder reads C D E F G A B.
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
await p.waitForTimeout(900);
if (!(await p.locator("#sheetScore").isVisible())) {
  await p.click("#scoreTab");
  await p.waitForTimeout(300);
}
await p.evaluate(() => { document.getElementById("thumbsOn").checked = true; });

// The name on its own: "Eb (+3)" starts with "E", which is how the first
// version of this test stopped on Eb and reported that E goes up a tone.
const keyNow = async () => (await p.locator("#keyNow").textContent()).split(" ")[0];
const toKey = async (name) => {
  for (let i = 0; i < 24 && (await keyNow()) !== name; i++) {
    await p.click("#keyUp");
    await p.waitForTimeout(110);
  }
  return (await keyNow()) === name;
};
const steps = () => p.evaluate(() => window.__autopage.thumbUpSteps);

// One clock, going forwards. Two of them, or one that restarts, puts the hold
// in the future and nothing ever counts.
let clock = 0;
const thumb = async () => {
  await p.evaluate((t) => window.__autopage.handSignal(null, t), (clock += 400));
  await p.evaluate((t) => {
    const A = window.__autopage;
    for (let n = 0; n <= 900; n += 160) {
      A.handSignal({ categoryName: "Thumb_Up", score: 0.9 }, t + n);
    }
  }, (clock += 400));
  clock += 1200;
  await p.waitForTimeout(250);
};

check(await toKey("C"), "from a chart put into C");
check((await steps()) === 2, `a thumb is a tone: ${await steps()}`);
check(await toKey("E"), "and in E");
check((await steps()) === 1, `it is a semitone, so E goes to F and not F#: ${await steps()}`);
check(await toKey("B"), "and in B");
check((await steps()) === 1, `the same, so B goes to C and not C#: ${await steps()}`);
check(await toKey("F"), "and back on an ordinary key");
check((await steps()) === 2, `a tone again: ${await steps()}`);

// Walk it, and read the ladder off.
await p.click("#keyReset");
await p.waitForTimeout(200);
await toKey("C");
const ladder = [await keyNow()];
for (let i = 0; i < 6; i++) {
  await thumb();
  ladder.push(await keyNow());
}
check(ladder.join(" ") === "C D E F G A B",
  `six thumbs from C walk the keys a band can read: ${ladder.join(" ")}`);

// And it is not optional. A tone from E is F#, a tone from B is C#: six and
// seven sharps, which is not a key anybody hands a band on a Sunday. There is
// no reading of "up" that wants those, so there is no tick box offering them.
await p.click("#keyReset");
await p.waitForTimeout(200);
await toKey("E");
check((await steps()) === 1, `from E the step is a semitone, always: ${await steps()}`);
await thumb();
check((await keyNow()) === "F", `landing on F, not on F#: ${await keyNow()}`);

// --- A recogniser that blinks is not a hand coming down --------------------
//
// The hold used to be reset by any single frame that did not read a thumb at
// full confidence. At 6fps that meant three clean reads in a row for half a
// second, and a hand recogniser looking at a hand that is moving even
// slightly does not reliably give three in a row — so the thumb had to be
// held for far longer than half a second to land. Which is how it felt:
// "thumbs up barely works, you have to hold it forever".
// On a chart, because a reading that has no chords to move reports that and
// returns nothing — which would make both cases below pass for the wrong
// reason.
await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
await p.waitForTimeout(900);
await p.evaluate(() => window.__autopage.setThumbs(true));

const flaky = await p.evaluate(async ({ HOLD }) => {
  const A = window.__autopage;
  A.handSignal(null, 0); // start from nothing held
  const start = (window.__handClock = (window.__handClock ?? 0) + 5000);
  let fired = 0;
  let t = 0;
  // Half a second of holding, with the recogniser dropping every third read.
  for (let i = 0; t <= HOLD + 200; i++, t += 1000 / 6) {
    const drop = i % 3 === 2;
    fired += A.handSignal(drop ? null : { categoryName: "Thumb_Up", score: 0.9 }, start + t);
  }
  window.__handClock = start + t;
  return { fired };
}, { HOLD });
check(flaky.fired !== 0, `a thumb still counts when every third frame misses it (moved ${flaky.fired})`);
await p.evaluate(() => window.__autopage.handSignal(null, 0));

// --- But a hand that actually goes down does end the hold ------------------
const dropped = await p.evaluate(async ({ HOLD }) => {
  const A = window.__autopage;
  A.handSignal(null, 0);
  const start = (window.__handClock = (window.__handClock ?? 0) + 5000);
  let fired = 0;
  // Most of the hold, then the hand is gone for a second, then the rest.
  for (let t = 0; t < HOLD - 100; t += 1000 / 6) {
    fired += A.handSignal({ categoryName: "Thumb_Up", score: 0.9 }, start + t);
  }
  for (let t = 0; t < 1000; t += 1000 / 6) {
    fired += A.handSignal(null, start + HOLD - 100 + t);
  }
  const back = start + HOLD + 900;
  for (let t = 0; t < 200; t += 1000 / 6) {
    fired += A.handSignal({ categoryName: "Thumb_Up", score: 0.9 }, back + t);
  }
  window.__handClock = back + 400;
  return fired;
}, { HOLD });
check(dropped === 0,
  `a hand put down and raised again starts its half second over (${dropped})`);
await p.evaluate(() => window.__autopage.handSignal(null, 0));
await p.evaluate(() => window.__autopage.setKeyShift?.(0));


// --- And the same ladder in a minor key ----------------------------------
//
// The step is read off the key *signature*, not off the tonic. A chart in E
// minor carries one sharp — G major's signature — and up a tone from it is A:
// three sharps, perfectly ordinary. Measured from the tonic, E minor looked
// like E major, so the thumb took the semitone "escape" and went to F minor:
// four flats, the harder key, and the opposite of what the rule is for.
//
// Reported as "조옮김 thumbs up이 흰건반으로 가기로 했었는데 지금 반키씩
// 올리는데?", from a chart whose very first thumb moved a semitone.
const minorChart = join(dir, "minor.pdf");
execFileSync("python3", [`${here}make-chart-pdf.py`, minorChart, "--minor"]);
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", minorChart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
await p.waitForTimeout(900);
if (!(await p.locator("#sheetScore").isVisible())) {
  await p.click("#scoreTab");
  await p.waitForTimeout(300);
}
await p.evaluate(() => { document.getElementById("thumbsOn").checked = true; });

// The premise: this chart really does read as a minor key. Without it the
// ladder below would be a major one under another name.
check((await keyNow()) === "Em", `the chart reads as E minor: ${await keyNow()}`);
check((await steps()) === 2,
  `and a thumb from it is a tone, because one sharp is not six: ${await steps()}`);

const minorLadder = [await keyNow()];
for (let i = 0; i < 7; i++) {
  await thumb();
  minorLadder.push(await keyNow());
}
check(minorLadder[1] === "F#m",
  `the first thumb goes to F sharp minor, not F minor: ${minorLadder[1]}`);
check(minorLadder.join(" ") === "Em F#m G#m Am Bm C#m Dm Em",
  `and the ladder is the white notes' own relative minors: ${minorLadder.join(" ")}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a thumb moves the key, once, and can be taken back");
process.exit(bad || errs.length ? 1 : 0);
