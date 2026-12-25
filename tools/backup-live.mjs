// Back it up, wipe the device, put it back.
//
// The only test that can tell a backup from a file. Everything else — that
// the bytes survive base64, that a blob is still a blob — is in backup.mjs
// and is arithmetic. This is the question somebody actually has: the browser
// cleared my data, is my year of lessons gone.
//
// So it makes a device with something on it, takes a backup, empties
// localStorage and the database to the floor, reloads, restores, and asks
// for each thing back by name.
//
// There is no backup button any more — "back up관련 버튼 다 없애줘" — so the
// backup is made by the one thing that can still make one, and put back the
// way a person would now: by handing the file to Open a score, like a score
// or a markings file. That road is the whole of what is left, which makes
// this the check that it works.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "autopage-backup-"));
const chart = join(dir, "joy.pdf");
execFileSync("python3", [`${new URL(".", import.meta.url).pathname}make-chart-pdf.py`, chart, "--joy"]);

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
const A = (fn, arg) => p.evaluate(fn, arg);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 25000 });
await p.waitForTimeout(900);
const scoreId = await A(() => window.__autopage.state.scoreId);

// --- A device with a few months on it -------------------------------------
await A(() => window.__autopage.addPerson("christina", ""));
// The pen bar is the write menu; opening it is what picks the pen up.
await p.click("#writeTab");
await p.waitForSelector("#penBtn", { state: "visible", timeout: 5000 });
await p.click("#penBtn");
await p.waitForTimeout(200);
{
  const r = await A(() => {
    const box = document.getElementById("inkCanvas").getBoundingClientRect();
    return { x: box.x, y: box.y, w: box.width, h: box.height };
  });
  await p.mouse.move(r.x + r.w * 0.3, r.y + r.h * 0.4);
  await p.mouse.down();
  await p.mouse.move(r.x + r.w * 0.6, r.y + r.h * 0.5, { steps: 8 });
  await p.mouse.up();
  await p.waitForTimeout(300);
}
await A(() => window.__autopage.showMenu(null));
await p.waitForTimeout(200);

// A pin with something said on it, which is the part that exists nowhere else.
await A(() => window.__autopage.openLinkCard([0.5, 0.55]));
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
await p.click("#memoTabType");
await p.fill("#memoText", "watch the left hand here");
await p.click("#linkSave");
await p.waitForSelector("#linkCard", { state: "hidden", timeout: 5000 });
await p.waitForTimeout(300);

// And the settings that belong to this score.
if (!(await p.locator("#sheetScore").isVisible())) {
  await p.click("#scoreTab");
  await p.waitForTimeout(250);
}
await p.click("#keyUp");
await p.waitForTimeout(400);

const before = await A(async () => {
  const a = window.__autopage;
  const ink = await a.readInkRecord(a.state.scoreId);
  return {
    people: a.readPeople().map((x) => x.name),
    keyShift: a.keyShift,
    inkPages: ink ? Object.keys(ink.pages).length : 0,
    inkStrokes: ink ? Object.values(ink.pages).reduce((n, s) => n + s.length, 0) : 0,
    cues: a.cuesNow ? a.cuesNow.length : null,
    local: Object.keys(localStorage).length,
  };
});
check(before.people.includes("christina"), `a person was added: ${before.people.join(", ")}`);
check(before.inkStrokes > 0, `something was written: ${before.inkStrokes} strokes`);
check(before.keyShift === 1, `and the key was moved: ${before.keyShift}`);

// --- Backed up the way a person backs it up -------------------------------
//
// Through the button, and the file caught on the way out of the share sheet,
// so what gets restored is what a person would actually have.
const text = await A(async () => {
  const canShare = navigator.canShare;
  const share = navigator.share;
  const picker = window.showSaveFilePicker;
  delete window.showSaveFilePicker;
  let caught = null;
  navigator.canShare = () => true;
  navigator.share = async (data) => { caught = data.files[0]; };
  try {
    await window.__autopage.backupEverything();
    for (let i = 0; i < 100 && !caught; i++) await new Promise((r) => setTimeout(r, 100));
    return caught ? await caught.text() : null;
  } finally {
    navigator.canShare = canShare;
    navigator.share = share;
    if (picker) window.showSaveFilePicker = picker;
  }
});
check(Boolean(text) && text.length > 100, `a backup is a file: ${text ? text.length : 0} characters`);
check(!text.includes("autopage-yt-key"), "with the YouTube key left out of it");

