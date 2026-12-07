// Writing on the score.
//
// Two things make this feature either useful or a liability, and neither of
// them is "can you draw a line".
//
// The first is that the marks have to be *where you put them*. They are stored
// as fractions of the page, so the test that matters is: draw on the iPad, come
// back on a phone, and the mark is still on the same note. A pixel offset that
// only shows up on a different screen is exactly the kind of bug a player
// discovers on a Sunday.
//
// The second is that the pen must not cost anything when it is away. A page
// turn is this app's whole job; an overlay that adds a repaint to every turn
// would have traded the thing it is for against a convenience.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const plain = new URL("../fixtures/menuet-in-g.pdf", import.meta.url).pathname;

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("XNNPACK")) errs.push(m.text());
});

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const open = async (path) => {
  await p.setInputFiles("#fileInput", path);
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
  await p.waitForTimeout(400);
};
/** Pick the pen up: its menu in the corner is the toolbar. */
const pen = async () => {
  if (!(await p.locator("#inkBar").isVisible())) {
    await p.click("#writeTab");
    await p.waitForTimeout(250);
  }
};

/** Where the ink canvas is on screen, so a stroke can be aimed at the page. */
const box = () => p.evaluate(() => {
  const r = document.getElementById("inkCanvas").getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});

/** Drag across the page in fractions of it, which is how the marks are stored. */
const draw = async (points) => {
  const r = await box();
  const at = ([fx, fy]) => [r.x + fx * r.w, r.y + fy * r.h];
  const [x0, y0] = at(points[0]);
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  for (const pt of points.slice(1)) {
    const [x, y] = at(pt);
    await p.mouse.move(x, y, { steps: 6 });
  }
  await p.mouse.up();
  await p.waitForTimeout(60);
};

const strokes = () => p.evaluate(() => window.__autopage.inkPageCount);
const stored = () => p.evaluate(async () => {
  const rec = await window.__autopage.readInkRecord(window.__autopage.state.scoreId);
  if (!rec) return null;
  return Object.fromEntries(Object.entries(rec.pages).map(([n, s]) => [n, s.length]));
});

/** The painted pixels on the ink layer, so "it is on screen" is not taken on trust. */
const painted = () => p.evaluate(() => {
  const c = document.getElementById("inkCanvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 30) n++;
  return n;
});

/** The bounding box of what is painted, in fractions of the canvas. */
const paintedBox = () => p.evaluate(() => {
  const c = document.getElementById("inkCanvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let i = 3, px = 0; i < d.length; i += 4, px++) {
    if (d[i] <= 30) continue;
    const x = px % c.width, y = (px - x) / c.width;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  return { x: x0 / c.width, y: y0 / c.height, w: (x1 - x0) / c.width, h: (y1 - y0) / c.height };
});

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage && window.__autopage.state, { timeout: 20000 });

// --- The quiet screen stays quiet ------------------------------------------
//
// Marking a chart up is a rehearsal job. The tools for it are not allowed to
// be on the screen somebody performs from.
await open(plain);
check(await p.locator("#inkBar").isHidden(), "with a score open and no pen asked for, no toolbar");
check(await p.evaluate(() => !document.body.classList.contains("inking")),
  "and nothing on the page is listening for a pen");
check(await p.locator("#writeTab").isEnabled(),
  "the pen has its own icon in the corner, where a rehearsal reaches for it");

// --- The overlay is the page -----------------------------------------------
//
// This is here because getting it wrong is silent: a stroke still records at
// the right fraction of a canvas that is in the wrong place, so every pixel
// check still passes while the score sits half off the bottom of the screen.
const boxes = await p.evaluate(() => {
  const r = (id) => {
    const b = document.getElementById(id).getBoundingClientRect();
    return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)];
  };
  return {
    stack: r("pageStack"),
    score: r("scoreCanvas"),
    ink: r("inkCanvas"),
    clip: r("pageClip"),
    display: getComputedStyle(document.getElementById("pageStack")).display,
    view: [window.innerWidth, window.innerHeight],
  };
});
check(boxes.display === "grid", `the two canvases share one grid cell (${boxes.display})`);
check(JSON.stringify(boxes.score) === JSON.stringify(boxes.ink),
  `and so land on exactly the same box: ${JSON.stringify(boxes.score)} / ${JSON.stringify(boxes.ink)}`);
