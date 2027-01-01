// Can the notes on a stave be put into another key without redrawing them?
//
// The claim this checks is a claim about music, not about PDFs: a change of
// key moves every note by the same number of stave steps. If that is true
// then transposing a page is one vertical move of the ink, and the only
// per-note work left is the ledger lines, which belong to the stave rather
// than to the note.
//
// So the test is in two halves. The first reads a score and checks it was
// read right — against the LilyPond source the fixture was engraved from,
// which is a ground truth nothing in the reader has ever seen. The second
// moves it and goes back to the pixels: is there ink where each note should
// have landed, is the old place now paper, and are the five lines still
// there and still straight.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { classifyGlyphs, glyphsOf, measureLedger, nameNotes, placeRuns, readStaff } from "../staff-shift.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => { bad++; console.log("FAIL page error:", e.message); });
await p.goto("http://localhost:8123/staff.html", { waitUntil: "networkidle" });

// ---------------------------------------------------------------- reading --
//
// fixtures/menuet-in-g.ly is the score this PDF was engraved from. Its first
// bars are "d'' g' a' b' c'' | d'' g' g'", which in the names this reader
// uses is D5 G4 A4 B4 C5 D5 G4 G4 — G major, one sharp, treble over bass.
await p.evaluate(() => window.__staff.open("fixtures/menuet-in-g.pdf"));
let got = await p.evaluate(() => window.__staff.move(0));
got = await p.evaluate(() => window.__staff.move(-3));

check(got.staves === 4, `four staves on the page: ${got.staves}`);
check(got.perStaff.length === 4, `and all four were read: ${got.perStaff.length}`);
check(got.perStaff.map((s) => s.clef).join(" ") === "treble bass treble bass",
  `clefs, from where the clef glyph sits: ${got.perStaff.map((s) => s.clef).join(" ")}`);
check(got.perStaff.every((s) => s.signature.kind === "sharp" && s.signature.count === 1),
  `one sharp on every stave: ${JSON.stringify(got.perStaff.map((s) => s.signature))}`);
check(got.perStaff.every((s) => s.fromKey === "G"), "which is G major");

const melody = got.perStaff[0].was.join(" ");
check(melody === "D5 G4 A4 B4 C5 D5 G4 G4",
  `the first bars, against the LilyPond they were engraved from: ${melody}`);

// The bass of the same fixture is one long note a bar: g g c' b, which is
// G3 G3 C4 B3 — and it is read through a bass clef, so a reader that had the
// clef wrong would be out by a sixth and would still look plausible.
check(got.perStaff[1].was.slice(0, 4).join(" ") === "G3 G3 C4 B3",
  `and the bass, through the other clef: ${got.perStaff[1].was.slice(0, 4).join(" ")}`);

// ------------------------------------------------------------------ moving --
//
// G major down three semitones is E major. The letters move G→E, two down,
// and that number is the same for every note on the page — which is the
// thing worth checking, because it is why none of this needs to understand
// what it is moving.
check(got.perStaff.every((s) => s.toKey === "E" && s.steps === -2),
  `G major down three is E major, two steps down, on every stave: ` +
  `${JSON.stringify(got.perStaff.map((s) => [s.toKey, s.steps]))}`);
check(got.notes > 30, `and every note went: ${got.notes}`);

// Back to the pixels, which is the only place the claim can be checked: the
// report says where every note went, and the report is written by the same
// code that did the moving.
const inkAt = (x, ty, across) => p.evaluate(([a, b, c]) => window.__staff.inkAt(a, b, c), [x, ty, across]);
const landedAt = async (n, s) => inkAt(n.x + n.w / 2, n.ty - s.steps * s.geometry.half, s.geometry.space);

for (const [i, s] of got.perStaff.entries()) {
  let landed = 0;
  for (const n of s.list) if (await landedAt(n, s) > 0.2) landed++;
  check(landed >= s.list.length * 0.92,
    `stave ${i}: ${landed}/${s.list.length} notes have ink where they should have landed`);
}

// And nothing was left behind. Only the notes that sat in a space are asked:
// a note on a line leaves the line behind when it goes, and a box drawn round
// a line is never paper, so those would read as "still there" for ever.
for (const [i, s] of got.perStaff.entries()) {
  const inSpaces = s.list.filter((n) => Math.abs(n.degree % 2) === 1);
  let gone = 0;
  for (const n of inSpaces) {
    if (await inkAt(n.x + n.w / 2, n.ty, s.geometry.space * 0.5) < 0.12) gone++;
  }
  check(inSpaces.length === 0 || gone === inSpaces.length,
    `stave ${i}: ${gone}/${inSpaces.length} of the places they left are paper ` +
    `(the ones that were not sitting on a line)`);
}

// The five lines are the one thing that must not have moved, and they are the
// thing the move is most likely to break: the music is lifted off them by
// rubbing them out of the copy, and a rub that takes too much leaves a dashed
// stave behind.
for (const [i, s] of got.perStaff.entries()) {
  const g = s.geometry;
  const solid = [];
  for (const y of g.lines) {
    solid.push(await p.evaluate(([y, a, z]) => window.__staff.rowInk(y, a, z),
      [y, g.musicStartX + g.space, g.x1 - g.space]));
  }
  const worst = Math.min(...solid);
  check(worst > 0.9, `stave ${i}: the five lines are still solid (thinnest ${(worst * 100).toFixed(0)}%)`);
}

// --------------------------------------------------------- the other font --
//
// A different engraver, a different music font, a different stave size and
// flats rather than sharps. Nothing in the reader names a glyph code, so if
// anything here is secretly a list of Emmentaler's numbering this is where
// it shows.
await p.evaluate(() => window.__staff.open("fixtures/nocturne-in-e-flat.pdf"));
const noc = await p.evaluate(() => window.__staff.move(2));
check(noc.staves >= 2, `the nocturne has staves too: ${noc.staves}`);
check(noc.perStaff.every((s) => s.signature.kind === "flat"),
  `read as flats, not sharps: ${JSON.stringify(noc.perStaff.map((s) => s.signature))}`);
check(noc.perStaff.every((s) => s.fromKey === "Eb"),
  `three flats is E flat: ${JSON.stringify(noc.perStaff.map((s) => s.fromKey))}`);
check(noc.perStaff.every((s) => s.toKey === "F" && s.steps === 1),
  `up a tone is F, one step up: ${JSON.stringify(noc.perStaff.map((s) => [s.toKey, s.steps]))}`);
check(noc.notes > 40, `and its notes moved: ${noc.notes}`);

// One step is half the distance of the menuet's two, so the old place and
// the new one overlap and only the landing can be checked — but the landing
// is the claim.
for (const [i, s] of noc.perStaff.entries()) {
  let landed = 0;
  for (const n of s.list) if (await landedAt(n, s) > 0.2) landed++;
  check(landed >= s.list.length * 0.92,
    `nocturne stave ${i}: ${landed}/${s.list.length} notes landed where they should`);
}

// ------------------------------------------------------------- lead sheet --
//
// One stave to a system, chord symbols over it, two verses of words under
// it, volta brackets, boxed section marks and a tempo mark whose note is set
// in the same music font as the music. Both other fixtures are piano scores,
// so until this one existed the shape most worship teams actually read had
// never been through any of it.
await p.evaluate(() => window.__staff.open("fixtures/lead-sheet-in-g.pdf"));
const lead = await p.evaluate(() => window.__staff.move(-3));
check(lead.staves === 2, `two systems, two staves: ${lead.staves}`);
check(lead.perStaff.every((s) => s.clef === "treble" && s.fromKey === "G"),
  `read as G major through a treble clef: ${JSON.stringify(lead.perStaff.map((s) => [s.clef, s.fromKey]))}`);
check(lead.notes >= 40, `and its notes moved: ${lead.notes}`);
// The words stay where they are. The chord symbols stay where they are and
// say something else — see below.
for (const [i, s] of lead.perStaff.entries()) {
  let landed = 0;
  for (const n of s.list) if (await landedAt(n, s) > 0.2) landed++;
  check(landed >= s.list.length * 0.92,
    `lead sheet stave ${i}: ${landed}/${s.list.length} notes landed where they should`);
}

// The chords move with the notes.
//
// Moving the notes and leaving the chord symbols is worse than moving
// neither: the page then says two different keys at once, and the one it
// says in letters is the one a guitarist reads. The painter is the app's
// own, on the app's own reading of the symbols, so a chart checked on this
// page is checked against what the stand will show.
check(lead.chords.found >= 3 && lead.chords.moved === lead.chords.found,
  `every chord symbol on the lead sheet moved: ${lead.chords.moved} of ${lead.chords.found}`);
const chordRow = await p.evaluate(async (g) => {
  const c = document.querySelector("canvas"), s = window.__staff.scale;
  const box = () => c.getContext("2d").getImageData(
    Math.round(g.x0 * s), Math.round((g.top - g.space * 3.4) * s),
    Math.round((g.x1 - g.x0) * s), Math.round(g.space * 2.6 * s)).data;
  await window.__staff.move(-3);
  const moved = Uint8ClampedArray.from(box());
  await window.__staff.move(0);
  const was = box();
  let diff = 0;
  for (let i = 0; i < was.length; i += 4) if (was[i] !== moved[i]) diff++;
  return diff;
}, lead.perStaff[0].geometry);
check(chordRow > 200, `and the row they are printed on was repainted: ${chordRow} pixels`);

// ------------------------------------------------- a score that is drawn --
//
// Some charts have no music font at all. The one that sent us looking was
// from SongSelect, built in a browser by jsPDF: the words and the chord
// symbols are text and everything else — the stave, the clef, the key
// signature, every notehead — is drawn. It opened, read nothing, and said
// the notes were not glyphs, which was true and useless.
//
// That chart belongs to its publisher, so tools/make-drawn-score.py writes
// one of the same shape and this checks it back. The degrees are the ones
// the generator put there, which makes this the only test here whose answer
// was decided before the PDF existed.
const TUNE = [2, 4, 6, 4, 2, 0, 2, 4, 6, 8, 7, 5, 2, 4, 6, 7];
await p.evaluate(() => window.__staff.open("fixtures/drawn-score-in-g.pdf"));
const drawn = await p.evaluate(() => window.__staff.move(-3));
check(drawn.drawn === true, `read as a drawn score, not a set one: ${drawn.musicFont}`);
check(drawn.staves === 2 && drawn.perStaff.length === 2, `two staves: ${drawn.staves}`);
check(drawn.perStaff.every((s) => s.clef === "treble"),
  `a clef seven spaces tall is a treble clef: ${JSON.stringify(drawn.perStaff.map((s) => s.clef))}`);
check(drawn.perStaff.every((s) => s.signature.kind === "sharp" && s.signature.count === 1),
  `one sharp, and the time signature beside it is not a second one: ` +
  `${JSON.stringify(drawn.perStaff.map((s) => s.signature))}`);
check(drawn.perStaff.every((s) => s.fromKey === "G" && s.toKey === "E" && s.steps === -2),
  `G major down three is E major, two steps: ${JSON.stringify(drawn.perStaff.map((s) => [s.fromKey, s.toKey, s.steps]))}`);
for (const [i, s] of drawn.perStaff.entries()) {
  const got = s.list.map((n) => n.degree).join(",");
  check(got === TUNE.join(","), `stave ${i} reads the degrees it was drawn with: ${got}`);
}
for (const [i, s] of drawn.perStaff.entries()) {
  let landed = 0;
  for (const n of s.list) if (await landedAt(n, s) > 0.2) landed++;
  check(landed === s.list.length, `drawn stave ${i}: ${landed}/${s.list.length} notes landed where they should`);
}

// A beam that lies along a stave line has to come back a beam.
//
// The lines are lifted out of the music before it moves, and what used to
// decide which ink was the line and which was something crossing it was
// whether there was ink above the pixel and ink below it. Between two stems
// a beam has neither — paper above, paper below — so it went with the line
// and came back as a grey smear, and on semiquavers that is the beam that
// says they are semiquavers. The fixture hangs one off the pair at 10 and
// 11, along the bottom line; the slice measured here is between the two
// stems, on the row the line runs down.
const beamWas = await p.evaluate(async () => {
  await window.__staff.move(0);
  return window.__staff.inkIn(385, 161.5, 400, 162);
});
const beamNow = await p.evaluate(async () => {
  await window.__staff.move(-3);
  return window.__staff.inkIn(385, 166.5, 400, 167);
});
check(beamWas > 30 && beamNow >= beamWas * 0.9,
  `a beam lying along a stave line is still solid after the move: ${beamNow} of ${beamWas}`);

// And it is solid ink, not the grey a resampled copy leaves.
//
// A step is half a space, and half a space is rarely a whole number of
// pixels. Dropping the band by two and a half pixels does not move it, it
// resamples it: every horizontal edge is mixed across two rows at half
// strength, and because the band goes back on with multiply, half strength
// is grey. Nothing is missing and nothing is in the wrong place, and the
// page still comes back looking like a bad photocopy. So the drop is rounded
// to whole pixels first, and this counts the rows of the beam that are
// properly black before and after a move of one step — which at this size is
// seven and a half pixels, the worst case there is.
const solidRows = (ty0, ty1) => p.evaluate(([a, z]) => {
  const c = document.querySelector("canvas"), s = window.__staff.scale;
  const g = c.getContext("2d");
  let rows = 0;
  for (let y = Math.round(a * s); y < Math.round(z * s); y++) {
    const d = g.getImageData(Math.round(385 * s), y, Math.round(15 * s), 1).data;
    let solid = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 40) solid++;
    if (solid >= d.length / 4 - 5) rows++;
  }
  return rows;
}, [ty0, ty1]);
await p.evaluate(() => window.__staff.move(0));
const rowsWas = await solidRows(160, 164);
await p.evaluate(() => window.__staff.move(2));
const rowsNow = await solidRows(157, 161);
check(rowsWas >= 4 && rowsNow === rowsWas,
  `and as black after a move of half a pixel: ${rowsNow} solid rows of ${rowsWas}`);

// A key signature takes the room there is, not the room it wants.
//
// One sharp becomes six flats on the way from G to G flat. The box that
// rubs out the old signature was cut to what the new one wanted, so it took
// the time signature beside it with it and reached on into the first bar. A
// key change that deletes the music is worse than one that is tight to read.
const crowded = await p.evaluate(async () => {
  const c = document.querySelector("canvas"), s = window.__staff.scale;
  // From the time signature to past the first note, which is nothing to do
  // with the key signature and must come through untouched.
  const box = () => c.getContext("2d").getImageData(
    Math.round(97 * s), Math.round(138 * s), Math.round(38 * s), Math.round(28 * s)).data;
  await window.__staff.move(0);
  const was = Uint8ClampedArray.from(box());
  const report = await window.__staff.move(-1);
  const now = box();
  let diff = 0;
  for (let i = 0; i < was.length; i += 4) if (was[i] !== now[i]) diff++;
  return { diff, count: report.perStaff[0].toSignature.count };
});
check(crowded.count === 6, `G flat wants six flats where one sharp stood: ${crowded.count}`);
check(crowded.diff === 0,
  `and takes none of the time signature or the first bar: ${crowded.diff} pixels changed`);

// A move of no steps leaves the music exactly as it was.
//
// A semitone down from G is G flat, and the two keys share their letters, so
// not one note changes place. The band was lifted, rubbed out and put back
// in the same place anyway, and every rule in there that is not perfect
// spent that pass damaging the page — a slur grazing a stave line came back
// nicked by a move that moved nothing. The signature changes and the
// accidentals are worked out again; nothing else is touched.
const zeroStep = await p.evaluate(async () => {
  const box = () => {
    const c = document.querySelector("canvas"), s = window.__staff.scale;
    return c.getContext("2d").getImageData(
      Math.round(200 * s), Math.round(130 * s), Math.round(320 * s), Math.round(60 * s)).data;
  };
  await window.__staff.move(0);
  const was = Uint8ClampedArray.from(box());
  const report = await window.__staff.move(-1);
  const now = box();
  let diff = 0;
  for (let i = 0; i < was.length; i += 4) if (was[i] !== now[i]) diff++;
  return { diff, key: report.perStaff[0].toKey, steps: report.perStaff[0].steps };
});
check(zeroStep.key === "Gb" && zeroStep.steps === 0,
  `a semitone down from G is G flat and no steps: ${zeroStep.key} ${zeroStep.steps}`);
check(zeroStep.diff === 0,
  `and the music is left exactly as it was: ${zeroStep.diff} pixels changed`);

// And a mark resting against a line does not bring the line with it.
//
// Where something rests on a line the two are one run of ink, and a rule
// that keeps whatever is thicker than a line keeps the line's rows as well
// — so a sliver of stave travelled down with it and sat on the mark's
// shoulder. Under every slur and half the noteheads of a real chart, which
// is what a page that is subtly wrong everywhere looks like. The fixture
// tucks a thin bar under the bottom line between two notes; it has to land
// no thicker than it started.
const restingWas = await p.evaluate(async () => {
  await window.__staff.move(0);
  return window.__staff.inkIn(257, 162, 269, 163.2);
});
const restingNow = await p.evaluate(async () => {
  await window.__staff.move(-3);
  return window.__staff.inkIn(257, 166.3, 269, 168.6);
});
check(restingWas > 50 && restingNow >= restingWas * 0.9 && restingNow <= restingWas * 1.25,
  `a mark resting on a line leaves the line behind: ${restingNow} of ${restingWas}`);

// A curve above a lyric rule comes down in one piece.
//
// Marks that stay put are lifted off under a rectangle, and for anything
// that is not a word that rectangle was a fixed two and a half spaces tall —
// around a rule half a space tall. It reached up through the curve above it,
// so a piece of the curve was held back while the rest went down a step, and
// a slur in two pieces at two heights reads as a broken slur. A drawn mark
// has a height of its own in the file, and that is what its guard is now.
const curveWas = await p.evaluate(async () => {
  await window.__staff.move(0);
  return window.__staff.inkIn(172, 169, 234, 173);
});
const curveNow = await p.evaluate(async () => {
  await window.__staff.move(-3);
  return window.__staff.inkIn(172, 174, 234, 178);
});
check(curveWas > 100 && curveNow >= curveWas * 0.95,
  `a curve over a lyric rule moves whole: ${curveNow} of ${curveWas}`);

// And the stem it hangs off is not turned.
//
// The lower of the pair crosses the middle line on the way down, so the rule
// says its stem should now point the other way — and it is the rule that is
// wrong here, because the beam is drawn from where the stem ends. Turning it
// leaves a stem standing on its own above the stave with its beam still
// lying under it. Whether a beam is there was read by how far the ink spread
// either side of the stem's end, which a stave line does too; it is read now
// by how thick that ink is, which only a beam is.
const drawnStems = drawn.perStaff.reduce((a, s) => a + s.stemsTurned, 0);
const drawnLeft = drawn.perStaff.reduce((a, s) => a + s.stemsLeft, 0);
check(drawnStems === 0 && drawnLeft >= 2,
  `a stem with a beam at the end of it is left alone: ${drawnStems} turned, ${drawnLeft} left`);

// ------------------------------------- a key signature is not music --
//
// A sharp is 1.11 spaces across in this font and a notehead 1.30, so a sharp
// is 0.85 of a head — inside the window that says "near enough the same
// width to be another kind of notehead". It held for one sharp and for two,
// because a key signature has to reach three before it sits on three
// different degrees, which is the other half of that test. From A major on,
// the sharp was called a notehead; the first notehead on the stave was then
// the first sharp of the key signature; the window the signature is read in
// runs from the clef to the first notehead, so it was empty. Every piano
// part in A, E or B came back reading as C.
//
// Where a mark stands does not depend on the font. A key signature is
// written once, at the head of the stave, and a notehead that never gets
// past the first fifth of one is a stave with no music on it.
await p.evaluate(() => window.__staff.open("fixtures/piano-in-e.pdf"));
const fourSharps = await p.evaluate(async () => {
  const r = await window.__staff.move(1);
  return {
    keys: [...new Set(r.perStaff.map((s) => s.fromKey))],
    steps: [...new Set(r.perStaff.map((s) => s.steps))],
    to: [...new Set(r.perStaff.map((s) => s.toKey))],
    notes: r.notes,
  };
});
check(fourSharps.keys.length === 1 && fourSharps.keys[0] === "E",
  `four sharps is E, on every stave of the page: ${fourSharps.keys.join(" ")}`);
check(fourSharps.to[0] === "F" && fourSharps.steps[0] === 1,
  `so a semitone up is F, one step: ${fourSharps.to.join(" ")} ${fourSharps.steps.join(" ")}`);
check(fourSharps.notes > 100 && fourSharps.notes < 130,
  `and the sharps are not counted among the notes: ${fourSharps.notes}`);

