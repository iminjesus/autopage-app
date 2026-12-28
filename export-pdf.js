/**
 * Writing the markings back into the PDF itself.
 *
 * On screen the ink is an overlay, because it has to be instant and must
 * not touch the stored file. A copy to hand to somebody else is the
 * opposite problem: it has to be an ordinary PDF that opens anywhere, with
 * no Volti involved.
 *
 * So this is the one place the writing is burned in. The original is never
 * modified — a new document is produced from its bytes — and the strokes stay
 * where they are, editable, because the export is a snapshot and not a move.
 *
 * Only the writing. This used to burn the moved chord symbols in as well,
 * and the key is not exported at all now: what a change of key moves is the
 * notes, and that happens in Volti and nowhere else.
 */
import { PDFDocument, rgb } from "./vendor/pdf-lib.js";
import { stamp } from "./dates.js";

/**
 * A CSS colour, in the three forms this app produces, as pdf-lib wants it.
 *
 * The strokes are "#rrggbb" and the sampled paper comes back as "rgb(r,g,b)"
 * or "#fff". Reading only the first of those is how every chord patch came
 * out solid black: the parse failed and the fallback was black, which on a
 * patch is the worst answer available. White is the right fallback here —
 * wrong white is invisible on paper, wrong black is a hole in the music.
 */
function colour(css, fallback = rgb(1, 1, 1)) {
  const text = String(css ?? "").trim();

  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(text);
  if (short) {
    const f = (h) => parseInt(h + h, 16) / 255;
    return rgb(f(short[1]), f(short[2]), f(short[3]));
  }

  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text);
  if (long) {
    const f = (h) => parseInt(h, 16) / 255;
    return rgb(f(long[1]), f(long[2]), f(long[3]));
  }

  const fn = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(text);
  if (fn) {
    const f = (n) => Math.min(255, Number(n)) / 255;
    return rgb(f(fn[1]), f(fn[2]), f(fn[3]));
  }

  return fallback;
}


/** The alpha a highlighter band is drawn at, on screen and here. */
const HILITE_ALPHA = 0.38;

/**
 * A see-through band, as one path.
 *
 * Not a line per segment, which is how the pen is drawn: each segment's round
 * cap would lay its alpha over the last one's and the band would come out
 * darker down the middle than at its ends. One path composites once.
 *
 * drawSvgPath puts the path's origin at {x, y} with y running *down* from
 * there, which is why this one is given the page's top-left and the points in
 * page coordinates with y measured from the top.
 */
function burnBand(page, s, W, H) {
  const p = s.p;
  const d = [`M ${p[0] * W} ${p[1] * H}`];
  if (p.length === 2) d.push(`L ${p[0] * W + 0.01} ${p[1] * H}`);
  else for (let i = 2; i < p.length; i += 2) d.push(`L ${p[i] * W} ${p[i + 1] * H}`);
  page.drawSvgPath(d.join(" "), {
    x: 0,
    y: H,
    borderColor: colour(s.c, rgb(1, 0.83, 0)),
    borderWidth: Math.max(0.5, (s.w ?? 0.022) * W),
    borderOpacity: HILITE_ALPHA,
    borderLineCap: 1,
  });
}

/** The handwriting, on top of everything, because that is where it was. */
function burnStrokes(page, strokes) {
  const { width: W, height: H } = page.getSize();
  // Highlighter under pen, the way it goes on paper and the way the screen
  // draws it. Burning them in the order they were made would put a band over
  // the note somebody circled.
  const order = [...strokes.filter((s) => s.h), ...strokes.filter((s) => !s.h)];
  for (const s of order) {
    const p = s.p ?? [];
    if (p.length < 2) continue;
    if (s.h) {
      burnBand(page, s, W, H);
      continue;
    }
    const thickness = Math.max(0.5, (s.w ?? 0.0032) * W);
    const colr = colour(s.c, rgb(0, 0, 0)); // unreadable ink is still ink
    // A tap is a dot: a zero-length line with a round cap.
    const pts = [];
    for (let i = 0; i < p.length; i += 2) {
      pts.push({ x: p[i] * W, y: H - p[i + 1] * H });
    }
    if (pts.length === 1) pts.push({ x: pts[0].x + 0.01, y: pts[0].y });
    for (let i = 1; i < pts.length; i++) {
      page.drawLine({
        start: pts[i - 1], end: pts[i], thickness, color: colr, lineCap: 1,
      });
    }
  }
}

/**
 * A new PDF with the markings in it.
 *
 * @param bytes  the original file, untouched
 * @param marks  page number -> strokes, as the app stores them
 */
export async function burnIntoPdf(bytes, { marks }) {
  const out = await PDFDocument.load(bytes);
  const report = { pages: out.getPageCount(), strokes: 0 };

  for (let n = 1; n <= out.getPageCount(); n++) {
    const strokes = marks?.get(n) ?? [];
    if (!strokes.length) continue;

    burnStrokes(out.getPage(n - 1), strokes);
    report.strokes += strokes.length;
  }

  // A plain cross-reference table, not a stream.
  //
  // pdf-lib defaults to object streams and an /XRef stream, which is PDF 1.5
  // and up and produces a file with no `xref` table and no `trailer` at all.
  // pdf.js reads it happily, which is exactly why this got out: the suite
  // checked the bytes by parsing them with the same tolerant reader the app
  // uses. Plenty of ordinary viewers — the one on the phone this was reported
  // from among them — refuse it as corrupted or damaged.
  //
  // The copy exists to be handed to somebody else, so it is written the old
  // way that everything can open. It costs some size and nothing else.
  return { bytes: await out.save({ useObjectStreams: false }), report };
}

/**
 * "Hark the Herald.pdf" -> "Hark the Herald marked.pdf"
 *
 * Plain characters only. The name travels through a share sheet into
 * whatever app the player picks, and on Android that means a content
 * provider and a filesystem that are not all equally forgiving —
 * parentheses and punctuation are a known way to end up with a file that
 * arrives empty. Letters, digits, spaces, hyphens, underscores and the one
 * dot before the extension are what everything handles.
 */
export function markedName(name, at = Date.now()) {
  const base = (name ?? "score")
    .replace(/\.pdf$/i, "")
    .replace(/[^\p{L}\p{N} _-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  // The piece, then the day. A teacher keeping a folder per student wants
  // the file to say what it is without being opened, and wants two of them
  // from different weeks to sort next to each other under the same song.
  return `${base || "score"} ${stamp(at)} marked.pdf`;
}
