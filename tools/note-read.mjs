// Reading a note, which is not the same job as writing one.
//
//     메모에서 첫 작성이랑 작성후 보는거랑 ui가 다르게
//     첫작성 이후에는 클릭하면 간단히 메모한것만 뜨면 좋겠음
//
// Tapping a pin to see "left hand too heavy" used to open the card that writes
// one: three tabs, a text box, a drawing pad, a recorder and a URL field, with
// the four words somebody wanted somewhere inside it. A note is written once
// and read at every rehearsal after it, so reading is the common case and it
// got the louder screen.
//
// What this file guards is the split: the reading card shows the note and
// nothing else, the writing card is still exactly one tap away, and making a
// pin for the first time still opens the writing card — because there is
// nothing to read yet.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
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
const NOTE = "left hand too heavy here";

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });

const write = async (at, { note = "", draw = false, url = "", from = "" } = {}) => {
  await A((spot) => window.__autopage.openLinkCard(spot), at);
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  if (note) await p.fill("#memoText", note);
  if (draw) {
    await p.click("#memoTabDraw");
    const pad = await p.locator("#memoCanvas").boundingBox();
    await p.mouse.move(pad.x + pad.width * 0.2, pad.y + pad.height * 0.3);
    await p.mouse.down();
    await p.mouse.move(pad.x + pad.width * 0.5, pad.y + pad.height * 0.7, { steps: 6 });
    await p.mouse.move(pad.x + pad.width * 0.8, pad.y + pad.height * 0.3, { steps: 6 });
    await p.mouse.up();
  }
  if (url) {
    if (await p.isVisible("#linkToggle")) await p.click("#linkToggle");
    if (await p.isVisible("#linkUrl")) await p.fill("#linkUrl", url);
    if (from) await p.fill("#linkAt", from);
  }
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
};

const tapPin = async (nth = 0) => {
  await p.locator(".cue").nth(nth).click();
  await p.waitForTimeout(300);
};

// --- making one for the first time ----------------------------------------

