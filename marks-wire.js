/**
 * Markings, packed small enough to travel in a URL.
 *
 * Why this file exists, in numbers. The markings are sent inside the
 * fragment of a link so that an email can be addressed to a teacher without
 * an attachment — see `marksLink` in app.js. A link has a length budget, and
 * the first version spent it like this:
 *
 *     40 strokes of real handwriting  ->  28,911 characters
 *
 * which is five times over the budget, so the link was never used and the
 * address went back to being typed by hand. The measurement that said 1,643
 * was taken on strokes whose coordinates ran in a regular pattern, and gzip
 * ate the pattern rather than the data. Real ink does not do that.
 *
 * The cost is almost entirely coordinates. A point comes out of a pointer
 * event divided by a bounding box, so it is stored as `0.4523809523809524` —
 * eighteen characters for a number whose last fourteen digits describe a
 * distance far smaller than an atom on any screen ever made.
 *
 * So: quantise and delta-code. A page is divided into 4096 steps, which is
 * about a quarter of a pixel on a tablet and invisible; each point is stored
 * as its difference from the one before it, and a difference that small fits
 * in one byte. Two bytes a point instead of thirty-seven.
 *
 * This is deliberately a module of its own with no DOM and no browser in it,
 * so the round trip can be tested in plain node: pack, unpack, compare. An
 * encoder is exactly the kind of code that is wrong in one corner, and the
 * corner is somebody's lesson.
 */

export const WIRE = 2;

// The grid. 4096 steps across a page, with a half page of headroom either
// side so that a stroke dragged off the edge is recorded where it was drawn
// rather than clamped onto the margin.
const STEPS = 4096;
const LOW = -0.5;
const SPAN = 2;
const MAX_Q = STEPS * SPAN - 1;

const MAX_FROM = 40;
const MAX_NAME = 100;

const q = (v) => {
  const n = Math.round((v - LOW) * STEPS);
  return n < 0 ? 0 : n > MAX_Q ? MAX_Q : n;
};
const unq = (n) => n / STEPS + LOW;

// ---- the little number formats ----------------------------------------

class Out {
  constructor() { this.b = []; }
  u8(n) { this.b.push(n & 0xff); }
  varint(n) {
    let v = n < 0 ? 0 : Math.floor(n);
    while (v >= 0x80) { this.b.push((v & 0x7f) | 0x80); v = Math.floor(v / 0x80); }
    this.b.push(v);
  }
  // Zigzag, so a step backwards costs the same as a step forwards. Without
  // it every negative delta would be a five-byte number and half of all
  // handwriting goes right to left.
  zig(n) { this.varint(n < 0 ? -n * 2 - 1 : n * 2); }
  str(s, max) {
    const bytes = new TextEncoder().encode(String(s ?? "").slice(0, max));
    this.varint(bytes.length);
    for (const byte of bytes) this.b.push(byte);
  }
  bytes(arr) { for (const byte of arr) this.b.push(byte); }
  done() { return new Uint8Array(this.b); }
}

class In {
  constructor(bytes) { this.b = bytes; this.i = 0; }
  u8() {
    if (this.i >= this.b.length) throw new Error("markings end early");
    return this.b[this.i++];
  }
  varint() {
    let v = 0;
    let shift = 1;
    for (let k = 0; k < 8; k++) {
      const byte = this.u8();
      v += (byte & 0x7f) * shift;
      if (!(byte & 0x80)) return v;
      shift *= 0x80;
    }
    throw new Error("a number in those markings does not end");
  }
  zig() { const v = this.varint(); return v & 1 ? -(v + 1) / 2 : v / 2; }
  str() {
    const n = this.varint();
    if (this.i + n > this.b.length) throw new Error("markings end early");
    const out = new TextDecoder().decode(this.b.subarray(this.i, this.i + n));
    this.i += n;
    return out;
  }
  take(n) {
    if (this.i + n > this.b.length) throw new Error("markings end early");
    const out = this.b.subarray(this.i, this.i + n);
    this.i += n;
    return out;
  }
}