// ------------------------------------- the signs beside the notes --
//
// A key signature is replaced; the accidentals in the music have to be
// worked out one at a time, because what each says depends on the key it
// is read in. The arithmetic for that is exact and, taken literally, writes
// things nobody wants to read: in E flat, up a semitone into E, B natural
// comes out as B sharp and E natural as E sharp, and a sharp already in the
// music comes out as a double sharp, for which there is no sign at all — so
// nothing was written and the note was left sounding wrong.
//
// Each of those is a plain note one letter along. The spelling with the
// fewest accidentals is the one the page gets, and the note itself goes the
// extra step: "제자리 있는 음표를 한칸만 올리고 플랫은 제자리로 바꿔줘".
await p.evaluate(() => window.__staff.open("fixtures/accidentals-in-e-flat.pdf"));
const SIGN = { "-1": "flat", "0": "natural", "1": "sharp" };
const spelling = async (by) => {
  const r = await p.evaluate(async (s) => await window.__staff.move(s), by);
  return {
    key: r.perStaff[0].toKey,
    steps: r.perStaff[0].steps,
    // The second system, which has no time signature to stop the key
    // signature running into: the tightest room on the page.
    geometry: (r.perStaff[1] ?? r.perStaff[0]).geometry,
    signs: r.perStaff.flatMap((st) => st.signs.map((g) => ({ ...g, lines: st.geometry.lines, weight: st.geometry.weight }))),
  };
};
const said = (g) => `${g.letter}${g.was === 0 ? "" : g.was > 0 ? "#" : "b"}`
  + ` ${g.to === null ? "(key)" : SIGN[String(g.to)] ?? g.to}`
  + (g.extra ? (g.extra > 0 ? " up" : " down") : "");

const semitoneUp = await spelling(1);
check(semitoneUp.key === "E" && semitoneUp.steps === 0,
  `a semitone up from E flat is E, and no note changes letter: ${semitoneUp.key} ${semitoneUp.steps} steps`);
const upSaid = semitoneUp.signs.map(said).sort().join(", ");
// The flat becomes a natural where it stands; the two naturals keep their
// natural and go up a step; the sharpened fourth stays put and sharpens; and
// the flat the key already gave still gets a sign of its own, because a note
// the reader just saw marked must not come back bare.
const upWant = ["Db natural", "A sharp", "B natural up", "E natural up",
  "Bb natural"].sort().join(", ");
check(upSaid === upWant, `and each sign is the one a player would rather read: ${upSaid}`);

// Which way a head went, read off the page: the half-space band above it
// and the half-space band below. A head that has gone up leaves the lower
// band empty, one that has gone down leaves the upper band empty, and one
// that stayed fills both. Neither band ever holds a stave line, whether
// the note sits on a line or in a space.
const whichWay = async (g) => {
  const band = await p.evaluate(([x0, x1, ty, half]) => ({
    above: window.__staff.inkIn(x0, ty - half * 0.9, x1, ty - half * 0.3),
    below: window.__staff.inkIn(x0, ty + half * 0.3, x1, ty + half * 0.9),
  }), [g.nx + g.nw * 0.2, g.nx + g.nw * 0.8, g.ty, g.half]);
  if (g.extra > 0) return band.below < 8 && band.above > 40;
  if (g.extra < 0) return band.above < 8 && band.below > 40;
  return band.above > 40 && band.below > 40;
};

// Is there a sign beside the note, on the page, where the note now is?
//
// A note that carried one must carry one, whatever the new key signature
// says: the old mark is rubbed out whether anything replaces it or not, so
// a decision to write nothing leaves the note looking as though it was
// never altered. "플랫있던곳은 제자리 기호 붙여야 하는데 여전히 안붙어있음".
const signBeside = async (g) => await p.evaluate(([x, w, ty, half, extra]) =>
  window.__staff.inkIn(x - 0.3, ty - extra * half - half * 1.6,
    x + w + 0.3, ty - extra * half + half * 1.6),
  [g.x, g.nw * 0.75, g.ty, g.half, g.extra]);

// The note really goes. A head half a space from where its neighbours
// landed is a head that had to be lifted off the page on its own.
const landed = [];
for (const g of semitoneUp.signs) landed.push(await whichWay(g));
check(landed.length === 5 && landed.every(Boolean),
  `and the head is where the spelling put it: ${landed.filter(Boolean).length} of ${landed.length}`);

const marked = [];
for (const g of semitoneUp.signs) marked.push(await signBeside(g) > 80);
check(marked.length === 5 && marked.every(Boolean),
  `and every note that had a sign has one: ${marked.filter(Boolean).length} of ${marked.length}`);

// The new sign goes inside the space the old one took, against the left of
// it, so that the gap to the notehead is never smaller than the engraver
// left. A sign that is wider than the one it replaces goes against the
// right of that space instead, and overruns on the side away from the note.
// "제자리표가 좀 넓어서 그런지 음표를 약간 가리네".
const placed = await p.evaluate(async () => {
  const sh = await import("/staff-shift.js");
  const s = 10;
  return {
    narrow: sh.signAt({ inkL: 100, inkW: s * 0.9 }, "natural", s) - 100,
    same: sh.signAt({ inkL: 100, inkW: s * 0.54 }, "natural", s) - 100,
    wider: sh.signAt({ inkL: 100, inkW: s * 0.6 }, "sharp", s) - 100,
  };
});
check(Math.abs(placed.narrow - 2.7) < 0.01 && Math.abs(placed.same - 2.7) < 0.01,
  `a natural goes against the left of what the old sign took: ${placed.narrow} ${placed.same}`);
check(placed.wider < 0.8,
  `and a wider sign overruns away from the note: ${placed.wider.toFixed(2)} of ten`);

// And there is daylight between the sign and the note.
//
// The nearest mark to a note's left is its sign, and the gap between them
// is what the engraver left. Measured in the notehead's own band, so that a
// slur or a beam a space above does not read as ink all the way across.
const clearOfNote = async (g) => await p.evaluate(
  ([nx, ty, half, extra, lines, weight]) => {
    const c = document.querySelector("canvas");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const thick = Math.max(1, Math.round(weight * 3)) + 1;
    const online = (yy) => lines.some((ly) => Math.abs(yy - ly * 3) <= thick);
    const y = (ty - extra * half) * 3;
    const y0 = Math.round(y - half * 3 * 0.85), y1 = Math.round(y + half * 3 * 0.85);
    const inked = (x) => {
      let n = 0;
      for (let yy = y0; yy <= y1; yy++) if (!online(yy) && d[(yy * c.width + x) * 4] < 150) n++;
      return n >= 2;
    };
    const stop = Math.round((nx - half * 2 * 2) * 3);
    let x = Math.round(nx * 3) + 2;
    while (x > stop && inked(x)) x--;
    let blank = 0;
    while (x > stop && !inked(x)) { blank++; x--; }
    return blank / (half * 2 * 3);
  }, [g.nx, g.ty, g.half, g.extra, g.lines, g.weight]);

await p.evaluate(async () => await window.__staff.move(1));
const roomUp = [];
for (const g of semitoneUp.signs) roomUp.push(await clearOfNote(g));
check(roomUp.length === 5 && roomUp.every((r) => r >= 0.2),
  `and daylight between the sign and the note: ${roomUp.map((r) => r.toFixed(2)).join(" ")} of a space`);

// A slur over an accidental is not cut when the accidental is rubbed out.
//
// What the old sign says is wrong in the new key, so it goes whatever
// replaces it — and what went was its box, two spaces wide and nearly four
// tall, whited and the lines drawn back across it. Everything else inside
// went too: on a real chart that was a bite out of the beam over every
// sign in the music. The mark is rubbed out now, not the box.
const overSign = semitoneUp.signs.find((g) => g.letter === "A");
const slurOver = overSign ? await p.evaluate(async ([x, w, ty, half]) => {
  await window.__staff.move(0);
  const was = window.__staff.inkIn(x - 0.3, ty - half * 4.2, x + w + 0.3, ty - half * 2.6);
  await window.__staff.move(1);
  return { was, now: window.__staff.inkIn(x - 0.3, ty - half * 4.2, x + w + 0.3, ty - half * 2.6) };
}, [overSign.x, overSign.nw, overSign.ty, overSign.half]) : null;
check(slurOver && slurOver.was > 40 && slurOver.now >= slurOver.was * 0.85,
  `a slur over an accidental survives rubbing the accidental out:`
  + ` ${slurOver ? slurOver.now : "?"} of ${slurOver ? slurOver.was : "?"}`);


// The same when the whole stave is moving too, which is the harder case:
// the head has to be found where the band has just put it.
const threeUp = await spelling(6);
const nudgedThere = threeUp.signs.filter((g) => g.extra).length;
const whereB = threeUp.signs.find((g) => g.letter === "B");
const bLanded = whereB ? await p.evaluate(([x, ty, half, steps]) => ({
  moved: window.__staff.inkAt(x, ty - half * (steps + 1), 1.1),
  band: window.__staff.inkAt(x, ty - half * steps, 1.1),
}), [whereB.nx + whereB.nw / 2, whereB.ty, whereB.half, threeUp.steps]) : null;
check(nudgedThere === 1 && bLanded && bLanded.moved > bLanded.band,
  `a step of its own on top of the stave's three: ${bLanded ? bLanded.moved.toFixed(2) : "?"}`
  + ` where the spelling puts it, ${bLanded ? bLanded.band.toFixed(2) : "?"} where the band did`);

// And a double sharp is never asked for.
const everyKey = await p.evaluate(async () => {
  const sh = await import("/staff-shift.js");
  let worst = 0, doubles = 0;
  for (const key of ["C", "G", "D", "A", "E", "B", "F", "Bb", "Eb", "Ab", "Db", "Gb"]) {
    for (let by = -11; by <= 11; by++) {
      const { steps } = sh.plan(key, by);
      for (const letter of "CDEFGAB") for (const sign of [-1, 0, 1]) {
        const to = sh.bestSpelling(letter, sign, by, steps);
        worst = Math.max(worst, Math.abs(to.sign));
        if (Math.abs(to.sign) > 1) doubles++;
      }
    }
  }
  return { worst, doubles };
});
check(everyKey.worst <= 1 && everyKey.doubles === 0,
  `no note in any key needs two signs to spell: worst is ${everyKey.worst}`);

// The same going down, which is where the flats are.
//
// A chart in G lowered a semitone is in G flat, and the letters do not
// change — so every flat already in the music has to be respelt, and in a
// sharp key the key signature is no help in reading one: its glyphs are
// sharps. The page is also where the rest of the trouble is. The note on
// the first beat of a system carries its sign in the only gap the stave
// has, between the key signature and the note itself; a note that comes
// down off a ledger line leaves the line behind; and six flats have to go
// where one sharp stood.
await p.evaluate(() => window.__staff.open("fixtures/accidentals-in-g.pdf"));
const semitoneDown = await spelling(-1);
check(semitoneDown.key === "Gb" && semitoneDown.steps === 0,
  `a semitone down from G is G flat, and no note changes letter: ${semitoneDown.key} ${semitoneDown.steps} steps`);
const downSaid = semitoneDown.signs.map(said).sort().join(", ");
const downWant = ["F natural down", "Eb natural down", "Bb natural down",
  "C# natural", "Ab natural down"].sort().join(", ");
check(downSaid === downWant, `and a flat in a sharp key is read as a flat: ${downSaid}`);

// Five, not four. The A flat is on the first note of its system.
check(semitoneDown.signs.length === 5,
  `the sign on the first note of a system is one of the music: ${semitoneDown.signs.length} of 5`);

const fell = [];
for (const g of semitoneDown.signs) fell.push(await whichWay(g));
check(fell.length === 5 && fell.every(Boolean),
  `and each head came down with its spelling: ${fell.filter(Boolean).length} of ${fell.length}`);

const stillMarked = [];
for (const g of semitoneDown.signs) stillMarked.push(await signBeside(g) > 80);
check(stillMarked.length === 5 && stillMarked.every(Boolean),
  `and going down too: ${stillMarked.filter(Boolean).length} of ${stillMarked.length} notes keep a sign`);

await p.evaluate(async () => await window.__staff.move(-1));
const roomDown = [];
for (const g of semitoneDown.signs) roomDown.push(await clearOfNote(g));
check(roomDown.length === 5 && roomDown.every((r) => r >= 0.2),
  `and daylight there as well: ${roomDown.map((r) => r.toFixed(2)).join(" ")} of a space`);


// The ledger line the A flat was sitting on. Its note is a step lower now
// and nothing else on that stave moved, so the line has nobody left to
// belong to.
//
// It must not be left where it was, and it must not come along either: the
// ledger runs through the notehead, so the two are one piece of ink and the
// rule that keeps whatever passes through a line keeps a stub of ledger on
// each side of the head.
const onLedger = semitoneDown.signs.find((g) => g.letter === "A");
const ledger = onLedger ? await p.evaluate(async ([nx, nw, ty, half]) => {
  await window.__staff.move(0);
  const was = window.__staff.inkIn(nx - nw * 0.4, ty - half * 0.4, nx - nw * 0.1, ty + half * 0.4);
  await window.__staff.move(-1);
  return {
    was,
    left: window.__staff.inkIn(nx - nw * 0.4, ty - half * 0.4, nx - nw * 0.1, ty + half * 0.4),
    came: window.__staff.inkIn(nx + nw * 1.02, ty + half * 0.65, nx + nw * 1.45, ty + half * 1.35),
  };
}, [onLedger.nx, onLedger.nw, onLedger.ty, onLedger.half]) : null;
check(ledger && ledger.was > 6 && ledger.left === 0 && ledger.came === 0,
  `the ledger line stays behind and does not follow: ${ledger ? ledger.was : "?"} before,`
  + ` ${ledger ? ledger.left : "?"} left, ${ledger ? ledger.came : "?"} followed`);

// The old flat goes entirely.
//
// A flat is a stem with a bowl hung off the bottom of it, so nearly all its
// ink is above the note it belongs to and it stands taller than a sharp or
// a natural. The box that rubs one out reached up one and three quarter
// spaces, which stopped two pixels short of the top of every flat on the
// page and left a tick of each one behind.
const tip = semitoneDown.signs.find((g) => g.letter === "A");
const tips = tip ? await p.evaluate(async ([x0, x1, ty, space]) => {
  await window.__staff.move(0);
  const was = window.__staff.inkIn(x0, ty - space * 2.0, x1, ty - space * 1.7);
  await window.__staff.move(-1);
  return { was, now: window.__staff.inkIn(x0, ty - space * 2.0, x1, ty - space * 1.7) };
}, [tip.x, tip.x + tip.nw * 0.5, tip.ty, tip.half * 2]) : null;
check(tips && tips.was > 4 && tips.now === 0,
  `and the top of the old flat goes with it: ${tips ? tips.was : "?"} before, ${tips ? tips.now : "?"} after`);

// A mark drawn with the key signature's own glyph is that sign, however
// wide the file says it is.
//
// The width test is there to throw out a rest that happened to line up with
// a notehead: a rest is about two spaces wide and a sign about one. But the
// widths in the file are not always the mark's — Finale sets a line of music
// as runs of text and gives back the run's share of the width, so on one
// chart the three flats of the key signature came back as 1.01, 1.01 and
// 0.85 spaces and the single flat in the music as 1.49. It was thrown out
// for being a rest, and the note under it kept a flat that now meant
// something else.
const byCode = await p.evaluate(async () => {
  const sh = await import("/staff-shift.js");
  const space = 10;
  const staff = { top: 60, bottom: 100, space, half: space / 2, weight: 1, x0: 0, x1: 500 };
  const read = { accidentalCode: 98, signature: { kind: "flat", count: 3 }, musicStartX: 0 };
  const notes = [{ x: 60, ty: 90, w: 7, degree: 2, letter: "B", octave: 4, alter: 0 }];
  const music = { musicFont: "M", heads: new Set([1]) };
  const wide = { code: 98, font: "M", x: 40, ty: 90, w: space * 1.49 };
  const found = (g) => sh.findAccidentals(staff, read, notes, [g], music, [staff], null);
  return {
    key: found(wide).map((a) => a.sign),
    other: found({ ...wide, code: 99 }).length,
    narrow: found({ ...wide, code: 99, w: space * 0.8 }).length,
  };
});
check(byCode.key.length === 1 && byCode.key[0] === -1,
  `the key signature's own glyph is that sign at any width: ${JSON.stringify(byCode.key)}`);
check(byCode.other === 0 && byCode.narrow === 1,
  `and a glyph it has never seen is still measured: ${byCode.other} wide, ${byCode.narrow} narrow`);

// Which of the three signs it is, read off its shape rather than its width.
//
// Width cannot do it. Across the two fonts in these fixtures and the one on
// the chart this came from, a natural measures 0.66 to 0.80 of a space, a
// flat 0.79 to 0.80, and a sharp 1.09 — so a threshold that tells a natural
// from a sharp in one font reads the other's naturals as sharps, which is a
// note moved a semitone too far. A sharp is two uprights crossed by two
// bars and reads the same upside down; a natural is two uprights joined by
// two bars, the left one high and the right one low.
const shapes = await p.evaluate(async () => {
  await window.__staff.open("fixtures/accidentals-in-g.pdf");
  const r = await window.__staff.move(-1);
  const sh = await import("/staff-shift.js");
  const c = document.querySelector("canvas");
  await window.__staff.move(0);
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const pixels = { data: d, width: c.width, height: c.height, scale: 3 };
  const out = {};
  for (const s of r.perStaff) {
    const staff = { bottom: s.geometry.bottom, half: s.geometry.half, space: s.geometry.space };
    for (const g of s.signs) {
      const shape = sh.signShape(pixels, { x: g.x, ty: g.ty, w: g.nw * 0.8 }, staff, g.nx - 0.5);
      out[`${g.letter}${g.was > 0 ? "#" : g.was < 0 ? "b" : "n"}`] =
        { ups: shape.uprights, offset: Number(shape.offset.toFixed(2)) };
    }
  }
  return out;
});
check(shapes.Fn && shapes.Fn.ups === 2 && shapes.Fn.offset > 0.12,
  `a natural's uprights are offset: ${JSON.stringify(shapes.Fn)}`);
check(shapes["C#"] && shapes["C#"].ups === 2 && shapes["C#"].offset < 0.12,
  `a sharp's are level: ${JSON.stringify(shapes["C#"])}`);
check(shapes.Eb && shapes.Eb.ups === 1,
  `and a flat has one: ${JSON.stringify(shapes.Eb)}`);
await p.evaluate(() => window.__staff.open("fixtures/accidentals-in-g.pdf"));
const backDown = await spelling(-1);
check(backDown.signs.length === 5, `(the page is back where the checks left it: ${backDown.signs.length})`);

// And the six flats go where one sharp stood.
//
// The room a single sharp was printed in is a sixth of what six flats would
// like, and the answer was to set them closer together — close enough, on a
// system with no time signature to stop at, that they were printed on top of
// one another and the key came out as a black smudge. They are drawn smaller
// as well as closer now: small flats in a row say what the key is.
const keyMarks = await p.evaluate((g) => {
  const c = document.querySelector("canvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const thick = Math.max(1, Math.round(g.weight * 3));
  const online = (y) => g.lines.some((ly) => Math.abs(y - ly * 3) <= thick);
  const yTop = Math.round((g.top - g.space * 1.4) * 3), yBot = Math.round((g.bottom + g.space * 1.4) * 3);
  let runs = 0, was = false;
  for (let x = Math.round(g.keyX * 3); x <= Math.round(g.musicStartX * 3); x++) {
    let n = 0;
    for (let y = yTop; y <= yBot; y++) {
      if (!online(y) && d[(y * c.width + x) * 4] < 128) n++;
    }
    const on = n >= 2;
    if (on && !was) runs++;
    was = on;
  }
  return runs;
}, semitoneDown.geometry);
check(keyMarks >= 4,
  `six flats where one sharp stood are six flats, not a smudge: ${keyMarks} marks across`);

// And a slur that runs through a word's guard is not taken with the word.
//
// Trimming a guard to the ink in it is not enough when something else runs
// through the middle of it. The words under a stave are pinned so they stay
// where they are, and a slur passing over them is inside their guards: its
// own pixels were rubbed out of the music that moved and laid back down
// where they had been, so the curve came back with a gap in it and a stray
// piece sitting below.
//
// The fixture puts a long slur under the notes with a lyric line close
// under it, which is the shape the real chart has. What the move must not
// do is break the page into more pieces than it found.
await p.evaluate(() => window.__staff.open("fixtures/slur-over-words-in-g.pdf"));
const underStave = async (step) => await p.evaluate(async (step) => {
  await window.__staff.move(step);
  const sh = await import("/staff-shift.js");
  const c = document.querySelector("canvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const st = sh.findStaves(d, c.width, c.height, 3)[0];
  const y0 = Math.round((st.bottom + st.space * 0.5) * 3);
  const y1 = Math.round((st.bottom + st.space * 3.2) * 3);
  const x0 = Math.round(st.x0 * 3), x1 = Math.round(st.x1 * 3);
  const w = x1 - x0, h = y1 - y0;
  const seen = new Uint8Array(w * h);
  const dark = (x, y) => d[((y + y0) * c.width + (x + x0)) * 4] < 250;
  let pieces = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (seen[y * w + x] || !dark(x, y)) continue;
    pieces++;
    const stack = [x, y];
    seen[y * w + x] = 1;
    while (stack.length) {
      const qy = stack.pop(), qx = stack.pop();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = qx + dx, ny = qy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (seen[ny * w + nx] || !dark(nx, ny)) continue;
        seen[ny * w + nx] = 1;
        stack.push(nx, ny);
      }
    }
  }
  return pieces;
}, step);
const slurWas = await underStave(0);
const slurNow = await underStave(-3);
check(slurWas > 4 && slurNow <= slurWas + 1,
  `a slur over the words is not cut up by them: ${slurNow} pieces of ink under the stave, from ${slurWas}`);

