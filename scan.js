/**
 * Making a photograph of a page readable.
 *
 * Everything else in here reads music off a PDF that was *written* as music:
 * glyphs from a font, or paths drawn by a generator. A scan is neither. It is
 * one photograph, and the only thing in it is pixels.
 *
 * The finders already work in pixels — the staves are found by looking for
 * rows of ink — so a scan is not a different kind of problem, it is the same
 * problem with a worse picture. Two things about the picture stop the finders
 * cold, and both are measurable and fixable before anything else runs:
 *
 *   - **The ink is not black.** A scanner returns grey. The row test calls
 *     anything under 128 ink, and on a washed-out scan the stave lines sit
 *     between 128 and 200, so a line that is plainly there reads as paper.
 *     The fix is not a bigger number, it is to stop using a number at all:
 *     the page says where its own paper is, and ink is what is darker.
 *
 *   - **The page is not straight.** A line that drifts three pixels across
 *     the width is spread over four rows, and no row is solid enough to be
 *     a line. A fifth of a degree is enough to do it.
 *
 * Neither of these is guesswork about what the music means. They are both
 * repairs to the photograph, and they are undone the moment the page is
 * re-rendered. Nothing here looks at a notehead.
 */

/**
 * The page's paper, as a brightness.
 *
 * The commonest light value: on any scan of a printed page most of the page
 * is paper, so the tallest peak above the middle is it. Taking the maximum
 * instead would find the brightest speck of glare, and taking a constant
 * would be the mistake this is here to undo.
 */
export function paperLevel(data) {
  const hist = new Int32Array(256);
  for (let i = 0; i < data.length; i += 4) hist[data[i]]++;
  let at = 255, most = -1;
  for (let v = 128; v < 256; v++) if (hist[v] > most) { most = hist[v]; at = v; }
  return at;
}

/**
 * Where ink stops and paper starts on this page.
 *
 * Just under four fifths of the paper's own brightness. A printed line on a
 * grey scan comes back at about two thirds of the paper and the page's own
 * shading at about nine tenths, so the gap between them is wide and this
 * sits in it. It is a fraction rather than a number because the number
 * depends on the scanner, and the fraction does not.
 */
export const inkCut = (data) => Math.max(100, Math.round(paperLevel(data) * 0.78));

/**
 * Whether this page is a photograph of a page rather than a rendering of one.
 *
 * By how much of it is neither ink nor paper. A rendered PDF is black on
 * white with a thin soft fringe where the two meet — under a sixtieth of the
 * page. A photograph is grey all over, because paper is grey and ink
 * photographs grey: seven to eleven parts in a hundred on the scans this was
 * measured against, against four parts in a thousand to one and a half in a
 * hundred for every engraved and drawn PDF in the fixtures. The gap between
 * the two is a factor of five, which is as wide as a threshold gets.
 *
 * It is asked because a photograph may yield *some* staves without cleaning
 * — one page of twelve gave up two — and "found something" is not "found the
 * staves". Without this the cleaning never ran on that page.
 */
export function looksPhotographed(data) {
  let mid = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    n++;
    if (data[i] >= 60 && data[i] < 200) mid++;
  }
  return mid > n * 0.03;
}

/** Every ink pixel's position, once, so the skew search is cheap. */
function inkPoints(data, w, h, cut, step = 2) {
  const xs = [], ys = [];
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x += step) {
      if (data[(row + x) * 4] < cut) { xs.push(x); ys.push(y); }
    }
  }
  return { xs: Int32Array.from(xs), ys: Int32Array.from(ys) };
}

/**
 * How far the page's rows drift across its width, in rows per column.
 *
 * Found by trying: the right amount is the one that piles the ink into the
 * fewest, sharpest rows. The score is the sum of the squares of the row
 * counts, which is the standard way and matters here for a reason the first
 * attempt found the hard way — a scan has a black edge down one side where
 * the lid did not close, and that edge is one perfect row at every angle. It
 * beat the music outright when the score was "the densest single row", and
 * the page was straightened to the lid. Squares reward forty-five good rows
 * over one, so the music wins.
 *
 * @returns rows per column: positive means the page leans down to the right
 */
