// The page finder, which is the piece of this app that can hand somebody a
// photograph of their own table.
//
// A photograph of a score goes through three transformations before it is a
// PDF page, and each of them fails quietly. A corner off by a few per cent
// crops the last bar of a line. A homography solved with the wrong sign
// mirrors the page, which is obvious. A homography solved with two corners
// swapped folds it through itself, which on a dense score is not obvious at
// all until somebody is on a stand in front of a congregation.
//
// So the arithmetic is checked here rather than by looking at it, against
// pictures built on purpose: a page at a known angle, under a known shadow,
// with content whose straightness can be measured. None of it needs a
// browser.
import {
  grey, blur, peak, otsu, biggest, quad, area, convex, findPage,
  shrink, homography, warp, warpBand, pageMap, pageShape, pagePoints, flatten,
  edgeStep, DETECT_EDGE, PAGE_EDGE, INK_FLOOR, PAGE_SOLID, PAPER_REACH,
  PAGE_STEP, STEP_SAMPLES,
} from "../photo-page.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---------------------------------------------------------------- building

/** A blank RGBA frame at one grey level. */
function frame(w, h, level) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    d[p] = d[p + 1] = d[p + 2] = level;
    d[p + 3] = 255;
  }
  return d;
}

/** Is a point inside a polygon — written out here rather than imported, so
 *  the fixtures do not lean on the thing under test. */
function inside(pts, x, y) {
  let on = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) &&
        x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) on = !on;
  }
  return on;
}

/**
 * A photograph of a page: the quadrilateral `pts` (in pixels) filled with
 * whatever `ink(u, v)` says for page coordinates 0..1, on a dark background,
 * optionally under a light that falls off across the frame.
 */
function photo(w, h, pts, ink, { back = 40, fall = 0 } = {}) {
  const d = frame(w, h, back);
  const m = homography(pts, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  if (!m) throw new Error("fixture has no homography");
  const [a, b, c, e, f, g, p, q] = m;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(pts, x + 0.5, y + 0.5)) continue;
      const den = p * (x + 0.5) + q * (y + 0.5) + 1;
      const u = (a * (x + 0.5) + b * (y + 0.5) + c) / den;
      const v = (e * (x + 0.5) + f * (y + 0.5) + g) / den;
      const light = 1 - fall * (x / w);
      const val = ink(u, v) * light;
      const o = (y * w + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = val < 0 ? 0 : val > 255 ? 255 : val;
    }
  }
  return d;
}

/** Five evenly spaced staff lines across the page, as a score has. */
const staff = (u, v) => {
  for (let i = 0; i < 5; i++) {
    const at = 0.3 + i * 0.06;
    if (Math.abs(v - at) < 0.008 && u > 0.08 && u < 0.92) return 20;
  }
  return 245;
};

// ------------------------------------------------------------- the pieces

