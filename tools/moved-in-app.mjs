// Does Volti itself move the page by its own drawing?
//
// The engine is tested next door in vector-shift.mjs, against the file. This
// is the other half, and the half a player meets: the app renders a page,
// reads the signs off that render, builds the moved page, draws it, and
// paints the chords on top — and where it cannot, falls back to painting
// over the page as it always did.
//
// Which of the two ran is the single most useful thing to know about a move,
// because the two fail in completely different ways and look identical in a
// photograph of a phone. So it is asserted rather than admired.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

const b = await chromium.launch({ executablePath });
const p = await (await b.newContext()).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

/** Open a score, move it, and say which engine did it. */
const move = async (file, semitones) => {
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
  await p.setInputFiles("#fileInput", `/workspace/autopage-app/fixtures/${file}`);
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
  // Let the first render finish before asking for another key. Pressing the
  // button mid-render cancels the render, which is what the button does too
  // — it does not wait on the promise, and neither does this.
  await p.waitForFunction(() => window.__autopage.lastMove !== null, { timeout: 20000 });
  await p.waitForTimeout(400);
  await p.evaluate((s) => { window.__autopage.setKeyShift(s); }, semitones);
  // A photographed score is offered a better reading before it is redrawn,
  // and these cases are about what happens without one. Answering "Not now"
  // is what a player does when they are on a train, and it is the path this
  // file has always tested.
  // Waited for rather than looked for: the card goes up a moment after the
  // thumb, once the module behind it has loaded, and a glance taken in that
  // moment sees nothing and leaves the card holding the move for ever.
  await p.click("#readNo", { timeout: 5000 }).catch(() => {});
  await p.waitForFunction(() => window.__autopage.lastMove.notes > 0, { timeout: 20000 });
  // The page the reader is on, not the last one drawn: the next page is
  // made ready behind it, so "the last move" is the move nobody can see.
  await p.waitForFunction(() => window.__autopage.movedOn(window.__autopage.state.page).by,
    { timeout: 20000 });
  return p.evaluate(() => {
    const on = window.__autopage.movedOn(window.__autopage.state.page);
    return { ...window.__autopage.lastMove, by: on.by ?? null, why: on.why ?? null };
  });
};

// --- The page moves itself --------------------------------------------------
const low = await move("low-bass-in-b-flat.pdf", -2);
check(low.by === "drawing", `low-bass down a step moves by the file's own drawing: ${low.by}`
  + `${low.why ? ` — ${low.why}` : ""}`);
check(low.notes > 0 && low.key === "Ab",
  `and it lands in A flat with ${low.notes} notes moved`);

const acc = await move("accidentals-in-g.pdf", -5);
check(acc.by === "drawing", `a page whose signs must be rewritten still moves itself: ${acc.by}`
  + `${acc.why ? ` — ${acc.why}` : ""}`);

// --- And where it cannot, the old way runs ----------------------------------
//
// A scan has no drawing to move: there is nothing in the file but a picture
// of a page. It must still transpose, by painting, exactly as before.
const scan = await move("scanned-nocturne.pdf", 2);
check(scan.by === "painting", `a scan has no stave to read, so it is painted: ${scan.by}`);
check(/stave/.test(scan.why ?? ""), `and it says why: ${scan.why ?? "(nothing)"}`);
// And it is painted all the same: a photograph has no drawing to move and
// its notes still have to land in the new key.
check(scan.notes > 0, `and its notes move anyway: ${scan.notes}`);

// --- The key, before anybody moves anything ---------------------------------
//
// A photograph has no chord symbols to read a key off, and the key readout
// was fed by those alone: it showed a dash until the moment somebody
// transposed, and then named a key — because transposing is what made the
// page be read at all. So the first thing anybody learnt about what a page
// was printed in, they learnt from a page that was no longer printed in it,
// and a key read wrongly only showed itself after the move it had spoilt.
const named = async (file) => {
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
  // Back to the printed key first: the shift is the player's, and it is kept
  // across scores, so the tests above leave it standing at two.
  await p.evaluate(() => { window.__autopage.setKeyShift(0); });
  await p.setInputFiles("#fileInput", `/workspace/autopage-app/fixtures/${file}`);
  // This score, not the one the app reopened on its own: a reload restores
  // the last score read, and it has a page count and a key of its own.
  await p.waitForFunction(
    (f) => window.__autopage.state.name?.includes(f.replace(".pdf", "")), file, { timeout: 20000 });
  await p.waitForFunction(
    () => (document.getElementById("keyNow")?.textContent ?? "—") !== "—", { timeout: 20000 });
  return p.evaluate(() => ({
    shown: document.getElementById("keyNow")?.textContent ?? null,
    moved: window.__autopage.lastMove?.notes ?? 0,
  }));
};
const still = await named("photo-of-menuet.pdf");
check(still.shown === "G", `a photograph names its key before it is moved: ${still.shown}`);
check(still.moved === 0, `and nothing has been moved to find it out: ${still.moved}`);
const printed = await named("lead-sheet-in-g.pdf");
check(printed.shown === "G", `and a page with chords still answers from them: ${printed.shown}`);

