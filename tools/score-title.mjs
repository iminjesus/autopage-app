// The name printed on the page.
//
// Searching YouTube for a score used to search for its file name, which is
// whatever the person who sent it happened to type — `01_BTMV_Gmaj_FINAL(2)`
// finds nothing, ever. What finds a recording is what the engraver put at the
// top of the first page.
//
// Reading it wrong is quiet in a particular way: the search opens, the wrong
// words are in the box, and the person assumes YouTube has nothing rather
// than that the app asked the wrong question. So the cases below are the ones
// that produce plausible-looking rubbish —
//
//   - a composer's name set on the same baseline as the title, which by
//     position alone reads as one line and searches for both;
//   - a kerned title arriving as runs with no spaces, searched for as
//     "MenuetinG";
//   - the word "Score" in the largest type on the page;
//   - a rehearsal mark further down, set larger than anything at the top.
//
// — rather than the ones that fail loudly. None of it needs a browser.
import {
  textLines, titleFrom, fromMetadata, fromFileName, pickSearch,
  TOP_BAND, SAME_SIZE, TITLE_MAX, BLOCK_GAP, BLOCK_SIZE,
  creditNames, SEARCH_MAX,
} from "../score-title.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// A4 at 72dpi, which is what the fixtures below are measured in.
const H = 842, W = 595;

/** One text run, as pdf.js hands it over: y measured up from the bottom. */
const run = (str, size, x, y, width = str.length * size * 0.5) => ({
  str, width, transform: [size, 0, 0, size, x, y],
});
const page = (...items) => ({ items });

// --- an ordinary engraved score -----------------------------------------

{
  const got = titleFrom(page(
    run("Menuet in G", 24, 210, 790),
    run("J. S. Bach", 12, 430, 760),
    run("Allegretto", 11, 70, 760),
    run("A", 14, 70, 520),           // a rehearsal mark, further down
    run("Fine", 10, 480, 300),
  ), H);
  check(got.title === "Menuet in G", `the largest type at the top is the title: "${got.title}"`);
  check(got.credit === "J. S. Bach", `and the next largest below it is the credit: "${got.credit}"`);
  check(got.why === "", "with nothing to apologise for");
}
{
  // A rehearsal mark set larger than the title, which happens, and is below
  // the band on purpose: size decides among lines at the top, not on the page.
  const got = titleFrom(page(
    run("Gavotte", 20, 230, 795),
    run("B", 40, 70, 400),
  ), H);
  check(got.title === "Gavotte", `large type in the middle of the music is not the title: "${got.title}"`);
}

// --- the composer on the same baseline ----------------------------------

{
  // Position alone makes this one line. It is two.
  const got = titleFrom(page(
    run("Menuet in G", 22, 90, 790),
    run("J. S. Bach", 11, 430, 790),
  ), H);
  check(got.title === "Menuet in G",
    `a credit on the title's own baseline is not part of the title: "${got.title}"`);
  check(got.credit === "J. S. Bach", `it is the credit: "${got.credit}"`);
}
{
  // And the same size on one baseline really is one line.
  const got = titleFrom(page(
    run("Menuet", 22, 90, 790, 70),
    run("in G", 22, 166, 790, 40),
  ), H);
  check(got.title === "Menuet in G", `two runs of one size on one baseline are one title: "${got.title}"`);
}

// --- a title read off a scan, word by word --------------------------------