{
  // Nothing to read yet, so this is the writing card and must stay so.
  await A(() => window.__autopage.openLinkCard([0.45, 0.3]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  check(!(await A(() => window.__autopage.noteOpen)),
    "a pin being made for the first time opens the writing card, not a reading one");
  check(await p.isVisible("#memoTabType"), "with somewhere to type");
  await A(() => window.__autopage.closeLinkCard());
}

// --- reading a typed one ---------------------------------------------------

await write([0.45, 0.3], { note: NOTE, url: VIDEO, from: "1:12" });
await tapPin(0);
{
  check(await A(() => window.__autopage.noteOpen), "tapping it afterwards opens the reading card");
  check(!(await p.isVisible("#linkCard")), "and not the writing one");
  check((await p.textContent("#noteText")) === NOTE,
    `the note is simply there: "${await p.textContent("#noteText")}"`);
  for (const id of ["memoTabType", "memoTabDraw", "memoTabRec", "memoText", "linkToggle"]) {
    check(!(await p.isVisible(`#${id}`)), `  and #${id} is not on it`);
  }
}
{
  // Beside the pin, not in the middle of the screen: somebody reading a note is
  // looking at the bar it is about.
  const near = await A(() => {
    const pin = document.querySelector(".cue").getBoundingClientRect();
    const card = document.getElementById("noteCard").getBoundingClientRect();
    return {
      below: card.top - pin.bottom,
      across: Math.abs((card.left + card.width / 2) - (pin.left + pin.width / 2)),
      inside: card.left >= 0 && card.right <= window.innerWidth &&
              card.top >= 0 && card.bottom <= window.innerHeight,
    };
  });
  check(near.below >= 0 && near.below < 40, `it sits just under the pin: ${near.below}px`);
  check(near.across < 60, `and lines up with it: ${near.across.toFixed(0)}px across`);
  check(near.inside, "and is wholly on the screen");
}
{
  const says = await p.textContent("#notePlay");
  check(says === "Play from 1:12", `the recording is one tap away, named: "${says}"`);
  await A(() => { window.__left = []; window.open = (u) => { window.__left.push(String(u)); return { opener: null }; }; });
  await p.click("#notePlay");
  await p.waitForTimeout(300);
  const went = await A(() => window.__left ?? []);
  check(went.length === 1 && went[0].includes("t=72"),
    `and it opens at this pin's moment: ${JSON.stringify(went)}`);
}

// --- and writing is one tap from reading -----------------------------------

await p.click("#noteEdit");
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
check(!(await A(() => window.__autopage.noteOpen)), "Edit puts the reading card away");
check((await A(() => document.getElementById("memoText")?.value)) === NOTE,
  "and opens the writing card on the same note");
await A(() => window.__autopage.closeLinkCard());

// --- a note somebody wrote by hand -----------------------------------------

await write([0.3, 0.62], { draw: true });
await tapPin(1);
{
  check(await p.isVisible("#noteDraw"), "a handwritten note is shown as handwriting");
  check(!(await p.isVisible("#noteText")), "with no empty line of text above it");
  const ink = await A(() => {
    const c = document.getElementById("noteDraw");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let dark = 0, light = 0;
    for (let i = 0; i < d.length; i += 4) (d[i] < 128 ? dark++ : light++);
    return { dark, light, w: c.width, h: c.height };
  });
  check(ink.dark > 200, `there is ink on it: ${ink.dark} dark pixels`);
  check(ink.light > ink.dark * 5, `on paper, not a black square: ${ink.light} light`);
  check(Math.abs(ink.w / ink.h - 348 / 160) < 0.06,
    `and in the shape of the pad it was written on, so it is not stretched: ${(ink.w / ink.h).toFixed(2)}`);
}

// --- a pin with no note at all is unchanged --------------------------------

await write([0.7, 0.42], { url: VIDEO, from: "0:30" });
{
  await A(() => { window.__left = []; window.open = (u) => { window.__left.push(String(u)); return { opener: null }; }; });
  const plain = await p.locator(".cue:not(.is-note)").first();
  await plain.click();
  await p.waitForTimeout(300);
  check(!(await A(() => window.__autopage.noteOpen)),
    "a pin holding only a recording opens no reading card");
  const went = await A(() => window.__left ?? []);
  check(went.length === 1 && went[0].includes("t=30"),
    `it still goes straight out, as one tap to hear the bar should: ${JSON.stringify(went)}`);
}

// --- putting it away --------------------------------------------------------

await tapPin(0);
check(await A(() => window.__autopage.noteOpen), "a note is open again");
await p.mouse.click(206, 120);
await p.waitForTimeout(250);
check(!(await A(() => window.__autopage.noteOpen)), "a tap anywhere else puts it away");

await tapPin(0);
await p.keyboard.press("Escape");
await p.waitForTimeout(250);
check(!(await A(() => window.__autopage.noteOpen)), "and so does Escape");

{
  // Dismissed on the way down, so a tap on another pin opens that pin's note
  // rather than being spent closing this one.
  await tapPin(0);
  check((await p.textContent("#noteText")) === NOTE, "one note open");
  await p.locator(".cue").nth(1).click();
  await p.waitForTimeout(300);
  check(await A(() => window.__autopage.noteOpen), "tapping another pin leaves a note open");
  check(await p.isVisible("#noteDraw"),
    "and it is the other pin's note, not the first one's, shown again");
}

// --- and it survives the score being opened again --------------------------

await A(() => window.__autopage.closeNote());
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 30000 });
await p.waitForFunction(() => document.querySelectorAll(".cue").length === 3, { timeout: 10000 });
await tapPin(0);
check((await p.textContent("#noteText")) === NOTE,
  "the note still reads the same next time the score is opened");

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
