// A pin is a conversation, not a note.
//
// A teacher writes on a bar. The pupil answers on the same bar a few days
// later, and the teacher answers that at the next lesson. What is worth
// keeping is the sequence with the dates on it — a pupil getting better at
// something is not visible in any one entry.
//
// Before this, a pin held one memo and writing replaced it: every answer
// overwrote the question. The thing this file exists to stop is that, so
// most of what is below is about what must NOT be lost.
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

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${FIXTURES}menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });

/** Write on a bar as whoever, on whatever day, through the real card. */
const write = async (who, words, dayShift = 0) => {
  await A(({ who, dayShift }) => {
    window.__autopage.setWhoAmI(who);
    if (dayShift) {
      const real = Date.now;
      window.__realNow = real;
      const when = real() + dayShift * 86400000;
      Date.now = () => when;
    }
  }, { who, dayShift });
  await A(() => window.__autopage.openLinkCard([0.4, 0.4]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  const had = await p.inputValue("#memoText");
  await p.fill("#memoText", words);
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
  await A(() => { if (window.__realNow) { Date.now = window.__realNow; window.__realNow = null; } });
  return had;
};

const pin = () => A(() => {
  const a = window.__autopage;
  const cue = a.cues[a.cues.length - 1];
  return { log: a.logOf(cue), memo: cue.memo ?? "", draw: cue.draw ?? null };
});

// --- the teacher writes ---------------------------------------------------

await write("선생님", "Left hand too heavy here", -4);
{
  const got = await pin();
  check(got.log.length === 1, `one entry: ${got.log.length}`);
  check(got.log[0].memo === "Left hand too heavy here", "with what was written");
  check(got.log[0].by === "선생님", `and who wrote it: ${got.log[0].by}`);
  check(got.log[0].at > 0, "and when");
  check(got.memo === "Left hand too heavy here",
    "the pin still reads as it always did, so nothing that draws a pin changes");
}

// --- the pupil answers, days later ---------------------------------------
//
// The card must open EMPTY. An answer that opens with the other person's
// words already typed is not an answer, it is a trap that overwrites the
// thing being replied to.

{
  const had = await write("지혜", "I tried it slower, is this right?", -1);
  check(had === "",
    `answering opens on a blank box, not on the teacher's words: ${JSON.stringify(had)}`);
  const got = await pin();
  check(got.log.length === 2, `two entries now: ${got.log.length}`);
  check(got.log[0].memo === "Left hand too heavy here",
    "and the question is still there — this is the whole point of the change");
  check(got.log[0].by === "선생님" && got.log[1].by === "지혜",
    `each with its own author: ${got.log.map((e) => e.by).join(" then ")}`);
  check(got.log[0].at < got.log[1].at, "oldest first, as it happened");
  check(got.memo === "I tried it slower, is this right?",
    "the pin shows the newest, which is what somebody wants from the page");
}

// --- the teacher answers that ---------------------------------------------

await write("선생님", "Much better. Now the pedal.");
{
  const got = await pin();
  check(got.log.length === 3, `three entries: ${got.log.length}`);
  check(got.log.map((e) => e.by).join(",") === "선생님,지혜,선생님",
    `a conversation, in order: ${got.log.map((e) => e.by).join(" → ")}`);
}

// --- the same person, the same day, is still writing ---------------------
//
// Without this, fixing a typo thirty seconds later files a second entry and
// the record reads as a conversation with yourself.

{
  const had = await write("선생님", "Much better. Now the pedal, bar 12.");
  check(had === "Much better. Now the pedal.",
    `carrying on opens with the words in it: ${JSON.stringify(had)}`);
  const got = await pin();
  check(got.log.length === 3, `still three entries, not four: ${got.log.length}`);
  check(got.log[2].memo === "Much better. Now the pedal, bar 12.",
    "with the correction in place of what was there");
}

// --- the card reads as a conversation ------------------------------------

{
  await A(() => {
    const a = window.__autopage;
    a.openNote(a.cues[a.cues.length - 1], document.querySelector(".cue"));
  });
  await p.waitForSelector("#noteCard", { state: "visible", timeout: 5000 });
  check((await p.textContent("#noteText")).includes("Now the pedal, bar 12"),
    "the newest is what the card opens on");
  check(/선생님/.test(await p.textContent("#noteWho")),
    `said by whom: "${await p.textContent("#noteWho")}"`);
  check(/today/.test(await p.textContent("#noteWho")),
    `and when, in words: "${await p.textContent("#noteWho")}"`);
  check(await p.isHidden("#noteLog"),
    "what came before stays shut — a card that opens as a list is a card nobody reads");
  check(/2 before this/.test(await p.textContent("#noteEarlier")),
    `with one tap to it: "${await p.textContent("#noteEarlier")}"`);

  await p.click("#noteEarlier");
  await p.waitForSelector("#noteLog", { state: "visible", timeout: 5000 });
  const rows = await p.locator(".note-log-entry").count();
  check(rows === 2, `the two earlier entries: ${rows}`);
  const first = await p.locator(".note-log-entry").first().textContent();
  check(/지혜/.test(first) && /tried it slower/.test(first),
    `newest of them first, which is "what did she say last week": ${JSON.stringify(first.slice(0, 60))}`);
  const last = await p.locator(".note-log-entry").last().textContent();
  check(/선생님/.test(last) && /Left hand too heavy/.test(last),
    "and the oldest at the bottom");
  await A(() => window.__autopage.closeNote());
}

// --- renaming yourself, and then tapping the pin -------------------------
//
// Reported from a device: "jayden2라는 이름으로 바꿨다고 해도 이전의 기록들은
// 계속 보임". The history staying visible is the whole point — but the box
// you type into must not be, and the two are one tap apart. Everything above
// reaches openLinkCard directly; this goes the way a thumb goes, because a
// test that reaches past the way somebody uses the thing is testing
// something else. That mistake has already shipped twice this week.

{
  await A(() => window.__autopage.setWhoAmI("jayden2"));

  await A(() => {
    const a = window.__autopage;
    a.openNote(a.cues[a.cues.length - 1], document.querySelector(".cue"));
  });
  await p.waitForSelector("#noteCard", { state: "visible", timeout: 5000 });
  check((await p.textContent("#noteText")).length > 0,
    "under a new name the record is still there to read — renaming yourself " +
    "does not rewrite what somebody else wrote");
  check(/선생님/.test(await p.textContent("#noteWho")),
    `and it still says who wrote it: "${await p.textContent("#noteWho")}"`);

  // The tap that matters.
  await p.click("#noteEdit");
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  check((await p.inputValue("#memoText")) === "",
    `but Add opens on a blank box, not on their words: ${JSON.stringify(await p.inputValue("#memoText"))}`);
  await p.fill("#memoText", "jayden2 here");
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });

  const got = await pin();
  check(got.log.length === 4, `a fourth entry, not a fourth rewrite: ${got.log.length}`);
  check(got.log[2].memo === "Much better. Now the pedal, bar 12.",
    "and the entry before it is exactly as it was");
  check(got.log[3].by === "jayden2", `signed with the new name: ${got.log[3].by}`);
}