export function skewOf(data, w, h, { cut = inkCut(data), reach = 0.006 } = {}) {
  const { xs, ys } = inkPoints(data, w, h, cut);
  if (xs.length < 500) return 0;
  const pad = Math.ceil(w * reach) + 2;
  const rows = new Int32Array(h + pad * 2);
  const scoreOf = (slope) => {
    rows.fill(0);
    for (let i = 0; i < xs.length; i++) rows[ys[i] - Math.round(xs[i] * slope) + pad]++;
    let score = 0;
    for (let i = 0; i < rows.length; i++) score += rows[i] * rows[i];
    return score;
  };
  // Coarse, then fine around the winner. A whole-degree sweep is cheap and a
  // fine one over the same range is not; and the fine one matters, because
  // the difference between the best angle and the one a step away from it is
  // the difference between finding four staves and finding three.
  const steps = 48;
  let best = 0, bestScore = -1;
  for (let k = -steps; k <= steps; k++) {
    const slope = (k / steps) * reach;
    const score = scoreOf(slope);
    if (score > bestScore) { bestScore = score; best = slope; }
  }
  const step = reach / steps;
  for (let k = -9; k <= 9; k++) {
    const slope = best + (k / 10) * step;
    const score = scoreOf(slope);
    if (score > bestScore) { bestScore = score; best = slope; }
  }
  return best;
}

/**
 * The same page with its rows levelled, as new pixels.
 *
 * A whole number of pixels per column, which for a drift of a fifth of a
 * degree is a step every few hundred columns. Resampling would be smoother
 * and would also turn every stave line grey, which is the thing we are here
 * to avoid.
 */
export function straighten(data, w, h, slope) {
  const out = new Uint8ClampedArray(data.length);
  for (let x = 0; x < w; x++) {
    const off = Math.round(x * slope);
    for (let y = 0; y < h; y++) {
      const to = (y * w + x) * 4;
      const from = y + off;
      if (from < 0 || from >= h) { out[to] = out[to + 1] = out[to + 2] = 255; out[to + 3] = 255; continue; }
      const i = (from * w + x) * 4;
      out[to] = data[i]; out[to + 1] = data[i + 1]; out[to + 2] = data[i + 2]; out[to + 3] = 255;
    }
  }
  return out;
}

/**
 * The page in black and white, for the finders, which count ink.
 *
 * Short gaps along a row are filled in as it goes. A printed line comes off
 * a scanner in dashes — the paper's own texture is enough to break it — and
 * the staff finder asks for a row that is four fifths ink across most of the
 * width, which a dashed line never is. Only gaps narrower than a point are
 * closed, which is shorter than any rest, any gap between two noteheads, and
 * the hole in a minim.
 */
export function hardCopy(data, cut, w, close = 0) {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const v = data[i] < cut ? 0 : 255;
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  if (close > 0 && w > 0) {
    const h = data.length / 4 / w;
    for (let y = 0; y < h; y++) {
      let last = -1;
      for (let x = 0; x < w; x++) {
        if (out[(y * w + x) * 4] !== 0) continue;
        if (last >= 0 && x - last <= close + 1) {
          for (let z = last + 1; z < x; z++) {
            const j = (y * w + z) * 4;
            out[j] = out[j + 1] = out[j + 2] = 0;
          }
        }
        last = x;
      }
    }
  }
  return out;
}

/**
 * Clean a photographed page until the staves can be found on it.
 *
 * Tried only when the page as it stands yields nothing, so a PDF that was
 * written as music never goes near any of this: its staves are found on the
 * first look and the rest of this file never runs.
 *
 * The cleaning is done on copies and the result is checked before anything
 * is kept. A page that still has no staves on it after all this is a page
 * this cannot read, and it is handed back untouched rather than left
 * straightened and thresholded for nothing.
 *
 * @param find  the staff finder, passed in rather than imported, so this
 *              file knows nothing about what a stave is
 * @returns what it did and what it found, or null if it found nothing
 */
export function cleanScan(data, w, h, scale, find) {
  const cut = inkCut(data);
  const close = Math.max(2, Math.round(scale * 1.2));

  // Both, and the better one wins. Not the first that finds anything: a page
  // leaning a fifth of a degree gives up three of its twelve staves flat and
  // all twelve levelled, and stopping at the first answer kept the three.
  const flat = hardCopy(data, cut, w, close);
  const asIs = find(flat, w, h, scale);

  const slope = skewOf(data, w, h, { cut });
  let level = null, levelled = asIs;
  if (slope) {
    level = straighten(data, w, h, slope);
    levelled = find(hardCopy(level, cut, w, close), w, h, scale);
  }

  if (levelled.length > asIs.length) {
    return { cut, slope, staves: levelled, level, straightened: true,
      pixels: hardCopy(level, cut, w, close) };
  }
  if (!asIs.length) return null;
  return { cut, slope: 0, staves: asIs, level: null, straightened: false, pixels: flat };
}

