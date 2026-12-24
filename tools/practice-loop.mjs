// The practice loop: the counting and the ramp, in a real browser.
//
// Two chores a musician does by hand, both of which break the practice while
// they are being done. Counting twenty goes at bars 33–40 is attention that
// was meant to be on the passage. Worse is the ramp: slowly until clean, then
// a little faster — which means stopping to change a number every forty
// seconds for an hour, and every stop is where the hands forget what they had
// just begun to learn.
//
// So the arithmetic has to be right, and it has to be right without anybody
// watching it. The plan is set once; nothing is touched again until it ends.
//
// The click is driven here rather than waited for: a ramp of 60 to 100 at four
// goes a step is about fifteen minutes of real time, which is a practice
// session and not a test. The audio scheduler is tempo.js's business and has
// its own test; what this checks is that the beats are counted into goes, the
// goes into steps, the steps into a tempo, and the whole thing into a line of
// history that survives the score being closed.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// --- The panel is there and shows the plan -------------------------------
await p.click("#tempoTab");
const shown = await A(() => ({
  from: document.getElementById("loopFromNow")?.textContent,
  to: document.getElementById("loopToNow")?.textContent,
  reps: document.getElementById("loopRepsNow")?.textContent,
}));
check(shown.from === "60" && shown.to === "100" && shown.reps === "4",
  `the plan is on the panel: ${JSON.stringify(shown).slice(0, 90)}`);
// "start the loop버튼 밑에는 아무말도 쓰지마". The four numbers are on the
// screen already; a sentence restating them underneath is the same plan
// again, in a form that has to be read to be checked.
const under = await A(() => {
  const out = [];
  let n = document.getElementById("loopPlay").nextElementSibling;
  while (n) {
    if (!n.hidden && n.textContent.trim()) out.push(n.textContent.trim());
    n = n.nextElementSibling;
  }
  return out;
});
check(under.length === 0, `and nothing at all under the button: ${JSON.stringify(under)}`);

// --- The buttons move it, and it survives a reload -----------------------
await p.click("#loopFromUp");
await p.click("#loopRepsDown");
const moved = await A(() => window.__autopage.loopPlan());
check(moved.fromBpm === 61 && moved.repsPerStep === 3,
  `the buttons move the plan: from ${moved.fromBpm}, ${moved.repsPerStep} goes a step`);

// A plan is the song's, so it has to come back with the song — except a length
// chosen while there was a Bars row, which nothing on the panel can change now.
await A(() => {
  const key = Object.keys(localStorage).find((k) => localStorage[k].includes('"repsPerStep"'));
  localStorage[key] = JSON.stringify({ ...JSON.parse(localStorage[key]), bars: 9 });
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });
const back = await A(() => window.__autopage.loopPlan());
check(back.bars === 4 && back.fromBpm === 61 && back.repsPerStep === 3,
  `and is kept with the score across a reload, at ${back.bars} bars: from ${back.fromBpm}, ${back.repsPerStep} a step`);

// --- The ramp ------------------------------------------------------------
//
// Four bars of four, 60 to 72 in steps of 4, two goes at each tempo. Driven a
// beat at a time so fifteen minutes of practice takes a moment, and so the
// tempo can be read at every single step rather than at the end.
const ramp = await A(() => {
  const { __autopage: a } = window;
  a.setLoopPlan({ bars: 1, fromBpm: 60, toBpm: 72, step: 4, repsPerStep: 2 });
  a.startLoop();
  const trail = [];
  let guard = 0;
  while (a.loopStatus().running && guard++ < 500) {
    trail.push(a.loopStatus().bpm);
    a.loopBeat();
  }
  return { trail, status: a.loopStatus() };
});
const tempos = [...new Set(ramp.trail)];
check(JSON.stringify(tempos) === JSON.stringify([60, 64, 68, 72]),
  `the tempo climbs a step at a time: ${tempos.join(" -> ")}`);
check(ramp.status.reps === 8,
  `two goes at each of four tempos: ${ramp.status.reps} goes`);
check(ramp.status.finished,
  "and it stops itself when the target tempo has been played, rather than running on for ever");

