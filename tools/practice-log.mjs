// A week of practice, added up.
//
// Dates chosen on purpose rather than whatever today happens to be: a summary
// that says "this week" has to be right on a Tuesday, on a Sunday, across a
// new year and across the morning a clock goes forward. A test that waits for
// the calendar to produce those is a test nobody ever runs.
import * as log from "../practice-log.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
// Midnight, for comparing against a day or week boundary. Spelled separately
// because `at(2026, 12, 14)` is *noon* — which is the whole of the first red
// run of this file, and reads exactly like a module returning the wrong day.
const mid = (y, m, d) => at(y, m, d, 0, 0);
const MIN = 60000;

// --- which day, which week -----------------------------------------------

check(log.dayStart(at(2026, 12, 17, 23, 59)) === mid(2026, 12, 17),
  "a moment late at night still belongs to its own day");
check(log.dayStart(mid(2026, 12, 17)) === mid(2026, 12, 17),
  "and midnight belongs to the day it starts");

// 2026-12-17 is a Thursday.
check(new Date(at(2026, 12, 17)).getDay() === 4, "the fixture Thursday is a Thursday");
check(log.weekStart(at(2026, 12, 17)) === mid(2026, 12, 14),
  "the week runs from Monday, because a lesson week does");
check(log.weekStart(at(2026, 12, 20)) === mid(2026, 12, 14),
  "and Sunday is the end of that week, not the start of the next one — " +
  "a Sunday start would cut a weekend's practice in half");
check(log.weekStart(at(2026, 12, 21)) === mid(2026, 12, 21),
  "Monday starts its own week");

// The new year, where a week does not care about the month or the year.
check(log.weekStart(at(2027, 1, 1)) === mid(2026, 12, 28),
  "a week that crosses the new year is still one week");

// --- how long, said out loud ---------------------------------------------

check(log.spell(52 * MIN) === "52 min", `under an hour, in minutes: ${log.spell(52 * MIN)}`);
check(log.spell(60 * MIN) === "1 h", `exactly an hour: ${log.spell(60 * MIN)}`);
check(log.spell(65 * MIN) === "1 h 05", `and over it, as somebody says it: ${log.spell(65 * MIN)}`);
check(log.spell(59 * 1000) === "1 min", "fifty-nine seconds rounds up rather than away");

// --- a week of sittings ---------------------------------------------------

const PLAYED = [
  { at: at(2026, 12, 14, 17), ms: 20 * MIN, id: "s1", name: "Menuet in G" },
  { at: at(2026, 12, 15, 18), ms: 12 * MIN, id: "s1", name: "Menuet in G" },
  { at: at(2026, 12, 15, 19), ms: 8 * MIN, id: "s2", name: "The Happy Farmer" },
  { at: at(2026, 12, 17, 9), ms: 15 * MIN, id: "s2", name: "The Happy Farmer" },
  // Last week: must not be counted.
  { at: at(2026, 12, 11, 17), ms: 45 * MIN, id: "s1", name: "Menuet in G" },
];

{
  const from = log.weekStart(at(2026, 12, 17));
  const sum = log.summarise(PLAYED, from, from + 7 * log.DAY_MS);
  check(log.spell(sum.ms) === "55 min", `this week adds up: ${log.spell(sum.ms)}`);
  check(sum.days === 3, `on three days, not four sittings: ${sum.days}`);
  check(sum.sittings === 4, `and four sittings: ${sum.sittings}`);
  check(sum.byScore.length === 2, `across two pieces: ${sum.byScore.length}`);
  check(sum.byScore[0].name === "Menuet in G",
    `most worked on first: ${sum.byScore[0].name}`);
  check(log.spell(sum.byScore[0].ms) === "32 min",
    `with its own total: ${log.spell(sum.byScore[0].ms)}`);
  check(sum.byScore[0].days === 2, `and its own days: ${sum.byScore[0].days}`);
  check(sum.byScore[1].days === 2, `the second piece too: ${sum.byScore[1].days}`);
}

// --- the empty days are the point ----------------------------------------

{
  const days = log.week(PLAYED, at(2026, 12, 17));
  check(days.length === 7, `seven rows, whatever happened: ${days.length}`);
  check(days[0].at === mid(2026, 12, 14), "starting Monday");
  check(log.spell(days[0].ms) === "20 min", `Monday: ${log.spell(days[0].ms)}`);
  check(days[1].ms === 20 * MIN, `Tuesday adds both pieces: ${log.spell(days[1].ms)}`);
  check(days[2].ms === 0, "Wednesday is empty, and says so");
  check(days[3].ms === 15 * MIN, `Thursday: ${log.spell(days[3].ms)}`);
  check(days.slice(4).every((d) => d.ms === 0),
    "and the days that have not happened yet are empty rather than missing");
  // Four evenings and one Saturday are different weeks to talk about, and
  // "three days" cannot tell them apart.
  check(days.filter((d) => d.ms > 0).length === 3,
    "the shape of the week is readable, not just its total");
}

// --- the passages, out of the loop records -------------------------------

const LOOPS = [
  { at: at(2026, 12, 14, 17), name: "bars 8-16", reps: 12, reached: 68, finished: false },
  { at: at(2026, 12, 15, 18), name: "bars 8-16", reps: 19, reached: 76, finished: true },
  { at: at(2026, 12, 15, 18, 40), name: "the trio", reps: 6, reached: 60, finished: false },
  { at: at(2026, 12, 11, 17), name: "bars 8-16", reps: 40, reached: 92, finished: true },
];

{
  const from = log.weekStart(at(2026, 12, 17));
  const got = log.passages(LOOPS, from, from + 7 * log.DAY_MS);
  check(got.length === 2, `two passages this week: ${got.length}`);
  check(got[0].name === "bars 8-16", `the most worked first: ${got[0].name}`);
  check(got[0].goes === 31, `goes add up across sittings: ${got[0].goes}`);
  check(got[0].best === 76, `and the best is the best: ${got[0].best}`);
  check(got[0].finished === 1, `with the times it got all the way: ${got[0].finished}`);
  check(!got.some((g) => g.best === 92),
    "last week's 92 does not leak into this week's best — the number is " +
    "about this week or it is not about anything");
}

// --- nothing at all -------------------------------------------------------

{
  const from = log.weekStart(at(2026, 12, 17));
  const sum = log.summarise([], from, from + 7 * log.DAY_MS);
  check(sum.ms === 0 && sum.days === 0 && sum.byScore.length === 0,
    "a week with nothing in it is empty rather than broken");
  check(log.summarise(undefined, from, from + 7 * log.DAY_MS).days === 0,
    "and so is no record at all");
  check(log.week([], at(2026, 12, 17)).length === 7,
    "the seven days are still seven days");
}

// --- rubbish in the store -------------------------------------------------
//
// This is localStorage, which anything can have written to, and a summary
// that throws takes the whole panel with it.
{
  const from = log.weekStart(at(2026, 12, 17));
  const junk = [null, undefined, {}, { at: "yesterday", ms: 5 }, { at: at(2026, 12, 15), ms: -9 },
    { at: at(2026, 12, 15, 20), ms: 5 * MIN }];
  const sum = log.summarise(junk, from, from + 7 * log.DAY_MS);
  check(sum.sittings === 1, `only the one real sitting is counted: ${sum.sittings}`);
  check(sum.ms === 5 * MIN, `and it is counted once: ${log.spell(sum.ms)}`);
  check(sum.byScore[0].name === "", "a sitting with no name is still a sitting");
}

console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
