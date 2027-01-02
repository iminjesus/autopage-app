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
 * Whether the page that gets read is the cleaned one.
 *
 * Two kinds of page come through here and only one of them has a choice.
 *
 * A page whose notes came out of a music font can be read off its own
 * glyphs — where every note is, exactly, with no looking at pixels at
 * all. Cleaning such a page and reading the cleaning instead is strictly
 * worse, and a readable chart with a watermark on it came back looking
 * like a bad photocopy with rings drawn on it. So an export is never
 * read off the cleaning, however many staves the cleaning found.
 *
 * How much of a page is neither ink nor paper tells a scan from an export
 * — digital pages measured under one and a half per cent, scans seven and
 * up — but it is a margin, not a wall, and a dense chart with a watermark
 * across it came in at 3.21 against a scan's 4.04. The page itself settles
 * it: its notes came out of a font, so somebody exported it, so there is
 * nothing to clean up.
 *
 * A photograph has no glyphs. Its staves are of no use to the glyph
 * mover, and the cleaned page is not competing with the page — it is the
 * only way the page can be read at all. This asked the cleaning to find
 * at least as many staves as the page did unaided, which reads as a fair
 * contest and is not one. It also asked it the wrong way round once
 * before, demanding the cleaning beat the page outright: a photograph
 * taken in good light gives up all seven of its staves unaided, the
 * cleaner finds the same seven, and the page went to the glyph mover,
 * which looked for notes in a picture that has none. A clear photograph
 * was the one kind of photograph this could not move.
 *
 * The chart the worship team sent gave up four
 * staves as it stands and three once cleaned, so the cleaning was thrown
 * away, and with it every notehead, every chord symbol and the key. Four
 * staves found on that page, and nothing whatever moved on it. Three
 * staves moved is not four, and it is not none.
 */
