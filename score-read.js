/**
 * Reading a photographed page with a model.
 *
 * Volti's own reading looks for round blobs between the stave's lines,
 * and on an engraved chart it is right. On a photograph of a piano score
 * it finds about a third of the notes: chords run together, a beam's
 * junction reads as a head, and a minim's hole reads as paper. Moving a
 * third of the notes is not transposing the page.
 *
 * So the page is handed to a model that was trained on photographs of
 * music. `homr`'s segmentation network takes a 320-pixel square and says,
 * for every pixel in it, which of six things that pixel is: nothing, a
 * stem or a rest, a notehead, a clef or a key signature, a stave line, or
 * some other symbol. The page goes through it a window at a time and the
 * windows are averaged back together.
 *
 * What comes back is not music — there are no pitches in it, no bars, no
 * time. It is a map of where the noteheads are, which is exactly and only
 * what `carryStaff` needs: something to point at. Volti's own reading
 * still says what key the page is in and where its staves are.
 *
 *   homr — https://github.com/liebharc/homr — AGPL-3.0, used under the
 *   permission its LICENSE_EXCEPTION.md gives. Its weights are CC BY-SA
 *   4.0. Neither is part of this repository: both are fetched from the
 *   addresses below the first time a page is read, and kept in the
 *   browser's cache after that.
 */

/**
 * Where the runtime and the weights come from. Overridable for tests.
 *
 * The weights are served by this app, from this app's own origin, and the
 * reason is not preference. They were fetched from homr's releases, which
 * is where homr's own installer gets them — and a browser cannot. A
 * release asset is served without an `Access-Control-Allow-Origin` header,
 * so the fetch fails before it starts, with the four words `Failed to
 * fetch` and nothing else to go on. It was also the wrong name: the asset
 * is a zip, and homr unpacks it.
 *
 * None of that showed up here until a phone tried it, because every test
 * and every probe had been pointed at a copy on disk. The only fetch that
 * proves anything is the one the app actually makes.
 *
 * Same origin also means it works the second time with no network at all,
 * which is the condition this whole app is built for.
 *
 * The weights are homr's, CC BY-SA 4.0, shipped unchanged and credited in
 * `privacy.html`, which is what that licence asks.
 */
export const FROM = {
  ort: new URL("./model/ort/", import.meta.url).href,
  weights: new URL("./model/segnet.onnx", import.meta.url).href,
};

/** What the model calls each of its six classes. */
export const NOTHING = 0, STEM = 1, HEAD = 2, CLEF = 3, STAVE = 4, MARK = 5;

// The width homr trains and runs at. A page read at any other size comes
// back worse, so the page is resized to this whatever it arrived as, and
// what comes back is put back in the page's own pixels at the end.
const WIDE = 1920;
const WIN = 320;
const STEP = 160;
const BATCH = 4;

const CACHE = "volti-model-v1";

let ort = null;
let onGpu = false;
let where = null;
let session = null;

/**
 * The runtime, fetched once.
 *
 * Two builds, and which one depends on the machine: where WebGPU is
 * there, the page is read on the graphics card in a few seconds; where it
 * is not, it is read on the processor and takes a minute or so, because
 * GitHub Pages cannot send the two headers that would let the processor
 * build use more than one thread.
 */
export async function runtime(say) {
  if (ort) return ort;
  const gpu = typeof navigator !== "undefined" && !!navigator.gpu;
  say?.(gpu ? "loading the reader (graphics card)" : "loading the reader");
  const file = gpu ? "ort.webgpu.bundle.min.mjs" : "ort.wasm.bundle.min.mjs";
  ort = await import(/* @vite-ignore */ FROM.ort + file);
  ort.env.wasm.wasmPaths = FROM.ort;
  ort.env.wasm.numThreads = 1;
  onGpu = gpu;
  return ort;
}