{
  const d = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
  const g = grey(d, 2, 1);
  check(near(g[0], 255, 0.01) && near(g[1], 0, 0.01), `white is 255 and black is 0: ${g[0].toFixed(1)}, ${g[1].toFixed(1)}`);
}
{
  // Luminance is weighted, not an average: green reads far brighter than blue.
  const d = new Uint8ClampedArray([0, 255, 0, 255, 0, 0, 255, 255]);
  const g = grey(d, 2, 1);
  check(g[0] > g[1] * 4, `green reads brighter than blue: ${g[0].toFixed(0)} vs ${g[1].toFixed(0)}`);
}
{
  const flat = new Float32Array(64).fill(100);
  const out = blur(flat, 8, 8, 3);
  let worst = 0;
  for (const v of out) worst = Math.max(worst, Math.abs(v - 100));
  check(worst < 0.001, `a flat field survives a blur unchanged: off by ${worst.toExponential(1)}`);
}
{
  // A blur with a radius this large is where a naive loop would have been
  // quadratic; the sliding sum has to give the same answer at the border.
  const ramp = new Float32Array(400);
  for (let i = 0; i < 400; i++) ramp[i] = (i % 20) * 12;
  const out = blur(ramp, 20, 20, 9);
  const mid = out[10 * 20 + 10];
  check(near(mid, 114, 8), `a horizontal ramp blurs to its mean: ${mid.toFixed(1)}`);
  check(out.every((v) => Number.isFinite(v)), "no NaN at the edges of a wide blur");
}
{
  // A dark bar on a bright field: a maximum looks across it, a mean does not.
  const w = 40, h = 1;
  const src = new Float32Array(w * h).fill(200);
  for (let x = 18; x < 23; x++) src[x] = 20;
  const maxed = peak(src, w, h, 6);
  check(maxed[20] === 200, `a maximum reads paper through a stroke: ${maxed[20]}`);
  const meaned = blur(src, w, h, 6);
  check(meaned[20] < 150, `where a mean reads the stroke itself: ${meaned[20].toFixed(0)}`);
  const tooShort = peak(src, w, h, 1);
  check(tooShort[20] === 20, `a reach shorter than the stroke cannot: ${tooShort[20]}`);
}
{
  // Two dimensions, and the borders, where a deque is easy to get wrong.
  const w = 9, h = 9;
  const src = new Float32Array(w * h).fill(10);
  src[4 * w + 4] = 99;
  const out = peak(src, w, h, 2);
  check(out[4 * w + 4] === 99, "a peak keeps its own value");
  check(out[2 * w + 2] === 99 && out[6 * w + 6] === 99, "and spreads to the corners of its reach");
  check(out[0] === 10 && out[w * h - 1] === 10, "but no further");
  check(out.every((v) => v === 10 || v === 99), "and invents nothing in between");
}
{
  const flat = new Float32Array(64).fill(7);
  check(peak(flat, 8, 8, 3).every((v) => v === 7), "a flat field survives a maximum unchanged");
  check(peak(flat, 8, 8, 0).every((v) => v === 7), "and a reach of nothing is a copy");
}
{
  const g = new Float32Array(200);
  for (let i = 0; i < 100; i++) g[i] = 30;
  for (let i = 100; i < 200; i++) g[i] = 220;
  const t = otsu(g);
  check(t > 30 && t < 220, `otsu cuts between the two populations: ${t}`);
}
{
  // Lopsided populations are the real case: a page is most of the frame.
  const g = new Float32Array(1000);
  for (let i = 0; i < 850; i++) g[i] = 235;
  for (let i = 850; i < 1000; i++) g[i] = 45;
  const t = otsu(g);
  check(t > 45 && t < 235, `otsu still cuts when the page is most of the picture: ${t}`);
}
{
  const w = 20, h = 20;
  const bright = new Uint8Array(w * h);
  for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) bright[y * w + x] = 1;  // 100
  for (let y = 15; y < 18; y++) for (let x = 15; x < 18; x++) bright[y * w + x] = 1; // 9
  const got = biggest(bright, w, h);
  check(got.count === 2, `two blobs are counted as two: ${got.count}`);
  check(got.size === 100, `the larger one is the one returned: ${got.size}`);
}
{
  const bright = new Uint8Array(16);
  const got = biggest(bright, 4, 4);
  check(got.id < 0 && got.size === 0, "an empty picture has no blob at all");
}
{
  // A diamond: its corners are the four points of the diamond, and the
  // extreme-sum trick has to find them in the right order.
  const w = 21, h = 21;
  const comp = new Int32Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (Math.abs(x - 10) + Math.abs(y - 10) <= 8) comp[y * w + x] = 0;
  }
  const pts = quad(comp, 0, w, h);
  check(!!pts && pts.length === 4, "a diamond yields four corners");
  check(convex(pts), "and they are convex");
  const sums = pts.map((p) => p.x + p.y);
  check(sums[0] === Math.min(...sums) && sums[2] === Math.max(...sums),
    `in top-left, top-right, bottom-right, bottom-left order: ${pts.map((p) => `${p.x},${p.y}`).join(" ")}`);
}
{
  const square = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  check(near(area(square), 1, 1e-9), `the unit square has area 1: ${area(square)}`);
  check(convex(square), "a square is convex");
  const bowtie = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }];
  check(!convex(bowtie), "a bowtie is refused");
  const line = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }];
  check(!convex(line), "and so are four collinear points");
}

// ------------------------------------------------------------ the algebra