// --------------------------------------------- a photograph of a page --
//
// Everything above reads a PDF that was written as music. A scan is one
// photograph and nothing else, and two things about the picture stop the
// finders cold: the ink comes back grey rather than black, so a test for
// "darker than 128" finds nothing, and the page leans, so a stave line
// drifts across four rows and none of them is solid.
//
// The scans that sent us looking belong to their publishers, so
// tools/make-scanned-score.mjs photographs our own menuet: grey ink on grey
// paper, a lean of a seventh of a degree, noise, and JPEG. Nothing is read
// off the notes here — only that the staves can be found at all, which is
// where a photograph starts.
const engravedNotes = (await p.evaluate(async () => {
  await window.__staff.open("fixtures/menuet-in-g.pdf");
  return window.__staff.move(-3);
})).perStaff;

await p.evaluate(() => window.__staff.open("fixtures/scanned-menuet.pdf"));
const photo = await p.evaluate(async () => {
  const m = await import("./staff-shift.js");
  const s = await import("./scan.js");
  await window.__staff.move(0);
  const c = document.querySelector("canvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  return { raw: m.findStaves(d, c.width, c.height, window.__staff.scale).length,
    photographed: s.looksPhotographed(d), paper: s.paperLevel(d), cut: s.inkCut(d) };
});
check(photo.raw === 0, `a photographed page gives up no staves as it stands: ${photo.raw}`);
check(photo.photographed === true,
  `and it is known for a photograph by how much of it is neither ink nor paper`);
check(photo.cut > 150 && photo.cut < photo.paper,
  `the ink is read against the page's own paper: ${photo.cut} of ${photo.paper}`);

const scanned = await p.evaluate(() => window.__staff.move(-3));
check(scanned.staves >= 3,
  `cleaned up, the staves are found: ${scanned.staves} of the 4 on the page`);
check(scanned.scan?.straightened === true,
  `by levelling it: ${JSON.stringify(scanned.scan)}`);
check(scanned.notes > 0 && !scanned.why,
  `and its notes move: ${scanned.notes} of ${scanned.scan.heads.length} found`
  + `${scanned.why ? ` — ${scanned.why}` : ""}`);

/**
 * And they land a step along, read back off the photograph.
 *
 * Not from what the mover says it did — from the page afterwards, by the
 * same finder that read it before, which is the only way to know that a
 * notehead erased and drawn again is a notehead at all. Down a minor
 * third is two steps down, and every head that is still found has to be
 * two degrees lower than the head that was nearest its column before.
 */
const after = await p.evaluate(async () => {
  const m = await import("./staff-shift.js");
  const c = document.querySelector("canvas");
  const g = c.getContext("2d", { willReadFrequently: true });
  const im = g.getImageData(0, 0, c.width, c.height);
  const r = window.__staff.report();
  const sc = window.__staff.scale;
  // Cleaned again, because the finder reads a cleaned scan and the canvas
  // is the photograph: its ink is two thirds of its paper and a finder
  // looking for black finds none of it. Levelled again too, which is a
  // no-op on a page that has already been put straight.
  const again = m.cleanScanFor(im.data, c.width, c.height, sc);
  const out = [];
  for (const [i, st] of (again?.staves ?? []).entries()) {
    for (const hd of m.findHeadsOn(again.pixels, c.width, c.height, sc, st)) {
      out.push({ ...hd, staff: i });
    }
  }
  const keys = (again?.staves ?? []).map((st, i) => {
    const hd = out.filter((o) => o.staff === i);
    const sig = m.readSignatureOn(again.pixels, c.width, c.height, sc, st, hd);
    return sig?.signature?.count !== undefined && sig.kind
      ? { clef: sig.kind, ...sig.signature } : null;
  });
  return { out, keys, signs: r.signs ?? 0,
    // How far right each stave's music was pushed to make room for the new
    // signature. The reading describes the page that went in; the page that
    // came out has its music this much further along.
    push: (r.perStaff ?? []).map((st) => st.push ?? 0) };
});
const stepped = after.out.filter((a) => scanned.scan.heads.some((b) =>
  b.staff === a.staff && Math.abs(b.x + (after.push[a.staff] ?? 0) - a.x) < b.space * 0.4
  && b.degree - a.degree === 2));
/**
 * And the sign at the front says the new key, read off the page the same way.
 *
 * The signature is the one thing here that is not moved but drawn: two
 * flats do not become three sharps by sliding along. So the only honest
 * check is to read the drawing back — three sharps on every stave that
 * had one sharp, in the clef that stave is in.
 */
check(after.signs === 3, `the sign at the front is redrawn on every stave: ${after.signs}`);
/**
 * And no stave still says the key it came from.
 *
 * Read back, the drawn signature does not count out as cleanly as an
 * engraved one does — three sharps crowded into the room one sharp had
 * come back as four on one stave and as nothing on another, because the
 * reader is measuring a drawing made to fit rather than an engraving.
 * What it does say, on every stave that was redrawn, is that the one
 * sharp of G major is not there any more. That is the claim worth
 * making: the old signature is gone and something else stands in its
 * place. The stave the mover never reached still says G, which is how
 * this knows the check is looking at the right thing.
 */
const redrawn = after.keys.slice(0, 3);
check(redrawn.every((k) => !(k?.kind === "sharp" && k.count === 1)),
  `and no stave it redrew still says G: ${JSON.stringify(after.keys)}`);

check(after.out.length && stepped.length / after.out.length > 0.8,
  `and read back off the photograph they are two degrees lower:`
  + ` ${stepped.length} of ${after.out.length}`);

/**
 * A photograph clear enough to read unaided is still a photograph.
 *
 * The one above is a poor picture: its staves cannot be found until it
 * has been cleaned up, and that was what this used to take for the sign
 * that a page was photographed at all. A picture taken in good light
 * gives up every stave straight off, so it was handed to the mover for
 * engraved pages, which looked for notes in a drawing that has none and
 * said the staves were found but no notes were read off them. The one
 * kind of photograph that could not be moved was a good one.
 *
 * This fixture is that: fixtures/menuet-in-g.pdf put through a lens —
 * scaled down and back up for the mid-tones a camera leaves, toned off
 * black and off white, grained, and saved as the JPEG a camera saves.
 */
await p.evaluate(() => window.__staff.open("fixtures/photo-of-menuet.pdf"));
const clear = await p.evaluate(async () => {
  const m = await import("./staff-shift.js");
  const c = document.querySelector("canvas");
  await window.__staff.move(0);
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const raw = m.findStaves(d, c.width, c.height, window.__staff.scale).length;
  return { raw, ...(await window.__staff.move(2)) };
});
check(clear.raw === 4 && clear.staves === 4,
  `a clear photograph gives up its staves unaided: ${clear.raw} raw, ${clear.staves} used`);
check(clear.notes > 40 && !clear.why,
  `and its notes move all the same: ${clear.notes}${clear.why ? ` — ${clear.why}` : ""}`);
check(clear.signs === 4, `and every stave gets the new sign: ${clear.signs}`);

/**
 * A page copied by hand, where the marks are not cut to an engraver's size.
 *
 * fixtures/photocopy-of-menuet.pdf is fixtures/menuet-in-g.pdf put through
 * a copier as well as a lens: every mark grown a pixel all round, which is
 * what takes a sharp past the width an engraved one is cut to. Under the
 * widths this used to allow the fixture reads as C major; the page is in
 * G, and a page in G moved as a page in C goes to the wrong key by a
 * third. The user's own hand-copied lead sheet did exactly that.
 */
await p.evaluate(() => window.__staff.open("fixtures/photocopy-of-menuet.pdf"));
const hand = await p.evaluate(async () => {
  const r = await window.__staff.move(2);
  return { ...r, keys: (r.scan?.read ?? []).map((d) => d.key) };
});
check(hand.keys.filter((k) => k === "G").length >= 3,
  `a page copied by hand still reads its key: ${JSON.stringify(hand.keys)}`);
check(hand.notes > 40 && !hand.why,
  `and moves: ${hand.notes}${hand.why ? ` — ${hand.why}` : ""}`);

/**
 * The chords on a photographed chart, which is the half a team reads.
 *
 * A PDF from notation software says what its chord symbols are. A
 * photograph says nothing: the symbol is ink, the same as the notes are
 * ink. So a photographed chart moved a key up has had its notes moved and
 * its chords left where they were, and a page that disagrees with itself
 * is worse to play from than one that never moved.
 *
 * Reading the root is the whole of it — what turns Em7 into F#m7 is the E,
 * and the m7 is the same ink in both. fixtures/photo-of-lead-sheet.pdf is
 * fixtures/lead-sheet-in-g.pdf put through a lens, and the chart under it
 * is known: G D Em C G, twice over, then a verse. Every root it reads is
 * checked against the chart, in order, because a reader that gets four of
 * five is a reader that will put a team in the wrong key once a line.
 */
await p.evaluate(() => window.__staff.open("fixtures/photo-of-lead-sheet.pdf"));
const roots = await p.evaluate(async () => {
  const sh = await import("./staff-shift.js");
  const sn = await import("./scan.js");
  const cr = await import("./chord-read.js");
  const c = document.querySelector("canvas");
  const g = c.getContext("2d", { willReadFrequently: true });
  const im = g.getImageData(0, 0, c.width, c.height);
  const sc = window.__staff.scale;
  const s = sh.cleanScanFor(im.data, c.width, c.height, sc);
  const heads = [];
  for (const [i, st] of s.staves.entries()) {
    for (const hd of sh.findHeadsOn(s.pixels, c.width, c.height, sc, st)) {
      heads.push({ ...hd, staff: i });
    }
  }
  const words = sn.findWords(s.plain ?? s.pixels, c.width, c.height, sc, s.staves, heads);
  // Above a stave and clear of it: that is where a chord symbol stands.
  const above = words.filter((wd) => s.staves.some((st) =>
    wd.ty + wd.h <= st.top + st.space * 0.5 && wd.ty > st.top - st.space * 4));
  const shapes = cr.chordShapes(document.createElement("canvas"));
  const got = above.map((wd) => cr.readChord(im.data, c.width, c.height, sc, wd, shapes));
  return {
    read: got.map((r) => (r ? r.letter + (r.mark ?? "") : "?")).join(" "),
    like: got.map((r) => (r ? +r.like.toFixed(2) : 0)),
    none: got.filter((r) => !r).length,
  };
});
// The chart, left to right: two lines of five, then the verse.
const CHART = "G D E C G G D E C G C G D E C G D C D G";
check(roots.read === CHART, `every chord root on a photographed chart: ${roots.read}`);
check(roots.none === 0, `and nothing above a stave went unread: ${roots.none} unread`);
check(Math.min(...roots.like) > 0.55,
  `each read on its own merits, not by elimination: worst ${Math.min(...roots.like)}`);

/**
 * And then written back in the new key, which is the point of reading them.
 *
 * Every one of the twenty, and right together — a line whose chords moved
 * above a line whose chords did not is a page in two keys, which is worse
 * to play from than a page in the old one. That happened: the symbols were
 * put in order across the page rather than down it and then across, so the
 * first symbol of the second line counted as standing beside the last of
 * the first, three hundred points to its left. There was no room between
 * them, so every root on the page was set at half size to fit a gap that
 * was not there, and then the second line was not reached at all.
 */
const after2 = await p.evaluate((by) => window.__staff.move(by)
  .then((r) => ({ inked: r.inked, notes: r.notes, left: r.left,
    rooted: (r.rooted ?? []).map((o) => `${o.was}>${o.now}`).join(" ") })), 2);
// G D Em C G, two semitones up, is A E F#m D A.
const MOVED = "G>A D>E E>F# C>D G>A G>A D>E E>F# C>D G>A "
  + "C>D G>A D>E E>F# C>D G>A D>E C>D D>E G>A";
check(after2.inked === 20, `every chord symbol on the page is written again: ${after2.inked} of 20`);
check(after2.rooted === MOVED, `and every root goes where it should: ${after2.rooted}`);
check(after2.notes > 40, `with the notes moved to match: ${after2.notes}`);
check(after2.left === 0, `and none of them left standing in the old key: ${after2.left}`);

/**
 * What key a photographed page is in, read off its own chord symbols.
 *
 * A key signature at four pixels to the space is three smudges against a
 * clef that touches them — on the hymn this was found on it read as no
 * sharps at all, C, for a page in A. The chord symbols above the same
 * staves read as letters, and the first chord of a lead sheet is the key
 * it is in. That is how a player finds it, and it is why the printed-key
 * picker exists at all: for a page with neither.
 */
await p.evaluate(() => window.__staff.open("fixtures/photo-of-lead-sheet.pdf"));
// Read before moving: after the move the symbols on the canvas are
// this program's own crisp lettering, and reading those back through a
// reader made for photographed ink says nothing about either.
// And a minor chord is minor, on that same page: calling a chart in A
// minor a chart in A major puts three sharps on it that were never there.
const quality = await p.evaluate(async () => {
  const sc = window.__staff.scale;
  const sh = await import("./staff-shift.js");
  const sn = await import("./scan.js");
  const cr = await import("./chord-read.js");
  const c = document.querySelector("canvas");
  const im = c.getContext("2d", { willReadFrequently: true })
    .getImageData(0, 0, c.width, c.height);
  const st = sh.cleanScanFor(im.data, c.width, c.height, sc);
  const heads = [];
  for (const one of st.staves) {
    for (const hd of sh.findHeadsOn(st.pixels, c.width, c.height, sc, one)) heads.push(hd);
  }
  const words = sn.findWords(st.plain ?? st.pixels, c.width, c.height, sc, st.staves, heads);
  const shapes = cr.chordShapes(document.createElement("canvas"));
  return cr.chordsOn(im.data, c.width, c.height, sc, st.staves, words, shapes)
    .slice(0, 5)
    .map(({ r }) => r ? r.letter + (r.mark ?? "") + (r.minor ? "m" : "") : "?")
    .join(" ");
});
check(quality === "G D Em C G",
  `and a minor chord on it is read as minor: ${quality}`);

const inked = await p.evaluate(() => window.__staff.move(2)
  .then((r) => ({ key: r.inkKey, staves: r.staves })));
check(inked.key === "G",
  `a photographed chart says what key it is in: ${inked.key}`);
check(inked.staves >= 2, `off the same page the staves came off: ${inked.staves}`);


/**
 * And it reads the photograph, not the rendering of it.
 *
 * A page is a picture laid on a page of some size in points, and the two
 * have nothing to do with each other. The chart the worship team sent is
 * a five-hundred-pixel picture on a page eight hundred points wide: its
 * chord symbols stand between eight and a half and fourteen pixels of
 * photograph, rendered at three pixels to the point into letters forty
 * pixels tall which can be measured, boxed, squashed and matched against
 * every letter in the alphabet. One of its E chords came back a C and was
 * written out as a D, which is a chord nobody on that page ever played.
 *
 * So the same page, read twice, with only the number of pixels behind it
 * changed. Nothing about the rendering differs; nothing about the ink
 * differs; and the reading that cannot have been a reading is refused and
 * counted as left alone.
 */
const behind = await p.evaluate(async () => {
  const sc = window.__staff.scale;
  const sh = await import("./staff-shift.js");
  const sn = await import("./scan.js");
  const cr = await import("./chord-read.js");
  const c = document.querySelector("canvas");
  const im = c.getContext("2d", { willReadFrequently: true })
    .getImageData(0, 0, c.width, c.height);
  const st = sh.cleanScanFor(im.data, c.width, c.height, sc);
  const heads = [];
  for (const one of st.staves) {
    for (const hd of sh.findHeadsOn(st.pixels, c.width, c.height, sc, one)) heads.push(hd);
  }
  const words = sn.findWords(st.plain ?? st.pixels, c.width, c.height, sc, st.staves, heads);
  const shapes = cr.chordShapes(document.createElement("canvas"));
  const { transposeChord } = await import("./transpose.js");
  const run = (fine) => {
    const spare = document.createElement("canvas");
    spare.width = c.width; spare.height = c.height;
    const g = spare.getContext("2d", { willReadFrequently: true });
    g.drawImage(c, 0, 0);
    const got = cr.repaintChords(g, im.data, c.width, c.height, sc, st.staves, words,
      shapes, (root) => transposeChord(root, 2, false), null, fine);
    return { done: got.done.length, left: got.left };
  };
  return { none: run(null), plenty: run(2.4), few: run(0.6) };
});
check(behind.none.done > 0,
  `a page that says nothing about its picture is read as before: `
  + `${behind.none.done} moved, ${behind.none.left} left`);
check(behind.plenty.done === behind.none.done && behind.plenty.left === behind.none.left,
  `and so is one with pixels enough behind every symbol: `
  + `${behind.plenty.done} moved, ${behind.plenty.left} left`);
check(behind.few.done === 0 && behind.few.left === behind.none.done + behind.none.left,
  `the same page too small to have been read is left as printed: `
  + `${behind.few.done} moved, ${behind.few.left} left`);


/**
 * A note outside the stave has a ledger line. A letter has not.
 *
 * The notehead finder looks four and a half spaces above the stave and
 * four and a half below, because that is where the notes are. It is also
 * where the chord symbols are and where the lyrics are, and on a Korean
 * hymn the syllables are full of circles — the o of 이, the bowl of 요,
 * the ring of 하 — every one of them a notehead by shape. On the chart
 * the worship team sent, twelve of them were found on the first stave
 * alone, moved two degrees up and given stems: the G of the third chord
 * came back a filled oval with a tail through it, and a whole line of
 * lyrics came back wearing them.
 *
 * Drawn rather than photographed, because what is being asked is whether
 * a round thing with no line under it is refused, and a fixture cannot
 * be made to carry the question that plainly.
 */