const file = join(dir, "backup.txt");
writeFileSync(file, text);

// --- The browser clears its site data -------------------------------------
//
// Which is the thing this exists for, and which browsers do without asking
// when they are short of room.
await A(async () => {
  localStorage.clear();
  const db = await new Promise((res) => {
    const r = indexedDB.open("autopage");
    r.onsuccess = () => res(r.result);
  });
  const names = [...db.objectStoreNames];
  await new Promise((res) => {
    const tx = db.transaction(names, "readwrite");
    for (const n of names) tx.objectStore(n).clear();
    tx.oncomplete = res;
  });
  db.close();
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForTimeout(600);
{
  const gone = await A(async () => {
    const a = window.__autopage;
    const ink = await a.readInkRecord(window.__wasId).catch(() => null);
    return { people: a.readPeople().length, local: Object.keys(localStorage).length, ink: ink ? 1 : 0 };
  });
  check(gone.people === 0 && gone.ink === 0, `and everything is gone: ${JSON.stringify(gone)}`);
}

// --- Put back, through the door everything else goes through -------------
await p.setInputFiles("#fileInput", file);
await p.waitForFunction(
  () => /put back|already here/.test(document.getElementById("toast")?.textContent ?? ""),
  null, { timeout: 20000 });
check(/\d+ put back/.test((await A(() => document.getElementById("toast")?.textContent ?? ""))),
  `the restore says what it did: "${(await A(() => document.getElementById("toast")?.textContent ?? ""))}"`);

// It reloads itself, because every list on the screen was read at startup.
await p.waitForFunction(() => window.__autopage && document.readyState === "complete",
  null, { timeout: 20000 });
await p.waitForTimeout(2500);

const after = await A(async (id) => {
  const a = window.__autopage;
  const ink = await a.readInkRecord(id);
  const db = await new Promise((res) => {
    const r = indexedDB.open("autopage");
    r.onsuccess = () => res(r.result);
  });
  const scores = await new Promise((res) => {
    const tx = db.transaction("scores", "readonly");
    const got = tx.objectStore("scores").getAllKeys();
    tx.oncomplete = () => res(got.result.map(String));
  });
  db.close();
  return {
    people: a.readPeople().map((x) => x.name),
    inkPages: ink ? Object.keys(ink.pages).length : 0,
    inkStrokes: ink ? Object.values(ink.pages).reduce((n, s) => n + s.length, 0) : 0,
    keyStored: localStorage.getItem(`autopage-key:${id}`),
    cuesStored: localStorage.getItem(`autopage-cues:${id}`),
    scoreKeys: scores,
  };
}, scoreId);

check(after.people.includes("christina"), `the person is back: ${after.people.join(", ") || "nobody"}`);
check(after.inkStrokes === before.inkStrokes,
  `the writing is back, stroke for stroke: ${after.inkStrokes} of ${before.inkStrokes}`);
check(after.keyStored === "1", `the key the score was moved to is back: ${after.keyStored}`);
check(Boolean(after.cuesStored) && after.cuesStored.includes("watch the left hand"),
  `and what was said on the pin: ${(after.cuesStored ?? "").slice(0, 60)}`);
check(after.scoreKeys.includes(scoreId),
  `the music itself is back, so it opens without finding the file again: ${after.scoreKeys.length} records`);

// --- And a second restore does not double anything ------------------------
await p.setInputFiles("#fileInput", file);
await p.waitForFunction(
  () => /already here/.test(document.getElementById("toast")?.textContent ?? ""),
  null, { timeout: 20000 }).catch(() => {});
check(/Nothing to put back/.test((await A(() => document.getElementById("toast")?.textContent ?? ""))),
  `restoring the same file twice changes nothing: "${(await A(() => document.getElementById("toast")?.textContent ?? ""))}"`);
check((await A(() => window.__autopage.readPeople().length)) === 1,
  "and does not add the person a second time");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a wiped device comes back from one file");
process.exit(bad || errs.length ? 1 : 0);
