// The page read as the file wrote it, against two engravers who write it
// very differently.
import { readFileSync } from "node:fs";
import { ops, marks, rewrite, tokens } from "../pdf-edit.js";
import * as L from "../vendor/pdf-lib.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// ------------------------------------------------- not line by line ------
//
// The first file this was tried on writes one operator to a line, and
// splitting on newlines read it perfectly. The second wraps at eighty
// columns, so an operator lands on the line after its operands and one
// line reads `l 86.4 698.7 l 86.6 699.1 l`. Every rule written against
// lines found nothing at all on that file — not wrongly, which would have
// shown, but silently.
{
  const wrapped = "q 0.24 0 0 -0.24 18 824\ncm 945.5 389 m 945.5\n677 l S Q";
  const got = ops(wrapped).map((o) => o.op);
  check(got.join(" ") === "q cm m l S Q",
    `an operator split from its operands is still that operator: ${got.join(" ")}`);
  const cm = ops(wrapped).find((o) => o.op === "cm");
  check(cm.args.length === 6 && cm.args[5].value === 824,
    `and it keeps all six of them: ${cm.args.map((a) => a.value).join(" ")}`);
}

// ------------------------------------------------------- the corners -----
{
  const t = tokens("(a\\)b) (c(d)e) <414243> /Nm 1.5 -2 .5 BT");
  check(t[0].value === "a\\)b", `a closing bracket spelled out is not the end of the string: ${t[0].value}`);
  check(t[1].value === "c(d)e", `nor is a nested pair: ${t[1].value}`);
  check(t[2].kind === "hex" && t[2].value === "414243", `a hex string is its own kind: ${t[2].kind}`);
  check(t[3].kind === "name" && t[3].value === "Nm", `a name drops its slash: ${t[3].value}`);
  check(t.slice(4, 7).map((x) => x.value).join(" ") === "1.5 -2 0.5",
    `numbers come back as numbers: ${t.slice(4, 7).map((x) => x.value).join(" ")}`);
  // An inline image puts raw bytes in the middle of the stream, and they
  // are not tokens: read as tokens they are a few hundred stray operators.
  const img = ops("BI /W 2 /H 2 ID \x00\xff(q Q m l) EI 1 0 0 1 5 5 cm");
  check(img.map((o) => o.op).join(" ") === "BI cm",
    `an inline image's bytes are not operators: ${img.map((o) => o.op).join(" ")}`);
}

// ------------------------------------------------- what is where ---------
//
// A mark's place is the page's own, in points from its corner, whatever
// nest of transforms the file reached it through. One engraver puts each
// stave line at its own `cm` translate and draws from nought to nought;
// another leaves the transform alone and writes the coordinates out.
{
  const a = marks("q 1 0 0 1 36 639 cm 0 0 m 535 0 l S Q").paths[0];
  check(Math.abs(a.y0 - 639) < 0.01 && Math.abs(a.x1 - 571) < 0.01,
    `a rule placed by its transform: ${a.x0}..${a.x1} at ${a.y0}`);
  const b = marks("q 0.24 0 0 -0.24 18 824 cm 75 770 m 2305 770 l S Q").paths[0];
  check(Math.abs(b.y0 - 639.2) < 0.1 && Math.abs(b.x1 - 571.2) < 0.1,
    `and one written out in a flipped, scaled space: ${b.x0.toFixed(1)}..${b.x1.toFixed(1)} at ${b.y0.toFixed(1)}`);
  const t = marks("BT /F1 1 Tf 18.48 0 0 18.48 40 625 Tm (&)Tj 0.958 0.25 Td (b)Tj ET").shows;
  check(t.length === 2 && Math.abs(t[0].x - 40) < 0.01,
    `a glyph placed by a text matrix: ${t[0]?.x}`);
  check(Math.abs(t[1].x - (40 + 0.958 * 18.48)) < 0.01 && Math.abs(t[1].y - (625 + 0.25 * 18.48)) < 0.01,
    `and the next one, a relative step along the chain: ${t[1]?.x.toFixed(2)}, ${t[1]?.y.toFixed(2)}`);
}

// ------------------------------------------------- writing it back -------
{
  const src = "q 1 0 0 1 36 639 cm 0 0 m 535 0 l S Q";
  check(rewrite(src, []) === src, "no edits is no change");
  const out = rewrite(src, [{ at: 13, end: 16, text: "700" }]);
  check(out === "q 1 0 0 1 36 700 cm 0 0 m 535 0 l S Q", `an edit lands where it was found: ${out}`);
  let threw = false;
  try { rewrite(src, [{ at: 0, end: 10, text: "x" }, { at: 5, end: 15, text: "y" }]); } catch { threw = true; }
  check(threw, "and two edits over the same span are refused rather than one being lost");
}

// ------------------------------------------- against real engraving ------
//
// The stave's own rules are the one thing every score has and nothing else
// on the page looks like: long, flat, and five to a stave. What they are
// worth here is the size of the page's own step, which everything else is
// measured in.
const content = (file) => {
  const doc = L.PDFDocument.load(readFileSync(file), { updateMetadata: false });
  return doc.then((d) => {
    const c = d.getPage(0).node.Contents();
    const parts = c instanceof L.PDFArray ? c.asArray().map((r) => d.context.lookup(r)) : [c];
    return parts.map((s) => Buffer.from(L.decodePDFRawStream(s).decode()).toString("latin1"));
  });
};
for (const [file, staves, space] of [
  ["fixtures/lead-sheet-in-g.pdf", 2, 4.73],
  ["fixtures/nocturne-in-e-flat.pdf", 4, 5.73],
  ["fixtures/menuet-in-g.pdf", 4, 8.98],
  ["fixtures/low-bass-in-b-flat.pdf", 2, 4.98],
  ["fixtures/piano-in-e.pdf", 6, 4.98],
  ["fixtures/viola-and-piano-in-g.pdf", 12, 5.98],
  ["fixtures/ledgers-in-c.pdf", 1, 4.95],
]) {
  const found = [];
  for (const text of await content(file)) {
    for (const p of marks(text).paths) {
      if (p.y1 - p.y0 < 1 && p.x1 - p.x0 > 150) found.push(Math.round(p.y0 * 20) / 20);
    }
  }
  const ys = [...new Set(found)].sort((a, b) => a - b);
  // Five to a stave, evenly spaced, is what a stave is and what nothing
  // else on a page of music is.
  const got = [];
  for (let i = 0; i + 4 < ys.length;) {
    const gaps = [1, 2, 3, 4].map((k) => ys[i + k] - ys[i + k - 1]);
    if (Math.max(...gaps) - Math.min(...gaps) < Math.max(...gaps) * 0.08) { got.push(gaps[0]); i += 5; }
    else i++;
  }
  const name = file.replace(/.*\//, "");
  check(got.length === staves, `${name}: ${got.length} staves of five, ${staves} expected`);
  const mid = got.length ? got.sort((a, b) => a - b)[got.length >> 1] : 0;
  check(Math.abs(mid - space) < 0.06, `and a space of ${mid.toFixed(2)}pt, ${space} expected`);
}

console.log(bad ? `\n${bad} failed` : "\nthe page reads the same however it was written");
process.exit(bad ? 1 : 0);
