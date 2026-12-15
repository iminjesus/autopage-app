// A note left on a spot of the page.
//
// Typed or written, because in a lesson both happen: "left hand too heavy"
// is a sentence and a fingering is a shape, and asking somebody to turn one
// into the other is asking them not to bother.
//
// The thing that would have gone wrong silently is the one checked hardest
// below. Pins are filtered on load by what they carry:
//
//     .filter((c) => ... (playable(c.url) || (c.takes ?? 0) > 0))
//
// A pin holding nothing but a note satisfies neither, so every note written
// would have survived until the score was next opened and then been gone,
// with no error and nothing to see. That filter is the whole reason this
// file reloads the page rather than trusting what is in memory.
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

const PDF = "/workspace/autopage-app/fixtures/menuet-in-g.pdf";
const openScore = async () => {
  await p.setInputFiles("#fileInput", PDF);
  await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
};

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await openScore();

// --- Typed -------------------------------------------------------------
await A(() => window.__autopage.openLinkCard([0.3, 0.25]));
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
check(await p.isVisible("#memoText"), "the card opens on the keyboard, not on a URL field");
check(await p.isHidden("#linkUrl"), "and the address field is folded away");

await p.fill("#memoText", "Left hand too heavy here");
await p.click("#linkSave");
await p.waitForTimeout(200);

const typed = await A(() => window.__autopage.cues.map((c) => ({ memo: c.memo, url: c.url ?? null })));
check(typed.length === 1 && typed[0].memo === "Left hand too heavy here",
  `a typed note is pinned on its own, with no address: ${JSON.stringify(typed)}`);

// --- Written -----------------------------------------------------------
await A(() => window.__autopage.openLinkCard([0.7, 0.6]));
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
await p.click("#memoTabDraw");
await p.waitForTimeout(150);

const pad = await (await p.$("#memoCanvas")).boundingBox();
const scribble = async (from, steps) => {
  await p.mouse.move(pad.x + from[0], pad.y + from[1]);
  await p.mouse.down();
  for (const [x, y] of steps) await p.mouse.move(pad.x + x, pad.y + y, { steps: 5 });
  await p.mouse.up();
  await p.waitForTimeout(80);
};
await scribble([40, 100], [[80, 40], [120, 110], [160, 45]]);
check(await A(() => window.__autopage.memoStrokes.length) === 1,
  "a finger drawn across the pad makes one stroke");

// --- And you can see it ---------------------------------------------------
//
// Reported from a phone: "메모 배경이 검은색이라 검은색 펜을 쓰면 아무것도
// 안보여". The paper was a CSS background and the ink is canvas content, so
// a browser's own dark mode rewrote one and not the other — the paper went
// dark, the ink stayed dark, and there was nothing to see.
//
// Read off the canvas rather than from the stylesheet, because the
// stylesheet is exactly the thing that was being overruled. Chromium's
// forced dark does not reproduce the phone's behaviour, so what is checked
// here is the property that holds whatever a browser does to it: the paper
// and the ink are both painted, and they are far apart.
const paper = await A(() => {
  const c = document.getElementById("memoCanvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let light = 0, dark = 0, lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    if (d[i + 3] < 8) continue;        // nothing painted at all
    if (lum > 200) light++; else if (lum < 90) dark++;
    lo = Math.min(lo, lum);
    hi = Math.max(hi, lum);
  }
  return { light, dark, lo: Math.round(lo), hi: Math.round(hi), total: d.length / 4 };
});
check(paper.light > paper.total * 0.5,
  `the pad is paper, painted into the canvas: ${Math.round(paper.light / paper.total * 100)}% of it is light`);
check(paper.dark > 200, `with the stroke on it: ${paper.dark} dark pixels`);
check(paper.hi - paper.lo > 120,
  `and they are far enough apart to see: ${paper.lo} to ${paper.hi}`);

// Two strokes, so undo has something to take back that is not everything.
await scribble([200, 60], [[240, 110]]);
check(await A(() => window.__autopage.memoStrokes.length) === 2, "and a second one makes two");

await p.click("#memoUndo");
await p.waitForTimeout(100);
check(await A(() => window.__autopage.memoStrokes.length) === 1,
  "undo takes back the last stroke, not the lot");

const before = await A(() => window.__autopage.memoStrokes.map((s) => [...s.p]));
await p.click("#linkSave");
await p.waitForTimeout(200);

const drawn = await A(() => {
  const c = window.__autopage.cues.find((x) => !x.memo);
  return { strokes: c?.draw?.length ?? 0, memo: c?.memo ?? null, points: c?.draw?.[0]?.p ?? [] };
});
check(drawn.strokes === 1 && drawn.memo === null,
  `a written note is pinned on its own: ${drawn.strokes} stroke, memo ${JSON.stringify(drawn.memo)}`);