{
  const unit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const m = homography(unit, unit);
  check(!!m, "a map to itself can be solved");
  check(near(m[6], 0, 1e-9) && near(m[7], 0, 1e-9), `with no perspective term: ${m[6].toExponential(1)}, ${m[7].toExponential(1)}`);
  check(near(m[0], 1, 1e-9) && near(m[4], 1, 1e-9) && near(m[2], 0, 1e-9),
    "and it is the identity");
}
{
  // Every solved map must put the four corners exactly where it was told to.
  const from = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 140 }, { x: 0, y: 140 }];
  const to = [{ x: 31, y: 12 }, { x: 290, y: 44 }, { x: 263, y: 365 }, { x: 8, y: 301 }];
  const m = homography(from, to);
  check(!!m, "a perspective map can be solved");
  let worst = 0;
  for (let i = 0; i < 4; i++) {
    const { x: u, y: v } = from[i];
    const den = m[6] * u + m[7] * v + 1;
    worst = Math.max(worst,
      Math.abs((m[0] * u + m[1] * v + m[2]) / den - to[i].x),
      Math.abs((m[3] * u + m[4] * v + m[5]) / den - to[i].y));
  }
  check(worst < 1e-6, `and it lands every corner where asked: worst ${worst.toExponential(1)}`);

  // Forwards then back is the identity, at points that are not corners —
  // which is what says the interior is right and not just the fit.
  const back = homography(to, from);
  check(!!back, "the inverse map can be solved too");
  let off = 0;
  for (const [u, v] of [[25, 30], [70, 110], [50, 70], [99, 1]]) {
    const d1 = m[6] * u + m[7] * v + 1;
    const x = (m[0] * u + m[1] * v + m[2]) / d1;
    const y = (m[3] * u + m[4] * v + m[5]) / d1;
    const d2 = back[6] * x + back[7] * y + 1;
    off = Math.max(off,
      Math.abs((back[0] * x + back[1] * y + back[2]) / d2 - u),
      Math.abs((back[3] * x + back[4] * y + back[5]) / d2 - v));
  }
  check(off < 1e-6, `and composing them returns the interior unmoved: worst ${off.toExponential(1)}`);
}
{
  const degenerate = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const m = homography(degenerate, degenerate);
  check(m === null || m.every((v) => Number.isFinite(v)),
    "two corners in the same place give null, never a page of NaN");
}

// -------------------------------------------------------------- the shape

{
  const corners = [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 1 }];
  const got = pageShape(corners, 1000, 1000, 400);
  check(got.height === 400, `the long edge becomes the cap: ${got.height}`);
  check(near(got.width / got.height, 0.5, 0.01), `and the proportions are kept: ${got.width}x${got.height}`);
}
{
  const corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const got = pageShape(corners, 300, 400, PAGE_EDGE);
  check(got.width === 300 && got.height === 400,
    `a small photograph is never enlarged: ${got.width}x${got.height}`);
}
{
  const flat = [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 0.5 }];
  check(pageShape(flat, 800, 800) === null, "a page with no height has no shape");
}

// --------------------------------------------------------- straightening

{
  // A page at an angle, with staff lines across it. After straightening, the
  // staff lines must be straight, full width, and in the right places.
  const W = 480, H = 640;
  const pts = [{ x: 96, y: 40 }, { x: 430, y: 96 }, { x: 392, y: 590 }, { x: 54, y: 520 }];
  const img = photo(W, H, pts, staff);

  const found = findPage(img, W, H);
  check(found.sure, `a page on a dark table is found: ${found.why || "sure"}`);
  let worst = 0;
  for (let i = 0; i < 4; i++) {
    worst = Math.max(worst,
      Math.abs(found.corners[i].x * W - pts[i].x),
      Math.abs(found.corners[i].y * H - pts[i].y));
  }
  check(worst <= 6, `its corners land within a few pixels of the real ones: worst ${worst.toFixed(1)}px`);

  const shape = pageShape(found.corners, W, H);
  const out = warp(img, W, H, found.corners, shape.width, shape.height);
  check(!!out, "and it straightens");

  const g = grey(out.data, out.width, out.height);
  const dark = [];
  for (let y = 0; y < out.height; y++) {
    let n = 0;
    for (let x = 0; x < out.width; x++) if (g[y * out.width + x] < 128) n++;
    if (n > out.width * 0.5) dark.push(y);
  }
  const runs = dark.filter((y, i) => i === 0 || y !== dark[i - 1] + 1).length;
  check(runs === 5, `five staff lines come out as five: ${runs}`);
  check(dark.length >= 5, `each one spans the page rather than a corner of it: ${dark.length} rows`);

  const first = dark[0] / out.height;
  check(near(first, 0.3, 0.03), `and the top line is where it was on the page: ${first.toFixed(3)}`);

  // Upside down, this staff's top line would land at 0.46 rather than 0.29,
  // which is the corner-order bug the ordering in `quad` exists to prevent.
  check(first < 0.35, `the page is the right way up: top line at ${first.toFixed(3)}, not 0.46`);
}
{
  // Straight-on and filling the frame: the common case of a phone held flat.
  const W = 300, H = 400;
  const pts = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  const img = photo(W, H, pts, staff);
  const found = findPage(img, W, H);
  check(near(found.cover, 1, 0.02), `a page filling the frame covers the frame: ${found.cover.toFixed(3)}`);
  check(found.sure, `and is believed: ${found.why || "sure"}`);
}

