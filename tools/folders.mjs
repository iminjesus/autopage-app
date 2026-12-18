// Folders, which are people.
//
// A teacher's iPad has one copy of the Czerny and three pupils who play out
// of it. Without folders all three write on the same pins: 지혜's question and
// 민준's answer land on the same bar of the same score, and the record that
// was the whole point becomes a muddle nobody can untangle afterwards.
//
// So a folder is not filing. It is the scope of the conversation. Most of
// what is below is about that, and about the two things that must never
// happen: one pupil seeing another's notes, and a folder taking anything with
// it when it goes.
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

/** Write on a bar, as whoever. */
const write = async (words) => {
  await A(() => window.__autopage.openLinkCard([0.4, 0.4]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.fill("#memoText", words);
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
};
const notes = () => A(() => window.__autopage.cues.flatMap((c) =>
  window.__autopage.logOf(c).map((e) => e.memo)).filter(Boolean));

/**
 * Whether the row itself is hidden, not whether it is on screen.
 *
 * `#folderRow` lives inside the Score panel, which is shut most of the time —
 * so `isHidden` is true whatever the row thinks, and the first version of
 * this file "passed" its most important assertion for that reason and not
 * for the right one.
 */
const rowHidden = () => A(() => document.getElementById("folderRow").hidden);

/** The Score panel, open, because that is where the row lives. */
const openScorePanel = async () => {
  const already = await A(() => !document.getElementById("sheetScore").hidden);
  if (!already) await p.click("#scoreTab");
  await p.waitForSelector("#sheetScore", { state: "visible", timeout: 5000 });
};

// --- a device with one person on it never sees this ----------------------

await openScorePanel();
check(await rowHidden(),
  "with nobody named, there is no chooser — a pupil's own iPad has one person on it");
check((await A(() => window.__autopage.folderNow)) === "",
  "and nothing is scoped");
check(/^autopage-cues:[^:]+$/.test(await A(() => window.__autopage.cuesKey("abc"))),
  `the key is what it has always been: ${await A(() => window.__autopage.cuesKey("abc"))}`);

// --- what is already on the device stays where it is ---------------------

await write("from before folders existed");
check((await notes()).includes("from before folders existed"), "a note written with no folder");

// --- two pupils, one score ------------------------------------------------

// --- there has to be a door -----------------------------------------------
//
// This shipped once with none. The chooser in Score carries the only "add"
// button, and with no folders the chooser is hidden — so the whole feature
// was unreachable by hand, and this file did not notice because it called
// makeFolder() directly. A test that goes round the front of the building is
// not a test of the front door.

{
  const already = await A(() => !document.getElementById("sheetSetup").hidden);
  if (!already) await p.click("#setupToggle");
  await p.waitForSelector("#folderAdd", { state: "visible", timeout: 5000 });
  check(await p.isVisible("#folderAdd"),
    "with no folders at all, there is still a way to make the first one");
  check(/Just you/.test(await p.textContent("#folderWho")),
    `and it says what it is for: "${await p.textContent("#folderWho")}"`);

  // Through the button a person actually presses.
  p.once("dialog", (d) => d.accept("지혜"));
  await p.click("#folderAdd");
  // Waiting for the line this asserts on, not for the array behind it.
  // `makeFolder` fills `folders` and returns; the screen is redrawn a moment
  // later inside `pickFolder`. Waiting on the array passed alone and failed
  // in the full suite, which is the whole lesson of this week in one line:
  // wait for the thing you are about to check.
  await p.waitForFunction(
    () => /지혜/.test(document.getElementById("folderWho")?.textContent ?? ""),
    { timeout: 10000 });
  check((await A(() => window.__autopage.folders))[0].name === "지혜",
    "pressing it makes a person");
  check(/지혜/.test(await p.textContent("#folderWho")),
    `and Setup lists them: "${await p.textContent("#folderWho")}"`);
  await A(() => window.__autopage.showMenu(null));
}

const jihye = await A(() => window.__autopage.folders[0].folderId);
const minjun = await A(() => window.__autopage.makeFolder("민준"));
check(Boolean(jihye) && Boolean(minjun) && jihye !== minjun, "two folders, two ids");

await A(() => window.__autopage.showFolders());
await openScorePanel();
await p.waitForSelector("#folderRow", { state: "visible", timeout: 5000 });
{
  const names = await p.locator(".folder-chip").allTextContents();
  check(names.includes("지혜") && names.includes("민준"), `a row of names: ${names.join(" ")}`);
  check(names[0] === "Everyone",
    "with Everyone first, because that is where everything already is — not an absence");
  check(names[names.length - 1] === "+ name", "and one way to add another");
}

await A((id) => window.__autopage.pickFolder(id), jihye);
await p.waitForFunction((id) => window.__autopage.folderNow === id, jihye, { timeout: 5000 });
check((await A(() => window.__autopage.cuesKey("abc"))).startsWith(`autopage-cues:${jihye}:`),
  `picking somebody scopes the key: ${await A(() => window.__autopage.cuesKey("abc"))}`);

// THE one that matters: 지혜 must not be looking at what was written before.
check((await notes()).length === 0,
  `지혜's score opens with her own record, which is empty: ${JSON.stringify(await notes())}`);

await write("지혜: 왼손 너무 세");
check((await notes()).join() === "지혜: 왼손 너무 세", "and what she writes is hers");

await A((id) => window.__autopage.pickFolder(id), minjun);
await p.waitForFunction((id) => window.__autopage.folderNow === id, minjun, { timeout: 5000 });
check((await notes()).length === 0,
  `민준 cannot see 지혜's notes: ${JSON.stringify(await notes())}`);
await write("민준: 페달");

await A((id) => window.__autopage.pickFolder(id), jihye);
await p.waitForFunction((id) => window.__autopage.folderNow === id, jihye, { timeout: 5000 });
check((await notes()).join() === "지혜: 왼손 너무 세",
  `and coming back to 지혜 brings hers back untouched: ${JSON.stringify(await notes())}`);

await A(() => window.__autopage.pickFolder(""));
await p.waitForFunction(() => window.__autopage.folderNow === "", { timeout: 5000 });
check((await notes()).join() === "from before folders existed",
  `Everyone still holds what was there before any of this: ${JSON.stringify(await notes())}`);

// --- a folder's list is its own ------------------------------------------

{
  const filed = await A((id) => {
    const a = window.__autopage;
    return (a.folders.find((f) => f.folderId === id)?.order ?? []).length;
  }, jihye);
  check(filed === 1,
    `the piece on the stand is filed by picking who is playing it: ${filed}`);
}

// --- an empty folder is not a dead end -----------------------------------
//
// A filtered list with nothing in it and no way to add to it would leave the
// only route into a new pupil's folder being to open the file off the disk
// again, with the score already sitting in the list behind them.

{
  const fresh = await A(() => window.__autopage.makeFolder("서연"));
  await A((id) => window.__autopage.pickFolder(id), fresh);
  await p.waitForFunction((id) => window.__autopage.folderNow === id, fresh, { timeout: 5000 });
  const order = await A((id) =>
    window.__autopage.folders.find((f) => f.folderId === id)?.order ?? [], fresh);
  check(order.length === 1, "a new folder gets the piece that is open");
  await A((id) => window.__autopage.removeFolder(id), fresh);
  await p.waitForFunction(() => window.__autopage.folders.length === 2, { timeout: 5000 });
}

// --- removing a folder takes nothing with it -----------------------------
//
// The scores are shared — the same Czerny is in three pupils' folders — and a
// mis-tap that burns a term of lesson notes is the one failure this app must
// not have.

{
  const before = await A(() => window.__autopage.state.scoreId);
  await A((id) => window.__autopage.removeFolder(id), minjun);
  await p.waitForFunction(() => window.__autopage.folders.length === 1, { timeout: 5000 });
  check((await A(() => window.__autopage.folders)).length === 1, "the folder is gone");
  check((await A(() => window.__autopage.state.scoreId)) === before,
    "the score it held is not");
  const kept = await A((id) => {
    const key = `autopage-cues:${id}:${window.__autopage.state.scoreId}`;
    return (localStorage.getItem(key) ?? "").includes("민준");
  }, minjun);
  check(kept, "and what was written in it is kept, unreachable but not destroyed");
}

// --- a folder that goes while it is in hand ------------------------------

{
  await A((id) => window.__autopage.pickFolder(id), jihye);
  await p.waitForFunction((id) => window.__autopage.folderNow === id, jihye, { timeout: 5000 });
  await A((id) => window.__autopage.removeFolder(id), jihye);
  await p.waitForFunction(() => window.__autopage.folderNow === "", { timeout: 5000 });
  check((await A(() => window.__autopage.folderNow)) === "",
    "removing the folder in hand leaves nobody selected, not a prefix pointing at nobody");
  check(await rowHidden(),
    "and with the last name gone the chooser goes with it");
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
