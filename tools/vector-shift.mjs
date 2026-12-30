// Moving the music instead of the picture of it, against real engraving.
//
// What is asked is the one thing that must be true and that a picture
// could never be asked: every notehead on the page is exactly where it was
// plus the move, to the point, and everything the move was not for is
// where it was to the point. The output is read back out of the file it
// was written to, not looked at.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const browser = await chromium.launch({ executablePath });
const p = await browser.newPage({ viewport: { width: 900, height: 700 } });
p.on("pageerror", (e) => { bad++; console.log("FAIL page threw: " + e.message); });
await p.goto("http://127.0.0.1:8123/staff.html");

const run = (file, semitones, steps) => p.evaluate(async ([file, semitones, steps]) => {
  const pdfjsLib = await import("./vendor/pdf.js");
  const L = await import("./vendor/pdf-lib.js");
  const S = await import("./staff-shift.js");
  const V = await import("./vector-shift.js");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.js";

  const bytes = new Uint8Array(await (await fetch(file)).arrayBuffer());
  const read = async (data) => {
    const doc = await pdfjsLib.getDocument({ data: data.slice() }).promise;
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    return { glyphs: S.glyphsOf(await page.getTextContent(), vp.height), h: vp.height, w: vp.width };
  };
  const before = await read(bytes);

  const doc = await L.PDFDocument.load(bytes);
  const node = doc.getPage(0).node;
  const c = node.Contents();
  const parts = c instanceof L.PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  const texts = parts.map((part) =>
    new TextDecoder("latin1").decode(L.decodePDFRawStream(part).decode()));
  const got = V.shiftPage({ texts, glyphs: before.glyphs, pageHeight: before.h,
    pageWidth: before.w, semitones });
  if (!got || got.why) return { why: got?.why ?? "nothing to move" };
  const { report } = got;
  const stream = doc.context.flateStream(Uint8Array.from(got.text, (ch) => ch.charCodeAt(0) & 255));
  node.set(L.PDFName.of("Contents"), doc.context.register(stream));
  const after = await read(await doc.save());

  /**
   * Every notehead one step along, measured in the file.
   *
   * Not by looking, and not through pdf.js, which runs adjacent text
   * together and then reports a rising figure as five glyphs at one
   * height. The stream has each one's own matrix. So the characters that
   * are noteheads are learned once from the page as it arrived, and then
   * the same characters are found in the page as it was written back and
   * asked where they are.
   */
  const P = await import("./pdf-edit.js");
  const close = (a, b) => Math.abs(a) < b;
  const key = (h) => `${h.font}\u0000${h.str}`;
  const was = P.marks(texts.join("\n")).shows;
  const kinds = S.classifyGlyphs(before.glyphs, V.stavesFrom(P.marks(texts.join("\n")).paths,
    before.h, Math.min(150, before.w * 0.25)));
  const heads = new Set();
  for (const h of was) {
    const g = before.glyphs.find((q) => close(q.x - h.x, 0.6) && close(q.ty - (before.h - h.y), 0.6));
    if (g && S.isHead(kinds, g)) heads.add(key(h));
  }
  const now = P.marks(got.text).shows.filter((h) => heads.has(key(h)));
  const mine = was.filter((h) => heads.has(key(h)));
  const step = V.stavesFrom(P.marks(texts.join("\n")).paths, before.h,
    Math.min(150, before.w * 0.25))[0].half;
  let right = 0, wrong = 0;
  for (const h of mine) {
    const to = now.find((q) => close(q.x - h.x, 0.05) && close(q.y - h.y - step * steps, 0.05));
    if (to) right++; else wrong++;
  }
  /**
   * And the ledger lines, asked of the page as it was written back.
   *
   * Worked out here from scratch rather than from anything the mover
   * believes: where the staves are, where the noteheads ended up, and
   * which rungs a note at that pitch has to have. A rung that no note
   * wants and a note whose rung is missing are both failures.
   */
  const out2 = P.marks(got.text);
  const sv = V.stavesFrom(out2.paths, before.h, Math.min(150, before.w * 0.25));
  const near2 = (y) => { let b = null, h = 1e9;
    for (const t of sv) { const a = y < t.top ? t.top - y : y > t.bottom ? y - t.bottom : 0;
      if (a < h) { h = a; b = t; } } return b; };
  const rungsFor = (deg) => { const r = [];
    if (deg <= -1.5) for (let g = -2; g >= deg - 0.4; g -= 2) r.push(g);
    if (deg >= 9.5) for (let g = 10; g <= deg + 0.4; g += 2) r.push(g);
    return r; };
  let missing = 0, spare = 0, want = 0;
  const lines = out2.paths.filter((q) => q.y1 - q.y0 < 1
    && q.x1 - q.x0 > sv[0].space * 0.8 && q.x1 - q.x0 < sv[0].space * 4);
  const ends = out2.shows.filter((h) => heads.has(key(h))).map((h) => {
    const y = before.h - h.y, t = near2(y);
    return { t, mid: h.x + t.space * 0.6, deg: S.degreeOf(t, y) };
  });
  const sits = (q, n) => n.mid > q.x0 - n.t.space * 0.4 && n.mid < q.x1 + n.t.space * 0.4;
  for (const n of ends) {
    for (const g of rungsFor(n.deg)) {
      want++;
      if (!lines.some((q) => sits(q, n)
        && Math.round(S.degreeOf(n.t, before.h - (q.y0 + q.y1) / 2)) === g)) missing++;
    }
  }
  for (const q of lines) {
    const t = near2(before.h - (q.y0 + q.y1) / 2);
    const g = Math.round(S.degreeOf(t, before.h - (q.y0 + q.y1) / 2));
    if (!ends.some((n) => sits(q, n) && rungsFor(n.deg).includes(g))) spare++;
  }

  return { report, streams: parts.length, signChange: report.signChange ?? 0,
    want, missing, spare,
    before: before.glyphs.length, after: after.glyphs.length, right, wrong };
}, [file, semitones, steps]);

