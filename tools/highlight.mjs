// The highlighter.
//
// A highlighter is not a fat pen. Two things make it one rather than the
// other, and both are easy to get wrong in a way that still looks like it
// works in a screenshot:
//
//   - It is see-through. Its whole job is to sit under the notes. A band that
//     covers the bar it marks is worse than no band.
//   - It is one even band. Drawn the way the pen is drawn — a segment at a
//     time as the finger moves — every round cap lays its alpha over the last
//     one's, and the stroke comes out twice as strong down its middle as at
//     its ends. That is the bug this file mostly exists for.
//
// And what is on the glass has to be what comes out of the exported PDF,
// which is a different drawing path in a different library.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

const score = new URL("../fixtures/with-margins.pdf", import.meta.url).pathname;
const YELLOW = "#ffd400";
const ALPHA = 0.38;
/** What yellow at that alpha comes out as on white paper. */
const ON_PAPER = [0, 1, 2].map((i) =>
  Math.round([255, 212, 0][i] * ALPHA + 255 * (1 - ALPHA)));

const b = await chromium.launch({ executablePath, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => { if (m.type() === "error" && !m.text().includes("XNNPACK")) errs.push(m.text()); });

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const box = () => p.evaluate(() => {
  const r = document.getElementById("inkCanvas").getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});

/** Drag across the page in fractions of it, which is how marks are stored. */
const draw = async (points) => {
  const r = await box();
  const at = ([fx, fy]) => [r.x + fx * r.w, r.y + fy * r.h];
  const [x0, y0] = at(points[0]);
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  for (const pt of points.slice(1)) {
    const [x, y] = at(pt);
    await p.mouse.move(x, y, { steps: 10 });
  }
  await p.mouse.up();
  await p.waitForTimeout(250);
};

/** What is actually on the glass — score and ink — sampled along one row. */
const rowAcross = (fy, fx0, fx1) => p.evaluate(([fy, fx0, fx1]) => {
  const c = document.getElementById("inkCanvas");
  const flat = document.createElement("canvas");
  flat.width = c.width;
  flat.height = c.height;
  const g = flat.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, flat.width, flat.height);
  g.drawImage(document.getElementById("scoreCanvas"), 0, 0);
  g.drawImage(c, 0, 0);
  const y = Math.round(fy * flat.height);
  const d = g.getImageData(Math.round(fx0 * flat.width), y,
    Math.max(1, Math.round((fx1 - fx0) * flat.width)), 1).data;
  const out = [];
  for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]);
  return out;
}, [fy, fx0, fx1]);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
await p.setInputFiles("#fileInput", score);
await p.waitForFunction(() => window.__autopage.state.pageCount === 3, { timeout: 30000 });
await p.waitForTimeout(700);

// --- Three colours, and only the ones for the tool in hand ----------------
await p.click("#writeTab");
await p.waitForTimeout(300);
const shown = () => p.evaluate(() =>
  [...document.querySelectorAll(".ink-swatch")]
    .filter((n) => n.offsetParent)
    .map((n) => n.dataset.ink ?? n.dataset.hi));
check(JSON.stringify(await shown()) === JSON.stringify(["#d4303a", "#1f6feb", "#111318"]),
  `with the pen in hand the colours are the pen's: ${JSON.stringify(await shown())}`);

await p.click("#hiliteBtn");
await p.waitForTimeout(250);
check(JSON.stringify(await shown()) === JSON.stringify([YELLOW, "#9ae600", "#ff4fa3"]),
  `and the highlighter's are yellow, green and pink: ${JSON.stringify(await shown())}`);
check((await shown()).length === 3,
  "three at a time, not six — the bar has to stay one row on a phone");

