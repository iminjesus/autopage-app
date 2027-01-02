/**
 * Reading a chord symbol off a photograph of a chart.
 *
 * A PDF exported from notation software says what its chord symbols are:
 * each carries a font and a string, and transposing them is a matter of
 * reading "Em7" and writing "F#m7". A photograph says nothing. The symbol
 * is ink, the same as the notes are ink, and a worship team reading a
 * photographed chart reads the chords and almost nothing else — so a page
 * whose notes have moved and whose chords have not is worse than a page
 * that never moved at all. It disagrees with itself.
 *
 * Only the root has to be read. "Em7", "sus4", "/G#" and the rest are
 * carried along unchanged by a transposition: what turns Em7 into F#m7 is
 * the E, and the m7 is the same ink in both. So this reads one letter —
 * the leftmost thing that joins up inside the symbol — and, if there is
 * one, the sharp or flat standing against it.
 *
 * It reads by comparison, not by description. Describing the difference
 * between an E and a B in rules that survive a blurred twelve-pixel letter
 * is a losing game; drawing both and asking which the ink is more like is
 * not. The letters are drawn in several faces, because the page's face is
 * not known and the shapes that matter — where an A is open and a B is
 * closed — are common to all of them.
 *
 * It reads the grey, not the black. The scan is thresholded before the
 * staves are found, which is right for noteheads and wrong here: the gaps
 * between an E's three arms are a pixel wide on a page built from a small
 * picture, and once they have been decided one way or the other the E is a
 * solid block and reads as a B. Given the grey, the same page reads every
 * one of its ten chord symbols correctly.
 */

/** How fine the comparison is. Twenty by twenty survives any blur that
 * leaves a letter legible, and is small enough that the drawn letter and
 * the photographed one need not agree about their edges. */
const GRID = 20;

/** The faces to draw in. Their disagreements are smaller than the
 * difference between any two letters, which is the whole point. */
const FACES = ["bold {}px serif", "{}px serif", "bold {}px sans-serif", "{}px sans-serif"];

/** The letters a chord can be rooted on, and what can stand against one. */
const LETTERS = "ABCDEFG";
const MARKS = ["#", "b"];
/**
 * And the two together, as one shape.
 *
 * A sharp set against a small letter runs into it: the G# under the slash
 * of an E/G# comes through as a single blob seventy pixels wide where a
 * letter is twenty-five, and there is no white between them to cut on.
 * Drawing "G#" and asking whether the blob is that shape needs no cut.
 */
const PAIRS = [...LETTERS].flatMap((ch) => MARKS.map((m) => ch + m));
/** And the one letter after a root that changes what key the page is in. */
const MINOR = "m";
/**
 * What a chord symbol carries after its root.
 *
 * Matched whole rather than letter by letter. A sus4 on a chart is set
 * small and raised and its letters run into one another, so asking which
 * letter each blob is asks a question the picture cannot answer; asking
 * whether the whole of it has the shape of "sus4" asks one it can.
 *
 * The list is what a worship chart actually carries. This is not a
 * figured-bass reader, and a symbol whose tail is not on the list is
 * left off the page rather than guessed at.
 */
const TAILS = ["7", "9", "11", "13", "6", "2", "4", "sus", "sus2", "sus4",
  "maj7", "maj9", "add9", "dim", "aug", "m7", "m9", "m6", "7sus4"];

/**
 * And how a chart actually sets them, which is not in a line.
 *
 * A Bm7 on the hymn the worship team sent is a full-size B, a small m on
 * the baseline, and a small 7 stacked directly above the m. An Esus4 is
 * an E with "sus" below and "4" above it. That is how chord symbols have
 * been set since before anybody typed one, and it is nothing like the
 * "m7" and "sus4" this was drawing in a line to compare against: one is
 * about as wide as it is tall, the other three times as wide. No
 * threshold saves a match against the wrong shape.
 *
 * So each of these is drawn both ways. A page that sets them in a line —
 * the engraved chart under fixtures does — matches the line; a page that
 * stacks them matches the stack. They carry the same name either way.
 */
/**
 * What a chord symbol says after its root, in the two pieces a chart
 * sets it in: the quality on the line the letters stand on, and the
 * figure raised off it.
 */
const QUALITIES = ["m", "sus", "maj", "add", "dim", "aug"];
const FIGURES = ["7", "9", "6", "4", "2", "11", "13"];

const STACKED = new Map([
  ["m7", ["m", "7"]], ["m9", ["m", "9"]], ["m6", ["m", "6"]],
  ["sus4", ["sus", "4"]], ["sus2", ["sus", "2"]],
  ["maj7", ["maj", "7"]], ["maj9", ["maj", "9"]],
  ["add9", ["add", "9"]], ["7sus4", ["sus", "7"]],
]);

/** A box of ink, squashed to the grid. Where the ink is, not how much. */
function squash(on, x0, x1, y0, y1) {
  const out = new Uint8Array(GRID * GRID);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw < 1 || bh < 1) return out;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!on(x, y)) continue;
      const r = Math.min(GRID - 1, Math.floor((y - y0) * GRID / bh));
      const k = Math.min(GRID - 1, Math.floor((x - x0) * GRID / bw));
      out[r * GRID + k] = 1;
    }
  }
  return out;
}

/** How alike two squashed shapes are: what they share over what they cover
 * between them. Ink the drawn letter has and the photographed one lacks
 * counts against, which is what tells a B from an E. */
function alike(a, b) {
  let both = 0, either = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] & b[i]) both++;
    if (a[i] | b[i]) either++;
  }
  return either ? both / either : 0;
}

/**
 * The letters and marks, drawn and squashed ready to compare against.
 *
 * Built once for a page. `canvas` is anything with a 2d context that can
 * draw text — the page's own offscreen canvas does.
 */
let kept = null;
/** Built once: they are the same shapes whoever asks for them. */
export function chordShapes(canvas) {
  if (kept) return kept;
  return (kept = buildShapes(canvas));
}

