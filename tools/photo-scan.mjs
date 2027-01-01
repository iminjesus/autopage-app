// Photographing a page, from the tap to the score.
//
// The arithmetic is checked in `photo-page.mjs`, without a browser and in
// detail. What is left is everything that can only go wrong with a canvas and
// a pointer in front of it, and the failures there are the quiet ones:
//
//   - a handle that moves the corner next to the one being held, so the page
//     is straightened from a shape nobody put on screen;
//   - a photograph queued behind another and silently dropped;
//   - a PDF that is built and then never opened, leaving the card up and the
//     evening's work apparently gone;
//   - a card that stays open over the score it just made.
//
// None of those report anything. Each one is below.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 820, height: 1100 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
// Opening the card goes straight to the picker, by design. Headless there is
// nobody to pick, so the chooser is cancelled and the card falls back to its
// "Add a photo" button — which is the same thing that happens on a device
// that refuses the camera, and is worth having under test too.
// What the next chooser should hand over — normally nothing, which is what a
// device does when somebody backs out of the camera.
let nextFiles = null;
p.on("filechooser", async (fc) => {
  const files = nextFiles;
  nextFiles = null;
  try { await fc.setFiles(files ?? []); } catch (err) {}
});

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);
const near = (a, c, tol) => Math.abs(a - c) <= tol;

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });

// A photograph, made in the page: a bright quadrilateral of paper on a dark
// table, with staff lines across it. `corners` are fractions of the frame.
const PHOTO = `(corners, lines) => {
  const c = document.createElement("canvas");
  c.width = 900; c.height = 1200;
  const x = c.getContext("2d");
  x.fillStyle = "#1c1d20";
  x.fillRect(0, 0, c.width, c.height);
  const pts = corners.map((q) => ({ x: q.x * c.width, y: q.y * c.height }));
  x.save();
  x.beginPath();
  x.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < 4; i++) x.lineTo(pts[i].x, pts[i].y);
  x.closePath();
  x.clip();
  x.fillStyle = "#f3f1ed";
  x.fill();
  if (lines) {
    x.strokeStyle = "#16181c";
    x.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const y = pts[0].y + (pts[3].y - pts[0].y) * (0.3 + i * 0.05);
      x.beginPath();
      x.moveTo(pts[0].x + 30, y);
      x.lineTo(pts[1].x - 30, y);
      x.stroke();
    }
  }
  x.restore();
  return c.toDataURL("image/jpeg", 0.92);
}`;

const feed = async (corners, { lines = true, name = "page.jpg" } = {}) =>
  p.evaluate(
    async ([src, corners, lines, name]) => {
      const url = new Function("return " + src)()(corners, lines);
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], name, { type: "image/jpeg" });
      await window.__autopage.scanPick([file]);
    },
    [PHOTO, corners, lines, name]
  );

const corners = () => A(() => window.__autopage.scanCorners);

/**
 * Open the card the way a person does: hand a photograph to the one way in.
 *
 * There is no separate "photograph a score" button any more. Open takes
 * pictures as well as PDFs — the phone was already offering its camera there —
 * and what comes back decides which half of the app it belongs to. So this is
 * also the test of that routing, every time it is called.
 *
 * `nextFiles` is what the chooser hands over, as it is everywhere else here.
 */
const openCardByTap = async () => {
  const input = (await p.isVisible("#fileInput")) ? "#fileInput" : "#swapFileInput";
  if (input === "#swapFileInput" && !(await p.isVisible("#swapFileInput"))) {
    await p.click("#setupToggle");
    await p.click("#scoreTab");
  }
  await p.setInputFiles(input, nextFiles ?? []);
  nextFiles = null;
  await p.waitForSelector("#scanCard", { state: "visible", timeout: 8000 });
};

/** A photograph of a page, as the bytes a file chooser would hand over. */
const shot = async (corners, lines = true) => {
  const url = await p.evaluate(
    ([src, corners, lines]) => new Function("return " + src)()(corners, lines),
    [PHOTO, corners, lines]
  );
  return { name: "stand.jpg", mimeType: "image/jpeg", buffer: Buffer.from(url.split(",")[1], "base64") };
};