const ledgers = await p.evaluate(async () => {
  const sn = await import("./scan.js");
  const SP = 16, TOP = 60, W = 480, H = 240;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#000";
  for (let k = 0; k < 5; k++) g.fillRect(20, TOP + k * SP, W - 40, 1);
  const staff = {
    top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
    x0: 0, x1: W, lines: [0, 1, 2, 3, 4].map((k) => TOP + k * SP),
  };
  // Degree eleven is the space above the first ledger line, which is
  // where the chord symbols on that chart sit.
  const y = staff.bottom - 11 * staff.half;
  const head = (cx) => {
    g.save(); g.translate(cx, y); g.rotate(-0.25);
    g.beginPath(); g.ellipse(0, 0, SP * 0.65, SP * 0.45, 0, 0, Math.PI * 2);
    g.fill(); g.restore();
  };
  // One with its ledger line under it, one without, and a letter the
  // same size as either.
  head(120);
  g.fillRect(Math.round(120 - SP * 1.2), staff.bottom - 10 * staff.half,
    Math.round(SP * 2.4), 2);
  head(240);
  g.font = `bold ${Math.round(SP * 1.9)}px serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("G", 360, y);
  const data = g.getImageData(0, 0, W, H).data;
  const found = sn.findHeads(data, W, H, 1, staff)
    .filter((hd) => hd.degree >= 10)
    .map((hd) => Math.round(hd.x));
  return found;
});
check(ledgers.some((x) => Math.abs(x - 120) <= 4),
  `a note above the stave on its ledger line is a note: [${ledgers}]`);
/**
 * A notehead with an accidental standing against it.
 *
 * How the finder tells a notehead from a beam is by how far the ink
 * carries on either side of it: a head is a space and a bit across and a
 * beam goes on for half a bar. Measuring that with a head-shaped box slid
 * sideways has a fault — a sharp against a note is ink carrying on too,
 * so the pair measured as wide as a beam and the note was thrown out with
 * it. Two notes in one bar of the photographed boogie went that way, both
 * of them the note its accidental belonged to.
 *
 * Depth tells them apart where width cannot. A notehead is about a space
 * deep, a beam half of one, an accidental two and a half — so the walk
 * carries on while the ink stays a notehead's depth, and stops dead at
 * the sharp. A stem is deep too and every beam is nailed to one, so a
 * deep patch narrower than a third of a space is stepped over rather than
 * stopped at, or a beam would measure as narrow as the note on it.
 */
const beside = await p.evaluate(async () => {
  const sn = await import("./scan.js");
  const SP = 16, TOP = 70, W = 460, H = 260;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#000";
  for (let k = 0; k < 5; k++) g.fillRect(20, TOP + k * SP, W - 40, 1);
  const staff = {
    top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
    x0: 0, x1: W, lines: [0, 1, 2, 3, 4].map((k) => TOP + k * SP),
  };
  const cy = staff.bottom - 4 * staff.half;
  const head = (cx) => {
    g.save(); g.translate(cx, cy); g.rotate(-0.25);
    g.beginPath(); g.ellipse(0, 0, SP * 0.62, SP * 0.42, 0, 0, Math.PI * 2);
    g.fill(); g.restore();
  };
  // A note with a sharp right against it: two uprights two and a half
  // spaces tall and two bars across them, close enough to touch.
  head(150);
  const sx = Math.round(150 - SP * 1.05);
  for (const dx of [0, Math.round(SP * 0.45)]) {
    g.fillRect(sx + dx, Math.round(cy - SP * 1.25), 2, Math.round(SP * 2.5));
  }
  for (const dy of [-0.45, 0.25]) {
    g.fillRect(sx - 2, Math.round(cy + SP * dy), Math.round(SP * 0.7), 3);
  }
  // And a beam with a stem nailed to it, which is the junction that came
  // back as a note once the walk started stopping at deep ink.
  const bx = 300, by = Math.round(cy - SP * 1.6);
  g.save();
  g.beginPath();
  g.moveTo(bx - SP * 2, by + SP * 0.5); g.lineTo(bx + SP * 2, by - SP * 0.5);
  g.lineTo(bx + SP * 2, by); g.lineTo(bx - SP * 2, by + SP);
  g.closePath(); g.fill();
  g.restore();
  g.fillRect(bx, by, 2, Math.round(SP * 3));
  const data = g.getImageData(0, 0, W, H).data;
  const at = (opts) => sn.findHeads(data, W, H, 1, staff, opts)
    .map((hd) => Math.round(hd.x));
  // deepest: 99 is the walk as it was, which nothing deep ever stops.
  return { now: at({}), was: at({ deepest: 99 }) };
});
check(beside.now.some((x) => Math.abs(x - 150) <= 5),
  `a note with a sharp against it is still a note: [${beside.now}]`);
check(!beside.was.some((x) => Math.abs(x - 150) <= 5),
  `and a walk that runs through the sharp loses it, or reads it where the`
  + ` sharp is: [${beside.was}]`);
check(!beside.now.some((x) => x > 250),
  `where a beam meets its stem is not a note: [${beside.now}]`);

check(!ledgers.some((x) => Math.abs(x - 240) <= 4),
  `the same note with no line under it is not: [${ledgers}]`);
check(!ledgers.some((x) => Math.abs(x - 360) <= 4),
  `and neither is a chord symbol standing where one would be: [${ledgers}]`);


/**
 * A stave is five lines, and the page need not show you all five.
 *
 * A row counts as a line when it runs most of the way across and is four
 * fifths solid along that run, and the stave finder wants five of those
 * in a row. On a piano score photographed as well as this has been given
 * — the user's Touchdown Boogie, fourteen hundred pixels across, a
 * hundred and seventy dots to the inch — a beamed run of semiquavers
 * lies along a line for a third of a bar and that line is not four
 * fifths of anything. Three of five came through on most of its staves.
 * Two staves were found on a page that has eight.
 *
 * Three evenly spaced lines already say where the other two are. The
 * spacing is the stave's; the only question is whether the three are the
 * top, the middle or the bottom three, and looking for the missing rows
 * in each of those places answers it.
 */
const lost = await p.evaluate(async () => {
  const sh = await import("./staff-shift.js");
  const SP = 18, TOP = 90, W = 900, H = 320;
  const draw = (hide) => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#000";
    for (let k = 0; k < 5; k++) {
      const y = TOP + k * SP;
      // Every line the full width. The ones the page lost run the full
      // width too and are a third of themselves along it, which is what
      // the Boogie's lines measure where a beam has been over them:
      // span intact, three tenths solid against the four fifths a line
      // has to be before this calls it one.
      if (!hide.includes(k)) { g.fillRect(40, y, W - 100, 2); continue; }
      for (let x = 40; x < W - 60; x += 10) g.fillRect(x, y, 3, 2);
    }
    const im = g.getImageData(0, 0, W, H);
    return sh.findStaves(im.data, W, H, 1).map((st) =>
      [st.top, st.bottom, st.space]);
  };
  return { all: draw([]), two: draw([0, 1]), one: draw([4]), three: draw([0, 1, 2]) };
});
const same = (got) => got.length === 1
  && Math.abs(got[0][0] - lost.all[0][0]) <= 1
  && Math.abs(got[0][1] - lost.all[0][1]) <= 1;
check(lost.all.length === 1 && Math.abs(lost.all[0][2] - 18) < 0.3,
  `a stave showing all five of its lines is found: ${JSON.stringify(lost.all)}`);
check(same(lost.one), `and one showing four of them, in the same place: `
  + JSON.stringify(lost.one));
check(same(lost.two), `and one showing three, in the same place: `
  + JSON.stringify(lost.two));
check(lost.three.length === 0,
  `two lines are not a stave, wherever they sit: ${JSON.stringify(lost.three)}`);


/**
 * The music moves in one piece, and the stave does not move at all.
 *
 * Head by head is what a photograph allows if you only trust the heads,
 * and on a melody it is nearly right: the stem is short, the flag is
 * small, what is left behind is a few pixels. On a piano score it is
 * not. Every note moves by the same number of degrees, whatever it is
 * spelt, so the music can be slid whole — beams, stems, flags,
 * accidentals, dots and ties together, in the page's own ink, never
 * redrawn — and only what the stave is rather than what is on it has to
 * be held back: its lines, its bar lines, the clef at the front, and
 * the lettering.
 */
const whole = await p.evaluate(async () => {
  const sh = await import("./staff-shift.js");
  const SP = 20, TOP = 100, W = 600, H = 320;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#000";
  const lines = [];
  for (let k = 0; k < 5; k++) {
    const y = TOP + k * SP;
    g.fillRect(60, y, 520, 2);
    lines.push({ y, x0: 60, x1: 580, weight: 2 });
  }
  g.fillRect(20, TOP, 30, 4 * SP);              // the clef, in so many words
  g.fillRect(300, TOP, 3, 4 * SP);              // a bar line
  const head = (cx, cy) => {
    g.beginPath(); g.ellipse(cx, cy, SP * 0.62, SP * 0.42, -0.25, 0, Math.PI * 2); g.fill();
  };
  head(150, 150); head(200, 140);               // two notes, stems up
  g.fillRect(161, 110, 3, 42); g.fillRect(211, 110, 3, 32);
  g.fillRect(150, 104, 65, 8);                  // and the beam over them
  g.fillRect(140, 230, 24, 14);                 // a word under the stave
  const im = g.getImageData(0, 0, W, H);
  const staff = {
    top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
    x0: 0, x1: W - 1, lines, weight: 2,
  };
  const words = [{ x: 140, ty: 230, w: 24, h: 14 }];
  sh.liftStave(g, im.data, W, H, 1, staff, 2, words, 55, 2, null);
  const after = g.getImageData(0, 0, W, H).data;
  const ink = (x, y) => after[(y * W + x) * 4] < 128;
  const anyInk = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ink(x, y)) return true;
    return false;
  };
  return {
    beamUp: anyInk(170, 84, 195, 92),
    beamGone: !anyInk(170, 106, 195, 112),
    headUp: ink(150, 130),
    headGone: !anyInk(142, 146, 158, 154),
    staveHeld: [0, 1, 2, 3, 4].every((k) => ink(260, TOP + k * SP) || ink(260, TOP + k * SP + 1)),
    barHeld: ink(301, 160),
    clefHeld: ink(30, 150),
    wordHeld: ink(150, 236) && !anyInk(140, 208, 163, 222),
  };
});
check(whole.beamUp && whole.beamGone,
  `a beam goes up with the notes it carries: ${JSON.stringify(whole)}`);
check(whole.headUp && whole.headGone, "and so do the noteheads under it");
check(whole.staveHeld, "the stave's five lines stay where they were");
check(whole.barHeld, "and its bar lines");
check(whole.clefHeld, "and the clef at the front of it");
check(whole.wordHeld, "and the lettering, which is nothing to do with pitch");


/**
 * A page that is not flat.
 *
 * Everything else in here asks the page for a row. A book held open
 * does not have rows: it lifts away from the spine, and its stave lines
 * come out as shallow arcs. The page is flattened before it is read,
 * and a page that is already flat is left exactly alone — resampling a
 * photograph costs it sharpness, and there is no reason to spend that
 * on a page that has nothing wrong with it.
 */
const curve = await p.evaluate(async () => {
  const sh = await import("./staff-shift.js");
  const W = 900, H = 500, SP = 18, TOP = 180, LIFT = 36;
  const draw = (bend) => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#000";
    for (let k = 0; k < 5; k++) {
      for (let x = 40; x < W - 40; x++) {
        const up = bend ? LIFT * Math.sin((Math.PI * (x - 40)) / (W - 80)) : 0;
        g.fillRect(x, Math.round(TOP + k * SP - up), 1, 2);
      }
    }
    return { c, g };
  };
  const spaceOf = (st) => st.length === 1
    ? (st[0].lines[4].y - st[0].lines[0].y) / 4 : null;

  const bowed = draw(true);
  const bowedData = bowed.g.getImageData(0, 0, W, H).data;
  const before = sh.findStaves(bowedData, W, H, 1).length;
  const bend = sh.bendOf(bowedData, W, H, 1);
  let after = null, space = null;
  if (bend) {
    sh.unbend(bowed.g, W, H, bend);
    const found = sh.findStaves(bowed.g.getImageData(0, 0, W, H).data, W, H, 1);
    after = found.length;
    space = spaceOf(found);
  }

  const level = draw(false);
  const flat = sh.findStaves(level.g.getImageData(0, 0, W, H).data, W, H, 1);
  return {
    before, after, space, SP,
    worst: bend ? bend.worst : null,
    tracked: bend ? bend.staves : 0,
    flatFound: flat.length,
    flatBend: sh.bendOf(level.g.getImageData(0, 0, W, H).data, W, H, 1),
  };
});
check(curve.before === 0,
  `a bowed stave is not five rows, so nothing finds it: ${curve.before}`);
check(curve.tracked === 1 && curve.worst > curve.SP * 0.25,
  `but walking its lines finds it, and says how far the paper lifted:`
  + ` ${curve.tracked} staves, ${curve.worst}`);
check(curve.after === 1, `flattened, it is a stave again: ${curve.after}`);
check(curve.space !== null && Math.abs(curve.space - curve.SP) <= 1,
  `with its own spacing kept: ${curve.space} against ${curve.SP}`);
check(curve.flatFound === 1, "a flat page was a stave all along");
check(curve.flatBend === null,
  "and is left alone rather than resampled for nothing");


/**
 * Which notes a beam holds together, and how many beams hold them.
 *
 * Shape alone does not find a beam. Asked for ink wider than a notehead
 * and thicker than a stave line, a piano score answers with every beam
 * on it and also with its chord stacks, its mf and the serifs of its
 * title. What a beam is, and those are not, is a bar lying across the
 * ends of two stems — so the stems are asked first, and the count is
 * read off a vertical cut between them: one run of ink for a quaver,
 * two for a semiquaver, paper in between, and a stave line too thin to
 * be either.
 */
const beams = await p.evaluate(async () => {
  const sh = await import("./staff-shift.js");
  const SP = 18, TOP = 120, W = 880, H = 360;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#000";
  const lines = [];
  for (let k = 0; k < 5; k++) {
    const y = TOP + k * SP;
    g.fillRect(40, y, W - 80, 2);
    lines.push({ y, x0: 40, x1: W - 40, weight: 2 });
  }
  const head = (cx, cy) => {
    g.beginPath();
    g.ellipse(cx, cy, SP * 0.62, SP * 0.42, -0.25, 0, Math.PI * 2);
    g.fill();
  };
  const BEAM = TOP - 20;
  const stemUp = (cx, cy) => g.fillRect(cx + SP * 0.5, BEAM, 3, cy - BEAM);
  const notes = [];
  const put = (cx, cy) => {
    head(cx, cy); stemUp(cx, cy);
    notes.push({ x: cx - SP * 0.62, ty: cy, w: SP * 1.25 });
  };
  // A pair of quavers under one beam.
  put(150, TOP + SP * 2); put(210, TOP + SP * 3);
  g.fillRect(150, BEAM, 64, Math.round(SP * 0.5));
  // A pair of semiquavers under two.
  put(350, TOP + SP * 2.5); put(410, TOP + SP * 1.5);
  g.fillRect(350, BEAM, 64, Math.round(SP * 0.5));
  g.fillRect(350, BEAM + Math.round(SP * 0.5) + 6, 64, Math.round(SP * 0.5));
  // And a chord of three a third apart, which is wide and thick and is
  // not a beam.
  for (const k of [0, 1, 2]) put(550, TOP + SP * (1 + k));

  // And a pair beamed the other way, with something thick standing
  // beside the far end of each stem — the part above, on a piano score.
  // Whichever end is guessed from thickness alone, the beam is at the
  // other one.
  const FOOT = TOP + 4 * SP + 24;
  for (const cx of [660, 730]) {
    const cy = TOP + SP * 0.5;
    head(cx, cy);
    g.fillRect(cx - SP * 0.5, cy, 3, FOOT - cy);
    notes.push({ x: cx - SP * 0.62, ty: cy, w: SP * 1.25 });
    g.fillRect(Math.round(cx + SP * 1.2), Math.round(cy - 6), Math.round(SP * 0.8), 13);
  }
  g.fillRect(660 - Math.round(SP * 0.5), FOOT - Math.round(SP * 0.5),
    74, Math.round(SP * 0.5));

  const staff = {
    top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
    x0: 0, x1: W - 1, lines, weight: 2,
  };
  const data = g.getImageData(0, 0, W, H).data;
  const stems = sh.readStems(data, W, H, 1, staff, notes);
  const found = sh.findBeams(data, W, H, 1, staff, stems);
  // And the same page read without being told where any note is.
  const alone = sh.findStems(data, W, H, 1, staff);
  const aloneBeams = sh.findBeams(data, W, H, 1, staff, alone);
  return {
    beams: found.length,
    counts: found.map((f) => f.count),
    at: found.map((f) => [Math.round(f.x0), Math.round(f.x1)]),
    chordBeamed: stems.filter((t) => t.col.length > 1 && t.beamed).length,
    aloneStems: alone.length,
    aloneBeamed: alone.filter((t) => t.beamed).length,
    aloneBeams: aloneBeams.length,
    aloneCounts: aloneBeams.map((f) => f.count).sort(),
    aloneSides: aloneBeams.map((f) => f.side),
  };
});
check(beams.beams === 3, `three beams on a page with three: ${JSON.stringify(beams)}`);
check(beams.counts.filter((n) => n === 1).length === 2 && beams.counts.includes(2),
  `one bar over each pair of quavers and two over the semiquavers: ${beams.counts}`);
check(beams.at.every(([a, z]) => z - a > 40 && z - a < 80),
  `each reaching from its first stem to its last: ${JSON.stringify(beams.at)}`);
check(beams.chordBeamed === 0, "and a stack of three noteheads is not a beam");
check(beams.aloneStems >= 7,
  `the stems can be found without the noteheads: ${beams.aloneStems}`);
check(beams.aloneBeams === 3 && beams.aloneCounts.join() === "1,1,2",
  `and three beams come back, one of them two bars: `
  + `${beams.aloneBeams} ${beams.aloneCounts}`);
check(beams.aloneSides.includes("down"),
  `including the one hung under its stems, whose far ends have something`
  + ` thick standing beside them: ${beams.aloneSides}`);



/**
 * The flags: a hook on one stem, where a beam is a bar across two.
 *
 * Both are ink standing beside the end of a stem, which is why the stem
 * reader calls a flagged quaver beamed. What separates them is shape
 * and company: a beam is wide and thin and goes on to the next stem; a
 * flag is narrow and tall and goes nowhere.
 *
 * And it is always on the right of the stem, whichever way the stem
 * points — which settles the end, the one thing a stem found without
 * its notehead cannot say for itself.
 */
const flags = await p.evaluate(async () => {
  const sh = await import("./staff-shift.js");
  const SP = 18, TOP = 150, W = 1000, H = 420;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#000";
  const lines = [];
  for (let k = 0; k < 5; k++) {
    const y = TOP + k * SP;
    g.fillRect(40, y, W - 80, 2);
    lines.push({ y, x0: 40, x1: W - 40, weight: 2 });
  }
  const head = (cx, cy) => {
    g.beginPath();
    g.ellipse(cx, cy, SP * 0.62, SP * 0.42, -0.25, 0, Math.PI * 2);
    g.fill();
  };
  /** A hook: out to the right of the stem and back, curling inward. */
  const hook = (x, tip, into, n) => {
    for (let k = 0; k < n; k++) {
      const at = tip + into * SP * 0.85 * k;
      g.beginPath();
      g.moveTo(x, at);
      g.quadraticCurveTo(x + SP * 1.25, at + into * SP * 0.3,
        x + SP * 0.45, at + into * SP * 1.45);
      g.quadraticCurveTo(x + SP * 0.85, at + into * SP * 0.45,
        x, at + into * SP * 0.5);
      g.fill();
    }
  };
  const up = (cx, cy, n) => {
    head(cx, cy);
    const x = cx + SP * 0.5, tip = TOP - 26;
    g.fillRect(x, tip, 3, cy - tip);
    if (n) hook(x + 2, tip, 1, n);
  };
  const down = (cx, cy, n) => {
    head(cx, cy);
    const x = cx - SP * 0.5, tip = TOP + 4 * SP + 26;
    g.fillRect(x, cy, 3, tip - cy);
    if (n) hook(x + 2, tip, -1, n);
  };
  up(140, TOP + SP * 3, 1);          // a quaver
  up(280, TOP + SP * 2.5, 2);        // a semiquaver
  down(420, TOP + SP * 0.5, 1);      // and one hung the other way
  up(560, TOP + SP * 2, 0);          // a crotchet, which has no hook
  // And a D, which is a straight stroke with a bowl on its right.
  g.font = "bold 34px serif";
  g.fillText("D", 700, TOP - 14);
  const word = { x: 698, ty: TOP - 40, w: 26, h: 30 };
  // A quaver with a beam passing over the end its hook is on.
  //
  // This is the case the reading used to get backwards. Both ends of
  // such a stem have ink against them — a notehead at one, a beam
  // crossing at the other — so choosing the end by which measures
  // deeper picks whichever end the rest of the bar happens to be
  // busier at, and on the score that found this it picked the notehead
  // every time. What tells them apart is thickness: a notehead is four
  // fifths of a space deep and a beam is a quarter of one.
  {
    const cx = 900, x = cx + SP * 0.5, tip = TOP - 26;
    head(cx, TOP + SP * 3);
    g.fillRect(x, tip, 3, TOP + SP * 3 - tip);
    hook(x + 2, tip, 1, 1);
    g.fillRect(cx - SP * 2, tip - 14, SP * 4, Math.round(SP * 0.25));
  }
  // And a chord of two on the right of its stem, which is narrow and
  // tall in exactly the way a hook is.
  {
    const cx = 820, x = cx - SP * 0.5, foot = TOP + 4 * SP + 26;
    head(cx, TOP + SP); head(cx, TOP + SP * 2);
    g.fillRect(x, TOP + SP, 3, foot - TOP - SP);
  }

  const staff = {
    top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
    x0: 0, x1: W - 1, lines, weight: 2,
  };
  const data = g.getImageData(0, 0, W, H).data;
  const stems = sh.findStems(data, W, H, 1, staff);
  const beams = sh.findBeams(data, W, H, 1, staff, stems);
  const told = sh.findFlags(data, W, H, 1, staff, stems, beams, [word]);
  const blind = sh.findFlags(data, W, H, 1, staff, stems, beams, []);
  return {
    beams: beams.length,
    found: told.map((f) => ({
      x: Math.round(f.x), n: f.hooks, side: f.side, reach: Math.round(f.reach),
    })).sort((a, b) => a.x - b.x),
    blind: blind.length,
    stemsAt: stems.map((t) => `${t.stemX}:${t.y}-${t.z}${t.beamed ? "*" : ""}`),
  };
});
check(flags.beams === 0, `nothing here is beamed: ${flags.beams}`);
check(flags.found.length === 4,
  `three hooks on a page with three: ${JSON.stringify(flags.found)}`
  + ` stems ${JSON.stringify(flags.stemsAt)}`);
// How many curls a hook has is not claimed. In a real engraving the
// second curl overlaps the first, so there is no paper between them to
// count by, and a count taken from how deep the piece reaches is a
// count of how the hooks were drawn: on one page a single quaver hook
// hangs two and a half spaces, which by depth alone is three of them.
// Nothing about a transposition needs the number — a hook travels with
// its note whatever it is — so what is asserted is what is measured.
check(flags.found[1]?.reach > flags.found[0]?.reach,
  `the semiquaver's hooks reach further than the quaver's:`
  + ` ${JSON.stringify(flags.found)}`);
check(flags.found[2]?.side === "down",
  `and the third hangs under its stem: ${JSON.stringify(flags.found[2])}`);
check(flags.found.filter((f) => f.x > 600).length === 1,
  `the crotchet, the D and the chord are not flags:`
  + ` ${JSON.stringify(flags.found)}`);
check(flags.found[3]?.side === "up",
  `and a beam crossing over the hook's end does not move the hook to the`
  + ` other one: ${JSON.stringify(flags.found[3])}`);
check(flags.blind >= flags.found.length,
  `and asking about the lettering never costs a real one:`
  + ` ${flags.blind} without it, ${flags.found.length} with it`);



/**
 * The slurs and the ties: a curve over two notes.
 *
 * A slur is as thin as a stave line, and the page is full of thin ink
 * that is not a slur — the five lines, the ledger lines, the rules
 * under the words, the two strokes of a hairpin. What none of them
 * does is bend. So a chain of thin runs is followed across the page
 * and then asked how far it departs from the straight line between its
 * ends: straight enough and it was never a slur.
 */
const slurs = await p.evaluate(async () => {
  const sh = await import("./staff-shift.js");
  const SP = 18, TOP = 150, W = 900, H = 420;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#000";
  const lines = [];
  for (let k = 0; k < 5; k++) {
    const y = TOP + k * SP;
    g.fillRect(40, y, W - 80, 2);
    lines.push({ y, x0: 40, x1: W - 40, weight: 2 });
  }
  const head = (cx, cy) => {
    g.beginPath();
    g.ellipse(cx, cy, SP * 0.62, SP * 0.42, -0.25, 0, Math.PI * 2);
    g.fill();
  };
  const arc = (ax, ay, bx, by, lift) => {
    g.save();
    g.strokeStyle = "#000"; g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(ax, ay);
    g.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + lift, bx, by);
    g.stroke();
    g.restore();
  };
  // A slur over two notes, and a tie under two more.
  head(120, TOP + SP * 3); head(240, TOP + SP * 2);
  arc(120, TOP + SP * 3 - SP * 0.9, 240, TOP + SP * 2 - SP * 0.9, -SP * 1.6);
  head(380, TOP + SP); head(500, TOP + SP);
  arc(380, TOP + SP + SP * 0.9, 500, TOP + SP + SP * 0.9, SP * 1.6);
  // A hairpin, which is two straight strokes and no curve at all.
  g.save();
  g.strokeStyle = "#000"; g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(600, TOP + SP * 6); g.lineTo(760, TOP + SP * 5.4);
  g.moveTo(600, TOP + SP * 6); g.lineTo(760, TOP + SP * 6.6);
  g.stroke();
  g.restore();
  // And a ledger line, which is thin and straight and short.
  g.fillRect(820 - SP, TOP - SP * 2, SP * 2, 2);
  head(820, TOP - SP * 2);

  const staff = {
    top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
    x0: 0, x1: W - 1, lines, weight: 2,
  };
  const found = sh.findSlurs(g.getImageData(0, 0, W, H).data, W, H, 1, staff, []);
  return found.map((f) => ({
    x0: Math.round(f.x0), x1: Math.round(f.x1), over: f.over,
    sag: Math.round(f.sag),
  })).sort((a, b) => a.x0 - b.x0);
});
check(slurs.length === 2,
  `one slur and one tie, and nothing else on the page: ${JSON.stringify(slurs)}`);