function buildShapes(canvas) {
  // Wide enough for the longest of them. A single letter fits in two
  // hundred; "7sus4" at this size runs to better than five, and drawing
  // it on a canvas two hundred across cut it off at the "7su" — which is
  // why every tail of more than one character came back a stranger.
  const W = 900, H = 260, SIZE = 140, BASE = 190;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const shapes = [];
  for (const face of FACES) {
    for (const ch of [...LETTERS, ...MARKS, ...PAIRS, MINOR, ...TAILS,
      ...QUALITIES]) {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#000";
      g.font = face.replace("{}", String(SIZE));
      g.textBaseline = "alphabetic";
      g.fillText(ch, 20, BASE);
      const d = g.getImageData(0, 0, W, H).data;
      const on = (x, y) => d[(y * W + x) * 4] < 128;
      let x0 = W, x1 = -1, y0 = H, y1 = -1;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (!on(x, y)) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (x1 < 0) continue;
      shapes.push({ ch, pix: squash(on, x0, x1, y0, y1),
        aspect: (x1 - x0 + 1) / (y1 - y0 + 1) });
    }
    // And the same tails again, raised the way a chart sets them: the
    // quality on the baseline and the figure lifted off the end of it.
    // Where it sits along that end differs from chart to chart — the 7 of
    // a Bm7 stands just clear of the m, the 4 of an Esus4 sits over the
    // last s — so both are drawn and the nearer one wins.
    for (const [ch, [under, over]] of STACKED) {
    for (const [along, up] of [[0.78, 0.40], [1, 0.46], [0.5, 0.52]]) {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#000";
      g.font = face.replace("{}", String(SIZE));
      g.textBaseline = "alphabetic";
      g.fillText(under, 20, BASE);
      g.fillText(over, 20 + g.measureText(under).width * along, BASE - SIZE * up);
      const d = g.getImageData(0, 0, W, H).data;
      const on = (x, y) => d[(y * W + x) * 4] < 128;
      let x0 = W; let x1 = -1; let y0 = H; let y1 = -1;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (!on(x, y)) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (x1 < 0) continue;
      shapes.push({ ch, pix: squash(on, x0, x1, y0, y1),
        aspect: (x1 - x0 + 1) / (y1 - y0 + 1) });
    }
    }
  }
  return shapes;
}

/**
 * The separate things inside a box, by what joins up, left to right.
 *
 * Columns of white are not enough to tell a symbol's parts apart: "E/G#"
 * sets its slash hard against the E, and the two together close on the
 * right and read as a B.
 */
function parts(on, bx0, bx1, by0, by1, least) {
  const W = bx1 - bx0 + 1, H = by1 - by0 + 1;
  if (W < 1 || H < 1) return [];
  const seen = new Uint8Array(W * H);
  const found = [];
  const stack = [];
  for (let col = 0; col < W; col++) {
    for (let row = 0; row < H; row++) {
      const k = row * W + col;
      if (seen[k] || !on(bx0 + col, by0 + row)) continue;
      seen[k] = 1;
      stack.length = 0;
      stack.push(k);
      let x0 = col, x1 = col, y0 = row, y1 = row, n = 0;
      while (stack.length) {
        const q = stack.pop();
        const qr = (q / W) | 0, qc = q % W;
        n++;
        if (qc < x0) x0 = qc;
        if (qc > x1) x1 = qc;
        if (qr < y0) y0 = qr;
        if (qr > y1) y1 = qr;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = qr + dr, nc = qc + dc;
            if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue;
            const nk = nr * W + nc;
            if (seen[nk] || !on(bx0 + nc, by0 + nr)) continue;
            seen[nk] = 1;
            stack.push(nk);
          }
        }
      }
      if (n >= least) {
        found.push({ x0: bx0 + x0, x1: bx0 + x1, y0: by0 + y0, y1: by0 + y1, n });
      }
    }
  }
  return found.sort((a, b) => a.x0 - b.x0);
}

/**
 * What a chord symbol is rooted on.
 *
 * `grey` is the page as it was drawn, before the scan decided what was ink:
 * see above. `box` is a word from the scan, in points. Returns the letter,
 * any sharp or flat against it, where each stands in page points, and how
 * sure the reading is — second place subtracted from first, because a
 * letter that is nearly as like a B as an E has not been read.
 */
