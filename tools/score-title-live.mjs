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

let asked = null;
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
/**
 * Open the search the way a person reaches it: the dock, then Score.
 *
 * It used to be inside a pin card, behind a line of small text, which meant
 * making a pin before the search for the piece could be seen at all — and once
 * a pin carried a note, tapping it opened the reading card and the box was not
 * there. Reported as the recommendation simply not working, which from the
 * outside it was.
 */
const openFind = async () => {
  // The tab is a toggle, so tapping it while it is already open closes it —
  // which nobody does on purpose, and which is not what this is here to test.
  const already = await A(() => !document.getElementById("sheetScore").hidden);
  if (!already) await p.click("#scoreTab");
  // The offers, not the box: in Setup the box is the fallback underneath them
  // and is shown only when there is nothing to tap.
  await p.waitForSelector("#findWrap", { state: "visible", timeout: 5000 });
};
const closeFind = () => A(() => window.__autopage.showMenu(null));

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
// The first offer, not the box: the box is the empty one at the bottom for
// when none of these is right, and what used to fill it leads the list.
check((await A(() => window.__autopage.findOffers))[0] === "Menuet in G",
  `and it is what the score opens on: "${(await A(() => window.__autopage.findOffers))[0]}"`);
// There were six offers under this box — the title, the title with the
// credit, and one each for "Music by", "George Frederic Handel," and "Words
// by", which are one credit sawn into pieces by the engraver's right margin.
// Reported as "리스트가 너무 많이 나오지말고". Two is the number: the ways the
// box can be wrong are that the names narrowed it too far, and that the page
// was read as nonsense.
{
  const offers = await A(() => window.__autopage.findOffers);
  check(offers.length <= 2, `at most two alternatives: ${offers.length}`);
  check(!offers.some((o) => o.includes(": Menuet in G") && o.startsWith("Just the title")),
    "the title is not offered as an alternative to itself when it is already in the box");
  check(offers.some((o) => o === "The file name: 01 BTMV Gmaj FINAL(2)"),
    `the name it was saved under, for when the page was read as nonsense: ${JSON.stringify(offers)}`);
}

// --- choosing one of the others -------------------------------------------
//
// Picking one searches for it. Choosing below and then reaching back up to
// press Search is two taps for one decision, and the decision was made by
// the tap that got here — "밑에서 선택하고 위에서 한번더 search하는건 비효율적".

{
  // Stood in for, so the pick can run its search without leaving.
  await p.route("https://www.googleapis.com/**", (route) => {
    asked = route.request().url();
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });
  await A(() => window.__autopage.setYouTubeKey("test-key-not-a-real-one"));

  await tapOffer("The file name: 01 BTMV Gmaj FINAL(2)");
  check((await A(() => window.__autopage.findOffers))[0] === "01 BTMV Gmaj FINAL(2)",
    `tapping one makes it the one on top: "${(await A(() => window.__autopage.findOffers))[0]}"`);
  check((await A(() => window.__autopage.searchStored)) === "01 BTMV Gmaj FINAL(2)",
    "and it is remembered for this score");
  await p.waitForFunction(() => /Nothing came back|would not answer|Could not reach/
    .test(window.__autopage.findSaid), { timeout: 10000 }).catch(() => {});
  check(Boolean(asked) && new URL(asked).searchParams.get("q") === "01 BTMV Gmaj FINAL(2)",
    `and searches for it there and then, with no second tap: ${asked ? new URL(asked).searchParams.get("q") : "never asked"}`);

  const now = await A(() => window.__autopage.findOffers);
  check(now.some((o) => o === "Just the title: Menuet in G"),
    `the title becomes the alternative it now is: ${JSON.stringify(now)}`);
  check(!now.some((o) => o.startsWith("The file name:")),
    "and the name it was saved under stops being one");

  await A(() => window.__autopage.setYouTubeKey(""));
  await p.unroute("https://www.googleapis.com/**");
}