// --------------------------------------------------------- the disbelief

{
  // A highlight in the corner is not a page.
  const W = 400, H = 400;
  const img = frame(W, H, 30);
  for (let y = 10; y < 70; y++) for (let x = 10; x < 70; x++) {
    const p = (y * W + x) * 4;
    img[p] = img[p + 1] = img[p + 2] = 250;
  }
  const found = findPage(img, W, H);
  check(!found.sure, `a bright corner is not believed: ${found.why}`);
  check(found.why === "too small to be the page", `and for the right reason: ${found.why}`);
  check(found.corners[0].x === 0 && found.corners[2].x === 1,
    "so the handles start on the whole frame");
}
{
  // An L of bright tablecloth: big enough, but it does not fill the
  // quadrilateral it implies. This is the case a size test alone would pass.
  const W = 400, H = 400;
  const img = frame(W, H, 30);
  const light = (x, y) => { const p = (y * W + x) * 4; img[p] = img[p + 1] = img[p + 2] = 250; };
  for (let y = 40; y < 360; y++) for (let x = 40; x < 150; x++) light(x, y);
  for (let y = 250; y < 360; y++) for (let x = 150; x < 360; x++) light(x, y);
  const found = findPage(img, W, H);
  check(!found.sure, `an L of bright cloth is not believed: ${found.why}`);
  check(found.why === "not solid enough to be paper", `and for the right reason: ${found.why}`);
}
{
  // A bare wall. Split at its own average it has a big, solid, convex bright
  // half whose corners make a perfectly respectable quadrilateral — it passes
  // every test of shape there is, and what it has not got is an edge.
  const W = 400, H = 500;
  const img = frame(W, H, 0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = 140 - 18 * (x / W) - 8 * (y / H);
    const p = (y * W + x) * 4;
    img[p] = img[p + 1] = img[p + 2] = v;
  }
  const found = findPage(img, W, H);
  check(found.cover > 0.3 && found.solid > 0.92 && convex(found.corners),
    `a wall passes every test of shape: cover ${found.cover.toFixed(2)}, solid ${found.solid.toFixed(2)}`);
  check(!found.sure, `and is still not believed: ${found.why}`);
  check(found.why === "no edge where the paper would end", `for the right reason: ${found.why}`);
}
{
  // Paper on a white table is the case the step test must not refuse. The
  // step is a seventh of what a dark table gives, and still twenty times the
  // wall's.
  const W = 400, H = 500;
  const pts = [{ x: 60, y: 45 }, { x: 350, y: 60 }, { x: 330, y: 460 }, { x: 40, y: 440 }];
  const pale = photo(W, H, pts, () => 247, { back: 212 });
  const dark = photo(W, H, pts, () => 247, { back: 28 });
  const onPale = findPage(pale, W, H), onDark = findPage(dark, W, H);
  check(onDark.sure, `paper on a dark table is believed: ${onDark.why || "sure"}`);
  check(onPale.sure, `and paper on a white one is too: ${onPale.why || "sure"}`);
  check(onPale.step > PAGE_STEP * 2,
    `with room to spare: step ${onPale.step.toFixed(3)} against a floor of ${PAGE_STEP}`);
}
{
  // A page filling the frame has no outside to sample, and that is not a
  // reason to disbelieve it.
  const W = 300, H = 400;
  const full = photo(W, H, [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], () => 240);
  const found = findPage(full, W, H);
  check(found.steps < STEP_SAMPLES, `a page filling the frame yields no usable samples: ${found.steps}`);
  check(found.sure, `and is believed anyway: ${found.why || "sure"}`);
}
{
  // The normal has to point into the page. Backwards, every page in the world
  // reads as a hole and nothing is ever found.
  const W = 300, H = 400;
  const pts = [{ x: 40, y: 30 }, { x: 260, y: 40 }, { x: 250, y: 370 }, { x: 30, y: 360 }];
  const img = photo(W, H, pts, () => 245, { back: 30 });
  const g = grey(img, W, H);
  const got = edgeStep(g, W, H, pts.map((q) => ({ x: q.x / W, y: q.y / H })));
  check(got.step > 0.5, `the step across a paper edge is positive and large: ${got.step.toFixed(3)}`);
  check(got.used === 60, `and every sample along the four edges is usable: ${got.used}`);
}
{
  const found = findPage(new Uint8ClampedArray(0), 0, 0);
  check(!found.sure && found.corners.length === 4, "an empty picture still answers with four handles");
}