check(slurs[0]?.over === true && slurs[1]?.over === false,
  `one arches over its notes and one under them: ${JSON.stringify(slurs)}`);
check(slurs.every((f) => f.x1 - f.x0 > 80 && f.x1 - f.x0 < 140),
  `each spans the two notes it joins: ${JSON.stringify(slurs)}`);
check(slurs.every((f) => f.x0 > 100 && f.x1 < 520),
  `the hairpin and the ledger line are not curves:`
  + ` ${JSON.stringify(slurs)}`);
/**
 * A chord with a bass under a slash: read it or leave the whole symbol.
 *
 * An E/G# moved up a tone is F#/A#. Moving the root and leaving the foot
 * gives F#/G#, which is a chord somebody could have meant, and that is
 * what makes it worse than not moving it at all: a page plainly in the
 * old key can be read around, a page that looks moved and is wrong in one
 * place cannot.
 *
 * The bass is found by the slash, and the slash is found by its lean. Set
 * small and blurred it is as wide as the letter beside it — on the hymn
 * this was found on, twenty by thirty-six against the bass E's twenty by
 * forty — so width tells them apart not at all. A slash leans; a B, an E,
 * a G do not.
 *
 * Drawn here rather than photographed, because what is being asked is
 * whether the reading is refused when it should be, and a fixture can
 * only be blurred so far before it stops being a page.
 */
const slashed = await p.evaluate(async () => {
  const cr = await import("./chord-read.js");
  const shapes = cr.chordShapes(document.createElement("canvas"));
  // A chord symbol as a chart sets one: the root full size, the bass
  // smaller and on the same baseline, then put through a lens.
  const draw = (root, bass, blur) => {
    const W = 300, H = 120, base = 86;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#111"; g.textBaseline = "alphabetic";
    g.font = "600 64px serif";
    g.fillText(root, 20, base);
    const at = 20 + g.measureText(root).width;
    g.font = "600 38px serif";
    g.fillText("/" + bass, at, base);
    const wide = at + g.measureText("/" + bass).width + 10;
    // Through a lens, the way a photograph of a page comes out.
    const sm = document.createElement("canvas");
    sm.width = Math.max(1, Math.round(W * blur));
    sm.height = Math.max(1, Math.round(H * blur));
    sm.getContext("2d").drawImage(c, 0, 0, sm.width, sm.height);
    g.drawImage(sm, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    return cr.readChord(d, W, H, 1, { x: 16, ty: 26, w: wide - 12, h: 64 }, shapes);
  };
  // The same lens over both: what differs is the bass. A plain E comes
  // out well clear of everything else; a G# with its sharp run into it
  // comes out of a near tie, and a near tie is not a reading.
  const clean = draw("D", "E", 0.45);
  const rough = draw("E", "G#", 0.45);
  // The two reasons a symbol is let alone, which is what the mover asks.
  const refused = (r) => !r || r.at.w > r.at.h * 1.05
    || (r.slashed && !(r.bass && r.bass.sure >= 0.06));
  return {
    clean: clean && `${clean.letter}/${clean.bass?.text}`,
    cleanSure: clean?.bass?.sure ?? null,
    cleanRefused: refused(clean),
    roughRefused: refused(rough),
    roughWhy: !rough ? "unread"
      : rough.at.w > rough.at.h * 1.05 ? "root has company"
      : rough.slashed ? `read ${rough.bass?.text ?? "-"} on a margin of `
        + `${(rough.bass?.sure ?? 0).toFixed(2)}`
      : "no slash found",
  };
});
check(slashed.clean === "D/E", `a slash bass is read along with its root: ${slashed.clean}`);
check(slashed.cleanSure >= 0.06,
  `clear enough to write over: ${slashed.cleanSure?.toFixed(2)}`);
check(slashed.cleanRefused === false, "so that symbol is moved whole");
check(slashed.roughRefused === true,
  `and one too rough to read is let alone rather than half moved: ${slashed.roughWhy}`);

/**
 * And a stave that read nothing does not outvote one that read something.
 *
 * This is the user's own page, as its seven staves actually read: three
 * saw one sharp, one misread a flat, three saw nothing at all. Counting
 * every stave the same made that a tie between one sharp and nothing, and
 * nothing came first, so a song in G went to D. The three staves that read
 * nothing had not seen a page in C — they had failed to read a page in G.
 */
const voted = await p.evaluate(async () => {
  const m = await import("./staff-shift.js");
  const sig = (kind, count) => ({ signature: { kind, count } });
  const seven = [sig("flat", 1), sig("none", 0), sig("sharp", 1), sig("sharp", 1),
    sig("none", 0), sig("sharp", 1), sig("none", 0)];
  return {
    page: m.agreeSignature(seven).agreed,
    // A page that really is in C still reads as C.
    empty: m.agreeSignature([sig("none", 0), sig("none", 0), sig("none", 0)]).agreed,
    // And one stave alone saying sharp against six saying nothing is a
    // notehead that measured like a sharp, not a signature six staves missed.
    once: m.agreeSignature([sig("sharp", 1), ...Array(6).fill(sig("none", 0))]).agreed,
    // Unless it is the only stave there is to ask.
    only: m.agreeSignature([sig("sharp", 2)]).agreed,
  };
});
check(voted.page === "sharp:1", `three staves that saw a sharp outweigh three that saw nothing: ${voted.page}`);
check(voted.empty === "none:0", `a page that is in C still reads as C: ${voted.empty}`);
check(voted.once === "none:0", `one stave alone is a reading, not a signature: ${voted.once}`);
check(voted.only === "sharp:2", `and a lone stave is taken at its word: ${voted.only}`);

// The noteheads on the photograph are the notes the engraved page has.
//
// This is the only test here that can mark its own work: the scanned fixture
// is a photograph of fixtures/menuet-in-g.pdf, so the engraved page says
// where every note really is, down to the point, and the photograph has to
// agree with it. A notehead is the one thing on a stave that is solid ink
// about a space across and a space tall, which is what the finder looks
// for; everything thinner is a stem, a beam or a line, and everything
// longer is a beam.
const truth = engravedNotes.flatMap((st) => st.list.map((n) => ({ x: n.x + n.w / 2, ty: n.ty })));
const found = scanned.scan.heads;
let matched = 0;
const taken = new Set();
for (const n of truth) {
  const i = found.findIndex((hd, k) => !taken.has(k) &&
    Math.abs(hd.x - n.x) < hd.space * 0.7 && Math.abs(hd.ty - n.ty) < hd.space * 0.6);
  if (i >= 0) { taken.add(i); matched++; }
}
check(matched >= 33,
  `the noteheads found on the photograph are the notes on the page: ${matched} of ${truth.length}`);
check(found.length - matched <= 6,
  `and little else was taken for one: ${found.length - matched} that are not notes`);

// The clef and the key signature, off the photograph.
//
// Both are read by where they sit rather than by what they look like, which
// is the only thing a photograph gives reliably: a clef is placed by the
// line it names, and a key signature puts its accidentals in a fixed order
// at fixed heights. A sharp and a flat on a scan are both a blob half a
// space wide and two tall, and telling those apart by shape is a coin toss.
const named = scanned.scan.read.map((r) =>
  `${r.clef ?? "?"} ${r.key ?? "?"}${r.signature?.count ? `/${r.signature.count}` : ""}`).join(" ");
check(named === "treble G/1 bass G/1 treble G/1",
  `the menuet photographed is still a menuet in G: ${named}`);

// And a signature of flats, which is the other half of the question. Three
// flats in a row on a blurred scan touch each other, and what separates them
// is that a key signature puts them at different heights by design.
await p.evaluate(() => window.__staff.open("fixtures/scanned-nocturne.pdf"));
const flats = await p.evaluate(() => window.__staff.move(-3));
const spelt = (flats.scan?.read ?? []).map((r) =>
  `${r.clef ?? "?"} ${r.key ?? "?"}${r.signature?.count ? `/${r.signature.count}` : ""}`).join(" ");
check(spelt === "treble Eb/3", `and the nocturne is still in E flat: ${spelt}`);

// A viola reads a third clef, and it is the one that hides.
//
// A C clef covers every part of the stave a bass clef covers and more, so a
// reader that knows only two clefs answers "bass" to it and the whole part
// is moved by a sixth — silently, since a bass part is a perfectly ordinary
// thing for a stave to be. The two are six half-spaces tall against seven,
// which on a photocopy is no difference at all. What is a difference is
// where the weight sits: a bass clef keeps a quarter of its ink below the
// middle line at most, a C clef is drawn symmetrically about that line and
// puts half of it there.
await p.evaluate(() => window.__staff.open("fixtures/scanned-viola.pdf"));
const viola = await p.evaluate(() => window.__staff.move(-1));
const clefs = (viola.scan?.read ?? []).map((r) => r.clef ?? "?").join(" ");
check(clefs === "alto treble bass alto treble",
  `the viola's own clef is read as a viola's: ${clefs}`);

// And one page is in one key, whatever its staves say one at a time.
//
// A lone sharp standing after the clef and a crotchet standing after the
// clef are the same width, the same height, and at the same place on the
// stave. Nothing about one stave settles which it is. The other staves do:
// they are all written in the same key, so they are eleven more readings of
// the same thing. On the scan this was written for, three staves of every
// page were giving a key of their own and the other nine agreed.
check(viola.scan?.key === "G" && viola.scan.agree >= 3,
  `and the page is in one key, by what its staves agree on: ` +
  `${viola.scan?.key} by ${viola.scan?.agree} of ${viola.scan?.voted}`);
check((viola.scan?.read ?? []).every((r) => !r.clef || r.key === "G"),
  `which every stave that was read is then given: ` +
  `${(viola.scan?.read ?? []).map((r) => r.key ?? "-").join(" ")}`);

// --------------------------------------- what in a run is really a guess --
//
// Only the glyphs after the first, and only where the run holds more than
// one mark of its own. Two things were being called guesses that are not,
// and a guess is not pinned — so both of them travelled with the music.
//
//   - A clef. It is set as "& ", one glyph and a space, and the space
//     counts as a character for spacing. Every clef on the page.
//   - A rest, and the dot after it. What a run loses is the places of the
//     chunks pdf.js joined together, and it joins them because they follow
//     one another along a line, which is what a row of noteheads does. A
//     rest and its dot are written in one go.
{
  const item = (str, x, y, w, size) =>
    ({ str, width: w, fontName: "m", transform: [size, 0, 0, size, x, y] });
  const got = glyphsOf({ items: [
    item("& ", 40, 700, 17, 18),        // a clef, with the space it is set with
    item("\u2030.", 170, 690, 10, 18),   // a rest and its dot, written in one go
    item("\u0153 \u0153\u0153", 200, 690, 26, 18),  // and a run of noteheads
  ] }, 800);
  const show = () => got.map((g) => `${g.ch}${g.guessed ? "?" : ""}`).join(" ");
  check(show() === "& \u2030 .? \u0153 \u0153? \u0153?",
    `a clef is not a guess, nor is the first mark of a run: ${show()}`);
  // And the dot after a rest is settled by placeRuns, which knows what a
  // notehead is: a run that does not begin with one was written in a single
  // go, so nothing in it is a guess.
  placeRuns(null, 0, 0, 3, [], got, { musicFont: "m", heads: new Set([0x153]) });
  check(show() === "& \u2030 . \u0153 \u0153? \u0153?",
    `and the dot after a rest belongs to the rest: ${show()}`);
}

// ------------------------------------ a stem is not a bar line, and a run --
//
// Two things a small, densely set chart does that a roomy one does not, both
// of them off fixtures/small-and-beamed-in-g.pdf: it hangs low notes under a
// high beam, so a stem runs the whole height of the stave, and it draws its
// stave lines a point thick against an eight-pixel notehead.
await p.evaluate(() => window.__staff.open("fixtures/small-and-beamed-in-g.pdf"));
await p.evaluate(() => window.__staff.move(0));
const small = await p.evaluate(async () => {
  const sh = await import("/staff-shift.js");
  const c = document.querySelector("canvas");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const doc = await pdfjsLib.getDocument("fixtures/small-and-beamed-in-g.pdf").promise;
  const pg = await doc.getPage(1);
  const glyphs = sh.glyphsOf(await pg.getTextContent(), pg.getViewport({ scale: 1 }).height);
  const staves = sh.findStaves(d, c.width, c.height, 3);
  const music = sh.classifyGlyphs(glyphs, staves);
  const st = staves[0];
  const read = sh.readStaff(st, glyphs, music, staves);
  const notes = sh.nameNotes(st, read, music, glyphs, staves);
  const reach = { top: st.top - st.space * 6.5, bottom: st.bottom + st.space * 6.5 };
  const all = sh.findBarlines(d, c.width, c.height, 3, st, reach);
  const kept = sh.barlinesOf(d, c.width, c.height, 3, st, reach, notes);

  // And the same page with its noteheads reported the way a merged run
  // reports them — all at one height, evenly spaced across their span,
  // which is what pdf.js gives for several noteheads drawn with a single
  // show-text operation. The true positions are right here to check
  // against: they came out of the file one at a time.
  const heads = glyphs.filter((g) => music.heads.has(g.code) && g.font === music.musicFont
    && sh.nearestStaff(staves, g.ty).staff === st).sort((a, b) => a.x - b.x);
  const truth = heads.map((g) => ({ x: g.x, ty: g.ty }));
  // In groups, the way a beamed group is drawn, and every other group left
  // alone: a real page has both kinds on it, and the ones that came out one
  // at a time are what the rest are measured against.
  for (let k = 0; k + 4 < heads.length; k += 8) {
    const run = heads.slice(k, k + 4);
    const span = run[run.length - 1].x - run[0].x;
    const at = run[0].ty, from = run[0].x;
    run.forEach((g, i) => {
      g.ty = at;
      g.x = from + (span * i) / (run.length - 1);
      g.guessed = true;
    });
  }
  const guessed = heads.filter((g) => g.guessed);
  const off = heads.map((g, i) => Math.abs(g.ty - truth[i].ty) > st.half * 0.5 ? i : -1)
    .filter((i) => i >= 0);
  sh.placeRuns(d, c.width, c.height, 3, staves, glyphs, music);
  const right = (i) => Math.abs(heads[i].ty - truth[i].ty) <= st.half * 0.5
    && Math.abs(heads[i].x - truth[i].x) <= st.space * 0.6;
  return { bars: all.length, kept: kept.length, heads: heads.length, moved: guessed.length,
    wrong: off.length, back: off.filter(right).length,
    kept2: heads.map((g, i) => i).filter((i) => !heads[i].guessed && right(i)).length,
    thick: Math.max(1, Math.round(st.weight * 3)), head: st.space * 0.6 * 3 };
});
check(small.bars > small.kept && small.kept === 4,
  `a stem that spans the stave is not a bar line: ${small.bars} columns span it, ${small.kept} are bar lines`);
check(small.thick >= 3 && small.head < small.thick * 2.6,
  `on a stave whose lines are thick against its noteheads: ${small.thick}px of line, ${small.head.toFixed(1)}px of notehead`);

// Noteheads reported at one height, put back by the ink.
check(small.wrong >= 6,
  `a merged run puts its noteheads at one pitch: ${small.wrong} of ${small.moved} in a run land wrong`);
check(small.back >= small.wrong - 1,
  `and the ink puts them back: ${small.back} of ${small.wrong}`);
check(small.kept2 >= small.heads - small.moved - 1,
  `while the ones that were already right are left alone: ${small.kept2}`);

// ------------------------------------------- not everything grey is a scan --
//
// How much of a page is neither ink nor paper is what tells a photograph
// from an export, and it is a margin rather than a wall: our own digital
// fixtures measure under one and a half per cent and a scan seven and up,
// but a dense chart with a watermark across it came in at 3.21 against a
// scan's 4.04. It was then cleaned up as though it were a photograph — a
// one-bit copy of the whole page painted over the canvas, with rings drawn
// on it — while its own staves were used to move the music. A readable
// chart came back looking like a bad photocopy.
//
// The page itself settles it: its notes came out of a font, so somebody
// exported it, so there is nothing to clean up.
await p.evaluate(() => window.__staff.open("fixtures/watermarked-in-g.pdf"));
const gloomy = await p.evaluate(() => window.__staff.move(-3));
const greyEnough = await p.evaluate(async () => {
  const s = await import("/scan.js");
  const c = document.querySelector("canvas");
  return s.looksPhotographed(c.getContext("2d").getImageData(0, 0, c.width, c.height).data);
});
check(greyEnough, "a watermarked page measures like a photograph");
check(!gloomy.scan && gloomy.notes > 0,
  `and is read as music all the same: ${gloomy.notes} notes, cleaned up ${gloomy.scan ? "yes" : "no"}`);

// ------------------------------------ a key signature is written on a stave --
//
// Finale sets a tempo mark over the clef, in the same font as the music, so
// the first mark after the clef on that system is the crotchet of "= 80"
// rather than the first flat. The signature was read off it: one sharp, on
// a page in three flats, and that system alone came back in the wrong key
// with its new signature printed over the old one. Nothing distinguishes
// that crotchet from an accidental except where it is — three spaces above
// the stave, where no key signature has ever been written.
//
// Built by hand rather than engraved, because LilyPond sets its metronome
// marks in a different font instance and so cannot make this mistake.
{
  const space = 10, half = space / 2, top = 100, bottom = top + space * 4;
  const staff = { top, bottom, space, half, weight: 1, x0: 0, x1: 500,
    lines: [0, 1, 2, 3, 4].map((k) => ({ y: top + k * space })) };
  const at = (deg) => bottom - deg * half;
  const g = (code, x, deg, w = 6) => ({ code, x, ty: at(deg), w, font: "m", size: 10 });
  const music = { musicFont: "m", heads: new Set([99]) };
  // Clef, then three flats where a treble stave puts them — B on the middle
  // line, E above it, A below — then the music.
  const flats = [g(1, 20, 2), g(1, 60, 4), g(1, 70, 7), g(1, 80, 3)];
  const real = readStaff(staff, [...flats, g(99, 120, 3), g(99, 150, 5)], music);
  check(real?.signature?.kind === "flat" && real.signature.count === 3,
    `three flats after the clef are three flats: ${JSON.stringify(real?.signature)}`);
  // The same page with a tempo mark over the clef: a note of the music font,
  // between the clef and the first flat, three spaces above the top line.
  // Not a notehead of its own: the metronome's note is one composite glyph,
  // which is why it was taken for an accidental rather than for a note.
  const tempo = g(50, 45, 14);
  const fooled = readStaff(staff, [flats[0], tempo, ...flats.slice(1), g(99, 120, 3), g(99, 150, 5)], music);
  check(fooled?.signature?.kind === "flat" && fooled.signature.count === 3,
    `and still three with a tempo mark over the clef: ${JSON.stringify(fooled?.signature)}`);
}

// ------------------------------------- a notehead set in a second font ----
//
// Finale embeds a subset per font it reaches for, and a lead sheet had its
// half notes come out of a second subset: ten on the page, every one of
// them on a stave, the width of a notehead and square on its degree, and
// none of them in the font the rest of the music was set in. The reader
// kept one font and threw the rest away, so those ten were not notes.
//
// What that costs is not one note. The band that lifts a stave begins at
// the first notehead, so each of the three systems that opened with a half
// note began its band after it: the note stayed at the old pitch while
// everything to its right went up a step, and both slurs across those
// lines came out in two pieces at two heights. "이음줄만 좀 깔끔해져도
// 좋을텐데."
//
// Built by hand because LilyPond sets a page in one font and so cannot make
// this mistake.
{
  const space = 10, half = space / 2, top = 100, bottom = top + space * 4;
  const staff = { top, bottom, space, half, weight: 1, x0: 0, x1: 500,
    lines: [0, 1, 2, 3, 4].map((k) => ({ y: top + k * space })) };
  const at = (deg) => bottom - deg * half;
  const g = (code, x, deg, font = "m") => ({ code, x, ty: at(deg), w: 6, font, size: 10, run: x });
  // A clef, three flats, then a half note of the second font where the
  // music starts and the rest of the bar in the first.
  const furniture = [g(2, 10, 2), g(1, 55, 4), g(1, 65, 7), g(1, 75, 3)];
  const halves = [g(7, 120, 3, "n"), g(7, 260, 5, "n"), g(7, 400, 8, "n")];
  const quavers = [0, 1, 2, 4, 6, 7, 5, 3].map((deg, i) => g(99, 200 + i * 25, deg));
  const glyphs = [...furniture, ...halves, ...quavers].sort((a, b) => a.x - b.x);
  const music = classifyGlyphs(glyphs, [staff]);
  check(music.musicFont === "m", `the font most of the music is in is the music font: ${music.musicFont}`);
  check(music.headsOf?.get("n")?.has(7) === true,
    `and a notehead in a second font is still a notehead: ${[...(music.headsOf?.keys() ?? [])].join(",")}`);
  const read = readStaff(staff, glyphs, music, [staff]);
  check(read?.signature?.kind === "flat" && read.signature.count === 3,
    `the key signature is read past it: ${JSON.stringify(read?.signature)}`);
  check(read?.firstHead?.x === 120,
    `the first notehead on the stave is the one that is really first: ${read?.firstHead?.x}`);
  // The band starts before it, which is the whole point: everything from
  // here rightwards moves, and a slur that begins at this note is not cut.
  check(read?.musicStartX < 120 && read.musicStartX > 81,
    `so the music starts after the key signature and before that note: ${read?.musicStartX}`);
  const named = nameNotes(staff, read, music, glyphs, [staff]);
  check(named.length === 11, `and all eleven noteheads are named: ${named.length}`);
}

// ------------------------------------------- and the words are not notes --
//
// The measurements that say what a notehead is were drawn up against a
// page's main font, where a kind is a hundred glyphs and a median means
// something. Set loose on a second font they are three or four glyphs wide,
// and on 밤편지 they let the lyrics in: the dash that runs between two
// syllables is a notehead's width, it is written on four different degrees
// over the page, and how far it sits off a degree is a number about the
// stave above it rather than about the dash. At nine render scales out of
// fourteen it came back a notehead — and Korean syllables with it — and
// every one was then given the ledger lines a note six spaces under the
// stave needs, drawn straight through the words. "이젠 가사가 깨짐."
//
// Nothing about the glyphs tells them apart. Where they sit does, and so
// does the font they came in: a subset that carries a notehead carries a
// handful of marks, a subset that carries words carries the alphabet.
{
  const space = 10, half = space / 2, top = 100, bottom = top + space * 4;
  const staff = { top, bottom, space, half, weight: 1, x0: 0, x1: 500,
    lines: [0, 1, 2, 3, 4].map((k) => ({ y: top + k * space })) };
  const at = (deg) => bottom - deg * half;
  const g = (code, x, deg, font = "m") => ({ code, x, ty: at(deg), w: 6, font, size: 10, run: x });
  const quavers = [0, 1, 2, 4, 6, 7, 5, 3].map((deg, i) => g(99, 100 + i * 25, deg));
  // A line of words under the stave: the dash that joins two syllables,
  // written often enough and on enough different degrees to pass every
  // test that is about the glyph rather than about where it is.
  const dashes = [-12, -12.1, -11.9, -12.2].map((deg, i) => g(45, 120 + i * 80, deg, "w"));
  const words = "가나다라마바사".split("").map((ch, i) =>
    g(ch.codePointAt(0), 140 + i * 40, -12, "w"));
  const lyric = classifyGlyphs([...quavers, ...dashes, ...words], [staff]);
  check(lyric.headsOf?.has("w") !== true,
    `a line of words under the stave is not a second font of noteheads: ${[...(lyric.headsOf?.keys() ?? [])].join(",")}`);
  // And the same dashes, in a font that holds nothing else, still are not:
  // they are not on the stave, and that is what settles it.
  const bare = classifyGlyphs([...quavers, ...dashes], [staff]);
  check(bare.headsOf?.has("w") !== true,
    `nor on their own: ${[...(bare.headsOf?.keys() ?? [])].join(",")}`);
}

// ------------------------------- a watermark is not part of the line ------
//
// A ledger line is read off the page before it is rubbed out, so that the
// new ones can be drawn the length, the weight and the shade the engraver
// drew his. The reading follows the line out to the paper — a renderer
// greys the edge of a line rather than dropping it, and a grey row left
// behind travels with the music just as a black one does — and it took
// paper to mean anything lighter than 245.
//
// On a watermarked page that is not paper. 밤편지 carries a pale blue stamp
// across the middle of it at 234, so the walk went out of the ledger line,
// into the watermark, and kept going: the line's middle came back 33 rows
// below the line and its shape came back 23 rows deep. Every ledger on that
// stave was then painted as a grey block two and a half spaces further
// down — in the gap under the stave, which is where the words are.
// "여기 깨진거 보이지?"
{
  const scale = 3, space = 10, bw = 120, bh = 80, row = 30;
  const make = (stamp) => {
    const data = new Uint8ClampedArray(bw * bh * 4).fill(255);
    const put = (x, y, v) => {
      const i = (y * bw + x) * 4;
      data[i] = data[i + 1] = v; data[i + 2] = 255; data[i + 3] = 255;
    };
    // A pale blue stamp over the lower half of the band, paper to the eye
    // and not to a threshold of 245.
    if (stamp) for (let y = row + 2; y < bh; y++) for (let x = 0; x < bw; x++) put(x, y, 234);
    // And a ledger line, three rows of it, with the note sitting on it.
    for (let y = row - 1; y <= row + 1; y++) for (let x = 20; x <= 70; x++) put(x, y, 0);
    return { data };
  };
  const n = { x: 7, w: 6, degree: -2, ty: row / scale };
  const read = (stamp) =>
    measureLedger(make(stamp), bw, bh, scale, 0, 0, row / scale, n, space);
  const clean = read(false), stamped = read(true);
  check(clean && stamped, `a ledger line is found either way: ${!!clean} ${!!stamped}`);
  check(Math.abs(stamped.off) <= 2,
    `a watermark under a ledger line does not drag it down the page: off ${stamped.off} (clean ${clean.off})`);
  check(stamped.shape.length <= clean.shape.length + 4,
    `nor swallow its shape: ${stamped.shape.length} rows against ${clean.shape.length}`);
  check(stamped.thick === clean.thick && Math.abs(stamped.len - clean.len) < 0.01,
    `and the line is the same line: ${stamped.thick}/${clean.thick} ${stamped.len}/${clean.len}`);
}

// ----------------------- nor is the note's own row a reading of the line --
//
// How long a ledger line is, how thick, and where it sits are all read off
// the page before the old ones are rubbed out, so the new ones can be drawn
// to match. The reading follows a run of ink across a single row.
//
// On a note's own row there is always the head's ink to find, so the
// reading never comes back empty — it comes back the head. Where the
// engraver's line does not land on the row the stave reckons, that is all
// it finds: one notehead reported as a ledger line.
//
// Measured on the stave that showed it: eight such readings between five
// and six points against five of the line itself at eleven, and the middle
// answer was the head's. Nothing is drawn from the length — the drawing was
// right — but the rubbing is sized from it, and a run longer than a ledger
// line can be is left alone on the grounds that it is a slur. So that
// stave's ledger lines were never rubbed out: four of them went up a step
// with the music and came to rest half a step above the notes they had
// carried, with the new ones drawn underneath. "덧줄 정리."
//
// The weight already came from the other rows. This is the same rule for
// the length and the middle, and this is why it is needed. No committed
// fixture moves the median: it takes an engraver whose line misses the
// reckoned row, and LilyPond's does not.
{
  const scale = 3, space = 10, bw = 160, bh = 90, row = 40;
  // A ledger line two and a fifth spaces across, and a notehead one and
  // three tenths across sitting on it — the proportions this engraver uses.
  const band = (lineAt) => {
    const data = new Uint8ClampedArray(bw * bh * 4).fill(255);
    const put = (x, y) => { const i = (y * bw + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; };
    if (lineAt !== null) for (let y = lineAt - 1; y <= lineAt + 1; y++) for (let x = 6; x <= 72; x++) put(x, y);
    for (let y = row - 13; y <= row + 13; y++) for (let x = 20; x <= 58; x++) put(x, y);
    return { data };
  };
  const n = { x: 7, w: 6, degree: -2, ty: row / scale };
  const read = (lineAt) => measureLedger(band(lineAt), bw, bh, scale, 0, 0, row / scale, n, space);
  const onRow = read(row);
  check(onRow && Math.abs(onRow.len - 22) < 1,
    `with the line on the row, the row reads the line: ${onRow?.len.toFixed(1)}pt of 22`);
  check(onRow && Math.abs(onRow.off) <= 1 && onRow.thick <= 4,
    `and reads it where it is: off ${onRow?.off}, ${onRow?.thick} rows thick`);
  // And where the line is not on the row, the head is all there is to find.
  // A probe that found no line says nothing about the line, and a row where
  // no probe found one has no line on it to measure.
  check(read(row + 4) === null,
    `with the line off the row, the row is not a reading of it: ${JSON.stringify(read(row + 4))}`);
  check(read(null) === null,
    `and with no line there at all, nothing is read: ${JSON.stringify(read(null))}`);
}

// ------------------------- the same pitch, written twice, read as one ----
//
// Which line or space a notehead is on is a rounding, and an engraver does
// not write a pitch at the same height every time. On one chart's bottom
// stave the four notes of one bar came out two tenths of a step below their
// line and the four of another six tenths below theirs — one pitch, eight
// noteheads, and the rounding split them down the middle: four on the line,
// four in the space under it.
//
// They went up a step together, as one band of ink does, and then four of
// them were given the ledger line that belongs to a note on a line while
// the other four, at the same height, were not. "동그라미 친 부분 덧줄
// 정리."
//
// Nothing on the page settles it: the ink reads the same as the file does,
// a hair under half a step, and the ledger under it is drawn as low as the
// head. What settles it is that they are one pitch — two pitches are a
// whole step apart and cannot both land inside half of one.
{
  const space = 10, half = space / 2, top = 100, bottom = top + space * 4;
  const staff = { top, bottom, space, half, weight: 1, x0: 0, x1: 500,
    lines: [0, 1, 2, 3, 4].map((k) => ({ y: top + k * space })) };
  const music = { musicFont: "m", heads: new Set([99]) };
  const read = { kind: "bass", signature: { kind: "none", count: 0 }, musicStartX: 0,
    clef: { font: "m" } };
  const g = (x, deg) => ({ code: 99, x, ty: bottom - deg * half, w: 6, font: "m", size: 10 });
  const split = nameNotes(staff, read, music, [
    g(20, -2.2), g(40, -2.2), g(60, -2.2), g(80, -2.2), g(100, -2.2),
    g(200, -2.6), g(220, -2.6), g(240, -2.6)], [staff]);
  check(new Set(split.map((n) => n.degree)).size === 1,
    `one pitch written at two heights is one pitch: ${JSON.stringify(split.map((n) => n.degree))}`);
  check(split[0].degree === -2,
    `and it is the one most of them were written as: ${split[0].degree}`);
  // And a pitch that really is another pitch stays another pitch. A whole
  // step is 1.0 and nothing here is within half of that.
  const apart = nameNotes(staff, read, music, [
    g(20, -2.2), g(40, -2.2), g(60, -2.2), g(300, -3.2), g(320, -3.2)], [staff]);
  check(new Set(apart.map((n) => n.degree)).size === 2,
    `but a step apart is still a step apart: ${JSON.stringify(apart.map((n) => n.degree))}`);
}

// --------------------------------------------------- which ink is a word --
//
// A PDF says so: every mark carries a font and a string, and that is how
// the lyrics and the chord symbols are held still while the notes move. A
// photograph says nothing, and a page moved without knowing takes the words
// down a step with the notes.
//
// So this is checked the way the reading of a score is checked: against
// something the reader has never seen. fixtures/scanned-words.pdf is a
// photograph of fixtures/words-and-music-in-g.pdf, and that one still has
// its text layer — every letter on it, with a position. The question is how
// much of that the photograph gives back.
await p.evaluate(() => window.__staff.open("fixtures/scanned-words.pdf"));
const lettered = await p.evaluate(() => window.__staff.move(-1));
const letters = await p.evaluate(async () => {
  const sh = await import("/staff-shift.js");
  const doc = await pdfjsLib.getDocument("fixtures/words-and-music-in-g.pdf").promise;
  const pg = await doc.getPage(1);
  const vp = pg.getViewport({ scale: 1 });
  const glyphs = sh.glyphsOf(await pg.getTextContent(), vp.height);
  const c = document.createElement("canvas");
  c.width = Math.ceil(vp.width * 3); c.height = Math.ceil(vp.height * 3);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: g, viewport: pg.getViewport({ scale: 3 }) }).promise;
  const staves = sh.findStaves(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, 3);
  const music = sh.classifyGlyphs(glyphs, staves);
  const space = staves[0].space;
  return glyphs
    .filter((x) => x.font !== music.musicFont && /[A-Za-z0-9]/.test(x.ch))
    .map((x) => ({ ch: x.ch, x: x.x, ty: x.ty, w: x.w, size: x.size,
      away: sh.nearestStaff(staves, x.ty).away / space }));
});
// The title and the composer are lettering too, but they are nowhere near a
// stave and would never be moved; the question is about the words that are.
const near = letters.filter((x) => x.away <= 6);
const boxes = lettered.scan?.words ?? [];
const space = 7.5;
// pdf.js gives a glyph's baseline, so its ink is above that.
const covered = (t) => boxes.some((b) =>
  Math.min(t.x + t.w, b.x + b.w) - Math.max(t.x, b.x) > -space * 0.2 &&
  Math.min(t.ty + t.size * 0.08, b.ty + b.h) - Math.max(t.ty - t.size * 0.72, b.ty) > -space * 0.2);
