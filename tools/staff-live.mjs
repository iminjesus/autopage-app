// The notes moving on the real page, through the button a player presses.
//
// tools/staff.mjs checks the move itself, on a canvas of its own at three
// pixels to the point. This checks the part that is only true in the app: a
// page fitted to a phone is drawn at about one and a half, so the move is
// done on a copy drawn at three and scaled back down — and the control is
// offered on a score that has no chord symbols in it at all, which is most
// of the music anybody practises.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const p = await (await b.newContext({ viewport: { width: 412, height: 915 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

const panel = async () => {
  if (!(await p.locator("#sheetScore").isVisible())) {
    await p.click("#scoreTab");
    await p.waitForTimeout(300);
  }
};
const page = async () => await p.evaluate(() => {
  const c = document.querySelector("canvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let ink = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 128) ink++;
  return { w: c.width, h: c.height, ink };
});

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${new URL("../fixtures/menuet-in-g.pdf", import.meta.url).pathname}`);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 30000 });
await p.waitForTimeout(900);
await panel();

// --- Offered at all --------------------------------------------------------
//
// The Key control used to appear only for a chart with chord symbols on it,
// because the chords were the only thing that could move. A piano part has
// no chord symbols and every note on the page.
check(await p.locator("#keyRow").isVisible(),
  "a score with no chord symbols at all is offered the key");

const was = await page();
check(was.ink > 10000, `and it is drawn: ${was.ink} dark pixels`);

// --- Up a tone -------------------------------------------------------------
await p.click("#keyUp");
await p.click("#keyUp");
await p.waitForTimeout(2500);
const now = await page();
check(now.w === was.w && now.h === was.h,
  `the page is still the size the screen asked for (${now.w}x${now.h})`);
check(Math.abs(now.ink - was.ink) > 200,
  `and the page has been redrawn (${was.ink} -> ${now.ink} dark pixels)`);

const band = (await p.locator("#keyBand").textContent()) ?? "";
check(/^Notes in A\b/.test(band.trim()),
  `the screen says what moved and where to: ${JSON.stringify(band.trim())}`);
check((await p.locator("#keyNow").textContent())?.includes("A (+2)"),
  `and the panel says the same: ${await p.locator("#keyNow").textContent()}`);

// --- And back --------------------------------------------------------------
//
// The original is not kept anywhere: the page is drawn again from the file.
// So coming back to the written key is the same measurement as never having
// left it, and if it is not, something has been written into the score.
await panel();
await p.click("#keyReset");
await p.waitForTimeout(2000);
const back = await page();
check(back.ink === was.ink,
  `the written key comes back exactly as it was (${was.ink} -> ${back.ink})`);

check(!errs.length, `no page errors ${errs.join("; ")}`);
console.log(bad ? `\n${bad} failed` : "\nthe notes move on the page a player is looking at");
await b.close();
process.exit(bad ? 1 : 0);