/**
 * And the report says which of them answered.
 *
 * A report from a photographed page is only ever sent in to work out why
 * the page came back in the wrong key, and it could not say what key the
 * page had been read as, or where that reading came from. Three places
 * can answer — the chords as text, the chords as ink, the signature on
 * the stave — and they are not equally worth believing.
 */
await named("photo-of-lead-sheet.pdf");
const line = await p.evaluate(() => {
  document.getElementById("copyDiagBtn")?.click();
  return window.__autopage.lastDiagnostics ?? null;
});
const keyLine = (line ?? "").split("\n").find((l) => l.startsWith("key on page")) ?? "nothing";
check(/^key on page \d+: G, off the chord symbols in the picture/.test(keyLine),
  `the report says what key the page was read as, and off what: ${keyLine}`);
// And what the picture gave up, which is the only way to tell a page too
// small to read from a page this simply failed on. The picture's own size,
// not the canvas it was rendered onto: the report said "read at 2526 by
// 2067" of a page carrying a five-hundred-pixel photograph, and that is
// the number the reading was chased with for an afternoon.
check(/a picture \d+\u00d7\d+ at \d+ dpi, read at \d+\u00d7\d+/.test(keyLine),
  `how big the picture is, in its own pixels and in dots to the inch: ${keyLine}`);
// And how much of it stands behind one space of the stave, which is what
// everything read off a photograph is read off.
check(/, \d+ picture pixels to a stave space: /.test(keyLine),
  `and how much of it is behind a stave space: ${keyLine}`);
check(/: [1-9]\d* staves, [1-9]\d* words above them/.test(keyLine),
  "and how many staves it gave up, and how much writing stands above them");

// --- The player saying what the page is printed in -------------------------
//
// A page photographed from a small picture can be past reading: five hundred
// pixels across, three sharps twenty-five pixels end to end, running into
// each other and into the clef at any size. The page then reads as C major
// and the signature drawn at the front after a move names a key the page is
// not in. Nobody looking at the page is in any doubt about it; this is how
// they say so.
await named("photo-of-menuet.pdf");
const picker = await p.evaluate(() => ({
  shown: !document.getElementById("keyPrintedField")?.hidden,
  options: [...document.getElementById("keyPrinted").options].map((o) => o.value),
}));
check(picker.shown, "a page with no chords in it offers the printed key");
check(picker.options.includes("Eb") && picker.options[0] === "",
  `and offers the keys a signature can name, or none: ${picker.options.length} of them`);

const told = await p.evaluate(async () => {
  const sel = document.getElementById("keyPrinted");
  sel.value = "Eb";
  sel.dispatchEvent(new Event("change"));
  await new Promise((r) => setTimeout(r, 1500));
  return document.getElementById("keyNow")?.textContent ?? null;
});
check(told === "Eb", `what they say is what the page says at rest: ${told}`);

// A block body, so the promise is not waited on here: the move does not
// finish until the card over it has been answered, and this line used to
// wait for both and hold the answer up itself.
await p.evaluate(() => { window.__autopage.setKeyShift(2); });
await p.click("#readNo", { timeout: 5000 }).catch(() => {});
await p.waitForFunction(
  () => (document.getElementById("keyNow")?.textContent ?? "").includes("+2"), { timeout: 20000 });
// The readout changes the moment the thumb lands and the page is drawn
// after it, so what the move made of the page is not there yet. Waited for
// the way every other case here waits for it.
await p.waitForFunction(() => window.__autopage.movedOn(window.__autopage.state.page).by,
  { timeout: 30000 });
const toward = await p.evaluate(() => ({
  shown: document.getElementById("keyNow")?.textContent ?? null,
  key: window.__autopage.lastMove?.key ?? null,
  notes: window.__autopage.lastMove?.notes ?? 0,
}));
// Eb and two semitones is F, whatever this made of the page on its own.
check(toward.key === "F", `and the move goes where they said, not where it guessed: ${toward.key}`);
check(toward.shown === "F (+2)", `the readout says so too: ${toward.shown}`);
check(toward.notes > 0, `and the notes actually moved: ${toward.notes}`);

const forgotten = await p.evaluate(async () => {
  const sel = document.getElementById("keyPrinted");
  sel.value = "";
  sel.dispatchEvent(new Event("change"));
  await new Promise((r) => setTimeout(r, 1500));
  return window.__autopage.lastMove?.key ?? null;
});
check(forgotten === "A", `and taking it back hands the page back to itself: ${forgotten}`);

