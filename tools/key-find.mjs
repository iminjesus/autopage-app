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
import { keyFromChords, parseChord, transposeChord } from "../transpose.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// --- Charts, and the key a musician would write at the top of each ---------
const charts = [
  // "Holy Forever" as it is printed: a G major lead sheet whose first page
  // stops in the middle of the pre-chorus, on Em7. G major and E minor own
  // the same seven chords, so the only thing that can tell them apart is
  // where the chart begins and ends — and from page one alone, the "end" is
  // a chord in the middle of a phrase. The whole chart ends on G.
  [["C2", "Em", "D", "D/G", "Em", "Dsus4", "G", "C2", "Gno3", "Em7", "Dsus4",
    "C2", "G", "C2", "Gno3", "Em7", "D", "C2", "C2", "Em7", "D", "Em7",
    "C2", "G", "Em7", "D", "G"], "G",
    "Holy Forever, in G, which ends on G however much Em7 is printed"],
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

// --- Minor is only on the table when the chart opens on a minor chord ----
//
// "첫코드가 마이너가 아닌이상 장조라고 보면돼" — the player's own rule, and
// the only thing that can do this work. A major key and its relative minor
// own the same seven chords, so the set says nothing whatsoever; where the
// chart *begins* does.
//
// What it must not do is force major on a chart that opens on vi. A minor
// opening keeps both readings in the running and lets the rest decide.
for (const [chords, want, why] of [
  [["C2", "Em", "D", "G", "C2", "Em7", "D", "G"], "G",
    "an opening on IV with no third in it points at major"],
  [["Dsus4", "G", "Em", "C", "G"], "G", "and so does a sus"],
  [["Em", "C", "G", "D", "Em", "Am", "D", "Em"], "Em",
    "while a chart that opens and ends on Em is in E minor"],
  [["Em", "C", "G", "D", "G", "C", "D", "G"], "G",
    "and one that opens on vi but ends on G is not — minor stays in the running"],
]) {
  const got = keyFromChords(chords);
  check(got === want, `${why}: ${got}`);
}

// --- A chord that will not parse is a chord left behind ------------------
//
// Not merely uncounted. findChords drops it, so the painter never covers it
// and the exporter never moves it: transpose a chart full of "Gno3" and the
// band is handed a page where one chord is still in the old key, with
// nothing to show which. Found on a real Chris Tomlin lead sheet.
for (const [text, up] of [["Gno3", "Ano3"], ["G no3", "A no3"], ["Gno5", "Ano5"],
                          ["F#m7b5", "G#m7b5"], ["C2", "D2"], ["Dsus4", "Esus4"]]) {
  check(transposeChord(text, 2, false) === up,
    `"${text}" moves with the chart: ${transposeChord(text, 2, false)}`);
}

// And the pattern must stay tight, because findChords runs it over every
// text run on the page. A loose one turns the lyrics into chords.
const words = ["Bear", "Fine", "Add", "Can", "Dim", "Bad", "Coda", "Guide",
               "Day", "Dear", "Glory", "Grace", "Cross", "Bring", "Ever",
               "Come", "Above", "Be", "Gently", "Faith"];
const leaked = words.filter((w) => parseChord(w));
check(!leaked.length, `no lyric reads as a chord: ${JSON.stringify(leaked)}`);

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


// --- And the key is read from the whole chart, not from page one ---------
//
// The reported case, on a real page: "이거 장조인데 g가되야하는데". A chart in
// G whose first page stops mid-phrase on Em7 read as E minor, because the
// one signal that can tell a key from its relative minor — where the chart
// begins and ends — was looking at the end of a sheet of paper rather than
// the end of the song.
const holy = join(dir, "holy.pdf");
execFileSync("python3", [`${new URL(".", import.meta.url).pathname}make-chart-pdf.py`, holy, "--holy"]);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", holy);
await p.waitForFunction(() => window.__autopage.state.pageCount === 2, null, { timeout: 20000 });

// The premise: page one on its own really does get it wrong. Without this
// the check could pass on a chart that was never ambiguous — and which wrong
// answer it gives is not the point, only that the page cannot settle it.
await p.waitForTimeout(250);
const fromPageOne = await p.evaluate(() => {
  const texts = (window.__autopage.chordsByPage.get(1) ?? []).map((c) => c.text);
  return { n: texts.length, key: texts.length ? window.__autopage.keyOf(texts) : null };
});
check(fromPageOne.n > 8 && fromPageOne.key !== "G",
  `page one alone gets it wrong: ${fromPageOne.key} from ${fromPageOne.n} chords`);

await p.waitForFunction(() => window.__autopage.keyChord === "G", null, { timeout: 15000 })
  .then(() => check(true, "and the whole chart says G"))
  .catch(async () => check(false,
    `and the whole chart says G (got ${await p.evaluate(() => window.__autopage.keyChord)})`));

if (!(await p.locator("#sheetScore").isVisible())) {
  await p.click("#scoreTab");
  await p.waitForTimeout(250);
}
check((await p.locator("#keyNow").textContent()).trim() === "G",
  `which is what the panel ends up saying: "${(await p.locator("#keyNow").textContent()).trim()}"`);

// Gno3 is on that page, and a chord that will not parse is a chord the
// painter never covers.
check((await p.evaluate(() => (window.__autopage.chordsByPage.get(1) ?? []).map((c) => c.text)))
        .includes("Gno3"),
  "and Gno3 is among the chords the painter will move");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the key comes from the chords, in reading order");
process.exit(bad || errs.length ? 1 : 0);
