// Pinning a recording to a place on the score.
//
// The point of this is rehearsal: "how did they play the chorus?". The reason
// it is a pin and not a calculation is that a recording does not follow the
// score — it adds an intro, plays the first verse three times, repeats the
// chorus to the end — so where bar 34 lands in it cannot be worked out from a
// tempo and a start time. The first repeat breaks the arithmetic. A person
// who heard the recording get there puts the link where it belongs, and
// nothing in between is guessed at.
//
// Two things have to hold: a pin opens exactly the address that was put
// there, and the address is one a browser will follow out of the page — this
// is the only place in the app where something typed by a person ends up in
// an href, and "javascript:" in there runs inside the app.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

const score = new URL("../fixtures/menuet-in-g.pdf", import.meta.url).pathname;
const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => { if (m.type() === "error" && !m.text().includes("XNNPACK")) errs.push(m.text()); });

// What the app asked the browser to open, rather than what the browser made
// of it. A test that follows the link is a test of this container's network,
// and it fails here for a reason that has nothing to do with the app.
await p.addInitScript(() => {
  window.__opened = [];
  window.open = (url) => {
    window.__opened.push(String(url));
    return null;
  };
});

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const at = async (fx, fy) => {
  const r = await p.evaluate(() => {
    const b = document.getElementById("inkCanvas").getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  });
  return [r.x + fx * r.w, r.y + fy * r.h];
};
/** Hold a finger on the page, which is the only gesture left that is free. */
const press = async (fx, fy, ms = 800) => {
  const [x, y] = await at(fx, fy);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
  await p.waitForTimeout(200);
};
const pins = () => p.evaluate(() => [...document.querySelectorAll(".cue")].map((n) => ({
  left: n.style.left, top: n.style.top,
})));

/**
 * Open the address half of the card, if it is not open already.
 *
 * The card leads with a note now — at a music stand the thing worth pinning
 * to a spot is usually something a teacher said, not a YouTube address — so
 * the fields this file is about are one line down. Everything below is
 * unchanged in what it asserts; it just has to ask for them first.
 */
const linkBits = async () => {
  // Only if it is not already showing. Pressing the tab again redraws the
  // panel, which puts "Change the recording" back in front of the address
  // box — so a helper that means "make sure this is open" would undo the
  // thing the caller just did.
  if (await p.isVisible("#linkBits")) return;
  await p.click("#memoTabLink");
};

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
await p.setInputFiles("#fileInput", score);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(600);

// --- Nothing on a score nobody has pinned anything to ---------------------
check((await pins()).length === 0, "a score starts with nothing pinned to it");
check(await p.locator("#linkCard").isHidden(), "and no card in the way");

// --- A short press is not a long one --------------------------------------
//
// Every short press on this page already means something: the margins turn
// the page and the middle shuts whatever menu is open.
await press(0.5, 0.45, 150);
check(await p.locator("#linkCard").isHidden(), "a tap on the music asks for nothing");

// --- Holding one asks ------------------------------------------------------
await press(0.5, 0.45);
check(await p.locator("#linkCard").isVisible(), "holding it asks for a recording");
check(await p.locator("#linkRemove").isHidden(), "with nothing to remove yet");

// The card opens on a note now, because at a music stand the common thing
// to pin to a spot is something a teacher said, not a YouTube address. The
// address is still here, one line down, and this is the half of the card
// this file is about.
check(await p.locator("#memoText").isVisible() && await p.locator("#linkUrl").isHidden(),
  "the card opens on a note, with the address folded away");
await linkBits();
check(await p.locator("#linkUrl").isVisible(),
  "and one line opens it for the recording's address");
await linkBits();
await p.fill("#linkUrl", "https://youtu.be/dQw4w9WgXcQ");
await p.fill("#linkAt", "1:47");
await p.click("#linkSave");
await p.waitForTimeout(250);
check(await p.locator("#linkCard").isHidden(), "saving puts the card away");
const one = await pins();
check(one.length === 1, `and leaves a pin on the page (${one.length})`);
check(one[0].left.startsWith("50") && one[0].top.startsWith("45"),
  `where the finger was: ${JSON.stringify(one[0])}`);

