// The encoder, which is the one piece of this app that can lose a lesson
// silently.
//
// Markings travel inside the fragment of a link so that an email can be
// addressed to a teacher without an attachment. A link has a length budget,
// and the first version spent it on text:
//
//     40 strokes of real handwriting  ->  28,911 characters, 5x over
//
// so the link would never have been used and the address would have gone
// back to being typed, which was the entire complaint. The measurement that
// said 1,643 was taken on a fixture whose coordinates ran in a pattern; gzip
// ate the pattern rather than the data, and I reported the number anyway.
//
// `marks-wire.js` quantises to a 4096-step grid and delta-codes. That is
// cheap to get subtly wrong — a width that rounds to zero, a colour that
// comes back black, a stroke that drifts because a delta was read as
// unsigned — and every one of those is somebody's teacher's handwriting,
// wrong, with nothing anywhere saying so. None of it needs a browser, so
// this runs in plain node and can afford to be thorough.
import { pack, unpack, WIRE } from "../marks-wire.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const ID = "3f".repeat(32);           // 64 hex characters, as a score id is
const trip = (file) => unpack(pack(file), file.volti ?? 1);

const base = (pages) => ({
  volti: 1,
  kind: "marks",
  score: { id: ID, name: "Menuet in G.pdf", pages: 4 },
  from: "Teacher",
  at: 1765000000000,
  pages,
});

// --- Everything that identifies the markings survives -------------------
//
// The score id is what stops a teacher's markings landing on the wrong
// score, and the name is what the refusal says when they do. Both go
// through a size optimisation, so both are checked rather than assumed.
{
  const back = trip(base({ 2: [{ c: "#d4303a", w: 0.0032, p: [0.2, 0.3, 0.4, 0.35] }] }));
  check(back.score.id === ID, `the score id comes back exactly: ${back.score.id.slice(0, 12)}…`);
  check(back.score.name === "Menuet in G.pdf", `and its name: "${back.score.name}"`);
  check(back.score.pages === 4, `and how many pages it has: ${back.score.pages}`);
  check(back.from === "Teacher", `and who wrote them: "${back.from}"`);
  check(back.kind === "marks" && back.volti === 1,
    `and it still says what it is: ${back.kind} v${back.volti}`);
  // Minutes, not milliseconds — but it must still be the right minute, or a
  // record of when a lesson happened is quietly wrong.
  check(Math.abs(back.at - 1765000000000) < 60000,
    `the time is kept to the minute: ${new Date(back.at).toISOString()}`);
}

// --- A stroke comes back as the same stroke -----------------------------
{
  const st = { c: "#2f6feb", w: 0.0032, p: [0.2, 0.3, 0.41, 0.355, 0.6, 0.12] };
  const back = trip(base({ 3: [st] }));
  const got = back.pages[3][0];
  check(got.c === "#2f6feb", `the colour is the colour: ${got.c}`);
  check(Math.abs(got.w - 0.0032) < 1e-6, `the width is the width: ${got.w}`);
  check(got.p.length === st.p.length, `every point is there: ${got.p.length} of ${st.p.length}`);
  const worst = Math.max(...st.p.map((v, i) => Math.abs(v - got.p[i])));
  // A quarter of a pixel on a tablet. Anything coarser than this is visible
  // as a kink in somebody's handwriting.
  check(worst < 1 / 4096, `and lands where it was drawn: worst drift ${worst.toExponential(2)} of a page`);
}

// --- The highlighter is not the pen ------------------------------------
//
// `h` is what makes a stroke translucent and wide. Lose the flag and a
// teacher's highlight comes back as a thick opaque line straight through
// the notes it was meant to show.
{
  const back = trip(base({
    1: [
      { c: "#ffd400", w: 0.02, p: [0.1, 0.1, 0.9, 0.1], h: 1 },
      { c: "#d4303a", w: 0.0032, p: [0.1, 0.2, 0.2, 0.2] },
    ],
  }));
  check(back.pages[1][0].h === 1, "a highlight comes back a highlight");
  check(!("h" in back.pages[1][1]), "and a pen stroke does not become one");
  check(Math.abs(back.pages[1][0].w - 0.02) < 1e-6,
    `the highlighter keeps its width: ${back.pages[1][0].w}`);
}