// ------------------------------------------------------- already black on white
{
  /**
   * A page that needs no evening out must not be thickened by it.
   *
   * The light is divided out and then everything between the ink floor and
   * the paper is stretched to black, which is what makes a photograph's
   * grey ink read. On a page that is already black on white it is
   * destructive: the soft edge of a drawn line sits at about three
   * quarters of the paper, well inside the stretch, and comes out dark
   * grey — so every line gains a fringe and every mark fattens. A member
   * of the worship team made a PDF here from a clean image of a hymn and
   * got back a page with its notes run together and the three sharps of
   * its key signature welded to the clef. Two copies of the page, they
   * called it.
   */
  const W = 240, H = 240;
  const img = new Uint8ClampedArray(W * H * 4);
  // A line two pixels wide with the soft edge a drawing has, on white.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.abs(x - 120);
      const v = d < 1 ? 0 : d < 2 ? 60 : d < 3 ? 190 : 255;
      const o = (y * W + x) * 4;
      img[o] = img[o + 1] = img[o + 2] = v;
      img[o + 3] = 255;
    }
  }
  const g = grey(flatten(img, W, H).data, W, H);
  const row = (x) => g[120 * W + x];
  check(row(120) < 40, `the line itself stays black: ${row(120).toFixed(0)}`);
  check(row(123) > 220, `and its soft edge stays soft: ${row(123).toFixed(0)}`);
  let dark = 0;
  for (let x = 0; x < W; x++) if (row(x) < 128) dark++;
  check(dark <= 4, `so the line does not fatten: ${dark} dark pixels across it`);
}

// ------------------------------------------------------------- the light

{
  // The same page, lit from one side so the far margin is a third as bright.
  const W = 300, H = 400;
  const pts = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  const img = photo(W, H, pts, staff, { fall: 0.65 });

  const raw = grey(img, W, H);
  const lit = raw[200 * W + 20], dim = raw[200 * W + 280];
  check(dim < lit * 0.55, `the fixture really is in shadow: ${lit.toFixed(0)} vs ${dim.toFixed(0)}`);

  const out = flatten(img, W, H);
  const g = grey(out.data, W, H);
  check(near(g[200 * W + 20], g[200 * W + 280], 24),
    `flattening brings both margins to the same paper: ${g[200 * W + 20].toFixed(0)} vs ${g[200 * W + 280].toFixed(0)}`);
  check(g[200 * W + 20] > 200, `and that paper is white: ${g[200 * W + 20].toFixed(0)}`);

  // The staff must survive on the dim side, which is the whole point.
  let onDim = 0;
  for (let y = 100; y < 230; y++) if (g[y * W + 260] < 120) onDim++;
  check(onDim >= 5, `all five lines survive on the dim side: ${onDim} dark rows at x=260`);
}
{
  // Pencil is grey and must stay grey. A hard threshold would make it black
  // or lose it, and either way somebody's lesson note is gone.
  const W = 400, H = 400;
  const pts = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  // Three markings on one page: a hard 2B circle, an ordinary pencil note,
  // and a fingernail-faint one. Paper is 245.
  const bands = [[0.25, 120], [0.5, 180], [0.75, 215]];
  const img = photo(W, H, pts, (u, v) => {
    for (const [at, ink] of bands) if (Math.abs(v - at) < 0.01) return ink;
    return 245;
  });
  const out = flatten(img, W, H);
  const g = grey(out.data, W, H);
  const paper = g[40 * W + 200];
  const got = bands.map(([at]) => g[Math.round(at * H) * W + 200]);
  check(paper > 230, `paper goes white: ${paper.toFixed(0)}`);
  check(got.every((v) => v < paper - 20),
    `every marking stays darker than the paper: ${got.map((v) => v.toFixed(0)).join(", ")}`);
  check(got[0] < got[1] && got[1] < got[2],
    `and the faint one does not clip to the same black as the firm one: ${got.map((v) => v.toFixed(0)).join(" < ")}`);
  check(got[2] > 60, `the faintest marking survives at all: ${got[2].toFixed(0)}`);
}