// Each tempo gets exactly the goes it was promised — the whole point of the
// plan, and the one thing a player would notice being wrong.
//
// Counted in beats, because the trail is sampled once per beat: two goes of
// one bar of four is eight beats at each tempo. The first version of this
// check compared beats against goes and failed on correct behaviour, which is
// the right way round for a test to be wrong.
const perTempo = ramp.trail.reduce((m, t) => ((m[t] = (m[t] ?? 0) + 1), m), {});
const WANT = 2 * 1 * 4; // repsPerStep x bars x beats per bar
check(Object.values(perTempo).every((beats) => beats === WANT),
  `and no tempo is short-changed or lingered on: ${JSON.stringify(perTempo)} (want ${WANT} each)`);

// --- The click actually stops --------------------------------------------
check(!(await A(() => window.__autopage.ticking)),
  "the click is off once the plan is done, not left ticking at the top tempo");

// --- And the session is written down -------------------------------------
//
// This is the part worth more than the arithmetic: a plan is set again in ten
// seconds, a year of sessions cannot be got back.
const log = await A(() => window.__autopage.loopSessions());
check(log.length === 1, `the session is written down: ${log.length} entry`);
check(log[0]?.reached === 72 && log[0]?.reps === 8 && log[0]?.finished === true,
  `with what was actually done: ${JSON.stringify(log[0] ?? null)}`);
// Written, and not shown back: the history under the button has gone with
// the rest of what was under it. Keeping the record was never the same
// decision as displaying it, and this is the half worth keeping — a plan is
// set again in ten seconds, a year of sessions cannot be got back.

// A completed plan that was never stopped by hand still has to be recorded —
// practice.js clears `running` from inside the beat, so asking "is it
// running" threw the finished session away. That was the first bug this file
// found, and it threw away the only session anybody would want.
check(log[0]?.at > 0, "even though nobody pressed stop");

// --- Repeat plays the whole climb again ----------------------------------
await p.click("#tempoTab"); // the reload shut it
await p.click("#loopRepeatUp");
await p.click("#tempoTab");
const twice = await A(() => {
  const a = window.__autopage;
  const repeats = a.loopPlan().repeats;
  a.setLoopPlan({ bars: 1, fromBpm: 60, toBpm: 64, step: 4, repsPerStep: 1 });
  a.startLoop();
  const said = document.getElementById("loopLive").textContent;
  const trail = [];
  let guard = 0;
  while (a.loopStatus().running && guard++ < 200) {
    if (a.loopStatus().beats === 0) trail.push(a.loopStatus().bpm);
    a.loopBeat();
  }
  const out = { repeats, trail, said, finished: a.loopStatus().finished, on: a.ticking };
  a.setLoopPlan({ repeats: 1 });
  return out;
});
check(twice.repeats === 2 && JSON.stringify(twice.trail) === "[60,64,60,64]",
  `a repeat of ${twice.repeats} climbs twice, from the bottom each time: ${twice.trail.join(" -> ")}`);
check(twice.finished && !twice.on, "and then stops");
check(/^Loop 1\/2/.test(twice.said), `saying which one it is on: "${twice.said}"`);

// --- Stopping by hand keeps what was done -------------------------------
const halfWay = await A(() => {
  const { __autopage: a } = window;
  a.setLoopPlan({ bars: 1, fromBpm: 80, toBpm: 120, step: 4, repsPerStep: 4 });
  a.startLoop();
  for (let i = 0; i < 4 * 4; i++) a.loopBeat(); // four goes, so one step up
  a.stopLoop();
  return a.loopSessions()[0];
});
check(halfWay?.reps === 4 && halfWay?.reached === 80 && halfWay?.finished === false,
  `an abandoned session is still history: ${JSON.stringify(halfWay)}`);

// --- The passage name is gone, and the record is not ----------------------
//
// "passage필요없음". Naming what was being worked on existed so the history
// under the button could say which four bars it meant; with that history
// gone the name had nothing left to label, and typing one was a question
// asked before any sound came out, of somebody who came here to practise.
//
// What is checked is that taking the label away did not take the records
// away with it, which is the mistake this would be.
const kept = await A(async () => {
  const { __autopage: a } = window;
  const id = a.state.scoreId;
  localStorage.removeItem(`autopage-practice:${id}`);
  a.setLoopPlan({ bars: 1, fromBpm: 130, toBpm: 138, step: 4, repsPerStep: 2 });
  a.startLoop();
  let g = 0;
  while (a.loopStatus().running && g++ < 400) a.loopBeat();
  a.setLoopPlan({ bars: 1, fromBpm: 60, toBpm: 120, step: 4, repsPerStep: 4 });
  a.startLoop();
  for (let i = 0; i < 4 * 5; i++) a.loopBeat(); // five goes, one step up
  a.stopLoop();
  return a.loopSessions();
});
check(kept.length === 2, `both sessions are kept: ${kept.length}`);
check(kept[0]?.reached === 64 && kept[0]?.finished === false,
  `the newest is the one just abandoned: ${JSON.stringify(kept[0])}`);
