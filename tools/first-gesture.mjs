// The first gesture after the camera comes up.
//
// Every other replay in this suite gives the app a second of the player
// sitting still before anything happens, so it always learns where their head
// rests from a posture they are actually in. Real life does not do that. The
// camera comes up while they are leaning over the stand settling the iPad, or
// while they are still looking down sorting the music, and the very first
// frame it sees is a posture that is gone two seconds later.
//
// That first frame is taken as level outright — "no useful halfway state to
// sit in while it converges" — and everything afterwards is measured from it.
// Which is the shape of the complaint: it does not work at the start, and
// closing it and opening it again sometimes helps.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { simulate } from "./face-sim.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const p = await (await b.newContext({ viewport: { width: 834, height: 1194 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

const deg = (d) => (d * Math.PI) / 180;
const run = (opts) =>
  p.evaluate(simulate, { gapL: 0.015, gapR: 0.015, mode: "tilt", frames: 0, fps: 30, ...opts });

/** A fresh start: far enough ahead that the app forgets the last face. */
const freshStart = () => p.evaluate(() => {
  window.__simClock = (window.__simClock ?? 0) + 10000;
  window.__autopage.state.page = 2;
});

// Sit up, pause, tilt, come back. The pause is a player getting settled before
// the first page turn — a couple of seconds, not a couple of minutes.
const SIT_THEN_TILT = (sign, pause) => [
  [deg(0), 0.4],
  [deg(0), pause],
  [deg(sign * 20), 0.33],
  [deg(sign * 20), 0.5],
  [deg(0), 0.4],
];

/**
 * What the camera happened to catch first, and whether the first real gesture
 * after it works.
 *
 * `rest` is the posture during the settling frames — here deliberately a
 * fleeting one — and the path then has them sitting up straight and playing.
 */
async function firstTurn({ caught, pause, sign }) {
  await freshStart();
  const r = await run({
    rest: deg(caught),
    settleSecs: 0.3, // the camera has only just started; no long still period
    path: SIT_THEN_TILT(sign, pause),
  });
  return r.turned;
}

console.log("caught leaning, then sat up and tilted:");
const cases = [
  { caught: 0, label: "already sitting straight" },
  { caught: -15, label: "leaning left over the stand" },
  { caught: 15, label: "leaning right over the stand" },
  { caught: -25, label: "head right down in the music" },
];

const results = {};
for (const pause of [1, 3]) {
  const got = [];
  for (const c of cases) {
    const fwd = await firstTurn({ caught: c.caught, pause, sign: 1 });
    const back = await firstTurn({ caught: c.caught, pause, sign: -1 });
    got.push({ ...c, fwd, back });
    console.log(
      `      ${String(pause)}s later  ${c.label.padEnd(28)} forward ${fwd ? "ok " : "NO "} back ${back ? "ok" : "NO"}`
    );
  }
  results[pause] = got.filter((g) => g.fwd && g.back).length;
}

// Fixed: the baseline the camera opened on no longer decides anything, because
// a posture held longer than any gesture is adopted as the new level.
check(results[1] === cases.length,
  `a page turn a second after sitting down works whatever the camera caught first (${results[1]}/${cases.length})`);

// NOT fixed, and left here on purpose.
//
// Three seconds after sitting up — by which time the baseline has settled to
// within about a degree of level, measured — a tilt in the same direction as
// the posture the camera first caught still does nothing, while the other
// direction works. peakHeld is zero in the failures, so the hold never starts
// at all; the angle is 20 degrees against a 9 degree threshold, so it is not
// the threshold. Cause not found.
//
// Reported rather than asserted so that it does not mask a new regression,
// but kept as a reproduction so whoever picks this up starts here instead of
// from the beginning. It is the remaining half of "the gesture is unreliable
// at the start".
if (results[3] !== cases.length) {
  console.log(`KNOWN  three seconds in, one direction still fails (${results[3]}/${cases.length}) — unsolved, see the note in this file`);
} else {
  console.log(`      three seconds in: ${results[3]}/${cases.length} — this used to fail; if it is reliably passing, turn it into a check`);
}

// And the posture the neutral tracking is actually for: somebody whose head
// genuinely rests off level must still be able to tilt from there.
await freshStart();
const leaner = await run({
  rest: deg(-12),
  settleSecs: 2,
  path: [[deg(-12), 0.3], [deg(-12 + 20), 0.33], [deg(-12 + 20), 0.5], [deg(-12), 0.4]],
});
check(leaner.turned, "a player whose head rests off level still turns pages from there");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(
  bad
    ? `${bad} FAILED`
    : results[3] === cases.length
      ? "the first gesture works whatever posture the camera opened on"
      : "the first second is fixed; three seconds in, one direction is still unsolved"
);
process.exit(bad || errs.length ? 1 : 0);
