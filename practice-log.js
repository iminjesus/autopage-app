// What a week of practice adds up to.
//
// The arithmetic only, with no DOM and no storage in it, so it can be checked
// against dates chosen on purpose rather than against whatever today happens
// to be. Every function takes `now` rather than reading the clock, for the
// same reason: a summary that says "this week" has to be testable on a
// Tuesday and on a Sunday and across a new year, and a test that waits for
// the calendar is a test nobody runs.
//
// Two records go in, and they answer different questions:
//
//   played  { at, ms, id, name }    how long, on which days, on which piece
//   loops   { at, name, reps, reached, ... }   which passage, and how fast
//
// Time comes from `played`, because most practice is not the loop. The loop
// is where the numbers that show improvement live.

export const DAY_MS = 86400000;

/**
 * Local midnight before a moment.
 *
 * Built from the date parts rather than by subtracting a remainder, because
 * a day is not always 86400 seconds long where clocks go forward — and the
 * one week a year that is wrong would be the week somebody is deciding
 * whether this app is worth paying for.
 */
export function dayStart(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * Local midnight at the start of the week containing a moment.
 *
 * Monday, because a lesson week runs between lessons and the weekend is when
 * the practice actually happens. A Sunday-start week would cut most pupils'
 * work in half and put the two halves in different columns.
 */
export function weekStart(ms) {
  const d = new Date(dayStart(ms));
  // getDay(): 0 is Sunday. Monday is 0 days back, Sunday is 6.
  const back = (d.getDay() + 6) % 7;
  return dayStart(d.getTime() - back * DAY_MS);
}

/** Whole minutes, rounded rather than truncated: 59 seconds is a minute. */
export const minutesOf = (ms) => Math.round(ms / 60000);

/**
 * How long, said the way somebody says it out loud.
 *
 * "1 h 05", not "65 min": an hour of practice is a different thing from
 * sixty-five minutes of it, and the person reading this line is deciding
 * whether the week was a good one.
 */
export function spell(ms) {
  const mins = minutesOf(ms);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest ? `${h} h ${String(rest).padStart(2, "0")}` : `${h} h`;
}

/**
 * A stretch of days, summarised.
 *
 * `since` and `until` are moments; anything whose `at` falls between them
 * counts. Returns the totals a teacher reads first, then the detail.
 */
export function summarise(played, since, until) {
  const mine = (played ?? []).filter(
    (s) => s && typeof s.at === "number" && s.at >= since && s.at < until && s.ms > 0
  );

  const days = new Set();
  const byScore = new Map();
  let ms = 0;

  for (const s of mine) {
    ms += s.ms;
    days.add(dayStart(s.at));
    const key = s.id ?? "";
    const got = byScore.get(key) ?? { id: key, name: s.name ?? "", ms: 0, days: new Set() };
    got.ms += s.ms;
    got.days.add(dayStart(s.at));
    // The newest name wins, so a score renamed is not two rows.
    if (s.name) got.name = s.name;
    byScore.set(key, got);
  }

  return {
    ms,
    sittings: mine.length,
    days: days.size,
    // Longest first: what somebody actually worked on is the first line.
    byScore: [...byScore.values()]
      .map((g) => ({ id: g.id, name: g.name, ms: g.ms, days: g.days.size }))
      .sort((a, b) => b.ms - a.ms),
  };
}

/**
 * One row per day of a week, Monday first, including the empty ones.
 *
 * The empty days are the point. "Four days" says nothing about whether it was
 * four evenings or everything crammed into Saturday, and those are different
 * weeks to talk about in a lesson.
 */
export function week(played, now) {
  const from = weekStart(now);
  const out = [];
  for (let i = 0; i < 7; i++) {
    const at = from + i * DAY_MS;
    // Rebuilt through dayStart so a clock change inside the week does not
    // make the later days drift an hour and land in the wrong bucket.
    const start = dayStart(at);
    const end = dayStart(start + DAY_MS + DAY_MS / 2);
    const sum = summarise(played, start, end);
    out.push({ at: start, ms: sum.ms });
  }
  return out;
}

/**
 * The passages worked on, and the fastest each one has been taken.
 *
 * Out of the loop records rather than the time records, because this is the
 * half that shows improvement: "best 76 BPM, 31 goes" is the sentence a
 * pupil cannot argue with and a parent can read.
 */
export function passages(loops, since, until) {
  const by = new Map();
  for (const x of loops ?? []) {
    if (!x || typeof x.at !== "number") continue;
    if (x.at < since || x.at >= until) continue;
    const key = x.name || "";
    const got = by.get(key) ?? { name: key, goes: 0, best: 0, last: 0, finished: 0 };
    got.goes += x.reps ?? 0;
    got.best = Math.max(got.best, x.reached ?? 0);
    got.last = Math.max(got.last, x.at);
    if (x.finished) got.finished += 1;
    by.set(key, got);
  }
  return [...by.values()].sort((a, b) => b.goes - a.goes || b.last - a.last);
}