const lit = near.filter(covered).length;
check(lit >= near.length * 0.9,
  `the lettering on the photograph is the lettering on the page: ${lit} of ${near.length} letters`);
check(boxes.length >= 50 && boxes.length <= 90,
  `found as that many words: ${boxes.length}`);

// The other half, and the half that matters more: a box round a stem or a
// notehead would hold the music still while the stave moved under it.
const hollow = boxes.filter((b) => !letters.some((t) =>
  Math.min(t.x + t.w, b.x + b.w) - Math.max(t.x, b.x) > -space * 0.2 &&
  Math.min(t.ty + t.size * 0.08, b.ty + b.h) - Math.max(t.ty - t.size * 0.72, b.ty) > -space * 0.2));
check(hollow.length <= 3,
  `and little that is not lettering was taken for it: ${hollow.length} boxes with no letter in them`);

// A page with no words near the staves gets no boxes near them. The viola
// fixture is a title, a subtitle and three systems of nothing but music.
await p.evaluate(() => window.__staff.open("fixtures/scanned-viola.pdf"));
const quiet = await p.evaluate(() => window.__staff.move(-1));
const onMusic = (quiet.scan?.words ?? []).filter((b) =>
  (quiet.scan.staves ? true : false) && b.ty > 150);
check(onMusic.length === 0,
  `a page whose only words are its title gets no boxes over the music: ${onMusic.length}`);

// And a page that was written as music never goes near any of that.
await p.evaluate(() => window.__staff.open("fixtures/menuet-in-g.pdf"));
const engraved = await p.evaluate(() => window.__staff.move(-3));
check(!engraved.scan && engraved.notes > 0,
  `an engraved page is read as it stands, untouched: ${JSON.stringify(engraved.scan ?? null)}`);

// ------------------------------------------------ what is not a stave line --
//
// A volta bracket, a long hairpin and the rule under a title are all a row
// of ink most of the way across the page. One of them a space above a stave
// gets swept into it, the grid is built on the bracket, every note is read a
// step out, and the fifth line is left over to start a group of its own that
// is thrown away for being too short — so the stave comes back wrong, or does
// not come back at all.
const grouping = await p.evaluate(async () => {
  const { findStaves } = await import("./staff-shift.js");
  const w = 600, h = 200;
  const paint = (rows) => {
    const d = new Uint8ClampedArray(w * h * 4).fill(255);
    for (const [y, x0, x1] of rows) {
      for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
    }
    return findStaves(d, w, h, 1);
  };
  const stave = (top) => [0, 1, 2, 3, 4].map((k) => [top + k * 10, 40, 560]);
  return {
    plain: paint(stave(60)).map((s) => s.lines.map((l) => l.y)),
    withBracket: paint([[48, 300, 560], ...stave(60)]).map((s) => s.lines.map((l) => l.y)),
    withRule: paint([[20, 40, 560], ...stave(60)]).map((s) => s.lines.map((l) => l.y)),
  };
});
check(grouping.plain.length === 1 && grouping.plain[0].join(",") === "60,70,80,90,100",
  `five even lines are one stave: ${JSON.stringify(grouping.plain)}`);
check(grouping.withBracket.length === 1 && grouping.withBracket[0].join(",") === "60,70,80,90,100",
  `a bracket starting half way across is not one of them: ${JSON.stringify(grouping.withBracket)}`);
check(grouping.withRule.length === 1 && grouping.withRule[0].join(",") === "60,70,80,90,100",
  `nor is a rule four spaces above: ${JSON.stringify(grouping.withRule)}`);

// ------------------------------------------------------------- the rules ---
//
// The step count comes from the key names, never from the semitones, and
// that is checked here rather than through a rendering because it is the
// one piece of arithmetic the whole thing rests on.
const rules = await p.evaluate(async () => {
  const { plan, keyOfSignature } = await import("./staff-shift.js");
  return {
    bbDown3: plan("Bb", -3),
    gUp2: plan("G", 2),
    cDown1: plan("C", -1),
    cUp6: plan("C", 6),
    none: plan("D", 0),
    sigs: [keyOfSignature({ kind: "sharp", count: 1 }), keyOfSignature({ kind: "flat", count: 2 }),
           keyOfSignature({ kind: "none", count: 0 })],
  };
});
check(rules.bbDown3.toKey === "G" && rules.bbDown3.steps === -2,
  `B flat down three is G, two steps down: ${JSON.stringify(rules.bbDown3)}`);
check(rules.gUp2.toKey === "A" && rules.gUp2.steps === 1,
  `G up two is A, one step up: ${JSON.stringify(rules.gUp2)}`);
check(rules.cDown1.toKey === "B" && rules.cDown1.steps === -1,
  `C down one is B, one step down — not C flat: ${JSON.stringify(rules.cDown1)}`);
check(Math.abs(rules.cUp6.steps) <= 3,
  `a tritone goes the short way round the stave: ${JSON.stringify(rules.cUp6)}`);
check(rules.none.steps === 0 && rules.none.toKey === "D",
  `and a chart that has not moved does not move: ${JSON.stringify(rules.none)}`);
check(rules.sigs.join(" ") === "G Bb C", `signatures name their keys: ${rules.sigs.join(" ")}`);