// --- Tapping it opens that recording, at that time ------------------------
await p.locator(".cue").first().click();
await p.waitForTimeout(200);
const opened = await p.evaluate(() => window.__opened.slice());
check(opened.length === 1 && opened[0].includes("dQw4w9WgXcQ") && /[?&]t=107\b/.test(opened[0]),
  `tapping it opens that recording at 1:47: ${JSON.stringify(opened)}`);

// --- It belongs to the page it was put on ---------------------------------
await p.keyboard.press("ArrowRight");
await p.waitForTimeout(500);
check((await pins()).length === 0, "turning the page leaves it behind");
await press(0.3, 0.6);
await linkBits();
await p.fill("#linkAt", "3:35");
await p.click("#linkSave");
await p.waitForTimeout(250);
check((await pins()).length === 1, "page two takes its own");
await p.keyboard.press("ArrowLeft");
await p.waitForTimeout(500);
const back = await pins();
check(back.length === 1 && back[0].top.startsWith("45"), "and page one's is still page one's");

// --- Changing and removing one --------------------------------------------
await press(0.5, 0.45);
check(await p.locator("#linkCard").isVisible() &&
  (await p.inputValue("#linkAt")) === "1:47",
  `holding a pin brings back the moment it points at: ${await p.inputValue("#linkAt")}`);
check(await p.locator("#linkRemove").isVisible(), "and offers to take it off");
await linkBits();
await p.fill("#linkAt", "2:11");
await p.click("#linkSave");
await p.waitForTimeout(250);
check((await pins()).length === 1, "changing it does not add a second");

await press(0.5, 0.45);
await p.click("#linkRemove");
await p.waitForTimeout(250);
check((await pins()).length === 0, "removing it takes it off the page");

