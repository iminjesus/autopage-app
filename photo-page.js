/**
 * Turning a photograph of a page into a page.
 *
 * A music stand holds the book open; the camera is above it and to one side;
 * the room light comes from behind. So the photograph is a trapezium, not a
 * rectangle, and one half of the paper is grey. Printed straight into a PDF
 * it is readable, just, and useless on a stand at arm's length — which is the
 * only place it will ever be read.
 *
 * Three things have to happen, in this order, and they are all here because
 * none of them needs a browser and every one of them is easy to get subtly
 * wrong:
 *
 *   find the paper   -> four corners of a quadrilateral
 *   straighten it    -> the inverse of the perspective that made the trapezium
 *   flatten the light-> divide out the shadow, so paper is paper everywhere
 *
 * Finding the paper is the part that cannot be trusted. It is right most of
 * the time and spectacularly wrong the rest — a white table reads as paper,
 * a dark page edge in shadow does not. So nothing here decides anything on
 * its own: `findPage` returns corners *and* whether it believes them, the
 * interface puts them on screen as four handles, and a person moves them. An
 * automatic guess with no way to correct it is worse than no guess at all,
 * which is why the handles came first and this file second.
 *
 * Everything takes and returns plain RGBA — a Uint8ClampedArray with a width
 * and a height — so it is `ImageData` without the DOM, and the whole of it
 * runs under plain node in `tools/photo-page.mjs`.
 */

/** The long edge the search runs at. Paper is a big shape; it does not need
 *  pixels to be found, and a 12-megapixel scan is four seconds of nothing. */
export const DETECT_EDGE = 640;

/** The long edge a straightened page is written at. Sheet music has to carry
 *  ledger lines and 8th-note beams; below about 1600 the beams start to merge,
 *  and above about 2400 the file grows for nothing a stand can show. */
export const PAGE_EDGE = 2000;

/** How much darker than its surrounding paper a pixel must be to count as ink
 *  at all. Lower keeps more pencil and more shadow; higher gives a cleaner
 *  page and loses the faint 2B note somebody wrote in a lesson. */
export const INK_FLOOR = 0.55;

/** How much of the frame the paper has to cover before the shape is believed
 *  to be the subject of the photograph rather than something in it. */
export const PAGE_COVER = 0.18;

/** How completely the bright pixels have to fill the quadrilateral they
 *  imply. A page measures about 1.01 — a shade over, because the corners are
 *  pixel centres and the quadrilateral is therefore inside the region by half
 *  a pixel all round. A bright L of tablecloth, which passes every test of
 *  size, measures 0.85. The gap is wide and this sits in the middle of it. */
export const PAGE_SOLID = 0.92;

/** How much brighter the inside of the page edge has to be than the outside,
 *  as a fraction. Paper on a dark table measures about 0.89 and paper on a
 *  white one about 0.14, while a bare wall — which has a bright half and a
 *  dark half and therefore passes every test of shape — measures 0.008. */
export const PAGE_STEP = 0.06;

/** How many of the sixty samples across the four edges have to fall inside
 *  the picture before the step is worth believing. A page that fills the
 *  frame has no outside to sample and gets none of them, and that is not a
 *  reason to disbelieve it. */
export const STEP_SAMPLES = 8;

/**
 * Luminance, as a float per pixel, because every later step divides or
 * averages it and 8-bit rounding twice over is visible as banding on paper.
 */
export function grey(rgba, w, h) {
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return out;
}

/**
 * Box blur, separable, with a sliding sum.
 *
 * The radius here is large — a sixteenth of the page, to estimate the room
 * light — so the obvious nested loop is quadratic in the radius and takes
 * seconds. A sliding window is O(pixels) whatever the radius, which is the
 * only reason flattening can happen while somebody watches.
 *
 * Edges clamp rather than wrap. Wrapping puts the left margin's light on the
 * right margin, which is precisely the error being corrected.
 */