/**
 * The weights, fetched once and kept in the browser's cache.
 *
 * Fifty-seven megabytes, which is why it is not in the app's precache
 * with everything else: a service on Sunday morning must not wait for it.
 * Transposing a page is something done at home with a signal, and once
 * the file is in the cache it is there offline like the rest.
 */
async function weights(say) {
  const url = FROM.weights;
  let box = null;
  try { box = await caches.open(CACHE); } catch { /* private window */ }
  const had = box && await box.match(url);
  if (had) { say?.("the reader is ready"); return await had.arrayBuffer(); }
  say?.("fetching the reader, 57 MB, once");
  // Named, because `fetch` rejects with four words and no subject. "Failed
  // to fetch" on a phone, with a runtime and weights coming from two
  // different places, leaves nothing to act on and nothing to look at.
  let got;
  try {
    got = await fetch(url, { mode: "same-origin" });
  } catch (err) {
    throw new Error(`the reader could not be fetched from ${url} — ${err?.message ?? err}`);
  }
  if (!got.ok) throw new Error(`the reader could not be fetched: ${got.status}`);
  const buf = await got.arrayBuffer();
  try {
    await box?.put(url, new Response(buf.slice(0), { headers: got.headers }));
  } catch { /* out of room: it will be fetched again next time */ }
  return buf;
}

/** The model, ready to run. Kept for the life of the page. */
export async function reader(say) {
  if (session) return session;
  const o = await runtime(say);
  const buf = await weights(say);
  say?.("starting the reader");
  // Asked for one at a time rather than as a list, so that we know which
  // one answered. A page read on the processor takes a minute and a page
  // read on the graphics card takes seconds, and which of those is about
  // to happen is the one thing worth telling somebody before they wait.
  for (const on of onGpu ? ["webgpu", "wasm"] : ["wasm"]) {
    try {
      session = await o.InferenceSession.create(buf, {
        executionProviders: [on],
        graphOptimizationLevel: "all",
      });
      where = on;
      break;
    } catch (e) {
      if (on === "wasm") throw e;
    }
  }
  say?.(where === "webgpu" ? "reading on the graphics card" : "reading on the processor");
  return session;
}

/** Which of the two the model last ran on: "webgpu" or "wasm". */
export const ranOn = () => where;

/** Whether this machine has a graphics card the runtime can use. */
export const hasGpu = () => onGpu;

/** Whether a page has been read here before, so nothing need be fetched. */
export async function ready() {
  if (session) return true;
  try { return !!(await (await caches.open(CACHE)).match(FROM.weights)); }
  catch { return false; }
}

/**
 * The page at the width the model reads at, as one plane of grey.
 *
 * `source` is a canvas or an ImageData. The scale it came back by is
 * returned with it, so that what the model says can be put back where the
 * page actually has it.
 */
function plane(source) {
  const w0 = source.width, h0 = source.height;
  const w = Math.min(WIDE, Math.max(WIN, w0));
  const h = Math.max(WIN, Math.round(h0 * (w / w0)));
  const c = typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const g = c.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  if (source instanceof ImageData) {
    const t = typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(w0, h0)
      : Object.assign(document.createElement("canvas"), { width: w0, height: h0 });
    t.getContext("2d").putImageData(source, 0, 0);
    g.drawImage(t, 0, 0, w, h);
  } else {
    g.drawImage(source, 0, 0, w, h);
  }
  const px = g.getImageData(0, 0, w, h).data;
  const grey = new Uint8ClampedArray(w * h);
  for (let k = 0; k < w * h; k++) {
    // The same grey homr's own reading uses, and the same one Volti's
    // does: a photograph of a page has no colour worth keeping.
    grey[k] = (px[k * 4] * 299 + px[k * 4 + 1] * 587 + px[k * 4 + 2] * 114) / 1000;
  }
  return { grey, w, h, by: w / w0 };
}

