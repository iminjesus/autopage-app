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
    const fill = (y, from, to) => {
      for (let z = from + 1; z < to; z++) {
        const j = (y * w + z) * 4;
        out[j] = out[j + 1] = out[j + 2] = 0;
      }
    };
    for (let y = 0; y < h; y++) {
      let last = -1;
      for (let x = 0; x < w; x++) {
        if (out[(y * w + x) * 4] !== 0) continue;
        if (last >= 0 && x - last <= close + 1) fill(y, last, x);
        last = x;
      }
    }
    // And then the long way, on rows that are already most of a line.
    //
    // A line on a tired photocopy comes back in lengths: two hundred pixels
    // of it, eighty of nothing, two hundred more. Closing a point's worth of
    // gap does nothing for that, and the row never reaches the four fifths
    // of ink a line has to have, so a page of perfectly visible staves gives
    // up none of them. A row that is already half a line, across most of the
    // page, is a line with holes in it — nothing else on a page of music is
    // that shape — so its holes are filled however long they are, up to a
    // twentieth of the width.
    const bridge = Math.round(w * 0.05);
    for (let y = 0; y < h; y++) {
      let ink = 0, first = -1, last = -1;
      for (let x = 0; x < w; x++) {
        if (out[(y * w + x) * 4] !== 0) continue;
        ink++; if (first < 0) first = x; last = x;
      }
      if (last - first < w * 0.4 || ink < (last - first) * 0.45) continue;
      let prev = -1;
      for (let x = first; x <= last; x++) {
        if (out[(y * w + x) * 4] !== 0) continue;
        if (prev >= 0 && x - prev <= bridge) fill(y, prev, x);
        prev = x;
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

// Where the first sharp and the first flat of a key signature sit, counting
// half-spaces up from the bottom line of a treble stave. They are two spaces
// apart, which is what makes them worth measuring on a photograph: nothing
// about the shape of a blurred accidental is that reliable.
const FIRST_SHARP = 8;   // F, the top line but one
const FIRST_FLAT = 4;    // B, the middle line
// And where the rest of them go, in order, on a treble stave.
const SHARP_SIGNATURE = [8, 5, 9, 6, 3, 7, 4];   // F C G D A E B
const FLAT_SIGNATURE = [4, 7, 3, 6, 2, 5, 1];    // B E A D G C F

/**
 * The clef and the key signature on a photographed stave.
 *
 * Both are read by where they sit rather than by what they look like, which
 * is the only thing a photograph gives you reliably. A clef is placed by the
 * line it names, so its own extent says which clef it is: a treble clef is
 * seven spaces tall and hangs below the stave, a bass clef sits in the top
 * half and touches neither end.
 *
 * And a key signature is a run of marks of the same size between the clef
 * and the first note. Which sign they are is decided by where the first one
 * is — sharps start on the top line but one, flats start on the middle line,
 * two spaces apart — because a sharp and a flat on a scan are both a blob
 * about half a space wide and two tall, and telling them apart by shape at
 * that size is a coin toss.
 */
export function readSignature(data, w, h, scale, staff, heads = []) {
  const sp = staff.space * scale;
  const half = staff.half * scale;
  const yTop = Math.round((staff.top - staff.space * 2.2) * scale);
  const yBot = Math.round((staff.bottom + staff.space * 2.2) * scale);
  const x0 = Math.max(0, Math.round(staff.x0 * scale));
  // Far enough to hold a clef, seven sharps and a time signature, and no
  // further. Using the first notehead as the limit was the first try and it
  // is circular: the finder takes a flat or a figure for a note often
  // enough, and then the region stops before the key signature it was
  // looking for.
  const x1 = Math.min(w - 1, Math.round(staff.x1 * scale),
    Math.round((staff.x0 + staff.space * 14) * scale));
  if (x1 - x0 < sp * 2 || yBot - yTop < sp * 4) return null;

  // Ink per column, with the stave's own lines left out: every column has
  // five rows of them and they say nothing about what is standing there.
  //
  // How many rows a line is cannot be assumed. On an engraved page it is
  // one, and three was a generous allowance. A photocopier draws it four
  // rows thick and fading, and the row left over puts ink in every single
  // column of the stave — which welds the brace, the clef, the key
  // signature and the first bar of music into one mark running from the
  // left edge, and then there is no clef to find at all. Six staves of the
  // twelve on a real page read nothing for exactly that reason.
  //
  // So each line is grown from its middle for as long as the row is still
  // mostly ink the whole way across, which on this strip of the page is
  // what only a stave line ever is. A beam is as dark but it is not
  // touching a line; a word is not that dark.
  (globalThis.__band ??= []).push([yTop, yBot]);
  const across = x1 - x0 + 1;
  const rowInk = new Float32Array(Math.max(0, yBot - yTop));
  for (let y = yTop; y < yBot; y++) {
    let n = 0;
    for (let x = x0; x <= x1; x++) if (data[(y * w + x) * 4] < 128) n++;
    rowInk[y - yTop] = n / across;
  }
  const online = new Uint8Array(rowInk.length);
  for (const l of staff.lines) {
    const at = Math.round(l.y * scale) - yTop;
    let peak = 0;
    for (let k = -1; k <= 1; k++) peak = Math.max(peak, rowInk[at + k] ?? 0);
    const keep = Math.max(0.25, peak * 0.4);
    for (const dir of [-1, 1]) {
      for (let k = 0; k <= 5; k++) {
        const r = at + dir * k;
        if (r < 0 || r >= online.length) break;
        if (k > 1 && rowInk[r] < keep) break;
        online[r] = 1;
      }
    }
  }
  // And what is left of a line still counts for something, so a column is
  // not a mark until it holds more ink than the fading edge of one.
  const least = Math.max(2, Math.round(sp * 0.25));
  // Marks, split where there is white between them.
  const column = (x) => {
    let n = 0, lo = -1, hi = -1;
    for (let y = yTop; y < yBot; y++) {
      if (online[y - yTop]) continue;
      if (data[(y * w + x) * 4] < 128) { n++; if (lo < 0) lo = y; hi = y; }
    }
    return { n, lo, hi };
  };
  // Where a mark starts and stops, by the rows it has real ink on.
  //
  // One stray pixel used to decide it. A stave line's fading edge leaves
  // three pixels under the bottom line — too faint for the mask to see,
  // since across the whole strip that row is mostly paper — and those three
  // were enough to stretch a bass clef down over ground it never covers,
  // giving it exactly an alto clef's shape. The old pair of clef tests had
  // no floor under the bass clef and so never noticed. A row counts for a
  // mark only if the mark is standing on it in more than a few columns.
  const measure = (m) => {
    const need = Math.max(2, Math.round((m.x1 - m.x0 + 1) * 0.08));
    let lo = -1, hi = -1;
    for (let y = yTop; y < yBot; y++) {
      if (online[y - yTop]) continue;
      let n = 0;
      for (let x = m.x0; x <= m.x1; x++) if (data[(y * w + x) * 4] < 128) n++;
      if (n < need) continue;
      if (lo < 0) lo = y;
      hi = y;
    }
    return lo < 0 ? m : { ...m, lo, hi };
  };

  const marks = [];
  let run = null;
  for (let x = x0; x <= x1; x++) {
    const { n, lo, hi } = column(x);
    if (n >= least) {
      if (!run) run = { x0: x, x1: x, lo, hi };
      else { run.x1 = x; run.lo = Math.min(run.lo, lo); run.hi = Math.max(run.hi, hi); }
    } else if (run && x - run.x1 > sp * 0.22) { marks.push(run); run = null; }
  }
  if (run) marks.push(run);
  if (!marks.length) return null;
  for (let i = 0; i < marks.length; i++) marks[i] = measure(marks[i]);

  // Everything here is in half-spaces up from the bottom line, and a mark's
  // own extent is what says what it is.
  const deg = (y) => (staff.bottom * scale - y) / half;
  const span = (m) => deg(m.lo) - deg(m.hi);

  // The clef, which is not the first thing on the stave. The brace and the
  // bar line that start a system are both tall, and both sit on the stave's
  // left edge — which the clef never does, because they are in front of it.
  const after = marks.filter((m) => m.x0 > x0 + sp * 0.4);
  const at = after.findIndex((m) => (m.x1 - m.x0 + 1) > sp * 0.8 && span(m) > 5);
  if (at < 0) return null;
  const clef = after[at];
  // Which clef it is, by where the glyph's weight lies.
  //
  // The old pair of tests knew two clefs and asked how far down the stave
  // each came: a treble clef hangs below the bottom line, a bass clef sits
  // in the top half. There was no floor under the bass one, so a C clef —
  // which covers everything a bass clef covers and more — answered to it,
  // and a viola part read as a bass part. On the page this was written for
  // a third of the staves are viola staves, and every one of them would
  // have been moved by a sixth.
  //
  // Telling those two apart by their outlines is a coin toss on a scan:
  // they measure six half-spaces tall against seven. But a bass clef keeps
  // everything it has in the top half of the stave — a quarter of its ink
  // below the middle line, at most — while a C clef is drawn symmetrically
  // about that line and puts half of its ink below. That is a difference
  // of three times over, and it is the difference the clefs are for: each
  // one is a drawing of the line it names, so the line it names is where
  // its weight is.
  let ink = 0, under = 0, mass = 0;
  for (let y = yTop; y < yBot; y++) {
    if (online[y - yTop]) continue;
    let n = 0;
    for (let x = clef.x0; x <= clef.x1; x++) if (data[(y * w + x) * 4] < 128) n++;
    ink += n;
    mass += n * deg(y);
    if (deg(y) < 4) under += n;
  }
  const low = ink ? under / ink : 0;
  const centre = ink ? mass / ink : 0;
  const top = deg(clef.lo), bot = deg(clef.hi), tall = span(clef);
  const kind = tall > 11 || bot < -1.2 ? "treble"
    : top < 6 || tall < 3.2 || tall > 11 ? null
    : low < 0.42 ? "bass"
    : tall > 6.4 ? (Math.abs(centre - 6) < Math.abs(centre - 4) ? "tenor" : "alto")
    : null;

  // Accidentals that are touching are still two accidentals.
  //
  // Three flats in a row on a blurred scan run into each other, and one mark
  // three spaces wide is not an accidental, so the run was thrown away and
  // the key signature read as empty. But a key signature puts its
  // accidentals at different heights by design — B is two spaces under F, E
  // is a space and a half over B — so a jump in the middle of the ink, going
  // across, ends one mark and starts the next as surely as a gap does.
  //
  // Only after the clef, and only on marks too wide to be one accidental: a
  // clef's own ink wanders up and down the stave, and splitting on that
  // shatters it.
  const split = (m) => {
    if ((m.x1 - m.x0 + 1) <= sp * 1.25) return [m];
    const out2 = [];
    let part = null;
    for (let x = m.x0; x <= m.x1; x++) {
      const { n, lo, hi } = column(x);
      if (n < least) continue;
      const mid = (lo + hi) / 2;
      if (part && Math.abs(mid - (part.lo + part.hi) / 2) > half * 1.6) { out2.push(part); part = null; }
      if (!part) part = { x0: x, x1: x, lo, hi };
      else { part.x1 = x; part.lo = Math.min(part.lo, lo); part.hi = Math.max(part.hi, hi); }
    }
    if (part) out2.push(part);
    return out2;
  };

  // Where the first sharp goes is a different place in every clef, because
  // it is the same note in all of them: F. On a treble stave that is the
  // top line but one, and everything here is counted in those terms, so
  // each other clef is read and then lifted onto that ruler.
  //
  // Tenor is left out on purpose rather than guessed at: F falls twice on
  // that stave and which of the two an engraver uses is a convention, not
  // a calculation, and a key signature read off the wrong one is worse
  // than one not read at all.
  const LIFT = { treble: 0, bass: 2, alto: 1 };
  const lift = LIFT[kind] ?? 0;
  const pieces = [];
  for (const m of after.slice(at + 1).flatMap(split).map(measure)) {
    const wide = (m.x1 - m.x0 + 1) / sp;
    const tall = (m.hi - m.lo + 1) / sp;
    if (wide < 0.2 || wide > 1.25 || tall < 0.9 || tall > 3.2) break;
    pieces.push(deg((m.lo + m.hi) / 2) + lift);
  }
  if (!kind || kind === "tenor") return { kind, signature: null, clef };
  if (!pieces.length) return { kind, signature: { kind: "none", count: 0 }, clef };

  // A key signature is not a row of accidentals, it is *the* row: a sharp
  // three spaces under the one before it, then four over, then three under,
  // every time, in that order. So each mark after the first has somewhere it
  // has to be, and a mark that is not there is not part of the signature —
  // it is the first note, or a figure, or a smudge. Without this the first
  // note of a system with no time signature was counted as a second sharp.
  //
  // The steps between them rather than the places themselves, because a
  // flat is measured a degree high: its bowl sits on the line it names and
  // its stem goes up, so the middle of its ink is above the note it means.
  // The steps are the same either way, and the first mark only has to say
  // sharp or flat, which is a two-space difference and survives the bias.
  const sharp = Math.abs(pieces[0] - FIRST_SHARP) < Math.abs(pieces[0] - FIRST_FLAT);
  const want = sharp ? SHARP_SIGNATURE : FLAT_SIGNATURE;
  let count = 1;
  while (count < pieces.length && count < want.length
    && Math.abs((pieces[count] - pieces[count - 1]) - (want[count] - want[count - 1])) <= 1.2) count++;
  if (Math.abs(pieces[0] - (sharp ? FIRST_SHARP : FIRST_FLAT)) > 2) {
    return { kind, signature: { kind: "none", count: 0 }, clef };
  }
  return { kind, clef, first: +pieces[0].toFixed(2),
    signature: { kind: sharp ? "sharp" : "flat", count } };
}
