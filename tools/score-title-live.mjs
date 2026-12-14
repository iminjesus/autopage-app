// The name on the page, read off real PDFs.
//
// `tools/score-title.mjs` checks the reading against text runs made up on
// purpose, which is where the awkward cases live. This checks it against
// files, through pdf.js, which is where the assumptions live: that
// `getTextContent` hands over coordinates in the page's own space, that
// `page.view` is the unrotated box, that the details are where they are said
// to be. Every one of those is something a version bump can move, and the
// symptom would be a search box quietly back to showing the file name.
//
// It also joins the two features together at the one place they meet: a score
// made from photographs has no text in it at all, and the box has to say so
// rather than look broken.
import { chromium } from "playwright-core";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 820, height: 1100 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
let nextFiles = null;
p.on("filechooser", async (fc) => {
  const files = nextFiles;
  nextFiles = null;
  try { await fc.setFiles(files ?? []); } catch (err) {}
});

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);

const FIXTURES = new URL("../fixtures/", import.meta.url).pathname;

// The whole reason this feature exists, as a file on disk: the same engraved
// score under the name somebody actually saved it as. The fixture cannot be
// committed under this name as well, so it is copied to one.
const scratch = mkdtempSync(join(tmpdir(), "volti-title-"));
const BADLY_NAMED = join(scratch, "01_BTMV_Gmaj_FINAL(2).pdf");
copyFileSync(join(FIXTURES, "menuet-in-g.pdf"), BADLY_NAMED);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });

/**
 * Open a score and wait for its name to have been read.
 *
 * On the score id changing, not on the page count: three of these fixtures
 * have four pages, so `pageCount === 4` was already true before the second
 * one was asked for and every assertion after it was still about the first.
 * Six of them passed that way.
 */
const open = async (path) => {
  const was = await A(() => window.__autopage.state.scoreId);
  await p.setInputFiles("#fileInput", path.includes("/") ? path : `${FIXTURES}${path}`);
  await p.waitForFunction((before) => {
    const now = window.__autopage.state.scoreId;
    return Boolean(now) && now !== before;
  }, was, { timeout: 25000 });
  await p.waitForFunction(() => window.__autopage.titleSeen.id === window.__autopage.state.scoreId,
    { timeout: 20000 });
};

/** Tap one of the offered names by its exact text. */
const tapOffer = async (text) => {
  const offers = await A(() => window.__autopage.findOffers);
  const at = offers.indexOf(text);
  if (at < 0) throw new Error(`no offer reads "${text}" — there is ${JSON.stringify(offers)}`);
  await p.locator("#findFrom button").nth(at).click();
};