// Reported from the stand:
//
//     happy farmer가 happy따로 farmer따로 읽으면 무슨 의미가 있어
//
// An OCR text layer measures each word off its own ink, so no two words of one
// title agree on a size to better than a few per cent. The rule here split a
// baseline wherever the size changed by more than 6%, which is inside that
// noise, so it split between the words:
//
//     "The Happy" 26.4pt   "Farmer" 24.1pt   ->  title: "The Happy"
//
// A title split at a word is not a title. What separates a title from a
// composer is that they are at opposite ends of the page; what separates two
// words of a title is one space.
{
  const got = titleFrom(page(
    run("The", 25.8, 180, 790, 42),
    run("Happy", 26.4, 228, 790, 78),
    run("Farmer", 24.1, 312, 790, 92),
  ), H);
  check(got.title === "The Happy Farmer",
    `words that disagree about their size are still one title: "${got.title}"`);
}
{
  // The wobble this has to survive, stated as a number.
  const worst = 24.1 / 26.4;
  check(worst < SAME_SIZE,
    `the scanner's disagreement is wider than the between-lines rule: ${worst.toFixed(3)} < ${SAME_SIZE}`);
  check(worst > BLOCK_SIZE,
    `and far inside the within-a-line one: ${worst.toFixed(3)} > ${BLOCK_SIZE}`);
}
{
  // And the case the size rule was there for, which the gap now does better.
  const got = titleFrom(page(
    run("Menuet in G", 22, 90, 790, 121),
    run("J. S. Bach", 11, 430, 790, 55),
  ), H);
  check(got.title === "Menuet in G", `a composer at the other end is still not the title: "${got.title}"`);
  check(got.credit === "J. S. Bach", `it is the credit: "${got.credit}"`);
}
{
  // Same size, opposite ends — the case size alone could never have caught.
  const got = titleFrom(page(
    run("Gavotte", 20, 70, 790, 80),
    run("Gossec", 20, 450, 790, 70),
  ), H);
  check(got.title === "Gavotte",
    `a composer set in the title's own size is still not part of it: "${got.title}"`);
}
{
  // Two blocks on one baseline must not be rejoined as a wrapped title. They
  // were: the join looked at size and vertical distance, and two things on the
  // same line are zero apart vertically.
  const got = textLines(page(
    run("Gavotte", 20, 70, 790, 80),
    run("Gossec", 20, 450, 790, 70),
  ), H);
  check(got.length === 2, `one baseline, two blocks: ${JSON.stringify(got.map((l) => l.text))}`);
  check(got[0].top === got[1].top, "at the same height, which is what made rejoining them tempting");
}
{
  check(BLOCK_GAP > 1 && BLOCK_GAP < 5,
    `a block gap is wider than any word space and narrower than a page: ${BLOCK_GAP}em`);
  const spaceAt = 0.25;
  check(BLOCK_GAP > spaceAt * 4, `four word spaces still do not split a line: ${BLOCK_GAP}em`);
}

// --- kerning ------------------------------------------------------------

{
  // Runs that abut: no space belonged there and none is invented.
  const got = titleFrom(page(
    run("Menu", 24, 100, 790, 48),
    run("et in G", 24, 148.4, 790, 70),
  ), H);
  check(got.title === "Menuet in G", `abutting runs are joined without a seam: "${got.title}"`);
}
{
  // Runs with a real word gap between them.
  const got = titleFrom(page(
    run("Be Thou", 24, 100, 790, 80),
    run("My Vision", 24, 190, 790, 100),
  ), H);
  check(got.title === "Be Thou My Vision", `and a gap becomes the space it was: "${got.title}"`);
}
{
  // Runs that already carry their own spaces are not given a second one.
  const got = titleFrom(page(
    run("Sonata ", 20, 100, 790, 70),
    run("in C", 20, 178, 790, 40),
  ), H);
  check(got.title === "Sonata in C", `a run's own trailing space is not doubled: "${got.title}"`);
}

// --- a title that wrapped ------------------------------------------------

{
  const got = titleFrom(page(
    run("Praise to the Lord,", 20, 150, 790),
    run("the Almighty", 20, 180, 766),
    run("arr. Smith", 10, 430, 740),
  ), H);
  check(got.title === "Praise to the Lord, the Almighty",
    `a title set over two lines is one title: "${got.title}"`);
  check(got.credit === "arr. Smith", `and the credit still comes after it: "${got.credit}"`);
}
{
  // Same size, but a long way apart: two different things.
  const got = titleFrom(page(
    run("Prelude", 20, 150, 790),
    run("Andante con moto", 20, 150, 700),
  ), H);
  check(got.title === "Prelude", `two same-size lines far apart are not one title: "${got.title}"`);
}

