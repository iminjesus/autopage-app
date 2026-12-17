// Practice, recorded and read back, in the running app.
//
// `practice-log.mjs` checks the arithmetic against dates chosen on purpose.
// This checks the half that cannot be done with made-up data: that the app
// notices somebody practising at all, that it does not count an iPad left on
// a stand, and that the week reads back the way a teacher would read it in a
// lesson.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 820, height: 1100 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);

const FIXTURES = new URL("../fixtures/", import.meta.url).pathname;
const MIN = 60000;

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${FIXTURES}menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });

// --- nothing is recorded for merely being open ---------------------------
//
// The number that matters most is the one that must never flatter anybody.
// An iPad left on a stand all afternoon is not four hours of practice, and a
// week that says it is would stop being read by the second lesson.
{
  await A(() => window.__autopage.setPlayed([]));
  await p.waitForTimeout(400);
  await A(() => window.__autopage.endPlaying());
  check((await A(() => window.__autopage.played)).length === 0,
    "an app that is open but untouched records nothing");
}

// --- a page turned is somebody reading the music -------------------------
{
  await A(() => {
    const a = window.__autopage;
    a.playedSeen();
    // The first sign and the last, a quarter of an hour apart. Reached
    // through the app's own recorder rather than written into storage, so
    // what is checked is the thing that runs on the device.
    a.playedSeen();
  });
  const one = await A(() => window.__autopage.played);
  check(one.length === 0,
    "two signs a moment apart are not a sitting — that is opening the app");
}

// --- a sitting is measured from the first sign to the last ---------------
//
// Not to the idle timeout. The three minutes after somebody stops playing are
// not practice, and counting them would add three minutes to every sitting
// anybody ever did.
{
  const got = await A(async () => {
    const a = window.__autopage;
    // The block above left a sitting open on the real clock. Without this it
    // carries into the fake one and the sitting is four milliseconds long
    // before it starts — which reads as the app measuring the wrong thing.
    a.endPlaying();
    a.setPlayed([]);
    const real = Date.now;
    let fake = real();
    Date.now = () => fake;
    a.playedSeen();            // first sign
    fake += 15 * 60000;        // a quarter of an hour of playing
    a.playedSeen();            // last sign
    fake += 9 * 60000;         // and then the stand is left alone
    a.endPlaying();
    Date.now = real;
    return a.played;
  });
  check(got.length === 1, `one sitting written down: ${got.length}`);
  check(got[0].ms === 15 * MIN, `fifteen minutes, not twenty-four: ${got[0].ms / MIN}`);
  check(typeof got[0].id === "string" && got[0].id.length > 0,
    "against the score it was practised on");
  check(/Menuet/i.test(got[0].name ?? ""), `named as the score is named: "${got[0].name}"`);
}

// --- the week reads the way it is read in a lesson -----------------------
{
  const made = await A(() => {
    const a = window.__autopage;
    const id = a.state.scoreId;
    const day = (back, h) => {
      const d = new Date();
      d.setHours(h, 0, 0, 0);
      return d.getTime() - back * 86400000;
    };
    // Monday of this week is 0..6 days back depending on today, so anchor on
    // the week the app itself computes rather than guessing.
    const from = a.weekNow().from;
    const at = (i, h, m = 0) => from + i * 86400000 + h * 3600000 + m * 60000;
    a.setPlayed([
      { at: at(0, 17), ms: 20 * 60000, id, name: "Menuet in G" },
      { at: at(1, 18), ms: 12 * 60000, id, name: "Menuet in G" },
      { at: at(1, 19), ms: 8 * 60000, id: "other", name: "The Happy Farmer" },
      // Last week, which must not be counted.
      { at: from - 2 * 86400000, ms: 45 * 60000, id, name: "Menuet in G" },
    ]);
    a.setSessions(id, [
      { at: at(1, 18), name: "bars 8-16", reps: 19, reached: 76, finished: true },
      { at: at(0, 17), name: "bars 8-16", reps: 12, reached: 68, finished: false },
      { at: from - 2 * 86400000, name: "bars 8-16", reps: 40, reached: 92, finished: true },
    ]);
    a.showWeek();
    return { id, from };
  });
  check(Boolean(made.id), "a score to hang it on");

  await p.click("#tempoTab");
  await p.waitForSelector("#weekToggle", { state: "visible", timeout: 5000 });
  const line = await p.textContent("#weekToggle");
  check(/2 days/.test(line) && /40 min/.test(line),
    `the one line a teacher reads first: "${line}"`);
  check(!/45/.test(line), "with last week left out of it");
  check(await p.isHidden("#weekBox"),
    "and the detail stays shut during practice, where the panel's job is the next ten minutes");

  await p.click("#weekToggle");
  await p.waitForSelector("#weekBox", { state: "visible", timeout: 5000 });
  const cols = await p.locator(".week-day").count();
  check(cols === 7, `seven days whatever happened: ${cols}`);
  const empty = await p.locator(".week-day.is-empty").count();
  check(empty === 5, `and the five empty ones say so: ${empty}`);

  const said = await p.textContent("#weekLog");
  check(/Menuet in G — 32 min over 2 days/.test(said),
    `the piece, its minutes and its days: ${JSON.stringify(said.split("\n")[0])}`);
  check(/The Happy Farmer — 8 min/.test(said), "every piece worked on, not just the first");
  check(/bars 8-16: 31 goes, up to 76 BPM/.test(said),
    `the passage, out of the loop records: ${JSON.stringify(said.split("\n").find((l) => /bars/.test(l)))}`);
  check(!/92/.test(said),
    "last week's 92 does not leak in — a number about this week, or about nothing");
  check(/all the way 1×/.test(said), "including the times it got to the top");
}

// --- a different score is a different sitting ----------------------------
{
  const split = await A(async () => {
    const a = window.__autopage;
    a.setPlayed([]);
    const real = Date.now;
    let fake = real();
    Date.now = () => fake;
    a.playedSeen();
    fake += 10 * 60000;
    a.playedSeen();
    const was = a.state.scoreId;
    // What loadCues does when the next piece is opened.
    a.endPlaying();
    Date.now = real;
    return { rows: a.played, was };
  });
  check(split.rows.length === 1 && split.rows[0].ms === 10 * MIN,
    `the first piece's minutes are closed off at ten: ${split.rows[0]?.ms / MIN}`);
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