// Kept as fractions of the pad, so the same note is the same shape on a
// phone and on an iPad. Anything outside 0..1 is a pixel that leaked in.
const outside = drawn.points.filter((v) => v < -0.01 || v > 1.01);
check(drawn.points.length >= 6 && outside.length === 0,
  `and as fractions of the pad: ${drawn.points.length / 2} points, ${outside.length} outside 0..1`);

// --- The two pins look different ---------------------------------------
const marks = await A(() => [...document.querySelectorAll("#cueLayer .cue")]
  .map((n) => ({ note: n.classList.contains("is-note"), text: n.textContent })));
check(marks.length === 2 && marks.every((m) => m.note),
  `both pins are marked as notes rather than as recordings: ${JSON.stringify(marks)}`);

// --- And they come back -------------------------------------------------
//
// The filter that drops a pin carrying nothing runs here, not above.
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 30000 })
  .catch(() => {});
await p.waitForTimeout(400);

const back = await A(() => window.__autopage.cues.map((c) => ({
  memo: c.memo ?? null,
  strokes: c.draw?.length ?? 0,
  points: c.draw?.[0]?.p ?? [],
})));
check(back.length === 2, `both notes survive the score being opened again: ${back.length} of 2`);
check(back.some((c) => c.memo === "Left hand too heavy here"), "the typed one word for word");

const drawnBack = back.find((c) => c.strokes);
const same = drawnBack && before[0].length === drawnBack.points.length &&
  before[0].every((v, i) => Math.abs(v - drawnBack.points[i]) < 0.0002);
check(Boolean(same),
  `and the written one point for point: ${drawnBack?.points.length ?? 0} of ${before[0].length}`);

// --- Tapping one opens it rather than the internet ----------------------
let wentOut = 0;
await p.evaluate(() => { window.open = () => { window.__wentOut = (window.__wentOut ?? 0) + 1; }; });
await A(() => window.__autopage.closeLinkCard());
await p.click("#cueLayer .cue");
await p.waitForTimeout(250);
wentOut = await A(() => window.__wentOut ?? 0);
// The reading card, since this pin already carries a note. Which card it is
// changed; what this is checking did not — the note opens here, on the page,
// rather than sending anybody to a browser tab, and it arrives showing what
// was written in the way it was written.
check(await p.isVisible("#noteCard") && wentOut === 0,
  `tapping a note opens it here, not a browser tab (${wentOut} tabs)`);
check((await p.textContent("#noteText")).length > 0 || await p.isVisible("#noteDraw"),
  "and it opens showing what was written, in the way it was written");

// --- Nothing is not a note ----------------------------------------------
await A(() => window.__autopage.closeLinkCard());
await A(() => window.__autopage.openLinkCard([0.12, 0.85]));
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
await p.click("#linkSave");
await p.waitForTimeout(150);
check(await p.isVisible("#linkCard") && await A(() => window.__autopage.cues.length) === 2,
  "pinning an empty card says so instead of leaving a pin with nothing in it");

// Without this the first stroke scrolls the card and the pad reads as dead.
check(await A(() => getComputedStyle(document.getElementById("memoCanvas")).touchAction) === "none",
  "the pad does not scroll out from under the hand");

// --- Reaching the mic check from inside the app --------------------------
//
// An installed web app on an iPad has no address bar, so a page of this app
// can only be reached from inside it — and `mic-check.html` has to be run
// on the device it is about, in the installed app rather than in Safari,
// because iOS has had different microphone rules for the two.
//
// A plain anchor, so a same-scope navigation stays in the installed app.
// window.open would hand it to Safari, which is a different browser with
// different permissions answering a different question.
await A(() => window.__autopage.closeLinkCard());
await p.click("#setupToggle");
await p.waitForTimeout(300);
const micLink = p.locator('a[href="mic-check.html"]');
check(await micLink.isVisible(), "Setup offers the mic check, where it can be reached with no address bar");
await micLink.click();
await p.waitForTimeout(800);
check(new URL(p.url()).pathname.endsWith("/mic-check.html"),
  `and it goes there: ${new URL(p.url()).pathname}`);
check((await p.textContent("#out1")).includes("MediaRecorder"),
  "arriving at the page itself rather than at the app's navigation fallback");

check(errs.length === 0, `no page errors: ${errs.join(" | ") || "none"}`);

console.log(bad ? `\n${bad} failed` : "\nall good");
await b.close();
process.exit(bad ? 1 : 0);