// --- things that sit where a title does and are not one -------------------

{
  const got = titleFrom(page(
    run("Score", 28, 250, 795),
    run("Nocturne in E flat", 18, 190, 760),
  ), H);
  check(got.title === "Nocturne in E flat",
    `"Score" in the largest type is passed over: "${got.title}"`);
}
{
  const got = titleFrom(page(
    run("3", 30, 290, 800),
    run("Gymnopedie No. 1", 16, 200, 770),
  ), H);
  check(got.title === "Gymnopedie No. 1", `and so is a page number: "${got.title}"`);
}
{
  const got = titleFrom(page(run("- - - - - - -", 30, 100, 800)), H);
  check(got.title === null, `a rule made of dashes is not a title: ${JSON.stringify(got.title)}`);
}
{
  const long = "This score is provided for study only and may not be reproduced in any " +
    "form without the written permission of the publisher";
  const got = titleFrom(page(run(long, 20, 40, 800)), H);
  check(got.title === null, `a paragraph set large is not a title: ${JSON.stringify(got.title)}`);
  check(long.length > TITLE_MAX, `the fixture is over the limit: ${long.length} > ${TITLE_MAX}`);
  check(got.why.includes("nothing at the top"),
    `one line that is too long is simply not a candidate: "${got.why}"`);
}
{
  // Two lines that each pass on their own and are too long together. This is
  // the other way to be too long, and it is the one the join has to catch.
  const half = "Lord of all hopefulness Lord of all joy whose trust ever";
  const got = titleFrom(page(
    run(half, 18, 40, 800),
    run("childlike no cares could ever destroy for all time", 18, 40, 778),
  ), H);
  check(half.length < TITLE_MAX, `each line is short enough alone: ${half.length}`);
  check(got.title === null, `but together they are not a title: ${JSON.stringify(got.title)}`);
  check(got.why.includes("too long"), `and that is what it says: "${got.why}"`);
}
{
  const got = titleFrom(page(run("Menuet in G", 24, 210, H * 0.4)), H);
  check(got.title === null,
    `text below the top band is not reached: ${JSON.stringify(got.title)} (band is ${TOP_BAND})`);
  check(got.why.includes("nothing at the top"), `and says so: "${got.why}"`);
}

// --- no text at all ------------------------------------------------------

{
  const got = titleFrom(page(), H);
  check(got.title === null, "a page with no text has no title");
  check(got.why.includes("picture of a page"),
    `and says the thing a person needs to hear: "${got.why}"`);
}
{
  const got = titleFrom({ items: [run("  ", 20, 100, 800)] }, H);
  check(got.title === null, "runs of pure whitespace count as no text");
}
{
  check(titleFrom(page(run("x", 20, 1, 1)), 0).why === "the page has no size",
    "a page of no height is refused rather than divided by");
  check(titleFrom(null, H).title === null, "and so is no text content at all");
}

// --- quotes and rules around a centred title -----------------------------

{
  const got = titleFrom(page(run("“Amazing Grace”", 24, 160, 790)), H);
  check(got.title === "Amazing Grace", `quotes around a title are not the title: "${got.title}"`);
}
{
  const got = titleFrom(page(run("* Largo *", 24, 160, 790)), H);
  check(got.title === "Largo", `and neither are an engraver's asterisks: "${got.title}"`);
}

// --- when the biggest type on the page is not words -----------------------