export function blur(src, w, h, radius) {
  if (!(radius >= 1)) return Float32Array.from(src);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const span = radius * 2 + 1;
  const clamp = (v, hi) => (v < 0 ? 0 : v > hi ? hi : v);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += src[row + clamp(i, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / span;
      sum += src[row + clamp(x + radius + 1, w - 1)] - src[row + clamp(x - radius, w - 1)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += tmp[clamp(i, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / span;
      sum += tmp[clamp(y + radius + 1, h - 1) * w + x] - tmp[clamp(y - radius, h - 1) * w + x];
    }
  }
  return out;
}

/**
 * Otsu's threshold: the grey level that best splits the picture in two.
 *
 * A fixed threshold cannot work here, because the exposure is whatever the
 * phone decided. What is constant is that there are two populations — paper
 * and everything else — and Otsu finds the cut between them without being
 * told where it is.
 */
export function otsu(g) {
  const hist = new Float64Array(256);
  for (let i = 0; i < g.length; i++) {
    const v = Math.round(g[i]);
    hist[v < 0 ? 0 : v > 255 ? 255 : v]++;
  }
  const total = g.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let below = 0, weighted = 0, best = -1, first = 127, last = 127;
  for (let t = 0; t < 256; t++) {
    below += hist[t];
    if (!below) continue;
    const above = total - below;
    if (!above) break;
    weighted += t * hist[t];
    const mB = weighted / below;
    const mF = (sum - weighted) / above;
    const spread = below * above * (mB - mF) * (mB - mF);
    // Empty grey levels between the two populations all score identically,
    // and there are a great many of them on a photograph of black ink on
    // white paper. Taking the first is taking the darkest edge of the gap —
    // which puts the threshold *on* the dark population, so `>= cut` then
    // calls the table paper and the search finds the whole frame. The middle
    // of the plateau is the only answer that is not an accident of scanning
    // order.
    if (spread > best * (1 + 1e-9)) { best = spread; first = last = t; }
    else if (best > 0 && spread >= best * (1 - 1e-9)) last = t;
  }
  return Math.round((first + last) / 2);
}

/**
 * The largest run of touching bright pixels.
 *
 * Paper is one connected blob; a white tablecloth under a dark book is two.
 * Taking the largest is what makes the search survive a bright window in the
 * corner of the frame, and the size it returns is what later lets the result
 * be disbelieved.
 *
 * Iterative, on a typed stack — a recursive fill over a megapixel blows the
 * JavaScript stack and takes the whole app down with it.
 */
export function biggest(bright, w, h) {
  const comp = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  const sizes = [];

  for (let seed = 0; seed < comp.length; seed++) {
    if (!bright[seed] || comp[seed] >= 0) continue;
    const id = sizes.length;
    let top = 0, n = 0;
    comp[seed] = id;
    stack[top++] = seed;
    while (top) {
      const p = stack[--top];
      n++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && bright[p - 1] && comp[p - 1] < 0) { comp[p - 1] = id; stack[top++] = p - 1; }
      if (x < w - 1 && bright[p + 1] && comp[p + 1] < 0) { comp[p + 1] = id; stack[top++] = p + 1; }
      if (y > 0 && bright[p - w] && comp[p - w] < 0) { comp[p - w] = id; stack[top++] = p - w; }
      if (y < h - 1 && bright[p + w] && comp[p + w] < 0) { comp[p + w] = id; stack[top++] = p + w; }
    }
    sizes.push(n);
  }

  let id = -1, size = 0;
  for (let i = 0; i < sizes.length; i++) if (sizes[i] > size) { size = sizes[i]; id = i; }
  return { comp, id, size, count: sizes.length };
}

/**
 * The four corners of a blob, by extreme sums and differences.
 *
 * For a convex quadrilateral this is exact and needs no contour tracing at
 * all: the top-left corner is the point where x+y is least, the bottom-right
 * where it is greatest, and the other two diagonal falls out of y-x. It also
 * returns them already in the order everything downstream wants, which is
 * what stops a straightened page coming out mirrored.
 */
export function quad(comp, id, w, h) {
  let tl = null, tr = null, br = null, bl = null;
  let loSum = Infinity, hiSum = -Infinity, loDif = Infinity, hiDif = -Infinity;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (comp[row + x] !== id) continue;
      const s = x + y, d = y - x;
      if (s < loSum) { loSum = s; tl = { x, y }; }
      if (s > hiSum) { hiSum = s; br = { x, y }; }
      if (d < loDif) { loDif = d; tr = { x, y }; }
      if (d > hiDif) { hiDif = d; bl = { x, y }; }
    }
  }
  return tl ? [tl, tr, br, bl] : null;
}

