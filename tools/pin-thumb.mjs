// Tapping a pin with a thumb.
//
// Every test of pins used a mouse, and a mouse drifts nothing. On a phone a
// thumb on a 34-pixel disc drifts several pixels inside one tap, and the drag
// threshold was four:
//
//     그런데 아까부터 메모했던거 유투브링크 달았던것이 안열리고 있음
//     ... 아무 일도 안 일어남
//
// A tap that drifted four pixels counted as a drag, the click that followed
// was thrown away, and tapping a pin did nothing at all — notes and recordings
// alike, because both go through that one click. Sixty-odd assertions about
// pins, every one of them with a mouse, and not one of them could see it.
//
// So this file is the same pins under a finger. The numbers it checks are the
// ones that were measured on a phone, not the ones that sounded about right.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
// A phone, with a finger. `hasTouch` is the whole point of the file.
const ctx = await b.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2.6,
  isMobile: true,
  hasTouch: true,
  permissions: ["camera"],
});
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, a) => p.evaluate(fn, a);

const VIDEO = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });

/**
 * One touch, from a point, drifting by `drift` and lifting there.
 *
 * Through CDP rather than `touchscreen.tap`, because a tap sends no move at
 * all and the move is the thing under test.
 */
const thumb = async (at, drift) => {
  const cdp = await ctx.newCDPSession(p);
  const spot = (dx) => [{ x: at.x + dx, y: at.y + dx, radiusX: 12, radiusY: 12 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: spot(0) });
  if (drift) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: spot(drift) });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await p.waitForTimeout(350);
};

const where = async (sel = ".cue") => {
  const box = await p.locator(sel).first().boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const shut = async () => {
  if (await p.isVisible("#linkCard")) await A(() => window.__autopage.closeLinkCard());
  if (await p.isVisible("#noteCard")) await A(() => window.__autopage.closeNote());
};

// --- a note pin, tapped with a thumb --------------------------------------

await A(() => window.__autopage.openLinkCard([0.4, 0.35]));
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
await p.fill("#memoText", "left hand too heavy");
await p.click("#linkToggle");
await p.fill("#linkUrl", VIDEO);
await p.fill("#linkAt", "1:12");
await p.click("#linkSave");
await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
check((await p.locator(".cue").count()) === 1, "a pin to tap");

{
  const slop = await A(() => window.__autopage.dragSlop);
  check(slop.touch >= 10, `a finger is allowed to wander: ${slop.touch}px`);
  check(slop.mouse <= 6, `and a mouse, which does not, is not: ${slop.mouse}px`);
  check(slop.touch > slop.mouse, "the two are not the same number");
}

// This pin carries a note, so what opens is the reading card. Which card it is
// has nothing to do with what is being measured here, which is whether the tap
// landed at all.
for (const drift of [0, 2, 4, 6, 8, 10]) {
  await thumb(await where(), drift);
  const open = await p.isVisible("#noteCard");
  check(open, `a thumb that drifts ${String(drift).padStart(2)}px still opens the pin`);
  if (open) {
    check((await p.textContent("#noteText")) === "left hand too heavy",
      "  and it is the right pin");
  }
  await shut();
}

// --- and a real drag is still a real drag ---------------------------------

{
  const was = await A(() => window.__autopage.state && document.querySelector(".cue").style.left);
  await thumb(await where(), 60);
  check(!(await p.isVisible("#noteCard")) && !(await p.isVisible("#linkCard")),
    "a thumb that really drags does not open the card on the way past");
  const now = await A(() => document.querySelector(".cue").style.left);
  check(now !== was, `and the pin went with it: ${was} -> ${now}`);
}
{
  // Where it lands is where it stays, across a reload.
  const moved = await A(() => document.querySelector(".cue").style.left);
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 30000 });
  await p.waitForFunction(() => document.querySelectorAll(".cue").length === 1, { timeout: 10000 });
  check((await A(() => document.querySelector(".cue").style.left)) === moved,
    "a pin dragged with a thumb is still there next time");
}

// --- a thumb that wanders and comes back is a tap -------------------------

{
  // A thumb rolls off a small target and back onto it inside one tap. Judged
  // on the furthest it strayed, that is a drag and the tap is lost again —
  // the same bug by a slower route.
  const at = await where();
  const cdp = await ctx.newCDPSession(p);
  const spot = (dx, dy) => [{ x: at.x + dx, y: at.y + dy, radiusX: 12, radiusY: 12 }];
  const was = await A(() => document.querySelector(".cue").style.left);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: spot(0, 0) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: spot(18, 4) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: spot(2, 1) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await p.waitForTimeout(350);

  check(await p.isVisible("#noteCard"),
    "a thumb that strays and comes back still opens the pin");
  await shut();
  check((await A(() => document.querySelector(".cue").style.left)) === was,
    `and the pin is put back where it was: ${was}`);
}

// --- a bare recording pin, same finger ------------------------------------

{
  await A(() => window.__autopage.openLinkCard([0.25, 0.8]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  if (await p.isVisible("#linkToggle")) await p.click("#linkToggle");
  await p.fill("#linkAt", "0:30");
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });

  await A(() => {
    window.__left = [];
    window.open = (u) => { window.__left.push(String(u)); return { opener: null, closed: false }; };
  });
  const plain = await p.locator(".cue:not(.is-note)").first().boundingBox();
  await thumb({ x: plain.x + plain.width / 2, y: plain.y + plain.height / 2 }, 6);
  const went = await A(() => window.__left ?? []);
  check(went.length === 1 && went[0].includes("t=30"),
    `a recording pin tapped with a drifting thumb still plays: ${JSON.stringify(went)}`);
}