{
  // Reported from an iPad, on a scanned Korean score: the box came up holding
  // "meoh". A scanned page whose font has no character map hands over exactly
  // that — glyph codes read as Latin letters — and it was the largest type at
  // the top, so it was the title. The English title was sitting right under it.
  const got = titleFrom(page(
    run("meoh", 26, 200, 790),                    // the Korean title, unmapped
    run("The Happy Farmer", 17, 210, 762),
    run("Allegro giocoso", 11, 70, 735),
    run("(R. Schumann)", 11, 440, 735),
  ), H);
  check(got.title === "meoh", `the biggest type is still what it picks: "${got.title}"`);
  check(Array.isArray(got.others) && got.others.length >= 3,
    `and the rest of the top of the page comes back with it: ${got.others.length} lines`);
  check(got.others[0].text === "meoh" && got.others[0].size === 26,
    `biggest first, with its size: ${JSON.stringify(got.others[0])}`);
  check(got.others.some((l) => l.text === "The Happy Farmer"),
    `so the readable title is there to be offered: ${JSON.stringify(got.others.map((l) => l.text))}`);
  check(got.others.every((l) => l.text && l.size > 0 && Number.isFinite(l.top)),
    "each with the size and position that explain why it lost");
}
{
  const got = titleFrom(page(), H);
  check(Array.isArray(got.others) && got.others.length === 0,
    "a page with no text offers no other lines either");
}
{
  // Five at most: this goes in a report somebody reads on a phone.
  const many = [];
  for (let i = 0; i < 9; i++) many.push(run(`line ${i}`, 20 - i, 60, 800 - i * 12));
  const got = titleFrom(page(...many), H);
  check(got.others.length === 5, `and no more than five of them: ${got.others.length}`);
}

// --- the notes, which a PDF also calls text -------------------------------

{
  // What an engraved score really hands over. The notes are set in a music
  // font with no mapping back to Unicode, so they arrive as control codes —
  // at a larger size than the title, and above it on the page.
  const got = titleFrom(page(
    run("Menuet in G", 31.3, 198, 796),
    { str: "\u0004 3 \u0000 \u0000 \u0000 \u0000", width: 300, transform: [35.9, 0, 0, 35.9, 70, 668] },
    { str: "\u0002\u0001 \u0002\u0001 \u0002\u0001", width: 240, transform: [35.9, 0, 0, 35.9, 70, 596] },
  ), H);
  check(got.title === "Menuet in G",
    `notes set larger than the title are not the title: "${got.title}"`);
}
{
  // A time signature on its own, once the notes around it have gone.
  const got = titleFrom(page(
    run("Gavotte", 18, 230, 795),
    { str: "4", width: 12, transform: [36, 0, 0, 36, 70, 700] },
  ), H);
  check(got.title === "Gavotte", `and nor is a bare time signature: "${got.title}"`);
}
{
  // Mostly glyphs with a letter caught up in them. Stripped and then trusted,
  // the letter stands as a title, which is worse than no answer.
  const got = titleFrom(page(
    run("Sarabande", 18, 230, 795),
    { str: "\u0000\u0000\u0000\u0000\u0000A\u0000\u0000\u0000", width: 90, transform: [40, 0, 0, 40, 70, 700] },
  ), H);
  check(got.title === "Sarabande",
    `a letter caught among note heads is not rescued from them: "${got.title}"`);
}
{
  // A run that is nothing but glyphs must not set its line's size either.
  const got = textLines(page(
    { str: "\u0000\u0000\u0000", width: 60, transform: [40, 0, 0, 40, 300, 790] },
    run("Allemande", 18, 80, 790),
  ), H);
  check(got.length === 1 && got[0].text === "Allemande",
    `note heads beside a word leave the word alone: ${JSON.stringify(got.map((l) => l.text))}`);
  check(Math.abs(got[0].size - 18) < 0.01,
    `and do not lend it their size: ${got[0].size}`);
}

// --- rotated text --------------------------------------------------------

{
  // Turned ninety degrees, the size lives in the other two of the four. Read
  // from the usual one it is zero, and the fallback of 10 makes every rotated
  // run the same size as every other.
  const sideways = { str: "Menuet in G", width: 130, transform: [0, 24, -24, 0, 210, 700] };
  const small = { str: "Bach", width: 40, transform: [0, 10, -10, 0, 240, 700] };
  const got = titleFrom({ items: [sideways, small] }, H);
  check(got.title === "Menuet in G", `a rotated title keeps its size: "${got.title}"`);
}