export function readCleaned(tried, drawn) {
  return Boolean(tried && drawn && tried.staves.length);
}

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
  let mid = 0, ink = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    n++;
    const v = data[i];
    if (v < 200) ink++;
    if (v >= 60 && v < 200) mid++;
  }
  /**
   * Against the ink as well as against the page.
   *
   * Counting the soft pixels against the whole page asks how dense the
   * music is, not how it got there: a lead sheet is mostly white paper,
   * so a photograph of one comes in under a measure set by a photograph
   * of a page of Chopin, and is taken for an export. A worship team
   * photographs lead sheets. The chords on one were never even looked
   * for.
   *
   * Against the ink it is a question about the marks themselves, and the
   * answer does not depend on how many of them there are: every mark on
   * a photograph has a soft edge, and on an export almost none has.
   * Across every fixture here no export reaches 46 per cent and no
   * photograph falls below 55.
   *
   * Either answer is enough, and neither is the last word: a page whose
   * notes came out of a font is an export whatever its ink measures, and
   * that is settled where this is called.
   */
  return mid > n * 0.03 || mid > ink * 0.5;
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
export function hardCopy(data, cut, w, close = 0, bridge = true) {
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
    // Not for every reader: a line of lyrics is dense enough across enough
    // of the page to pass this test, and welding one into a single bar of
    // ink is the end of reading it as words. The stave finder wants it;
    // the word finder is given a copy made without it.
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
    const from = new Int32Array(h).fill(-1);
    const to = new Int32Array(h).fill(-1);
    const looks = new Uint8Array(h);
    for (let y = 0; bridge && y < h; y++) {
      let ink = 0, first = -1, last = -1;
      for (let x = 0; x < w; x++) {
        if (out[(y * w + x) * 4] !== 0) continue;
        ink++; if (first < 0) first = x; last = x;
      }
      from[y] = first; to[y] = last;
      looks[y] = last - first >= w * 0.4 && ink >= (last - first) * 0.45 ? 1 : 0;
    }
    /**
     * And a line is thin, which is the whole of what makes it a line.
     *
     * Every row of a system packed with beamed quavers has ink across
     * most of the page with gaps in it, which is the shape this is
     * looking for, so every row of it is filled in and the system comes
     * back a solid black bar a hundred rows deep. No stave lines in it,
     * so no stave: the third system of the chart the worship team sent
     * was lost exactly this way, and with it a quarter of the page.
     *
     * What tells a line from a band of music is not what any one row
     * looks like — they look the same — but how many rows in a row look
     * like it. A stave line and the blur around it ran ten to sixteen
     * rows on that page, every one of its twenty lines; the welded
     * system ran a hundred and seven.
     *
     * Most of what passes this test on a page of music is a stave line,
     * because a page of music is mostly staves, so the usual thickness
     * of these stretches is a line's thickness, measured off this page
     * rather than guessed. Twice that is not a line.
     */
    const runs = [];
    for (let y = 0; y < h;) {
      if (!looks[y]) { y++; continue; }
      let k = y;
      while (k < h && looks[k]) k++;
      runs.push([y, k - 1]);
      y = k;
    }
    const deep = runs.map(([a, z]) => z - a + 1).sort((a, z) => a - z);
    const usual = deep.length ? deep[deep.length >> 1] : 0;
    const thickest = Math.max(4, usual * 2);
    for (const [a, z] of runs) {
      if (z - a + 1 > thickest) continue;
      for (let y = a; y <= z; y++) {
        let prev = -1;
        for (let x = from[y]; x <= to[y]; x++) {
          if (out[(y * w + x) * 4] !== 0) continue;
          if (prev >= 0 && x - prev <= bridge) fill(y, prev, x);
          prev = x;
        }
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

  // The plain copy is the same ink with nothing done to it but the cut: no
  // gaps closed, no lines bridged. Both of those are repairs for a stave
  // line, and both are ruinous to a word. Closing five pixels of gap welds
  // "Let the morning find us" into one piece of ink thirty spaces long,
  // and bridging welds the whole line, so the word finder reads this copy
  // and the stave finder reads the other.
  //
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
      pixels: hardCopy(level, cut, w, close),
      plain: hardCopy(level, cut, w, 0, false) };
  }
  if (!asIs.length) return null;
  return { cut, slope: 0, staves: asIs, level: null, straightened: false, pixels: flat,
    plain: hardCopy(data, cut, w, 0, false) };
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

  // A notehead is an ellipse, and what is asked of it here is that a
  // rectangle inside it comes up solid. One rectangle is a poor stand-in
  // for an ellipse, and at the size a phone sends — eleven pixels to the
  // space — rounding decides the answer: half a pixel either way on the
  // box's height is a twelfth of the head. On a drawn bar of ten heads the
  // taller box found seven and the shorter found eight, and they were not
  // the same eight.
  //
  // So both are asked, and a head found by either is a head. They disagree
  // about which heads are hard, not about what a head is: every one of the
  // ten came back from one box or the other, and the clustering below puts
  // the two answers for one head together on its middle.
  //
  // Smaller boxes still were tried — four of them, and the boxes sized to
  // the head measured on the page rather than the engraver's, since a
  // photographed head is two thirds of a space through where an engraved
  // one is eight tenths. Neither paid: on a photographed piano score the
  // count did not move, and on the photographed menuet, where the engraved
  // original says where every note really is, what was taken for a note and
  // is not went from three to ten. They are left here as a measurement and
  // not as a change.
  const shapes = (opts.shapes ?? [[0.42, 0.30], [0.38, 0.23]]).map(([fw, fh]) => {
    const hw = Math.max(2, Math.round(sp * (opts.hw ?? fw)));
    const hh = Math.max(2, Math.round(sp * (opts.hh ?? fh)));
    return { hw, hh, need: (2 * hw + 1) * (2 * hh + 1) * (opts.solid ?? 0.92) };
  });

  // A beam fills the same box and goes on filling it for half a bar, so the
  // run of full boxes either side is what tells the two apart. A notehead is
  // a space and a bit wide; nothing a notehead is part of is wider than two.
  const widest = Math.round(sp * (opts.widest ?? 1.9));
  // And a head is as deep as a head. The shorter box is what a small stave
  // needs, and it is shallow enough that a quaver's hook comes up solid in
  // it: a drawn bar came back with a notehead in mid-air at the top of a
  // stem, and the hook the flag reader had found there was then read as
  // belonging to the other end of the stem and lost. A hook is about four
  // tenths of a space through where it is thickest, a notehead eight, so
  // the column through the middle has to be ink for two thirds of a space
  // whichever box found it.
  const deep = Math.max(2, Math.round(sp * 0.32));
  const tall = (x, y) => y >= deep && y + deep < bh
    && box(x, y - deep, x + 1, y + deep + 1) >= 2 * deep + 1;
  const hits = [];
  for (const { hw, hh, need } of shapes) {
    const full = (x, y) => x >= hw && y >= hh && x + hw < bw && y + hh < bh &&
      box(x - hw, y - hh, x + hw + 1, y + hh + 1) >= need;
    for (let y = hh; y < bh - hh; y++) {
      for (let x = Math.max(hw, afterClef); x < bw - hw; x++) {
        if (!full(x, y) || !tall(x, y)) continue;
        // How far the ink that this candidate is part of carries on, east
        // and west, measured by its own depth rather than by whether a
        // head-shaped box keeps coming up full.
        //
        // The box way has two faults and this has neither. A beam on a
        // photographed page rises a space in a bar, so a box slid along
        // one falls off it within a space and the beam measures narrower
        // than the notehead it lies on. And a note with an accidental
        // against it measures as wide as both together, so the sharp
        // before a note took the note with it.
        //
        // Depth tells all three apart where width cannot: a notehead is
        // about a space deep, a beam half of one, a pair of beams with
        // the gap closed about a space and a third, an accidental two and
        // a half, a stave line and a ledger line almost nothing. So the
        // walk carries on while the ink stays as deep as a notehead and
        // no deeper, and stops dead at the sharp.
        const deepEnough = Math.max(2, Math.round(sp * (opts.shallow ?? 0.6)));
        const deepest = Math.max(deepEnough + 1, Math.round(sp * (opts.deepest ?? 1.6)));
        const through = (cx) => {
          if (cx < 0 || cx >= bw || !ink[y * bw + cx]) return 0;
          let a = y; while (a > 0 && ink[(a - 1) * bw + cx]) a--;
          let z = y; while (z < bh - 1 && ink[(z + 1) * bw + cx]) z++;
          return z - a + 1;
        };
        // Deep ink stops the walk, but a stem does not: it is a spike a
        // sixth of a space across, and every beam is nailed to one. A
        // walk that stopped at the first stem measured a beam as narrow
        // as a notehead, and the junction where the two meet came back as
        // a note — four of them in one bar of the photographed boogie.
        // So a deep patch narrower than a third of a space is stepped
        // over, and a wider one — an accidental — ends the walk.
        const spike = Math.max(1, Math.round(sp * (opts.spike ?? 0.33)));
        const walk = (dir) => {
          let n = 0;
          while (n < widest) {
            const d = through(x + dir * (n + 1));
            if (d < deepEnough) break;
            if (d > deepest) {
              let over = 1;
              while (over <= spike) {
                const e = through(x + dir * (n + 1 + over));
                if (e <= deepest) break;
                over++;
              }
              if (over > spike) break;
              n += over;
              continue;
            }
            n++;
          }
          return n;
        };
        const l = walk(-1), r = walk(1);
        if (l + r + 1 >= widest) continue;
        hits.push({ x: x + (r - l) / 2, y, run: l + r + 1 });
      }
    }
  }

  // Asked a different way, and dropped: where a notehead *can* be.
  //
  // The box above asks a yes-or-no question — is this rectangle solid ink
  // — and the thought was that a gentler question, asked only at the
  // heights a notehead can sit at, would find the heads it says no to: is
  // the ink here *gathered*, full in the middle and thinning out around
  // the edge. With a guard against clefs (four spaces deep, not one) and
  // against beams (a notehead is a space and a bit across), it read
  // twenty-six more noteheads off a photographed piano score and cost
  // nothing on the photographed menuet or the lead sheet.
  //
  // Then the twenty-nine marks it alone had found were printed out, and
  // they are not noteheads. Every one sits in a thicket — two beams a
  // space apart with a stem through them, a stave line crossing a stem,
  // the corner where a beam meets a bar line — and inside a thicket ink
  // is gathered everywhere. A page of music is mostly thicket, so a
  // question that says yes inside one says yes too often.
  //
  // It is left out rather than tuned, because the count it added was the
  // wrong measurement: now that stage four draws what it reads, a note
  // that is not there is worse than a note that is missed.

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
  const across = sp * (opts.across ?? 0.9), apart = sp * (opts.apart ?? 0.85);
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

  /**
   * Whether there is a ledger line under a note that needs one.
   *
   * This looks four and a half spaces above the stave and four and a half
   * below, which is where the notes are, and it is also where the chord
   * symbols are, and the lyrics, and on a Korean hymn the syllables are
   * full of circles: the o of 이, the bowl of 요, the ring of 하. Every
   * one of them is a notehead by shape, sits on the grid as often as not
   * at this size, and was moved two degrees up and given a stem. On the
   * chart the worship team sent that is what the smearing was: the G of
   * the third chord with a crotchet drawn through it, the B of the Bm7
   * with another, and a line of lyrics underneath wearing stems.
   *
   * What a note out there has and a letter has not is a ledger line. The
   * space just outside the stave needs none — a note sitting in it hangs
   * off the top or bottom line — so the rule starts at the first ledger
   * position, degree ten above and degree minus two below.
   *
   * And it looks for the line beside the head, not under it. Under it is
   * the head's own ink: a note in the space at degree eleven has its
   * bottom edge on degree ten, so asking whether there is ink along
   * degree ten where the head is asks whether the head is there, which
   * it is, and every chord symbol in the band passed. A ledger line is
   * drawn wider than the note it carries and sticks out both sides. A
   * letter sticks out of nothing.
   */
  const ledgered = (px, py) => {
    const y = Math.round(py);
    // Thin ink, because a letter is wider than a notehead and the ink
    // beside a false head at this height is the letter's own body. A
    // ledger line is a line: as thick as the stave's own lines and no
    // thicker, wherever you cut it.
    const thin = Math.max(3, Math.round(sp * (opts.thin ?? 0.35)));
    const inked = (from, to) => {
      for (let x = Math.round(from); x <= Math.round(to); x++) {
        if (x < 0 || x >= w) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h || data[(yy * w + x) * 4] >= 128) continue;
          let a = yy; while (a > 0 && data[((a - 1) * w + x) * 4] < 128) a--;
          let z = yy; while (z < h - 1 && data[((z + 1) * w + x) * 4] < 128) z++;
          if (z - a + 1 <= thin) return true;
        }
      }
      return false;
    };
    const from = opts.ledgerFrom ?? 0.6, to = opts.ledgerTo ?? 1.05;
    const left = inked(px - sp * to, px - sp * from);
    const right = inked(px + sp * from, px + sp * to);
    return opts.bothSides === false ? (left || right) : (left && right);
  };

  // A notehead sits on the grid: on a line or in a space, never between.
  const snap = opts.snap ?? 0.1;
  const out = [];
  for (const k of kept) {
    const ty = (k.y + top) / scale;
    const exact = (staff.bottom - ty) / staff.half;
    const degree = Math.round(exact);
    if (Math.abs(exact - degree) > snap * 2) continue;
    // Which ledger line this note would be carried by, and where it is —
    // measured from the note itself, not from the stave.
    //
    // Asking at the height the stave's own geometry puts degree -2 was
    // the first way and on a photograph it asks in the wrong place: the
    // five lines the reader reports are straight, the stave on the paper
    // bows, and three or four pixels out is enough to land the question
    // inside the notehead, where the ink is a head thick and nothing
    // reads as a line. The note's own middle is known to the pixel, and
    // its ledger is either through it or half a space away.
    const needs = degree >= 10 || degree <= -2;
    if (needs && opts.ledgers !== false) {
      // Which degree carries it: its own when it sits on a ledger, the
      // next one in towards the stave when it sits in the space beyond.
      const carries = degree % 2 === 0 ? degree
        : degree <= -2 ? degree + 1 : degree - 1;
      // And where that is, counting from the note: a degree up the page
      // is half a space *less* y.
      const at = k.y + top - (carries - degree) * staff.half * scale;
      if (!ledgered(k.x + x0, at)) continue;
    }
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
/**
 * How big a key signature's mark is allowed to be.
 *
 * An engraved sharp is about a space wide and two and a half tall, and
 * these were cut close around that: a quarter over for the width, and
 * three and a fifth for the height. A hand-copied lead sheet of the
 * user's own missed its key for exactly that reason — the sharp after
 * the clef on its third stave sits at degree eight, where the first
 * sharp of a key signature belongs, and measures 1.34 spaces across. It
 * was thrown out for being nine hundredths of a space too wide, the
 * stave read as C major, and a page in G was moved to D.
 *
 * A hand does not draw to a quarter of a space. The widths that page
 * writes are 1.27, 1.34 and 1.49, so the room has to go to a space and
 * a half. The heights it writes go past three and a fifth as well, but
 * those are marks that have run into a note above or a stem below, and
 * letting a whole crotchet count as a sharp is a worse trade than
 * missing one stave: a page is read by the vote of all its staves, and
 * a stave that misses says nothing rather than something wrong.
 */
const WIDEST = 1.5;
const TALLEST = 3.6;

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
    // How far it may grow is the stave's own business too. Five rows was
    // enough for a page scanned at the size it was printed; a page built
    // from a small picture is drawn several times the size it was taken
    // at, which makes a stave line ten rows thick and more, and the rows
    // left over put ink in every column of the stave. The whole stave
    // then comes through as one mark with no clef in it, and three staves
    // of four on the hymn this was found on read nothing at all. Growth
    // still stops at the first row that is not mostly ink the whole way
    // across, so the cap only ever has to be generous.
    const far = Math.max(5, Math.round(sp * 0.35));
    for (const dir of [-1, 1]) {
      for (let k = 0; k <= far; k++) {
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
    if ((m.x1 - m.x0 + 1) <= sp * WIDEST) return [m];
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
  const boxes = [];
  // And what stopped the reading, which is the mark the signature must not
  // run into: the time signature, or the first note when there is none.
  let stop = null;
  for (const m of after.slice(at + 1).flatMap(split).map(measure)) {
    const wide = (m.x1 - m.x0 + 1) / sp;
    const tall = (m.hi - m.lo + 1) / sp;
    if (wide < 0.2 || wide > WIDEST || tall < 0.9 || tall > TALLEST) { stop = m; break; }
    pieces.push(deg((m.lo + m.hi) / 2) + lift);
    boxes.push(m);
  }

  /**
   * And where they stand, which is the one thing a reader can say about a
   * key signature that a writer needs.
   *
   * Everything above answers what the signature is — how many, sharp or
   * flat. To put another one in its place somebody has to know where this
   * one is: where to rub out from, how wide it runs, and where the music
   * it must not touch begins. The marks have been measured already, in
   * pixels, so this only keeps what was measured instead of throwing it
   * away, and gives it back in the page's own units.
   *
   * With no marks at all there is still a place: just after the clef, in
   * front of whatever comes next. A page in C that is going to three
   * sharps needs that place as much as a page in D does.
   */
  const where = (n) => {
    const used = boxes.slice(0, n);
    const x0 = used.length ? used[0].x0 : clef.x1 + sp * 0.4;
    const x1 = used.length ? used[used.length - 1].x1 : x0;
    /**
     * And where what comes next begins — the mark itself, not the first
     * note after it.
     *
     * A time signature stands between the key and the music on most
     * systems, and it is not a note, so a reader looking for the next
     * notehead looks straight past it and says there is room all the way
     * there. On this page that put three sharps where one sharp and half
     * a 3/4 had been: the sharps were drawn over the time signature, and
     * reading the stave back afterwards found no key signature at all,
     * because what was there was two drawings on top of each other.
     *
     * The reading above already found that mark: it is the one that
     * stopped it. Either the next signature mark that was not used, or
     * the mark the loop broke on, or — if the loop ran out — the first
     * note, and failing that a couple of spaces on.
     */
    const next = boxes[n] ?? stop;
    const note = heads.find((hd) => hd.x * scale > x1 + sp * 0.3);
    return { keyX: x0 / scale, keyW: Math.max(0, x1 - x0) / scale,
      // A quarter space short of it, so the two are not touching.
      musicStartX: next ? next.x0 / scale - staff.space * 0.25
        : note ? note.x - staff.space * 0.9 : (x1 + sp * 2.5) / scale };
  };

  if (!kind || kind === "tenor") return { kind, signature: null, clef, ...where(0) };
  if (!pieces.length) return { kind, signature: { kind: "none", count: 0 }, clef, ...where(0) };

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
    return { kind, signature: { kind: "none", count: 0 }, clef, ...where(0) };
  }
  return { kind, clef, first: +pieces[0].toFixed(2),
    signature: { kind: sharp ? "sharp" : "flat", count }, ...where(count) };
}

/**
 * The rows a stave's own lines are on, measured rather than assumed.
 *
 * Three rows is a generous allowance for a line on an engraved page and far
 * too few on a photocopy, where the line is laid down four rows thick and
 * fading. Each line is grown from its middle for as long as the row is
 * still mostly ink the whole way across the stave, which on that strip of
 * the page is what only a stave line ever is: a beam is as dark but it is
 * not touching a line, and a word is not that dark.
 */
export function lineRows(data, w, h, scale, staff) {
  const out = new Uint8Array(h);
  const x0 = Math.max(0, Math.round(staff.x0 * scale));
  const x1 = Math.min(w - 1, Math.round(staff.x1 * scale));
  if (x1 - x0 < 8) return out;
  const across = x1 - x0 + 1;
  const ink = (y) => {
    let n = 0;
    for (let x = x0; x <= x1; x++) if (data[(y * w + x) * 4] < 128) n++;
    return n / across;
  };
  for (const l of staff.lines) {
    const at = Math.round(l.y * scale);
    if (at < 0 || at >= h) continue;
    let peak = 0;
    for (let k = -1; k <= 1; k++) if (at + k >= 0 && at + k < h) peak = Math.max(peak, ink(at + k));
    const keep = Math.max(0.25, peak * 0.4);
    const far = Math.max(5, Math.round(staff.space * scale * 0.35));
    for (const dir of [-1, 1]) {
      for (let k = 0; k <= far; k++) {
        const r = at + dir * k;
        if (r < 0 || r >= h) break;
        if (k > 1 && ink(r) < keep) break;
        out[r] = 1;
      }
    }
  }
  return out;
}

/**
 * Which ink on a photograph is lettering.
 *
 * A PDF exported from notation software says so: every mark carries a font
 * and a string, and the lyrics, the dynamics and the chord symbols are
 * pinned while the notes move. A photograph says nothing at all. Move a
 * page without knowing and the words go down a step with the notes, which
 * is the one thing that cannot be allowed to happen to a hymn sheet.
 *
 * What gives it away is the baseline. Letters stand side by side on one,
 * and they are the only thing on a page of music that does: a notehead's
 * bottom is wherever its pitch puts it, a stem's is wherever its beam
 * leaves it. So the question is not "is this mark a letter" — at this size,
 * on this paper, that is unanswerable — but "do several marks stand on the
 * same line", which is a question about a whole row at once and survives
 * any amount of blur.
 *
 * Two things can stand on a common row and not be words. A run of noteheads
 * at the same pitch: rejected because they are solid, and because they are
 * all exactly the same size, which letters never are. And the stave's own
 * lines, which are taken out first.
 *
 * Returns a box per word, in points: { x, ty, w, h, marks, baseline }.
 */
export function findWords(data, w, h, scale, staves, heads = []) {
  if (!staves.length) return [];
  const spaces = staves.map((s) => s.space * scale).sort((a, b) => a - b);
  const sp = spaces[spaces.length >> 1];
  if (sp < 6) return [];

  // Nothing between a stave's top and bottom line is a word. Chord symbols
  // go above it, lyrics and dynamics below it, and the five lines in
  // between are the one part of the page that is music by definition. So
  // the stave is cut out of the search altogether — which also takes out
  // its own lines, and those are what would otherwise weld every notehead
  // on a system into a single blob the width of the page.
  //
  // Leaving the stave in was the first try and it was no use: the lines cut
  // every stem into four pieces, each of them ending on a line, so four
  // stems made a row of twelve marks standing on a common bottom and the
  // first bar of music read as a word. The cut is also what the test below
  // is measured against — a mark that touches its edge is standing on the
  // stave — so the two go together.
  const skip = new Uint8Array(h);
  for (const st of staves) {
    const rows = lineRows(data, w, h, scale, st);
    for (let y = 0; y < h; y++) if (rows[y]) skip[y] = 1;
    const from = Math.max(0, Math.round((st.top - st.space * 0.25) * scale));
    const to = Math.min(h - 1, Math.round((st.bottom + st.space * 0.25) * scale));
    for (let y = from; y <= to; y++) skip[y] = 1;
  }

  // Blobs of touching ink, found in one pass with the labels merged as they
  // meet. A letter is one of these; so is a notehead, a stem and a slur,
  // and the ones that are too big to be a letter are dropped on sight.
  const label = new Int32Array(w * h);
  const parent = [0];
  const root = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const join = (a, b) => { a = root(a); b = root(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); return Math.min(a, b); };
  for (let y = 0; y < h; y++) {
    if (skip[y]) continue;
    const up = skip[y - 1] ? -1 : (y - 1) * w;
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4] >= 128) continue;
      const i = y * w + x;
      let at = 0;
      if (x > 0 && label[i - 1]) at = label[i - 1];
      if (up >= 0) {
        for (let k = -1; k <= 1; k++) {
          const j = up + x + k;
          if (x + k < 0 || x + k >= w || !label[j]) continue;
          at = at ? join(at, label[j]) : label[j];
        }
      }
      if (!at) { at = parent.length; parent.push(at); }
      label[i] = at;
    }
  }

  // Each blob's box, and how much of that box it fills.
  const box = new Map();
  for (let y = 0; y < h; y++) {
    if (skip[y]) continue;
    for (let x = 0; x < w; x++) {
      const l = label[y * w + x];
      if (!l) continue;
      const r = root(l);
      const b = box.get(r);
      if (!b) box.set(r, { x0: x, x1: x, y0: y, y1: y, ink: 1 });
      else {
        if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x;
        if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
        b.ink++;
      }
    }
  }

  // A letter is between a sixth of a space and two spaces each way. Below
  // that it is paper dirt; above it, a slur, a beam, a clef or a stem.
  //
  // And it does not run into the stave. Cutting the stave out leaves the
  // stub of everything that was standing on it — the top of a clef, the
  // top of a key signature's sharp, the last few pixels of four stems, all
  // of them ending on the same row because the stave is where they were
  // cut. Those made as convincing a baseline as a word does, and no
  // measurement of the stub itself says otherwise, because the stub really
  // is the size and shape of a letter.
  //
  // What says otherwise is that the ink carries on into the stave. A word
  // never does: there is a gap under the chord symbols and over the lyrics
  // on every page ever engraved, because otherwise you could not read
  // either. So a mark touching the edge of the cut is part of something on
  // the stave, and the stave is music.
  const marks = [];
  for (const b of box.values()) {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    if (bh < sp * 0.25 || bh > sp * 3.2 || bw < sp * 0.1 || bw > sp * 6) continue;
    // Wide is allowed; wide and hollow is not. A word joined up by a worn
    // copier comes back as one blob — "Ped." on the scan this was written
    // for is a single piece of ink four spaces across, and "turned" is
    // four as well — so a flat width limit threw away every long word on
    // the page. What is also wide out here is a slur, a tie and a hairpin,
    // and those are a line: a tenth of their own box is ink, where a word
    // is a third of it.
    if (bw > sp * 2.6 && b.ink / (bw * bh) < 0.25) continue;
    if (bw * bh < sp * sp * 0.08 || b.ink < 10) continue;
    if (skip[b.y0 - 1] || skip[b.y1 + 1]) continue;
    // And a mark with a notehead in it is a note. Above a stave that is
    // what the ledger lines are: short level strokes, several of them at
    // one height, which is the very shape this is looking for.
    if (heads.some((hd) => hd.x * scale >= b.x0 - 1 && hd.x * scale <= b.x1 + 1
      && hd.ty * scale >= b.y0 - 1 && hd.ty * scale <= b.y1 + 1)) continue;
    marks.push({ ...b, w: bw, h: bh, fill: b.ink / (bw * bh) });
  }
  if (marks.length < 3) return [];

  // A baseline is a row that several marks stand on. Nothing else on the
  // page is that: notes stand where their pitch puts them.
  const near = Math.max(1, Math.round(sp * 0.16));
  const stand = new Int32Array(h);
  for (const m of marks) stand[m.y1]++;
  const rows = [];
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let k = -near; k <= near; k++) if (y + k >= 0 && y + k < h) n += stand[y + k];
    rows.push(n);
  }

  // The rows worth calling a baseline: a local best, with at least three
  // marks on it. Every mark then goes to the nearest of those rather than
  // to whichever was looked at first, because a greedy pass lets a row of
  // stem ends two pixels away steal a letter from the line of words it
  // belongs to — which is how a chord symbol went missing while the stems
  // under it were called a word.
  const peaks = [];
  for (let y = 0; y < h; y++) {
    if (rows[y] < 2) continue;
    let best = true;
    for (let k = -near; k <= near; k++) {
      if (y + k < 0 || y + k >= h || k === 0) continue;
      if (rows[y + k] > rows[y] || (rows[y + k] === rows[y] && y + k < y)) { best = false; break; }
    }
    if (best) peaks.push(y);
  }
  const mine = new Map(peaks.map((y) => [y, []]));
  for (const m of marks) {
    let at = -1, gap = near + 1;
    for (const y of peaks) {
      const d = Math.abs(m.y1 - y);
      if (d < gap) { gap = d; at = y; }
    }
    if (at >= 0) mine.get(at).push(m);
  }

  const words = [];
  const used = new Set();
  for (const [y, on] of mine) {
    if (on.length < 2) continue;
    // Marks that are all exactly alike are not letters.
    //
    // Letters differ: that is what makes them letters. Four stems standing
    // above a stave are the same two pixels wide and the same twenty tall
    // as each other, because a stem has one length, and so are the two dots
    // of a repeat or a row of noteheads at one pitch. If nothing in a row
    // varies by more than a fifth in either direction, it is one thing
    // printed several times, and printing is not writing.
    const vary = (k) => {
      const v = on.map((m) => m[k]).sort((a, b) => a - b);
      return (v[v.length - 1] - v[0]) / (v[v.length >> 1] || 1);
    };
    // Four at least, before sameness means anything: a chord symbol is one
    // letter and two of them side by side are as alike as two stems.
    if (on.length >= 4 && vary("w") < 0.2 && vary("h") < 0.2) continue;
    const fill = on.reduce((a, m) => a + m.fill, 0) / on.length;
    if (fill > 0.8 && vary("w") < 0.5) continue;
    // Letters that are touching are one word; a gap wider than a space ends it.
    on.sort((a, b) => a.x0 - b.x0);
    let run = null;
    const close = () => { if (run && run.marks >= 1) words.push(run); run = null; };
    for (const m of on) {
      used.add(m);
      if (run && m.x0 - run.x1 <= sp * 0.9) {
        run.x1 = Math.max(run.x1, m.x1);
        run.y0 = Math.min(run.y0, m.y0);
        run.y1 = Math.max(run.y1, m.y1);
        run.marks++;
      } else {
        close();
        run = { x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, marks: 1, baseline: y };
      }
    }
    close();
  }

  /**
   * And a figure raised off the end of a word is part of it.
   *
   * Words are gathered by the line their letters stand on, which is what
   * tells writing from music: notes stand where their pitch puts them,
   * and only letters share a floor. But a chart raises the figure of a
   * seventh clear of that floor — the 7 of a Bm7 is set small and lifted
   * off the m — so it stands on no line anybody else stands on, joins no
   * word, and is thrown away here, before a single symbol has been read.
   * Every seventh on the hymn the worship team sent went that way.
   *
   * The gathering is not changed: a raised figure still begins no word,
   * because it is not writing on its own. What is thrown away is offered
   * once to the word it would have been raised off — one that is taller
   * than it, standing at or just before it, with its own floor below the
   * figure's. Nothing new appears on the page; a word that had such a
   * figure beside it is simply the size it always was.
   */
  // The size a word is, before anything is added to the top of it: what
  // tells a chord symbol from a title is how tall it is, and a symbol
  // that has just been given its raised 7 is taller than its neighbours
  // through no fault of its own. Measured from the line it stands on.
  for (const r of words) r.body = r.y1 - r.y0 + 1;
  /**
   * And where the figures line up with each other, they make a row that
   * looks like writing and is not.
   *
   * Chord symbols on a line share a floor, and so do the figures raised
   * off them: four sevenths along one system stand at four heights that
   * are the same height. That is the very test that says "these are
   * letters", so the figures are gathered into a row of their own and
   * come out as symbols — a page of sevenths standing over the chords
   * they were lifted from.
   *
   * What gives them away is the same thing as before: every one of them
   * is small, and every one of them stands hard against a bigger word
   * on the line below, raised off its floor. A real symbol does not.
   */
  const gone = new Set();
  for (const u of words) {
    if (gone.has(u)) continue;
    const small = u.y1 - u.y0 + 1;
    let best = null;
    let gap = Infinity;
    for (const r of words) {
      if (r === u || gone.has(r)) continue;
      const tall = r.body ?? (r.y1 - r.y0 + 1);
      if (small > tall * 0.8) continue;
      if (u.y1 >= r.y1 - tall * 0.25 || u.y1 < r.y0) continue;
      if (u.x0 < r.x0) continue;
      const d = Math.max(0, u.x0 - r.x1);
      if (u.x0 - r.x1 > sp * 0.5 || d >= gap) continue;
      gap = d;
      best = r;
    }
    if (!best) continue;
    gone.add(u);
    best.raised = best.raised
      ? { x0: Math.min(best.raised.x0, u.x0), x1: Math.max(best.raised.x1, u.x1),
          y0: Math.min(best.raised.y0, u.y0), y1: Math.max(best.raised.y1, u.y1) }
      : { x0: u.x0, x1: u.x1, y0: u.y0, y1: u.y1 };
    best.x1 = Math.max(best.x1, u.x1);
    best.y0 = Math.min(best.y0, u.y0);
    best.marks += u.marks;
  }
  if (gone.size) {
    const keep = words.filter((r) => !gone.has(r));
    words.length = 0;
    words.push(...keep);
  }

  for (const m of marks) {
    if (used.has(m)) continue;
    let best = null;
    let gap = Infinity;
    for (const r of words) {
      const tall = r.y1 - r.y0 + 1;
      // Smaller than the word, raised off its floor, and not so high as
      // to have cleared its head altogether.
      if (m.h > tall * 0.8) continue;
      if (m.y1 >= r.y1 - tall * 0.25 || m.y1 < r.y0) continue;
      if (m.x0 < r.x0) continue;
      const d = Math.max(0, m.x0 - r.x1);
      if (m.x0 - r.x1 > sp * 0.5 || d >= gap) continue;
      gap = d;
      best = r;
    }
    if (!best) continue;
    // Where it was is kept with it. Reading a raised figure as part of
    // one shape with the quality under it means comparing against a
    // drawing of both together, and how far along and how high a chart
    // sets the figure is the chart's business. Handing on the box it
    // came in lets the two be read one at a time, each against the
    // letters and figures it could be.
    globalThis.__lift = (globalThis.__lift ?? 0) + 1;
    best.raised = best.raised
      ? { x0: Math.min(best.raised.x0, m.x0), x1: Math.max(best.raised.x1, m.x1),
          y0: Math.min(best.raised.y0, m.y0), y1: Math.max(best.raised.y1, m.y1) }
      : { x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1 };
    best.x1 = Math.max(best.x1, m.x1);
    best.y0 = Math.min(best.y0, m.y0);
    best.marks++;
  }

  return words.map((r) => ({
    x: r.x0 / scale, ty: r.y0 / scale,
    w: (r.x1 - r.x0 + 1) / scale, h: (r.y1 - r.y0 + 1) / scale,
    marks: r.marks, baseline: r.baseline / scale,
    body: (r.body ?? (r.y1 - r.y0 + 1)) / scale,
    raised: r.raised ? {
      x: r.raised.x0 / scale, ty: r.raised.y0 / scale,
      w: (r.raised.x1 - r.raised.x0 + 1) / scale,
      h: (r.raised.y1 - r.raised.y0 + 1) / scale,
    } : null,
  })).sort((a, b) => a.ty - b.ty || a.x - b.x);
}