// The canvas is deliberately bigger than the window now — the page's printed
// margin hangs off the edges rather than taking up screen. What has to be on
// screen, and centred on it, is the window onto the page.
check(boxes.clip[1] >= 0 && boxes.clip[1] + boxes.clip[3] <= boxes.view[1] + 1,
  `with the page still centred on the screen, not pushed off it: top ${boxes.clip[1]}, bottom ${boxes.clip[1] + boxes.clip[3]} of ${boxes.view[1]}`);
// Waited for and timed, not sampled.
//
// `busy` fades the score to 40% and this took the reading at one instant,
// so it failed whenever that instant fell inside the fade — which it did,
// because the dim was being held until long after the music was readable:
// adoptSet kept it on through the thumbnails and the recent list, work that
// happens behind a score already on the screen.
//
// What matters is that it does not *stay* dimmed. So: wait, with a bound,
// and say how long it took. A sampled assertion tells you it was dim; this
// tells you for how long, which is the thing that was wrong.
const litAt = Date.now();
const lit = await p.waitForFunction(
  () => Number(getComputedStyle(document.getElementById("scoreCanvas")).opacity) === 1,
  null, { timeout: 4000 }).then(() => true).catch(() => false);
check(lit, `the score comes up to full opacity (${Date.now() - litAt}ms after it was readable)`);

// --- Writing ---------------------------------------------------------------
await pen();
check(await p.locator("#inkBar").isVisible(), "asking for it brings up pen, eraser, undo and clear");

// --- A swatch shows the colour it paints -----------------------------------
//
// On a phone with the browser's own dark mode on, the black pen's swatch came
// out rgb(241,242,246) — white — the red one salmon and the blue one sky blue.
// Nothing told the browser the page was already dark, so it inverted the
// lightness of every colour on it, including the one control whose entire job
// is to show a colour. Reading the stylesheet would have found nothing wrong,
// so this reads the pixels.
const swatchPixel = async (hex) => {
  const shot = (await p.locator(`.ink-swatch[data-ink="${hex}"]`).screenshot()).toString("base64");
  return p.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(Math.round(c.width / 2), Math.round(c.height / 2), 1, 1).data;
    return [d[0], d[1], d[2]];
  }, shot);
};
for (const hex of ["#d4303a", "#1f6feb", "#111318"]) {
  const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const got = await swatchPixel(hex);
  check(got.every((v, i) => Math.abs(v - want[i]) <= 6),
    `the ${hex} swatch is actually ${hex} on the screen: rgb(${got.join(",")})`);
}
check(await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme === "dark"),
  "and the page says it is already dark, so no browser inverts it on our behalf");

await draw([[0.3, 0.3], [0.6, 0.32], [0.65, 0.5]]);
check((await strokes()) === 1, `a drag leaves one stroke (${await strokes()})`);
const firstInk = await painted();
check(firstInk > 200, `and it is actually on the screen (${firstInk} pixels)`);

// A tap is a dot. Testers prod the screen once and conclude it is broken.
await draw([[0.2, 0.7]]);
check((await strokes()) === 2, "a tap leaves a dot, not nothing");

// --- Marks belong to the page ----------------------------------------------
await p.keyboard.press("ArrowRight");
await p.waitForTimeout(400);
check((await strokes()) === 0 && (await painted()) === 0,
  "turning the page leaves the marks behind on it");
await draw([[0.4, 0.2], [0.5, 0.6]]);
check((await strokes()) === 1, "page two takes its own");

await p.keyboard.press("ArrowLeft");
await p.waitForTimeout(400);
check((await strokes()) === 2 && (await painted()) > 200,
  "and coming back brings page one's back, drawn");

// --- And to the score ------------------------------------------------------
await p.waitForTimeout(700); // the save is debounced
const onDisk = await stored();
check(JSON.stringify(onDisk) === JSON.stringify({ 1: 2, 2: 1 }),
  `they are stored per page, apart from the PDF: ${JSON.stringify(onDisk)}`);

const before = await paintedBox();
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 30000 });
await p.waitForTimeout(600);
check((await strokes()) === 2, `a reload reopens the score with its marks (${await strokes()})`);
const after = await paintedBox();
const same = before && after &&
  Math.abs(before.x - after.x) < 0.01 && Math.abs(before.y - after.y) < 0.01 &&
  Math.abs(before.w - after.w) < 0.01 && Math.abs(before.h - after.h) < 0.01;
