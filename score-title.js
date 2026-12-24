/**
 * The name printed on the page, rather than the name of the file.
 *
 * Searching YouTube for a score used to search for its file name, and a file
 * name is whatever the person who sent it happened to type:
 *
 *     01_BTMV_Gmaj_FINAL(2).pdf
 *     스캔_2024-03-11.pdf
 *     Menuet.pdf
 *
 * None of those finds a recording. What does is what an engraver put at the
 * top of the first page in the largest type on it, because that is the one
 * place a piece is reliably called by its name.
 *
 * Most typeset scores — anything out of MuseScore, Finale, Sibelius, or a
 * publisher — carry their text, and this app is already reading it to find
 * chord symbols. So the title costs one pass over text that is being fetched
 * anyway. A photographed or scanned score carries no text at all, and nothing
 * here pretends otherwise: it says so and the file name is used instead.
 *
 * All of it is arithmetic over a list of text runs, so none of it needs a
 * browser and it is checked in `tools/score-title.mjs`.
 */

/** How far down the page a title may sit, as a fraction of the height. Past
 *  this is the music, and the largest type in the music is a rehearsal mark. */
import { parseChord } from "./transpose.js";

export const TOP_BAND = 0.42;

/** Two lines count as one title when their type is this close in size. A
 *  wrapped title is set in one size; a subtitle is set smaller. Between lines
 *  only — within a line see `BLOCK_GAP`. */
export const SAME_SIZE = 0.94;

/**
 * How far apart two runs on one baseline have to be, in multiples of the type
 * size, before they are different things rather than two words of one thing.
 *
 * A word space is about a quarter of the type size and the widest letter
 * spacing an engraver uses is about half. A title at the left and a composer
 * at the right of the same line are most of a page apart. Two and a half is
 * nowhere near either edge of that.
 */
export const BLOCK_GAP = 2.5;

/**
 * And how differently they have to be set, when there is no gap to go on.
 *
 * A composer is half the size of the title. A scanner measuring each word of
 * one title off its own ink disagrees by a few per cent. This sits between
 * those two and far from both — the rule it replaced sat at 0.94, inside the
 * scanner's own noise, and split "The Happy Farmer" after the second word.
 */
export const BLOCK_SIZE = 0.6;

/** Longer than this and it is not a title, it is a paragraph that happened to
 *  be set large — a licence notice, usually. */
export const TITLE_MAX = 90;

/**
 * What a music font hands over for a note, a clef or a rest.
 *
 * This is the case no made-up fixture produces and every real engraved score
 * does. The notes on the page are *text* as far as a PDF is concerned — set in
 * a music font, with no mapping back to Unicode — so they arrive as runs of
 * NUL and other low control codes, or as private-use code points. On the
 * fixture this was first read against they are set at 35.9pt against the
 * title's 31.3pt, and they sit well inside the top of the page, so the
 * "largest type at the top" was a time signature and the search box filled
 * with "3 3".
 *
 * They are a picture of music, not words, and nothing here should read them.
 */
const UNMAPPED = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ue000-\uf8ff\ufffd]/g;

/** Nothing but numbers, spaces and punctuation: a page number, a bar count, a
 *  rule made of dashes, or the time signature left over once the notes around
 *  it have been dropped. */