// --- the lines themselves -------------------------------------------------

{
  const got = textLines(page(
    run("second", 10, 100, 700),
    run("first", 10, 100, 800),
    run("third", 10, 100, 600),
  ), H);
  check(got.map((l) => l.text).join(" ") === "first second third",
    `lines come back down the page, not in the order the runs arrived: ${got.map((l) => l.text).join(" ")}`);
  check(got[0].top === 42, `measured down from the top: ${got[0].top}`);
}

// --- what the file says about itself --------------------------------------

{
  check(fromMetadata({ Title: "Be Thou My Vision" }) === "Be Thou My Vision",
    "a real title in the details is taken");
  check(fromMetadata({ Title: "Microsoft Word - BTMV final.docx" }) === "BTMV final",
    `Word's own sentence is unwrapped: "${fromMetadata({ Title: "Microsoft Word - BTMV final.docx" })}"`);
  check(fromMetadata({ Title: "menuet-in-g.pdf" }) === "menuet-in-g",
    "and an exporter's file name loses its extension");
  check(fromMetadata({ Title: "Untitled" }) === null, "\"Untitled\" is not a title");
  check(fromMetadata({ Title: "   " }) === null, "nor is whitespace");
  check(fromMetadata({ Title: "0001" }) === null, "nor is a number");
  check(fromMetadata({}) === null, "nor is nothing at all");
  check(fromMetadata(null) === null, "and no details is not a crash");
}

// --- what it is called ----------------------------------------------------

{
  check(fromFileName("01_BTMV_Gmaj_FINAL(2).pdf") === "01 BTMV Gmaj FINAL(2)",
    `a file name is tidied, not understood: "${fromFileName("01_BTMV_Gmaj_FINAL(2).pdf")}"`);
  check(fromFileName("Menuet in G.PDF") === "Menuet in G", "the extension goes whatever its case");
  check(fromFileName(null) === "", "and no name is an empty one");
}

// --- which one to search for ----------------------------------------------

{
  const got = pickSearch({ printed: "Menuet in G", meta: "menuet-in-g", file: "01_menuet" });
  check(got.words === "Menuet in G" && got.from === "page",
    `the page wins when it has an answer: "${got.words}" from ${got.from}`);
}
{
  const got = pickSearch({ printed: null, meta: "Be Thou My Vision", file: "01 BTMV" });
  check(got.words === "Be Thou My Vision" && got.from === "details",
    `the details come next: "${got.words}" from ${got.from}`);
}
{
  const got = pickSearch({ printed: null, meta: null, file: "01 BTMV" });
  check(got.words === "01 BTMV" && got.from === "file",
    `and the file name last, which is where this started: "${got.words}"`);
}
{
  const got = pickSearch({});
  check(got.words === "" && got.from === "none", "with nothing to search for said plainly");
  check(pickSearch({ printed: "   ", file: "Menuet" }).from === "file",
    "a blank answer does not count as an answer");
}
{
  check(SAME_SIZE > 0.8 && SAME_SIZE < 1, `sizes this close are one line: ${SAME_SIZE}`);
  check(TOP_BAND > 0.2 && TOP_BAND < 0.6, `and the top of the page is the top: ${TOP_BAND}`);
}

// --- who is named at the top of the page ---------------------------------
//
// A score says who wrote it in fragments, because the engraver set them
// right-aligned over two or three lines. Pasting all of that into a search
// is noise; dropping all of it loses the one word that tells two Menuets
// apart.

