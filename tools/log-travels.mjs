// The conversation, between two devices.
//
// A pin's record was real and local: a teacher wrote on a bar and the pupil
// never saw it. Markings already travel — as strokes — so the pins travel
// beside them, in the same file, through the same share sheet.
//
// What this is really about is what must NOT happen on arrival. Somebody
// else's notes are a second voice on the pupil's own work; nothing of theirs
// may be replaced, reordered or quietly dropped to make room.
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

/** Write on a bar, as whoever, through the card a thumb uses. */
const write = async (who, at, words) => {
  await A((w) => window.__autopage.setWhoAmI(w), who);
  await A((xy) => window.__autopage.openLinkCard(xy), at);
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.fill("#memoText", words);
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
};

const pins = () => A(() => window.__autopage.cues.map((c) => ({
  id: c.id, x: c.x, y: c.y,
  log: window.__autopage.logOf(c).map((e) => `${e.by}:${e.memo}`),
})));

// --- the teacher writes two notes, on two bars ---------------------------

await write("선생님", [0.3, 0.3], "Left hand too heavy");
await write("선생님", [0.7, 0.6], "Watch the rest here");

const sent = await A(() => JSON.stringify(window.__autopage.marksFile("선생님")));
{
  const file = JSON.parse(sent);
  check(Array.isArray(file.cues) && file.cues.length === 2,
    `both pins are in the file: ${file.cues?.length}`);
  check(file.cues.every((c) => c.log?.length === 1), "each with what was said on it");
  check(file.cues.every((c) => c.log[0].by === "선생님"), "signed");
  check(!JSON.stringify(file).includes("takes"),
    "and no voice takes — those are megabytes and live in their own store");
  check(!("folderId" in file) && !JSON.stringify(file).includes("folder:"),
    "nor which folder it came from, which is who is holding the iPad, not a fact about the music");
}

// --- the pupil's device: their own work first ----------------------------
//
// Wiped to stand in for the other end, with one note of the pupil's own on
// one of the same bars. Whatever arrives must not touch it.

await A(() => {
  const a = window.__autopage;
  a.cues.length = 0;
  a.saveCues();
  a.renderCues();
});
await write("지혜", [0.3, 0.3], "지혜: 여기가 어려워요");
const mineBefore = await pins();
check(mineBefore.length === 1 && mineBefore[0].log.length === 1, "the pupil has one note of their own");

// --- the teacher's file arrives ------------------------------------------

{
  const got = await A((text) => {
    const a = window.__autopage;
    const read = a.readMarksFile(text);
    if (!read.ok) return { why: read.why };
    a.mergeMarks(read);
    return { notes: read.notes, count: read.count, from: read.from };
  }, sent);
  check(!got.why, `the file is accepted: ${got.why ?? "ok"}`);
  check(got.notes === 2, `two notes read out of it: ${got.notes}`);

  const now = await pins();
  // Two pins, not three: the second bar arrives as a new pin, and the first
  // lands on the one the pupil already had. Their ids differ — neither
  // device has sent anything before now — so this is the proximity rule,
  // and without it the teacher's words would be on a pin sitting under the
  // pupil's, which `cueNear` makes impossible to tap.
  check(now.length === 2, `the bar the pupil never marked arrives as a new pin: ${now.length}`);

  const theirs = now.find((c) => c.id === mineBefore[0].id);
  check(Boolean(theirs), "and the bar they both marked is one pin, not two stacked");
  check(theirs.log.length === 2, `with both voices on it: ${theirs.log.length}`);
  // In the order it happened, not "mine first": the teacher wrote before the
  // pupil did, and a record that reorders itself around whose device it is
  // on is not a record of anything.
  check(theirs.log[0].startsWith("선생님:"),
    `the earlier note first, whoever wrote it: ${JSON.stringify(theirs.log[0])}`);
  check(theirs.log[1] === "지혜:지혜: 여기가 어려워요",
    `and the pupil's own words untouched: ${JSON.stringify(theirs.log[1])}`);
}

// --- the same file again ---------------------------------------------------
//
// A pupil taps the attachment twice, or opens it and then opens the mail
// again. Twice is not two conversations.

{
  await A((text) => {
    const a = window.__autopage;
    const read = a.readMarksFile(text);
    if (read.ok) a.mergeMarks(read);
  }, sent);
  const now = await pins();
  check(now.length === 2, `still two pins: ${now.length}`);
  const theirs = now.find((c) => c.id === mineBefore[0].id);
  check(theirs.log.length === 2, `and still two entries, not four: ${theirs.log.length}`);
}

// --- the teacher corrects their own note and sends again -----------------
//
// An amendment keeps the entry's `at`, so it is the same entry in a second
// state. One entry, the later wording — not two entries saying nearly the
// same thing.

{
  const fixed = await A((text) => {
    const file = JSON.parse(text);
    for (const c of file.cues) {
      for (const e of c.log) {
        e.memo = `${e.memo}, bar 12`;
        e.ed = e.at + 60000;         // edited a minute later
      }
    }
    const a = window.__autopage;
    const read = a.readMarksFile(JSON.stringify(file));
    if (read.ok) a.mergeMarks(read);
    return a.cues.map((c) => a.logOf(c).map((e) => e.memo));
  }, sent);
  const theirs = fixed.find((l) => l.length === 2);
  check(Boolean(theirs) && theirs.length === 2,
    `a correction is the same entry, not a new one: ${JSON.stringify(theirs)}`);
  check(theirs[0].endsWith("bar 12"), `with the later wording: ${JSON.stringify(theirs[0])}`);
  check(theirs[1] === "지혜: 여기가 어려워요", "and the pupil's note still not touched");
}

// --- an older copy of the same note does not win -------------------------
//
// The pupil opens last week's mail. Their own correction must survive it.

{
  const after = await A((text) => {
    const a = window.__autopage;
    const read = a.readMarksFile(text);         // the original, ed-less
    if (read.ok) a.mergeMarks(read);
    return a.cues.map((c) => a.logOf(c).map((e) => e.memo));
  }, sent);
  const theirs = after.find((l) => l.length === 2);
  check(theirs[0].endsWith("bar 12"),
    `the edited wording survives an older copy arriving: ${JSON.stringify(theirs[0])}`);
}

// --- notes with no ink are still something to send -----------------------
//
// Before pins travelled, "no strokes" and "nothing on this score" were the
// same sentence. A teacher who typed three notes and drew nothing was told
// there was nothing here.

{
  const said = await A(async () => {
    const a = window.__autopage;
    let shown = "";
    const was = a.showMarksSwap;
    const file = a.marksFile("선생님");
    const ink = Object.values(file.pages).reduce((n, st) => n + st.length, 0);
    return { ink, cues: file.cues.length };
  });
  check(said.ink === 0 && said.cues > 0,
    `this score has notes and no ink: ${said.cues} pins, ${said.ink} strokes`);
  const refused = await A(async () => {
    const a = window.__autopage;
    await a.sendMarks(null).catch(() => {});
    return document.getElementById("marksSwap")?.textContent ?? "";
  });
  check(!/Nothing written/.test(refused),
    `and sending it is not refused as empty: ${JSON.stringify(refused.slice(0, 70))}`);
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
