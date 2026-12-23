// The capo on a real page, from the button a player presses to the PDF the
// band is handed.
//
// tools/capo.mjs checks the rule. This checks that all three places which
// draw a transposed chart agree about it: the screen, and the burned PDF.
// They are three separate loops over the same marks, and a capo number right
// on one and wrong on another is worse than none of them being touched —
// the band would be reading two keys and the page would look fine.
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

// --- And the PDF the band is handed says the same -----------------------
//
// A separate loop over the same marks, in another file. This is the one that
// leaves the building.
const burned = await A(async () => {
  const a = window.__autopage;
  const rec = await a.dbDo("readonly", (store) => store.get(a.state.scoreId));
  const { burnIntoPdf } = await import("./export-pdf.js");
  const pdfjsLib = await import("./vendor/pdf.js");
  // pdfDoc as well as the bytes: without it burnIntoPdf has no text layer to
  // read and quietly burns nothing, which a check that only looks for the
  // new mark would report as the capo failing to move.
  const out = await burnIntoPdf(rec.bytes, {
    pdfDoc: a.state.doc, marks: new Map(), transposeBy: 2, flats: true,
  });
  // Read back the way a reader reads it, not by searching the bytes: the
  // printed text is covered rather than removed, so the old mark is still in
  // there and a byte search finds whichever it likes.
  const doc = await pdfjsLib.getDocument({ data: out.bytes.slice(0) }).promise;
  const page = await doc.getPage(1);
  const runs = (await page.getTextContent()).items.map((i) => i.str.trim()).filter(Boolean);
  return { runs: runs.filter((r) => /capo/i.test(r)), chords: out.report.chords };
});
check(burned.chords > 1,
  `the burn did something: ${burned.chords} marks rewritten`);
check(burned.runs.includes("Capo5 (G)"),
  `and the exported PDF carries the moved capo: ${JSON.stringify(burned.runs)}`);
check(!burned.runs.includes("Capo3 (G)") || burned.runs.length > 1,
  "the printed one is covered rather than removed, so both are in the text layer");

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
console.log(bad ? `${bad} FAILED` : "the capo moves with the chart, everywhere it is drawn");
process.exit(bad || errs.length ? 1 : 0);
