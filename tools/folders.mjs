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
  await p.waitForSelector("#addPersonBtn", { state: "visible", timeout: 5000 });
  check(await p.isVisible("#addPersonBtn"),
    "with nobody named at all, there is still a way to name the first person");
  check(/share this iPad/.test(await p.textContent("#peopleWho")),
    `and it says what the list is for: "${await p.textContent("#peopleWho")}"`);

  // Through the form a person actually fills in. No address: most people on
  // a teacher's list are pupils whose notes live here, not addresses.
  await p.fill("#personName", "지혜");
  await p.click("#addPersonBtn");
  await p.waitForFunction(
    () => (window.__autopage.readPeople() ?? []).some((x) => x.name === "지혜"),
    { timeout: 10000 });
  check((await A(() => window.__autopage.readPeople())).length === 1,
    "filling it in makes a person");
  check((await p.locator(".person-send").first().textContent()).includes("지혜"),
    "who is listed");
  check((await A(() => window.__autopage.folders)).length === 0,
    "and no folder yet — most people in this list are only ever sent to, and " +
    "a prefix nothing writes under is not worth making");
  await A(() => window.__autopage.showMenu(null));
}

// Picking them at the stand is what makes the folder.
await A(() => window.__autopage.pickPerson("지혜"));
await p.waitForFunction(() => window.__autopage.folderNow !== "", { timeout: 5000 });
const jihye = await A(() => window.__autopage.folderNow);
check(Boolean(jihye), "picking somebody at the stand is what makes their folder");
check((await A(() => window.__autopage.readPeople()))[0].folderId === jihye,
  "and the person carries it from then on");

await A(() => { window.__autopage.writePeople([
  ...window.__autopage.readPeople(), { name: "민준", mail: "" }]); });
await A(() => window.__autopage.pickPerson("민준"));
await p.waitForFunction(() => window.__autopage.folderNow !== "", { timeout: 5000 });
const minjun = await A(() => window.__autopage.folderNow);
check(Boolean(minjun) && jihye !== minjun, "two people, two records");

await A(() => window.__autopage.showFolders());
await openScorePanel();
await p.waitForSelector("#folderRow", { state: "visible", timeout: 5000 });
{
  const names = await p.locator(".folder-chip").allTextContents();
  check(names.includes("지혜") && names.includes("민준"), `a row of names: ${names.join(" ")}`);
  check(names[0] === "Everyone",
    "with Everyone first, because that is where everything already is — not an absence");
  check(!names.includes("+ name"),
    "and no add button in it — there is one list of people and it is in Setup, " +
    "so the row at the music stays a row of names");
}

await A(() => window.__autopage.pickPerson("지혜"));
await p.waitForFunction((id) => window.__autopage.folderNow === id, jihye, { timeout: 5000 });
check((await A(() => window.__autopage.cuesKey("abc"))).startsWith(`autopage-cues:${jihye}:`),
  `picking somebody scopes the key: ${await A(() => window.__autopage.cuesKey("abc"))}`);

// THE one that matters: 지혜 must not be looking at what was written before.
check((await notes()).length === 0,
  `지혜's score opens with her own record, which is empty: ${JSON.stringify(await notes())}`);

await write("지혜: 왼손 너무 세");
check((await notes()).join() === "지혜: 왼손 너무 세", "and what she writes is hers");

await A(() => window.__autopage.pickPerson("민준"));
await p.waitForFunction((id) => window.__autopage.folderNow === id, minjun, { timeout: 5000 });
check((await notes()).length === 0,
  `민준 cannot see 지혜's notes: ${JSON.stringify(await notes())}`);
await write("민준: 페달");

await A(() => window.__autopage.pickPerson("지혜"));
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
  await A(() => window.__autopage.pickPerson("지혜"));
  await p.waitForFunction((id) => window.__autopage.folderNow === id, jihye, { timeout: 5000 });

  // Through the × a person actually presses, in Setup, which is the only
  // removal there is now: one list, one way to take somebody off it.
  const already = await A(() => !document.getElementById("sheetSetup").hidden);
  if (!already) await p.click("#setupToggle");
  await p.waitForSelector(".person-drop", { state: "visible", timeout: 5000 });
  // Theirs, not whichever is first: other blocks in this file leave people
  // of their own in the list, and `.first()` was removing somebody else.
  await p.locator(".person", { hasText: "지혜" }).locator(".person-drop").click();
  // Waiting for the folder, not for the people list. The handler empties the
  // list synchronously and then awaits the folder removal, so a wait on the
  // list is satisfied while the half being checked is still in flight — the
  // same mistake as waiting on `folders.length` and reading the screen, and
  // it made this block fail about one run in three.
  await p.waitForFunction(
    () => !(window.__autopage.folders ?? []).some((f) => f.name === "지혜") &&
          window.__autopage.folderNow === "",
    { timeout: 10000 });

  check((await A(() => window.__autopage.folderNow)) === "",
    "removing the person in hand leaves nobody selected, not a prefix pointing at nobody");
  check(!(await A(() => window.__autopage.folders)).some((f) => f.name === "지혜"),
    "their folder goes with them — one list, one removal");
  await A(() => window.__autopage.showMenu(null));
  check(!(await p.locator(".folder-chip").allTextContents()).includes("지혜"),
    "and the row at the music no longer offers them");
}