/** Shoelace area of a quadrilateral. In normalised corners this is the
 *  fraction of the frame the paper covers. */
export function area(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** Whether the four corners still make a quadrilateral and not a bowtie. A
 *  bowtie warps to a page folded through itself, so it is refused rather
 *  than drawn. */
export function convex(pts) {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % 4], c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) continue;
    const s = cross > 0 ? 1 : -1;
    if (!sign) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
}

/**
 * How much brighter it is just inside the quadrilateral's edges than just
 * outside them.
 *
 * This exists because shape alone cannot tell paper from a wall. Split a
 * photograph of a bare wall in two at its own average and the brighter half
 * is a large, solid, convex region whose corners are a perfectly respectable
 * quadrilateral — it passes every other test here, and the first anybody
 * would know is a PDF of a wall. What paper has that a gradient does not is
 * an edge: a step, at the boundary, in a few pixels.
 *
 * Samples outside the picture are not counted rather than clamped. Clamping
 * compares the paper with itself and reports no step, which would refuse
 * exactly the easiest case there is — a page photographed so that it fills
 * the frame.
 */
export function edgeStep(g, w, h, corners) {
  const reach = Math.max(3, Math.round(Math.min(w, h) * 0.02));
  const at = (x, y) =>
    (x < 0 || y < 0 || x >= w || y >= h) ? null : g[(y | 0) * w + (x | 0)];

  let sum = 0, used = 0;
  for (let e = 0; e < 4; e++) {
    const a = corners[e], b = corners[(e + 1) % 4];
    const ax = a.x * w, ay = a.y * h, bx = b.x * w, by = b.y * h;
    const len = Math.hypot(bx - ax, by - ay);
    if (!(len > 0)) continue;
    // The corners run clockwise in image coordinates, so this normal points
    // into the page. Getting it backwards reports every page as a hole.
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    for (let k = 1; k < 16; k++) {
      const t = k / 16;
      const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
      const inner = at(px + nx * reach, py + ny * reach);
      const outer = at(px - nx * reach, py - ny * reach);
      if (inner === null || outer === null) continue;
      sum += (inner - outer) / Math.max(inner, outer, 1);
      used++;
    }
  }
  return { step: used ? sum / used : null, used };
}

/**
 * Where the paper is, and whether to believe it.
 *
 * `sure` is the whole point. Three things have to hold: the shape covers
 * enough of the frame to be the subject rather than a highlight; the bright
 * pixels actually fill the quadrilateral they imply, so an L of tablecloth
 * is caught; and it is convex.
 *
 * When it does not hold the corners come back as the whole frame — which is
 * the right answer for a photograph that is nothing but page, and a harmless
 * starting point for the handles in every other case.
 */
export function findPage(rgba, w, h) {
  const whole = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  if (!(w > 0 && h > 0)) return { corners: whole, sure: false, why: "no picture" };

  const small = shrink(rgba, w, h, DETECT_EDGE);
  const sw = small.width, sh = small.height;
  const g = blur(grey(small.data, sw, sh), sw, sh, 2);
  const cut = otsu(g);

  const bright = new Uint8Array(sw * sh);
  for (let i = 0; i < bright.length; i++) bright[i] = g[i] >= cut ? 1 : 0;

  const { comp, id, size } = biggest(bright, sw, sh);
  if (id < 0) return { corners: whole, sure: false, why: "nothing bright" };

  const pts = quad(comp, id, sw, sh);
  if (!pts) return { corners: whole, sure: false, why: "no corners" };

  const corners = pts.map((p) => ({ x: (p.x + 0.5) / sw, y: (p.y + 0.5) / sh }));
  const cover = area(corners);
  const fill = size / (sw * sh);
  const solid = cover > 0 ? fill / cover : 0;
  const ok = convex(corners);

  const edge = edgeStep(g, sw, sh, corners);

  let why = "";
  if (!ok) why = "not a quadrilateral";
  else if (cover < PAGE_COVER) why = "too small to be the page";
  else if (solid < PAGE_SOLID) why = "not solid enough to be paper";
  else if (edge.used >= STEP_SAMPLES && edge.step < PAGE_STEP) {
    why = "no edge where the paper would end";
  }

  // The measurements are kept either way, because they are the only thing
  // that explains a refusal, but a rejected shape is not offered as a
  // starting point: four handles huddled around a highlight are harder to
  // drag into place than four on the corners of the picture.
  return {
    corners: why ? whole : corners,
    sure: !why, cover, fill, solid, why,
    step: edge.step, steps: edge.used,
  };
}

