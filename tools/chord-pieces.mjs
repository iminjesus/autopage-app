// A chord symbol is not always one piece of text.
//
// Finale writes "AbM9" as three runs: the letter in the text font, the flat
// as a glyph of the *music* font set a little higher and a little to the
// right, and "M9" smaller again. Read one run at a time, that is an "A" —
// so a chart in E flat taken down a semitone came back with every A flat
// written as G sharp, a semitone above where it belongs, while the chords
// with a plain letter moved correctly. Half a chart right is worse than
// none of it: a guitarist has no way of telling which half.
//
// The numbers below are measured off a real one: 밤편지, a Finale 2008
// export. The chart itself cannot live here, but the shape of its text can.
import { findChords } from "../chord-paint.js";
import { parseChord, transposeChord } from "../transpose.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// str, x, y, width, size — the five things findChords reads off an item.
const item = (str, x, y, w, size) => ({ str, width: w, transform: [size, 0, 0, size, x, y] });

// Exactly as the chart emits its first row of chords.
const row = {
  items: [
    item("A", 115.7, 649.8, 6.2, 9.2), item("b", 122.6, 653.4, 2.9, 13.9),
    item("B", 221.2, 649.8, 6.2, 9.2), item("b", 228.1, 653.4, 2.9, 13.9),
    item("sus4", 231.8, 650.3, 18.6, 8.5),
    item("G", 341.2, 649.8, 7.2, 9.2), item("m7", 349.4, 650.3, 11.2, 8.5),
    item("C", 456.5, 649.8, 6.7, 9.2), item("m7", 464.3, 650.3, 11.2, 8.5),
  ],
};
const got = findChords(row).map((c) => c.text);
check(got.join(" ") === "Ab Bbsus4 Gm7 Cm7",
  `a chord split across runs is read whole: ${got.join(" ")}`);

// And moved as what it is. A flat down a semitone is the letter below it,
// not the same letter with a sharp on it.
const moved = findChords(row).map((c) => transposeChord(c.text, -1, false));
check(moved.join(" ") === "G Asus4 F#m7 Bm7",
  `and moved as what it is: ${moved.join(" ")}`);

// The patch that covers it has to cover all of it, and reach above the
// letter: the flat is set higher and in a larger font, so a box the height
// of the "A" leaves the top of the old flat on the page.
const first = findChords(row)[0];
check(Math.round(first.w) === 10,
  `the symbol's width is the whole symbol: ${first.w.toFixed(1)}`);
check(first.rise > first.size,
  `and it reaches higher than its letter does: ${first.rise.toFixed(1)} over ${first.size}`);

// It must stop at the symbol. A lyric beginning with a letter that would
// extend the chord is next to it on half the charts there are.
const withWords = { items: [
  item("A", 115.7, 649.8, 6.2, 9.2), item("b", 122.6, 653.4, 2.9, 13.9),
  item("baby", 126.0, 649.8, 18.0, 9.2),
] };
check(findChords(withWords).map((c) => c.text).join(" ") === "Ab",
  `and stops where the chord stops: ${findChords(withWords).map((c) => c.text).join(" ")}`);

// Nor does it reach across the page for a piece that is merely on the same
// line. Two chords in a row are two chords.
const apart = { items: [
  item("A", 115.7, 649.8, 6.2, 9.2), item("m", 160.0, 649.8, 6.0, 9.2),
] };
check(findChords(apart).map((c) => c.text).join(" ") === "A",
  `a piece that is not touching is not part of it: ${findChords(apart).map((c) => c.text).join(" ")}`);

// A major seventh is a quality like any other. Without it the root was
// covered and rewritten while "M9" stayed where it was, in the old font,
// beside the new chord.
check(parseChord("AbM9") !== null, `a major ninth is a chord: ${JSON.stringify(parseChord("AbM9"))}`);
check(transposeChord("AbM9", -1, false) === "GM9",
  `and moves whole: ${transposeChord("AbM9", -1, false)}`);
check(transposeChord("Cm7", -1, false) === "Bm7",
  `as the plainer ones already did: ${transposeChord("Cm7", -1, false)}`);

// Two quality words, not one. A minor-major seventh is written mM7 — the
// minor triad with a major seventh on it — and one alternation only ever
// matched the m, so the symbol was not a chord at all: the root was
// rewritten and "mM7" was left beside it in the old font.
check(parseChord("AbmM7") !== null, `a minor-major seventh is a chord: ${JSON.stringify(parseChord("AbmM7"))}`);
check(transposeChord("AbmM7", 1, false) === "AmM7",
  `and moves whole: ${transposeChord("AbmM7", 1, false)}`);
check(transposeChord("EbmMaj9", 1, false) === "EmMaj9",
  `spelt out as well: ${transposeChord("EbmMaj9", 1, false)}`);
check(transposeChord("Am7", 1, false) === "A#m7" && transposeChord("Cmaj7", 1, false) === "C#maj7",
  `and the plainer ones are untouched: ${transposeChord("Am7", 1, false)} ${transposeChord("Cmaj7", 1, false)}`);

console.log(bad ? `\n${bad} failed` : "\na chord is read as the whole chord");
process.exit(bad ? 1 : 0);