// What it can do, and what it says no to.
//
// It writes no shape the page has not already written. A signature made of
// a mark this engraver never set — flats where the page has only sharps —
// is refused, and the caller falls back to the picture, which can draw.
//
// Menuet is refused for a plainer reason, and the reason is worth writing
// down: LilyPond sets the clef and the key sharp after it in a single
// show, so there is no separate mark there to take away. Splitting a show
// is the next piece of work; until then this says so instead of guessing.
for (const [file, semis, steps, want, note, tucked, shoved] of [
  ["fixtures/lead-sheet-in-g.pdf", -2, -1, "refused", "a sharp page cannot be given flats"],
  ["fixtures/menuet-in-g.pdf", 2, 1, "refused", "the clef and the key sharp share one show"],
  ["fixtures/nocturne-in-e-flat.pdf", 2, 1, "moved", "three flats down to one", 5],
  ["fixtures/nocturne-in-e-flat.pdf", -2, -1, "refused", "five flats will not fit where three were engraved"],
  ["fixtures/low-bass-in-b-flat.pdf", -2, -1, "moved", "two flats up to four, and the room found for them", 1, 2],
]) {
  const got = await run(file, semis, steps);
  const name = `${file.replace(/.*\//, "")} ${semis > 0 ? "+" : ""}${semis}`;
  if (want === "refused") {
    check(!!got.why, `${name}: refused rather than faked — ${note}`);
    continue;
  }
  check(!got.why, `${name}: moved by the file's own drawing — ${got.why ?? note}`);
  if (got.why) continue;
  check(got.after - got.before === got.signChange,
    `and the only glyphs gained or lost are the signature's: ${got.before} before, ${got.after} after`
    + `, ${got.signChange >= 0 ? "+" : ""}${got.signChange} wanted`);
  check(got.report.notes > 0 && got.report.moved > 0,
    `${got.report.notes} noteheads, ${got.report.moved} stems, beams and ledgers`
    + `, ${got.report.left} marks it could not name and left alone`);
  check(got.wrong === 0 && got.right > 0,
    `and every notehead in the file is one step along: ${got.right} of ${got.right + got.wrong}`);
  check(got.missing === 0 && got.spare === 0,
    `and the ledger lines are the stave's own grid: ${got.want} rungs wanted`
    + `, ${got.missing} missing, ${got.spare} ruled that no note wants`);
  check(got.report.tucked === tucked,
    `and ${got.report.tucked} marks tucked in front of a note travelled with it`
    + `, ${tucked} expected`);
  if (shoved != null) {
    check(got.report.shoved === shoved,
      `and ${got.report.shoved} marks moved over to make room for a longer signature`
      + `, ${shoved} expected`);
  }
}

await browser.close();
console.log(bad ? `\n${bad} failed` : "\nthe music moves and the stave stays");
process.exit(bad ? 1 : 0);
