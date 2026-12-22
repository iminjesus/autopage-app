// Days, for a record that is read by date.
//
// No DOM, no storage, and nothing reads the clock on its own: every function
// takes `now`. A record that says "yesterday" has to be right on a Tuesday,
// on a Sunday, across a new year and across the morning a clock goes
// forward, and a test that waits for the calendar to produce those is a test
// nobody ever runs.

export const DAY_MS = 86400000;

/**
 * Local midnight before a moment.
 *
 * Built from the date parts rather than by subtracting a remainder, because
 * a day is not always 86400 seconds long where clocks go forward — and the
 * one week a year that is wrong would be a week of lesson notes filed under
 * the wrong day.
 */
export function dayStart(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export const sameDay = (a, b) => dayStart(a) === dayStart(b);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A date, said the way somebody says it in a lesson.
 *
 * "Today" and "yesterday" because that is what they are called out loud, and
 * because the two of them are most of what anybody reads. Older than that
 * gets a date, with the year only when it is not this one — "12 Dec" is
 * clearer than "12 Dec 2026" right up until the year it is not.
 */
export function spellDay(ms, now) {
  if (!ms) return "before this was kept";
  const day = dayStart(ms);
  const today = dayStart(now);
  if (day === today) return "today";
  if (day === dayStart(today - DAY_MS / 2)) return "yesterday";
  const d = new Date(day);
  const stamp = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(today).getFullYear()
    ? stamp
    : `${stamp} ${d.getFullYear()}`;
}

/** Oldest first, which is the order a conversation happened in. */
export const byTime = (a, b) => (a?.at ?? 0) - (b?.at ?? 0);

/**
 * The day, the way a file name wants it: 2026-12-22.
 *
 * Local, not UTC. A lesson on Tuesday evening filed as Wednesday is a lesson
 * the teacher cannot find on the day they remember it happening, and
 * `toISOString().slice(0, 10)` does exactly that east of Greenwich after
 * dark — which is where this is used.
 *
 * Year first so a folder sorts itself. The whole point is that a student's
 * folder in Drive reads as a list of lessons without anybody naming
 * anything.
 */
export function stamp(at = Date.now()) {
  const d = new Date(at);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