const dragTo = async (i, to) => {
  const box = await A(() => {
    const r = document.getElementById("scanCanvas").getBoundingClientRect();
    return { left: r.left, top: r.top, w: r.width, h: r.height };
  });
  const was = (await corners())[i];
  await p.mouse.move(box.left + was.x * box.w, box.top + was.y * box.h);
  await p.mouse.down();
  await p.mouse.move(box.left + to.x * box.w, box.top + to.y * box.h, { steps: 8 });
  await p.mouse.up();
};

// --- the one way in -------------------------------------------------------

// Open takes photographs as well as PDFs, because on Android it was putting up
// "Choose an action: Camera, Camera, Files" by itself — the phone offered the
// camera whether this app had a button for it or not. Which app was chosen is
// not something a page can see; what came back is, and that is enough.
{
  const accepts = await A(() => document.getElementById("fileInput")?.accept ?? "");
  check(accepts.includes("image/"), `the one way in takes pictures too: "${accepts}"`);
  check(accepts.includes("pdf"), "and still takes PDFs");
  check((await p.locator("#startScanBtn").count()) === 0,
    "with no second button for a choice the phone is making anyway");
}
{
  const url = await p.evaluate(
    ([src]) => new Function("return " + src)()(
      [{ x: 0.12, y: 0.1 }, { x: 0.9, y: 0.14 }, { x: 0.86, y: 0.9 }, { x: 0.08, y: 0.88 }], true),
    [PHOTO]
  );
  await p.setInputFiles("#fileInput", {
    name: "stand.jpg", mimeType: "image/jpeg",
    buffer: Buffer.from(url.split(",")[1], "base64"),
  });
  await p.waitForSelector("#scanCard", { state: "visible", timeout: 10000 });
  check(await A(() => window.__autopage.scanOpen),
    "a photograph handed to Open goes to the page-straightening");
  await p.waitForFunction(() => !!window.__autopage.scanShot, { timeout: 15000 });
  check((await A(() => window.__autopage.scanWhat)).includes("Found the page"),
    "and is searched for a page straight away, with nothing else pressed");
  check(await p.isVisible("#scanAddWrap"), "with a way to add another");
  await A(() => window.__autopage.closeScan());
}
{
  // And a PDF through the same input still just opens.
  await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
  await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });
  check(!(await A(() => window.__autopage.scanOpen)),
    "a PDF through the same input opens as a score, with no card in the way");
}

await A(() => window.__autopage.openScan({ pick: false }));
await p.waitForSelector("#scanCard", { state: "visible", timeout: 5000 });
check(!(await p.isVisible("#scanKeep")), "and no 'Use this page' before there is a page");

// --- a page on a table ---------------------------------------------------

const TILTED = [
  { x: 0.14, y: 0.08 }, { x: 0.88, y: 0.15 },
  { x: 0.81, y: 0.93 }, { x: 0.08, y: 0.86 },
];
await feed(TILTED);
await p.waitForFunction(() => !!window.__autopage.scanShot, { timeout: 15000 });

check((await A(() => window.__autopage.scanWhat)).includes("Found the page"),
  `a page on a dark table is found: "${await A(() => window.__autopage.scanWhat)}"`);
{
  const got = await corners();
  let worst = 0;
  for (let i = 0; i < 4; i++) {
    worst = Math.max(worst, Math.abs(got[i].x - TILTED[i].x), Math.abs(got[i].y - TILTED[i].y));
  }
  check(worst < 0.02, `and the handles land on its corners: worst ${(worst * 100).toFixed(1)}% of the frame`);
}
{
  const shot = await A(() => window.__autopage.scanShot);
  check(shot.width === 900 && shot.height === 1200,
    `a photograph this size is worked at its own size: ${shot.width}x${shot.height}`);
}

// --- a thumb on a handle -------------------------------------------------