// --- Pages, and only the ones with anything on them ---------------------
{
  const back = trip(base({
    1: [{ c: "#d4303a", w: 0.0032, p: [0.1, 0.1, 0.2, 0.2] }],
    2: [],
    7: [{ c: "#d4303a", w: 0.0032, p: [0.3, 0.3, 0.4, 0.4] }],
  }));
  check(Object.keys(back.pages).join(",") === "1,7",
    `the pages that have markings, and no others: ${Object.keys(back.pages).join(", ")}`);
}

// --- Ink that goes off the edge of the page -----------------------------
//
// A stroke dragged past the margin has coordinates outside 0..1, because
// `inkPoint` divides by a bounding box and does not clamp. Clamping them
// here would drag the end of somebody's line back onto the page.
{
  const back = trip(base({ 1: [{ c: "#d4303a", w: 0.0032, p: [-0.2, 0.5, 1.2, 0.5] }] }));
  const p = back.pages[1][0].p;
  check(p[0] < -0.1 && p[2] > 1.1,
    `ink drawn off the page stays off it: ${p[0].toFixed(3)} .. ${p[2].toFixed(3)}`);
}

// --- Strokes that go backwards and up ----------------------------------
//
// Deltas are zigzag-coded. Read as unsigned, a stroke drawn right-to-left
// would fly off the page instead of coming back — and roughly half of all
// handwriting has a leftward or upward segment in it.
{
  const p = [0.8, 0.8, 0.7, 0.6, 0.75, 0.2, 0.3, 0.9];
  const back = trip(base({ 1: [{ c: "#000000", w: 0.0032, p }] }));
  const got = back.pages[1][0].p;
  const worst = Math.max(...p.map((v, i) => Math.abs(v - got[i])));
  check(worst < 1 / 4096,
    `a stroke that goes back and up comes back the same: worst drift ${worst.toExponential(2)}`);
}

// --- A finger resting on the glass -------------------------------------
//
// Samples keep arriving while nothing moves. They are the same point and
// there is no reason to send them; dropping them must not change the line.
{
  const still = [0.5, 0.5];
  for (let k = 0; k < 40; k++) still.push(0.5, 0.5);
  still.push(0.9, 0.5);
  const back = trip(base({ 1: [{ c: "#000000", w: 0.0032, p: still }] }));
  const got = back.pages[1][0].p;
  check(got.length === 4,
    `forty samples of a finger not moving become one point: ${got.length / 2} points`);
  check(Math.abs(got[2] - 0.9) < 1 / 4096 && Math.abs(got[3] - 0.5) < 1 / 4096,
    "and where the line actually went is kept");
}

// --- It is much smaller, which is the only reason it exists -------------
//
// Real ink: coordinates straight out of a pointer event divided by a
// bounding box, which is what gets stored. Noisy, full precision, nothing
// for a text compressor to find.
{
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pages = {};
  for (const page of [1, 2, 3, 4]) {
    const strokes = [];
    for (let s = 0; s < 10; s++) {
      let x = rnd();
      let y = rnd();
      const p = [];
      for (let k = 0; k < 30; k++) {
        x += (rnd() - 0.5) * 0.01;
        y += (rnd() - 0.5) * 0.01;
        p.push(x, y);
      }
      strokes.push({ c: "#d4303a", w: 0.0032, p });
    }
    pages[page] = strokes;
  }
  const file = base(pages);
  const json = JSON.stringify(file).length;
  const packed = pack(file).length;
  // Before gzip, which the app applies on top. The point of the comparison
  // is the encoding, not the compressor.
  check(packed * 10 < json,
    `forty strokes of real ink: ${json} bytes of JSON -> ${packed} packed, ${(json / packed).toFixed(1)}x smaller`);
  check(packed / 1200 < 3,
    `which is ${(packed / 1200).toFixed(2)} bytes a point, not thirty-seven`);

  // Compared only where a point survived: two samples that land on the same
  // step of the grid are the same point and one of them is dropped on
  // purpose. Counting a dropped point as infinite drift would make this
  // check fail for the feature working.
  const back = unpack(pack(file));
  let drift = 0;
  let kept = 0;
  let sent = 0;
  for (const pg of [1, 2, 3, 4]) {
    pages[pg].forEach((st, i) => {
      const got = back.pages[pg][i].p;
      sent += st.p.length / 2;
      kept += got.length / 2;
      for (let k = 0; k < Math.min(st.p.length, got.length); k++) {
        drift = Math.max(drift, Math.abs(st.p[k] - got[k]));
      }
    });
  }
  check(drift < 1 / 4096, `and none of it moved: worst drift ${drift.toExponential(2)} of a page`);
  check(kept / sent > 0.95,
    `with the line itself intact: ${kept} of ${sent} points kept`);
}