// --------------------------------------------- when nothing is supposed to --
//
// A semitone down from G is G flat, and G flat major is spelt with the same
// letters as G major: G♭ A♭ B♭ C♭ D♭ E♭ F. Every note keeps its place and
// only the key signature changes. The same going up a semitone from B flat,
// which is B. Both are right, and both look exactly like a broken button —
// reported as "조 시그니쳐 샵 플랫은 바뀌는데 노트는 그대로임", on a chart
// where the other five moves all worked.
const still = await p.evaluate(async () => {
  const { plan } = await import("./staff-shift.js");
  return { gDown: plan("G", -1), bbUp: plan("Bb", 1), dDown: plan("D", -1),
           gDownTwo: plan("G", -2), bbDown: plan("Bb", -1) };
});
check(still.gDown.toKey === "Gb" && still.gDown.steps === 0,
  `a semitone down from G is G flat, and nothing moves: ${JSON.stringify(still.gDown)}`);
check(still.bbUp.toKey === "B" && still.bbUp.steps === 0,
  `a semitone up from B flat is B, and nothing moves: ${JSON.stringify(still.bbUp)}`);
check(still.dDown.toKey === "Db" && still.dDown.steps === 0,
  `nor from D to D flat: ${JSON.stringify(still.dDown)}`);
check(still.gDownTwo.steps === -1 && still.bbDown.steps === -1,
  `while a tone from G, or a semitone from B flat, does: ` +
  `${JSON.stringify([still.gDownTwo, still.bbDown])}`);

// ------------------------------------------------- the sign beside a note --
//
// A note with no sign never grows one: transposing maps a scale degree to a
// scale degree. A note with one has to be worked out again, and the working
// is the place a plausible answer hides — E natural in B flat is the raised
// fourth, and the raised fourth of G is C sharp. C natural is what you get by
// moving the letters and leaving the sign alone, and it is a semitone wrong.
const signs = await p.evaluate(async () => {
  const { respell } = await import("./staff-shift.js");
  return {
    raisedFourth: respell("E", 0, -3, -2),
    flatSeventh: respell("A", -1, -3, -2),
    dFlatUpATone: respell("D", -1, 2, 1),
    plain: respell("C", 0, 2, 1),
  };
});
check(signs.raisedFourth.letter === "C" && signs.raisedFourth.sign === 1,
  `E natural in B flat is C sharp in G, not C natural: ${JSON.stringify(signs.raisedFourth)}`);
check(signs.flatSeventh.letter === "F" && signs.flatSeventh.sign === 0,
  `A flat in B flat is F natural in G — the sign goes, the pitch does not: ${JSON.stringify(signs.flatSeventh)}`);
check(signs.dFlatUpATone.letter === "E" && signs.dFlatUpATone.sign === -1,
  `D flat up a tone is E flat: ${JSON.stringify(signs.dFlatUpATone)}`);
check(signs.plain.letter === "D" && signs.plain.sign === 0,
  `and a note with nothing beside it stays that way: ${JSON.stringify(signs.plain)}`);
// On the page: the nocturne's D flat is the only accidental in its music, and
// up a tone into F major it is an E flat. So it is found, and it is written
// again — every note that had a sign gets one back.
const noted = noc.perStaff.reduce((a, s) => a + s.accidentals, 0);
const kept = noc.perStaff.reduce((a, s) => a + s.accidentalsWritten, 0);
check(noted >= 2 && kept === noted,
  `the accidentals in the music were found and rewritten: ${kept}/${noted}`);

// And the stems. Most of the notes that cross the middle line are in beamed
// groups and are left, which is the point of counting both.
const turned = got.perStaff.reduce((a, s) => a + s.stemsTurned, 0);
const leftAlone = got.perStaff.reduce((a, s) => a + s.stemsLeft, 0);
check(turned >= 1, `stems were turned where they could be: ${turned}`);
check(leftAlone >= 1, `and left where a beam is drawn off them: ${leftAlone}`);

// ------------------------------------------- a ledger line is a dash, not --
//                                              a line under the whole bar
//
// "여기가 가로줄이 그냥없으면 되는데 있어서 엄청 헷갈리네."
//
// How long a ledger line is used to come off the notehead's width, and that
// width is an advance rather than a measurement. On the chart this was
// reported from — Finale, stave spaces of 5pt — a notehead advance reads
// 8.48pt for a head nearer 6pt across, so `w * 1.66` drew a 14pt ledger
// where the printed ones are 6.7pt. Three notes in a row came back joined
// into one 26pt line running under the music: a sixth stave line, where the
// page has three short dashes.
//
// Finale draws them 1.33 stave spaces long and LilyPond 2.07, so there is no
// number to pick. The line about to be rubbed out is measured instead, and
// the new one is drawn to match it.
const ledgerLengths = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const c = document.querySelector("canvas");
  const scale = window.__staff.scale;
  const read = (steps) => {
    const { data, width: w } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    const out = [];
    for (const st of rep.perStaff ?? []) {
      const g = st.geometry;
      if (!g?.lines?.length) continue;
      for (const n of st.list ?? []) {
        const deg = n.degree + steps;
        if (deg >= 0 && deg <= 8) continue;
        const d = deg > 8 ? 10 : -2;                  // the one nearest the stave
        const y = Math.round((g.bottom - d * g.half) * scale);
        const cx = Math.round((n.x + n.w * 0.46) * scale);
        if (data[(y * w + cx) * 4] >= 128) continue;
        let l = cx; while (l > 0 && data[(y * w + l - 1) * 4] < 128) l--;
        let r = cx; while (r < w - 1 && data[(y * w + r + 1) * 4] < 128) r++;
        const len = (r - l + 1) / scale;
        if (len < g.space * 0.5 || len > g.space * 4) continue;  // merged, or a beam
        out.push(len);
      }
    }
    return out.sort((a, b) => a - b);
  };
  const drawn = read(rep.perStaff[0]?.steps ?? 0);
  await window.__staff.move(0);
  await new Promise((r) => setTimeout(r, 400));
  const printed = read(0);
  const mid = (a) => (a.length ? a[Math.floor(a.length / 2)] : null);
  return { printed: mid(printed), drawn: mid(drawn), n: drawn.length };
}, [file, by]);

for (const [file, by] of [["fixtures/nocturne-in-e-flat.pdf", 2], ["fixtures/menuet-in-g.pdf", 2]]) {
  const got = await ledgerLengths(file, by);
  check(got.n >= 3 && got.printed && Math.abs(got.drawn - got.printed) < 0.6,
    `${file.replace(/.*\//, "")}: a ledger comes back the length the engraver drew it`
    + ` (${got.printed?.toFixed(2)}pt printed, ${got.drawn?.toFixed(2)}pt drawn, ${got.n} of them)`);
}

// ------------------------------------------- the noteheads come back whole --
//
// "여전히 음표머리가 깎임."
//
// Twice now a rule written to take a line off the page has taken a bite out
// of the notes instead — once a sweep that could not tell a ledger line from
// the top edge of a hollow head, once a rubbing sized from a measurement
// that had run into the head it was measuring past. Both shipped. Neither
// was caught by anything here, because everything here was watching the
// lines.
//
// So: a notehead has as much ink in it after the move as it had before. The
// box is the head's own, carried to where the head has gone.
const headInk = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const scale = window.__staff.scale;
  const ink = (steps) => {
    const c = document.querySelector("canvas");
    const { data, width: w } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    const out = [];
    for (const st of rep.perStaff ?? []) {
      const g = st.geometry;
      if (!g?.lines?.length) continue;
      for (const n of st.list ?? []) {
        const cx = (n.x + n.w * 0.46) * scale;
        const cy = (n.ty - steps * g.half) * scale;
        const rx = Math.round(n.w * 0.42 * scale), ry = Math.round(g.half * 0.8 * scale);
        let k = 0;
        for (let y = Math.round(cy) - ry; y <= Math.round(cy) + ry; y++) {
          for (let x = Math.round(cx) - rx; x <= Math.round(cx) + rx; x++) {
            if (data[(y * w + x) * 4] < 128) k++;
          }
        }
        out.push(k);
      }
    }
    return out;
  };
  const after = ink(rep.perStaff[0]?.steps ?? 0);
  await window.__staff.move(0);
  await new Promise((r) => setTimeout(r, 400));
  const before = ink(0);
  // Head by head, how much of it survived. The median, so one note that a
  // beam or a slur happens to cross does not speak for the page.
  const kept = before.map((b, i) => (b > 8 ? after[i] / b : null)).filter((x) => x !== null);
  kept.sort((a, b) => a - b);
  // Not the middle one. A rule that eats noteheads does not eat all of them
  // — the one that shipped took a bite out of eight notes of thirty-six —
  // and a median sails straight past that. What matters is how many came
  // back less than whole.
  return { n: kept.length, bitten: kept.filter((k) => k < 0.7).length,
    mid: kept[kept.length >> 1] ?? 0 };
}, [file, by]);

for (const file of ["fixtures/nocturne-in-e-flat.pdf", "fixtures/viola-and-piano-in-g.pdf",
                    "fixtures/menuet-in-g.pdf"]) {
  const got = await headInk(file, 2);
  // A handful always measures short: a head the turned stem used to stand
  // in, a head under a beam the box clips. One in thirty is slack enough to
  // live with and nothing like enough to hide a rule that eats them.
  const room = Math.max(2, Math.round(got.n * 0.03));
  check(got.n >= 8 && got.bitten <= room,
    `${file.replace(/.*\//, "")}: the noteheads come back whole`
    + ` (${got.n} of them, ${got.bitten} short of it, ${room} allowed)`);
}

// ------------------------------- the stave comes back the weight it was in --
//
// The lines are rubbed off the copy and drawn again on every key change, and
// they were being drawn at the weight the reader measured — which rounds to
// a single pixel on a chart whose lines are printed as a black row with a
// grey one against it. A crisp black row on its own is lighter than that,
// and on a phone, where the page is scaled down to the screen, which of the
// five then disappears is down to where each one lands in the scaling.
// "맨윗줄은 오선지 4번째줄이 안보이고."
const staveWeight = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const s = window.__staff.scale;
  const mid = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);
  const weigh = () => {
    const c = document.querySelector("canvas");
    const { data, width: w, height: h } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    // To the paper, not to the black: the grey row against a line is part of
    // how heavy it looks.
    const ink = (x, y) => y >= 0 && y < h && data[(y * w + x) * 4] < 215;
    const seen = [];
    for (const st of rep.perStaff ?? []) {
      const g = st.geometry;
      if (!g?.lines?.length) continue;
      for (const l of g.lines) {
        const y = Math.round(l * s);
        let least = null;
        for (let k = 1; k < 40; k++) {
          const x = Math.round((g.x0 + (g.x1 - g.x0) * k / 40) * s);
          if (!ink(x, y)) continue;
          let t = y; while (ink(x, t - 1)) t--;
          let b = y; while (ink(x, b + 1)) b++;
          if (least === null || b - t + 1 < least) least = b - t + 1;
        }
        if (least !== null) seen.push(least);
      }
    }
    return mid(seen);
  };
  const after = weigh();
  await window.__staff.move(0);
  await new Promise((r) => setTimeout(r, 400));
  return { before: weigh(), after };
}, [file, by]);

for (const file of ["fixtures/low-bass-in-b-flat.pdf", "fixtures/nocturne-in-e-flat.pdf"]) {
  const got = await staveWeight(file, 2);
  check(got.before > 0 && got.after >= got.before,
    `${file.replace(/.*\//, "")}: the stave comes back the weight it was printed`
    + ` (${got.before}px printed, ${got.after}px after)`);
}

// ------------------ a sign the move rewrites replaces the old one, not joins it --
//
// The old mark is rubbed out and the new one written in its place, and what
// does the rubbing is a rule that spares ink reaching the edge of the box
// because that is something passing through. When the accidental is touching
// that something the rule spares the accidental too, and then the new sign
// is drawn on top of the old: a flat with a natural over it, which reads as
// a flat. "밤편지 동그라미가 조옮김 하면 제자리가 되야지."
//
// There is no need to know which sign is which to catch that. One sign in
// place of another is about as much ink as was there before, and never
// appreciably more. Two signs on top of each other are more.
const signInk = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const s = window.__staff.scale, c = document.querySelector("canvas");
  const g = c.getContext("2d");
  const boxes = [];
  for (const st of rep.perStaff ?? []) {
    const sp = st.geometry.space;
    for (const a of st.signs ?? []) {
      if (!a.handled || a.to === a.was || a.to === null || a.to === undefined) continue;
      const x0 = Math.round((a.x - sp * 0.2) * s), x1 = Math.round(a.nx * s);
      const y0 = Math.round((a.ty - sp * 2.05) * s), y1 = Math.round((a.ty + sp * 1.75) * s);
      if (x1 - x0 < 3 || y1 - y0 < 3 || x0 < 0 || y0 < 0) continue;
      boxes.push({ x0, y0, w: x1 - x0, h: y1 - y0, was: a.was, to: a.to });
    }
  }
  const ink = () => boxes.map((bx) => {
    const d = g.getImageData(bx.x0, bx.y0, bx.w, bx.h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 200) n++;
    return n;
  });
  const after = ink();
  await window.__staff.move(0);
  await new Promise((r) => setTimeout(r, 400));
  const before = ink();
  const fat = [];
  for (let k = 0; k < boxes.length; k++) {
    if (after[k] > before[k] * 1.15 + 4) fat.push(`${before[k]}->${after[k]}`);
  }
  return { n: boxes.length, fat };
}, [file, by]);

for (const [file, by] of [["fixtures/accidentals-in-g.pdf", -1],
  ["fixtures/accidentals-in-e-flat.pdf", 1], ["fixtures/nocturne-in-e-flat.pdf", 1],
  ["fixtures/accidentals-in-g.pdf", 2]]) {
  const got = await signInk(file, by);
  check(got.n > 0 && got.fat.length === 0,
    `${file.replace(/.*\//, "")} ${by > 0 ? "+" : ""}${by}: a rewritten sign replaces the old one`
    + ` (${got.n} rewritten${got.fat.length ? `, ${got.fat.length} came back heavier: ${got.fat.join(" ")}` : ""})`);
}

// --------------------- the stave under the new key signature is still a stave --
//
// The box the old key is rubbed out of has the five lines put back across it,
// each row in the shade that row is drawn in just past the box. That shade
// was read from one column a little to the right of the box — and on the
// first system of a page, a little to the right of the key signature is the
// time signature: a solid glyph taller than the window the reader looks
// through. Every row of it read as ink, so each of the five lines went back
// as a bar thirteen rows deep and the key came out a black ladder with the
// sharps sitting on top of it, on both staves of the brace.
// "첫페이지가 또 불안하네."
//
// So, line by line: the thinnest the line gets anywhere inside the box,
// against the thinnest it gets out on the open stave. The accidentals stand
// in the box and their strokes are thick, so a narrow box — one sharp, say —
// can be covered by the sharp itself and read thick honestly. A line or two
// of a page that way is the engraving; five of them are a ladder.
const patchWeight = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const s = window.__staff.scale;
  const c = document.querySelector("canvas");
  const { data, width: w, height: h } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  const ink = (x, y) => y >= 0 && y < h && x >= 0 && x < w && data[(y * w + x) * 4] < 215;
  const runAt = (x, y) => {
    if (!ink(x, y)) return 0;
    let t = y; while (ink(x, t - 1)) t--;
    let b = y; while (ink(x, b + 1)) b++;
    return b - t + 1;
  };
  let bad = 0, lines = 0;
  const list = [];
  for (const st of rep.perStaff ?? []) {
    const g = st.geometry;
    if (!g?.lines?.length || !(g.keyW > 0)) continue;
    const from = Math.round((g.keyX - g.space * 0.45) * s);
    const to = Math.round((g.keyX + g.keyW) * s);
    for (const l of g.lines) {
      const y = Math.round(l * s);
      let box = null, open = null;
      for (let x = from; x <= to; x++) {
        const n = runAt(x, y);
        if (n && (box === null || n < box)) box = n;
      }
      for (let k = 1; k < 40; k++) {
        const x = Math.round((g.x0 + (g.x1 - g.x0) * k / 40) * s);
        const n = runAt(x, y);
        if (n && (open === null || n < open)) open = n;
      }
      if (box === null || open === null) continue;
      lines++;
      if (box > open + 3) { bad++; list.push(`${box}/${open}`); }
    }
  }
  return { bad, lines, list };
}, [file, by]);

for (const file of ["fixtures/menuet-in-g.pdf", "fixtures/nocturne-in-e-flat.pdf",
  "fixtures/low-bass-in-b-flat.pdf"]) {
  const got = await patchWeight(file, 2);
  const room = Math.max(1, Math.round(got.lines * 0.08));
  check(got.lines > 0 && got.bad <= room,
    `${file.replace(/.*\//, "")}: the key signature is not a black ladder`
    + ` (${got.bad} of ${got.lines} lines thick in the box, ${room} allowed`
    + `${got.list.length ? `: ${got.list.join(" ")}` : ""})`);
}

// ---------------------------- a ledger comes back the weight it was drawn in --
//
// A ledger line is not the weight of a stave line. On a chart set with a
// hairline stave and heavy ledgers, drawing the new ones at the stave's
// weight puts a line a third as dark as the printed one under every note
// that needs one — and on a phone, where the page is scaled down to the
// screen, a single-pixel line is grey where a three-pixel one is black. A
// row of notes then has a row of ledger lines in two different colours:
// "전체적으로 덧줄이 흔들려."
const ledgerWeight = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const s = window.__staff.scale;
  const mid = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);
  const weigh = (shift) => {
    const c = document.querySelector("canvas");
    const { data, width: w, height: h } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    const ink = (x, y) => y >= 0 && y < h && data[(y * w + x) * 4] < 215;
    const seen = [], lines = [];
    for (const st of rep.perStaff ?? []) {
      const g = st.geometry;
      if (!g?.lines?.length) continue;
      const bottom = g.lines[g.lines.length - 1];
      // The stave's own weight, for something to measure the ledger against.
      for (const l of g.lines) {
        const y = Math.round(l * s), x = Math.round((g.x0 + g.x1) * 0.5 * s);
        if (!ink(x, y)) continue;
        let t = y; while (ink(x, t - 1)) t--;
        let b = y; while (ink(x, b + 1)) b++;
        if (b - t + 1 <= 6) lines.push(b - t + 1);
      }
      for (const n of st.list ?? []) {
        const deg = n.degree + shift;
        for (const d of [-2, -4, -6, 10, 12, 14]) {
          if (d < 0 ? d < deg : d > deg) continue;
          const y = Math.round((bottom - d * g.half) * s);
          const x = Math.round((n.x + n.w * 0.46) * s);
          if (!ink(x, y)) continue;
          let t = y; while (ink(x, t - 1)) t--;
          let b = y; while (ink(x, b + 1)) b++;
          // Not the notehead sitting on it.
          if (b - t + 1 <= Math.round(g.space * s * 0.4)) seen.push(b - t + 1);
        }
      }
    }
    return { ledger: mid(seen), line: mid(lines), n: seen.length };
  };
  const after = weigh(rep.perStaff[0]?.steps ?? 0);
  await window.__staff.move(0);
  await new Promise((r) => setTimeout(r, 400));
  return { before: weigh(0), after };
}, [file, by]);

{
  const got = await ledgerWeight("fixtures/low-bass-in-b-flat.pdf", 2);
  check(got.before.ledger > got.before.line,
    `this page draws its ledger lines heavier than its stave lines`
    + ` (${got.before.line}px of stave, ${got.before.ledger}px of ledger)`);
  check(got.after.n >= 4 && got.after.ledger === got.before.ledger,
    `and a ledger comes back the weight the engraver drew it`
    + ` (${got.before.ledger}px printed, ${got.after.ledger}px after, ${got.after.n} of them)`);
}

// ------------------------------- nothing thin is left in the space beside it --
//
// B flat to C moves the notes a single step, so a ledger line the rubbing
// missed lands half a space under the bottom line rather than a whole one.
// "덧줄과 오선지 간격이 너무 작아졌어" — too close to the stave to be a
// ledger line, close enough to read as part of it.
//
// It was missed because the rubbing was clamped to a pixel over the stave's
// own weight, and on a page whose stave lines are drawn hairline and whose
// ledger lines are drawn heavy, a pixel over is not enough: the bottom row
// of every ledger line stayed. Hence the fixture's own hairline stave and
// heavy ledgers.
const thinBeside = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const s = window.__staff.scale;
  const count = () => {
    const c = document.querySelector("canvas");
    const { data, width: w, height: h } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    // Pale counts: a softened row lying against a stave line is the thing
    // being looked for.
    const ink = (x, y) => x >= 0 && x < w && y >= 0 && y < h && data[(y * w + x) * 4] < 215;
    let n = 0;
    for (const st of rep.perStaff ?? []) {
      const g = st.geometry;
      if (!g?.lines?.length) continue;
      const lo = Math.round(g.space * s * 0.5), hi = Math.round(g.space * s * 3.4);
      const thin = Math.round(g.space * s * 0.35);
      for (const edge of [g.lines[g.lines.length - 1] + g.half, g.lines[0] - g.half]) {
        const y = Math.round(edge * s);
        let x = Math.max(0, Math.round(g.x0 * s));
        const to = Math.min(w, Math.round(g.x1 * s));
        while (x < to) {
          if (!ink(x, y)) { x++; continue; }
          let z = x; while (z < to && ink(z, y)) z++;
          const mid = (x + z) >> 1;
          let t = y; while (t > 0 && ink(mid, t - 1)) t--;
          let b = y; while (b < h - 1 && ink(mid, b + 1)) b++;
          // As long as a ledger line and no taller than one: not a notehead,
          // not a stem, not a beam.
          if (z - x >= lo && z - x <= hi && b - t + 1 <= thin) n++;
          x = z;
        }
      }
    }
    return n;
  };
  const after = count();
  await window.__staff.move(0);
  await new Promise((r) => setTimeout(r, 400));
  return { before: count(), after };
}, [file, by]);

