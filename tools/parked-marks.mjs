// Markings that arrive before the score does.
//
// "카톡으로 보냈을때 링크를 열면 이렇게 나오고 마킹한 페이지가 열리지 않음" —
// under a message saying eight markings had been added. Both were true at
// once, which is the worst possible pair.
//
// A chat opens links in a browser of its own, with its own storage and no
// scores in it. readMarksFile only refuses a mismatched score when there is
// one open, so with nothing open the file went through; mergeMarks put the
// strokes in memory; and saveMarks, whose first line is `if (!id) return`,
// dropped them. The app said "added" and meant nothing of the kind.
//
// WhatsApp works, because it hands links to the real browser where the score
// is. This is about the other case, and about the honest version of it.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "autopage-parked-"));
const chart = join(dir, "joy.pdf");
execFileSync("python3", [`${new URL(".", import.meta.url).pathname}make-chart-pdf.py`, chart, "--joy"]);

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const errs = [];
const fresh = async () => {
  const page = await (await b.newContext({ viewport: { width: 412, height: 915 } })).newPage();
  page.on("pageerror", (e) => errs.push(e.message));
  return page;
};
let p = await fresh();
const A = (fn, arg) => p.evaluate(fn, arg);

const openChart = async () => {
  await p.setInputFiles("#fileInput", chart);
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 25000 });
  await p.waitForTimeout(700);
};

// --- A teacher's device: a score, written on, and a link ------------------
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await openChart();
const scoreId = await A(() => window.__autopage.state.scoreId);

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
const link = await A(async () => window.__autopage.marksLink(window.__autopage.marksFile("Teacher")));
check(link.includes("#m="), "the teacher's device makes a link");
// Taken while the teacher's page is still the one in hand: below, `p` is a
// different context and asking it for this would ask the wrong device.
const marksText = await A(() => JSON.stringify(window.__autopage.marksFile("Teacher")));

// --- A device with nothing on it, which is what a chat's browser is -------
//
// A second context, not the first one emptied. Clearing storage underneath a
// running app is a race it wins: the ink's save timer, the page number, the
// thumbnail — something writes the record straight back, and then the
// "empty" device is not empty and the test is measuring its own setup. A
// chat's browser is a different browser, so this is also the truer shape.
p = await fresh();

// Tapping the link there.
await p.goto(link, { waitUntil: "networkidle" });
await p.waitForFunction(() => /waiting|not open|added/.test(window.__autopage.marksSaidNow ?? document.getElementById("toast")?.textContent ?? ""),
  null, { timeout: 15000 }).catch(() => {});
const said = await A(() => document.getElementById("toast")?.textContent ?? "");
// The premise, checked rather than assumed: everything below is about what
// happens with no score open, so a test that quietly had one open would be
// testing something else.
check(!(await A(() => window.__autopage.state.scoreId)),
  `no score is open on it: ${JSON.stringify(await A(() => window.__autopage.state.scoreId))}`);

// The whole report: it must not claim the markings went onto anything.
check(!/added/.test(said), `it does not say they were added to nothing: "${said}"`);
check(await p.locator("#scoreEmpty").isVisible(), "with the empty screen still the empty screen");

/**
 * A browser with no scores in it is almost always a chat's own.
 *
 * "다른 브라우저로 열기가 없는데?" — so telling them to use a menu that is
 * not there is no help, and telling them to open the score here would send
 * them to put a second copy of their music somewhere they will never look
 * again. The address is the thing that moves: copy it, paste it into the
 * browser they actually use, and it lands where their scores are.
 */
check(/no scores in this browser/.test(said),
  `it says where they have landed: "${said}"`);
check(/own browser/.test(said), "and what to do about it");
const copyBtn = await A(() =>
  [...document.querySelectorAll("#toast button")].map((x) => x.textContent));
check(copyBtn.some((t) => /Copy the link/.test(t)),
  `with the link itself offered, not an instruction to find a menu: ${JSON.stringify(copyBtn)}`);

// Parked, and not merely announced.
const parked = await A(() => {
  try {
    return Object.keys(JSON.parse(localStorage.getItem("autopage.parkedMarks") ?? "{}"));
  } catch (err) {
    return [];
  }
});
check(parked.includes(scoreId), `and they are on the shelf under the score's own id: ${parked.length} waiting`);

// --- A browser that does have scores is told the other thing --------------
//
// There it is not a dead end: they simply have the wrong score open, and
// opening the right one finishes the job. Telling that person to copy a link
// into another browser would be sending them away from their own library.
{
  const other = await fresh();
  await other.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await other.setInputFiles("#fileInput", chart);
  await other.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 25000 });
  await other.waitForTimeout(900);
  // Shut the score, so there is a library but nothing open.
  await other.evaluate(() => { window.__autopage.state.scoreId = null; });
  await other.evaluate(async (t) => {
    await window.__autopage.receiveMarks(new Blob([t], { type: "text/plain" }));
  }, marksText);
  const toldThem = await other.evaluate(() => document.getElementById("toast")?.textContent ?? "");
  check(/Open that score/.test(toldThem) || /waiting/.test(toldThem),
    `a browser with scores is told to open the right one: "${toldThem}"`);
  check(!/Copy the link/.test(toldThem),
    "and not sent away from its own library");
  await other.context().close();
}

// --- Then the score turns up ---------------------------------------------
await openChart();
await p.waitForTimeout(800);
const landed = await A(async () => {
  const a = window.__autopage;
  const ink = await a.readInkRecord(a.state.scoreId);
  return {
    onScreen: a.inkPageCount,
    stored: ink ? Object.values(ink.pages).reduce((n, s) => n + s.length, 0) : 0,
    shelf: Object.keys(JSON.parse(localStorage.getItem("autopage.parkedMarks") ?? "{}")).length,
  };
});
check(landed.onScreen > 0, `opening the score brings them in: ${landed.onScreen} strokes on the page`);
check(landed.stored > 0, `and they are written down this time: ${landed.stored} stored`);
check(landed.shelf === 0, "and taken off the shelf, so a second open does not double them");

// --- A second open really does not double them ---------------------------
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(1200);
const again = await A(async () => {
  const a = window.__autopage;
  const ink = await a.readInkRecord(a.state.scoreId);
  return ink ? Object.values(ink.pages).reduce((n, s) => n + s.length, 0) : 0;
});
check(again === landed.stored, `opening it again leaves the same number: ${again} of ${landed.stored}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "markings that arrive before the score wait for it");
process.exit(bad || errs.length ? 1 : 0);