// --- What a newer version of Volti sends -------------------------------
//
// A link cannot be asked to resend itself, so the first byte says which
// format it is and an unknown one has to produce a sentence rather than
// four pages of garbage ink.
{
  const bytes = pack(base({ 1: [{ c: "#000000", w: 0.0032, p: [0.1, 0.1, 0.2, 0.2] }] }));
  check(bytes[0] === WIRE, `the format is the first byte: ${bytes[0]}`);
  const newer = Uint8Array.from(bytes);
  newer[0] = WIRE + 7;
  let why = "decoded it anyway";
  try { unpack(newer); } catch (err) { why = err.message; }
  check(/newer version/i.test(why), `a newer format is refused by name: "${why}"`);
}

// --- A link mangled in the post ----------------------------------------
//
// The likeliest real failure: a mail client wrapping a long URL across two
// lines, so the bytes stop in the middle of a stroke. It must throw, not
// return half a lesson as though that were all there was.
{
  const bytes = pack(base({
    1: Array.from({ length: 6 }, (_, i) => ({
      c: "#d4303a", w: 0.0032, p: [0.1 + i / 20, 0.1, 0.2 + i / 20, 0.3],
    })),
  }));
  let threw = 0;
  let quiet = 0;
  for (let cut = 1; cut < bytes.length; cut++) {
    try {
      const got = unpack(bytes.subarray(0, cut));
      // Not throwing is only acceptable if it did not claim to be complete.
      const strokes = Object.values(got.pages).flat().length;
      if (strokes === 6) quiet++;
      else threw++;
    } catch (err) { threw++; }
  }
  check(quiet === 0,
    `no truncation passes itself off as the whole lesson: ${quiet} of ${bytes.length - 1} cuts did`);
  check(threw === bytes.length - 1, `every short read is caught: ${threw} of ${bytes.length - 1}`);
}

// --- Nothing in it, and rubbish in it ----------------------------------
{
  const empty = trip(base({}));
  check(Object.keys(empty.pages).length === 0, "an empty set packs and unpacks to an empty set");

  const odd = trip(base({
    1: [{ c: "not a colour", w: "nonsense", p: [0.1, 0.1, 0.2, 0.2] }],
    0: [{ c: "#000000", w: 0.0032, p: [0.1, 0.1] }],
    "-3": [{ c: "#000000", w: 0.0032, p: [0.1, 0.1] }],
  }));
  check(odd.pages[1]?.[0]?.c === "#000000",
    `a colour it cannot read becomes black rather than undefined: ${odd.pages[1]?.[0]?.c}`);
  check(odd.pages[1]?.[0]?.w === 0, `and a width it cannot read becomes zero: ${odd.pages[1]?.[0]?.w}`);
  check(!("0" in odd.pages) && !("-3" in odd.pages),
    `page numbers that cannot exist are dropped: ${Object.keys(odd.pages).join(", ") || "none"}`);
}

// --- A score id that is not a hash -------------------------------------
//
// The id is normally 64 hex characters and is stored as the 32 bytes it
// really is. Anything else has to survive as itself, because an id this
// code does not recognise is still the only thing that can tell a teacher's
// markings from somebody else's score.
{
  const file = base({ 1: [{ c: "#000000", w: 0.0032, p: [0.1, 0.1, 0.2, 0.2] }] });
  file.score.id = "legacy-id-not-a-hash";
  check(trip(file).score.id === "legacy-id-not-a-hash",
    `an id that is not a hash comes back as itself: ${trip(file).score.id}`);
}

// --- Names in Korean --------------------------------------------------
//
// Lengths are in bytes and names are in UTF-8, so a name counted as
// characters would be cut through the middle of a letter.
{
  const file = base({ 1: [{ c: "#000000", w: 0.0032, p: [0.1, 0.1, 0.2, 0.2] }] });
  file.from = "김선생님";
  file.score.name = "쇼팽 녹턴 9-2.pdf";
  const back = trip(file);
  check(back.from === "김선생님", `a Korean name survives: "${back.from}"`);
  check(back.score.name === "쇼팽 녹턴 9-2.pdf", `and a Korean filename: "${back.score.name}"`);
}

console.log(bad ? `\n${bad} failed` : "\nall good");
process.exit(bad ? 1 : 0);
