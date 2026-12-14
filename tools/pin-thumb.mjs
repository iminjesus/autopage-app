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

for (const drift of [0, 2, 4, 6, 8, 10]) {
  await thumb(await where(), drift);
  const open = await p.isVisible("#linkCard");
  check(open, `a thumb that drifts ${String(drift).padStart(2)}px still opens the pin`);
  if (open) {
    check((await A(() => document.getElementById("memoText")?.value)) === "left hand too heavy",
      `  and it is the right pin${drift ? "" : ""}`);
  }
  await shut();
}

// --- and a real drag is still a real drag ---------------------------------

{
  const was = await A(() => window.__autopage.state && document.querySelector(".cue").style.left);
  await thumb(await where(), 60);
  check(!(await p.isVisible("#linkCard")),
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

  check(await p.isVisible("#linkCard"),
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

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