// --- It is see-through ----------------------------------------------------
//
// Drawn straight across a stave. The lines have to still be there afterwards.
// Found rather than assumed: the row of the page with the most ink on it is
// a stave line, and hard-coding a fraction lands in the gap between two.
const STAVE_Y = await p.evaluate(() => {
  const c = document.getElementById("scoreCanvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let best = 0, bestY = 0;
  for (let y = Math.floor(c.height * 0.12); y < Math.floor(c.height * 0.5); y++) {
    let n = 0;
    for (let x = Math.floor(c.width * 0.15); x < Math.floor(c.width * 0.8); x++) {
      if (d[(y * c.width + x) * 4] < 140) n++;
    }
    if (n > best) { best = n; bestY = y; }
  }
  return bestY / c.height;
});
// A stave line is thinner than the band, so a row a little off it is still
// inside the band but on paper — which is where the band's own colour can be
// read. The lines of a stave are 7pt apart on a 800pt page; this is 3.2.
const PAPER_Y = STAVE_Y + 0.004;
console.log(`     drawing across the stave at ${STAVE_Y.toFixed(4)}, reading the band at ${PAPER_Y.toFixed(4)}`);
const dark = (row) => row.filter((c) => c[0] < 140).length;
const before = await rowAcross(STAVE_Y, 0.15, 0.80);
check(dark(before) > 10,
  `there is a stave on this row to begin with (${dark(before)} px of line)`);

await draw([[0.15, STAVE_Y], [0.45, STAVE_Y], [0.80, STAVE_Y]]);
const over = await rowAcross(STAVE_Y, 0.15, 0.80);
const painted = (await rowAcross(PAPER_Y, 0.15, 0.80))
  .filter((c) => c[0] > 200 && c[2] < 200); // the band where it is over paper
check(painted.length > 400, `the band is laid down (${painted.length} px of it across)`);
check(dark(over) >= dark(before) * 0.9,
  `and the stave is still there underneath it (${dark(before)} px of line, ${dark(over)} after)`);

// --- It is one even band, not a chain of overlapping caps ----------------
//
// This is the whole reason the stroke is repainted as one path on every move
// instead of being extended a segment at a time. Drawn the other way the
// middle composites twice and comes out around rgb(255, 222, 97) while the
// ends stay at rgb(255, 238, 158) — a band with a dark stripe down it.
const greens = painted.map((c) => c[1]);
const spread = greens.length ? Math.max(...greens) - Math.min(...greens) : -1;
check(spread >= 0 && spread <= 8, `even all the way along: green varies by ${spread} across the band`);
const mid = painted[Math.floor(painted.length / 2)] ?? [0, 0, 0];
check(mid.every((v, i) => Math.abs(v - ON_PAPER[i]) <= 6),
  `and is the colour yellow at ${ALPHA} comes out on paper: rgb(${mid.join(",")}) against rgb(${ON_PAPER.join(",")})`);

// --- The pen stays on top -------------------------------------------------
//
// A marker goes under the writing on paper and has to here, or highlighting
// a bar you have already circled rubs the circle out.
await p.click("#penBtn");
await p.waitForTimeout(200);
await draw([[0.30, 0.30], [0.60, 0.30]]);
await p.click("#hiliteBtn");
await p.waitForTimeout(200);
await draw([[0.25, 0.30], [0.70, 0.30]]);
const crossed = await rowAcross(0.30, 0.30, 0.60);
const asDrawn = crossed.some((c) =>
  Math.abs(c[0] - 212) <= 14 && Math.abs(c[1] - 48) <= 14 && Math.abs(c[2] - 58) <= 14);
check(asDrawn,
  "a band drawn over a pen line leaves the pen line its own full colour on top");

// --- It is kept as a highlight, and comes back as one ---------------------
const kinds = () => p.evaluate(() =>
  window.__autopage.marks.get(1).map((s) => ({ h: s.h ?? 0, w: +s.w.toFixed(4), c: s.c })));
check(JSON.stringify(await kinds()) ===
  JSON.stringify([{ h: 1, w: 0.022, c: YELLOW }, { h: 0, w: 0.0032, c: "#d4303a" }, { h: 1, w: 0.022, c: YELLOW }]),
  `stored as what they are: ${JSON.stringify(await kinds())}`);

await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage.state.pageCount === 3, { timeout: 30000 });
await p.waitForTimeout(900);
const back = await rowAcross(PAPER_Y, 0.15, 0.80);
const sameAgain = back.filter((c) => c[0] > 200 && c[2] < 200);
check(sameAgain.length > 400 && sameAgain[Math.floor(sameAgain.length / 2)]
  .every((v, i) => Math.abs(v - ON_PAPER[i]) <= 6),
  `and comes back off disk the same colour (${sameAgain.length} px)`);

// --- And it is in the copy you save --------------------------------------
//
// A different library drawing into a different file. pdf-lib takes a line at
// a time like the pen does, so the band goes in as one path there too.
const out = await p.evaluate(async () => {
  const { bytes } = await window.__autopage.markedCopy();
  const u = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
});
// Measured against the original file rendered the same way, so "the stave is
// still there" is a comparison and not a guess about where the stave is.
const readRow = async (b64, fy) => p.evaluate(async ([data, fy]) => {
  const raw = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  const doc = await window.pdfjsLib.getDocument({ data: raw }).promise;
  const pg = await doc.getPage(1);
  const vp = pg.getViewport({ scale: 2 });
  const c = document.createElement("canvas");
  c.width = vp.width; c.height = vp.height;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: g, viewport: vp }).promise;
  const y = Math.round(fy * c.height);
  const d = g.getImageData(Math.round(0.15 * c.width), y, Math.round(0.65 * c.width), 1).data;
  const row = [];
  for (let i = 0; i < d.length; i += 4) row.push([d[i], d[i + 1], d[i + 2]]);
  const pale = row.filter((v) => v[0] > 200 && v[2] < 200);
  const greens = pale.map((v) => v[1]);
  return {
    pale: pale.length,
    dark: row.filter((v) => v[0] < 140).length,
    spread: pale.length ? Math.max(...greens) - Math.min(...greens) : -1,
    mid: pale.length ? pale[Math.floor(pale.length / 2)] : null,
  };
}, [b64, fy]);

const original = await p.evaluate(async () => {
  const bytes = await window.__autopage.readScoreBytes(window.__autopage.state.scoreId);
  const u = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
});
const wasInPdf = await readRow(original, STAVE_Y);
const onStave = await readRow(out, STAVE_Y);
const inPdf = await readRow(out, PAPER_Y);
check(inPdf.pale > 400, `the saved copy has the band in it (${inPdf.pale} px)`);
check(wasInPdf.dark > 10 && onStave.dark >= wasInPdf.dark * 0.9,
  `with the stave still showing through it (${wasInPdf.dark} px of line before, ${onStave.dark} after)`);
check(inPdf.spread >= 0 && inPdf.spread <= 10,
  `and it is one even band there too: green varies by ${inPdf.spread}`);
check(!!inPdf.mid && inPdf.mid.every((v, i) => Math.abs(v - ON_PAPER[i]) <= 10),
  `at the same colour as on the glass: rgb(${inPdf.mid?.join(",")})`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the highlighter is see-through, even, and survives the round trip");
process.exit(bad ? 1 : 0);