check(same, `and in the same place: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);

// --- The same note on a different screen -----------------------------------
//
// The whole reason the strokes are fractions and not pixels.
await p.setViewportSize({ width: 390, height: 844 });
await p.waitForTimeout(900);
const onPhone = await paintedBox();
const held = onPhone &&
  Math.abs(onPhone.x - after.x) < 0.02 && Math.abs(onPhone.y - after.y) < 0.02 &&
  Math.abs(onPhone.w - after.w) < 0.02;
check(held, `on a phone-shaped screen the mark is on the same part of the page: ${JSON.stringify(onPhone)}`);
await p.setViewportSize({ width: 834, height: 1194 });
await p.waitForTimeout(900);

// --- Taking it back --------------------------------------------------------
await pen();

// Undo is this session's, not all of history. A mark made last week is part of
// the score now, and the button that removes it is called clear.
const reopened = await strokes();
await p.click("#undoInkBtn");
await p.waitForTimeout(150);
check((await strokes()) === reopened,
  `undo does not reach back past a reload (${reopened} still there)`);

await draw([[0.3, 0.55], [0.55, 0.6]]);
check((await strokes()) === reopened + 1, "a new mark");
await p.click("#undoInkBtn");
await p.waitForTimeout(150);
check((await strokes()) === reopened, `undo removes it (${await strokes()})`);

await p.click("#clearInkBtn");
await p.waitForTimeout(150);
check((await strokes()) === 0 && (await painted()) === 0, "clear empties the page");
await p.click("#undoInkBtn");
await p.waitForTimeout(150);
check((await strokes()) === reopened, `and clear itself can be undone (${await strokes()})`);

// --- The eraser ------------------------------------------------------------
//
// Whole strokes, not pixels: a half-rubbed-out line is a mess you cannot undo.
await p.click("#penBtn");
await draw([[0.25, 0.8], [0.75, 0.8]]);
const beforeErase = await strokes();
await p.click("#eraseBtn");
await p.waitForTimeout(100);
check(await p.evaluate(() => window.__autopage.inkTool === "erase"), "the eraser can be picked up");
await draw([[0.5, 0.8]]);
check((await strokes()) === beforeErase - 1,
  `touching a line takes the whole line (${beforeErase} -> ${await strokes()})`);
await draw([[0.05, 0.05]]);
check((await strokes()) === beforeErase - 1, "and rubbing empty paper takes nothing");

// Picking a colour is a decision to write, not to keep erasing in red.
await p.click('.ink-swatch[data-ink="#1f6feb"]');
await p.waitForTimeout(100);
check(await p.evaluate(() => window.__autopage.inkTool === "pen" &&
  window.__autopage.inkColour === "#1f6feb"), "choosing a colour puts the pen back in your hand");

// --- A palm is not a pen ---------------------------------------------------
//
// An Apple Pencil user rests a hand on the stand. Once a stylus has been seen,
// fingers stop drawing — and someone with no stylus is never affected.
await p.click("#penBtn");
const beforePalm = await strokes();
await p.evaluate(() => window.__autopage.sawPen());
const r = await box();
await p.evaluate(({ x, y }) => {
  const c = document.getElementById("inkCanvas");
  const ev = (type, px, py) => c.dispatchEvent(new PointerEvent(type, {
    pointerType: "touch", pointerId: 7, clientX: px, clientY: py, bubbles: true, cancelable: true,
  }));
  ev("pointerdown", x, y);
  ev("pointermove", x + 60, y + 40);
  ev("pointerup", x + 60, y + 40);
}, { x: r.x + r.w * 0.4, y: r.y + r.h * 0.4 });
await p.waitForTimeout(100);
check((await strokes()) === beforePalm, "after a stylus has been used, a hand on the page draws nothing");

await p.evaluate(({ x, y }) => {
  const c = document.getElementById("inkCanvas");
  const ev = (type, px, py) => c.dispatchEvent(new PointerEvent(type, {
    pointerType: "pen", pointerId: 8, clientX: px, clientY: py, bubbles: true, cancelable: true,
  }));
  ev("pointerdown", x, y);
  ev("pointermove", x + 60, y + 40);
  ev("pointerup", x + 60, y + 40);
}, { x: r.x + r.w * 0.4, y: r.y + r.h * 0.4 });
await p.waitForTimeout(100);
check((await strokes()) === beforePalm + 1, "the pen still writes");

// --- The page does not move under the pen ----------------------------------
//
// Leaning over a chart to write on it is the same movement as the tilt that
// turns a page. The hands-free turn waits; the arrows do not.
const turnBy = (how) => p.evaluate((mode) => {
  const a = window.__autopage;
  a.setMode(mode);
  const from = a.state.page;
  // A held gesture, well past every gate, fed straight at the decision.
  for (let i = 0; i < 40; i++) a.processFrame(null, null, 1e6 + i * 40);
  return { from, to: a.state.page };
}, how);

check(await p.evaluate(() => window.__autopage.inking), "while writing");
const duringInk = await turnBy("tilt");
check(duringInk.from === duringInk.to,
  `a gesture does not turn the page under the pen (${duringInk.from} -> ${duringInk.to})`);
const overArrow = await p.evaluate(() => {
  const n = document.getElementById("nextBtn").getBoundingClientRect();
  const e = document.elementFromPoint(n.left + n.width / 2, n.top + n.height / 2);
  return e ? e.id || e.className : "none";
});
check(overArrow === "nextBtn",
  `the forward arrow is not hiding behind the Setup gear while writing (${overArrow} is on top)`);
const pageBefore = await p.evaluate(() => window.__autopage.state.page);
await p.click("#nextBtn");
await p.waitForTimeout(350);
check((await p.evaluate(() => window.__autopage.state.page)) === pageBefore + 1,
  "but the arrow still turns it");

await p.evaluate(() => window.__autopage.setInking(false));
await p.waitForTimeout(150);
check(await p.locator("#inkBar").isHidden(), "putting the pen down clears the screen again");

// --- And the turn is still a blit ------------------------------------------
const turnTime = async () => {
  await p.evaluate(() => { window.__autopage.state.page = 1; });
  await p.keyboard.press("ArrowRight");
  await p.waitForTimeout(700); // let the neighbour pre-render settle
  return p.evaluate(async () => {
    const t0 = performance.now();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t0;
  });
};
const marked = await turnTime();
await p.evaluate(() => window.__autopage.clearInkPage());
await p.waitForTimeout(200);
const bare = await turnTime();
console.log(`      turn: ${bare.toFixed(0)}ms clean, ${marked.toFixed(0)}ms with marks on the page`);
check(marked < 120, `a turn onto a marked-up page is still a blit (${marked.toFixed(0)}ms)`);

// --- The toolbar fits the screen it is on ----------------------------------
//
// It ran off the edge of a phone and the last swatch was simply cut off. A
// colour you cannot see is a colour you do not have, and nothing else in the
// app would have noticed.
// Both tools, because they bring different rows of colours with them and the
// bar is only as wide as whichever is up.
for (const w of [360, 390, 834]) {
  await p.setViewportSize({ width: w, height: 800 });
  await p.evaluate(() => window.__autopage.setInking(true));
  await p.waitForTimeout(250);
 for (const tool of ["#penBtn", "#hiliteBtn"]) {
  await p.click(tool);
  await p.waitForTimeout(150);
  const fit = await p.evaluate(() => {
    const bar = document.getElementById("inkBar");
    const r = bar.getBoundingClientRect();
    // Only what is on screen. The row of colours for the tool that is not in
    // hand is hidden, and a hidden box sits at 0,0 with no size.
    const out = [...bar.children].filter((k) => {
      const q = k.getBoundingClientRect();
      if (!q.width && !q.height) return false;
      return q.left < r.left - 0.5 || q.right > r.right + 0.5;
    });
    return {
      onScreen: r.left >= 0 && r.right <= window.innerWidth,
      clipped: out.map((k) => k.id || k.className),
    };
  });
  check(fit.onScreen && !fit.clipped.length,
    `at ${w}px every tool is on the screen with ${tool.slice(1)} in hand${fit.clipped.length ? ` (cut off: ${fit.clipped})` : ""}`);

  // A squashed swatch is the warning that flex has started compressing the
  // row instead of wrapping it, and the words go with it: at 390px the
  // colours were ovals and "save" was jammed against "done".
  const round = await p.evaluate(() =>
    [...document.querySelectorAll(".ink-swatch")].map((s) => {
      const r = s.getBoundingClientRect();
      return Math.abs(r.width - r.height) < 1.5;
    })
  );
  check(round.every(Boolean), `and the colours are still circles at ${w}px`);
 }
 await p.click("#penBtn");
 await p.waitForTimeout(150);

  // The toast and the toolbar both live at the top centre, so a message
  // about the copy sat on top of the button that had just been pressed to
  // make it.
  const clear = await p.evaluate(() => {
    const t = document.getElementById("toast");
    const wasHidden = t.hidden;
    const wasText = t.textContent;
    t.hidden = false;
    t.textContent = "Saving a long enough score name marked.pdf…";
    const bar = document.getElementById("inkBar").getBoundingClientRect();
    const toast = t.getBoundingClientRect();
    const over = !(toast.bottom <= bar.top || toast.top >= bar.bottom ||
                   toast.right <= bar.left || toast.left >= bar.right);
    t.hidden = wasHidden;
    t.textContent = wasText;
    return { over, barBottom: Math.round(bar.bottom), toastTop: Math.round(toast.top) };
  });
  check(!clear.over,
    `and a message does not cover the toolbar at ${w}px (bar ends ${clear.barBottom}, message starts ${clear.toastTop})`);
}
await p.setViewportSize({ width: 834, height: 1194 });
await p.waitForTimeout(600);

// Every colour has to be visible against the toolbar it sits on — the black
// pen on a near-black bar was there, selectable, and completely invisible.
const swatches = await p.evaluate(() => {
  const bar = getComputedStyle(document.getElementById("inkBar")).backgroundColor;
  return [...document.querySelectorAll(".ink-swatch")].map((s) => {
    const cs = getComputedStyle(s);
    const n = (v) => (v.match(/\d+/g) || []).slice(0, 3).map(Number);
    const [br, bg, bb] = n(bar);
    const [sr, sg, sb] = n(cs.backgroundColor);
    const near = Math.abs(br - sr) + Math.abs(bg - sg) + Math.abs(bb - sb) < 60;
    const ringed = cs.borderTopColor !== "rgba(0, 0, 0, 0)" && parseFloat(cs.borderTopWidth) > 0;
    return { ink: s.dataset.ink ?? s.dataset.hi, tellable: !near || ringed };
  });
});
check(swatches.every((s) => s.tellable),
  `each colour can be told apart from the bar it is on (${swatches.map((s) => s.ink).join(" ")})`);

// The arrows sit on white paper while writing, so they cannot be white.
const arrow = await p.evaluate(() => {
  const s = getComputedStyle(document.getElementById("nextBtn"));
  return { bg: s.backgroundColor, fg: s.color };
});
const dark = /rgba?\((\d+), (\d+), (\d+)/.exec(arrow.bg);
check(Boolean(dark) && Number(dark[1]) + Number(dark[2]) + Number(dark[3]) < 200,
  `and the page arrows are dark enough to see on a white score (${arrow.bg})`);

// --- Removing a score, and changing your mind ------------------------------
//
// "Remove" is offered back for eight seconds. An undo that returns the score
// without the writing on it is a quiet way to lose work.
await p.evaluate(() => window.__autopage.setInking(true));
await draw([[0.3, 0.4], [0.7, 0.45]]);
await p.waitForTimeout(700);
const id = await p.evaluate(() => window.__autopage.state.scoreId);
check(Boolean(await p.evaluate((s) => window.__autopage.readInkRecord(s), id)), "a marked score has a marks record");
await p.evaluate(() => window.__autopage.setInking(false));

await p.evaluate((s) => window.__autopage.removeStored(s), id);
await p.waitForTimeout(300);
check((await p.evaluate((s) => window.__autopage.readInkRecord(s), id)) === undefined ||
  (await p.evaluate((s) => window.__autopage.readInkRecord(s), id)) === null,
  "removing the score takes its marks with it");
await p.evaluate(() => window.__autopage.undoRemove());
await p.waitForTimeout(300);
check(Boolean(await p.evaluate((s) => window.__autopage.readInkRecord(s), id)),
  "and taking the removal back brings the writing back too");

// --- A phone, with nothing but fingers -------------------------------------
//
// Palm rejection switches touch off once a stylus has been used, which is
// right on an iPad and would be a catastrophe on a phone, where a finger is
// the only thing anyone has. Everything above drew with a mouse, so this is
// the case that was never actually exercised: a touchscreen that has never
// seen a pen.
{
  const phone = await b.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  });
  const q = await phone.newPage();
  const boom = [];
  q.on("pageerror", (e) => boom.push(e.message));
  await q.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await q.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
  await q.setInputFiles("#fileInput", plain);
  await q.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
  await q.waitForTimeout(500);
  await q.evaluate(() => window.__autopage.setInking(true));
  await q.waitForTimeout(250);

  check(await q.evaluate(() => window.__autopage.penSeen) === false,
    "a phone has seen no stylus");

  const r = await q.evaluate(() => {
    const z = document.getElementById("inkCanvas").getBoundingClientRect();
    return { x: z.left, y: z.top, w: z.width, h: z.height };
  });
  const at = (fx, fy) => ({ x: Math.round(r.x + fx * r.w), y: Math.round(r.y + fy * r.h) });
  await q.evaluate(({ a, m, z }) => {
    const c = document.getElementById("inkCanvas");
    const ev = (type, pt) => c.dispatchEvent(new PointerEvent(type, {
      pointerType: "touch", pointerId: 3, isPrimary: true,
      clientX: pt.x, clientY: pt.y, bubbles: true, cancelable: true,
    }));
    ev("pointerdown", a); ev("pointermove", m); ev("pointermove", z); ev("pointerup", z);
  }, { a: at(0.2, 0.3), m: at(0.5, 0.36), z: at(0.78, 0.31) });
  await q.waitForTimeout(200);

  const drew = await q.evaluate(() => window.__autopage.inkPageCount);
  const painted = await q.evaluate(() => {
    const c = document.getElementById("inkCanvas");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 30) n++;
    return n;
  });
  check(drew === 1 && painted > 200,
    `so a finger writes on it (${drew} stroke, ${painted} pixels)`);

  // Without this the drag scrolls and pinches the page instead of drawing.
  check(await q.evaluate(() =>
    getComputedStyle(document.getElementById("inkCanvas")).touchAction) === "none",
    "and the page does not scroll out from under the finger");

  check(boom.length === 0, `nothing thrown on the phone${boom.length ? `: ${boom[0]}` : ""}`);
  await phone.close();
}

// --- Which of the three is in hand ---------------------------------------
//
// Reported: "현재 형광펜인지 그냥 펜인지 지우개가 선택됐는지 구분이 안됨".
// The chosen tool was marked with a 16% white tint on a near-black bar —
// the same mistake the colour swatches once had, where a faint ring was all
// you could see and read as an empty circle rather than as a choice.
//
// The eraser is the worst of the three, because choosing it changes nothing
// else: the colour row deliberately stays as it was so that putting the
// eraser down does not also change what the pen is. So the button is the
// only thing that can say so, and it has to say it loudly.
//
// Checked as contrast rather than as a colour, because a colour is a thing
// a redesign is allowed to change and "you can see which one" is not.
{
  const page = await (await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ["camera"] })).newPage();
  await page.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await page.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
  await page.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
  await page.evaluate(() => document.getElementById("writeTab")?.click());
  await page.waitForSelector("#inkBar", { state: "visible", timeout: 10000 }).catch(() => {});

  const lum = (css) => {
    const n = (css.match(/[\d.]+/g) ?? []).map(Number);
    if (n.length < 3) return null;
    const a = n.length > 3 ? n[3] : 1;
    // Over the bar it sits on, which is nearly black: a translucent wash
    // scores as what it actually looks like, not as the colour it names.
    return (0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2]) / 255 * a;
  };

  for (const [name, id] of [["pen", "penBtn"], ["highlighter", "hiliteBtn"], ["eraser", "eraseBtn"]]) {
    await page.evaluate((i) => document.getElementById(i)?.click(), id);
    await page.waitForTimeout(120);
    const seen = await page.evaluate(() =>
      ["penBtn", "hiliteBtn", "eraseBtn"].map((i) => {
        const e = document.getElementById(i);
        const s = getComputedStyle(e);
        return { id: i, on: e.classList.contains("is-on"),
                 pressed: e.getAttribute("aria-pressed"),
                 bg: s.backgroundColor };
      }));
    const chosen = seen.filter((r) => r.on);
    check(chosen.length === 1 && chosen[0].id === id,
      `tapping ${name} marks exactly one tool: ${chosen.map((r) => r.id).join(", ") || "none"}`);
    check(chosen[0]?.pressed === "true" && seen.filter((r) => r.pressed === "true").length === 1,
      `and says so to a screen reader: ${seen.map((r) => r.pressed).join(",")}`);

    const mine = lum(chosen[0]?.bg ?? "");
    const others = seen.filter((r) => !r.on).map((r) => lum(r.bg));
    const gap = Math.min(...others.map((o) => Math.abs(mine - o)));
    // 0.16 of white over black was what nobody could see. Half the range is
    // the difference between a wash and a filled button.
    check(gap > 0.5,
      `and stands out from the other two rather than being tinted: gap ${gap.toFixed(2)} (${chosen[0]?.bg})`);
  }
  await page.close();
}

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the marks are where you put them, and the pen costs nothing when it is away");
process.exit(bad || errs.length ? 1 : 0);
