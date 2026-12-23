// The markings file, opened with the button that opens things.
//
// "open a score에서 아까 저장한 txt파일 불러오면 열려야되는데 안열림."
//
// Two faults, one on top of the other:
//
// 1. Neither Open input listed `.txt`. The markings moved from `.json` to
//    `.txt` so the share sheet would take them, and the accept lists kept the
//    old extension — so the phone's file picker greyed out the very file the
//    app had just written. Playwright's setInputFiles walks straight past
//    `accept`, so no behaviour test can see this: the attribute itself is
//    what has to be checked, against the name the app actually writes.
//
// 2. Even once it was in, nothing opened. The markings name their score, the
//    score was in the library, and the answer was a sentence asking the
//    player to go and open a score.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "autopage-openmarks-"));
const gen = `${new URL(".", import.meta.url).pathname}make-chart-pdf.py`;
const joy = join(dir, "joy.pdf");
const other = join(dir, "menuet.pdf");
execFileSync("python3", [gen, joy, "--joy"]);
execFileSync("python3", [gen, other]);

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
const A = (fn, arg) => p.evaluate(fn, arg);

const open = async (file) => {
  await p.setInputFiles("#fileInput", file);
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 25000 });
  await p.waitForTimeout(700);
};

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await open(joy);
const joyId = await A(() => window.__autopage.state.scoreId);

await A(() => {
  const n = document.getElementById("myName");
  n.value = "Teacher";
  n.dispatchEvent(new Event("input", { bubbles: true }));
});
await p.click("#writeTab");
await p.waitForSelector("#penBtn", { state: "visible", timeout: 5000 });
await p.click("#penBtn");
{
  const r = await A(() => {
    const box = document.getElementById("inkCanvas").getBoundingClientRect();
    return { x: box.x, y: box.y, w: box.width, h: box.height };
  });
  await p.mouse.move(r.x + r.w * 0.3, r.y + r.h * 0.4);
  await p.mouse.down();
  await p.mouse.move(r.x + r.w * 0.7, r.y + r.h * 0.45, { steps: 8 });
  await p.mouse.up();
  await p.waitForTimeout(300);
}
await A(() => window.__autopage.showMenu(null));

// --- The file, named and written the way the app writes it ---------------
const written = await A(() => {
  const a = window.__autopage;
  return { name: a.marksFileName(), text: JSON.stringify(a.marksFile("Teacher")) };
});
check(/\.txt$/.test(written.name), `the app writes a .txt: "${written.name}"`);
const saved = join(dir, written.name);
writeFileSync(saved, written.text);

// --- The picker must be able to offer it ---------------------------------
//
// Derived from the name above rather than written out, so that moving the
// extension again cannot leave this passing. The phone's picker is the only
// gate here and no amount of setInputFiles goes near it.
const ext = `.${written.name.split(".").pop().toLowerCase()}`;
const accepts = await A(() => ({
  start: document.getElementById("fileInput").getAttribute("accept") ?? "",
  menu: document.getElementById("swapFileInput").getAttribute("accept") ?? "",
}));
for (const [which, list] of Object.entries(accepts)) {
  check(list.toLowerCase().split(",").map((s) => s.trim()).includes(ext),
    `the ${which} Open input offers ${ext} files: ${JSON.stringify(list)}`);
}

// --- Another score open, and the markings for the first one --------------
//
// The shape that was reported: the file goes in through Open while something
// else is on the stand. It used to answer "Those markings are for Joy to the
// World, not this score" — true, unhelpful, and a dead end, because Joy to
// the World was right there in the library.
await open(other);
const otherId = await A(() => window.__autopage.state.scoreId);
check(otherId && otherId !== joyId, `a second score is open: ${otherId !== joyId}`);

await A(() => { window.__autopage.marks.clear?.(); });
await p.setInputFiles("#swapFileInput", saved);
const opened = await p
  .waitForFunction((id) => window.__autopage.state.scoreId === id, joyId, { timeout: 25000 })
  .then(() => true, () => false);
check(opened, "opening the markings opens the score they are for" +
  (opened ? "" : ` (still on ${JSON.stringify(await A(() => window.__autopage.state.scoreId))})`));
await p.waitForTimeout(900);

const landed = await A(async () => {
  const a = window.__autopage;
  const ink = await a.readInkRecord(a.state.scoreId);
  return {
    onScreen: a.inkPageCount,
    stored: ink ? Object.values(ink.pages).reduce((n, s) => n + s.length, 0) : 0,
    shelf: Object.keys(JSON.parse(localStorage.getItem("autopage.parkedMarks") ?? "{}")).length,
    said: document.getElementById("toast")?.textContent ?? "",
  };
});
check(landed.onScreen > 0, `with the markings on it: ${landed.onScreen} strokes`);
check(landed.stored > 0, `and written down: ${landed.stored} stored`);
check(landed.shelf === 0, "and nothing left waiting on the shelf");
check(!/not this score/.test(landed.said),
  `and no refusal left on screen: "${landed.said}"`);

// --- A score this device has never seen is still a refusal ---------------
//
// The guard is "we have it", not "it says a name". Markings for a score that
// is not here must keep saying so rather than silently doing nothing.
const strange = JSON.parse(written.text);
strange.score = { id: "somebody-elses", name: "Hark the Herald.pdf" };
const away = join(dir, "hark markings.txt");
writeFileSync(away, JSON.stringify(strange));
await p.setInputFiles("#swapFileInput", away);
await p.waitForFunction(
  () => /Hark the Herald/.test(document.getElementById("toast")?.textContent ?? ""),
  null, { timeout: 15000 })
  .then(() => check(true, "markings for a score nobody here has still say which it was"))
  .catch(() => check(false, "markings for a score nobody here has still say which it was"));
check(await A(() => window.__autopage.state.scoreId) === joyId,
  "and nothing else is opened over the player's score");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a markings file opens the score it belongs to");
process.exit(bad || errs.length ? 1 : 0);