{
  const was = await corners();
  await dragTo(0, { x: 0.3, y: 0.3 });
  const now = await corners();
  check(near(now[0].x, 0.3, 0.02) && near(now[0].y, 0.3, 0.02),
    `the held corner goes where the thumb went: ${now[0].x.toFixed(3)}, ${now[0].y.toFixed(3)}`);
  const others = [1, 2, 3].every((i) =>
    near(now[i].x, was[i].x, 1e-6) && near(now[i].y, was[i].y, 1e-6));
  check(others, "and the other three do not move with it");
  await dragTo(0, TILTED[0]);
  check(near((await corners())[0].x, TILTED[0].x, 0.02), "and it can be put back");
}
{
  // A tap in the middle of the page is not a corner, and must not drag the
  // nearest one across the score.
  const was = await corners();
  const box = await A(() => {
    const r = document.getElementById("scanCanvas").getBoundingClientRect();
    return { left: r.left, top: r.top, w: r.width, h: r.height };
  });
  await p.mouse.move(box.left + 0.5 * box.w, box.top + 0.5 * box.h);
  await p.mouse.down();
  await p.mouse.move(box.left + 0.6 * box.w, box.top + 0.55 * box.h, { steps: 4 });
  await p.mouse.up();
  const now = await corners();
  check(now.every((c, i) => near(c.x, was[i].x, 1e-6) && near(c.y, was[i].y, 1e-6)),
    "a drag that started on no handle moves nothing");
}

// --- keeping it ----------------------------------------------------------

await p.click("#scanKeep");
await p.waitForFunction(() => window.__autopage.scanKept.length === 1 && !window.__autopage.scanBusy,
  { timeout: 30000 });
{
  const [page] = await A(() => window.__autopage.scanKept);
  check(page.bytes > 2000, `the page comes out as a real JPEG: ${(page.bytes / 1024).toFixed(0)} KB`);
  check(page.height > page.width, `and portrait, as the paper was: ${page.width}x${page.height}`);
  check(page.height <= 2000, `at no more than the cap: ${page.height}`);
}
{
  // A page can be perfectly straightened and still be no use for moving
  // the music. The photograph this suite makes is 900 by 1200, so a page
  // pulled out of the middle of it is around 700 across — about six
  // picture pixels to a stave space, which is where a stem stops being
  // wide enough to measure. The card says so while the person still has
  // the paper in front of them, which is the only moment it helps.
  const [page] = await A(() => window.__autopage.scanKept);
  check(page.coarse === true,
    `a page this small is marked as too coarse to transpose: ${page.width}x${page.height}`);
  const hint = await A(() => window.__autopage.scanHint);
  check(hint.includes("too coarse to transpose"),
    `and the card says so rather than only offering the PDF: "${hint}"`);
  check(hint.includes(`${page.width} by ${page.height}`),
    `naming the size it came out at: "${hint}"`);
  check(/chat app/.test(hint),
    `and the usual cause, which is not the camera: "${hint}"`);
}
check(await p.isVisible("#scanPages"), "and it appears in the strip");
check((await p.locator(".scan-chip").count()) === 1, "as one chip");
check(!(await p.isVisible("#scanStage")), "the photograph is put away once it is a page");
check(await p.isVisible("#scanMake"), "and the PDF can now be made");

// --- a second page, and one queued behind it -----------------------------

