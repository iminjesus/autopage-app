// Can an open menu always be closed?
//
// The sheets are anchored to the bottom and grow upward, so a long one pushed
// the icons that opened it off the top of the screen — and those icons are the
// only deliberate way to close it. On an iPad that left it covering half the
// score with nothing to tap. The content that did it is real: the gesture
// description, the controls, a twelve-line frame-by-frame dump of why the last
// page turned, and the diagnostics. So this fills the settings menu the way a
// session fills it and then checks the icons are still on screen and still
// work.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

const b = await chromium.launch({
  executablePath,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});

let bad = 0;
const check = (ok, line) => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${line}`);
};

for (const [label, viewport] of [
  ["iPad portrait", { width: 834, height: 1194 }],
  ["iPad landscape", { width: 1194, height: 834 }],
  ["small phone", { width: 390, height: 664 }],
]) {
  const ctx = await b.newContext({ viewport, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });

  // Fill it the way a session fills it. The twelve-line frame-by-frame dump
  // this used to paste into #calibStatus is no longer part of the height:
  // that element and the live readout under it are hidden now, written for
  // the report only. What is left is what a gesture player really sees - the
  // rows that are hidden until a camera exists, the longest warning in the
  // panel, and a refused name - so the panel is grown by the same things
  // that grow it on a stand rather than by a string this test invented.
  await p.evaluate(() => {
    for (const id of ["modeField", "swapField", "holdField"]) {
      document.getElementById(id).hidden = false;
    }
    document.getElementById("screenState").hidden = false;
    document.getElementById("screenState").textContent =
      "The screen is not being held awake and may dim. Tap the score once; " +
      "if it stays like this, turn off Auto-Lock in Settings › Display & Brightness.";
    document.getElementById("peopleNote").textContent =
      "There is already a Christina on this iPad. Use the name you want on " +
      "the markings you send, and add a surname if two people share one.";
  });

  await p.click("#setupToggle"); // open it
  await p.waitForTimeout(250);

  const box = await p.locator("#dock").boundingBox();
  const panel = await p.locator("#setupPanel").boundingBox();
  const onScreen = box && box.y >= 0 && box.y + box.height <= viewport.height;
  check(onScreen, `${label}: the icons stay on screen (y=${box?.y.toFixed(0)}, panel ${panel?.height.toFixed(0)}px of ${viewport.height})`);
  check(panel.height <= viewport.height, `${label}: the panel fits the viewport`);

  // And it still closes by tapping the icon that opened it.
  await p.click("#setupToggle");
  await p.waitForTimeout(250);
  check(await p.locator("#setupPanel").evaluate((n) => n.classList.contains("collapsed")),
    `${label}: tapping the icon again closes it`);

  // Tapping the score closes it too.
  await p.click("#setupToggle");
  await p.waitForTimeout(200);
  // Somewhere genuinely outside it — above the panel, not the middle of the
  // viewport, which on a small screen is inside the panel.
  const open = await p.locator("#setupPanel").boundingBox();
  check(open.y > 40, `${label}: there is score left to tap (${open.y.toFixed(0)}px above the panel)`);
  await p.mouse.click(Math.round(viewport.width / 2), Math.round(open.y / 2));
  await p.waitForTimeout(200);
  check(await p.locator("#setupPanel").evaluate((n) => n.classList.contains("collapsed")),
    `${label}: tapping outside closes it`);

  // Closed, the whole of the app's chrome is the row of icons in the corner.
  const shut = await p.evaluate(() => ({
    icons: [...document.querySelectorAll(".dock-btn")].filter((n) => n.offsetParent).length,
    sheets: [...document.querySelectorAll(".sheet")].filter((n) => n.offsetParent).length,
    box: document.getElementById("setupPanel").getBoundingClientRect().height,
  }));
  check(shut.icons === 4 && shut.sheets === 0 && shut.box < 60,
    `${label}: closed over a score it is the icons and nothing else (${JSON.stringify(shut)})`);

  // One menu at a time. Two sheets open together would be the old long panel
  // again, in pieces, covering more of the score than it ever did.
  await p.click("#scoreTab");
  await p.waitForTimeout(150);
  await p.click("#setupToggle");
  await p.waitForTimeout(150);
  const openSheets = await p.evaluate(() =>
    [...document.querySelectorAll(".sheet")].filter((n) => n.offsetParent).map((n) => n.id));
  check(openSheets.length === 1 && openSheets[0] === "sheetSetup",
    `${label}: opening one menu closes the other (${JSON.stringify(openSheets)})`);
  await p.click("#setupToggle");
  await p.waitForTimeout(150);

  await ctx.close();
}

await b.close();
console.log(bad ? `${bad} FAILED` : "an open menu can always be closed");
process.exit(bad ? 1 : 0);
