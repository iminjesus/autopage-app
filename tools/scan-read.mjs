// Reading the front of a stave off a picture of one.
//
// Everything else that reads a photograph is tested against a photograph:
// a fixture put through a lens, a copier, a camera. That catches what a
// real page does and misses what a real page merely happens not to do, and
// one of those cost the worship team an evening.
//
// A page built from a small picture is drawn several times the size it was
// taken at. Every mark on it grows by the same factor, the stave's own
// lines included, and a line that was two pixels in the picture is ten or
// more on the page. The lines are taken out before anything is read,
// because five rows of them in every column say nothing about what is
// standing there — but they were taken out five rows deep at most, and the
// rows left over put ink in every column of the stave. The stave then
// comes through as a single mark running from its left edge to the first
// bar of music, with no clef in it and nothing after it, and the page is
// read as C major whatever it is in. Three staves of four on the hymn this
// was found on read nothing whatever.
//
// So: a drawn stave, its lines as thick as the page wants them, and the
// question is only ever whether the clef and the sharp beside it are still
// there to be found.
import { hardCopy, readCleaned, readSignature } from "../scan.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const W = 600, H = 400;
const SPACE = 30;
const LINES = [100, 130, 160, 190, 220];

/** A stave with its lines `2 * half + 1` rows thick, and a clef on it. */
const page = (half) => {
  const d = new Uint8ClampedArray(W * H * 4).fill(255);
  const ink = (x0, x1, y0, y1) => {
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
        const o = (y * W + x) * 4;
        d[o] = d[o + 1] = d[o + 2] = 0;
      }
    }
  };
  for (const y of LINES) ink(20, 560, y - half, y + half);
  ink(60, 86, 85, 235);    // a clef: taller than the stave and wide with it
  ink(100, 118, 80, 122);  // one sharp, standing on the top line
  ink(260, 282, 145, 167); // and a notehead further along, to stop at
  return d;
};

const staff = {
  space: SPACE, half: SPACE / 2, top: LINES[0], bottom: LINES.at(-1),
  x0: 20, x1: 560, lines: LINES.map((y) => ({ y })),
};
const read = (half) => readSignature(page(half), W, H, 1, staff, [{ x: 260, ty: 156 }]);

{
  // An engraved page, where this always worked.
  const got = read(1);
  check(got !== null, "a stave drawn three rows thick has a clef on it");
  check(got?.signature?.count === 1,
    `and one sharp after it: ${got?.signature?.kind}:${got?.signature?.count}`);
}
{
  // The page from a small picture. Thirteen rows is where the old allowance
  // of five ran out, and nineteen is a picture blown up further still.
  for (const half of [6, 7, 9]) {
    const got = read(half);
    check(got !== null, `a stave drawn ${half * 2 + 1} rows thick still has a clef on it`);
    check(got?.signature?.count === 1,
      `and the sharp beside it is still read at ${half * 2 + 1} rows: `
      + `${got?.signature?.kind}:${got?.signature?.count}`);
  }
}
{
  // And the line is still only a line: a stave whose rows are thick must
  // not swallow what stands between them. The sharp sits a full space clear
  // of the top line at its nearest, so if the taking-out reached that far it
  // would be gone, and the count above would be zero rather than one.
  const got = read(9);
  check(got?.first !== undefined && Math.abs(got.first - 8) < 1.5,
    `the sharp is still where it was drawn, on the top line: ${got?.first}`);
}

/**
 * Which page gets read, the one in the file or the cleaned one.
 *
 * Asked here rather than through a page because the two cases differ in
 * what the file is, not in what is on it, and no fixture here reaches
 * the one that matters: the chart this was found on gives up four staves
 * as it stands and three once cleaned, and building a photograph that
 * loses a stave to order turned out to be harder than the cleaner is —
 * a shadow heavy enough to take out a system is exactly what the cleaner
 * was built for, and it kept all four through every shadow tried.
 */
const some = { staves: [{}, {}, {}] };
const none = { staves: [] };
check(readCleaned(some, true) === true,
  "a picture is read off the cleaning, which is the only reader it has");
check(readCleaned(none, true) === false,
  "unless the cleaning found no staves either");
check(readCleaned(some, false) === false,
  "a page whose notes are glyphs reads its glyphs, cleaning or no cleaning");
check(readCleaned(null, true) === false, "and a page never cleaned has none to read");

/**
 * A line with holes in it is filled; a system packed with notes is not.
 *
 * Every row of a system of beamed quavers has ink across most of the page
 * with gaps in it, which is exactly the shape a broken stave line has, so
 * every row of it was filled in and the system came back a solid bar a
 * hundred rows deep — no lines in it, so no stave. The third system of
 * the chart this was found on went that way, and a quarter of the page
 * with it.
 *
 * What tells them apart is thickness: a line and its blur ran ten to
 * sixteen rows on that page, every one of its twenty lines, and the
 * welded system ran a hundred and seven. The usual is measured off the
 * page rather than guessed, so the page has to be mostly staves for the
 * question to mean anything — which a page of music is. Five lines here,
 * not one, for that reason.
 */
{
  const W = 400, H = 220;
  const img = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let i = 3; i < img.length; i += 4) img[i] = 255;
  const ink = (x, y) => {
    const j = (y * W + x) * 4;
    img[j] = img[j + 1] = img[j + 2] = 0;
  };
  // A stave: five thin lines, each broken in the middle the way a tired
  // photocopy breaks one.
  for (const y of [20, 35, 50, 65, 80]) {
    for (let x = 10; x < 170; x++) ink(x, y);
    for (let x = 186; x < 390; x++) ink(x, y);
  }
  // And a system of music: sixty rows, each of them ink across most of
  // the page with gaps in it.
  for (let y = 130; y < 190; y++) {
    // Six on, six off: wider than the short gaps that are closed outright,
    // narrower than the holes a broken line is bridged across.
    for (let x = 10; x < 390; x++) if ((x + y) % 12 < 6) ink(x, y);
  }
  const out = hardCopy(img, 128, W, 4);
  const dark = (x, y) => out[(y * W + x) * 4] === 0;
  let gapsLeft = 0;
  for (let y = 130; y < 190; y++) for (let x = 10; x < 390; x++) if (!dark(x, y)) gapsLeft++;
  check(dark(172, 50) && dark(178, 50) && dark(184, 50),
    "a stave line broken across the middle is made whole again");
  check(gapsLeft > 60 * 380 * 0.2,
    `and a system packed with notes is left with its gaps: ${gapsLeft} of ${60 * 380}`);
  check(!dark(196, 160) && !dark(197, 160),
    "so there are still five lines to find, not one black bar");
}

console.log(bad ? `\nFAIL ${bad}` : "\nthe front of the stave is read however thick its lines");
process.exit(bad ? 1 : 0);