{
  // Exactly what the carol in the report has at the top of it.
  const carol = ["Music by", "George Frederic Handel,", "Chris Tomlin, Ed Cash & Matt Gilder",
    "Words by", "Isaac Watts", "MBC Carols 2024 arrangement"];
  const got = creditNames(carol);
  check(!got.includes("Music by") && !got.includes("Words by"),
    `a line that is only a label is not a name: ${JSON.stringify(got)}`);
  check(got[0] === "George Frederic Handel",
    `the composer, without the comma the margin left on him: ${JSON.stringify(got[0])}`);
  check(!got.some((n) => /arrangement/i.test(n)),
    "and the edition is not a person — a credit naming people does not end in that word");

  check(creditNames(["Music by J. S. Bach"])[0] === "J. S. Bach",
    "a label and a name on one line gives the name");
  check(creditNames(["arr. Smith"])[0] === "Smith", "however the label is spelled");
  check(creditNames([null, "", "  ", undefined]).length === 0, "and nothing gives nothing");
  check(creditNames(["Bach", "Bach"]).length === 1, "the same name twice is one name");

  // A line that is a sentence, not a person. Any line at the top of a page
  // used to become a name, which put "generated by tools/make_fixture" into
  // a YouTube search.
  check(creditNames(["oPage test fixture — generated by tools/make_fixture, 2026"]).length === 0,
    "prose at the top of the page is not a credit");
  check(creditNames(["from joytotheworld.com"]).length === 0, "and neither is an address");
  check(creditNames(["Copyright 2024 Someone Music"]).length === 0,
    "nor a line with a year in it");
  // Capitalisation is a Latin habit and a composer is not always English.
  check(creditNames(["작곡 홍길동"])[0] === "홍길동",
    "a name in an uncased script is a name");

  // The case the second offer exists for, and the reason it cannot be
  // tightened any further: a scanner read a Korean title as "meoh", and the
  // English title sitting under it is the one somebody wants. It is not a
  // person, and it still has to come through.
  const meoh = creditNames(["The Happy Farmer", "Robert Schumann"]);
  check(meoh[0] === "The Happy Farmer",
    `a real title beside a garbled one is still offered: ${JSON.stringify(meoh)}`);
}

// --- what goes in the box -------------------------------------------------

{
  const carol = creditNames(["Music by", "George Frederic Handel,",
    "Chris Tomlin, Ed Cash & Matt Gilder"]);
  const got = pickSearch({ printed: "Joy to the World", names: carol });
  check(got.words === "Joy to the World George Frederic Handel",
    `the title and who wrote it: ${JSON.stringify(got.words)}`);
  check(got.words.length <= SEARCH_MAX,
    `capped, because a query carrying four arrangers finds nothing: ${got.words.length}`);

  check(pickSearch({ printed: "Menuet in G", names: ["J. S. Bach"] }).words
          === "Menuet in G J. S. Bach",
    "which is the whole point — the title alone finds a thousand of them");
  check(pickSearch({ printed: "Menuet in G" }).words === "Menuet in G",
    "a page with nobody named on it is still the title");
  check(pickSearch({ names: ["Bach"], meta: "from the details" }).words === "from the details",
    "and with no title it falls back exactly as it used to");
  check(pickSearch({}).from === "none", "with nothing at all, nothing");
}

