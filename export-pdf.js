/**
 * Writing the markings back into the PDF itself.
 *
 * On screen the ink is an overlay and the moved chords are painted onto a
 * rasterised page, because both have to be instant and neither may touch the
 * stored file. A copy to hand to somebody else is the opposite problem: it
 * has to be an ordinary PDF that opens anywhere, with no Volti involved.
 *
 * So this is the one place the two are burned in. The original is never
 * modified — a new document is produced from its bytes — and the strokes stay
 * where they are, editable, because the export is a snapshot and not a move.
 */
import { PDFDocument, StandardFonts, rgb } from "./vendor/pdf-lib.js";
import { findMarks, movedText, backgroundAround } from "./chord-paint.js";
// transposeChord now reaches this file through movedText, which knows about
// the capo line as well as the chords.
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

/**
 * The page, drawn, so the patches behind moved chords can take its colour.
 *
 * A white rectangle is right on white paper and wrong on everything else, and
 * a scanned hymn sheet is not white. The sampling is the same ring the screen
 * uses, for the same reason: one pixel lands on the descender of a "g" often
 * enough to matter.
 */
async function pageCanvas(pdfPage, scale) {
  const viewport = pdfPage.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pdfPage.render({ canvasContext: ctx, viewport }).promise;
  return ctx;
}

const SAMPLE_SCALE = 1.5;

/**
 * Cover each printed chord and write the transposed one in its place.
 *
 * findChords already reports PDF coordinates — origin bottom left — so unlike
 * the screen version there is no flipping to do here. What there is instead
 * is a font: the screen can ask for the system sans, a PDF has to carry one,
 * and Helvetica is standard so it costs no bytes.
 */
async function burnChords(page, pdfPage, semitones, flats, font) {
  // The capo comes with them: a chart that says "Capo3 (G)" is two charts
  // at once, and moving one half of it is how a band ends up in two keys.
  const chords = findMarks(await pdfPage.getTextContent());
  if (!chords.length) return 0;

  const ctx = await pageCanvas(pdfPage, SAMPLE_SCALE);
  const H = page.getSize().height;
  let done = 0;

  for (const c of chords) {
    const moved = movedText(c, semitones, flats);
    if (!moved || moved === c.text) continue;

    const h = c.size;
    const pad = Math.max(2, h * 0.18);
    // Brackets and commas hang below the baseline; a patch that stops there
    // leaves their feet behind underneath the new chord.
    const below = Math.max(3, h * 0.32);
    const x = c.x - pad;
    const y = c.y - below;
    const w = c.w + pad * 2;
    const boxH = h + pad + below;

    const paper = backgroundAround(
      ctx,
      x * SAMPLE_SCALE,
      (H - (c.y + h + pad)) * SAMPLE_SCALE,
      w * SAMPLE_SCALE,
      boxH * SAMPLE_SCALE
    );
    page.drawRectangle({ x, y, width: w, height: boxH, color: colour(paper) });

    // Shrink only when the new symbol is wider than the old, so a C becoming
    // a C# does not run into the chord beside it.
    let size = h;
    const room = Math.max(c.w, h * 1.2) * 1.35;
    const wide = font.widthOfTextAtSize(moved, size);
    if (wide > room) size = size * (room / wide);
    page.drawText(moved, { x: c.x, y: c.y, size, font, color: rgb(0, 0, 0) });
    done++;
  }
  return done;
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
 * @param bytes       the original file, untouched
 * @param pdfDoc      the same file already open in pdf.js, for its text
 * @param marks       page number -> strokes, as the app stores them
 * @param transposeBy semitones, 0 to leave the chords alone
 * @param flats       whether the key it lands in is written with flats
 */
export async function burnIntoPdf(bytes, { pdfDoc, marks, transposeBy = 0, flats = false }) {
  const out = await PDFDocument.load(bytes);
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  const report = { pages: out.getPageCount(), strokes: 0, chords: 0 };

  for (let n = 1; n <= out.getPageCount(); n++) {
    const strokes = marks?.get(n) ?? [];
    if (!strokes.length && !transposeBy) continue;

    const page = out.getPage(n - 1);
    // Chords first, so the handwriting sits on top of its own patches.
    if (transposeBy && pdfDoc) {
      report.chords += await burnChords(page, await pdfDoc.getPage(n), transposeBy, flats, font);
    }
    burnStrokes(page, strokes);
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