/**
 * Small holes filled in, so that a minim is a notehead like any other.
 *
 * Half the notes in a piano piece are open: a ring of ink with paper inside.
 * A test for solid ink finds none of them — nought of the four on each bass
 * stave of the menuet — and a ring is a notehead to everybody but the test.
 *
 * A pixel is inside something if there is ink close by in all four
 * directions. That is cheaper than it sounds: four passes over the band,
 * carrying the distance to the last ink seen. It fills the hole in a minim,
 * the eye of a "p" in "Ped." and the gap between two close stems, and the
 * tests that follow throw those out for being the wrong shape.
 */
function fillHoles(ink, w, h, r) {
  const left = new Int32Array(w * h), right = new Int32Array(w * h);
  const up = new Int32Array(w * h), down = new Int32Array(w * h);
  const FAR = 1e6;
  for (let y = 0; y < h; y++) {
    let d = FAR;
    for (let x = 0; x < w; x++) { d = ink[y * w + x] ? 0 : d + 1; left[y * w + x] = d; }
    d = FAR;
    for (let x = w - 1; x >= 0; x--) { d = ink[y * w + x] ? 0 : d + 1; right[y * w + x] = d; }
  }
  for (let x = 0; x < w; x++) {
    let d = FAR;
    for (let y = 0; y < h; y++) { d = ink[y * w + x] ? 0 : d + 1; up[y * w + x] = d; }
    d = FAR;
    for (let y = h - 1; y >= 0; y--) { d = ink[y * w + x] ? 0 : d + 1; down[y * w + x] = d; }
  }
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] && left[i] <= r && right[i] <= r && up[i] <= r && down[i] <= r) ink[i] = 1;
  }
}

/**
 * The noteheads on a photographed stave.
 *
 * A notehead is the one thing on a stave that is solid ink about a space
 * across and a space tall. A stem is a sixth of a space wide, a beam is half
 * a space thick, a stave line is thinner still, and the dynamics and the
 * fingerings are letters with paper inside them. So the test is a box that
 * fits inside a notehead and inside nothing else, slid over the stave's
 * band: where it comes up full, there is a notehead.
 *
 * It is a box rather than an ellipse because an integral image makes a box
 * four lookups wherever it is put, and the page is four million pixels.
 */