/**
 * Average-pool a picture down. Used before the search, and before a 12
 * megapixel photograph is handed to anything that works pixel by pixel.
 *
 * Averaging rather than sampling, because sampling a staff at a quarter size
 * drops whole lines of it — the staves alias into nothing and the shape that
 * comes back is not the page.
 */
export function shrink(rgba, w, h, maxEdge) {
  const long = Math.max(w, h);
  if (!(long > maxEdge)) return { data: rgba, width: w, height: h };
  const dw = Math.max(1, Math.round(w * (maxEdge / long)));
  const dh = Math.max(1, Math.round(h * (maxEdge / long)));
  const out = new Uint8ClampedArray(dw * dh * 4);

  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * h) / dh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * w) / dw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / dw));
      let r = 0, g = 0, b = 0, n = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const p = (sy * w + sx) * 4;
          r += rgba[p]; g += rgba[p + 1]; b += rgba[p + 2]; n++;
        }
      }
      const q = (y * dw + x) * 4;
      out[q] = r / n; out[q + 1] = g / n; out[q + 2] = b / n; out[q + 3] = 255;
    }
  }
  return { data: out, width: dw, height: dh };
}

/**
 * Solve a small dense system by elimination with partial pivoting.
 *
 * Eight unknowns, so the cost is irrelevant and the only thing that matters
 * is not dividing by a pivot that is nearly zero — which happens the moment
 * two corners coincide, and without the pivot search comes back as a page of
 * NaN rather than as null.
 */
function solve(A, b) {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pick = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pick][col])) pick = r;
    }
    if (Math.abs(m[pick][col]) < 1e-12) return null;
    const t = m[col]; m[col] = m[pick]; m[pick] = t;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      if (!f) continue;
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = m[i][n] / m[i][i];
    if (!Number.isFinite(out[i])) return null;
  }
  return out;
}

/**
 * The projective map taking one quadrilateral to another.
 *
 * Note the direction: this is asked for `dst -> src`, because the warp walks
 * the output and asks where each pixel came from. Mapping forwards instead
 * leaves holes wherever the page is stretched, and nothing fills them.
 */
export function homography(from, to) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const u = from[i].x, v = from[i].y, x = to[i].x, y = to[i].y;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  return solve(A, b);
}

/** Bilinear sample, clamped at the edge. */
function sample(rgba, w, h, x, y, out, q) {
  const fx = x < 0 ? 0 : x > w - 1 ? w - 1 : x;
  const fy = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = x0 + 1 > w - 1 ? w - 1 : x0 + 1;
  const y1 = y0 + 1 > h - 1 ? h - 1 : y0 + 1;
  const ax = fx - x0, ay = fy - y0;
  const p00 = (y0 * w + x0) * 4, p10 = (y0 * w + x1) * 4;
  const p01 = (y1 * w + x0) * 4, p11 = (y1 * w + x1) * 4;
  for (let c = 0; c < 3; c++) {
    const top = rgba[p00 + c] * (1 - ax) + rgba[p10 + c] * ax;
    const bot = rgba[p01 + c] * (1 - ax) + rgba[p11 + c] * ax;
    out[q + c] = top * (1 - ay) + bot * ay;
  }
  out[q + 3] = 255;
}