// --- Only addresses a browser will follow ---------------------------------
//
// The one place in this app where something a person typed goes into an href.
// A "javascript:" link there runs inside the app, with everything it can
// reach: the scores, the handwriting, the Drive session.
// Forget the recording first, so the address field is the one being tested.
await p.evaluate(() => {
  for (const k of Object.keys(localStorage)) if (k.startsWith("autopage-rec:")) localStorage.removeItem(k);
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(700);
await press(0.4, 0.4);
await linkBits();
await p.fill("#linkUrl", "javascript:alert(document.cookie)");
await p.click("#linkSave");
await p.waitForTimeout(250);
check(await p.locator("#linkCard").isVisible(), "a script address is refused");
check(/not a web address/i.test(await p.textContent("#linkWhat")),
  `and it says so: ${JSON.stringify(await p.textContent("#linkWhat"))}`);
await p.click("#linkCancel");
await p.waitForTimeout(150);
check((await pins()).length === 0, "and nothing is pinned");

// Put a real one back, since the wipe above took the score's recording with
// it, and the section below is about what happens once there is one.
await press(0.5, 0.45);
await linkBits();
await p.fill("#linkUrl", "https://youtu.be/dQw4w9WgXcQ");
await p.fill("#linkAt", "1:47");
await p.click("#linkSave");
await p.waitForTimeout(250);

// --- The second pin is four keystrokes ------------------------------------
//
// The whole feature turns on how much work one pin is. Finding a song,
// pausing it, hunting for the share sheet's start-time toggle, copying,
// switching apps and pasting — three times per song — is work nobody does
// twice. So the first pin carries the address and the score remembers which
// video it means; after that a time off the player is enough.
check((await p.evaluate(() => window.__autopage.recording)) === "https://youtu.be/dQw4w9WgXcQ",
  "the first address becomes the score's recording");

await press(0.45, 0.7);
check(await p.locator("#linkUrl").isHidden(),
  "so the next pin never asks for an address again");
await linkBits();
await p.fill("#linkAt", "214"); // no colon, which is how it gets typed
await p.click("#linkSave");
await p.waitForTimeout(250);
await p.evaluate(() => { window.__opened.length = 0; });
check((await pins()).length === 2, `and it joins the one already there (${(await pins()).length})`);
await p.locator(".cue").nth(1).click();
await p.waitForTimeout(200);
const fromTime = await p.evaluate(() => window.__opened.slice());
check(fromTime.length === 1 && fromTime[0].includes("dQw4w9WgXcQ") && /[?&]t=134\b/.test(fromTime[0]),
  `and "214" opens the same video at 2:14: ${JSON.stringify(fromTime)}`);

// However it was written down — and above all, the way somebody reading
// 1:57 off a player types it, which is 157. Reading bare digits as seconds
// put that at two and a half minutes, which is nowhere anybody meant.
const want = [
  ["1:47", 107], ["157", 117], ["230", 150], ["1230", 750],
  ["47", 47], ["5", 5], ["107s", 107], ["1m47s", 107],
  ["2:03:10", 7390], ["175", null], ["1:75", null], ["half past", null],
];
const parsed = await p.evaluate((ts) => ts.map((t) => [t, window.__autopage.secondsOf(t)]),
  want.map(([t]) => t));
check(JSON.stringify(parsed) === JSON.stringify(want),
  `a time is read the way it is typed: ${JSON.stringify(parsed)}`);

// And a pin being edited shows a clock, not a count of seconds — "107" in
// that box now means 1:07, so putting the raw number back would move the pin.
const shown = await p.evaluate(() => [0, 47, 107, 150, 7390].map((n) => window.__autopage.clockOf(n)));
check(JSON.stringify(shown) === JSON.stringify(["0:00", "0:47", "1:47", "2:30", "2:03:10"]),
  `and written back as a clock: ${JSON.stringify(shown)}`);

// A URL's own "t=" is seconds, whatever the box makes of bare digits. Reading
// one with the other's rule moved every pin by forty seconds the moment it
// was opened to be looked at.
await press(0.5, 0.45);
check((await p.inputValue("#linkAt")) === "1:47",
  `a pin stored at t=107 reads back as 1:47, not 1:07: ${await p.inputValue("#linkAt")}`);
await p.click("#linkCancel");
await p.waitForTimeout(150);

await press(0.45, 0.7);
await p.click("#linkRemove");
await p.waitForTimeout(250);

// --- What the other end will and will not do ------------------------------
//
// Spotify opens the song and ignores the moment: the old "spotify:…#mm:ss"
// form stopped working in the desktop client and open.spotify.com links
// never had one. The pin would land at the top of the song, which is the
// whole point of a pin — so it is said while the address is being typed,
// not after five of them are in.
await press(0.5, 0.45);
// The tab first, then "Change the recording". The other way round, picking
// the tab redraws the panel and puts the address field away again — which is
// right: on a score that already has a recording the Link tab leads with
// "Change the recording" rather than with an address box.
await linkBits();
await p.click("#linkSwap");
await p.fill("#linkUrl", "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT");
await p.waitForTimeout(150);
check(await p.locator("#linkNote").isVisible() &&
  /start time/i.test(await p.textContent("#linkNote")),
  `a Spotify address says so as it is typed: ${JSON.stringify(await p.textContent("#linkNote"))}`);
await linkBits();
await p.fill("#linkUrl", "https://youtu.be/dQw4w9WgXcQ");
await p.waitForTimeout(150);
check(await p.locator("#linkNote").isHidden(), "and a YouTube one says nothing");
await p.click("#linkCancel");
await p.waitForTimeout(150);

// An audio file is seeked by the browser's own player, with a media
// fragment rather than a query — so a recording on Drive lands on the bar.
const built = await p.evaluate(() => [
  "https://youtu.be/dQw4w9WgXcQ",
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=9",
  "https://example.org/takes/chorus.mp3",
  "https://example.org/takes/run%20through.m4a?x=1",
].map((u) => window.__autopage.startAt(u, 107)));
check(JSON.stringify(built) === JSON.stringify([
  "https://youtu.be/dQw4w9WgXcQ?t=107",
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=107",
  "https://example.org/takes/chorus.mp3#t=107",
  "https://example.org/takes/run%20through.m4a?x=1#t=107",
]), `a link is built the way its own player reads it: ${JSON.stringify(built)}`);

// --- The recording can be changed -----------------------------------------
//
// It could not be, which made pasting the wrong video a permanent mistake.
// The field is out of the way once the score knows its recording, but it is
// never out of reach — and the pins follow, keeping their moments, because
// somebody put them there by listening and the times are the part worth
// keeping even when they need nudging after.
await press(0.5, 0.45);
await linkBits();
check(await p.locator("#linkUrl").isHidden() && await p.locator("#linkSwap").isVisible(),
  "a pin offers to change the recording rather than hiding it for ever");
await p.click("#linkSwap");
check(await p.locator("#linkUrl").isVisible() &&
  (await p.inputValue("#linkUrl")) === "https://youtu.be/dQw4w9WgXcQ",
  "which brings the address back, as it stands");
await p.fill("#linkUrl", "https://youtu.be/JGwWNGJdvx8");
await p.click("#linkSave");
await p.waitForTimeout(250);
check((await p.evaluate(() => window.__autopage.recording)) === "https://youtu.be/JGwWNGJdvx8",
  "saving moves the score to the new one");

await p.evaluate(() => { window.__opened.length = 0; });
await p.locator(".cue").first().click();
await p.waitForTimeout(200);
const moved = await p.evaluate(() => window.__opened.slice());
check(moved.length === 1 && moved[0].includes("JGwWNGJdvx8") && /[?&]t=107\b/.test(moved[0]),
  `and the pins come with it, still at their moments: ${JSON.stringify(moved)}`);

// Back, so the rest of the file reads as it did.
await press(0.5, 0.45);
await linkBits();
await p.click("#linkSwap");
await p.fill("#linkUrl", "https://youtu.be/dQw4w9WgXcQ");
await p.click("#linkSave");
await p.waitForTimeout(250);

// --- The margins turn on a tap and pin on a hold ---------------------------
//
// This block used to assert the opposite, and the comment it was written
// under said why: "a pin cannot be put in the outer sixth of the width.
// Worth knowing rather than discovering: a label hard against the left
// margin has to be pinned a little inboard of itself."
//
// It was discovered. "2페이지 왼쪽부근에서 홀드 해도 메모가 안올라옴 어떻게
// 위치에따라 메모가 안올라올수있지" — and the limitation had been written
// down here, in a passing test, for two months. A fault you have recorded is
// still a fault.
const was = await p.evaluate(() => window.__autopage.state.page);
const nav = await p.evaluate(() => {
  const b = document.getElementById("prevBtn").getBoundingClientRect();
  return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
});
await p.mouse.move(nav.x, nav.y);
await p.mouse.down();
await p.waitForTimeout(800);
await p.mouse.up();
await p.waitForTimeout(400);
check(await p.locator("#linkCard").isVisible(),
  "holding the turn zone asks for a recording, like the rest of the page");
check((await p.evaluate(() => window.__autopage.state.page)) === was,
  "and the page does not turn out from under the card that just opened");
await p.evaluate(() => window.__autopage.closeLinkCard());
await p.waitForTimeout(250);
// A tap, which is what that column is for, and which the hold must not have
// taken away.
await p.mouse.move(nav.x, nav.y);
await p.mouse.down();
await p.mouse.up();
await p.waitForTimeout(500);
check((await p.evaluate(() => window.__autopage.state.page)) !== was || was === 1,
  "while a tap still turns the page, which is what that column is for");

// --- They survive the app being shut --------------------------------------
await press(0.6, 0.3);
await linkBits();
await p.fill("#linkAt", "1:33");
await p.click("#linkSave");
await p.waitForTimeout(250);
const before = await pins();
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 20000 });
await p.waitForTimeout(700);
const kept = await pins();
check(JSON.stringify(kept) === JSON.stringify(before),
  `a restart brings every pin back where it was (${JSON.stringify(kept)})`);

