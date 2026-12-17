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
export const TOP_BAND = 0.42;

/** Two lines count as one title when their type is this close in size. A
 *  wrapped title is set in one size; a subtitle is set smaller. */
export const SAME_SIZE = 0.94;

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

function tidy(text) {
  const out = String(text ?? "")
    .replace(UNMAPPED, " ")
    .replace(/\s+/g, " ")
    .trim()
    // An engraver's centred title is sometimes set inside quotes or between
    // rules. Neither is part of the name.
    .replace(/^["'‘’“”\s\-–—*]+/, "")
    .replace(/["'‘’“”\s\-–—*]+$/, "")
    .trim();
  return out.length > TITLE_MAX ? "" : out;
}

/** Could this line be a title at all, before anything is measured about it. */
function worthIt(text) {
  const raw = String(text ?? "");
  // Mostly glyphs with a letter or two caught up in them is still music. The
  // stripping below would clean it down to those letters and let them stand as
  // a title, which is a worse answer than none.
  const glyphs = (raw.match(UNMAPPED) ?? []).length;
  if (glyphs && glyphs * 3 >= [...raw].length) return false;

  const clean = tidy(text);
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

  // Then by type size within the baseline, because a great many scores set
  // the title at the left and the composer at the right of the *same* line.
  // Grouped by position alone that reads as one line called
  // "Menuet in G J. S. Bach", which is neither the title nor a search
  // anybody wants. Different sizes on one baseline are different things.
  const grouped = [];
  for (const band of bands) {
    const sizes = [];
    for (const run of [...band.parts].sort((a, b) => b.size - a.size)) {
      const slot = sizes.find((s) => run.size >= s.size * SAME_SIZE);
      if (slot) slot.parts.push(run);
      else sizes.push({ top: band.top, size: run.size, parts: [run] });
    }
    for (const slot of sizes) grouped.push(slot);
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
  const none = (why) => ({ title: null, credit: null, why, others: [] });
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
      // A title that wrapped sits on the next line down. Anything further is
      // a different thing that happens to be set in the same size.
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
    if (words && words.toLowerCase() !== title.toLowerCase()) {
      credit = words;
      break;
    }
  }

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

  return { title, credit, size: picked[0].size, top: picked[0].top, why: "", others };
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
export function pickSearch({ printed, meta, file } = {}) {
  for (const [from, words] of [["page", printed], ["details", meta], ["file", file]]) {
    const clean = tidy(words);
    if (clean) return { words: clean, from };
  }
  return { words: "", from: "none" };
}