export function readChord(grey, w, h, scale, box, shapes) {
  // Kept before anything shadows it: the word this is reading, which
  // carries the box of any figure raised off it.
  const word = box;
  const bx0 = Math.max(0, Math.round(box.x * scale));
  const bx1 = Math.min(w - 1, Math.round((box.x + box.w) * scale));
  const by0 = Math.max(0, Math.round(box.ty * scale));
  const by1 = Math.min(h - 1, Math.round((box.ty + box.h) * scale));
  if (bx1 - bx0 < 3 || by1 - by0 < 5) return null;

  // What counts as ink here is this symbol's own business. A chord symbol
  // on a page built from a small picture is grey throughout, and a
  // threshold set for the page as a whole either fills its letters in or
  // loses them.
  const vals = [];
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) vals.push(grey[(y * w + x) * 4]);
  }
  vals.sort((a, b) => a - b);
  const dark = vals[Math.floor(vals.length * 0.05)];
  const paper = vals[Math.floor(vals.length * 0.9)];
  if (paper - dark < 30) return null;
  const cut = (dark + paper) / 2;
  const on = (x, y) => grey[(y * w + x) * 4] < cut;

  const least = Math.max(4, Math.round((by1 - by0) * 0.15));
  const got = parts(on, bx0, bx1, by0, by1, least);
  if (!got.length) return null;

  /**
   * Which of a set of shapes a box of ink looks most like.
   *
   * With `byShape`, how wide the ink is against how tall counts too.
   * Squashing a box to a twenty by twenty grid throws its proportions
   * away, which is no loss between one letter and another — they are all
   * about as wide as each other — but is ruinous between a "sus2", which
   * is four times as wide as it is tall, and a "6", which is not: the
   * engraved chart below fixtures had a Csus2 read as a G6 and was sure
   * of it. Weighing the two proportions against each other costs a close
   * match nothing and costs that one everything.
   */
  // `skip` blanks out a patch of the box before it is looked at: where a
  // chart raises a figure over the quality it belongs to, the two share
  // columns and rows both, and the only way to see one of them is to
  // hide the other.
  const rank = (part, among, byShape = false, skip = null) => {
    const see = skip ? (x, y) => on(x, y) && !skip(x, y) : on;
    const pix = squash(see, part.x0, part.x1, part.y0, part.y1);
    const ar = (part.x1 - part.x0 + 1) / Math.max(1, part.y1 - part.y0 + 1);
    let best = null, next = 0;
    for (const sh of shapes) {
      if (!among.includes(sh.ch)) continue;
      let s = alike(pix, sh.pix);
      if (byShape) s *= Math.min(ar, sh.aspect) / Math.max(ar, sh.aspect);
      if (!best || s > best.s) {
        if (best && best.ch !== sh.ch) next = Math.max(next, best.s);
        best = { ch: sh.ch, s };
      } else if (sh.ch !== best.ch && s > next) next = s;
    }
    return best && { ch: best.ch, sure: best.s - next, like: best.s };
  };

  const root = rank(got[0], LETTERS);
  if (!root) return null;

  /**
   * And how much the whole of it looks like a tail instead.
   *
   * Every root is a capital between A and G, so ranking a piece against
   * those alone always names one: a "maj7" standing on its own comes
   * back a confident C, because C is the letter it is least unlike. Ask
   * the same piece how much it looks like a seventh or a maj7 and the
   * answer settles it — a root beats the tails, and a tail beats the
   * roots. Without this the Cmaj7 on the engraved chart is read as two
   * symbols and a plain C goes over the bar.
   */
  const asTail = rank({ x0: bx0, x1: bx1, y0: by0, y1: by1 }, TAILS, true)?.like ?? 0;

  // A sharp or a flat, if one stands against the letter: the next thing
  // along, no further off than a letter's own width and no taller.
  let mark = null;
  let markSure = 0;
  const wide = got[0].x1 - got[0].x0 + 1;
  const tall = got[0].y1 - got[0].y0 + 1;
  const after = got[1];
  if (after && after.x0 - got[0].x1 < wide * 0.8
    && after.x1 - after.x0 + 1 < wide * 0.9
    && after.y1 - after.y0 + 1 < tall * 1.2) {
    const m = rank(after, MARKS);
    if (m && m.like > 0.5) { mark = m.ch; markSure = m.sure; }
  }

  /**
   * And the bass under the slash.
   *
   * An E/G# moved up a tone is F#/A#. Moving the root and leaving the
   * bass gives F#/G#, which is a chord somebody could have meant — and
   * that is what makes it worse than leaving the whole symbol alone. A
   * page plainly in the old key can be read around; a page that looks
   * moved and is wrong in one place cannot.
   *
   * The slash is the narrow thing standing after the root — no letter is
   * half as wide as it is tall, and a slash is. Everything after it is
   * the bass, taken as one shape however many pieces it came in: on a
   * small picture a G and the sharp beside it touch, and asking whether
   * the whole of it is the shape of "G#" needs no cut between them.
   *
   * It is the last thing in a chord symbol, always, so nothing has to be
   * carried along behind it.
   */
  let bass = null;
  /**
   * Which it finds by the lean, not by the width.
   *
   * A slash set small and blurred is as wide as a letter beside it — the
   * one on the hymn this was found on measures twenty by thirty-six where
   * the E of the bass measures twenty by forty — so width tells them
   * apart not at all. What a slash has and no letter has is a lean: its
   * ink sits to the right at the top and to the left at the bottom, by
   * most of its own width. A B, an E, a G are all upright.
   */
  const leanIn = (o, from, to) => {
    const high = o.y1 - o.y0 + 1;
    const wide2 = o.x1 - o.x0 + 1;
    const left = o.x0 + Math.floor(wide2 * from), right = o.x0 + Math.ceil(wide2 * to);
    const band = (a, b2) => {
      let sum = 0, n = 0;
      for (let y = o.y0 + Math.floor(high * a); y < o.y0 + Math.ceil(high * b2); y++) {
        for (let x = left; x < right; x++) if (on(x, y)) { sum += x; n++; }
      }
      return n ? (sum / n - left) / Math.max(1, right - left) : null;
    };
    const up = band(0, 0.34), down = band(0.66, 1);
    return up == null || down == null ? 0 : up - down;
  };
  /**
   * The slash is not always its own piece.
   *
   * Set small and blurred it runs into the letter after it, and a lean
   * measured across the two together is a lean halved — the slash of a
   * D/E comes out upright that way and the bass is never looked for. So
   * the front of each piece is asked as well as the whole of it.
   *
   * The two mistakes are not the same size: saying there is a slash where
   * there is none leaves a symbol standing as printed and says so, and
   * saying there is none where there is one writes F#/G# and says
   * nothing. But the first is not free either — asked too loosely the E
   * of an Em on the chart under fixtures/photo-of-lead-sheet.pdf came out
   * a slash chord and was left in the old key — so the measure that
   * stands is the one that reads that chart whole.
   */
  const leanOf = (o) => Math.max(leanIn(o, 0, 1), leanIn(o, 0, 0.45));
  /**
   * And it is not always one piece either.
   *
   * Blurred further the slash thins in the middle and comes apart: at one
   * remove it measures nine by twenty-four, at the next it is two specks
   * three wide, one above the other and the upper one to the right. Asked
   * singly neither speck leans — there is nothing in three pixels to
   * lean. Asked together they plainly do.
   *
   * So the question is put to everything standing between the root and
   * the last piece of the symbol, which in a slash chord is the bass.
   * What is between them in an Em7 is the m, and an m is upright however
   * it comes apart.
   */
  const between = got.length >= 3
    ? {
      x0: Math.min(...got.slice(1, -1).map((o) => o.x0)),
      x1: Math.max(...got.slice(1, -1).map((o) => o.x1)),
      y0: Math.min(...got.slice(1, -1).map((o) => o.y0)),
      y1: Math.max(...got.slice(1, -1).map((o) => o.y1)),
    }
    : null;
  /**
   * And a slash comes down to the floor the root stands on.
   *
   * A chart stacks the figure of a seventh above the quality — the 7 of
   * a Bm7 sits over its m — and a 7 is a lean stroke taller than a third
   * of the symbol, which is every word this had for a slash. So every
   * Bm7 on the hymn the worship team sent was read as a slash chord
   * whose bass would not come out, and thrown away whole for it.
   *
   * The stroke of a slash starts under the root's baseline and finishes
   * over its head. A raised figure never reaches the floor, so the floor
   * is what is asked about.
   */
  const floor = got[0].y1 - tall * 0.2;
  let cut2 = got.findIndex((o, k) => k > 0
    && leanOf(o) > 0.25
    && o.y1 >= floor
    && o.y1 - o.y0 + 1 > tall * 0.35);
  // Asked of a region rather than a stroke this is the weaker question —
  // an upright m broken in two can lean a little by where its pieces fall
  // — so it is asked more strictly. At the looser measure the E of an Em
  // on the chart under fixtures/photo-of-lead-sheet.pdf was taken for a
  // slash chord and left standing.
  if (cut2 < 0 && between && leanOf(between) > 0.3
    && between.y1 >= floor
    && between.y1 - between.y0 + 1 > tall * 0.35) cut2 = got.length - 2;
  if (cut2 > 0 && cut2 < got.length - 1) {
    const rest = got.slice(cut2 + 1);
    const box = {
      x0: Math.min(...rest.map((o) => o.x0)), x1: Math.max(...rest.map((o) => o.x1)),
      y0: Math.min(...rest.map((o) => o.y0)), y1: Math.max(...rest.map((o) => o.y1)),
    };
    const got2 = rank(box, [...LETTERS, ...PAIRS]);
    if (got2 && got2.like > 0.45) {
      bass = { text: got2.ch, like: got2.like, sure: got2.sure,
        at: { x: box.x0 / scale, y: box.y0 / scale,
          w: (box.x1 - box.x0 + 1) / scale, h: (box.y1 - box.y0 + 1) / scale } };
    }
  }

  /**
   * And whether it is minor, which is the one thing after the root that
   * changes what key the page is in.
   *
   * Only an m standing straight after the root, with at most one thing
   * after it: that is an m or an m7. The m of a maj7 has a whole word
   * behind it, and calling a page in A major a page in A minor would
   * take three sharps off it.
   */
  // Counted from after the root and after its sharp or flat, which has a
  // box of its own: a B flat minor's m is the third thing along.
  /**
   * And everything between the root and the slash, read as one thing.
   *
   * The m and the 7 of a Bm7 are not side by side. A chart sets the m on
   * the baseline and stacks the 7 directly over it, so the two arrive as
   * a single blob of ink — they share every column they stand in. Asking
   * that blob "are you an m?" got a confident yes, the m was taken as
   * the whole of it, and the 7 was never looked for: every Bm7 on the
   * hymn the worship team sent came back a plain Bm.
   *
   * So the blob is asked what it is against the minor m and every tail
   * at once, each of those drawn both in a line and stacked. A lone m
   * beats them as an m. An m with a 7 over it beats them as an m7.
   */
  const from = mark ? 2 : 1;
  const end = cut2 > 0 ? cut2 : got.length;
  const rest = got.slice(from, end);
  let minor = false;
  let tail = null;
  let tailLike = 0;
  let tailSure = 0;
  if (rest.length) {
    const box = {
      x0: Math.min(...rest.map((o) => o.x0)), x1: Math.max(...rest.map((o) => o.x1)),
      y0: Math.min(...rest.map((o) => o.y0)), y1: Math.max(...rest.map((o) => o.y1)),
    };
    /**
     * And where the page raised a figure, the two are read one at a time.
     *
     * A chart sets the 7 of a Bm7 small and lifted off the m, and the 4
     * of an Esus4 over the last s. Read as one shape the pair has to be
     * matched against a drawing of both together, and how far along and
     * how high a chart lifts its figures is the chart's own business: the
     * hymn the worship team sent came back a third of a point short of
     * anything, which is no reading at all.
     *
     * Which ink was raised is not guessed at here. It was worked out
     * where the words were gathered, by the figure standing on no line
     * anybody else stood on, and the box it came in is handed along. So
     * the figure is read against the figures, what is left below it
     * against the qualities, and each is the single small shape this is
     * already good at rather than a composite nobody has seen.
     */
    // Whether the root's piece has something else inside it, and the
    // best any cut through it made of that something. Both are asked
    // about wherever a bare figure is about to be written down: a figure
    // does not go on its own beside a quality nobody read. The hymn's
    // Bm7 read as a B with a 7 over it and went down as B7 — a chord
    // nobody played — because only one of the two ways to a bare figure
    // was asking.
    let crowded = false;
    let glimpse = 0;
    const lift = word.raised && word.raised.x + word.raised.w > bx0 / scale
      ? { x0: Math.round(word.raised.x * scale),
          x1: Math.round((word.raised.x + word.raised.w) * scale) - 1,
          y0: Math.round(word.raised.ty * scale),
          y1: Math.round((word.raised.ty + word.raised.h) * scale) - 1 }
      : null;
    if (lift) {
      const fig = rank(lift, FIGURES, true);
      /**
       * And what is left when the figure is taken away is the quality.
       *
       * Taken away two ways, because a figure does not stand clear of
       * what it is raised off: the 7 of a Bm7 comes down past the top of
       * its m, and the 4 of an Esus4 sits over the last s rather than
       * after it. Cutting by rows leaves half an m; cutting by columns
       * leaves "su". Both are tried and the better answer taken.
       */
      const inFig = (x, y) => x >= lift.x0 && x <= lift.x1
        && y >= lift.y0 && y <= lift.y1;
      let qx0 = box.x1; let qx1 = box.x0; let qy0 = box.y1; let qy1 = box.y0;
      let aside = 0;
      for (let y = box.y0; y <= box.y1; y++) {
        for (let x = box.x0; x <= box.x1; x++) {
          if (!on(x, y) || inFig(x, y)) continue;
          aside++;
          if (x < qx0) qx0 = x;
          if (x > qx1) qx1 = x;
          if (y < qy0) qy0 = y;
          if (y > qy1) qy1 = y;
        }
      }
      const qual = qx1 - qx0 > 2 && qy1 - qy0 > 2
        ? rank({ x0: qx0, x1: qx1, y0: qy0, y1: qy1 }, QUALITIES, true, inFig)
        : null;
      /**
       * And a figure on its own is only written where there is nothing
       * under it.
       *
       * A D7 is a D and a raised 7 and nothing else. A Bm7 has an m as
       * well, and if the m does not come out, writing the 7 alone puts a
       * B7 over a bar the page marks Bm7 — a chord nobody played, which
       * is the one thing this is not allowed to do. So ink standing
       * beside the figure that nobody read leaves the whole tail unread,
       * and the symbol is left off the page with it.
       */
      let mark7 = 0;
      for (let y = lift.y0; y <= lift.y1; y++) {
        for (let x = lift.x0; x <= lift.x1; x++) if (on(x, y)) mark7++;
      }
      /**
       * And a quality welded to the root is looked for inside it.
       *
       * At six pixels to a stave space the m of a Bm7 does not stand
       * clear of its B: the two share a column of ink and arrive as one
       * piece, which ranks a confident B and says nothing about the m.
       * With the 7 back where it belongs the page is plainly saying
       * something-seventh, and writing B7 over a bar marked Bm7 is a
       * chord nobody played.
       *
       * So where the figure has nothing beside it, the root's own piece
       * is cut at each column in turn and the two halves read — the left
       * against the letters, which must still come back the letter
       * already read, and the right against the qualities. The cut that
       * reads best on both sides is where the letter ends.
       */
      // Trimmed to its own ink before it is read. A quality cut out of
      // the piece its root is in keeps the root's full height, and an m
      // squashed into the bottom third of a box is not an m-shaped box:
      // the m of the hymn's Bm7 ranked an m at a sixth, where trimmed it
      // ranks one outright.
      const snug = (r) => {
        let x0 = r.x1; let x1 = r.x0; let y0 = r.y1; let y1 = r.y0;
        for (let y = r.y0; y <= r.y1; y++) {
          for (let x = r.x0; x <= r.x1; x++) {
            if (!on(x, y)) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
        return x1 - x0 > 1 && y1 - y0 > 1 ? { x0, x1, y0, y1 } : null;
      };
      /**
       * And a root too wide to be one letter has company.
       *
       * A D7 is a D and a raised 7 and nothing else, and writing the 7
       * on its own is right. A Bm7 at six pixels to a stave space has an
       * m welded to its B — one piece of ink, which ranks a confident B
       * and says nothing of the m. Writing the 7 on its own there puts a
       * B7 over a bar the page marks Bm7, which is a chord nobody
       * played.
       *
       * A letter is taller than it is wide. Whatever the page's hand,
       * the piece the root came in is no wider than the letter it was
       * read as, unless there is something else inside it. Where there
       * is, and it could not be read, nothing is written.
       */
      const fat = Math.max(...shapes.filter((sh) => sh.ch === root.ch)
        .map((sh) => sh.aspect), 0);
      crowded = got.length > 0 && fat > 0
        && (got[0].x1 - got[0].x0 + 1) / Math.max(1, got[0].y1 - got[0].y0 + 1)
          > fat * 1.15;
      let hidden = null;
      if (aside <= mark7 * 0.15 && got.length) {
        const one = got[0];
        const wide = one.x1 - one.x0 + 1;
        for (let c = one.x0 + Math.round(wide * 0.35); c < one.x1 - 2; c++) {
          const left = snug({ x0: one.x0, x1: c, y0: one.y0, y1: one.y1 });
          const right = snug({ x0: c + 1, x1: one.x1, y0: one.y0, y1: one.y1 });
          if (!left || !right) continue;
          const head = rank(left, LETTERS);
          if (!head || head.ch !== root.ch || head.like < root.like * 0.9) continue;
          const tailOf = rank(right, QUALITIES, true);
          if (tailOf && tailOf.like > glimpse) glimpse = tailOf.like;
          if (!tailOf || tailOf.like <= 0.5 || tailOf.sure < 0.05) continue;
          const worth = head.like * tailOf.like;
          if (!hidden || worth > hidden.worth) hidden = { ch: tailOf.ch, worth };
        }
      }
      if (fig && fig.like > 0.5 && fig.sure >= 0.05) {
        tailLike = fig.like;
        tailSure = fig.sure;
        if (hidden) {
          minor = hidden.ch === "m";
          tail = minor ? fig.ch : hidden.ch + fig.ch;
        } else if (qual && qual.like > 0.5 && qual.sure >= 0.05) {
          minor = qual.ch === "m";
          tail = minor ? fig.ch : qual.ch + fig.ch;
        } else if (aside <= mark7 * 0.15 && !crowded && glimpse <= 0.35) {
          tail = fig.ch;
        }
      }
    }
    const got4 = tail || minor ? null : rank(box, [MINOR, ...TAILS], true);
    if (got4) {
      tailLike = got4.like;
      tailSure = got4.sure;
      if (got4.ch === MINOR) {
        minor = got4.like > 0.5;
      } else if (got4.like > 0.5 && got4.sure >= 0.05
        && !(/^[0-9]+$/.test(got4.ch) && (crowded || glimpse > 0.35))) {
        // Clear of the next thing it could have been, not merely the
        // best of them. A tail that ties is a tail nobody read: the
        // engraved chart's Gsus4 came back "sus" and its Aadd9 "4", both
        // a thousandth clear of what they beat, where its D7, Em7 and G6
        // come back a fifth of a point clear. The ones that tie are left
        // off the page, and the symbols they belong to with them.
        //
        // A tail that begins with an m is a minor chord wearing it: the
        // key is read off that flag, so it is set here and the m is not
        // written twice.
        tail = /^m(?!aj)/.test(got4.ch) ? got4.ch.slice(1) : got4.ch;
        minor = tail !== got4.ch;
      }
    }
  }

  return {
    letter: root.ch,
    mark,
    minor,
    bass,
    // What stands between the root and the slash, if anything does, and
    // whether it was read. Ink there that nobody read makes a symbol one
    // to leave off the page.
    asTail,
    tail,
    tailLike,
    tailSure,
    markSure,
    tailInk: rest.length > 0,
    parts: got.length,
    // Whether there is a bass at all, which is not the same as having read
    // one: a symbol with a slash whose bass would not come out has to be
    // left whole, not moved at the root and left at the foot.
    slashed: cut2 > 0,
    sure: root.sure,
    like: root.like,
    // Where the root stands, so it can be taken out and another put there.
    at: { x: got[0].x0 / scale, y: got[0].y0 / scale,
      w: (got[0].x1 - got[0].x0 + 1) / scale, h: (got[0].y1 - got[0].y0 + 1) / scale },
    // And where the rest of the symbol starts, which is carried along as it
    // is, and where its ink actually stops — which is not where the word
    // box stops. A box drawn round a run of letters can fall short of a
    // superscript seven or a trailing four, and then the old symbol is
    // half taken out and the new one written over what is left.
    restX: got[1] ? got[1].x0 / scale : null,
    endX: got[got.length - 1].x1 / scale,
    topY: Math.min(...got.map((o) => o.y0)) / scale,
    botY: Math.max(...got.map((o) => o.y1)) / scale,
    ink: dark,
    paper,
  };
}

/**
 * The chord symbols on a photographed page, moved to the new key.
 *
 * Only the root is rewritten. Everything after it — the m7, the sus4, the
 * slash and the bass note under it — is left exactly where it is, because
 * it is the same ink in both keys and because redrawing ink that did not
 * need redrawing is how a page starts to look like a forgery of itself.
 *
 * The bass note after a slash is not moved yet. A chart whose Em7 has
 * become F#m7 and whose /B has stayed /B is wrong in one place rather
 * than wrong everywhere, and saying which is worse than doing neither is
 * not obvious; what is obvious is that the roots matter most, and they
 * are what a team calls out.
 *
 * `move` is given a root — "E", "Bb" — and gives back the moved one, or
 * null. `shade` is the page's own paper and ink, so the patch under the
 * new letter is the colour of the paper beside it rather than white.
 *
 * Returns what it wrote — the old root and the new one for each symbol,
 * which is what a page claiming to have moved ought to be able to show
 * — and how many it left standing, which matters more: a page with one
 * chord in the old key among four in the new is read as though all five
 * were right.
 */
export function chordsOn(grey, w, h, scale, staves, words, shapes) {
  if (!words?.length || !staves.length) return [];

  // Above a stave and clear of it: that is where a chord symbol stands.
  const over = words.filter((wd) => staves.some((st) =>
    wd.ty + wd.h <= st.top + st.space * 0.5 && wd.ty > st.top - st.space * 4));
  if (!over.length) return [];

  /**
   * And the right size for one.
   *
   * A title, a composer's name and a tempo mark all stand above a stave
   * too, and on the hymn this was found on they read as chord symbols
   * rooted on B and G. What tells them apart is not what they say but how
   * tall they are: chord symbols on a page are all set at one size, and
   * they are the only writing on it that is. So the size most of them
   * share is the size a chord symbol is, and the rest is somebody's name.
   */
  // Per stave, not per page.
  //
  // Chord symbols are all set at one size, which is what tells them from
  // a title or a composer's name standing above a stave too. On the chart
  // the worship team sent they are set at one size per system and two
  // sizes down the page — eighteen by twenty-two on the first two staves,
  // twelve by fifteen on the last two — and one median for the page threw
  // away whichever half was in the minority. A system is as far as that
  // claim holds, so a system is as far as it is made.
  const mineOf = (wd) => {
    let at = -1, gap = Infinity;
    for (const [i, st] of staves.entries()) {
      const d = st.top - wd.ty;
      if (d >= 0 && d < gap) { gap = d; at = i; }
    }
    return at;
  };
  const sizes = new Map();
  for (const wd of over) {
    const i = mineOf(wd);
    if (!sizes.has(i)) sizes.set(i, []);
    sizes.get(i).push(wd.body ?? wd.h);
  }
  for (const list of sizes.values()) list.sort((a, b) => a - b);
  const usualOf = (wd) => {
    const list = sizes.get(mineOf(wd));
    return list?.length ? list[list.length >> 1] : 0;
  };
  /**
   * Down the page and then across it — by which stave a symbol stands
   * over, not by how high up the paper it sits.
   *
   * Sorting by position alone puts the first symbol of one line after
   * the last of the line above, so "what stands next" was a symbol three
   * hundred points to the left, which left no room at all and set every
   * root at half size to fit a gap that was not there.
   *
   * Sorting by the top of each symbol is no better on a photograph. A
   * row of symbols sits level on the paper but not in the picture: on
   * the hymn the worship team sent, at six pixels to a stave space, the
   * tops of one row differ by a point or two, which is enough to deal
   * the row out of order. The page is in A and its first symbol is an A,
   * but the first one to come back was the E four symbols along — and
   * the first symbol is what names the key, so the page was called E.
   *
   * Which stave a symbol belongs to does not jitter. Within a stave,
   * across.
   */
  /**
   * And a figure raised off the end of a symbol is part of it, not noise.
   *
   * What goes above a stave is picked out by height, because a chord
   * symbol is a chord symbol's height and a lyric is not. But the 7 of a
   * Bm7 is set small and lifted, and where it stands clear of the m it
   * arrives as a piece of its own two thirds the height of one — under
   * the bar, thrown away before anything looked at it. Every seventh on
   * the hymn the worship team sent went that way, which is why its Bm7
   * came back Bm and was left off the page for the ink nobody read.
   *
   * So the small pieces are kept as well. They may not begin a symbol —
   * no chord is named by a 7 — and one with nothing to its left to
   * belong to is dropped where it was dropped before.
   */
  // Measured from the line the letters stand on, so that a symbol which
  // has just been given back its raised figure is still the size it was.
  const tallOf = (wd) => wd.body ?? wd.h;
  const shortOf = (wd) => {
    const usual = usualOf(wd);
    return usual > 0 && tallOf(wd) < usual * 0.78 && tallOf(wd) > usual * 0.3;
  };
  const mine = over.filter((wd) => {
    const usual = usualOf(wd);
    if (!(usual > 0)) return false;
    return Math.abs(tallOf(wd) - usual) < usual * 0.25 || shortOf(wd);
  })
    .sort((a, b) => (mineOf(a) - mineOf(b)) || (a.x - b.x));
  /**
   * And a symbol that came in two pieces is still one symbol.
   *
   * The lettering above a stave arrives as whatever joined up, and a
   * Cmaj7 does not always join up: on the engraved chart below fixtures
   * the C stands clear of the maj7, and the two arrive as two. Read
   * apart, the first half comes back a confident plain C, which is then
   * set over a bar the page marks Cmaj7 — the one thing this is not
   * allowed to do.
   *
   * What says the second piece belongs to the first is not how near it
   * stands but what it is: every chord symbol on a page begins with a
   * letter between A and G, so a piece that does not come back as one
   * began no symbol of its own. A "maj7" or a "7" standing on its own is
   * the tail of what came before it. The two are read again together.
   */
  const out = [];
  const read = (wd) => ({ wd, r: readChord(grey, w, h, scale, wd, shapes) });
  for (const wd of mine) {
    const small = shortOf(wd);
    const got = small ? { wd, r: null } : read(wd);
    const last = out[out.length - 1];
    const near = last && wd.x >= last.wd.x
      && wd.ty < last.wd.ty + last.wd.h && last.wd.ty < wd.ty + wd.h
      ? (wd.x - (last.wd.x + last.wd.w)) / Math.min(last.wd.h, wd.h)
      : Infinity;
    /**
     * And a piece standing hard against the one before it had better be
     * a convincing root, or it is part of it.
     *
     * The engraved chart's Cmaj7 arrives as a C and a piece that ranks
     * a weak B — weak because it is not a B, it is a maj7 — a letter
     * and a quarter from the C. Two real symbols sharing a measure
     * stand about as near: the lead sheet's "Em C" is a letter and a
     * half apart. What tells them apart is not the distance but how
     * sure the second one is of itself, and there the gap is plain: the
     * C and the Em of that measure rank two thirds and better, the maj7
     * just over a half.
     *
     * Merging wrongly costs a chord; not merging costs a wrong chord.
     */
    const orphan = small || !got.r || got.r.like < 0.5
      || got.r.asTail > got.r.like
      || (near < 1.5 && got.r.like < 0.62);
    if (orphan && near < 2) {
      const right = Math.max(last.wd.x + last.wd.w, wd.x + wd.w);
      const ty = Math.min(last.wd.ty, wd.ty);
      const foot = Math.max(last.wd.ty + last.wd.h, wd.ty + wd.h);
      out[out.length - 1] = read({ ...last.wd, ty, w: right - last.wd.x, h: foot - ty });
      continue;
    }
    // A small piece with nothing to its left to belong to is where it
    // always was: off the page.
    if (small) continue;
    out.push(got);
  }
  return out;
}

/**
 * How tall a symbol has to stand in the photograph itself before it is
 * worth writing over.
 *
 * Not in the rendering. A page can be rendered at any size and a letter
 * three pixels tall in the picture is fifteen pixels tall rendered at
 * five times, where it can be measured, boxed, squashed and matched
 * against every letter in the alphabet, and none of it means anything.
 *
 * Ten. On the chart the worship team sent the symbols stand between
 * eight and a half and fourteen pixels of photograph, and the likeness
 * they come back with follows that and nothing else: the ones at twelve
 * and fourteen read at seven tenths and above, the ones at eight and a
 * half to nine and a half read between a half and seven tenths. One of
 * the latter was an E read as a C and written out as a D, which is a
 * chord nobody on that page ever played. The chart under
 * fixtures/photo-of-lead-sheet.pdf stands at twenty-two and every one of
 * its twenty symbols is read.
 */
const READABLE = 10;

/**
 * What a found symbol says, where it stands, and whether it was read
 * well enough to be worth repeating.
 *
 * The same bar as rewriting one and as naming a key from one: a symbol
 * this would not redraw is not one to hand on. `said` is the root and
 * nothing else — the reader knows letters, sharps, flats and a minor m,
 * and on a page the rest of a symbol ("sus4", "7", "/G#") is left where
 * it lies rather than guessed at.
 */
export function chordsNamed(grey, w, h, scale, staves, words, shapes, fine) {
  return chordsOn(grey, w, h, scale, staves, words, shapes).map(({ wd, r }) => ({
    x: wd.x, ty: wd.ty, w: wd.w, h: wd.h,
    said: r && r.like >= 0.5 && !(fine && r.at.h * fine < READABLE)
      ? r.letter + (r.mark ?? "") + (r.minor ? "m" : "") + (r.tail ?? "")
      : null,
    like: r ? r.like : 0,
    bass: r?.bass && r.bass.sure >= 0.06 ? r.bass.text : null,
    /**
     * Whether the whole symbol was read, and not only its root.
     *
     * Ink standing between the root and the slash that came back as
     * nothing is a seventh or a sus4 or a maj that nobody read, and
     * handing the root on alone would put an A over a bar the page marks
     * Asus4. A chord nobody played is worse than no chord at all, so it
     * says so instead and is left off.
     */
    whole: Boolean(r) && (!r.tailInk || Boolean(r.tail) || r.minor)
      && (!r.slashed || (Boolean(r.bass) && r.bass.sure >= 0.06)),
    // What the symbol carries after its root, and how sure of it the
    // reader was: the diagnostics show these, because a chart that comes
    // out as bare triads is this number having fallen short.
    tail: r?.tail ?? null,
    minor: Boolean(r?.minor),
    slashed: Boolean(r?.slashed),
    tailInk: Boolean(r?.tailInk),
    tailLike: r ? Math.round((r.tailLike ?? 0) * 100) / 100 : 0,
    tailSure: r ? Math.round((r.tailSure ?? 0) * 1000) / 1000 : 0,
    markSure: r ? Math.round((r.markSure ?? 0) * 1000) / 1000 : 0,
    bassSure: r?.bass ? Math.round(r.bass.sure * 1000) / 1000 : 0,
    bassLike: r?.bass ? Math.round(r.bass.like * 100) / 100 : 0,
    // Kept as it came back, so the key can be named off the very same
    // reading rather than off a copy of it that rounds differently.
    r,
  }));
}

/**
 * What key a photographed page is in, read off its own chord symbols.
 *
 * A key signature at four pixels to the space is three smudges against a
 * clef that touches them. A chord symbol is a letter, set clear of
 * everything, and the first one on a lead sheet is the key it is in —
 * which is why a player reads the chords and not the signature to find
 * out. So the page is asked the same way a player asks it.
 *
 * The first symbol that reads cleanly, not simply the first: a title
 * caught above a stave is not a chord, and a root with its own quality
 * joined to it is not read well enough to name a key on.
 */
export function keyOfChords(grey, w, h, scale, staves, words, shapes, fine, found = null) {
  for (const { r } of found ?? chordsOn(grey, w, h, scale, staves, words, shapes)) {
    // Named off a symbol this would redraw, and off no other. A page
    // whose lettering is too small to rewrite is too small to read a key
    // off, and saying so leaves the player the picker to say it with.
    if (fine && r && r.at.h * fine < READABLE) continue;
    // The same bar as rewriting one: a symbol this would redraw in the
    // new key is a symbol it will name the old key from. Asking for more
    // than that — a clear margin over second place as well — threw away
    // the first G of the chart under fixtures/photo-of-lead-sheet.pdf,
    // which is right, for the D after it, which is not.
    if (!r || r.like < 0.5 || r.at.w > r.at.h * 1.05) continue;
    return r.letter + (r.mark ?? "") + (r.minor ? "m" : "");
  }
  return null;
}


export function repaintChords(ctx, grey, w, h, scale, staves, words, shapes, move, shade, fine) {
  const nothing = { done: [], left: 0 };
  const found = chordsOn(grey, w, h, scale, staves, words, shapes);
  if (!found.length) return nothing;

  const painted = [];
  let left = 0;
  for (const [i, { wd, r }] of found.entries()) {
    // A letter that is nearly as like a B as an E has not been read, and
    // a chord written over wrongly is worse than one left alone: the team
    // plays what the page says.
    if (!r || r.like < 0.5) { left++; continue; }
    /**
     * And a letter with something stuck to it is not a letter either.
     *
     * The B of a Bm7 can come through joined to its own m — on the hymn
     * this was found on the two together measured twenty-five points
     * where a letter measures fifteen. Taking that out and writing C#
     * over it takes the m out with it, and C#m7 becomes C#, which is a
     * different chord and looks deliberate. No letter is wider than it is
     * tall, so a root that is has company, and the symbol is let alone.
     */
    if (r.at.w > r.at.h * 1.05) { left++; continue; }
    // And a letter with not enough photograph behind it to have been read.
    if (fine && r.at.h * fine < READABLE) { left++; continue; }
    const was = r.letter + (r.mark ?? "");
    const now = move(was);
    if (!now || now === was) continue;

    const x = r.at.x * scale;
    const top = r.at.y * scale;
    const high = r.at.h * scale;
    const base = top + high;
    const pad = Math.max(1, high * 0.12);
    const wideOld = (r.mark ? r.at.w * 1.9 : r.at.w) * scale;

    ctx.save();
    ctx.textBaseline = "alphabetic";
    // A capital stands about seven tenths of the size it is set in, so
    // this is the size the page was set in, near enough to match it.
    const size = high / 0.72;
    const face = (s) => `600 ${s}px ui-sans-serif, system-ui, Helvetica, Arial, sans-serif`;
    ctx.font = face(size);

    /**
     * And the rest of the symbol moves over, rather than the root being
     * squeezed in beside it.
     *
     * An Em7 going up a tone becomes F#m7, and the root has gone from one
     * character to two. Fitting "F#" into the width an "E" had sets it at
     * two thirds the size of the "m7" it is joined to, which reads as a
     * mistake even when it is right. The m7 is the page's own ink: it is
     * lifted, the whole symbol is taken out, and it is put down again
     * beside the new root at the size it always was.
     *
     * It moves no further right than the next symbol's own edge. Where
     * there is not room, the root is set smaller after all — a tight
     * chord symbol is a nuisance and two chord symbols on top of one
     * another is not readable at all.
     */
    /**
     * A bass that would not come out means the symbol stays as printed.
     *
     * Moving the root of an E/G# and leaving the foot gives F#/G#, which
     * is a chord somebody could have meant. A reading with nothing
     * between first and second place is not a reading: the two basses on
     * the hymn this was found on came out of a tie, one as B# and one as
     * Gb, where the one that was really read — a plain E — came out a
     * tenth clear of everything else.
     */
    const bass = r.bass && r.bass.sure >= 0.06 ? r.bass : null;
    if (r.slashed && !bass) { left++; continue; }
    const movedBass = bass ? move(bass.text) : null;
    if (bass && !movedBass) { left++; continue; }

    const tailX = r.restX != null ? Math.round(r.restX * scale) : null;
    // The tail is what goes between the root and the bass — the quality
    // and the slash — and is carried as it is. The bass is written again.
    const edge = Math.round(bass ? bass.at.x * scale
      : Math.max(r.endX * scale, (wd.x + wd.w) * scale));
    // The whole of the old symbol, superscripts and all, is what has to go.
    const roof = Math.max(0, Math.round(Math.min(top - pad * 2, r.topY * scale - pad)));
    const floor = Math.min(h, Math.round(Math.max(base + pad * 2, r.botY * scale + pad)));
    const tailW = tailX != null ? Math.max(0, edge - tailX) : 0;
    // And only a symbol on this line counts as standing next to it.
    const beside = found[i + 1]?.wd;
    const limit = beside && Math.abs(beside.ty - wd.ty) < wd.h
      ? beside.x * scale - pad : x + wideOld * 3;
    const gap = tailX != null ? Math.max(0, tailX - (x + wideOld)) : 0;

    let drawn = ctx.measureText(now).width;
    const until = tailW ? limit - tailW - gap : limit;
    if (drawn > Math.max(wideOld, until - x)) {
      const room = Math.max(wideOld, until - x);
      ctx.font = face(size * (room / drawn));
      drawn = ctx.measureText(now).width;
    }

    const lifted = tailW > 0 && tailX + tailW <= w && floor > roof
      ? ctx.getImageData(tailX, roof, tailW, floor - roof)
      : null;

    // This symbol's own paper and ink, measured where it stands. The
    // page's own are an average over everything on it, and a patch in the
    // average colour shows as a square wherever the paper is not average.
    const rgb = (n) => `rgb(${n},${n},${n})`;
    const paper = r.paper != null ? rgb(r.paper) : shade?.paper ?? "#fff";
    const ink = r.ink != null ? rgb(r.ink) : shade?.ink ?? "#000";
    ctx.fillStyle = paper;
    const was2 = Math.max(r.endX * scale, (wd.x + wd.w) * scale);
    const now2 = x + Math.max(wideOld, drawn) + (tailW ? gap + tailW : 0)
      + (bass ? ctx.measureText(movedBass).width : 0);
    ctx.fillRect(x - pad, roof, Math.max(was2, now2) - x + pad * 2, floor - roof);

    ctx.fillStyle = ink;
    ctx.fillText(now, x, base);
    if (lifted) {
      ctx.putImageData(lifted, Math.round(x + drawn + gap), roof);
    }
    if (bass && movedBass) {
      const bh = bass.at.h * scale;
      ctx.font = face(bh / 0.72);
      ctx.fillStyle = ink;
      ctx.fillText(movedBass, Math.round(x + drawn + gap + tailW),
        bass.at.y * scale + bh);
    }

    ctx.restore();
    painted.push({ was, now });
  }
  return { done: painted, left };
}
