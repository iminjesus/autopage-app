/**
 * A photograph of a page, made from a page we already have.
 *
 * The scans that sent us looking belong to their publishers — a Korean lead
 * sheet and a Faber edition of Eric Coates — so neither can live here. What
 * can live here is our own menuet, photographed: rendered, then put through
 * the three things a scanner does to a page that stop the finders cold.
 *
 *   - **Grey.** Ink comes back at about two thirds of the paper's brightness
 *     rather than black, so a test for "darker than 128" finds nothing.
 *   - **A lean.** A fifth of a degree is enough: a stave line then drifts
 *     four pixels across the width and no single row is solid.
 *   - **Dirt.** JPEG at eighty per cent, over a little noise, which breaks a
 *     thin line into dashes the way paper texture does.
 *   - **Weight**, optionally. A tired copier lays every line down thicker
 *     than it was drawn, and a stave line four pixels thick is the one that
 *     does the damage: three rows was a generous allowance for a line, and
 *     the row left over puts ink in every column of the stave, which welds
 *     the brace, the clef and the first bar of music into one shape.
 *
 * Run: node tools/make-scanned-score.mjs <source.pdf> <out.pdf> [spread]
 */
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { writeFileSync } from "node:fs";

const src = process.argv[2] ?? "fixtures/menuet-in-g.pdf";
const out = process.argv[3] ?? "fixtures/scanned-menuet.pdf";
const SPREAD = Number(process.argv[4] ?? 0);   // rows the ink is spread over

// What a scanner does, as numbers rather than adjectives.
const PAPER = 250;      // white comes back just under white
const INK = 170;        // and black comes back grey — above the usual 128 cut
const LEAN = 0.0025;    // rows per column: a fifth of a degree
const NOISE = 6;        // paper texture, which is what breaks a line into dashes
const QUALITY = 0.8;

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage();
await page.goto("http://localhost:8123/staff.html");
await page.waitForFunction("window.__staff");

const shot = await page.evaluate(async ([paper, ink, lean, noise, quality, from, spread]) => {
  const doc = await pdfjsLib.getDocument(from).promise;
  const p = await doc.getPage(1);
  const vp = p.getViewport({ scale: 2 });
  const c = document.createElement("canvas");
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  await p.render({ canvasContext: g, viewport: vp }).promise;

  const img = g.getImageData(0, 0, c.width, c.height);
  let src = Uint8ClampedArray.from(img.data);
  // Ink that has spread. The darkest pixel anywhere within reach wins, which
  // is what a worn drum does to a page: nothing moves, everything fattens.
  if (spread > 0) {
    const grown = Uint8ClampedArray.from(src);
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        let dark = 255;
        for (let k = -spread; k <= spread; k++) {
          const yy = y + k;
          if (yy < 0 || yy >= c.height) continue;
          dark = Math.min(dark, src[(yy * c.width + x) * 4]);
        }
        const at = (y * c.width + x) * 4;
        grown[at] = grown[at + 1] = grown[at + 2] = dark;
      }
    }
    src = grown;
  }
  const d = img.data;
  // A fixed sequence, so the fixture is the same file every time it is made.
  let seed = 20261227;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let x = 0; x < c.width; x++) {
    const off = Math.round(x * lean);
    for (let y = 0; y < c.height; y++) {
      const to = (y * c.width + x) * 4;
      const from = y + off;
      let v = 255;
      if (from >= 0 && from < c.height) v = src[(from * c.width + x) * 4];
      // Black becomes grey ink, white becomes grey paper, and everything in
      // between is carried across in proportion.
      const level = ink + (v / 255) * (paper - ink) + (rand() - 0.5) * noise;
      const clamped = Math.max(0, Math.min(255, Math.round(level)));
      d[to] = d[to + 1] = d[to + 2] = clamped;
      d[to + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return { jpeg: c.toDataURL("image/jpeg", quality), w: c.width, h: c.height,
    pw: vp.width / 2, ph: vp.height / 2 };
}, [PAPER, INK, LEAN, NOISE, QUALITY, src, SPREAD]);
await browser.close();

const jpeg = Buffer.from(shot.jpeg.split(",")[1], "base64");

// A PDF with one page and nothing on it but the photograph.
const objs = [
  Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
  Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
  Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${shot.pw.toFixed(2)} ${shot.ph.toFixed(2)}] ` +
    `/Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>`),
  null,
  null,
];
const stream = Buffer.from(`q ${shot.pw.toFixed(2)} 0 0 ${shot.ph.toFixed(2)} 0 0 cm /Im0 Do Q`);
objs[3] = Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`), stream, Buffer.from("\nendstream")]);
objs[4] = Buffer.concat([
  Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${shot.w} /Height ${shot.h} ` +
    `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
  jpeg, Buffer.from("\nendstream")]);

const parts = [Buffer.from("%PDF-1.4\n")];
const offsets = [];
let at = parts[0].length;
for (const [i, o] of objs.entries()) {
  offsets.push(at);
  const body = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from("\nendobj\n")]);
  parts.push(body);
  at += body.length;
}
const xref = [Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`)];
for (const off of offsets) xref.push(Buffer.from(`${String(off).padStart(10, "0")} 00000 n \n`));
xref.push(Buffer.from(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`));
writeFileSync(out, Buffer.concat([...parts, ...xref]));
console.log(`${out}: from ${src}, ${shot.w}x${shot.h}, ink ${INK} on paper ${PAPER}, ` +
  `leaning ${(Math.atan(LEAN) * 180 / Math.PI).toFixed(2)}°` +
  (SPREAD ? `, ink spread over ${SPREAD * 2 + 1} rows` : ""));