// ---- the score's identity ---------------------------------------------
//
// A score is identified by the SHA-256 of its bytes, which arrives as 64
// hexadecimal characters. Those are 32 bytes wearing a disguise that doubles
// their size, so the disguise comes off. Anything that is not 64 hex
// characters is written as text instead, because an id this code does not
// recognise is still the only thing that can tell a teacher's markings from
// somebody else's score.
const isSha = (id) => typeof id === "string" && /^[0-9a-f]{64}$/.test(id);
const hexBytes = (hex) => {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
};
const bytesHex = (bytes) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const rgb = (colour) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(colour ?? ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
};
const hex6 = (r, g, b) =>
  `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;

// ---- out ---------------------------------------------------------------

/**
 * @param file  what `marksFile` builds: { volti, kind, score, from, at, pages }
 * @returns bytes, ready to be gzipped and base64'd into a fragment
 */
export function pack(file) {
  const o = new Out();
  o.u8(WIRE);

  const id = file?.score?.id;
  o.u8(isSha(id) ? 1 : 0);
  if (isSha(id)) o.bytes(hexBytes(id));
  else o.str(id ?? "", 80);

  o.varint(Number(file?.score?.pages) || 0);
  // Minutes, not milliseconds: nobody needs to know which second a lesson
  // was marked up, and the three digits cost more than the fact is worth.
  o.varint(Math.round(Number(file?.at ?? Date.now()) / 60000));
  o.str(file?.from ?? "", MAX_FROM);
  o.str(file?.score?.name ?? "", MAX_NAME);

  const pages = Object.entries(file?.pages ?? {})
    .map(([page, strokes]) => [Number(page), Array.isArray(strokes) ? strokes : []])
    .filter(([page, strokes]) => Number.isInteger(page) && page >= 1 && strokes.length)
    .sort((a, b) => a[0] - b[0]);

  o.varint(pages.length);
  for (const [page, strokes] of pages) {
    o.varint(page);
    o.varint(strokes.length);
    for (const st of strokes) {
      const colour = rgb(st?.c) ?? [0, 0, 0];
      o.u8(st?.h ? 1 : 0);
      o.bytes(colour);
      // Widths are a fraction of the page and the ones in use are around
      // 0.003 and 0.02, so ten-thousandths are finer than anybody can see.
      o.varint(Math.round((Number(st?.w) || 0) * 10000));

      // Quantise first, then drop the points that land on the same step as
      // the one before. A finger at rest on the glass emits samples for as
      // long as it stays there, and they are all the same point.
      const p = Array.isArray(st?.p) ? st.p : [];
      const kept = [];
      let lastX = null;
      let lastY = null;
      for (let i = 0; i + 1 < p.length; i += 2) {
        const x = q(Number(p[i]) || 0);
        const y = q(Number(p[i + 1]) || 0);
        if (x === lastX && y === lastY) continue;
        kept.push(x, y);
        lastX = x;
        lastY = y;
      }
      o.varint(kept.length / 2);
      for (let i = 0; i < kept.length; i += 2) {
        if (i === 0) { o.varint(kept[0]); o.varint(kept[1]); }
        else { o.zig(kept[i] - kept[i - 2]); o.zig(kept[i + 1] - kept[i - 1]); }
      }
    }
  }
  return o.done();
}

// ---- back in -----------------------------------------------------------

/**
 * @param bytes  what `pack` made
 * @param format the JSON markings format to claim, so the reader downstream
 *               applies the same checks it applies to a file
 * @returns the same shape `marksFile` builds
 */
export function unpack(bytes, format = 1) {
  const i = new In(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const wire = i.u8();
  // Said in the first byte so that a newer sender gets a sentence rather
  // than a stack trace: a link cannot be asked to resend itself.
  if (wire !== WIRE) throw new Error(`those markings were made by a newer version of Volti (${wire})`);

  const asSha = i.u8();
  const id = asSha ? bytesHex(i.take(32)) : i.str();
  const pageCount = i.varint();
  const at = i.varint() * 60000;
  const from = i.str();
  const name = i.str();

  const pages = {};
  const howManyPages = i.varint();
  for (let pg = 0; pg < howManyPages; pg++) {
    const page = i.varint();
    const howManyStrokes = i.varint();
    const strokes = [];
    for (let s = 0; s < howManyStrokes; s++) {
      const flags = i.u8();
      const [r, g, b] = [i.u8(), i.u8(), i.u8()];
      const w = i.varint() / 10000;
      const howManyPoints = i.varint();
      const p = [];
      let x = 0;
      let y = 0;
      for (let k = 0; k < howManyPoints; k++) {
        if (k === 0) { x = i.varint(); y = i.varint(); }
        else { x += i.zig(); y += i.zig(); }
        p.push(unq(x), unq(y));
      }
      const st = { c: hex6(r, g, b), w, p };
      if (flags & 1) st.h = 1;
      strokes.push(st);
    }
    if (strokes.length) pages[page] = strokes;
  }

  return {
    volti: format,
    kind: "marks",
    score: { id, name, pages: pageCount },
    from,
    at,
    pages,
  };
}