// --- The pen owns the page while it is up ---------------------------------
//
// Otherwise a stroke that pauses becomes a card asking for a YouTube link.
await p.evaluate(() => window.__autopage.setInking(true));
await p.waitForTimeout(250);
check(!(await p.locator(".cue").first().isVisible()),
  "the pins get out of the way while the pen is up");
await press(0.35, 0.5);
check(await p.locator("#linkCard").isHidden(), "and holding the pen still asks for nothing");
await p.evaluate(() => window.__autopage.setInking(false));
await p.waitForTimeout(250);
check(await p.locator(".cue").first().isVisible(), "they come back when it is put down");

// --- And they are not marks on the music ----------------------------------
//
// A pin is a pointer, not something written on the score, so a copy saved to
// take away has no business carrying it.
// Clear the dot the pen test above left behind, so this counts pins and not
// that.
await p.evaluate(() => window.__autopage.clearInkPage());
await p.waitForTimeout(200);
const marked = await p.evaluate(async () => {
  const { report } = await window.__autopage.markedCopy();
  return report;
});
check((await pins()).length > 0 && marked.strokes === 0,
  `a saved copy carries no pins as ink (${(await pins()).length} on screen, ${marked.strokes} in the file)`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a recording can be pinned to a place on the score, and opens there");
process.exit(bad ? 1 : 0);
