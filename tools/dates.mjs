// Days, against dates chosen on purpose.
import * as dates from "../dates.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
// Midnight, spelled separately: `at(2026, 12, 14)` is noon, and comparing a
// day boundary against noon reads exactly like the module returning the
// wrong day. That mistake has already cost one red run of a sister file.
const mid = (y, m, d) => at(y, m, d, 0, 0);

check(dates.dayStart(at(2026, 12, 17, 23, 59)) === mid(2026, 12, 17),
  "late at night still belongs to its own day");
check(dates.dayStart(mid(2026, 12, 17)) === mid(2026, 12, 17),
  "and midnight belongs to the day it starts");
check(dates.sameDay(at(2026, 12, 17, 1), at(2026, 12, 17, 23)),
  "one o'clock and eleven at night are the same day");
check(!dates.sameDay(at(2026, 12, 17, 23, 59), at(2026, 12, 18, 0, 1)),
  "two minutes apart across midnight are not");

const NOW = at(2026, 12, 17, 15);
check(dates.spellDay(at(2026, 12, 17, 9), NOW) === "today",
  `today is called today: ${dates.spellDay(at(2026, 12, 17, 9), NOW)}`);
check(dates.spellDay(at(2026, 12, 16, 20), NOW) === "yesterday",
  `and yesterday, yesterday: ${dates.spellDay(at(2026, 12, 16, 20), NOW)}`);
check(dates.spellDay(at(2026, 12, 12), NOW) === "12 Dec",
  `older than that gets a date: ${dates.spellDay(at(2026, 12, 12), NOW)}`);
check(dates.spellDay(at(2025, 12, 12), NOW) === "12 Dec 2025",
  `with the year only when it is not this one: ${dates.spellDay(at(2025, 12, 12), NOW)}`);
check(dates.spellDay(0, NOW) === "before this was kept",
  "a note from before dates were kept says so, rather than claiming 1970");

// The morning a clock goes forward. 2027-03-28 is the European spring
// change; wherever this runs, a day built from date parts is still a day.
{
  const before = at(2027, 3, 27, 23, 30);
  const after = at(2027, 3, 28, 12, 0);
  check(!dates.sameDay(before, after), "a short day is still two days");
  check(dates.dayStart(after) === mid(2027, 3, 28),
    "and midnight on it is still midnight, not an hour either side");
}

{
  const got = [{ at: 3 }, { at: 1 }, { at: 2 }].sort(dates.byTime).map((x) => x.at);
  check(got.join(",") === "1,2,3", `oldest first, as a conversation happened: ${got}`);
  check([{ at: 2 }, {}].sort(dates.byTime)[0].at === undefined,
    "and an entry with no time sorts before one that has one");
}

// --- The day a file is named after ---------------------------------------
//
// Local, not UTC. A lesson on Tuesday evening filed as Wednesday is a lesson
// the teacher cannot find on the day they remember it happening, and
// toISOString().slice(0, 10) does exactly that east of Greenwich after dark.
{
  const evening = new Date(2026, 11, 22, 23, 30).getTime();
  check(dates.stamp(evening) === "2026-12-22",
    `half past eleven on the 22nd is the 22nd: ${dates.stamp(evening)}`);
  const morning = new Date(2026, 0, 2, 0, 30).getTime();
  check(dates.stamp(morning) === "2026-01-02",
    `and the small hours of the 2nd of January are the 2nd: ${dates.stamp(morning)}`);
  check(/^\d{4}-\d{2}-\d{2}$/.test(dates.stamp()),
    `today is a date a folder can sort: ${dates.stamp()}`);
  // Year first, which is the whole reason for this shape.
  check(dates.stamp(new Date(2026, 1, 3).getTime()) < dates.stamp(new Date(2026, 10, 3).getTime()),
    "and February sorts before November as text");
}

console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
