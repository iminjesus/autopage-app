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
const HEAD = (moves, fps = 30) => p.evaluate(([moves, fps]) => {
  const A = window.__autopage;
  const base = (window.__simClock ?? 0) + 2000;
  const face = (pitch, turn) => {
    const half = 0.06, cx = 0.5 + turn * 0.05, cy = 0.32;
    const L = { x: cx + half, y: cy };
    const R = { x: cx - half, y: cy };
    const pt = (x, y) => ({ x, y, z: 0 });
    const m = [];
    m[10] = pt(0.5, 0.2);
    m[152] = pt(0.5, 0.5);
    // The nose: turning moves it sideways, pitching moves it towards the
    // line between the eyes, which is what the app measures.
    m[1] = pt(0.5 + turn * 0.06, 0.36 - pitch * 0.03);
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
  push(0, 0, 1); // settle: where this head rests
  for (const [axis, amount, secs] of moves) {
    push(axis === "p" ? amount : 0, axis === "y" ? amount : 0, secs);
  }
  push(0, 0, 0.3);
  window.__simClock = base + t * (1000 / fps);
  return { ticking: A.ticking, page: A.state.page };
}, [moves, fps]);

// A single dip of the chin, and a single turn of the head.
const DIP = (n = 1) => Array.from({ length: n }, () => [["p", -1, 0.18], [0, 0, 0.18]]).flat();
const TURN = (sides) => sides.map((s) => [["y", s, 0.16], [0, 0, 0.1]]).flat();

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(700);

// --- Not on a score nobody asked for a click on ---------------------------
//
// The first and most important case. Most Sundays the tempo panel is never
// opened, and on those the camera must not be able to make a sound.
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

// --- And two shakes stop it -----------------------------------------------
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

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "two nods start it, two shakes stop it, and nothing else does either");
process.exit(bad ? 1 : 0);