// -------------------------------------------------------------- the sizes

{
  const W = 1200, H = 900;
  const img = frame(W, H, 128);
  const small = shrink(img, W, H, DETECT_EDGE);
  check(small.width === DETECT_EDGE, `the search runs at ${DETECT_EDGE}: ${small.width}x${small.height}`);
  check(small.height === 480, `with the proportions kept: ${small.height}`);
  const g = grey(small.data, small.width, small.height);
  check(near(g[1000], 128, 1), `and averaging does not shift the level: ${g[1000].toFixed(1)}`);
  const same = shrink(img, W, H, 4000);
  check(same.data === img, "a picture already small enough is handed back untouched");
}
{
  check(INK_FLOOR > 0 && INK_FLOOR < 1, `the ink floor is a fraction: ${INK_FLOOR}`);
  check(PAGE_SOLID > 0.85 && PAGE_SOLID < 1,
    `solidity sits between the tablecloth and the page: ${PAGE_SOLID}`);
  check(Math.round(PAGE_EDGE * PAPER_REACH) >= 40,
    `the paper estimate reaches across a wide stroke: ${Math.round(PAGE_EDGE * PAPER_REACH)}px`);
  check(PAGE_EDGE >= 1600, `and a straightened page is big enough to read beams: ${PAGE_EDGE}`);
}

// ------------------------------------------------------------- in bands

{
  // Straightening happens a band at a time so the screen can repaint. The
  // bands have to add up to exactly what one pass produces, or a page comes
  // out with a seam across it that nothing in the app would ever report.
  const W = 300, H = 400;
  const pts = [{ x: 20, y: 15 }, { x: 280, y: 44 }, { x: 262, y: 385 }, { x: 9, y: 350 }];
  const img = photo(W, H, pts, staff);
  const corners = pts.map((p) => ({ x: p.x / W, y: p.y / H }));
  const shape = pageShape(corners, W, H);

  const once = warp(img, W, H, corners, shape.width, shape.height);
  const m = pageMap(W, H, corners, shape.width, shape.height);
  const banded = new Uint8ClampedArray(shape.width * shape.height * 4);
  for (let y = 0; y < shape.height; y += 37) {
    warpBand(img, W, H, m, shape.width, banded, y, Math.min(shape.height, y + 37));
  }
  let off = 0;
  for (let i = 0; i < banded.length; i++) off = Math.max(off, Math.abs(banded[i] - once.data[i]));
  check(off === 0, `a page straightened in bands is the same page: worst byte off by ${off}`);
  check(banded.every((v, i) => i % 4 !== 3 || v === 255), "with every band opaque");
}
{
  const box = pagePoints(2000, 1414);
  check(box.width === 842, `the long edge of a page is A4 height: ${box.width}pt`);
  check(near(box.height / box.width, 1414 / 2000, 0.002),
    `and the photograph keeps its proportions rather than being letterboxed: ${box.width}x${box.height}`);
  const tall = pagePoints(1500, 2000);
  check(tall.height === 842 && tall.width < tall.height, `a portrait page stays portrait: ${tall.width}x${tall.height}`);
  check(pagePoints(0, 100) === null, "and a page with no width has no box");
}

console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