for (const [file, by] of [["fixtures/low-bass-in-b-flat.pdf", 2],
                          ["fixtures/nocturne-in-e-flat.pdf", 2]]) {
  const got = await thinBeside(file, by);
  check(got.after <= Math.max(2, got.before),
    `${file.replace(/.*\//, "")}: no thin line is left in the space beside the stave`
    + ` (${got.before} printed, ${got.after} after)`);
}

// --------------------------------------------- the move does not bury a page --
//
// B flat to F is a fourth down or a fifth up: the same key either way, an
// octave apart. The planner took the shorter of the two, and on a piano part
// whose left hand already sat at the bottom of its stave the shorter one was
// the wrong one — every bass note dropped below the stave and came back under
// a ladder of ledger lines the printed page never had. "오히려 4분음표에도
// 필요없는 덧줄이 들어감."
const ledgerRows = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const rows = (d) => (d >= 10 ? Math.floor((d - 8) / 2) : 0)
    + (d <= -2 ? Math.floor(-d / 2) : 0);
  let was = 0, now = 0, steps = 0;
  for (const st of rep.perStaff ?? []) {
    steps = st.steps;
    for (const n of st.list ?? []) { was += rows(n.degree); now += rows(n.degree + st.steps); }
  }
  return { was, now, steps };
}, [file, by]);

{
  // And never for a small change. The other way round is always an octave
  // off, and an octave is a long way to move a page for the sake of some
  // ledger lines: "한키 낮췄는데 한옥타브 높이는건 바람직하지 않음."
  const small = await ledgerRows("fixtures/low-bass-in-b-flat.pdf", 3);
  check(small.steps === 2,
    `B flat to D flat stays a third up, ledger lines or no`
    + ` (the notes move ${small.steps} steps)`);
}

{
  const got = await ledgerRows("fixtures/low-bass-in-b-flat.pdf", 7);
  check(got.steps === 4,
    `B flat up a fifth rather than down a fourth: the notes move ${got.steps} steps`);
  // The page is allowed to need more ledger lines than it had — a key change
  // moves the music — but not several times more when the other way round
  // would have left it where it was.
  check(got.was > 4 && got.now <= got.was * 1.6,
    `and the page is not buried under them (${got.was} ledger rows printed, ${got.now} after)`);
}

// ------------------------------------------ no ledger left inside a notehead --
//
// The one place a leftover ledger line cannot be seen is inside a filled
// notehead, and the one place it shows up plainly is inside a hollow one.
// A ledger drawn three pixels wide lands on four when its centre falls
// between two of them; rubbing three took three and left the fourth, and
// that pale row travelled up with the music and came to rest across the
// middle of the half notes. "2분음표에 특히 필요없는 덧줄이 보임. 4분음표는
// 검은색이어서 안보이는지도."
//
// So: a note that has landed in a space has nothing to show but its own two
// walls. A third run between them is a line that should have gone.
const insideHeads = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const scale = window.__staff.scale;
  const c = document.querySelector("canvas");
  const { data, width: w } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  let looked = 0, crossed = 0;
  for (const st of rep.perStaff ?? []) {
    const g = st.geometry;
    if (!g?.half) continue;
    for (const n of st.list ?? []) {
      // Only the ones that landed in a space: a head on a line has a line
      // through it, and that one is the engraver's.
      if (Math.abs((n.degree + st.steps) % 2) !== 1) continue;
      const x = Math.round((n.x + n.w * 0.46) * scale);
      const cy = (n.ty - st.steps * g.half) * scale;
      const r = Math.round(g.half * 0.95 * scale);
      const runs = [];
      for (let y = Math.round(cy) - r; y <= Math.round(cy) + r; y++) {
        if (data[(y * w + x) * 4] >= 128) continue;
        let z = y; while (z <= Math.round(cy) + r && data[(z * w + x) * 4] < 128) z++;
        runs.push(z - y); y = z;
      }
      looked++;
      if (runs.length > 2) crossed++;
    }
  }
  return { looked, crossed };
}, [file, by]);

for (const file of ["fixtures/ledgers-in-c.pdf", "fixtures/nocturne-in-e-flat.pdf",
                    "fixtures/viola-and-piano-in-g.pdf"]) {
  const got = await insideHeads(file, 2);
  // A beam, a slur or a neighbour's stem crosses a head here and there, and
  // on a real page that is a note or two. A rubbing that leaves a row behind
  // leaves it behind at every ledger row on the page.
  const room = Math.max(1, Math.round(got.looked * 0.06));
  check(got.looked >= 4 && got.crossed <= room,
    `${file.replace(/.*\//, "")}: nothing is left drawn across a notehead`
    + ` (${got.crossed} of ${got.looked} crossed, ${room} allowed)`);
}

// ------------------------------------- no ledger line in an impossible place --
//
// A ledger line sits on an even degree: it is a stave line carried on past
// the stave. Half a step off one is a place no engraver ever puts one, and
// it is where the old line lands when it is not rubbed out and travels up
// with the music instead. Read as a pitch that is not there.
//
// Counted before the move and after it, so a slur lying flat at that height
// — which there is no telling from a short line — counts the same both
// times and cancels out.
const strayDashes = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  await new Promise((r) => setTimeout(r, 900));
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 400));
  const scale = window.__staff.scale;
  const count = () => {
    const c = document.querySelector("canvas");
    const { data, width: w } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    let odd = 0;
    for (const st of rep.perStaff ?? []) {
      const g = st.geometry;
      if (!g?.lines?.length) continue;
      for (const side of [1, -1]) {
        const from = Math.round((side > 0 ? g.bottom + g.half : g.top - g.half * 7) * scale);
        const to = Math.round((side > 0 ? g.bottom + g.half * 7 : g.top - g.half) * scale);
        for (let y = from; y <= to; y++) {
          let run = -1;
          for (let x = Math.round(g.x0 * scale); x <= Math.round(g.x1 * scale); x++) {
            const black = data[(y * w + x) * 4] < 128;
            if (black && run < 0) run = x;
            if (black || run < 0) continue;
            const mid = Math.round((run + x) / 2);
            const alone = data[((y - 5) * w + mid) * 4] >= 200 && data[((y + 5) * w + mid) * 4] >= 200;
            if (x - run > 8 && alone) {
              const deg = (g.bottom - y / scale) / g.half;
              const odd1 = Math.round((deg - 1) / 2) * 2 + 1;
              if (Math.abs(deg - odd1) < 0.3) odd++;
            }
            run = -1;
          }
        }
      }
    }
    return odd;
  };
  const after = count();
  await window.__staff.move(0);
  await new Promise((r) => setTimeout(r, 400));
  return { before: count(), after };
}, [file, by]);

for (const file of ["fixtures/nocturne-in-e-flat.pdf", "fixtures/menuet-in-g.pdf",
                    "fixtures/viola-and-piano-in-g.pdf"]) {
  const got = await strayDashes(file, 2);
  // A little over, on purpose. The rubbing leaves the middle of a notehead's
  // own width alone where the row runs along the head's edge, because taking
  // it off takes the edge with it and the note comes back with a flat slice
  // on it — "여기가 잘리네". What is left there is shorter than a ledger
  // line and sits inside the head, and that is the better of the two.
  const room = Math.max(2, Math.round(got.before * 0.1));
  check(got.after <= got.before + room,
    `${file.replace(/.*\//, "")}: the move leaves no ledger line half a step out`
    + ` (${got.before} such dashes before, ${got.after} after)`);
}

// ------------------------------- nor a dash beside the note that carried --
//
// A note that was sitting on a ledger line and lands in the space beside it
// needs no line at all, and the old one has to come off. It did not quite.
//
// Two things kept a sliver of it. The run at a ledger row is the line and
// the head it carries in one piece, and a run with a head in it does not
// read as straight, so the stripping passed over all of it — so the row was
// taken off over the head's own width instead, which left the tip of the
// line sticking out past the oval. And the square a head is put back from
// is cut to the width the file gives the glyph, which on a Finale chart is
// a fifth of a space wider than the oval on the right — so whatever of the
// old line ran through that strip came back with the head.
//
// Both leave the same thing: a dash at the note's own height, touching the
// oval, pointing away from it. Four low notes to a bar and eight of them.
// "오른쪽 동그라미 낮은음자리표 파에 덧줄이 아직 좀 남아있음. 왼쪽
// 동그라미 쪽에서 점들 있어서 좀 지저분."
//
// Measured against the head's own ink rather than against the width the
// file gives it, read a third of a space off the note's row where no ledger
// line can be.
const besideTheNote = (file, by) => p.evaluate(async ([file, by]) => {
  await window.__staff.open(file);
  const rep = await window.__staff.move(by);
  await new Promise((r) => setTimeout(r, 1200));
  const S = window.__staff.scale;
  const c = document.querySelector("canvas");
  const { data, width: w, height: h } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[((y | 0) * w + (x | 0)) * 4] < 128;
  let stubs = 0, looked = 0;
  for (const st of rep.perStaff ?? []) {
    const g = st.geometry;
    if (!g?.lines?.length) continue;
    for (const n of st.list) {
      const deg = n.degree + st.steps;
      if (deg % 2 === 0) continue;         // a row a ledger line may be on
      if (deg > -1 && deg < 9) continue;   // and one inside the stave
      const ty = g.bottom - deg * g.half, y = Math.round(ty * S);
      let lo = Infinity, hi = -Infinity;
      for (const away of [-0.3, 0.3]) {
        const yy = Math.round((ty + g.space * away) * S);
        for (let x = Math.round((n.x - g.space) * S); x < Math.round((n.x + n.w + g.space) * S); x++)
          if (ink(x, yy)) { if (x < lo) lo = x; if (x > hi) hi = x; }
      }
      if (hi < lo) continue;
      const cx = Math.round((lo + hi) / 2);
      if (!ink(cx, y)) continue;
      let l = cx; while (ink(l - 1, y)) l--;
      let r = cx; while (ink(r + 1, y)) r++;
      looked++;
      if (Math.max(lo - l, r - hi) > 2) stubs++;
    }
  }
  return { stubs, looked };
}, [file, by]);

for (const [file, by] of [["fixtures/nocturne-in-e-flat.pdf", -1],
                          ["fixtures/low-bass-in-b-flat.pdf", -1]]) {
  const got = await besideTheNote(file, by);
  check(got.looked > 3 && got.stubs === 0,
    `${file.replace(/.*\//, "")} ${by}: no ledger line is left beside the note that carried it`
    + ` (${got.stubs} of ${got.looked} notes in a space have one)`);
}

// --------------------------------------------- the lines across the page --
//
// "조옮김 했을 때 오선지 이외의 가로줄이 좀 깨지네."
//
// Every long horizontal run of ink on the page, counted before the move and
// after it: a line that was one piece has to come back one piece. This is
// the measure a dozen separate rules about slurs and beams and ledgers were
// all reaching for, and it is the one a person actually sees.
//
// What it caught: the patch that lifts an old chord symbol reaches below the
// symbol's baseline, because brackets and commas hang there — and on a chart
// whose symbols sit close above the music that patch took a bite out of the
// top stave line under every chord that moved. The top line came back in
// three pieces, with 67 and 63 pixel gaps under the two symbols that changed.
const longRows = () => p.evaluate(() => {
  const c = document.querySelector("canvas");
  const { data, width: w, height: h } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  const out = {};
  for (let y = 0; y < h; y++) {
    const runs = [];
    let from = -1;
    for (let x = 0; x <= w; x++) {
      const on = x < w && data[(y * w + x) * 4] < 128;
      if (on && from < 0) from = x;
      // Gaps narrower than a stem are the paper showing through a notehead,
      // not a line in two pieces.
      if (!on && from >= 0) { if (x - from > 40) runs.push([from, x]); from = -1; }
    }
    const total = runs.reduce((sum, r) => sum + r[1] - r[0], 0);
    if (total > w * 0.15) out[y] = runs.length;
  }
  return out;
});

for (const score of ["words-and-music-in-g", "lead-sheet-in-g", "viola-and-piano-in-g",
                     "small-and-beamed-in-g", "menuet-in-g"]) {
  await p.evaluate((f) => window.__staff.open(`fixtures/${f}.pdf`), score);
  await p.waitForTimeout(400);
  const was = await longRows();
  await p.evaluate(() => window.__staff.move(2));
  const now = await longRows();
  // Only rows that are still there. A long line inside the band moves with
  // the music — a beam does, and so does a bracket over the notes — and that
  // is not a break, it is the whole point.
  const broken = Object.keys(was)
    .filter((y) => now[y] !== undefined && now[y] > was[y])
    .map((y) => `y${y} ${was[y]}->${now[y]}`);
  check(!broken.length,
    `${score}: every long line that stayed came back whole${broken.length ? `: ${broken.join(" ")}` : ` (${Object.keys(was).length} of them)`}`);
}

// ------------------------------- the page comes out straight before it moves --
//
// A photograph is turned and flattened before anything is read off it, and
// until now that only showed once the page had been put into another key: the
// cleaning happened inside the move, on a copy, and was thrown away when
// nothing was being moved. So a person who opened a photograph saw it crooked
// and was told nothing, and a person who transposed it watched it straighten
// as if that were part of changing key. "지금은 트랜스포즈 해야 악보가
// 반듯하게 되고 그런게보여서."
{
  const got = await p.evaluate(async () => {
    const sh = await import("./staff-shift.js");
    // A third of a degree, which is as far as the reader looks. The skew
    // search reaches six thousandths either way: a page turned by two
    // hundredths — a degree and a bit, which a hand-held photograph easily
    // is — is past the end of it, comes back with the most it can see, and
    // is still crooked enough that not one stave is found. That is worth
    // knowing and is not fixed here.
    const LEAN = 0.005;
    // A real photograph of a real page, turned. Drawing a stave and calling
    // it a photograph does not work and should not: what says a page was
    // photographed is that its marks have soft edges, and a drawn one's do
    // not. So the page that is turned here is fixtures/photo-of-menuet.pdf,
    // which is a photograph of the engraved menuet.
    const bytes = new Uint8Array(await (await fetch("fixtures/photo-of-menuet.pdf")).arrayBuffer());
    const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 2 });
    const flatC = document.createElement("canvas");
    flatC.width = Math.round(vp.width); flatC.height = Math.round(vp.height);
    const fg = flatC.getContext("2d", { willReadFrequently: true });
    fg.fillStyle = "#fff"; fg.fillRect(0, 0, flatC.width, flatC.height);
    await page.render({ canvasContext: fg, viewport: vp }).promise;

    const W = flatC.width, H = flatC.height;
    const lean = document.createElement("canvas");
    lean.width = W; lean.height = H;
    const lg = lean.getContext("2d", { willReadFrequently: true });
    lg.fillStyle = "#fff"; lg.fillRect(0, 0, W, H);
    lg.translate(W / 2, H / 2); lg.rotate(LEAN); lg.translate(-W / 2, -H / 2);
    lg.drawImage(flatC, 0, 0);
    lg.setTransform(1, 0, 0, 1, 0, 0);

    // How far the staves lean, measured the way the reader does: the darkest
    // row near the left of the page against the darkest row near the right.
    const leanOf = (g) => {
      const d = g.getImageData(0, 0, W, H).data;
      const darkest = (x0, x1) => {
        let at = 0, most = 0;
        for (let y = Math.round(H * 0.1); y < Math.round(H * 0.45); y++) {
          let n = 0;
          for (let x = x0; x < x1; x++) if (d[((y * W) + x) * 4] < 128) n++;
          if (n > most) { most = n; at = y; }
        }
        return at;
      };
      return darkest(Math.round(W * 0.12), Math.round(W * 0.3))
        - darkest(Math.round(W * 0.7), Math.round(W * 0.88));
    };

    const was = leanOf(lg);
    const flat = sh.flattenPage(lg, 2);
    const now = leanOf(lg);

    // And a page that is not a photograph is not touched at all.
    const clean = document.createElement("canvas");
    clean.width = 1000; clean.height = 420;
    const clg = clean.getContext("2d", { willReadFrequently: true });
    clg.fillStyle = "#fff"; clg.fillRect(0, 0, 1000, 420);
    clg.fillStyle = "#000";
    for (let k = 0; k < 5; k++) clg.fillRect(60, 150 + k * 20, 880, 2);
    const engraved = sh.flattenPage(clg, 1);
    return { was, now, flat, engraved, lean: LEAN };
  });

  check(got.flat && got.flat.changed === true,
    `a photographed page is straightened when it is opened, not when it moves:`
    + ` ${JSON.stringify(got.flat)}`);
  check(Math.abs(got.now) < Math.abs(got.was) / 2,
    `and its five lines come out level: ${got.was} pixels of lean across the page`
    + ` became ${got.now}`);
  check(got.engraved === null,
    `an engraved page is not touched — what Volti promises there is the`
    + ` engraver's own ink: ${JSON.stringify(got.engraved)}`);
}

/**
 * The beams on the photograph are the beams the engraved page has.
 *
 * Like the noteheads before them, these can mark their own work: the
 * scanned fixture is a photograph of fixtures/menuet-in-g.pdf, so reading
 * the beams off the engraving says where they really are and how many bars
 * each has, and the photograph has to agree.
 *
 * What this is guarding is a measurement made between two stem ends. The
 * question asked there is whether a beam runs from one to the other, and
 * the answer used to be taken from the first ink the search met inside a
 * window a third of a space deep. A stave line is often inside that window
 * and a stave line is thin, so column after column reported ink too thin
 * to be a beam while the beam sat two pixels further down. Half the joins
 * in a bar of beamed quavers failed that way — every one of them with the
 * ink there from end to end — and a group of four came back as two groups
 * of two. The deepest ink in the window is the measurement that holds.
 */
{
  const got = await p.evaluate(async () => {
    const sh = await import("./staff-shift.js");
    const read = async (file, tall, photo) => {
      const bytes = await (await fetch(file)).arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
      const page = await doc.getPage(1);
      const scale = tall / page.getViewport({ scale: 1 }).height;
      const vp = page.getViewport({ scale });
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const g = c.getContext("2d", { alpha: false, willReadFrequently: true });
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      let pixels, staves;
      if (photo) {
        sh.flattenPage(g, scale);
        const scan = sh.cleanScanFor(g.getImageData(0, 0, c.width, c.height).data,
          c.width, c.height, scale);
        pixels = scan.pixels; staves = scan.staves;
      } else {
        pixels = g.getImageData(0, 0, c.width, c.height).data;
        staves = sh.findStaves(pixels, c.width, c.height, scale);
      }
      const out = [];
      for (const st of staves) {
        const stems = sh.findStems(pixels, c.width, c.height, scale, st);
        for (const m of sh.findBeams(pixels, c.width, c.height, scale, st, stems))
          out.push({ x0: m.x0, y0: m.y0, count: m.count, n: m.stems.length,
            sp: st.space });
      }
      return out;
    };
    const truth = await read("fixtures/menuet-in-g.pdf", 2700, false);
    const shot = await read("fixtures/photo-of-menuet.pdf", 2200, true);
    let found = 0, counted = 0;
    const taken = new Set();
    for (const t of truth) {
      const i = shot.findIndex((m, k) => !taken.has(k)
        && Math.abs(m.x0 - t.x0) < t.sp * 1.5 && Math.abs(m.y0 - t.y0) < t.sp * 1.5);
      if (i < 0) continue;
      taken.add(i); found++;
      if (shot[i].count === t.count) counted++;
    }
    return { truth: truth.length, shot: shot.length, found, counted,
      spans: shot.map((m) => m.n) };
  });

  check(got.truth >= 4, `the engraved menuet has beams to compare against: ${got.truth}`);
  check(got.found === got.truth,
    `every beam the engraving has is found on the photograph of it:`
    + ` ${got.found} of ${got.truth}`);
  check(got.counted === got.found,
    `each with the right number of bars: ${got.counted} of ${got.found}`);
  check(got.shot === got.found,
    `and no beam that is not there: ${got.shot - got.found} extra`);
  check(got.spans.every((n) => n >= 2),
    `no beam of one stem: [${got.spans}]`);
}

await b.close();
console.log(bad ? `\n${bad} failed` : "\nthe notes move, and the lines stay");
process.exit(bad ? 1 : 0);
