// The page's own white border, kept off the screen.
//
// A phone is about twice as tall as it is wide; a page of music is about one
// and a half. Fitting the paper to the glass therefore spends a quarter of the
// screen letterboxing a page whose own printed margin is already eating
// another tenth of it in white. The margin is the one part of the paper nobody
// reads, so the app measures where the ink actually is and scales to that.
//
// Two things have to hold, and they pull against each other:
//   - the music gets bigger;
//   - nothing is ever cropped, on any page, including anything written by
//     hand, and nothing moves relative to the page it was written on.
//
// The fixture states its margins rather than leaving them to be discovered:
// 600x800 with ink inside 60 left, 54 right, 80 top, 120 bottom.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

const fixture = new URL("../fixtures/with-margins.pdf", import.meta.url).pathname;
const WANT = { l: 0.100, t: 0.100, r: 0.090, b: 0.150 };
const PAD = 0.012; // the sliver the app leaves on, so nothing touches the glass

const b = await chromium.launch({ executablePath, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => { if (m.type() === "error" && !m.text().includes("XNNPACK")) errs.push(m.text()); });

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

/** Where the ink sits on screen, and how big the window onto the page is. */
const shot = () => p.evaluate(() => {
  const c = document.getElementById("scoreCanvas");
  const cr = c.getBoundingClientRect();
  const clip = document.getElementById("pageClip").getBoundingClientRect();
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let minX = c.width, maxX = -1, minY = c.height, maxY = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i] < 230 || d[i + 1] < 230 || d[i + 2] < 230) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const sx = cr.width / c.width, sy = cr.height / c.height;
  return {
    view: [innerWidth, innerHeight],
    clip: { x: clip.left, y: clip.top, w: clip.width, h: clip.height },
    // The ink, in viewport coordinates.
    ink: { x0: cr.left + minX * sx, y0: cr.top + minY * sy,
           x1: cr.left + (maxX + 1) * sx, y1: cr.top + (maxY + 1) * sy },
    canvas: { w: cr.width, h: cr.height },
  };
});

const area = (i) => (i.x1 - i.x0) * (i.y1 - i.y0);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
await p.setInputFiles("#fileInput", fixture);
await p.waitForFunction(() => window.__autopage.state.pageCount === 3, { timeout: 30000 });
await p.waitForTimeout(600);

// --- It finds the margin that is actually there ---------------------------
const trim = await p.evaluate(() => window.__autopage.trim);
check(!!trim, `the margin is measured: ${JSON.stringify(trim)}`);
for (const side of ["l", "t", "r", "b"]) {
  const want = WANT[side] - PAD;
  check(Math.abs(trim[side] - want) < 0.02,
    `  ${side}: ${trim[side].toFixed(3)} against the ${want.toFixed(3)} the fixture was printed with`);
}

// --- The music is bigger for it -------------------------------------------
const trimmed = await shot();
await p.evaluate(() => window.__autopage.setTrim(null));
await p.waitForTimeout(500);
const whole = await shot();
const gain = area(trimmed.ink) / area(whole.ink);
check(gain > 1.25, `the music is ${gain.toFixed(2)}x the size it was with the border left on`);
check(trimmed.ink.x0 < whole.ink.x0 && trimmed.ink.x1 > whole.ink.x1,
  "and reaches wider across the glass than the whole page did");

// Back to the measured margin, the way the app would have it.
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage.state.pageCount === 3, { timeout: 30000 });
await p.waitForTimeout(700);

// --- Nothing is cropped, on any page --------------------------------------
//
// This is the half of it that can go silently wrong: a margin measured from
// page one and applied to page three cuts the last system off page three, and
// the only person who finds out is playing from it.
const turnTo = async (n) => {
  while ((await p.evaluate(() => window.__autopage.state.page)) > n) {
    await p.keyboard.press("ArrowLeft");
    await p.waitForTimeout(350);
  }
  while ((await p.evaluate(() => window.__autopage.state.page)) < n) {
    await p.keyboard.press("ArrowRight");
    await p.waitForTimeout(350);
  }
};

