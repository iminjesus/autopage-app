// A teacher's markings on the pupil's own copy.
//
// Saving hands over a PDF with the writing drawn into it. That is right for
// anybody who does not have this app — it opens anywhere, it prints — and it
// is final: the writing has become part of the page, indistinguishable from
// the printed notes, impossible to erase or to tell from the music.
//
// Between a teacher and a pupil that is the wrong thing to send. What is
// wanted is the other person's markings *as ink*: rubbed out if they are
// wrong, in a colour that says who wrote them, with the pupil's own
// bookmarks, pins and practice history untouched.
//
// So the strokes travel and the paper does not. They are already the right
// shape for it — points in page fractions, a few kilobytes.
//
// The thing that can go wrong quietly: a score is identified here by the
// hash of its bytes, so markings only land correctly on the very same file.
// When they do not, the app has to say so and name the score it wanted.
// "Nothing happened" is the worst possible answer.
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

// --- The teacher writes, and sends ---------------------------------------
const sent = await A(() => {
  const a = window.__autopage;
  a.marks.set(1, [{ c: "#d4303a", w: 0.0032, p: [0.2, 0.3, 0.4, 0.35] }]);
  a.marks.set(3, [{ c: "#d4303a", w: 0.0032, p: [0.5, 0.5, 0.6, 0.55] }]);
  return a.marksFile("Teacher");
});
check(sent.kind === "marks" && sent.volti === 1, `a markings file is made: volti ${sent.volti}`);
check(Boolean(sent.score?.id) && sent.score.pages === 4,
  `carrying which score it is for: ${sent.score.id?.slice(0, 8)}…, ${sent.score.pages} pages`);
check(sent.score.name.length > 0, `and the score's name, for when it does not match: "${sent.score.name}"`);
check(Object.keys(sent.pages).join(",") === "1,3",
  `only the pages that have anything on them: ${Object.keys(sent.pages).join(", ")}`);
check(JSON.stringify(sent).length < 4000,
  `and it is small enough to send: ${JSON.stringify(sent).length} bytes`);

// --- The pupil receives, onto their own work -----------------------------
const landed = await A((file) => {
  const a = window.__autopage;
  // The pupil's own writing, which must survive the import.
  a.marks.set(1, [{ c: "#2f6feb", w: 0.0032, p: [0.1, 0.1, 0.15, 0.12] }]);
  a.marks.set(3, []);
  const got = a.readMarksFile(JSON.stringify(file));
  if (!got.ok) return { why: got.why };
  a.mergeMarks(got);
  return {
    page1: a.marks.get(1).map((st) => ({ c: st.c, s: st.s ?? null })),
    page3: a.marks.get(3).length,
    authors: a.marksAuthors(),
  };
}, sent);

check(landed.page1?.length === 2, `the pupil's own markings are not replaced: ${landed.page1?.length} on page 1`);
check(landed.page1?.[0].s === null && landed.page1?.[1].s === "Teacher",
  "theirs is tagged with who wrote it, the pupil's is not");
check(landed.page3 === 1, "and markings land on pages the pupil had written nothing on");
check(JSON.stringify(landed.authors) === JSON.stringify(["Teacher"]),
  `the page knows whose markings are on it: ${JSON.stringify(landed.authors)}`);

// They are ink, not a picture: one undo takes the whole import back off —
// every page of it. The history used to record the page on screen and
// nothing else, which is correct for every stroke ever drawn by hand (you
// cannot write on two pages at once) and wrong for an import that lands on
// four. This checks the pages nobody was looking at.
const undone = await A(() => {
  const a = window.__autopage;
  document.getElementById("undoInkBtn").click();
  return { page1: a.marks.get(1).length, page3: a.marks.get(3).length };
});
check(undone.page1 === 1 && undone.page3 === 0,
  `one undo takes the whole import back off, including pages off screen: ${JSON.stringify(undone)}`);

// --- And they can be taken off later, long after undo is gone ------------
const removed = await A((file) => {
  const a = window.__autopage;
  const got = a.readMarksFile(JSON.stringify(file));
  a.mergeMarks(got);
  const before = a.marks.get(1).length;
  const gone = a.removeMarksFrom("Teacher");
  return { before, gone, left: a.marks.get(1).map((st) => st.c), authors: a.marksAuthors() };
}, sent);
check(removed.gone === 2 && removed.left.length === 1 && removed.left[0] === "#2f6feb",
  `a teacher's markings come off in one go, leaving the pupil's: ${removed.gone} removed`);
check(removed.authors.length === 0, "and nobody else's markings are left on the score");

// --- The wrong score has to be said out loud -----------------------------
const wrong = await A((file) => {
  const other = JSON.parse(JSON.stringify(file));
  other.score.id = "not-this-one";
  other.score.name = "Hark the Herald.pdf";
  return window.__autopage.readMarksFile(JSON.stringify(other));
}, sent);
check(wrong.ok === false && /Hark the Herald/.test(wrong.why),
  `markings for another score name it: "${wrong.why}"`);

// --- And so does every other way of being wrong --------------------------
const junk = await A(() => {
  const a = window.__autopage;
  return {
    notJson: a.readMarksFile("this is not json at all").why,
    notMarks: a.readMarksFile(JSON.stringify({ hello: "world" })).why,
    empty: a.readMarksFile(JSON.stringify({ kind: "marks", pages: {} })).why,
    newer: a.readMarksFile(JSON.stringify({ kind: "marks", volti: 99, pages: { 1: [] } })).why,
  };
});
check(Object.values(junk).every((w) => typeof w === "string" && w.length > 10),
  `every kind of bad file gets a sentence, not silence: ${JSON.stringify(junk).slice(0, 150)}`);
check(/newer version/.test(junk.newer), `a file from a future version says so: "${junk.newer}"`);

// --- The panel offers it, and only when there is a score -----------------
await p.click("#scoreTab");
check(!(await A(() => document.getElementById("marksRow").hidden)),
  "the swap is offered while a score is open");
check(await A(() => document.getElementById("marksTheirsRow").hidden),
  "and the remove button is not, with nobody else's markings on the page");

const offered = await A((file) => {
  const a = window.__autopage;
  a.mergeMarks(a.readMarksFile(JSON.stringify(file)));
  return {
    hidden: document.getElementById("marksTheirsRow").hidden,
    label: document.getElementById("dropMarksBtn").textContent,
  };
}, sent);
check(offered.hidden === false && /Teacher/.test(offered.label),
  `and appears, naming them, once their markings are on it: "${offered.label}"`);

// --- A round trip: it survives being written out and read back ----------
const round = await A((file) => {
  const a = window.__autopage;
  const text = new TextDecoder().decode(new TextEncoder().encode(JSON.stringify(file)));
  const got = a.readMarksFile(text);
  return { ok: got.ok, count: got.count, from: got.from };
}, sent);
check(round.ok && round.count === 2 && round.from === "Teacher",
  `and survives the trip through a file: ${round.count} markings from ${round.from}`);

console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad || errs.length ? 1 : 0);