// --- typing something that is neither --------------------------------------
//
// Typed in the pin card, because that is where the box is: in Setup the
// search is a list of offers and the box only appears when there is nothing
// to offer. What is on trial is unchanged — a search somebody typed is
// remembered, and comes back at the head of the offers next time.
{
  await A(() => window.__autopage.openLinkCard([0.6, 0.3]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#memoTabLink");
  await p.waitForSelector("#findBox", { state: "visible", timeout: 5000 });
  await p.fill("#findWords", "bach minuet g major piano");
  await A(() => window.__autopage.keepSearch());
  check((await A(() => window.__autopage.searchStored)) === "bach minuet g major piano",
    "a hand-typed search is remembered too");
  await A(() => window.__autopage.closeLinkCard());
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 5000 });
}
await openFind();
{
  const offers = await A(() => window.__autopage.findOffers);
  check(offers[0] === "bach minuet g major piano",
    `and is what the score opens on: "${offers[0]}"`);
  check(offers.some((o) => o.startsWith("Just the title:")) &&
        offers.some((o) => o.startsWith("The file name:")),
    `with both of the known names offered under it: ${JSON.stringify(offers)}`);
  check(offers.length === 3, `and three in all: ${offers.length}`);
  check(await p.isVisible("#findBox"),
    "with the box still underneath them, for when none of the three is right");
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
// Starts with it rather than equals it: the box holds the title and whoever
// is named with it, and what this is about is that it is *this* score's.
check((await A(() => window.__autopage.findOffers))[0]?.startsWith("Nocturne in E-flat"),
  `and opens with it, not with the last score's search: "${(await A(() => window.__autopage.findOffers))[0]}"`);
check((await A(() => window.__autopage.searchStored)) === null,
  "one score's typed search does not follow another");
await closeFind();

await open(BADLY_NAMED);
await openFind();
check((await A(() => window.__autopage.findOffers))[0] === "bach minuet g major piano",
  `coming back to the first score brings its search back: "${(await A(() => window.__autopage.findOffers))[0]}"`);

// --- going back to what the page says clears the override ------------------

{
  await tapOffer("Just the title: Menuet in G");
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
/** Type a search the way the only box left is reached: in a pin card. */
const typeSearch = async (words) => {
  await A(() => window.__autopage.openLinkCard([0.5, 0.35]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#memoTabLink");
  await p.waitForSelector("#findBox", { state: "visible", timeout: 5000 });
  await p.fill("#findWords", words);
  await A(() => window.__autopage.keepSearch());
  await A(() => window.__autopage.closeLinkCard());
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 5000 });
};
{
  // Measured between the offers now rather than against the box, the box's
  // own words having become the first of them.
  await typeSearch("nocturne in e-flat");
  await openFind();
  const offers = await A(() => window.__autopage.findOffers);
  check(offers[0] === "nocturne in e-flat", `what was typed leads: "${offers[0]}"`);
  check(!offers.some((o) => o === "Just the title: Nocturne in E-flat"),
    `and the title is not offered back in different capitals: ${JSON.stringify(offers)}`);
  await closeFind();

  await typeSearch("something else entirely");
  await openFind();
  check((await A(() => window.__autopage.findOffers)).some((o) => o === "Just the title: Nocturne in E-flat"),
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
  // Through the one way in, which takes photographs as well as PDFs.
  await p.setInputFiles("#fileInput", nextFiles);
  nextFiles = null;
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
  check((await A(() => window.__autopage.findOffers))[0] === "Hymn from the folder",
    "which is what the score opens on");
  check((await A(() => window.__autopage.findFrom)).includes("picture of a page"),
    `and the reason is on screen, not just in the log: "${await A(() => window.__autopage.findFrom)}"`);
}

// --- what the page handed over, on the device ------------------------------

// "meoh" came back as the title of a scanned Korean score, and from the
// outside there was no telling whether the app had misread a page it could see
// or whether that is genuinely what the page said. The report says which.
{
  await open(BADLY_NAMED);
  await openFind();
  await p.click("#setupToggle");
  await p.waitForTimeout(300);
  const report = await A(() => document.getElementById("diag").textContent);
  check(/title read: "Menuet in G"/.test(report),
    `the report says what was read: "${(report.match(/title read: [^\n]*/) || [])[0]}"`);
  check(/top of page 1: .*pt/.test(report),
    `and what else was up there, with sizes: "${(report.match(/top of page 1: [^\n]*/) || [])[0]?.slice(0, 90)}…"`);
  await A(() => window.__autopage.showMenu(null));
}

// --- the other lines are one tap away --------------------------------------

{
  await openFind();
  const offers = await A(() => window.__autopage.findOffers);
  check(offers.length <= 2, `never more than two, whatever is on the page: ${JSON.stringify(offers)}`);
  // This fixture's second line is "in the style of the Petzold minuet, BWV
  // Anh. 114" — prose about the edition, not a person, and it is no longer
  // offered. The case that offer exists for is a title that came out as
  // nonsense with a real name beside it, and that is nailed down precisely
  // in tools/score-title.mjs rather than approximately here.
  const also = offers.find((o) => o.startsWith("Also on the page:")) ??
               offers.find((o) => o.startsWith("The file name:")) ?? offers[0];
  check(Boolean(also), `something is offered: ${JSON.stringify(offers)}`);
  await tapOffer(also);
  check((await A(() => window.__autopage.findOffers))[0] === also.replace(/^[^:]+: /, ""),
    `and tapping one makes it the one on top: "${(await A(() => window.__autopage.findOffers))[0]}"`);
  // Back to what the page calls it, so the stored override does not follow.
  await tapOffer("Just the title: Menuet in G");
  await closeFind();
}

// --- two taps from the score, with no pin in the way -----------------------

{
  await closeFind();
  check(!(await p.isVisible("#findWrap")), "the search is put away with the panel");

  // The whole of the complaint: it has to be reachable without making
  // anything first.
  await p.click("#scoreTab");
  await p.waitForTimeout(300);
  check(await p.isVisible("#findWrap"),
    "and comes back from the dock in one tap, with no pin made and none tapped");
  const where = await A(() => {
    const box = document.getElementById("findWrap").getBoundingClientRect();
    return { top: box.top, bottom: box.bottom, h: window.innerHeight };
  });
  check(where.top > 0 && where.bottom < where.h,
    `wholly on the screen without scrolling: ${Math.round(where.top)}..${Math.round(where.bottom)} of ${where.h}`);
}

// --- and still there with a library behind it ------------------------------

// Reported as the search simply not being there at all. It was: below the list
// of other scores, which on a real library is tall. Twelve scores put the box
// 830 pixels past the bottom of what the panel shows, and a panel that scrolls
// is no help to somebody with no reason to think there is anything down there.
//
// The list is about the scores that are not open. The box is about the one
// that is, so it goes first.
{
  for (const many of [8, 12, 24, 40]) {
    await A((count) => {
      const list = document.getElementById("recentPanel");
      list.hidden = false;
      list.replaceChildren();
      // The shape a real chooser chip has, so this measures the layout rather
      // than a number made up here.
      for (let i = 0; i < count; i++) {
        const chip = document.createElement("div");
        chip.style.cssText =
          "width:88px;height:118px;background:#222;display:inline-block;margin:4px";
        list.appendChild(chip);
      }
    }, many);
    await p.waitForTimeout(120);
    // The key row too, unhidden for the measurement: it is shown only for
    // charts with chord symbols, and this fixture has none — but where it
    // lands is about the panel, not about the score. It was reported missing
    // at eight scores, 583 pixels below the bottom of what the panel shows,
    // and it had been written down as an exposure two releases before
    // anybody hit it.
    const fits = await A(() => {
      const body = document.querySelector("#sheetScore .panel-body");
      const key = document.getElementById("keyRow");
      const wasHidden = key.hidden;
      key.hidden = false;
      const box = document.getElementById("findWrap").getBoundingClientRect();
      const k = key.getBoundingClientRect();
      const view = body.getBoundingClientRect();
      key.hidden = wasHidden;
      return {
        inside: box.top >= view.top && box.bottom <= view.bottom,
        keyInside: k.top >= view.top && k.bottom <= view.bottom,
        box: Math.round(box.top), key: Math.round(k.top), view: Math.round(view.bottom),
      };
    });
    check(fits.keyInside,
      `with ${String(many).padStart(2)} other scores in the panel, the key is still on screen` +
      ` (key at ${fits.key}, panel shows to ${fits.view})`);
    check(fits.inside,
      `with ${String(many).padStart(2)} other scores in the panel, the search is still on screen` +
      ` (box at ${fits.box}, panel shows to ${fits.view})`);
  }
  await A(() => {
    const list = document.getElementById("recentPanel");
    list.replaceChildren();
    list.hidden = true;
  });
}

// --- and the search comes to the card that asks for a link -----------------

/** Which card the one search box is standing in right now. */
const findIsIn = () => A(() => {
  const wrap = document.getElementById("findWrap");
  if (!wrap) return "nowhere";
  return wrap.closest("#linkCard") ? "the pin card"
    : wrap.closest("#sheetScore") ? "Setup"
    : "somewhere else";
});

{
  // The box belongs in Setup -> Score, because a search is about the score and
  // must be reachable without making a pin first. But it was moved *out* of
  // the pin card to get there, and the report came back as "링크가 안나옴" —
  // an empty "Paste the link to the recording" with nothing beside it to go
  // and find one with. It is one element now, and it walks over and back.
  await closeFind();
  await A(() => window.__autopage.openLinkCard([0.3, 0.25]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  check(!(await p.isVisible("#findWrap")),
    "a pin card with its link half folded away does not show the search");
  check(!(await p.isVisible("#linkFind")), "nor a way to open a recording that is not pinned yet");

  await p.click("#memoTabLink");
  await p.waitForSelector("#linkUrl", { state: "visible", timeout: 5000 });
  check(await p.isVisible("#findBox"),
    "unfolding the link half brings the search with it");
  check((await findIsIn()) === "the pin card",
    `and it is in the card, not somewhere off behind it: it is in ${await findIsIn()}`);
  // Empty, because in here the search is about this bar and not about the
  // score — the title is one of the taps underneath. This line used to
  // assert the opposite; the decision it encoded is the one being changed.
  check((await A(() => window.__autopage.findWords)) === "",
    `and empty, with the title a tap below: "${await A(() => window.__autopage.findWords)}"`);
  {
    // Under the link field and above Cancel/Pin, which is where it was when it
    // worked. A box that is in the card but below the buttons is the same
    // report again.
    const order = await A(() => {
      const url = document.getElementById("linkUrl").getBoundingClientRect();
      const box = document.getElementById("findBox").getBoundingClientRect();
      const row = document.querySelector("#linkCard .link-row").getBoundingClientRect();
      return { url: Math.round(url.top), box: Math.round(box.top), row: Math.round(row.top) };
    });
    check(order.url < order.box && order.box < order.row,
      `between the link field and the buttons (link ${order.url}, search ${order.box}, buttons ${order.row})`);
  }

  await p.fill("#linkUrl", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await p.fill("#linkAt", "1:12");
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
  check((await findIsIn()) === "Setup",
    `closing the card sends it home: it is in ${await findIsIn()}`);

  await A(() => window.__autopage.openLinkCard([0.3, 0.25]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  check(await p.isVisible("#linkFind"), "with one pinned, the way to open it is there");
  check((await p.textContent("#linkFind")).startsWith("Play from"),
    `saying which bar it plays from: "${await p.textContent("#linkFind")}"`);
  check((await findIsIn()) === "the pin card",
    "and a pin that already holds a link opens with the search beside it");
  await A(() => window.__autopage.closeLinkCard());
  check((await findIsIn()) === "Setup", "home again when that card closes too");
}

// --- and Setup still has it afterwards -------------------------------------

{
  // The move is only safe if it is a round trip. A box that goes to the pin
  // card and stays there would fix one report by causing the other.
  await openFind();
  check(await p.isVisible("#findWrap"), "Setup -> Score still opens on the search");
  check((await A(() => window.__autopage.findOffers))[0]?.length > 0,
    `with something to tap: "${(await A(() => window.__autopage.findOffers))[0]}"`);
  await closeFind();
}

// --- the link first, and the box blank behind it --------------------------
//
//     youtube링크를 줄때 링크 먼저, 서치박스는 마지막에 없으면 blank상태로
//     서치하도록
//
// In Setup the box is about the score, so it opens with the score's name in
// it: somebody who went looking for a recording of this piece has already
// said which piece. In the pin card it is about this bar, and what is being
// searched for is usually not the title — so it opens empty, with the title
// one of the two taps underneath, and those search as soon as they are
// pressed.

{
  await closeFind();
  await A(() => window.__autopage.openLinkCard([0.42, 0.42]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#memoTabLink");
  await p.waitForSelector("#linkBits", { state: "visible", timeout: 5000 });

  check((await A(() => window.__autopage.findWords)) === "",
    `the box in the card opens empty, not full of a name to clear first: ` +
    `${JSON.stringify(await A(() => window.__autopage.findWords))}`);
  const offers = await A(() => window.__autopage.findOffers);
  // Unlabelled, and first. On this score the title *is* the search the app
  // would have run, so the labelled copy of it would be the same words twice.
  check(offers[0] === "Menuet in G",
    `with the title one tap underneath: ${JSON.stringify(offers)}`);

  // The link comes first and the search last. Pasting an address somebody
  // already has is the common case; searching for one is the fallback.
  const order = await A(() => {
    const bits = document.getElementById("linkBits");
    const at = (id) => {
      const el = document.getElementById(id);
      const r = el?.getBoundingClientRect();
      return el && !el.hidden && r.height ? Math.round(r.top) : null;
    };
    return {
      link: at("linkUrl") ?? at("linkSwap"),
      when: at("linkAt"),
      find: at("findBox"),
      pin: Math.round(document.querySelector("#linkCard .link-row").getBoundingClientRect().top),
      bits: Math.round(bits.getBoundingClientRect().top),
    };
  });
  check(order.link !== null && order.link < order.find,
    `the address is above the search, not below it (${order.link} then ${order.find})`);
  check(order.when > order.link && order.when < order.find,
    `and the moment sits between them (${order.when})`);
  check(order.find < order.pin,
    `with the search last, just above Pin (${order.find} then ${order.pin})`);

  await A(() => window.__autopage.closeLinkCard());
}

// --- and Setup still opens on the score's own name ------------------------

{
  await openFind();
  check((await A(() => window.__autopage.findOffers))[0]?.length > 0,
    `Setup is about the score, so it still opens on its own name: ` +
    `${JSON.stringify((await A(() => window.__autopage.findOffers))[0])}`);
  await closeFind();
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
rmSync(scratch, { recursive: true, force: true });
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