/** Open a pin card with the recording half unfolded, which is where the box is. */
const openFind = async () => {
  await A(() => window.__autopage.openLinkCard([0.3, 0.25]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#linkToggle");
  await p.waitForSelector("#findBox", { state: "visible", timeout: 5000 });
};
const closeFind = () => A(() => window.__autopage.closeLinkCard());

// --- a typeset score ------------------------------------------------------

await open(BADLY_NAMED);
{
  const seen = await A(() => window.__autopage.titleSeen);
  check(seen.printed === "Menuet in G", `the title is read off the first page: "${seen.printed}"`);
  check(seen.meta === "Menuet in G", `and the file's own details agree: "${seen.meta}"`);
  check(seen.why === "", `with nothing to explain: "${seen.why}"`);
  check(typeof seen.credit === "string" && seen.credit.length > 0,
    `the line under it is picked up as the credit: "${seen.credit}"`);
}
{
  const chose = await A(() => window.__autopage.defaultSearch());
  check(chose.from === "page" && chose.words === "Menuet in G",
    `the page is what gets searched for: "${chose.words}" from ${chose.from}`);
}

await openFind();
check((await A(() => window.__autopage.findWords)) === "Menuet in G",
  `and it is what the box opens with: "${await A(() => window.__autopage.findWords)}"`);
{
  const offers = await A(() => window.__autopage.findOffers);
  check(!offers.some((o) => o.startsWith("From the page:")),
    "the page is not offered as an alternative to itself");
  check(offers.some((o) => o.startsWith("With the credit:")),
    `the credit is offered alongside it: ${JSON.stringify(offers.find((o) => o.startsWith("With the credit:")))}`);
  check(offers.some((o) => o === "From the file name: 01 BTMV Gmaj FINAL(2)"),
    `and so is the name it was saved under: ${JSON.stringify(offers.find((o) => o.startsWith("From the file name")))}`);
}

// --- choosing one of the others -------------------------------------------

{
  await tapOffer("From the file name: 01 BTMV Gmaj FINAL(2)");
  check((await A(() => window.__autopage.findWords)) === "01 BTMV Gmaj FINAL(2)",
    `tapping one puts it in the box: "${await A(() => window.__autopage.findWords)}"`);
  check((await A(() => window.__autopage.searchStored)) === "01 BTMV Gmaj FINAL(2)",
    "and it is remembered for this score");
  const now = await A(() => window.__autopage.findOffers);
  check(now.some((o) => o === "From the page: Menuet in G"),
    "the page becomes the alternative it now is");
  check(!now.some((o) => o.startsWith("From the file name:")),
    "and the name it was saved under stops being one");
}

// --- typing something that is neither --------------------------------------

await p.fill("#findWords", "bach minuet g major piano");
await A(() => window.__autopage.keepSearch());
check((await A(() => window.__autopage.searchStored)) === "bach minuet g major piano",
  "a hand-typed search is remembered too");
{
  const offers = await A(() => window.__autopage.findOffers);
  check(offers.some((o) => o.startsWith("From the page:")) &&
        offers.some((o) => o.startsWith("From the file name:")),
    `with both of the known names offered back: ${offers.length} of them`);
}

// --- and it survives the score being closed and opened again ---------------

await closeFind();
await open("nocturne-in-e-flat.pdf");
{
  const seen = await A(() => window.__autopage.titleSeen);
  check(seen.printed === "Nocturne in E-flat",
    `a second score reads its own title: "${seen.printed}"`);
}
await openFind();
check((await A(() => window.__autopage.findWords)) === "Nocturne in E-flat",
  "and opens with it, not with the last score's search");
check((await A(() => window.__autopage.searchStored)) === null,
  "one score's typed search does not follow another");
await closeFind();

await open(BADLY_NAMED);
await openFind();
check((await A(() => window.__autopage.findWords)) === "bach minuet g major piano",
  `coming back to the first score brings its search back: "${await A(() => window.__autopage.findWords)}"`);

// --- going back to what the page says clears the override ------------------

{
  await tapOffer("From the page: Menuet in G");
  check((await A(() => window.__autopage.searchStored)) === null,
    "choosing the answer it would have chosen anyway stores nothing");
}
await closeFind();

// --- a name that is the same words in a different case ----------------------

// "nocturne in e-flat" and "Nocturne in E-flat" are the same search, and a
// row offering the same words back in different capitals is worse than an
// empty line. (The obvious way to test this — the same fixture copied under
// its own title — cannot be done: a score is identified by the hash of its
// bytes, so the copy is not a second score at all.)
await open("nocturne-in-e-flat.pdf");
await openFind();
{
  check((await A(() => window.__autopage.findOffers)).some((o) => o === "From the page: Nocturne in E-flat") === false,
    "the page is not offered while the box already holds it");
  await p.fill("#findWords", "nocturne in e-flat");
  await A(() => window.__autopage.showFindFrom());
  const offers = await A(() => window.__autopage.findOffers);
  check(!offers.some((o) => o.startsWith("From the page:")),
    `nor when the box holds the same words in another case: ${JSON.stringify(offers)}`);
  await p.fill("#findWords", "nocturne e flat chopin");
  await A(() => window.__autopage.showFindFrom());
  check((await A(() => window.__autopage.findOffers)).some((o) => o === "From the page: Nocturne in E-flat"),
    "and it comes back as soon as the words really differ");
}
await closeFind();

// --- a score with no details at all ----------------------------------------

await open("with-margins.pdf");
{
  const seen = await A(() => window.__autopage.titleSeen);
  check(seen.meta === null, `a PDF with no title in its details says so: ${JSON.stringify(seen.meta)}`);
  check(typeof seen.printed === "string" && seen.printed.length > 0,
    `and is still read off the page: "${seen.printed}"`);
  const chose = await A(() => window.__autopage.defaultSearch());
  check(chose.from === "page", `which is what is searched for: from ${chose.from}`);
}
await closeFind();

// --- a score made of photographs -------------------------------------------

// The one place the two features meet. There is no text in a photograph, and
// a box that silently shows the file name here is a box that looks broken.
{
  const url = await p.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 900; c.height = 1200;
    const x = c.getContext("2d");
    x.fillStyle = "#1c1d20";
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = "#f3f1ed";
    x.fillRect(90, 100, 720, 1000);
    x.strokeStyle = "#16181c";
    x.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const y = 420 + i * 24;
      x.beginPath(); x.moveTo(140, y); x.lineTo(760, y); x.stroke();
    }
    return c.toDataURL("image/jpeg", 0.92);
  });
  nextFiles = {
    name: "stand.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(url.split(",")[1], "base64"),
  };
  await p.click("#setupToggle");
  await p.click("#scoreTab");
  await p.waitForSelector("#panelScanBtn", { state: "visible", timeout: 8000 });
  await p.click("#panelScanBtn");
  await p.waitForFunction(() => !!window.__autopage.scanShot, { timeout: 25000 });
  await p.click("#scanKeep");
  await p.waitForFunction(() => window.__autopage.scanKept.length === 1 && !window.__autopage.scanBusy,
    { timeout: 40000 });
  await p.fill("#scanName", "Hymn from the folder");
  await p.click("#scanMake");
  await p.waitForFunction(() => window.__autopage.state.pageCount === 1, { timeout: 40000 });
  await p.waitForFunction(() => window.__autopage.titleSeen.id === window.__autopage.state.scoreId,
    { timeout: 20000 });

  const seen = await A(() => window.__autopage.titleSeen);
  check(seen.printed === null, `a photographed score has no printed title: ${JSON.stringify(seen.printed)}`);
  check(seen.why.includes("picture of a page"), `and says why in words: "${seen.why}"`);

  const chose = await A(() => window.__autopage.defaultSearch());
  check(chose.from === "file" && chose.words === "Hymn from the folder",
    `so the name given when it was made is searched for: "${chose.words}" from ${chose.from}`);

  await openFind();
  check((await A(() => window.__autopage.findWords)) === "Hymn from the folder",
    "which is what the box opens with");
  check((await A(() => window.__autopage.findFrom)).includes("picture of a page"),
    `and the reason is on screen, not just in the log: "${await A(() => window.__autopage.findFrom)}"`);
}

// --- the box is the only live half ------------------------------------------

{
  await p.fill("#findWords", "something");
  check(await p.isVisible("#findBox"), "with no recording pinned, the box is there");
  check(!(await p.isVisible("#linkFind")), "and the open-the-recording button is not");
  await p.fill("#linkUrl", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await p.fill("#linkAt", "1:12");
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
  await A(() => window.__autopage.openLinkCard([0.3, 0.25]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  check(!(await p.isVisible("#findBox")), "with one pinned, the box is gone");
  check(await p.isVisible("#linkFind"), "and the button is back");
  check((await p.textContent("#linkFind")).startsWith("Play from"),
    `saying which bar it plays from: "${await p.textContent("#linkFind")}"`);
  await closeFind();
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
rmSync(scratch, { recursive: true, force: true });
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