const JUNK = /^[\s\d.,:;'"‘’“”()\[\]{}\-–—_/\\|*+=~`^<>]*$/;

/** Words that sit where a title does and are not one. Whole lines only —
 *  "Piano Sonata" must survive, "Piano" alone must not. */
const NOT_A_TITLE = new Set([
  "score", "full score", "conductor", "conductor's score", "piano", "vocal",
  "lead sheet", "leadsheet", "chord chart", "transposed", "transposed score",
  "concert pitch", "draft", "sample", "preview", "copy", "untitled",
  "sheet music", "music", "page",
]);

function tidy(text, max = TITLE_MAX) {
  const out = String(text ?? "")
    .replace(UNMAPPED, " ")
    .replace(/\s+/g, " ")
    .trim()
    // An engraver's centred title is sometimes set inside quotes or between
    // rules. Neither is part of the name.
    .replace(/^["'‘’“”\s\-–—*]+/, "")
    .replace(/["'‘’“”\s\-–—*]+$/, "")
    .trim();
  return out.length > max ? "" : out;
}

/** A credit may be longer than a title: "Words and Music by" and five names
 *  is ninety-odd characters, and the names are still wanted. */
const CREDIT_MAX = 200;

/** Could this line be a title at all, before anything is measured about it. */
function worthIt(text, max) {
  const raw = String(text ?? "");
  // Mostly glyphs with a letter or two caught up in them is still music. The
  // stripping below would clean it down to those letters and let them stand as
  // a title, which is a worse answer than none.
  const glyphs = (raw.match(UNMAPPED) ?? []).length;
  if (glyphs && glyphs * 3 >= [...raw].length) return false;

  const clean = tidy(text, max);
  if (!clean || clean.length < 2) return false;
  if (JUNK.test(clean)) return false;
  if (NOT_A_TITLE.has(clean.toLowerCase())) return false;
  return true;
}

/**
 * The page's text runs, gathered into lines.
 *
 * pdf.js hands over runs, not lines: a kerned title arrives as several pieces
 * with no spaces between them, and a title and the composer's name set on the
 * same baseline arrive as neighbours. Both have to be put back together before
 * anything can be judged by size, and the gap between two runs is the only
 * thing that says whether a space belonged there.
 *
 * `y` comes out of the PDF measured up from the bottom of the page, which is
 * the opposite of how a title is described, so it is turned over here once
 * rather than in the head of every reader after this.
 */
export function textLines(textContent, pageHeight) {
  const runs = [];
  for (const item of textContent?.items ?? []) {
    const str = item?.str ?? "";
    if (!str.trim()) continue;
    // Dropped here rather than later, because a run of note heads on the same
    // baseline as a word would otherwise set that whole line's type size to
    // the size of the notes.
    if (!str.replace(UNMAPPED, "").trim()) continue;
    const t = item.transform ?? [];
    // Rotated text has its size spread across two of the four, so take the
    // length rather than the one that is usually it.
    const size = Math.hypot(t[2] ?? 0, t[3] ?? 0) || Math.abs(t[3] ?? 0) || 10;
    const x = t[4] ?? 0;
    runs.push({
      str,
      size,
      x,
      right: x + (item.width ?? 0),
      top: pageHeight - (t[5] ?? 0),
    });
  }
  runs.sort((a, b) => a.top - b.top || a.x - b.x);

  // First by baseline. Half the type size is enough that a superscript or a
  // raised accent stays on its line, and not so much that a title swallows
  // the line under it.
  const bands = [];
  for (const run of runs) {
    const band = bands[bands.length - 1];
    if (band && Math.abs(run.top - band.top) <= Math.max(2, band.size * 0.5)) {
      band.parts.push(run);
      band.size = Math.max(band.size, run.size);
    } else {
      bands.push({ top: run.top, size: run.size, parts: [run] });
    }
  }

  // Then into blocks along the baseline, because a great many scores set the
  // title at the left and the composer at the right of the *same* line, and
  // "Menuet in G J. S. Bach" is neither the title nor a search anybody wants.
  //
  // By the gap, not by the size. Size was the first rule here and it broke
  // every title that came through a scanner:
  //
  //     "The Happy" 26.4pt   "Farmer" 24.1pt   ->  title: "The Happy"
  //
  // An OCR text layer measures each word off the ink, so no two words of one
  // title agree to within a few per cent, and a rule that splits at 6% splits
  // between words. What actually separates a title from a composer is that
  // they sit at opposite ends of the page; what separates two words of a title
  // is one space.
  //
  // The size test is kept for the case where there is no gap to go on, at a
  // threshold no wobble reaches: a composer's name is set at half the title,
  // and a scanner's disagreement about one word is nowhere near that.
  const grouped = [];
  for (const band of bands) {
    let block = null;
    for (const run of [...band.parts].sort((a, b) => a.x - b.x)) {
      const last = block?.parts[block.parts.length - 1];
      const apart = last ? run.x - last.right : 0;
      const ratio = last
        ? Math.min(run.size, last.size) / Math.max(run.size, last.size)
        : 1;
      if (!block || apart > last.size * BLOCK_GAP || ratio < BLOCK_SIZE) {
        block = { top: band.top, size: run.size, parts: [run] };
        grouped.push(block);
      } else {
        block.parts.push(run);
        block.size = Math.max(block.size, run.size);
      }
    }
  }
  grouped.sort((a, b) => a.top - b.top || b.size - a.size);

  return grouped
    .map((line) => {
      const parts = [...line.parts].sort((a, b) => a.x - b.x);
      let text = "";
      let prev = null;
      for (const part of parts) {
        if (prev) {
          const gap = part.x - prev.right;
          const already = /\s$/.test(text) || /^\s/.test(part.str);
          if (!already && gap > prev.size * 0.22) text += " ";
        }
        text += part.str;
        prev = part;
      }
      return {
        text: text.replace(/\s+/g, " ").trim(),
        top: line.top,
        size: line.size,
        x: parts[0].x,
        right: parts[parts.length - 1].right,
      };
    })
    .filter((line) => line.text);
}

/**
 * What the page calls itself.
 *
 * The rule is the one an engraver follows: the piece's name is the largest
 * type at the top of the first page. Size decides it rather than position,
 * because a composer's name, an opus number, a tempo mark and an arranger's
 * credit all sit up there too and every one of them is set smaller.
 *
 * `credit` is whatever is set next-largest below it — the composer, nearly
 * always. It is returned rather than joined on, because "Menuet in G" and
 * "Menuet in G Bach" are different searches and only one of them is what the
 * page says. Which to search for is a choice, and the choice is offered.
 */
export function titleFrom(textContent, pageHeight) {
  const none = (why) => ({ title: null, credit: null, credits: [], why, others: [] });
  if (!(pageHeight > 0)) return none("the page has no size");

  const all = textLines(textContent, pageHeight);
  if (!all.length) {
    // The honest answer for a photographed or scanned score, and the reason
    // the interface has somewhere to say it.
    return none("this score is a picture of a page, with no text in it");
  }

  const near = all.filter((l) => l.top <= pageHeight * TOP_BAND && worthIt(l.text));
  if (!near.length) return none("nothing at the top of the page reads as a title");

  const biggest = Math.max(...near.map((l) => l.size));
  const picked = [];
  for (const line of near) {
    if (line.size < biggest * SAME_SIZE) {
      if (picked.length) break;
      continue;
    }
    if (picked.length) {
      const last = picked[picked.length - 1];
      // A title that wrapped sits on the next line *down*. A block at the same
      // height is the other end of the same line — the split a moment ago put
      // it in its own block on purpose, and joining it back here would undo
      // that and hand back "Gavotte Gossec".
      if (line.top <= last.top + 1) break;
      // And anything further down is a different thing that happens to be set
      // in the same size.
      if (line.top - last.top > last.size * 2.2) break;
    }
    picked.push(line);
  }
  if (!picked.length) return none("nothing at the top of the page reads as a title");

  const title = tidy(picked.map((l) => l.text).join(" "));
  if (!title) return none("the largest text at the top is too long to be a title");

  // At or below the title's own baseline, not strictly below it: a great many
  // scores set the composer at the right-hand end of the title's line, and
  // `>` threw away the commonest credit there is.
  const below = near.filter((l) => !picked.includes(l) && l.top >= picked[0].top);
  let credit = null;
  for (const line of below) {
    // Smaller than the title but not a footnote, and the first such.
    if (line.size >= biggest * SAME_SIZE) continue;
    if (line.size < biggest * 0.4) continue;
    const words = tidy(line.text);
    // The first chord of the song sits under the title on every worship
    // chart there is, set smaller than the title and larger than the
    // footnotes — which is exactly the description of a composer's credit.
    // So "King Of Kings" was credited to "D/F", and because a chord has a
    // slash in it, nothing downstream would call it a name: the composer
    // line went blank and the real credit two lines further down was never
    // reached, the loop having stopped at the first candidate.
    //
    // Reported as "파일제목과 작곡가도인식못하고", with the page's own text
    // in the diagnostics: "King Of Kings" 20pt, then "D/F" 10.7pt three
    // times, then the credit at 10pt.
    if (allChords(words)) continue;
    if (words && words.toLowerCase() !== title.toLowerCase()) {
      credit = words;
      break;
    }
  }

  // Everything that may name somebody, for the search. `credit` is one line
  // and `others` is the five biggest, and on a chord chart both fill up with
  // chords and "VERSE 1" while the writers, set smallest of all, fall off.
  //
  // Position says it better than size: a heading ends where the music starts.
  // Past the first chord or section name a line is probably a lyric, so there
  // it has to say that it is a credit.
  const heading = all.filter((l) =>
    l.top <= pageHeight * TOP_BAND && !picked.includes(l));
  const music = Math.min(Infinity, ...heading
    .filter((l) => l.top > picked[0].top && (allChords(l.text) || SECTION.test(tidy(l.text))))
    .map((l) => l.top));
  const credits = heading
    .filter((l) => worthIt(l.text, CREDIT_MAX))
    .filter((l) => l.top < music || SAYS_CREDIT.test(l.text))
    .map((l) => l.text);

  // What else was up there, biggest first, for the two jobs the one answer
  // cannot do: offering a second choice when the first is wrong, and saying
  // on a device what the page actually handed over.
  //
  // A Korean score reported "meoh" as its title, which is what a scanned page
  // with a subsetted font and no character map hands over — and from the
  // outside there was no way to tell that from the app simply misreading a
  // page it could see perfectly well.
  const others = [...near]
    .sort((a, b) => b.size - a.size)
    .map((l) => ({ text: tidy(l.text), size: Math.round(l.size * 10) / 10, top: Math.round(l.top) }))
    .filter((l) => l.text)
    .slice(0, 5);

  return { title, credit, credits, size: picked[0].size, top: picked[0].top, why: "", others };
}

/**
 * The title the file claims in its own details.
 *
 * Worth asking, and worth distrusting. Exporters fill this with the source
 * document's file name as often as with anything useful, and Word fills it
 * with a sentence saying so.
 */
export function fromMetadata(info) {
  let title = String(info?.Title ?? "").trim();
  if (!title) return null;
  const word = /^Microsoft Word\s*-\s*(.+)$/i.exec(title);
  if (word) title = word[1];
  title = title.replace(/\.(pdf|docx?|mus|musx|sib|mscz|mxl|xml)$/i, "").trim();
  const clean = tidy(title);
  if (!clean || JUNK.test(clean)) return null;
  if (NOT_A_TITLE.has(clean.toLowerCase())) return null;
  return clean;
}

/** The file name, made as much like a title as a file name can be. */
export function fromFileName(name) {
  return String(name ?? "")
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * What to search for, and where it came from.
 *
 * In this order, and the order is the whole point: what the page says, then
 * what the file says about itself, then what the file is called. The last of
 * those is where this started and it is the worst of the three.
 */
/** How long a search may get once the names are on it. */
export const SEARCH_MAX = 70;

// A line that is only a label: "Music by", "Words by", "arr." Everything
// after the label on the same line is a name and is kept.
const LABEL = /^\s*(?:(?:music|words|lyrics|text|melody|composed|written|arranged|arr\.?|edited|adapted)\b[\s:.]*(?:(?:and|&|\/|,)\s*(?=(?:music|words|lyrics|text|melody|composed|written|arranged|arr|edited|adapted)\b))?)+(?:by\b)?[\s:.]*/i;
// The same in Korean, where it stands on either side of the name and two jobs
// are joined with a slash: "소진영 작사/작곡", "작곡: 홍길동".
const KO_JOBS = "(?:작사|작곡|편곡|작편곡|작사곡|노래|찬양|곡|글|사)";
const KO_LABEL = new RegExp(
  `^${KO_JOBS}(?:\\s*[/,·&]\\s*${KO_JOBS})*(?:\\s*[:：]\\s*|\\s+)|\\s+${KO_JOBS}(?:\\s*[/,·&]\\s*${KO_JOBS})*$`, "gu");
/** A line that says itself that it is a credit. */
const SAYS_CREDIT = /\bby\b|\barr\.|작사|작곡|편곡/i;
/** The names a chart gives its own parts. */
const SECTION = /^\[?\(?(intro|verse|pre-?\s?chorus|chorus|bridge|tag|outro|ending|interlude|instrumental|turnaround|refrain|vamp|coda|v|c|b|전주|간주|후렴|후주|절)\s*\d*\s*[a-d]?\)?\]?:?$/i;
/** How to play it, rather than who wrote it. */
const HOW_TO_PLAY = /^(original key|key|tempo|time|capo|bpm|ccli|(?:[\p{L} ]+ )?tuning)\b|^(largo|lento|adagio|andante|andantino|moderato|allegretto|allegro|vivace|presto)\b/iu;
// A line about the edition rather than about a person. A credit naming
// people does not end in "arrangement".
const NOT_A_NAME = /\b(arrangement|arranged|edition|version|transcription|transcribed|setting)\s*$/i;
// Anything that is plainly not a person: an address, a path, a file, a year.
const NOT_A_PERSON = /[/@\\]|https?:|\.(com|org|net|pdf|ly)\b|\d{4}/i;
// The longest a credit line is allowed to be. "Chris Tomlin, Ed Cash & Matt
// Gilder" is 35 characters; a sentence about where the file came from is
// longer, and sentences are what this is keeping out.
const NAME_MAX = 48;

/**
 * Whether a line is chord symbols and nothing else.
 *
 * A chord chart puts its first bar immediately under the title, in type
 * sized between the title and the footnotes — the same place and the same
 * size a composer's credit goes. Telling them apart by position or size is
 * not possible, so they are told apart by being read: the app already knows
 * what a chord looks like, because it transposes them.
 *
 * Every word has to be one. A line is a credit if any part of it is not a
 * chord, which keeps "Capo 2" and "D.C. al Fine" out of here as well, and
 * keeps a composer actually called "Bach" — not a chord — safe.
 */
function allChords(said) {
  const words = String(said ?? "").split(/[\s|,]+/).filter(Boolean);
  if (!words.length) return false;
  return words.every((w) => Boolean(parseChord(w.replace(/[()]/g, ""))));
}

/**
 * Whether a line reads as people rather than as prose.
 *
 * A name line is mostly words that do not start with a lower-case letter —
 * "George Frederic Handel", "J. S. Bach", "홍길동" — where a sentence is
 * mostly words that do: "generated by tools/make_fixture". Hangul and the
 * other uncased scripts pass this by construction, which is the point:
 * capitalisation is a Latin habit and a composer is not always English.
 */
function looksLikePeople(said) {
  if (said.length > NAME_MAX) return false;
  if (NOT_A_PERSON.test(said)) return false;
  const words = said.split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const upright = words.filter((w) => !/^\p{Ll}/u.test(w)).length;
  return upright / words.length >= 0.6;
}

/** The people in a line that lists several, or the line itself. */
function eachPerson(said) {
  return said.split(/\s*[,;&·]\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean);
}

/**
 * The people named at the top of a page, out of its credit lines.
 *
 * A score says who wrote it in fragments, because the engraver set them
 * right-aligned over two or three lines: "Music by" / "George Frederic
 * Handel," / "Chris Tomlin, Ed Cash & Matt Gilder". Pasting all of that into
 * a search is noise; dropping all of it loses the one word that tells two
 * Menuets apart.
 *
 * So: strip the label off each line, drop what is left if it is nothing or
 * if it is about the edition, and keep the rest in the order they were
 * printed.
 */
export function creditNames(lines) {
  const out = [];
  for (const line of lines ?? []) {
    const said = tidy(typeof line === "string" ? line : line?.text, CREDIT_MAX);
    if (!said) continue;
    if (NOT_A_NAME.test(said)) continue;
    if (SECTION.test(said) || HOW_TO_PLAY.test(said)) continue;
    let rest = tidy(said.replace(LABEL, "").replace(KO_LABEL, ""), CREDIT_MAX)
      // Between names, never inside one: "tools/make_fixture" is still a path.
      .replace(/\s+[/|]\s+/g, ", ")
      .replace(/[,;·&]+$/, "")
      .trim();
    if (!rest || allChords(rest)) continue;
    /**
     * Five writers on one line.
     *
     * "Brian Johnson, Chris Tomlin, Jason Ingram, Jenn Johnson and Phil
     * Wickham" is longer than a name may be, so all five went and the search
     * was the bare title — on nearly every modern worship chart. The first
     * two are plenty to find the song by. Every part has to read as a person,
     * which is what still keeps a long sentence with commas in it out.
     */
    if (rest.length > NAME_MAX) {
      const people = eachPerson(rest);
      if (people.length > 1 &&
          people.every((p) => p.split(/\s+/).length <= 4 && looksLikePeople(p))) {
        rest = people.slice(0, 2).join(", ");
      }
    }
    /**
     * A name said in the middle of a sentence.
     *
     * "(based on the recording by Hillsong Worship)" is how a worship chart
     * names the people who made it, and a great many of them name nobody
     * else at all — so reading that line as prose and dropping it leaves the
     * search as the bare title, which finds a thousand songs. The label
     * stripper only reaches a "by" at the start of a line.
     *
     * Taken only when what follows the final "by" reads as people on its
     * own, so a sentence about the edition still goes in the bin.
     */
    if (!looksLikePeople(rest) && /\bby\b/i.test(rest)) {
      const tail = tidy(rest.split(/\bby\b/i).pop() ?? "")
        .replace(/[)\].,;·&]+$/, "")
        .trim();
      if (tail && looksLikePeople(tail)) rest = tail;
    }
    if (!looksLikePeople(rest)) continue;
    if (out.includes(rest)) continue;
    out.push(rest);
  }
  return out;
}

/**
 * What to search for.
 *
 * The title and whoever is named with it, which is the search somebody would
 * type: "Joy to the World George Frederic Handel" finds the piece, where the
 * title alone finds a thousand carols. Capped, because a query carrying four
 * arrangers' names finds nothing at all.
 *
 * With no title from the page it falls back exactly as it used to.
 */
export function pickSearch({ printed, names, meta, file } = {}) {
  const head = tidy(printed);
  if (head) {
    let words = head;
    const low = head.toLowerCase();
    for (const name of names ?? []) {
      // The title is not its own credit. A page whose second line repeats
      // the title gave "Menuet in G Menuet in G", which finds nothing and
      // looks like the app stuttering.
      const n = name.toLowerCase();
      if (low.includes(n) || n.includes(low)) continue;
      let next = `${words} ${name}`;
      if (next.length > SEARCH_MAX) {
        // One person at least, however long the title is: a name is what
        // tells this song from the others called the same.
        if (words !== head) break;
        next = `${words} ${eachPerson(name)[0]}`;
      }
      words = next;
    }
    return { words, from: "page" };
  }
  for (const [from, words] of [["details", meta], ["file", file]]) {
    const clean = tidy(words);
    if (clean) return { words: clean, from };
  }
  return { words: "", from: "none" };
}
