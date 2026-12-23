// The capo moves; the shapes do not.
//
// A worship chart that says "Capo3 (G)" is two charts at once: B♭ for whoever
// reads the staff, and G shapes at the third fret for whoever is holding a
// guitar. Both sound B♭, which is why it is written that way.
//
// Move the chart up two and the staff reader is in C — while G shapes at the
// third fret still sound B♭. The page then says two different keys and
// nothing on it shows that, which is the quiet kind of wrong this app keeps
// finding in itself.
//
// The guitarist's own fix: the shapes stay and the capo moves. Shape + fret =
// pitch, so a chart up two needs the capo two frets higher.
//
// Found on a real chart — "Happy, Happy Day", Colin Buchanan, Capo3 (G), with
// the capo shapes printed as [G] [C] [Am7] beside B♭ E♭ Cm7. The bracketed
// shapes were already safe, because a bracket is not a chord and the chord
// parser would not touch them. The number was not.
import { capoAfter, capoLine, CAPO_RE, CAPO_MAX } from "../transpose.js";
import { findCapo, findChords, findMarks, movedText } from "../chord-paint.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// --- The rule ------------------------------------------------------------
check(capoAfter(3, 2) === 5, `up two moves the capo up two: ${capoAfter(3, 2)}`);
check(capoAfter(3, -3) === 0, `down three takes it off the neck: ${capoAfter(3, -3)}`);
check(capoAfter(3, -4) === null, "below the nut there is nowhere to go");
check(capoAfter(3, 7) === null, `and nobody plays at the ${3 + 7}th fret`);
check(capoAfter(0, 2) === 2, "a chart with no capo can grow one");

// --- The line, rewritten where it stands ---------------------------------
//
// The number and nothing else. What is in brackets is the shape a guitarist
// fingers, and shapes do not move — that is the whole point of the capo. And
// the rest of the line is already spelt the way its engraver spelt it.
check(capoLine("Capo3 (G)", 2) === "Capo5 (G)", `"${capoLine("Capo3 (G)", 2)}"`);
check(capoLine("Capo 3", 1) === "Capo 4", `spacing is kept: "${capoLine("Capo 3", 1)}"`);
check(capoLine("CAPO: 5", -5) === "CAPO: 0", `and case and punctuation: "${capoLine("CAPO: 5", -5)}"`);
check(capoLine("Capo3 (G)", 0) === null, "an untransposed chart is left alone");
check(capoLine("Happy, Happy Day", 2) === null, "a title is not a capo mark");
check(capoLine("Capo3 (G)", -4) === null, "and a capo that cannot follow says so by refusing");

// The shapes themselves must never be touched.
check(capoLine("Capo3 (G)", 2).includes("(G)"),
  "the shape in brackets is exactly as it was printed");

// --- A capo is not a chord, and a chord is not a capo --------------------
//
// The key is read off the chords. "Capo3 (G)" arriving among them would be
// one more thing for keyFromChords to weigh, and it is not a chord at all.
const run = (str, size = 10, x = 60, y = 700) => ({
  str, width: str.length * size * 0.5, transform: [size, 0, 0, size, x, y],
});
const page = { items: [run("Capo3 (G)", 9, 60, 740), run("Bb"), run("Eb", 10, 200), run("[G]", 9, 100)] };
const chords = findChords(page);
check(!chords.some((c) => CAPO_RE.test(c.text)),
  `the chords are the chords: ${JSON.stringify(chords.map((c) => c.text))}`);
check(!chords.some((c) => c.text === "[G]"),
  "and a bracketed capo shape is not one of them");
check(findCapo(page)?.text === "Capo3 (G)", `the capo is found on its own: ${findCapo(page)?.text}`);

const marks = findMarks(page);
check(marks.length === chords.length + 1, `painted together: ${marks.length} marks`);
check(movedText(marks.find((m) => m.capo), 2) === "Capo5 (G)", "the capo moves by its own rule");
check(movedText(marks.find((m) => !m.capo), 2, true) === "C", "and a chord by its own");

// A page with no capo at all is the ordinary case and must cost nothing.
check(findCapo({ items: [run("Bb")] }) === null, "a chart with no capo has no capo");
check(findMarks({ items: [run("Bb")] }).length === 1, "and is painted exactly as before");

console.log(bad ? `${bad} FAILED` : "the capo follows the key, and says when it cannot");
process.exit(bad ? 1 : 0);
