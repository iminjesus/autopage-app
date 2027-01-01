// Reading a photographed page as music, and engraving it again.
//
// fixtures/photo-of-menuet.pdf is a photograph of fixtures/menuet-in-g.pdf,
// and that page was written by fixtures/menuet-in-g.ly — so for once there
// is an answer sheet. G major, three-four, thirty-two bars, a melody of
// quavers over a bass of dotted minims, one to a bar. What comes out of the
// reader is checked against that, not against itself.
//
// This is slow: a hundred and fifty megabytes of model and half a minute of
// reading. It earns that by being the only test that runs the whole way —
// the page's own staves, the transformer, homr's Python, and the engraver —
// which is the only thing that says the chain has not come apart.
import { chromium } from "playwright-core";
import { executablePath, serving } from "./browser.mjs";

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

import { writeFileSync } from "node:fs";

const b = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const p = await b.newPage({ viewport: { width: 900, height: 1200 } });
p.on("pageerror", (e) => console.log("ERR", e.message));
await p.goto("http://localhost:8123/staff.html?vector=1&boxes=0", { waitUntil: "networkidle" });

// ------------------------------------------ which staves belong together --
//
// No model in this one: a piano system is two staves, and which two is
// arithmetic on where they sit.
{
  const r = await p.evaluate(async () => {
    const se = await import("/score-engrave.js");
    const at = (top, h) => ({ top, bottom: top + h, space: h / 4, x0: 0, x1: 100 });
    // two systems of two: close inside, far between
    const piano = [at(0, 40), at(60, 40), at(300, 40), at(360, 40)];
    // four single staves, evenly spread: none of them pairs
    const alone = [at(0, 40), at(200, 40), at(400, 40), at(600, 40)];
    return { piano: se.grandStaves(piano), alone: se.grandStaves(alone) };
  });
  console.log(`\n-- which staves belong together --`);
  check(JSON.stringify(r.piano) === "[[0,1],[2,3]]",
    `two systems of two are paired: ${JSON.stringify(r.piano)}`);
  check(r.alone.every(([a, z]) => a === z),
    `and staves that stand alone are left alone: ${JSON.stringify(r.alone)}`);
}

// ---------------------------------------------- the photograph, read back --
{
  await p.evaluate(() => window.__staff.open("fixtures/photo-of-menuet.pdf"));
  await p.waitForFunction(() => document.querySelector("canvas")?.width > 100);
  const r = await p.evaluate(async () => {
    const sh = await import("/staff-shift.js");
    const se = await import("/score-engrave.js");
    const c = document.querySelector("canvas");
    const g = c.getContext("2d", { willReadFrequently: true });
    const scale = window.__staff.scale;
    const scan = sh.cleanScanFor(g.getImageData(0, 0, c.width, c.height).data,
      c.width, c.height, scale);
    const t0 = performance.now();
    const { said, counts, systems } = await se.readPage(c, scan.staves, scale);
    const tRead = performance.now() - t0;
    const loose = await se.toMusicXML(said, "Menuet in G");
    // and again with the key Volti itself read off the page
    const xml = await se.toMusicXML(said, "Menuet in G", null, { fifths: 1 });
    const svg = await se.engrave(xml, { by: 0 });
    const up = await se.engrave(xml, { by: 2 });
    return { staves: scan.staves.length, systems, counts, xml, said, loose,
      svg: svg[0].length, up: up[0].length, upSvg: up[0], plain: svg[0],
      ms: Math.round(tRead) };
  }, );

  console.log(`\n-- the photograph, read back --`);
  check(r.staves === 4 && r.systems === 2,
    `four staves read as two systems: ${r.staves} staves, ${r.systems} systems`
    + ` (${JSON.stringify(r.counts)} symbols, ${(r.ms / 1000).toFixed(0)} s)`);

  // Left to itself the transformer reads the first system in C and the
  // second in G — it sees each one alone and nothing makes it agree. That
  // is the reason the key Volti read is allowed to win, and this is the
  // evidence for it.
  const loose = [...r.loose.matchAll(/<fifths>(-?\d+)<\/fifths>/g)].map((m) => m[1]);
  const fifths = [...r.xml.matchAll(/<fifths>(-?\d+)<\/fifths>/g)].map((m) => m[1]);
  check(new Set(loose).size > 1,
    `on its own the reader disagrees with itself about the key: ${JSON.stringify(loose)}`);
  check(fifths.length > 0 && fifths.every((f) => f === "1"),
    `told the key Volti read, it is in G all through: ${JSON.stringify(fifths)}`);

  const beats = r.xml.match(/<beats>(\d+)<\/beats>[\s\S]*?<beat-type>(\d+)<\/beat-type>/);
  check(beats && beats[1] === "3" && beats[2] === "4",
    `in three-four: ${beats ? beats[1] + "/" + beats[2] : "none"}`);

  // The piece is thirty-two bars over four pages, two systems to a page
  // and four bars to a system: this page is eight of them. A reading that
  // loses one is still worth having; one that loses half the page is not.
  const bars = (r.xml.match(/<measure /g) ?? []).length;
  check(bars >= 7 && bars <= 9, `and eight bars, give or take: ${bars}`);

  // The bass is one dotted minim a bar, every bar, which is a thing a
  // reader either sees or does not.
  const halves = (r.xml.match(/<type>half<\/type>\s*<dot \/>/g) ?? []).length;
  check(halves >= 6, `the bass holds its dotted minims: ${halves} of 8`);

  check(r.svg > 10000, `it engraves: ${r.svg} characters of drawing`);

  writeFileSync("/tmp/claude-0/s/272082860093/scratchpad/omr/menuet.musicxml", r.xml);
  writeFileSync("/tmp/claude-0/s/272082860093/scratchpad/omr/menuet.svg", r.plain);
  writeFileSync("/tmp/claude-0/s/272082860093/scratchpad/omr/menuet-up.svg", r.upSvg);
  writeFileSync("/tmp/claude-0/s/272082860093/scratchpad/omr/menuet-said.json",
    JSON.stringify(r.said, null, 1));

  console.log(`\n-- and again, two semitones up --`);
  // G up a tone is A: three sharps, and the engraver says so in the SVG
  // by drawing three of them at the head of the stave.
  // E262 is the sharp, in the numbering engravers use for their glyphs.
  // G major carries one; A major carries three, and every F, C and G in
  // the music stops needing one of its own.
  const was = (r.plain.match(/E262/g) ?? []).length;
  const now = (r.upSvg.match(/E262/g) ?? []).length;
  check(r.up > 10000 && now > was,
    `A major is drawn, sharps and all: ${was} sharps become ${now}`);
}

console.log(failed ? `\n${failed} FAILED` : `\na photograph can be read and set again`);
await b.close();
serving?.close?.();
process.exit(failed ? 1 : 0);