/**
 * Read a page.
 *
 * `source` is a canvas or an ImageData of the whole page, at whatever
 * size it was drawn. Back comes one byte a pixel in the page's *own*
 * pixels saying what the model thinks each one is, and the noteheads
 * picked out of it.
 *
 * `say` is called with a line of English and a number between 0 and 1;
 * reading a page takes long enough that somebody has to be told.
 */
export async function readPage(source, opts = {}) {
  const { say = null, least = 30, step = STEP } = opts;
  const at = Date.now();
  const s = await reader(say);
  const o = ort;
  const { grey, w, h, by } = plane(source);
  const fitsX = (x) => Math.max(0, Math.min(Math.round(x), Math.max(0, w - WIN)));

  /**
   * Every window the page is read in, and where each one sits.
   *
   * Over the whole page by default. Given `bands` — the staves, which
   * Volti's own reading knows and the model does not need telling — only
   * the rows that cover them, which on a piano score is two windows in
   * three saved, and the third was blank paper between two systems.
   *
   * A band shorter than a window gets one row centred on it rather than
   * a row at its top: a window centred on a stave has the stave's ledger
   * lines and the space above and below it well inside, where the model
   * is surest, instead of at the edge where it is not.
   */
  const rows = [];
  const fits = (y) => Math.max(0, Math.min(Math.round(y), Math.max(0, h - WIN)));
  if (opts.bands?.length) {
    for (const [a, z] of opts.bands) {
      const top = a * by, bot = z * by;
      if (bot - top <= WIN) { rows.push(fits((top + bot) / 2 - WIN / 2)); continue; }
      for (let y = top; y < bot; y += step) rows.push(fits(y));
      rows.push(fits(bot - WIN));
    }
  } else {
    for (let y = 0; y < h; y += step) rows.push(fits(y));
  }
  const seats = [];
  for (const y of [...new Set(rows)].sort((a, b) => a - b)) {
    for (let ix = 0; ix < w; ix += step) seats.push([fitsX(ix), y]);
    seats.push([fitsX(w - WIN), y]);
  }
  const unique = [...new Map(seats.map((q) => [q.join(), q])).values()];

  const sum = new Float32Array(w * h);
  const times = new Uint16Array(w * h);
  const pix = WIN * WIN;
  let done = 0;
  for (let b = 0; b < unique.length; b += BATCH) {
    const lot = unique.slice(b, b + BATCH);
    const input = new Float32Array(lot.length * 3 * pix);
    lot.forEach(([x0, y0], n) => {
      const base = n * 3 * pix;
      for (let y = 0; y < WIN; y++) {
        const sy = y0 + y;
        for (let x = 0; x < WIN; x++) {
          const sx = x0 + x;
          // Outside the page is white paper, as homr pads it.
          const v = (sy < h && sx < w) ? grey[sy * w + sx] : 255;
          const k = y * WIN + x;
          input[base + k] = v;
          input[base + pix + k] = v;
          input[base + 2 * pix + k] = v;
        }
      }
    });
    const out = await s.run({
      input: new o.Tensor("float32", input, [lot.length, 3, WIN, WIN]),
    });
    const got = out.output.data;
    lot.forEach(([x0, y0], n) => {
      const base = n * pix;
      for (let y = 0; y < WIN; y++) {
        const sy = y0 + y;
        if (sy >= h) break;
        for (let x = 0; x < WIN; x++) {
          const sx = x0 + x;
          if (sx >= w) break;
          const k = sy * w + sx;
          sum[k] += got[base + y * WIN + x];
          times[k]++;
        }
      }
    });
    done += lot.length;
    say?.(`reading the page, ${Math.round((done / unique.length) * 100)}%`,
      done / unique.length);
  }

  const what = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) {
    // Averaged the way homr averages: the windows overlap and mostly
    // agree, and where they do not the rounding settles it.
    what[k] = times[k] ? Math.round(sum[k] / times[k]) : NOTHING;
  }
  return {
    width: w, height: h, by, what, on: where,
    heads: blobs(what, w, h, HEAD, least).map((q) => scaled(q, by)),
    clefs: blobs(what, w, h, CLEF, least * 2).map((q) => scaled(q, by)),
    ms: Date.now() - at,
  };
}