// --- a worship chart, whose first chord sits where a composer would -------
//
// From a phone, with the page's own text in the diagnostics:
//
//   "King Of Kings" 20pt, "D/F" 10.7pt, "D/F" 10.7pt, "D/F" 10.7pt,
//   "(based on the recording by Hillsong Worship)" 10pt
//
// The credit is whatever is set next-largest below the title, and on a chord
// chart that is the first chord of the song. So the composer was read as
// "D/F" — and because a chord has a slash in it nothing downstream would
// call it a name, so the line went blank and the real credit two lines down
// was never reached, the search having stopped at the first candidate.
// "파일제목과 작곡가도인식못하고", with the title itself read perfectly.
{
  const got = titleFrom(page(
    run("King Of Kings", 20, 150, H - 60),
    run("D/F", 10.7, 60, H - 95),
    run("D/F", 10.7, 160, H - 95),
    run("D/F", 10.7, 260, H - 95),
    run("(based on the recording by Hillsong Worship)", 10, 150, H - 130),
  ), H);
  check(got.title === "King Of Kings", `the title is read: "${got.title}"`);
  check(!/^[A-G]/.test(got.credit ?? "") || got.credit.length > 4,
    `and the first chord is not the composer: "${got.credit}"`);
  check(got.credit === "(based on the recording by Hillsong Worship)",
    `the credit is the line that names somebody: "${got.credit}"`);

  // A worship chart very often names nobody but the band that recorded it,
  // and it does so in the middle of a sentence, where the label stripper
  // cannot reach. The title alone finds a thousand songs.
  const names = creditNames([got.credit, ...(got.others ?? [])]);
  check(names.includes("Hillsong Worship"),
    `whose name comes out of the sentence: ${JSON.stringify(names)}`);
  check(pickSearch({ printed: got.title, names }).words === "King Of Kings Hillsong Worship",
    `so the search is the one somebody would type: "${pickSearch({ printed: got.title, names }).words}"`);
}

// A composer really called Bach is not a chord, and a plain chord line is.
check(creditNames(["Bach"]).includes("Bach"), "a composer called Bach survives all this");
{
  const chords = titleFrom(page(
    run("Gavotte", 20, 150, H - 60),
    run("G", 11, 60, H - 95),
    run("Am7", 11, 120, H - 95),
    run("D7", 11, 180, H - 95),
    run("Michel Gossec", 11, 150, H - 130),
  ), H);
  check(chords.credit === "Michel Gossec",
    `a whole bar of chords is skipped, not just one: "${chords.credit}"`);
}

// --- The artist, on the charts it went missing from ---------------------
//
// "제목과 아티스트 함께 인식해서 유투브 안내하는게 죽었어 제목만인식하네".
// The title was read every time; what followed it was nothing, or a chord.
{
  const search = (...runs) => {
    const got = titleFrom(page(...runs), H);
    return pickSearch({ printed: got.title, names: creditNames(got.credits) }).words;
  };
  const is = (got, want, why) => check(got === want, `${why}: "${got}"`);

  is(search(run("Holy Forever", 20, 40, H - 50),
    run("Words and Music by Brian Johnson, Chris Tomlin, Jason Ingram, Jenn Johnson and Phil Wickham", 10, 40, H - 70)),
    "Holy Forever Brian Johnson, Chris Tomlin", "five writers on one line are two, not none");
  is(search(run("Holy Forever", 28, 40, H - 50), run("Chris Tomlin", 10, 40, H - 68),
    ...["C2", "Em7", "D", "Gno3", "C2", "D"].map((c, i) => run(c, 12, 40 + i * 70, H - 120))),
    "Holy Forever Chris Tomlin", "small print under a big title, with a row of chords after it");
  is(search(run("Goodness Of God", 18, 40, H - 40), run("Key - G | Tempo - 63 | Time - 4/4", 9, 40, H - 58),
    run("Ed Cash, Jenn Johnson", 9, 40, H - 72), run("VERSE 1", 12, 40, H - 100),
    run("G", 11, 40, H - 120), run("I love You Lord", 11, 40, H - 135)),
    "Goodness Of God Ed Cash, Jenn Johnson", "not the key, not VERSE 1, not the first line of the words");
  is(search(run("주 은혜임을", 24, 200, H - 50), run("소진영 작사/작곡", 10, 400, H - 75),
    run("Em", 13, 40, H - 110)), "주 은혜임을 소진영", "a Korean credit with a slash in it");
  is(search(run("Hillsong Worship", 11, 40, H - 30), run("King Of Kings", 24, 40, H - 60),
    run("D", 12, 40, H - 100)), "King Of Kings Hillsong Worship", "an artist set above the title");
  is(search(run("Amen", 24, 40, H - 50), run("G", 12, 40, H - 90), run("Holy Holy Holy", 11, 40, H - 105)),
    "Amen", "and with nobody named, nobody invented");
}

console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