/**
 * How big the straightened page should be.
 *
 * Recovering the true proportions of a rectangle from one photograph needs
 * the lens's focal length, which a file does not carry. Averaging each pair
 * of opposite sides is the approximation every simple scanner makes: it is
 * exact head-on, and off by a few per cent at the angles a music stand
 * produces, which nobody reading music can see.
 *
 * It never scales up. Enlarging a photograph taken too far away does not add
 * a single note and quadruples the file.
 */
export function pageShape(corners, w, h, maxEdge = PAGE_EDGE) {
  const p = corners.map((c) => ({ x: c.x * w, y: c.y * h }));
  const span = (i, j) => Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y);
  const wide = (span(0, 1) + span(3, 2)) / 2;
  const tall = (span(0, 3) + span(1, 2)) / 2;
  if (!(wide > 0.5 && tall > 0.5)) return null;
  const scale = Math.min(1, maxEdge / Math.max(wide, tall));
  return {
    width: Math.max(1, Math.round(wide * scale)),
    height: Math.max(1, Math.round(tall * scale)),
  };
}

/**
 * The map a straightening needs, worked out once.
 *
 * Separated from the loop because the loop runs in bands: three million
 * bilinear samples is most of a second on a tablet, and a second in which the
 * screen does not repaint is a second in which the app looks broken. Solving
 * the map per band instead would be solving it a hundred times.
 */
export function pageMap(w, h, corners, dw, dh) {
  if (!(dw > 0 && dh > 0)) return null;
  return homography(
    [{ x: 0, y: 0 }, { x: dw, y: 0 }, { x: dw, y: dh }, { x: 0, y: dh }],
    corners.map((c) => ({ x: c.x * w, y: c.y * h }))
  );
}

/**
 * Straighten rows `from` up to `to` of the page, into `out`.
 *
 * Writes into a buffer it was given rather than returning one, so that a
 * caller can hand the screen back between bands and the person watching sees
 * how far along it is.
 */
export function warpBand(rgba, w, h, m, dw, out, from, to) {
  const [a, b, c, d, e, f, g0, h0] = m;
  for (let y = from; y < to; y++) {
    const v = y + 0.5;
    for (let x = 0; x < dw; x++) {
      const u = x + 0.5;
      const den = g0 * u + h0 * v + 1;
      sample(rgba, w, h,
        (a * u + b * v + c) / den,
        (d * u + e * v + f) / den,
        out, (y * dw + x) * 4);
    }
  }
  return out;
}

/**
 * Pull the quadrilateral out of the photograph as a rectangle, all at once.
 */
export function warp(rgba, w, h, corners, dw, dh) {
  const m = pageMap(w, h, corners, dw, dh);
  if (!m) return null;
  const out = new Uint8ClampedArray(dw * dh * 4);
  warpBand(rgba, w, h, m, dw, out, 0, dh);
  return { data: out, width: dw, height: dh };
}

/** The long edge of a PDF page, in points: the height of A4, so that a
 *  photographed page prints and opens at the size a printed one would. */
export const PAGE_POINTS = 842;

/**
 * A page box in PDF points with the picture's proportions.
 *
 * The box is shaped to the photograph rather than the photograph fitted into
 * A4, because a page of music fitted into a portrait box gets white bars and
 * a smaller stave, and the reason for photographing it at all was to read it
 * at arm's length.
 */