// --- a pin written before any of this existed ----------------------------
//
// Everything already on a device has a memo and no log. It must read as one
// entry, from before dates were kept, and it must not claim a Thursday in
// 1970.

{
  const old = await A(() => {
    const a = window.__autopage;
    const cue = { id: "old1", p: 1, x: 0.6, y: 0.6, memo: "an old note" };
    return { log: a.logOf(cue), amending: a.amending(cue) };
  });
  check(old.log.length === 1 && old.log[0].memo === "an old note",
    "an old pin reads as one entry");
  check(old.log[0].at === 0 && old.log[0].by === "",
    "with no date and no author, because there were none");
  check(old.amending === false,
    "and opening it is answering it, not carrying it on — its author is unknown, " +
    "so it is not mine to overwrite");
}

// --- the line a lesson starts with ---------------------------------------

{
  const already = await A(() => !document.getElementById("sheetScore").hidden);
  if (!already) await p.click("#scoreTab");
  await p.waitForSelector("#scoreLog", { state: "visible", timeout: 5000 });
  const said = await p.textContent("#scoreLog");
  check(/today 선생님 1/.test(said), `today, and who: "${said}"`);
  check(/yesterday 지혜 1/.test(said), "yesterday, and who");
  check(said.indexOf("today") < said.indexOf("yesterday"),
    "newest day first, because that is the question being asked");
  check(!/before this was kept/.test(said),
    "and nothing invented for entries that have dates");
  await A(() => window.__autopage.showMenu(null));
}

// --- undated entries are counted, never dated ----------------------------

{
  const said = await A(() => {
    const a = window.__autopage;
    a.cues.push({ id: "old2", p: 1, x: 0.8, y: 0.8, memo: "from before" });
    a.showScoreLog();
    return document.getElementById("scoreLog").textContent;
  });
  check(/1 from before this was kept/.test(said),
    `counted under its own heading: "${said}"`);
  check(!/1970|Jan 1970/.test(said), "and not filed under a Thursday in 1970");
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
