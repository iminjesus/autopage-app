// Changing the key of an open score.
//
// The chord symbols move, and so do the notes where the page can be read.
// A chart whose symbols are the only music on it moves its symbols; a page
// this cannot read moves nothing and says so. The thing most worth testing
// here is not the arithmetic — that is next door in transpose.mjs, and the
// notes are in staff.mjs and staff-live.mjs — but that the screen never
// stops saying what it managed.
//
// And that a page turn stays instant. The app pre-renders the pages either
// side of the one showing, so a turn is a blit; if transposing moved that
// work onto the turn itself, it would have cost the app the thing it is for.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "autopage-key-"));
const chart = join(dir, "chart.pdf");
execFileSync("python3", [`${here}make-chart-pdf.py`, chart, "--tight"]);
const plain = `${here}../fixtures/menuet-in-g.pdf`;

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const open = async (path) => {
  await p.setInputFiles("#fileInput", path);
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
  await p.waitForTimeout(800); // the chord scan is deliberately not awaited
};
const panel = async () => {
  if (!(await p.locator("#sheetScore").isVisible())) {
    await p.click("#scoreTab");
    await p.waitForTimeout(250);
  }
};
const band = () => p.evaluate(() => {
  const el = document.getElementById("keyBand");
  return el && !el.hidden ? el.textContent : "";
});
const ink = () => p.evaluate(() => {
  const c = document.getElementById("scoreCanvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, Math.round(c.height * 0.3)).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) n++;
  return n;
});

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });

// --- Every score is offered a key ------------------------------------------
//
// It used to be charts only, because the chord symbols were the only thing
// that could move. The notes move now, so a piano part with no chord symbols
// on it has as much use for this as a lead sheet does — and whether a page
// can be read is not a thing to decide before anybody has asked.
await open(plain);
await panel();
check(await p.locator("#keyRow").isVisible(), "a score with no chord symbols is offered the key");
check((await p.locator("#keyNow").textContent()) === "—",
  `with no key to name until it is moved: ${await p.locator("#keyNow").textContent()}`);

// --- And a chart is named -------------------------------------------------
await open(chart);
await panel();
check(await p.locator("#keyRow").isVisible(), "a chord chart is too");
check((await p.locator("#keyNow").textContent()) === "Ab",
  `and the key it is printed in is named: ${await p.locator("#keyNow").textContent()}`);
check(!(await band()), "nothing is claimed about the staff while nothing has moved");

const printed = await ink();
// Every word the band shows while the key moves, not just the word it settles
// on. What it says is worked out where the page is drawn, and the key changes
// before that happens — so the first look at it was taken against the
// previous move's result, which on a fresh page is no result at all. "nothing
// nothing page가 처음에 잠깐 뜨는데 필요없음": it said nothing had moved, and
// then a moment later said what had.
await p.evaluate(() => {
  window.__bandSaid = [];
  const b = document.getElementById("keyBand");
  const note = () => { if (!b.hidden && b.textContent) window.__bandSaid.push(b.textContent); };
  window.__bandTick = setInterval(note, 16);
});
await p.click("#keyUp");
await p.waitForTimeout(900);
const said = await p.evaluate(() => {
  clearInterval(window.__bandTick);
  return [...new Set(window.__bandSaid)];
});
check(!said.some((t) => t.startsWith("Nothing")),
  `it does not say nothing moved on the way to saying what did: ${JSON.stringify(said)}`);
check((await p.locator("#keyNow").textContent()).startsWith("A ("),
  `up a semitone from Ab is A: ${await p.locator("#keyNow").textContent()}`);

const moved = await ink();
check(moved !== printed && moved < printed * 1.3,
  `the page is redrawn with the new chords and no rectangles: ${printed} -> ${moved}`);

// --- It says where the key went, for a moment -------------------------------
//
// Not for ever. A warning that stays on screen through a whole service reads
// as clutter, and a warning nobody wants is one they turn the feature off to
// be rid of. What is permanent is the control in the panel.
check((await band()).startsWith("Chords in A"),
  `the screen says where the key went: "${await band()}"`);