export function pagePoints(w, h, longEdge = PAGE_POINTS) {
  if (!(w > 0 && h > 0)) return null;
  const scale = longEdge / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * The brightest value within reach of each pixel.
 *
 * This exists because a blurred average is not the colour of the paper. Ask a
 * mean what the paper is like under the middle of a thick pencil marking and
 * it answers "pencil", the division then finds the marking no darker than its
 * surroundings, and the marking is erased — which is a lesson note gone, with
 * nothing anywhere saying so. A maximum cannot be dragged down by ink: as
 * long as the window reaches past the stroke to paper on either side, it
 * answers "paper".
 *
 * Separable, over a monotonic deque, so the cost does not grow with the
 * radius — and the radius has to be large, because the stroke it must reach
 * across is the widest marking anybody writes on music.
 */
export function peak(src, w, h, radius) {
  if (!(radius >= 1)) return Float32Array.from(src);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const idx = new Int32Array(Math.max(w, h));

  const pass = (read, write, len, lines, stride) => {
    for (let line = 0; line < lines; line++) {
      const base = line * stride.line;
      let head = 0, tail = 0;
      for (let i = 0; i < len + radius; i++) {
        if (i < len) {
          const v = read[base + i * stride.step];
          while (tail > head && read[base + idx[tail - 1] * stride.step] <= v) tail--;
          idx[tail++] = i;
        }
        const at = i - radius;
        if (at < 0) continue;
        while (idx[head] < at - radius) head++;
        write[base + at * stride.step] = read[base + idx[head] * stride.step];
      }
    }
  };

  pass(src, tmp, w, h, { line: w, step: 1 });
  pass(tmp, out, h, w, { line: 1, step: w });
  return out;
}

/** The reach of the paper estimate, as a fraction of the long edge. At the
 *  size a straightened page is written this is about fifty pixels, so it
 *  looks across any stroke up to a hundred wide — wider than any notehead,
 *  beam, chord symbol or pencilled circle on a page of music. */
export const PAPER_REACH = 1 / 40;

/**
 * Divide the room light out, so paper is paper across the whole page.
 *
 * Every pixel is compared with the paper *around it* rather than with a fixed
 * level: the local paper colour is estimated, and the pixel is asked how much
 * darker than that it is. A page half in shadow comes out uniformly white,
 * and — because the comparison is local — so does one photographed under a
 * window.
 *
 * It deliberately stops short of making the page black and white. A hard
 * threshold is smaller, cleaner, and throws away exactly what is worth
 * photographing somebody's music for: the pencil. Grey stays grey.
 */
export function flatten(rgba, w, h, floor = INK_FLOOR) {
  const g = grey(rgba, w, h);
  const reach = Math.max(2, Math.round(Math.max(w, h) * PAPER_REACH));
  const bg = blur(peak(g, w, h, reach), w, h, reach);
  const out = new Uint8ClampedArray(w * h * 4);

  /**
   * Unless the page is already black on white, in which case leave it be.
   *
   * The floor is where ink starts, and everything from there to the paper
   * is stretched over the whole range so that a photograph's grey ink
   * comes out black. On a photograph that is the whole point. On a page
   * that is already black on white it is destructive: the soft edge of a
   * drawn line sits around three quarters of the paper's brightness, well
   * inside the stretch, and comes out dark grey — so every line on the
   * page gains a dark fringe and every mark fattens. A member of the
   * worship team made a PDF here out of a clean image of a hymn and got
   * back a page with the notes run together and the three sharps of its
   * key signature welded to the clef, which is not a key signature any
   * reader can count. Two copies of the page, as they put it.
   *
   * A page whose darkest ink is already at a fiftieth of its paper has no
   * room light to divide out and nothing to gain by the stretch. One
   * photographed in a room does not come close to that, so this changes
   * nothing about a photograph.
   */
  const hist = new Int32Array(256);
  for (let i = 0; i < g.length; i++) {
    const r = g[i] / (bg[i] > 1 ? bg[i] : 1);
    hist[r >= 1 ? 255 : r <= 0 ? 0 : (r * 255) | 0]++;
  }
  // Every pixel rather than a sample of them: a page of music is mostly
  // paper, and a sample taken every so many pixels steps straight over a
  // stave line, which is two pixels wide and is the thing being asked about.
  let seen = 0, darkest = 1;
  for (let k = 0; k < 256; k++) {
    seen += hist[k];
    if (seen > g.length * 0.01) { darkest = k / 255; break; }
  }
  // Just above this page's own ink, and never above where ink starts by
  // default. A photograph taken in a room does not come near the bottom of
  // that range, so nothing about a photograph changes.
  floor = Math.min(floor, Math.max(0.08, darkest + 0.06));
  const span = 1 - floor;

  for (let i = 0; i < g.length; i++) {
    const base = bg[i] > 1 ? bg[i] : 1;
    let v = (g[i] / base - floor) / span;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    const o = i * 4;
    out[o] = out[o + 1] = out[o + 2] = v * 255;
    out[o + 3] = 255;
  }
  return { data: out, width: w, height: h };
}