export function findHeads(data, w, h, scale, staff, opts = {}) {
  const sp = staff.space * scale;
  if (sp < 6) return [];
  const reach = opts.reach ?? 4.5;
  const top = Math.max(0, Math.round((staff.top - staff.space * reach) * scale));
  const bot = Math.min(h, Math.round((staff.bottom + staff.space * reach) * scale));
  const x0 = Math.max(0, Math.round(staff.x0 * scale));
  const x1 = Math.min(w, Math.round(staff.x1 * scale));
  if (bot - top < sp || x1 - x0 < sp) return [];

  const bw = x1 - x0, bh = bot - top;
  const ink = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      ink[y * bw + x] = data[(((y + top) * w) + x + x0) * 4] < 128 ? 1 : 0;
    }
  }
  fillHoles(ink, bw, bh, Math.max(2, Math.round(sp * (opts.fill ?? 0.7))));

  // An integral image of the band, so a box sum is four lookups.
  const sum = new Int32Array((bw + 1) * (bh + 1));
  for (let y = 0; y < bh; y++) {
    let row = 0;
    for (let x = 0; x < bw; x++) {
      row += ink[y * bw + x];
      sum[(y + 1) * (bw + 1) + x + 1] = sum[y * (bw + 1) + x + 1] + row;
    }
  }
  const box = (a, b, c, d) => sum[d * (bw + 1) + c] - sum[b * (bw + 1) + c]
    - sum[d * (bw + 1) + a] + sum[b * (bw + 1) + a];

  // Where the music starts, which is after the clef.
  //
  // A clef is a notehead-shaped blob or two — a bass clef's dots are exactly
  // that — sitting at the head of every stave, and left in they are read as
  // notes on every stave of the page. Nothing distinguishes them from a note
  // by shape; what distinguishes them is that they are always first, and
  // that no stave anywhere starts its music within three spaces of its own
  // left edge, because the clef and whatever follows it are in the way.
  //
  // Measuring the clef instead was the first try and it was worse than a
  // ruler: the test was "a column of ink as tall as the stave", and a bar
  // line is exactly that, so the music was skipped as far as the last bar
  // line in the first third of the page.
  const afterClef = Math.round(sp * (opts.skip ?? 3.5));

  const hw = Math.max(2, Math.round(sp * (opts.hw ?? 0.42)));
  const hh = Math.max(2, Math.round(sp * (opts.hh ?? 0.30)));
  const need = (2 * hw + 1) * (2 * hh + 1) * (opts.solid ?? 0.92);
  const full = (x, y) => x >= hw && y >= hh && x + hw < bw && y + hh < bh &&
    box(x - hw, y - hh, x + hw + 1, y + hh + 1) >= need;

  // A beam fills the same box and goes on filling it for half a bar, so the
  // run of full boxes either side is what tells the two apart. A notehead is
  // a space and a bit wide; nothing a notehead is part of is wider than two.
  const widest = Math.round(sp * 1.9);
  const hits = [];
  for (let y = hh; y < bh - hh; y++) {
    for (let x = Math.max(hw, afterClef); x < bw - hw; x++) {
      if (!full(x, y)) continue;
      let l = 0; while (l < widest && full(x - l - 1, y)) l++;
      let r = 0; while (r < widest && full(x + r + 1, y)) r++;
      if (l + r + 1 >= widest) continue;
      hits.push({ x: x + (r - l) / 2, y, run: l + r + 1 });
    }
  }

  // One per notehead. The box comes up full over most of a notehead, so a
  // single note gives a cluster of hits; the narrowest is the one nearest
  // its middle, because the run of full boxes is longest across the widest
  // part of the ellipse.
  // One per notehead, at its middle.
  //
  // The box comes up full over most of a head, so a note gives a cluster of
  // hits and the cluster has to be collapsed to a point. Taking the best
  // single hit puts that point wherever the box happened to fit best, which
  // on an oblique head is its top or its bottom corner — off the grid by
  // half a space, and a note read half a space out is a wrong note. The
  // middle of the cluster is the middle of the head.
  //
  // What separates one head from the next is that noteheads never overlap:
  // a space apart is as close as two of them get, stacked in a chord.
  const across = sp * 0.9, apart = sp * 0.85;
  const clusters = [];
  for (const hit of hits) {
    const near = clusters.find((c) =>
      Math.abs(c.x / c.n - hit.x) < across && Math.abs(c.y / c.n - hit.y) < apart);
    if (near) { near.x += hit.x; near.y += hit.y; near.n++; }
    else clusters.push({ x: hit.x, y: hit.y, n: 1 });
  }
  let kept = clusters.map((c) => ({ x: c.x / c.n, y: c.y / c.n, n: c.n }));
  // Again, now that every cluster is at its middle. The first pass compares
  // a hit against a centre that is still moving as the cluster grows, so one
  // head can start two clusters that end up on top of each other.
  for (let pass = 0; pass < 2; pass++) {
    const merged = [];
    for (const k of kept) {
      const near = merged.find((o) =>
        Math.abs(o.x / o.n - k.x) < across && Math.abs(o.y / o.n - k.y) < apart);
      if (near) { near.x += k.x * k.n; near.y += k.y * k.n; near.n += k.n; }
      else merged.push({ x: k.x * k.n, y: k.y * k.n, n: k.n });
    }
    kept = merged.map((c) => ({ x: c.x / c.n, y: c.y / c.n, n: c.n }));
  }
  kept.sort((a, b) => a.x - b.x);
  // A notehead sits on the grid: on a line or in a space, never between.
  const snap = opts.snap ?? 0.1;
  const out = [];
  for (const k of kept) {
    const ty = (k.y + top) / scale;
    const exact = (staff.bottom - ty) / staff.half;
    const degree = Math.round(exact);
    if (Math.abs(exact - degree) > snap * 2) continue;
    out.push({ x: (k.x + x0) / scale, ty, degree, space: staff.space });
  }
  return out;
}