// --- and all of it again, by tapping -------------------------------------
//
// Everything above drives the chooser from code. Reported from a device:
// pick caleb, write a note, tap Everyone, and the note is still there. Three
// times this week a test that reached past the way somebody uses the thing
// was testing something else, so this one taps the chip.

{
  await A(() => {
    const a = window.__autopage;
    a.writePeople([{ name: "caleb", mail: "" }]);
    a.pickFolder("");
  });
  await p.waitForFunction(() => window.__autopage.folderNow === "", { timeout: 5000 });
  await A(() => {
    const a = window.__autopage;
    a.cues.length = 0;
    a.saveCues();
    a.renderCues();
  });

  const openScore = async () => {
    const open = await A(() => !document.getElementById("sheetScore").hidden);
    if (!open) await p.click("#scoreTab");
    await p.waitForSelector("#sheetScore", { state: "visible", timeout: 5000 });
  };
  const tapChip = async (name) => {
    await openScore();
    await p.locator(".folder-chip", { hasText: new RegExp(`^${name}$`) }).first().click();
    await p.waitForTimeout(400);
  };
  const say = async (words) => {
    await A(() => window.__autopage.showMenu(null));
    await A(() => window.__autopage.openLinkCard([0.45, 0.45]));
    await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
    await p.fill("#memoText", words);
    await p.click("#linkSave");
    await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
  };

  /** A stroke of ink on page 1, as the pen leaves one. */
  const draw = (colour) => A((c) => {
    const a = window.__autopage;
    a.marks.set(1, [...(a.marks.get(1) ?? []),
      { c, w: 0.004, p: [0.2, 0.3, 0.5, 0.35] }]);
    a.saveMarksSoon();
  }, colour);
  const ink = () => A(() => (window.__autopage.marks.get(1) ?? []).map((st) => st.c));

  await say("everyone's own note");
  await draw("#111111");
  await p.waitForTimeout(900);          // past the ink save delay

  await tapChip("caleb");
  check((await A(() => window.__autopage.folderNow)) !== "",
    "tapping the chip picks them");
  check((await notes()).length === 0,
    `and their record opens empty: ${JSON.stringify(await notes())}`);

  // The pen is the half somebody notices first: a teacher circling a bar in
  // red is the commonest thing that happens to a score in a lesson. Scoping
  // the pins and leaving the ink was half a feature wearing the other half's
  // name — reported as "펜으로 메모한건 사람에 관계없이 계속 남음".
  check((await ink()).length === 0,
    `and no ink of anybody else's on their copy: ${JSON.stringify(await ink())}`);

  await say("caleb's note");
  await draw("#d4303a");
  await p.waitForTimeout(900);
  check((await notes()).join() === "caleb's note", "what is written there is theirs");
  check((await ink()).join() === "#d4303a", "and so is what is drawn there");

  await tapChip("Everyone");
  check((await A(() => window.__autopage.folderNow)) === "", "tapping Everyone comes back out");
  const back = await notes();
  check(!back.includes("caleb's note"),
    `and caleb's note does not come with it: ${JSON.stringify(back)}`);
  const backInk = await ink();
  check(!backInk.includes("#d4303a"),
    `nor does caleb's red: ${JSON.stringify(backInk)}`);
  check(backInk.includes("#111111"),
    `while the ink that was always here still is: ${JSON.stringify(backInk)}`);
  check(back.includes("everyone's own note"),
    `while what was always here still is — which is what this looks like from ` +
    `the outside, and why the text has to be read rather than the count: ${JSON.stringify(back)}`);
}

// --- a device that named people before there was one list ----------------
//
// Folders were their own thing for two releases. A teacher who named three
// pupils yesterday must not open today with the chooser empty and their
// records apparently gone — they are not gone, and nothing but the migration
// would say so.

{
  await A(() => window.__autopage.writePeople([]));
  // A folder record with nobody in the people list: exactly what yesterday's
  // build left behind.
  const old = await A(() => window.__autopage.makeFolder("서연"));
  await A(() => window.__autopage.writePeople([]));
  check((await A(() => window.__autopage.readPeople())).length === 0,
    "the people list is empty, and a folder record is not");

  await A(() => window.__autopage.loadFolders());
  await p.waitForFunction(
    () => (window.__autopage.readPeople() ?? []).some((x) => x.name === "서연"),
    { timeout: 5000 });
  // Found by name rather than by position: an earlier block in this file
  // leaves somebody of its own in the list, and a test that counts entries
  // breaks on whatever is added above it next.
  const got = await A(() => window.__autopage.readPeople());
  const mine = got.find((x) => x.name === "서연");
  check(Boolean(mine),
    `yesterday's folder joins the one list by name: ${JSON.stringify(got.map((x) => x.name))}`);
  check(mine.folderId === old,
    "carrying the same id, so what was written under it is still theirs");
  check(mine.mail === "", "with no address invented for them");

  await A(() => window.__autopage.showMenu(null));
  check((await p.locator(".folder-chip").allTextContents()).includes("서연"),
    "and they are at the stand again");
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