// --- And the page is cleaned when it is opened, not when it is moved --------
//
// The turning and flattening a photograph needs happens before anything is
// read off it, and it used to happen only inside a move, on a copy that was
// thrown away when nothing was being moved. So the page came out straight
// only after it had been put into another key, which made the cleaning look
// like part of changing key when it is what reading a photograph is.
const opened = async (file) => {
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
  // Opened in no key but its own. This suite has already put these same
  // scores into other keys, and Volti remembers the key a score was left
  // in — so without this the page comes back transposed, down the path that
  // has always cleaned it, and the one being tested never runs.
  await p.evaluate(() => localStorage.clear());
  await p.setInputFiles("#fileInput", `/workspace/autopage-app/fixtures/${file}`);
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
  await p.waitForFunction(() => window.__autopage.lastMove !== null, { timeout: 20000 });
  // The straightening happens inside the page's own render, which on a
  // photograph takes a moment longer than the first move does.
  await p.waitForTimeout(4000);
  return p.evaluate(() => window.__autopage.flattenedOn(window.__autopage.state.page));
};

const shot = await opened("photo-of-menuet.pdf");
check(shot.staves > 0,
  `a photograph is read for staves the moment it is opened, no key change asked`
  + ` for: ${JSON.stringify(shot)}`);

const drawn = await opened("menuet-in-g.pdf");
check(!Object.keys(drawn).length,
  `and an engraved page is left alone — Volti's promise there is the`
  + ` engraver's own ink: ${JSON.stringify(drawn)}`);

// --- And a page that would come out in two keys stays in its own -----------
//
// On a photograph a chord symbol is ink, and some of it cannot be made out.
// Each one that cannot used to be left exactly as printed while the rest
// were rewritten, which is right for the symbol and ruinous for the page:
// the hymn the worship team sent came back with seven symbols a semitone up
// and ten still where they were, side by side along one line. A chart in
// one key a player can read. A chart in two a player cannot, and has no way
// of telling which half to trust.
//
// fixtures/photo-of-a-chart.pdf carries a Gsus4 and an Aadd9 that this
// cannot rewrite, so it is the case in miniature.
// On a phone-sized screen, which is where this happens: how much of a
// symbol there is to read depends on how big the page is drawn, and a
// desktop window draws it big enough that the two it cannot read come back
// unread rather than half-read.
const phone = await (await b.newContext({ viewport: { width: 412, height: 900 },
  deviceScaleFactor: 3 })).newPage();
await phone.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await phone.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
await phone.evaluate(() => { localStorage.clear(); });
await phone.evaluate(() => { window.__autopage.setKeyShift(0); });
await phone.setInputFiles("#fileInput",
  `/workspace/autopage-app/fixtures/photo-of-a-chart.pdf`);
await phone.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 30000 });
await phone.waitForTimeout(3000);
await phone.evaluate(() => { window.__autopage.setKeyShift(1); });
for (let i = 0; i < 40; i++) {
  await phone.click("#readNo", { timeout: 1000 }).catch(() => {});
  if (await phone.evaluate(() => Boolean(window.__autopage.lastMove?.undone))) break;
  await phone.waitForTimeout(1000);
}
const halves = await phone.evaluate(() => ({
  undone: window.__autopage.lastMove?.undone ?? null,
  left: window.__autopage.lastMove?.left ?? 0,
  chords: window.__autopage.lastMove?.chords ?? 0,
  notes: window.__autopage.lastMove?.notes ?? 0,
  band: document.getElementById("keyBand")?.textContent ?? "",
  shown: document.getElementById("keyNow")?.textContent ?? "",
}));
// And the control names the key it is asking for, off the staves.
//
// The key it knew was read from the chord symbols as text, which a
// photograph has not got — so a photographed page named its printed key
// perfectly well at rest and, the moment anybody pressed +, stopped naming
// a key at all and showed a bare "+1". The staves had read it all along.
check(halves.shown === "Ab (+1)",
  `and the control names the key it is asking for, not the number of`
  + ` semitones: ${JSON.stringify(halves.shown)}`);
check(halves.left > 0 && halves.undone !== null,
  `a symbol this cannot rewrite takes the whole page back, rather than`
  + ` leaving it in two keys: ${halves.left} left, ${JSON.stringify(halves.undone)}`);
check(halves.chords === 0 && halves.notes === 0,
  `and nothing is claimed to have moved on it: ${halves.notes} notes,`
  + ` ${halves.chords} chords`);
check(/read it as music instead/.test(halves.band),
  `and the band sends the player the way that does work: ${JSON.stringify(halves.band)}`);

// --- Nothing threw ----------------------------------------------------------
check(!errs.length, `and the page raised nothing: ${errs.slice(0, 2).join(" | ") || "clean"}`);

console.log(bad ? `\n${bad} failed` : "\nthe app moves the page the file's own way, or says why not");
await b.close();
process.exit(bad ? 1 : 0);