// And one line beside the control itself, permanently, because the band is
// gone in a few seconds and the question it answers — "has it changed the
// music or only the chord symbols?" — is asked the first time anybody presses
// the button and never answered by watching the chords move.
// The line under the key control said what transposing moves and what it
// leaves alone, and this checked for it. Removed with the rest of the standing
// explanations; the words are in docs/copy.md. What the control actually does
// is checked above and below this, which is the part that matters.

const upSince = Date.now() - 900; // the click is 900ms back
await p.waitForFunction(() => document.getElementById("keyBand").hidden, null, { timeout: 12000 })
  .then(() => check(true, "and gets out of the way on its own"))
  .catch(() => check(false, "and gets out of the way on its own"));
// Six seconds, and shown again on every page turn, which over a transposed
// set is a box sitting on the music almost all the time: "키를 바꾸고
// 바꿨다는 notice가 너무 길게나옴 1초정도면 충분함". Somebody who just
// pressed the button knows what they pressed.
const stayed = (Date.now() - upSince) / 1000;
check(stayed < 2.5, `and does not sit over the music: ${stayed.toFixed(1)}s from the press`);

// --- A page turn is not a key change ----------------------------------------
//
// The band is written where the page is drawn, because that is the only place
// that knows whether the notes moved, the chords moved or neither did. So
// every turn used to put it back up for another six seconds. It belongs to
// the change, not to the state of being in another key.
// Drawn from scratch, not blitted out of the page cache: a cached turn never
// reaches the line that writes the band, so turning to a page that is already
// rendered proves nothing. This is the turn that lands on a page nobody has
// been to yet, which over a long chart is most of them.
await p.evaluate(async () => {
  await window.__autopage.setTrim(window.__autopage.trim);
});
await p.waitForTimeout(700);
check(!(await band()), "a page drawn in another key does not bring it back");
await p.keyboard.press("ArrowRight");
await p.waitForTimeout(700);
check(!(await band()), "and nor does turning one");
await p.keyboard.press("ArrowLeft");
await p.waitForTimeout(400);

await p.click("#keyReset");
await p.waitForTimeout(700);
check(!(await band()), "going back to the printed key leaves nothing behind");
check(Math.abs((await ink()) - printed) < printed * 0.02,
  "the original key comes back exactly as printed");

// --- A turn stays a turn ---------------------------------------------------
//
// The reason the overlay happens inside the page cache rather than on the way
// to the screen. Measured against the same score in its own key.
const turnTime = async () => {
  await p.evaluate(() => { window.__autopage.state.page = 1; });
  await p.evaluate(() => window.__autopage.readPage && 0);
  await p.keyboard.press("ArrowRight");
  await p.waitForTimeout(700); // let the neighbour pre-render settle
  const t = await p.evaluate(async () => {
    const t0 = performance.now();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t0;
  });
  return t;
};
const plainTurn = await turnTime();
await p.click("#keyUp");
await p.waitForTimeout(1200);
const keyedTurn = await turnTime();
console.log(`      turn: ${plainTurn.toFixed(0)}ms printed, ${keyedTurn.toFixed(0)}ms transposed`);
check(keyedTurn < 120, `a turn in another key is still a blit (${keyedTurn.toFixed(0)}ms)`);

// --- The key belongs to the score ------------------------------------------
await open(plain);
await panel();
check((await p.locator("#keyNow").textContent()) === "—" && !(await band()),
  "the next score in the set starts where it was printed");

await open(chart);
await panel();
check((await p.locator("#keyNow").textContent()).startsWith("A ("),
  `and coming back to the chart comes back to its key: ${await p.locator("#keyNow").textContent()}`);
check((await band()).startsWith("Chords in A"), `and says so again: "${await band()}"`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the key moves, and the screen says what moved with it");
process.exit(bad || errs.length ? 1 : 0);