const scaled = (q, by) => ({
  x: q.x / by, y: q.y / by, w: q.w / by, h: q.h / by, px: q.px,
});

/**
 * The separate marks of one kind, as boxes with a middle.
 *
 * Anything smaller than `least` pixels is the model being unsure at the
 * edge of something else, not a notehead.
 */
export function blobs(what, w, h, kind, least = 30) {
  const seen = new Uint8Array(w * h);
  const out = [];
  const queue = new Int32Array(w * h);
  for (let k = 0; k < w * h; k++) {
    if (what[k] !== kind || seen[k]) continue;
    let head = 0, tail = 0;
    queue[tail++] = k;
    seen[k] = 1;
    let x0 = k % w, x1 = x0, y0 = (k / w) | 0, y1 = y0, sx = 0, sy = 0, n = 0;
    while (head < tail) {
      const q = queue[head++];
      const x = q % w, y = (q / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      sx += x; sy += y; n++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1],
        [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (seen[j] || what[j] !== kind) continue;
        seen[j] = 1;
        queue[tail++] = j;
      }
    }
    if (n < least) continue;
    out.push({ x: sx / n, y: sy / n, w: x1 - x0 + 1, h: y1 - y0 + 1, px: n });
  }
  return out;
}

/**
 * The noteheads, in the page's own points, for `transposePage` to carry.
 *
 * `scale` is how many pixels a point is on the canvas that was read.
 */
export function marksOf(read, scale) {
  return read.heads.map((q) => ({ x: q.x / scale, y: q.y / scale }));
}

/**
 * Where each stave's music begins, from the clefs the model found.
 *
 * This is the one thing Volti's own reading of a photograph is worst at:
 * on the page this was worked out on, three staves of eight came back
 * with no clef at all, one treble read where a bass is, and two put the
 * key signature an inch into the first bar, so it was drawn over the
 * music. The model says where the clefs are and is right about all
 * eight.
 *
 * It does not say *which* clef, because it has one class for clefs, key
 * signatures and accidentals alike. The shape answers that: a treble
 * clef is drawn from above the stave to below it and a bass clef sits in
 * its top half, so the tall one is the treble. `staves` are Volti's, in
 * points; what comes back is ready for `transposePage`'s `fronts`.
 */
export function frontsOf(read, staves, scale) {
  return staves.map((st) => {
    const high = st.top - st.space, low = st.bottom + st.space;
    // Everything the model called a clef standing in the first few
    // spaces of the stave, taken together. One at a time will not do: a
    // photographed treble clef comes back in two or three pieces, and
    // the topmost of them on its own is as short as a bass clef.
    const mine = read.clefs
      .map((q) => ({ ...q, x: q.x / scale, y: q.y / scale, w: q.w / scale, h: q.h / scale }))
      .filter((q) => q.y > high && q.y < low
        && q.x - q.w / 2 < st.x0 + st.space * 3.5 && q.x + q.w / 2 > st.x0 - st.space);
    if (!mine.length) return null;
    const top = Math.min(...mine.map((q) => q.y - q.h / 2));
    const bot = Math.max(...mine.map((q) => q.y + q.h / 2));
    const right = Math.max(...mine.map((q) => q.x + q.w / 2));
    // A clef as tall as the stave itself is a treble clef, which is
    // drawn from above the top line to below the bottom one; a bass clef
    // sits in the stave's top half and is half as tall.
    const kind = bot - top > (st.bottom - st.top) * 0.85 ? "treble" : "bass";
    const keyX = right + st.space * 0.5;
    return { clef: kind, keyX, keyW: 0, musicStartX: keyX + st.space * 0.45 };
  });
}
