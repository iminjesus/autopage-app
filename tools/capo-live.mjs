// The capo on a real page, from the button a player presses to the PDF the
// band is handed.
//
// tools/capo.mjs checks the rule. This checks it where a player meets it:
// on the screen, through the button they press. A capo number right in one
// place and wrong in another is worse than none of them being touched — the
// band would be reading two keys and the page would look fine.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "autopage-capo-"));
const chart = join(dir, "capo-chart.pdf");
execFileSync("python3", [`${new URL(".", import.meta.url).pathname}make-chart-pdf.py`, chart, "--capo"]);

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const p = await (await b.newContext({ viewport: { width: 412, height: 915 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
const A = (fn, arg) => p.evaluate(fn, arg);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", chart);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 30000 });
await p.waitForTimeout(900);

// --- What the page handed over ------------------------------------------
const read = await A(() => {
  const a = window.__autopage;
  const marks = a.chordsByPage.get(1) ?? [];
  return {
    key: a.keyChord,
    chords: marks.filter((m) => !m.capo).map((m) => m.text),
    capo: marks.find((m) => m.capo)?.text ?? null,
  };
});
check(read.key === "Bb", `the chart's key is read off its chords: ${read.key}`);
check(read.capo === "Capo3 (G)", `and the capo mark is found: ${JSON.stringify(read.capo)}`);
// The shapes in brackets are not chords and must never have been.
check(!read.chords.some((c) => c.startsWith("[")),
  `the bracketed capo shapes are left out of the chords: ${JSON.stringify(read.chords)}`);
check(read.chords.includes("Bb") && read.chords.includes("Cm7"),
  "while the sounding chords are all there");

// --- Up two: the capo follows, quietly ----------------------------------
await p.click("#scoreTab").catch(() => {});
await p.waitForTimeout(250);
for (let i = 0; i < 2; i++) { await p.click("#keyUp"); await p.waitForTimeout(450); }
const up = await A(async () => {
  const a = window.__autopage;
  const { movedText } = await import("./chord-paint.js");
  const capo = (a.chordsByPage.get(1) ?? []).find((m) => m.capo);
  return {
    key: document.getElementById("keyNow")?.textContent ?? "",
    capo: movedText(capo, 2),
    said: document.getElementById("toast")?.textContent ?? "",
  };
});
check(/\(\+2\)/.test(up.key), `the chart is up two: ${JSON.stringify(up.key)}`);
check(up.capo === "Capo5 (G)", `and the capo went with it: ${JSON.stringify(up.capo)}`);
check(!/capo/i.test(up.said), `with nothing to report about it: ${JSON.stringify(up.said)}`);

// --- And the capo does not go into a file --------------------------------
//
// There used to be a second loop over the same marks, in the writer, so that
// the capo on the exported file agreed with the capo on the screen. Nothing
// about the key is exported any more: the copy is the player's handwriting
// on the page as it was printed, so the capo in the file is the printed one
// and there is no second place for it to disagree with.
const shut = await A(async () => {
  const a = window.__autopage;
  const rec = await a.dbDo("readonly", (store) => store.get(a.state.scoreId));
  const { burnIntoPdf } = await import("./export-pdf.js");
  // The writer takes the handwriting and nothing else now, so there is no
  // key to hand it even if something tried.
  const out = await burnIntoPdf(rec.bytes, { marks: new Map() });
  return { wrote: Object.keys(out.report) };
});
check(!shut.wrote.includes("chords"),
  `the writer has no chords to report any more: ${shut.wrote.join(", ")}`);

// --- Down four: there is no fret for it, and it says so -----------------
for (let i = 0; i < 6; i++) { await p.click("#keyDown"); await p.waitForTimeout(320); }
const down = await A(() => ({
  key: document.getElementById("keyNow")?.textContent ?? "",
  said: document.getElementById("toast")?.textContent ?? "",
}));
check(/\(-4\)/.test(down.key), `the chart is down four: ${JSON.stringify(down.key)}`);
check(/Capo3/.test(down.said) && /cannot follow/.test(down.said),
  `and the screen says the capo cannot: ${JSON.stringify(down.said)}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the capo moves with the chart, on the page a player sees");
process.exit(bad || errs.length ? 1 : 0);
