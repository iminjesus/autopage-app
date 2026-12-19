// Which key the chart is in.
//
// It used to be whichever chord the PDF happened to write into its content
// stream first, called "the key" and printed as such. A Joy to the World
// whose first printed chord is C reported F, because the generator wrote an
// F from further down the page before it wrote the C — and because even the
// right first chord is a guess. Songs open on IV and on vi constantly.
//
// The key signature would settle it and cannot be read: it is drawn as
// glyphs in a music font, which arrive in a PDF text layer as private-use
// codepoints with no ToUnicode map. The chords carry the same information,
// being what the accidentals are for, so the twenty-four keys are scored on
// how much of the chart each one explains.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { keyFromChords } from "../transpose.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// --- Charts, and the key a musician would write at the top of each ---------
const charts = [
  [["C", "F", "G", "Am7", "F", "G", "Am7", "C", "Dm", "G", "C", "F"], "C",
    "Joy to the World: all of C major, and not F, where the G would be Gm"],
  [["Dm", "C/E", "F", "Dm", "Gm/Bb", "A", "Dm"], "Dm",
    "What Child Is This, whose A major is the cadence a minor key borrows"],
  [["F", "Bb", "C", "Dm", "Gm", "C7", "F"], "F",
    "a chart that really is in F — the Bb and Gm say so"],
  [["G", "C", "D", "Em", "C", "G"], "G", "G major"],
  [["Eb", "Ab", "Bb", "Cm", "Eb"], "Eb", "a flat key, spelled flat"],
  [["E", "A", "B", "C#m", "E"], "E", "a sharp key, spelled sharp"],
  [["Am", "F", "C", "G", "Am"], "Am",
    "the four-chord loop, settled by where it starts and ends"],
];
for (const [chords, want, why] of charts) {
  const got = keyFromChords(chords);
  check(got === want, `${why} → ${got}${got === want ? "" : ` (wanted ${want})`}`);
}

// A chart that opens away from home, which is the case the first chord loses.
check(keyFromChords(["F", "C", "G", "Am", "F", "C", "G", "C"]) === "C",
  "a song that opens on IV is still in the key it is in");

// Nothing to go on is not a guess.
check(keyFromChords([]) === null, "no chords gives no key");
check(keyFromChords(["Verse", "Chorus", "x3"]) === null, "and nor does prose");

// --- And through the PDF, which is where the order went wrong --------------
const dir = mkdtempSync(join(tmpdir(), "autopage-key-find-"));
const joy = join(dir, "joy.pdf");
execFileSync("python3", [`${new URL(".", import.meta.url).pathname}make-chart-pdf.py`, joy, "--joy"]);

const b = await chromium.launch({ executablePath });
const p = await (await b.newContext({ viewport: { width: 834, height: 1194 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", joy);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, null, { timeout: 20000 });
await p.waitForTimeout(900); // the chord scan is deliberately not awaited

// This fixture writes an F into the content stream before it writes the C
// that is printed first, so a key read off the stream reads F.
check((await p.evaluate(() => window.__autopage.keyChord)) === "C",
  `the key is read off the chart, not off the file: ${await p.evaluate(() => window.__autopage.keyChord)}`);

if (!(await p.locator("#sheetScore").isVisible())) {
  await p.click("#scoreTab");
  await p.waitForTimeout(250);
}
const shown = await p.locator("#keyNow").textContent();
check(shown.trim() === "C", `and that is what the panel says: "${shown.trim()}"`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the key comes from the chords, in reading order");
process.exit(bad || errs.length ? 1 : 0);
