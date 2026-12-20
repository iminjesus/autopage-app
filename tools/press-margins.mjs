// Holding anywhere on the page makes a pin — the margins included.
//
// "2페이지 왼쪽부근에서 홀드 해도 메모가 안올라옴 어떻게 위치에따라 메모가
// 안올라올수있지". The right question to ask of it: from the outside there is
// nothing in the left margin to explain it, the paper being as blank there as
// anywhere else.
//
// The turning margins are buttons — 15% of the width each and never less than
// 64px — and they sit beside the page rather than inside it, so a press in
// them was never seen by the page's own listener. On a 412px phone that is
// 128px of the 412, nearly a third of the width, in which holding did nothing
// and nothing said why.
//
// What this holds down is both halves: a hold in the margin makes a pin, and
// the tap that the same finger lifting would otherwise count as does not turn
// the page out from under it.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn) => p.evaluate(fn);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${new URL(".", import.meta.url).pathname}../fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, null, { timeout: 25000 });
await A(() => window.__autopage.showMenu(null));
await p.waitForTimeout(300);

// Page two, by the tap zone — which is also a plain check that a short tap
// in the margin still does what it always did.
await p.click("#nextBtn");
await p.waitForTimeout(600);
check((await A(() => window.__autopage.state.page)) === 2,
  `a tap in the margin still turns the page: now on ${await A(() => window.__autopage.state.page)}`);

const HOLD = await A(() => window.__autopage.pressMs) ?? 600;
const hold = async (x, y) => {
  await A(() => window.__autopage.closeLinkCard?.());
  await p.waitForTimeout(120);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.waitForTimeout(HOLD + 250);
  await p.mouse.up();
  await p.waitForTimeout(200);
  return {
    open: await A(() => !document.getElementById("linkCard").hidden),
    page: await A(() => window.__autopage.state.page),
  };
};

const box = await A(() => {
  const r = document.getElementById("pageClip").getBoundingClientRect();
  return { l: r.left, r: r.right, t: r.top, b: r.bottom };
});
const midY = Math.round((box.t + box.b) / 2);
const at = (frac) => Math.round(box.l + (box.r - box.l) * frac);

// Across the width, with both margins in it. 0.02 and 0.98 are inside the
// buttons; 0.5 is the part that always worked.
for (const [frac, where] of [[0.02, "the far left"], [0.1, "the left margin"],
                             [0.5, "the middle"], [0.9, "the right margin"],
                             [0.98, "the far right"]]) {
  const r = await hold(at(frac), midY);
  check(r.open, `holding at ${where} opens the card`);
  check(r.page === 2, `and leaves the page alone: still ${r.page}`);
}

// The pin lands where the finger was, not at the edge of the part that used
// to listen. A margin press that silently clamped to 0.15 would pass every
// check above and put the pin in the wrong place.
await A(() => window.__autopage.closeLinkCard?.());
await p.waitForTimeout(150);
await p.mouse.move(at(0.04), midY);
await p.mouse.down();
await p.waitForTimeout(HOLD + 250);
await p.mouse.up();
await p.waitForTimeout(200);
const spot = await A(() => window.__autopage.cueSpot);
if (spot) {
  check(spot[0] < 0.12,
    `and the pin is where the finger was, out in the margin: x=${spot[0].toFixed(3)}`);
} else {
  console.log("note: cueSpot is not exposed; the card opening is all this can check");
}

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the margins take a hold as well as a tap");
process.exit(bad || errs.length ? 1 : 0);
