// Room to write in.
//
//     타이핑하는 또는 writing하는 박스가 너무작음 typing writing등의 메뉴가
//     작더라도 좀더 큰박스에서 편하게메모하도록
//
// Choosing which kind of note this is happens once and takes a second.
// Writing it is the rest of the time anybody spends on this card. The three
// tabs were taking a fifth of its height to say three words, and the box
// under them was three lines tall — so a teacher writing a sentence about
// the left hand watched it scroll out of sight as they typed.
//
// Measured on a phone and on a tablet, because the thing that goes wrong
// when a box grows is that the buttons under it leave the screen.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const FIXTURES = new URL("../fixtures/", import.meta.url).pathname;

for (const [what, size] of [
  ["a phone", { width: 412, height: 915 }],
  ["a tablet", { width: 834, height: 1194 }],
  // The short one: a phone in landscape, which is what a stand holds when
  // somebody props it sideways.
  ["a phone on its side", { width: 915, height: 412 }],
]) {
  const ctx = await b.newContext({ viewport: size, permissions: ["camera"] });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  const A = (fn, arg) => p.evaluate(fn, arg);

  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.setInputFiles("#fileInput", `${FIXTURES}menuet-in-g.pdf`);
  await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });
  await A(() => window.__autopage.openLinkCard([0.4, 0.4]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });

  const box = await A(() => {
    const card = document.getElementById("linkCard").getBoundingClientRect();
    const text = document.getElementById("memoText").getBoundingClientRect();
    const tabs = document.querySelector(".memo-tab").getBoundingClientRect();
    const row = document.querySelector("#linkCard .link-row").getBoundingClientRect();
    return {
      card: Math.round(card.height), text: Math.round(text.height),
      tabs: Math.round(tabs.height), rowBottom: Math.round(row.bottom),
      cardBottom: Math.round(card.bottom), view: window.innerHeight,
    };
  });

  // Three lines at 15px is about 88px, which is what it was.
  check(box.text >= 120,
    `${what}: the box is worth writing in — ${box.text}px, was 88`);
  check(box.text > box.tabs * 3,
    `${what}: and the writing has more room than the choosing — ${box.text} vs ${box.tabs}`);
  check(box.rowBottom <= box.view,
    `${what}: Pin is still on the screen — buttons end at ${box.rowBottom} of ${box.view}`);
  check(box.cardBottom <= box.view + 1,
    `${what}: and the card has not grown past it — ${box.cardBottom} of ${box.view}`);

  // The drawing pad, which is the other half of the same card.
  await p.click("#memoTabDraw");
  await p.waitForSelector("#memoPad", { state: "visible", timeout: 5000 });
  const pad = await A(() => {
    const c = document.getElementById("memoCanvas").getBoundingClientRect();
    const row = document.querySelector("#linkCard .link-row").getBoundingClientRect();
    return { h: Math.round(c.height), rowBottom: Math.round(row.bottom), view: window.innerHeight };
  });
  check(pad.h >= 120, `${what}: the pad is worth drawing on — ${pad.h}px`);
  check(pad.rowBottom <= pad.view,
    `${what}: with Pin still reachable under it — ${pad.rowBottom} of ${pad.view}`);

  // --- four things, one row ----------------------------------------------
  //
  // Typed, written, played, linked. For two releases the fourth was not in
  // the row: the link sat behind a line of small text reading "or pin a
  // moment of a recording", which made three of them a choice and the
  // fourth a secret.
  {
    const tabs = await p.locator(".memo-tab").allTextContents();
    check(tabs.join(",") === "Type,Write,Record,Link",
      `${what}: four ways to leave something, in one row — ${tabs.join(" ")}`);
    const row = await A(() => {
      const r = document.querySelector(".memo-kind").getBoundingClientRect();
      const card = document.getElementById("linkCard").getBoundingClientRect();
      const t = [...document.querySelectorAll(".memo-tab")].map((b) =>
        Math.round(b.getBoundingClientRect().width));
      return { tops: new Set([...document.querySelectorAll(".memo-tab")]
        .map((b) => Math.round(b.getBoundingClientRect().top))).size,
        widths: t, height: Math.round(r.height), card: Math.round(card.width) };
    });
    check(row.tops === 1,
      `${what}: on one line, not wrapped onto two — ${row.tops} row(s)`);
    check(Math.min(...row.widths) >= 56,
      `${what}: each wide enough for a thumb — ${row.widths.join("/")}px in a ${row.card}px card`);

    // Each one shows its own thing and nothing else's.
    for (const [tab, mine, theirs] of [
      ["memoTabType", "#memoText", ["#memoPad", "#takeBox", "#linkBits"]],
      ["memoTabDraw", "#memoPad", ["#memoText", "#takeBox", "#linkBits"]],
      ["memoTabLink", "#linkBits", ["#memoText", "#memoPad", "#takeBox"]],
    ]) {
      await p.click(`#${tab}`);
      await p.waitForTimeout(150);
      check(await p.isVisible(mine), `${what}: ${tab} shows ${mine}`);
      for (const other of theirs) {
        check(!(await p.isVisible(other)), `${what}: ${tab} hides ${other}`);
      }
    }
    await p.click("#memoTabType");
  }

  check(errs.length === 0, `${what}: nothing threw — ${errs.join(" | ") || "clean"}`);
  await ctx.close();
}

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