check(kept[1]?.reached === 138 && kept[1]?.finished === true,
  `and the finished one before it: ${JSON.stringify(kept[1])}`);

// Records written before, under a name, are not thrown away either.
const older = await A(() => {
  const a = window.__autopage;
  const id = a.state.scoreId;
  const was = JSON.parse(localStorage.getItem(`autopage-practice:${id}`));
  localStorage.setItem(`autopage-practice:${id}`, JSON.stringify(
    [{ at: Date.now() - 864e5, ms: 1000, bars: 4, reps: 9, fromBpm: 60,
       reached: 77, finished: false, name: "bars 33-40" }, ...was]));
  return a.loopSessions();
});
check(older.length === 3 && older[0]?.name === "bars 33-40",
  `a session written when passages had names still reads back: ${JSON.stringify(older[0]?.name)}`);

// --- The transport's own Stop ends the loop ------------------------------
//
// The most obvious button on the panel. It used to silence the click and
// leave the loop "running": counting nothing, because no beats were arriving,
// with the panel still offering to stop it and the session never written. A
// state reachable in one press that nothing could get out of.
//
// And the guard that fixes it has to not fire while a loop is starting —
// setting the tempo before the click is ticking looks exactly like a loop
// whose click has stopped. That bug lasted one screenshot.
const byHand = await A(() => {
  const { __autopage: a } = window;
  a.setLoopPlan({ bars: 2, fromBpm: 70, toBpm: 120, step: 5, repsPerStep: 4 });
  a.startLoop();
  const began = a.loopStatus();
  for (let i = 0; i < 2 * 4 * 3; i++) a.loopBeat(); // three goes in
  const mid = a.loopStatus();
  document.getElementById("tempoPlay").click(); // the plain transport Stop
  return { began, mid, after: a.loopStatus(), ticking: a.ticking, log: a.loopSessions()[0] };
});
check(byHand.began.running && byHand.mid.reps === 3,
  `a loop starts and counts: ${byHand.mid.reps} goes in`);
check(!byHand.after.running && !byHand.ticking,
  "the transport's Stop ends the loop, not just the click");
check(byHand.log?.reps === 3 && byHand.log?.reached === 70,
  `and what was done is still written down: ${JSON.stringify(byHand.log)}`);
check(await A(() => document.getElementById("loopLive").hidden),
  "and the live readout goes away with it");

// --- Nothing of the old app moved ---------------------------------------
//
// The loop shares the click with the plain metronome, and the plain metronome
// is what a band uses at a stand. Changing the tempo by hand must still work,
// and must not be dragged about by a loop that is not running.
// Clicked for real, not with synthetic pointer events: holdToRepeat takes its
// single step on `click` and uses pointerdown only to start the hold, so a
// hand-made down/up pair moved nothing and the first version of this check
// reported the plain metronome broken when it was fine.
// The sheet has to be open for its buttons to be clickable — the reload
// above closed it, and a click on a hidden button is a test that waits
// thirty seconds and then says nothing useful.
if (await A(() => document.getElementById("sheetTempo").hidden)) await p.click("#tempoTab");
const before = await A(() => window.__autopage.bpm);
await p.click("#bpmUp");
const after = await A(() => window.__autopage.bpm);
check(after === before + 1, `the plain metronome still steps by hand: ${before} -> ${after}`);
check(!(await A(() => window.__autopage.loopStatus().running)),
  "and a loop that is not running does not drag the tempo about");

// And the loop's own tempo changes are kept with the song like any other, so
// stopping halfway through a session and coming back does not start again at
// the bottom.
check((await A(() => Number(localStorage.getItem(`autopage-bpm:${window.__autopage.state.scoreId}`)))) === after,
  "with the tempo stored against the score, as the plain metronome does it");

check(await A(() => window.__autopage.missingEls.length === 0),
  `and the page and the script still agree: ${JSON.stringify(await A(() => window.__autopage.missingEls))}`);

console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad || errs.length ? 1 : 0);
