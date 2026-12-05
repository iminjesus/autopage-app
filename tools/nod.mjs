// Nod yes, shake no.
//
// Two of either, inside a second and a half, to start and stop the click.
// The thing that makes this dangerous rather than merely fiddly is that a
// musician keeps time with their head: nodding along to the music is the most
// common involuntary movement there is in front of this camera, and a click
// starting by itself in the middle of a service is a much worse failure than
// a page turning by itself. So most of what is below is the cases that must
// NOT fire.
//
// The face is synthetic. Nothing here says what a real nod measures — there
// is no face in this container — so the thresholds are not validated by this
// file. What it validates is the shape of the rule: two the same way is a
// nod, alternating is a shake, one of either is nothing, and a score whose
// tempo nobody opened cannot be made to click at all.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

const b = await chromium.launch({
  executablePath,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const p = await (await b.newContext({ viewport: { width: 834, height: 1194 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => { if (m.type() === "error" && !m.text().includes("XNNPACK")) errs.push(m.text()); });

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

/**
 * A head that can nod and shake, pushed through the real frame handler.
 *
 * `moves` is a list of [axis, amount, seconds]: "p" pitches the chin, "y"
 * turns it, 0 is resting. The face is otherwise the one the other gesture
 * tests use — eyes open, head level — so nothing here can turn a page.
 */
const HEAD = (moves, { fps = 30, tail = 1.1 } = {}) => p.evaluate(([moves, fps, tail]) => {
  const A = window.__autopage;
  const base = (window.__simClock ?? 0) + 2000;
  const face = (pitch, turn) => {
    // Nodding swings the head about the neck, which is below and behind the
    // face, so the whole face travels down the frame and back — that is what
    // the app measures, and a simulator that only moved the nose was
    // modelling the proxy that did not work on a real head.
    const half = 0.06, cx = 0.5 + turn * 0.05, cy = 0.32 - pitch * 0.05;
    const L = { x: cx + half, y: cy };
    const R = { x: cx - half, y: cy };
    const pt = (x, y) => ({ x, y, z: 0 });
    const m = [];
    m[10] = pt(0.5, cy - 0.12);
    m[152] = pt(0.5, cy + 0.18);
    m[1] = pt(0.5 + turn * 0.06, cy + 0.04);
    m[386] = pt(L.x, L.y - 0.0075);
    m[374] = pt(L.x, L.y + 0.0075);
    m[362] = pt(L.x - 0.02, L.y);
    m[159] = pt(R.x, R.y - 0.0075);
    m[145] = pt(R.x, R.y + 0.0075);
    m[133] = pt(R.x + 0.02, R.y);
    m[33] = pt(R.x - 0.02, R.y);
    m[263] = pt(L.x + 0.02, L.y);
    return m;
  };
  const shapes = ["eyeBlinkLeft", "eyeBlinkRight", "browInnerUp", "browDownLeft", "browDownRight"]
    .map((categoryName) => ({ categoryName, score: 0 }));

  let t = 0;
  const push = (pitch, turn, secs) => {
    for (let i = 0; i < Math.max(1, Math.round(secs * fps)); i++) {
      A.processFrame(face(pitch, turn), shapes, base + (t++) * (1000 / fps));
    }
  };
  // A second of rest first. The app wants half of one before it will take the
  // first of a pair, which is the thing that keeps a musician's time-keeping
  // out of this, so a replay with no rest in it tests nothing.
  push(0, 0, 1);
  for (const [axis, amount, secs] of moves) {
    push(axis === "p" ? amount : 0, axis === "y" ? amount : 0, secs);
  }
  push(0, 0, tail); // long enough for a held pair to be released, or not
  window.__simClock = base + t * (1000 / fps);
  return { ticking: A.ticking, page: A.state.page };
}, [moves, fps, tail]);

// A single dip of the chin, and a single turn of the head.
const DIP = (n = 1) => Array.from({ length: n }, () => [["p", -1, 0.18], [0, 0, 0.18]]).flat();
const TURN = (sides) => sides.map((s) => [["y", s, 0.16], [0, 0, 0.1]]).flat();

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(700);

// --- Off until it has been measured ---------------------------------------
//
// The thresholds in the code are guesses — there was no face to measure them
// on — and a guess at the gap between a deliberate nod and a head keeping
// time is a click starting by itself during a service. So nothing below
// works until the measurement has been taken.
await p.evaluate(() => localStorage.removeItem("autopage.headCal"));
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount > 0, { timeout: 20000 });
await p.waitForTimeout(500);
await p.click("#tempoTab");
await p.waitForTimeout(250);
check(!(await p.evaluate(() => window.__autopage.headCal)), "it starts unmeasured");
check(!/Nod twice/.test(await p.textContent("#tempoNote")),
  "and does not offer a gesture it is not doing");
await p.click("#tempoTab");
await p.waitForTimeout(200);
let r0 = await HEAD(DIP(2));
check(!r0.ticking, "so two nods do nothing at all");

// Measured, on a head whose playing movement is a third of its nod.
const feed = async (pitchOf, yawOf, secs) => {
  const until = Date.now() + secs * 1000;
  let i = 0;
  while (Date.now() < until) {
    await p.evaluate(([pitch, turn]) => {
      const face = (pitch, turn) => {
        // The same head as above: a nod travels, it does not just foreshorten.
        const half = 0.06, cx = 0.5 + turn * 0.05, cy = 0.32 - pitch * 0.05;
        const L = { x: cx + half, y: cy }, R = { x: cx - half, y: cy };
        const pt = (x, y) => ({ x, y, z: 0 });
        const m = [];
        m[10] = pt(0.5, cy - 0.12); m[152] = pt(0.5, cy + 0.18);
        m[1] = pt(0.5 + turn * 0.06, cy + 0.04);
        m[386] = pt(L.x, L.y - 0.0075); m[374] = pt(L.x, L.y + 0.0075); m[362] = pt(L.x - 0.02, L.y);
        m[159] = pt(R.x, R.y - 0.0075); m[145] = pt(R.x, R.y + 0.0075); m[133] = pt(R.x + 0.02, R.y);
        m[33] = pt(R.x - 0.02, R.y); m[263] = pt(L.x + 0.02, L.y);
        return m;
      };
      const shapes = ["eyeBlinkLeft", "eyeBlinkRight", "browInnerUp", "browDownLeft", "browDownRight"]
        .map((categoryName) => ({ categoryName, score: 0 }));
      window.__autopage.processFrame(face(pitch, turn), shapes, performance.now());
    }, [pitchOf(i), yawOf(i)]);
    i++;
    await p.waitForTimeout(33);
  }
};
const still = () => 0;
const wave = (amp, period) => (i) => amp * Math.sin((2 * Math.PI * i) / period);

await p.click("#tempoTab");
await p.waitForTimeout(250);
await p.click("#headCalBtn");
await p.waitForTimeout(300);
check(await p.locator("#camPreview").isVisible(), "measuring shows the camera and a prompt");
await feed(wave(0.35, 18), wave(0.2, 23), 6.4); // playing, keeping time
await feed(wave(1, 11), still, 5.4);            // nodding, deliberately
await feed(still, wave(1, 11), 5.4);            // shaking, deliberately
await p.waitForTimeout(400);
const saved = await p.evaluate(() => JSON.parse(localStorage.getItem("autopage.headCal") ?? "null"));
check(saved && saved.nod > 0 && saved.shake > 0, `measured: ${JSON.stringify(saved)}`);
// The simulator's nod amplitude, in the app's units: the face travels
// amplitude x 0.05 of the frame, against 0.16 between the eyes.
const PLAYING_NOD = 0.35 * 0.05 / 0.16;
const DELIBERATE = 1.0 * 0.05 / 0.16;
check(saved.nod > PLAYING_NOD && saved.nod < DELIBERATE,
  `the limit sits between playing (${PLAYING_NOD.toFixed(3)}) and a nod (${DELIBERATE.toFixed(3)}): ${saved.nod.toFixed(3)}`);
await p.click("#tempoTab");
await p.waitForTimeout(250);
check(/Nod twice/.test(await p.textContent("#tempoNote")),
  "and now it says what the gesture is");
await p.click("#tempoTab");
await p.waitForTimeout(200);

// --- Not on a score nobody asked for a click on ---------------------------
//
// The first and most important case. Most Sundays the tempo panel is never
// opened, and on those the camera must not be able to make a sound. Opened
// fresh, because the measurement above went through that panel.
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(600);
check(!(await p.evaluate(() => window.__autopage.tempoWanted)),
  "a freshly opened score has not been asked for a click");
let r = await HEAD(DIP(2));
check(!r.ticking, "so nodding twice at it does nothing at all");

// --- Once the tempo has been opened ---------------------------------------
await p.click("#tempoTab");
await p.waitForTimeout(250);
await p.click("#tempoTab"); // shut again: the gesture is for when it is shut
await p.waitForTimeout(250);
check(await p.evaluate(() => window.__autopage.tempoWanted),
  "opening the tempo panel is how you ask");

r = await HEAD(DIP(1));
check(!r.ticking, "one nod is a musician keeping time, and starts nothing");

r = await HEAD(DIP(2));
check(r.ticking, "two starts the click");

// --- Keeping time is not a nod -------------------------------------------
//
// The case this whole feature can fail on, and it has two halves.
//
// A head going up and down in time with the music crosses the threshold over
// and over. What it never does is stop after two, so a pair is held and
// thrown away if a third arrives — that covers the whole of a song.
//
// What that cannot cover is the moment somebody stops: the last two beats of
// nodding along are the same shape as a deliberate double. Nothing in the
// timing separates those. What separates them is size — keeping time is a
// fraction of a deliberate nod — and the only way to know where the line
// falls on a given head at a given stand is to measure it, which is what
// "Measure the nod" in the tempo panel is for. The numbers below are the
// ratio that calibration refuses to save below.
const ensureStopped = async () => {
  await p.click("#tempoTab");
  await p.waitForTimeout(200);
  if (await p.evaluate(() => window.__autopage.ticking)) await p.click("#tempoPlay");
  await p.waitForTimeout(150);
  await p.click("#tempoTab");
  await p.waitForTimeout(200);
};

// Nodding along, at 94 to the minute and as hard as a deliberate nod: the
// worst case there is. Read while it is still going, because that is when it
// would start a click somebody is playing over.
await ensureStopped();
const KEEPING_TIME = Array.from({ length: 10 }, () => [["p", -1, 0.16], [0, 0, 0.16]]).flat();
r = await HEAD(KEEPING_TIME, { tail: 0 });
check(!r.ticking, "ten beats of nodding along, as hard as a nod, start nothing");

await ensureStopped();
r = await HEAD([[0, 0, 1], ...KEEPING_TIME], { tail: 0 });
check(!r.ticking, "nor does it when the nodding starts out of stillness");

// And at the size keeping time actually is beside a deliberate nod, it never
// reaches the threshold at all — stopping included.
await ensureStopped();
r = await HEAD(Array.from({ length: 10 }, () => [["p", -0.35, 0.16], [0, 0, 0.16]]).flat());
check(!r.ticking, "and at a third the size it never reaches the threshold, even on stopping");

// --- And two shakes stop it -----------------------------------------------
await p.click("#tempoTab");
await p.waitForTimeout(200);
await p.click("#tempoPlay"); // running again, to be shaken off
await p.waitForTimeout(150);
await p.click("#tempoTab");
await p.waitForTimeout(200);
r = await HEAD(TURN([1, -1]));
check(r.ticking, "one shake across and back leaves it running");

r = await HEAD(TURN([1, -1, 1, -1]));
check(!r.ticking, "shaking it off stops the click");

// --- The two are not each other -------------------------------------------
//
// Told apart by which way the excursions go, not by how big they are: a nod
// is twice to the same side, a shake alternates. A hard shake moves the chin
// too, so "no" being heard as "yes" is the one that has to be impossible.
await p.evaluate(() => window.__autopage.setTempo(100));
r = await HEAD(TURN([1, -1, 1, -1]));
check(!r.ticking, "a shake is never heard as a nod");

r = await HEAD(DIP(2));
check(r.ticking, "and a nod still is one");
r = await HEAD(DIP(2));
check(r.ticking, "nodding at a click that is already going changes nothing");
r = await HEAD(TURN([1, -1, 1, -1]));
check(!r.ticking, "stopped again");
r = await HEAD(TURN([1, -1, 1, -1]));
check(!r.ticking, "and shaking at a stopped one changes nothing either");

// --- A held pair does not outlive the gesture -----------------------------
//
// Found by this file rather than reasoned out: a pair waiting to see whether
// the head stops was still waiting when the frames came back, and fired on
// the first one. In the app that is a camera stall or the iPad being put
// down, and a click starting by itself minutes later.
await ensureStopped();
r = await HEAD(DIP(2), { tail: 0 }); // two nods, then the frames stop dead
check(!r.ticking, "two nods with the frames cut off straight after do not fire");
await p.waitForTimeout(100);
r = await HEAD([], { tail: 0.2 }); // and the camera comes back, seconds later
check(!r.ticking, "and do not fire when the camera comes back either");

// --- None of it turns a page ----------------------------------------------
//
// The head is the page turner's instrument too. A nod is pitch and a shake is
// yaw; a turn is roll, and the turn gate already refuses to fire while the
// head is sweeping. This is here because that is an assumption, and
// assumptions about this camera have been wrong before.
const before = await p.evaluate(() => window.__autopage.state.page);
await HEAD(DIP(2));
await HEAD(TURN([1, -1, 1, -1]));
await HEAD(DIP(3));
const after = await p.evaluate(() => window.__autopage.state.page);
check(after === before, `nodding and shaking never turn a page (${before} -> ${after})`);

// --- Nothing at all while there is no face --------------------------------
await p.evaluate(() => {
  for (let i = 0; i < 10; i++) window.__autopage.processFrame(null, null, performance.now() + i * 33);
});
check(true, "an empty frame is survivable");

// --- It refuses to save a measurement that cannot work --------------------
//
// A nod no bigger than the head moves anyway cannot be told from it, and no
// threshold rescues that. Saying so beats storing a number that spends the
// morning starting a click on its own.
await p.evaluate(() => localStorage.removeItem("autopage.headCal"));
await p.click("#tempoTab");
await p.waitForTimeout(250);
await p.click("#headCalBtn");
await p.waitForTimeout(300);
await feed(wave(1, 18), wave(1, 23), 6.4); // playing, with a lot of movement
await feed(wave(1, 11), still, 5.4);       // a "nod" the same size as that
await feed(still, wave(1, 11), 5.4);
await p.waitForTimeout(400);
check(!(await p.evaluate(() => localStorage.getItem("autopage.headCal"))),
  "a nod no bigger than the head moves anyway is not saved");
check(/Not saved/.test(await p.textContent("#gestureStatus")),
  `and it says why: ${JSON.stringify((await p.textContent("#gestureStatus")).slice(0, 72))}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "two nods start it, two shakes stop it, and nothing else does either");
process.exit(bad ? 1 : 0);