await feed([{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]);
await p.waitForFunction(() => !!window.__autopage.scanShot, { timeout: 15000 });
await feed([{ x: 0.12, y: 0.12 }, { x: 0.88, y: 0.1 }, { x: 0.9, y: 0.88 }, { x: 0.1, y: 0.9 }]);
check(await A(() => window.__autopage.scanQueued) === 1,
  "a photograph picked while one is on screen waits its turn rather than replacing it");
check((await A(() => window.__autopage.scanHint)).includes("1 more waiting"),
  `and says so: "${await A(() => window.__autopage.scanHint)}"`);

await p.click("#scanKeep");
await p.waitForFunction(() => window.__autopage.scanKept.length === 2 && !!window.__autopage.scanShot,
  { timeout: 30000 });
check(await A(() => window.__autopage.scanQueued) === 0, "keeping one brings the waiting one up");
await p.click("#scanKeep");
await p.waitForFunction(() => window.__autopage.scanKept.length === 3 && !window.__autopage.scanBusy,
  { timeout: 30000 });
check((await p.locator(".scan-chip").count()) === 3, "three photographs make three pages");

// --- dropping one --------------------------------------------------------

await p.locator(".scan-chip .scan-drop").nth(1).click();
check((await A(() => window.__autopage.scanKept)).length === 2, "a page can be dropped from the strip");
check((await p.locator(".scan-num").allTextContents()).join("") === "12",
  "and the rest are renumbered");

// --- cancelling asks -----------------------------------------------------

await p.click("#scanClose");
check(await A(() => window.__autopage.scanOpen), "cancelling with pages in hand does not close straight away");
check((await p.textContent("#scanClose")).includes("Really"),
  `it asks first: "${await p.textContent("#scanClose")}"`);
check((await A(() => window.__autopage.scanHint)).includes("thrown away"),
  "and says what would be lost");

// --- the PDF -------------------------------------------------------------

await p.fill("#scanName", "Be Thou My Vision");
await p.click("#scanMake");
await p.waitForFunction(() => window.__autopage.state.pageCount === 2, { timeout: 40000 });
check(true, "the pages open as an ordinary score");
check(await A(() => window.__autopage.state.pageCount) === 2,
  "with one page per photograph kept");
check(!(await A(() => window.__autopage.scanOpen)), "and the card is not left over the score it made");
{
  const name = await A(() => window.__autopage.state.name || "");
  check(name === "Be Thou My Vision.pdf", `named as it was told: "${name}"`);
}

// --- the picker the card opens by itself --------------------------------

// Opening the card goes straight to the system picker inside the same tap,
// because on iPadOS a picker opened later is a second tap of nothing. From
// here on the card is opened by tapping, and the photograph arrives through
// the chooser, which is the whole path a device takes.
await A(() => window.__autopage.closeScan());
nextFiles = await shot([{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]);
await openCardByTap();
await p.waitForFunction(() => !!window.__autopage.scanShot, { timeout: 20000 });
check(true, "the card's own picker reaches the card, with nothing else pressed");
check((await A(() => window.__autopage.scanWhat)).includes("Found the page"),
  "and what it hands over is searched for a page like any other");

// --- a photograph with no page in it -------------------------------------

// A bare wall. It has a bright half and a dark half, so its brighter half is
// a large, solid, convex quadrilateral that passes every test of shape there
// is. What it has not got is an edge where paper would end.
await p.click("#scanClose");
nextFiles = await p.evaluate(() => {
  const c = document.createElement("canvas");
  c.width = 600; c.height = 800;
  const x = c.getContext("2d");
  const grad = x.createLinearGradient(0, 0, 600, 800);
  grad.addColorStop(0, "#8c8f94");
  grad.addColorStop(1, "#7a7d82");
  x.fillStyle = grad;
  x.fillRect(0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.92);
}).then((url) => ({
  name: "wall.jpg",
  mimeType: "image/jpeg",
  buffer: Buffer.from(url.split(",")[1], "base64"),
}));
await openCardByTap();
await p.waitForFunction(() => !!window.__autopage.scanShot, { timeout: 20000 });
{
  const what = await A(() => window.__autopage.scanWhat);
  check(what.includes("Drag the corners"), `a photograph of a wall is not called a page: "${what}"`);
  check((await A(() => window.__autopage.scanHint)).includes("no edge"),
    `and says what was wrong with it: "${await A(() => window.__autopage.scanHint)}"`);
  const got = await corners();
  check(got[0].x === 0 && got[0].y === 0 && got[2].x === 1 && got[2].y === 1,
    "with the handles on the whole frame rather than somewhere in it");
}

// Straightened by hand, a wall still becomes a page — the refusal is about
// where the handles start, never about refusing to do the work.
await A(() => { window.__autopage.scanCorners = [
  { x: 0.1, y: 0.1 }, { x: 0.9, y: 0.12 }, { x: 0.88, y: 0.9 }, { x: 0.12, y: 0.88 },
]; });
await A(() => window.__autopage.drawScan());
await p.click("#scanKeep");
await p.waitForFunction(() => window.__autopage.scanKept.length === 1 && !window.__autopage.scanBusy,
  { timeout: 30000 });
check(true, "a photograph it would not vouch for is still straightened when told to");

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