for (const page of [1, 2, 3]) {
  await turnTo(page);
  await p.waitForTimeout(250);
  const s = await shot();
  const inside =
    s.ink.x0 >= s.clip.x - 1 && s.ink.x1 <= s.clip.x + s.clip.w + 1 &&
    s.ink.y0 >= s.clip.y - 1 && s.ink.y1 <= s.clip.y + s.clip.h + 1;
  check(inside, `page ${page}: every mark on it is inside the window ` +
    `(ink ${s.ink.x0.toFixed(0)}..${s.ink.x1.toFixed(0)} in ${s.clip.x.toFixed(0)}..${(s.clip.x + s.clip.w).toFixed(0)})`);
  check(s.clip.y >= -1 && s.clip.y + s.clip.h <= s.view[1] + 1,
    `page ${page}: and the window itself is on the screen`);
}

// --- And the music does not change size between pages ---------------------
//
// One margin for the whole score, not one per page: a score that grows and
// shrinks as it is turned is worse to read from than one with a wide border.
const sizes = [];
for (const page of [1, 2, 3]) {
  await turnTo(page);
  await p.waitForTimeout(250);
  sizes.push((await shot()).canvas.w);
}
check(new Set(sizes.map((w) => Math.round(w))).size === 1,
  `the page is the same size throughout: ${JSON.stringify(sizes.map((w) => Math.round(w)))}`);

// --- Room is left for the status bar --------------------------------------
//
// Installed to the home screen the page is drawn underneath the status bar,
// so the score area is padded down out of its way. Fitting the page to the
// area's box rather than to the room inside it puts the clock on the top
// stave and runs the last system off the bottom — the padding has to be
// taken off both ends of the sum, not just looked at.
await turnTo(1);
await p.waitForTimeout(250);
await p.evaluate(() => { document.getElementById("score").style.paddingTop = "60px"; });
await p.evaluate(() => window.__autopage.setTrim(window.__autopage.trim));
await p.waitForTimeout(600);
const padded = await shot();
check(padded.clip.y >= 59,
  `the page starts below the status bar's room: ${padded.clip.y.toFixed(0)}px down`);
check(padded.clip.y + padded.clip.h <= padded.view[1] + 1,
  `and still ends on the screen: ${(padded.clip.y + padded.clip.h).toFixed(0)} of ${padded.view[1]}`);
// Centred in the room that is left, not in the room there would have been.
// This is the one that fails if the padding is looked at but not subtracted.
const above = padded.clip.y - 60;
const below = padded.view[1] - (padded.clip.y + padded.clip.h);
check(Math.abs(above - below) < 2,
  `and sits in the middle of what is left, not of what there was (${above.toFixed(0)} above, ${below.toFixed(0)} below)`);
await p.evaluate(() => { document.getElementById("score").style.paddingTop = ""; });
await p.evaluate(() => window.__autopage.setTrim(window.__autopage.trim));
await p.waitForTimeout(500);

// --- A mark stays on the note it was put against --------------------------
//
// The marks are fractions of the whole page, and the whole page is still what
// is drawn — only the window onto it has moved. If that ever stops being true,
// every annotation anybody has ever made slides across their score at once.
await turnTo(1);
await p.waitForTimeout(250);
await p.evaluate(() => window.__autopage.setInking(true));
const ink = await p.evaluate(() => {
  const r = document.getElementById("inkCanvas").getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
await p.mouse.move(ink.x + ink.w * 0.35, ink.y + ink.h * 0.40);
await p.mouse.down();
await p.mouse.move(ink.x + ink.w * 0.60, ink.y + ink.h * 0.45, { steps: 8 });
await p.mouse.up();
await p.waitForTimeout(300);

const where = () => p.evaluate(() => {
  const s = window.__autopage.marks.get(1)?.[0];
  if (!s) return null;
  const xs = s.p.filter((_, i) => i % 2 === 0), ys = s.p.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys)].map((v) => +v.toFixed(4));
});
const withTrim = await where();
check(withTrim && Math.abs(withTrim[0] - 0.35) < 0.02 && Math.abs(withTrim[1] - 0.40) < 0.02,
  `a stroke is recorded where the pen touched the page: ${JSON.stringify(withTrim)}`);

await p.evaluate(() => window.__autopage.setTrim(null));
await p.waitForTimeout(400);
check(JSON.stringify(await where()) === JSON.stringify(withTrim),
  "and putting the border back does not move it");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the border stays off the glass and nothing is cut off");
process.exit(bad ? 1 : 0);