// --- pins in the margins, which is where pins go --------------------------

// The page-turn columns are 15% of the width each with a 64px floor, so on a
// 412px phone they cover 31% of the music, full height, and `.nav` is
// `z-index: 1` against a pin layer of `auto`. Every pin in either margin was
// covered: not tappable, not draggable, and a tap turned the page instead.
//
// A pin on sheet music usually goes at the start or the end of a system, which
// is exactly where those columns are. Three releases went out guessing at this
// while every test put its pins in the middle of the page.
{
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 30000 });
  for (const cue of [...Array(12).keys()]) {
    const gone = await A(() => {
      const pin = document.querySelector(".cue .scan-drop") ? null : null;
      return pin;
    });
    if (gone === null) break;
  }

  const edges = [0.04, 0.12, 0.88, 0.96];
  for (const [i, x] of edges.entries()) {
    await A((spot) => window.__autopage.openLinkCard(spot), [x, 0.22 + i * 0.12]);
    await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
    await p.fill("#memoText", `margin ${Math.round(x * 100)}`);
    await p.click("#linkSave");
    await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
  }

  const report = await A(() => window.__autopage.pinReport());
  check(!report.includes("COVERED"),
    `no pin is covered by anything, margins included:\n${report}`);

  // And each one really answers a thumb, which is the thing that was reported.
  const spots = await A(() => [...document.querySelectorAll(".cue")]
    .filter((c) => (c.getAttribute("aria-label") ?? "").includes("margin"))
    .map((c) => {
      const r = c.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2,
               label: c.getAttribute("aria-label") };
    }));
  check(spots.length === edges.length, `four pins in the margins: ${spots.length}`);

  for (const spot of spots) {
    const was = await A(() => window.__autopage.state.page);
    await thumb(spot, 5);
    const open = await p.isVisible("#noteCard");
    check(open, `a pin at ${Math.round(spot.x)}px opens under a thumb`);
    check((await A(() => window.__autopage.state.page)) === was,
      "  and the page does not turn instead");
    await shut();
  }
}

// --- but the columns still turn the page where there is no pin -------------

{
  const was = await A(() => window.__autopage.state.page);
  const nav = await p.locator("#nextBtn").boundingBox();
  // Through `touchscreen.tap` rather than the raw sequence above: a turn
  // column is an ordinary button and answers a click, and raw touch events
  // dispatched by hand do not always get one synthesised. The pins do not
  // care, because they act on `pointerup` — which is the difference this
  // assertion is sitting next to and the reason it is worth having.
  // Near the top of the column: clear of the four pins placed below, and clear
  // of the dock, which covers the bottom of both columns and always has.
  await p.touchscreen.tap(nav.x + nav.width / 2, nav.y + 100);
  await p.waitForTimeout(400);
  check((await A(() => window.__autopage.state.page)) === was + 1,
    `the turn column still turns the page where no pin is on it: ${was} -> ${await A(() => window.__autopage.state.page)}`);
}

// --- small to look at, large to hit ---------------------------------------

// The disc was made smaller and see-through so it stops covering the bar it is
// about. What a thumb aims at was not made smaller — it was made bigger. Four
// releases went on pins that did not answer a tap, and quietening the mark must
// not go anywhere near that.
{
  // The turn column test above left us on page two, where no pin is.
  await p.click("#prevBtn");
  await p.waitForFunction(() => document.querySelectorAll(".cue").length > 0, { timeout: 10000 });

  const look = await A(() => {
    const pin = document.querySelector(".cue");
    const made = getComputedStyle(pin);
    const reach = getComputedStyle(pin, "::before");
    const alpha = (css) => {
      const m = /rgba?\(([^)]*)\)/.exec(css);
      if (!m) return 1;
      const parts = m[1].split(",").map((v) => parseFloat(v));
      return parts.length > 3 ? parts[3] : 1;
    };
    return {
      disc: pin.getBoundingClientRect().width,
      alpha: alpha(made.backgroundColor),
      inset: parseFloat(reach.insetBlockStart ?? reach.top ?? "0"),
    };
  });
  check(look.disc <= 28, `the disc is smaller than it was: ${look.disc}px against 34`);
  check(look.disc >= 22, `and still big enough to read a glyph in: ${look.disc}px`);
  check(look.alpha < 0.8, `it is see-through, so the staff shows through it: alpha ${look.alpha}`);
  check(look.alpha > 0.4, `but still reads as a mark on the page: alpha ${look.alpha}`);
  check(look.inset < 0, `and it reaches past its own edge: inset ${look.inset}px`);
  check(look.disc - look.inset * 2 >= 40,
    `so what answers a finger is bigger than the disc ever was: ${look.disc - look.inset * 2}px`);
}
{
  // The measurement that matters: a thumb landing outside the disc but inside
  // the reach. Eighteen pixels from the centre is well clear of a 26px disc.
  const pins = await A(() => [...document.querySelectorAll(".cue")]
    .filter((c) => (c.getAttribute("aria-label") ?? "").includes("margin"))
    .map((c) => {
      const r = c.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
    }));
  const one = pins[0];
  check(one && 18 > one.r, `eighteen pixels is outside the disc: radius ${one?.r}px`);
  await thumb({ x: one.x + 16, y: one.y + 8 }, 0);
  check(await p.isVisible("#noteCard"),
    "a thumb landing beside the disc, inside its reach, still opens the pin");
  await shut();
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
