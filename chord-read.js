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
export function chordShapes(canvas) {
  const W = 200, H = 260, SIZE = 140, BASE = 190;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const shapes = [];
  for (const face of FACES) {
    for (const ch of [...LETTERS, ...MARKS]) {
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

  const rank = (part, among) => {
    const pix = squash(on, part.x0, part.x1, part.y0, part.y1);
    let best = null, next = 0;
    for (const sh of shapes) {
      if (!among.includes(sh.ch)) continue;
      const s = alike(pix, sh.pix);
      if (!best || s > best.s) {
        if (best && best.ch !== sh.ch) next = Math.max(next, best.s);
        best = { ch: sh.ch, s };
      } else if (sh.ch !== best.ch && s > next) next = s;
    }
    return best && { ch: best.ch, sure: best.s - next, like: best.s };
  };

  const root = rank(got[0], LETTERS);
  if (!root) return null;

  // A sharp or a flat, if one stands against the letter: the next thing
  // along, no further off than a letter's own width and no taller.
  let mark = null;
  const wide = got[0].x1 - got[0].x0 + 1;
  const tall = got[0].y1 - got[0].y0 + 1;
  const after = got[1];
  if (after && after.x0 - got[0].x1 < wide * 0.8
    && after.x1 - after.x0 + 1 < wide * 0.9
    && after.y1 - after.y0 + 1 < tall * 1.2) {
    const m = rank(after, MARKS);
    if (m && m.like > 0.5) mark = m.ch;
  }

  return {
    letter: root.ch,
    mark,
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
export function repaintChords(ctx, grey, w, h, scale, staves, words, shapes, move, shade) {
  const nothing = { done: [], left: 0 };
  if (!words?.length || !staves.length) return nothing;

  // Above a stave and clear of it: that is where a chord symbol stands.
  const over = words.filter((wd) => staves.some((st) =>
    wd.ty + wd.h <= st.top + st.space * 0.5 && wd.ty > st.top - st.space * 4));
  if (!over.length) return nothing;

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
  const tall = over.map((wd) => wd.h).sort((a, b) => a - b);
  const usual = tall[tall.length >> 1];
  // Down the page and then across it. Sorting by position alone puts the
  // first symbol of one line after the last of the line above, so "what
  // stands next" was a symbol three hundred points to the left — which
  // left no room at all, and every root was set at half size to fit a gap
  // that was not there.
  const mine = over.filter((wd) => Math.abs(wd.h - usual) < usual * 0.25)
    .sort((a, b) => (a.ty - b.ty) || (a.x - b.x));

  const painted = [];
  let left = 0;
  for (const [i, wd] of mine.entries()) {
    const r = readChord(grey, w, h, scale, wd, shapes);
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
    const tailX = r.restX != null ? Math.round(r.restX * scale) : null;
    const edge = Math.round(Math.max(r.endX * scale, (wd.x + wd.w) * scale));
    // The whole of the old symbol, superscripts and all, is what has to go.
    const roof = Math.max(0, Math.round(Math.min(top - pad * 2, r.topY * scale - pad)));
    const floor = Math.min(h, Math.round(Math.max(base + pad * 2, r.botY * scale + pad)));
    const tailW = tailX != null ? Math.max(0, edge - tailX) : 0;
    // And only a symbol on this line counts as standing next to it.
    const beside = mine[i + 1];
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
    ctx.fillRect(x - pad, roof,
      Math.max(wideOld, drawn) + (tailW ? gap + tailW : 0) + pad * 2, floor - roof);

    ctx.fillStyle = ink;
    ctx.fillText(now, x, base);
    if (lifted) {
      ctx.putImageData(lifted, Math.round(x + drawn + gap), roof);
    }

    ctx.restore();
    painted.push({ was, now });
  }
  return { done: painted, left };
}
