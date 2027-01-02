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

/**
 * The lines the setting was drawn in, beside the lines the page had.
 *
 * `kept` is the promise that matters: the measure each of the page's
 * lines ended on is a measure the setting ends a line on too. A line
 * too wide for the page is split further, and that is allowed; two of
 * the page's lines running into one is not.
 */
const lines = async (p) => {
  const [set, read] = await p.evaluate(async () => {
    const se = await import("./score-engrave.js");
    return [window.__autopage.musicLines,
      se.measuresPerSystem(window.__autopage.musicSaid(1))];
  });
  const ends = (ns) => { let t = 0; return ns.slice(0, -1).map((n) => (t += n)); };
  return { set, read, kept: ends(read).every((e) => ends(set).includes(e)) };
};

import { writeFileSync } from "node:fs";

const b = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
let p = await b.newPage({ viewport: { width: 900, height: 1200 } });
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

// ------------------------------------------ who says what key it is in --
//
// The reading writes a key signature at the head of every system and can
// disagree with itself across a page; Volti reads the signature once off
// the stave and can be wrong about it. Neither gets to win outright.
{
  console.log(`\n-- who says what key it is in --`);
  const r = await p.evaluate(async () => {
    const se = await import("/score-engrave.js");
    const say = (n, c) => Array(c).fill(`keySignature_${n} . . . . .`);
    return {
      most: se.keyVote([...say(-4, 3), ...say(0, 1), "note-C4 . . . . ."]),
      split: se.keyVote([...say(0, 1), ...say(1, 1)]),
      none: se.keyVote(["note-C4 . . . . ."]),
    };
  });
  check(r.most.best === -4 && !r.most.tied,
    `four systems in four flats and one in none is a page in four flats:`
    + ` ${JSON.stringify(r.most.counts)}`);
  check(r.split.tied,
    `and a page split down the middle says so rather than picking:`
    + ` ${JSON.stringify(r.split.counts)}`);
  check(r.none === null, `a reading with no key signature in it: ${r.none}`);
}

// ---------------------------------- a file that did not arrive is not a file --
//
// The writer's files are fetched one by one and written to disk under
// their own names. A server that has not got one does not say nothing: it
// says "not found" and hands over a page of HTML, and HTML written under
// a .py name is a Python file until Python reads it — which on the phone
// was two minutes later, complaining about a decimal literal in a
// stylesheet. So each one is looked at, and a reading that cannot be done
// stops at once and names the file.
{
  console.log(`\n-- a file that did not arrive is not a file --`);
  const said = await p.evaluate(async () => {
    const se = await import("/score-engrave.js");
    const was = se.FROM.python;
    se.FROM.python = new URL("./model/py-not-here/", location.href).href;
    try {
      await se.toMusicXML(["clef-G2 . . . . ."], "nothing");
      return "it went ahead without them";
    } catch (err) {
      return String(err?.message ?? err);
    } finally {
      se.FROM.python = was;
    }
  });
  check(/missing|web page/.test(said) && /files\.json|\.py/.test(said),
    `it stops and names what is missing: ${JSON.stringify(said.slice(0, 80))}`);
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

// ------------------------------------ the slow road is left for a faster --
//
// A phone's graphics card is very good at the encoder, which is one big
// sum, and can be very bad at the decoder, which is hundreds of tiny
// ones. There is no telling which from here, so the reader starts, looks
// at the clock, and begins again on the processor if it is crawling.
// This container has no card at all, so the reader is told there is one
// and that anything slower than instant is crawling.
{
  console.log(`\n-- the slow road is left for a faster --`);
  const out = await p.evaluate(async () => {
    const sh = await import("/staff-shift.js");
    const se = await import("/score-engrave.js");
    const c = document.querySelector("canvas");
    const g = c.getContext("2d", { willReadFrequently: true });
    const scale = window.__staff.scale;
    const scan = sh.cleanScanFor(g.getImageData(0, 0, c.width, c.height).data,
      c.width, c.height, scale);
    const said = [];
    se.clock.pretendCard = true;
    se.clock.crawl = 0;          // everything is too slow
    se.clock.check = 7;          // and look early
    try {
      const at = performance.now();
      const got = await se.readPage(c, scan.staves, scale, (line) => said.push(line));
      return { said, on: se.ranOn(), counts: got.counts,
        secs: Math.round((performance.now() - at) / 1000) };
    } finally {
      se.clock.pretendCard = false;
      se.clock.crawl = 700;
      se.clock.check = 23;
    }
  });

  check(out.said.some((l) => /beginning again on the processor/.test(l)),
    `it says it is taking the other road: `
    + JSON.stringify(out.said.find((l) => /processor/.test(l)) ?? out.said.at(-1)));
  check(out.on === "wasm", `and it ends up on the processor: ${out.on}`);
  check(out.counts.length === 2 && out.counts.every((c) => c > 10),
    `and the reading is whole, not half of one: ${JSON.stringify(out.counts)}`);
}

// --------------------------------------------- and the button in the app --
//
// The chain above is the chain; this is whether a person can reach it. A
// photograph is opened, the button is pressed, and what comes back has to
// be the reading — not the photograph, and not a blank page. Then the key
// is changed, which must not read anything again, and then the way back.
{
  // On a phone's own screen, three device pixels to the CSS one. That is
  // where a setting is read, and it is the only place the difference
  // between drawing at two of every three pixels and all of them can be
  // seen at all.
  const phone = await b.newContext({ viewport: { width: 412, height: 900 },
    deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const older = p;
  p = await phone.newPage();
  p.on("pageerror", (e) => console.log("ERR", e.message));
  await older.close();
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
  // The same photographed page twice. The second one is never read: it
  // is there so that turning to a page that has not had its minute can
  // be checked, which a one-page file cannot show.
  await p.setInputFiles("#fileInput",
    `${process.cwd()}/fixtures/photo-of-menuet-twice.pdf`);
  await p.waitForFunction(() => window.__autopage.picturePages.length > 0, { timeout: 60000 });
  await p.waitForTimeout(1200);
  // The other reader's offer covers the panel on a screen this size, and
  // comes back for each new page. It is a fair thing to meet here —
  // somebody who says "not now" to the 70 MB reader must still be able
  // to reach this one.
  const notNow = async () => {
    if (await p.evaluate(() => !document.getElementById("readCard")?.hidden
      && !document.getElementById("readAsk")?.hidden)) {
      await p.click("#readNo");
      await p.waitForTimeout(600);
    }
  };
  await notNow();
  await p.click("#scoreTab");

  const offered = await p.evaluate(() => ({
    row: !document.getElementById("keySetRow")?.hidden,
    says: document.getElementById("keySet")?.textContent ?? "",
    pages: window.__autopage.state.pageCount,
  }));

  console.log(`\n-- and the button in the app --`);
  check(offered.row, `a photograph is offered the reading without being asked: ${offered.row}`);
  check(/read this score as music/i.test(offered.says),
    `and the button says what it will do: ${JSON.stringify(offered.says.trim())}`);
  check(offered.pages === 2, `the file has two pages: ${offered.pages}`);

  // What is on the glass, summed: how much ink, and a number that changes
  // if any of it moves. Asking whether the page changed by looking at it
  // is the only way to catch a reading that was made and never drawn.
  const glass = () => p.evaluate(() => {
    const c = document.getElementById("scoreCanvas");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 140) { dark++; sum = (sum * 31 + i) % 1000000007; }
    }
    return { dark, sum, w: c.width, h: c.height };
  });
  const was = await glass();

  const stood = await p.evaluate(() => window.__autopage.state.page);
  await notNow();
  await p.click("#keySet");
  // While it reads, the page is held still. A reading is minutes long and
  // the camera is live for all of them, so without this the score is read
  // from page one and the reader is left wherever the gestures took them.
  await p.waitForFunction(() => window.__autopage.reading, { timeout: 30000 });
  check(true, `it holds the page still while it reads`);
  await p.waitForFunction(
    () => window.__autopage.setAsMusic || window.__autopage.musicWhy,
    { timeout: 300000 });
  check(await p.evaluate(() => !window.__autopage.reading),
    `and lets go when it is done`);
  check(await p.evaluate(() => window.__autopage.state.page) === stood,
    `and leaves the reader on the page they were standing on: ${stood}`);
  // The reading is set before the page is drawn and the panel written, so
  // waiting on the reading alone reads the panel a moment too early.
  await p.waitForFunction(
    () => (document.getElementById("keySetNote")?.textContent ?? "").length > 0,
    { timeout: 30000 });
  await p.waitForTimeout(400);
  const set = await glass();
  const after = await p.evaluate(() => ({
    note: document.getElementById("keySetNote")?.textContent ?? "",
    card: !document.getElementById("readCard")?.hidden,
    why: window.__autopage.musicWhy,
  }));

  check(!after.why, `it is read without trouble: ${after.why ?? "none"}`);
  check(set.dark > 2000, `the page that comes back has music on it: ${set.dark} dark pixels`);
  check(set.sum !== was.sum,
    `and it is not the photograph still sitting there: ${set.dark} dark against ${was.dark}`);
  check(!after.card, `the card does not stay over it: ${after.card}`);

  // The title is the page's own, photographed, sitting above the setting.
  // None of it can be read — it is not notes — and none of it needs to
  // be: it is already there, in the player's ink, above the first stave.
  const top = await p.evaluate(() => {
    const c = document.getElementById("scoreCanvas");
    const band = Math.round(c.height * 0.06);
    const d = c.getContext("2d").getImageData(0, 0, c.width, band).data;
    let dark = 0;
    let edges = 0;
    for (let y = 0; y < band; y++) {
      for (let x = 0; x < c.width; x++) {
        if (d[(y * c.width + x) * 4] >= 120) continue;
        dark++;
        if (x < 2 || x >= c.width - 2) edges++;
      }
    }
    return { dark, edges, band };
  });
  check(top.dark > 150,
    `and the page keeps its own title above it: ${top.dark} dark pixels`
    + ` in the top ${top.band}`);
  check(top.edges === 0,
    `and the title fits the page rather than running off it:`
    + ` ${top.edges} dark pixels against the side edges`);

  // A stave is given in the page's own units and the canvas is in pixels,
  // and for a while the title was cut with one number from each. Both
  // ends of the band were wrong together, so the band still looked
  // sensible beside itself — it stopped a third of the way up the title
  // and the page wore the bottom of its own name. What gives it away is
  // the band set against the canvas it is cut from: everything above the
  // first stave is the title block, and the band should be most of it.
  const band = await p.evaluate(() => window.__autopage.musicHead);
  const share = band ? (band.b - band.a) / band.staveTop : 0;
  check(share > 0.45,
    `and the band keeps most of what stands above the first stave:`
    + ` ${(share * 100).toFixed(0)}% of it`);
  // Drawn at every pixel the screen has. A 3x phone served a 2x canvas
  // sees a sharp picture stretched by half again, which is the other
  // half of "흐리고".
  const pix = await p.evaluate(() => {
    const c = document.getElementById("scoreCanvas");
    return { w: c.width, css: c.clientWidth, dpr: devicePixelRatio };
  });
  check(Math.abs(pix.w / pix.css - pix.dpr) < 0.05,
    `and at every pixel the screen has: ${pix.w} across ${pix.css} at ${pix.dpr}x`);
  // Two pages of a menuet, which nobody sings: the note should offer
  // the photographed title block and say plainly that what was written
  // among the staves did not come with it. On a page that is sung, the
  // same sentence says the opposite — the words are carried too — and
  // the check below it, on fixtures/photo-of-words.pdf, is that one.
  check(/Anything written among the staves is not in it/.test(after.note)
    && /2 pages/.test(after.note)
    && /title block is your photograph/.test(after.note),
    `and it says what it is and what is not in it: ${JSON.stringify(after.note.trim().slice(0, 110))}`);

  // A key change must not read anything again: the reading is of the page
  // as printed, and the engraver does the rest.
  const at = Date.now();
  await p.evaluate(() => { window.__autopage.setKeyShift(2); });
  await p.waitForTimeout(2500);
  const moved = await p.evaluate(() => ({
    shift: window.__autopage.keyShift,
    still: window.__autopage.setAsMusic,
  }));
  const took = Date.now() - at;
  check(moved.shift === 2 && moved.still,
    `the key changes and the page stays set: ${moved.shift}, ${moved.still}`);
  check(took < 20000, `without reading it again: ${(took / 1000).toFixed(1)} s`);

  // The second page was read too, by the same press, and it is set as
  // music like the first — no second minute, no second button.
  {
    const on2 = await glass();
    await p.evaluate(() => document.getElementById("nextBtn")?.click());
    await p.waitForTimeout(2500);
    const over = await p.evaluate(() => ({
      page: window.__autopage.state.page,
      set: window.__autopage.setAsMusic,
      kept: window.__autopage.musicPages,
    }));
    const drawn = await glass();
    check(over.page === 2 && over.kept.length === 2,
      `one press read both pages: on page ${over.page}, read ${JSON.stringify(over.kept)}`);
    check(over.set && drawn.dark > 2000 && drawn.sum !== on2.sum,
      `and the second one is set as music too: ${drawn.dark} dark pixels`);
    await p.evaluate(() => document.getElementById("prevBtn")?.click());
    await p.waitForTimeout(1500);
  }


  // Turning pages closed the panel behind us.
  await notNow();
  if (await p.evaluate(() => document.getElementById("keySet")?.offsetParent === null)) {
    await p.click("#scoreTab");
    await p.waitForTimeout(500);
  }
  await p.click("#keySet");
  await p.waitForTimeout(1500);
  const back = await p.evaluate(() => ({
    set: window.__autopage.setAsMusic,
    kept: window.__autopage.musicPages,
    says: document.getElementById("keySet")?.textContent ?? "",
  }));

  check(!back.set && back.kept.length === 2,
    `there is a way back, and the reading is not thrown away:`
    + ` ${JSON.stringify(back.says.trim())}, kept ${JSON.stringify(back.kept)}`);

  // --- and a photograph need never be a PDF ---
  //
  // "pdf로 만드는과정없이 그림파일을 바로 read a score해서." The pages are
  // still bound into a PDF, because that is what the app opens and keeps,
  // but the reading is done on the photographs themselves.
  console.log(`\n-- a photograph, straight to music --`);
  await notNow();
  await p.setInputFiles("#fileInput", `${process.cwd()}/fixtures/photo-of-menuet.jpg`);
  await p.waitForSelector("#scanCard", { state: "visible", timeout: 15000 });
  check(true, "a photograph opens the scanner, not the reader");

  await p.waitForFunction(() => !window.__autopage.scanBusy, { timeout: 30000 });
  await p.click("#scanKeep");
  await p.waitForFunction(() => window.__autopage.scanKept.length === 1
    && !window.__autopage.scanBusy, { timeout: 60000 });
  check(await p.isVisible("#scanMusic"),
    "and once a page is kept it can be read as music from there");

  const began = Date.now();
  await p.click("#scanMusic");
  await p.waitForFunction(() => window.__autopage.setAsMusic || window.__autopage.musicWhy,
    { timeout: 900000 });
  const why = await p.evaluate(() => window.__autopage.musicWhy);
  check(!why, `the photograph is read without being opened as a PDF: ${why ?? "none"}`);

  await p.waitForTimeout(1200);
  const made = await glass();
  const piano = (/<staves>(\d+)<\/staves>/.exec(
    await p.evaluate(() => window.__autopage.musicXml(1))) ?? [0, "1"])[1];
  check(piano === "2", `a piano page keeps both of its staves: ${piano}`);
  check(made.dark > 20000,
    `and what comes back is set music: ${made.dark} dark pixels, in`
    + ` ${((Date.now() - began) / 1000).toFixed(0)} s`);
  const strip = await p.evaluate(() => window.__autopage.musicHead);
  const kept = strip ? (strip.b - strip.a) / strip.staveTop : 0;
  check(kept > 0.45,
    `with the photographed title above it: ${(kept * 100).toFixed(0)}% of what`
    + ` stands above the first stave`);
  check(await p.evaluate(() => window.__autopage.picturePages.length >= 1),
    "and the pages are bound into a score all the same, to keep");

  // --- and no stave the page has not got ---
  //
  // A piano page is two staves joined by a brace; a lead sheet is one
  // line with chord names over it and no bass clef anywhere on it. The
  // writer used to be told, flatly, that every page had a lower staff,
  // so a lead sheet came back with an empty stave ruled under every line
  // of it: "낮은음자리표도 없는데 굳이 남겨놔야돼?"
  console.log(`\n-- and no stave the page has not got --`);
  const shapeOf = (xml) => ({
    staves: Number((/<staves>(\d+)<\/staves>/.exec(xml) ?? [0, "1"])[1]),
    clefs: [...xml.matchAll(/<sign>(\w)<\/sign>/g)].map((m) => m[1]).join(""),
    part: (/<part-name>([^<]*)<\/part-name>/.exec(xml) ?? [0, ""])[1],
  });
  await notNow();
  await p.setInputFiles("#fileInput", `${process.cwd()}/fixtures/photo-of-lead-sheet.pdf`);
  await p.waitForFunction(() => window.__autopage.picturePages.length > 0, { timeout: 60000 });
  await p.waitForTimeout(1000);
  await notNow();
  if (await p.evaluate(() => document.getElementById("keySet")?.offsetParent === null)) {
    await p.click("#scoreTab");
    await p.waitForTimeout(500);
    await notNow();
  }
  await p.click("#keySet");
  await p.waitForFunction(() => window.__autopage.setAsMusic || window.__autopage.musicWhy,
    { timeout: 900000 });
  const lead = shapeOf(await p.evaluate(() => window.__autopage.musicXml(1)));
  check(lead.staves === 1 && !lead.clefs.includes("F"),
    `a lead sheet is set on the one stave it was written on:`
    + ` ${lead.staves} stave, clef ${lead.clefs}, as a ${lead.part} part`);

  // --- and the names the page put over it ---
  //
  // The chart under fixtures is sixteen measures with twenty chord
  // symbols over them, four of the measures carrying two. What it says
  // is in fixtures/lead-sheet-in-g.ly, which is where this comes from:
  // every symbol, over the measure the page put it over.
  const want = "1:G 2:D 3:Em,C 4:G 5:G 6:D 7:Em,C 8:G"
    + " 9:C 10:G 11:D,Em 12:C 13:G 14:D 15:C,D 16:G";
  const placed = await p.evaluate(() => window.__autopage.musicChords(1));
  const byBar = new Map();
  for (const c of placed) {
    if (!byBar.has(c.measure)) byBar.set(c.measure, []);
    byBar.get(c.measure).push(c.said + (c.bass ? "/" + c.bass : ""));
  }
  const got = [...byBar.entries()].sort((a, z) => a[0] - z[0])
    .map(([m, names]) => `${m}:${names.join(",")}`).join(" ");
  check(got === want,
    `and the names the page put over it, over the same measures:`
    + ` ${got === want ? `all ${placed.length}` : got}`);

  const drawn = (await p.evaluate(() => window.__autopage.musicXml(1)))
    .match(/<harmony/g)?.length ?? 0;
  check(drawn === 20, `and every one of them is in the score: ${drawn}`);

  // --- and the old key signature goes when the new one comes ---
  //
  // The box that rubs out a key signature was cut to what the NEW one
  // needs, floored at how wide the OLD one was *read* to be. On a
  // photograph a three-sharp signature is three hairlines against a
  // clef, and when only the first is made out, one sharp's worth is
  // rubbed out, three are drawn, and the two nobody read are still
  // standing — six sharps at the head of every stave where the page has
  // three, which is what the hymn the worship team sent came back as.
  //
  // Moving to C is the clearest case of it: the new signature has no
  // accidentals at all, so anything left in the signature's own room is
  // a sharp that should have gone.
  console.log(`\n-- and the old key signature goes when the new one comes --`);
  const rubbed = await p.evaluate(async () => {
    const ss = await import("/staff-shift.js");
    const sp = 10;
    const c = document.createElement("canvas");
    c.width = 400; c.height = 120;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    const top = 40; const lines = [];
    g.fillStyle = "#000";
    for (let i = 0; i < 5; i++) {
      const y = top + i * sp;
      lines.push({ y });
      g.fillRect(0, y, c.width, 1);
    }
    const keyX = 40;
    for (let i = 0; i < 3; i++) {
      g.fillRect(Math.round(keyX + i * sp * 0.95), top + 2, 3, Math.round(sp * 2.4));
    }
    // Only the first of the three was made out.
    ss.replaceSignature(g, 1,
      { space: sp, half: sp / 2, top, bottom: top + 4 * sp, lines, weight: 1,
        x0: 0, x1: c.width },
      { keyX, keyW: sp * 0.8, nextX: keyX + sp * 3.6, musicStartX: keyX + sp * 3.6,
        kind: "treble" },
      { kind: "sharp", count: 0 }, 1, null, {});
    const w = Math.round(sp * 3.6); const h = 4 * sp + 24;
    const d = g.getImageData(keyX, top - 12, w, h).data;
    let left = 0;
    for (let y = 0; y < h; y++) {
      if (lines.some((l) => Math.abs((top - 12 + y) - l.y) <= 1)) continue;
      for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] < 200) left++;
    }
    return left;
  });
  check(rubbed === 0,
    `a signature only half of which was read is rubbed out whole:`
    + ` ${rubbed} pixels of the old one left standing`);

  // --- and a figure raised off a symbol comes back to it ---
  //
  // Words above a stave are gathered by the line their letters stand on,
  // which is what tells writing from music: notes stand where their
  // pitch puts them, and only letters share a floor. A chart raises the
  // figure of a seventh clear of that floor — the 7 of a Bm7 is set
  // small and lifted off the m — so it stood on no line anybody else
  // stood on, joined no word, and was thrown away before a single symbol
  // was read. Every seventh on the hymn the worship team sent went that
  // way, and the symbols they belonged to went with them.
  //
  // Two things have to hold. The figure comes back into the word, and
  // the word is still the size it was: what tells a chord symbol from a
  // title is how tall it is, and a symbol given back its raised 7 is
  // taller than its neighbours through no fault of its own — which threw
  // it out again, one line further down.
  console.log(`\n-- and a figure raised off a symbol comes back to it --`);
  const lifted = await p.evaluate(async () => {
    const sc = await import("/scan.js");
    const sp = 12;
    const c = document.createElement("canvas");
    c.width = 400; c.height = 200;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    const top = 120;
    g.fillStyle = "#000";
    for (let i = 0; i < 5; i++) g.fillRect(20, top + i * sp, 360, 1);
    // Three symbols along one line, each with its figure raised off the
    // end the way a chart sets it, and one plain letter among them.
    g.textBaseline = "alphabetic";
    const put = (x, body, fig) => {
      g.font = "34px Helvetica, Arial, sans-serif";
      g.fillText(body, x, top - 14);
      if (!fig) return;
      g.font = "22px Helvetica, Arial, sans-serif";
      g.fillText(fig, x + g.measureText(body).width + 2, top - 36);
    };
    put(40, "Bm", "7");
    put(140, "D", "7");
    put(230, "G", "");
    put(300, "Esus", "4");
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const words = sc.findWords(d, c.width, c.height, 1,
      [{ top, bottom: top + sp * 4, space: sp, x0: 20, x1: 380,
        lines: [0, 1, 2, 3, 4].map((i) => ({ y: top + i * sp })) }], []);
    return words.filter((wd) => wd.ty < top).map((wd) => ({
      x: Math.round(wd.x), w: Math.round(wd.w), h: Math.round(wd.h),
      body: Math.round(wd.body), raised: Boolean(wd.raised),
    }));
  });
  const withFig = lifted.filter((wd) => wd.raised);
  check(withFig.length === 3,
    `a figure raised off a symbol is given back to it rather than thrown`
    + ` away: ${withFig.length} of the 3 that have one`
    + ` (${lifted.map((wd) => `${wd.w}x${wd.h}${wd.raised ? "+" : ""}`).join(" ")})`);
  check(withFig.every((wd) => wd.body < wd.h),
    `and the symbol is still the size it was, measured from the line it`
    + ` stands on: ${withFig.map((wd) => `${wd.body}/${wd.h}`).join(" ")}`);
  check(lifted.length === 4,
    `and a raised figure begins no symbol of its own: ${lifted.length} symbols`
    + ` on the line, not ${lifted.length + withFig.length}`);

  // --- and nothing the page did not say ---
  //
  // fixtures/photo-of-a-chart.pdf carries the symbols a worship chart
  // carries rather than the plain triads of the lead sheet: a sus4, a
  // maj7, an add9, a seventh, a sixth, a slash bass. What it says is in
  // fixtures/chart-with-tails.md.
  //
  // Six of its nine come out whole and right. The other three — Gsus4,
  // Cmaj7, Aadd9 — have something on them this cannot read, and the
  // point of the check is that they are left off rather than written
  // down as G, C and A. A plain A over a bar the page marks Aadd9 is a
  // chord nobody played, and the team plays what the page says.
  console.log(`\n-- and nothing the page did not say --`);
  await notNow();
  await p.setInputFiles("#fileInput", `${process.cwd()}/fixtures/photo-of-a-chart.pdf`);
  await p.waitForFunction(() => window.__autopage.picturePages.length > 0, { timeout: 60000 });
  await p.waitForTimeout(1000);
  await notNow();
  if (await p.evaluate(() => document.getElementById("keySet")?.offsetParent === null)) {
    await p.click("#scoreTab");
    await p.waitForTimeout(500);
    await notNow();
  }
  await p.click("#keySet");
  await p.waitForFunction(() => window.__autopage.setAsMusic || window.__autopage.musicWhy,
    { timeout: 900000 });
  const onChart = await p.evaluate(() => window.__autopage.musicChords(1));
  const tails = onChart.map((c) => `${c.measure}:${c.said}${c.bass ? `/${c.bass}` : ""}`)
    .join(" ");
  check(tails === "1:G 3:D7 5:Em7 6:A/C 7:D 8:G6",
    `the tail of a symbol is read with it: ${tails}`);

  // The page's nine measures run G, Gsus4, D7, Cmaj7, Em7, A/C#, D, G6,
  // Aadd9. The three this cannot read whole are the second, the fourth
  // and the ninth, and those three measures had better carry nothing at
  // all — a plain G, C and A over them would be three chords nobody
  // played.
  const bare = [2, 4, 9].filter((m) => onChart.some((c) => c.measure === m));
  check(bare.length === 0,
    `and the three it could not read whole are left off, not set down as`
    + ` triads: ${bare.length ? `measures ${bare.join(", ")} carry one` : "none of them"}`);

  // --- and a figure raised off a symbol is not a slash ---
  //
  // A slash is a lean stroke taller than a third of the symbol, and so
  // is the 7 a chart raises off the m of a Bm7. Everything the hymn the
  // worship team sent carried a seventh on was read as a slash chord
  // whose bass would not come out, and thrown away whole for it — the
  // symbols left off, and with them any chance of the page going into
  // another key at all.
  //
  // The stroke of a slash comes down past the root's baseline; a raised
  // figure never reaches it.
  //
  // This page sets its tails in a line rather than raised, so its own
  // figures stand on the baseline and the rule does not bite them: what
  // it shows is the other half, that a symbol carrying a figure still
  // reads, and that the one symbol with a slash in it is the only one
  // read as having one. (Its Gsus4 and Aadd9 are read as slash chords
  // too, which is part of why they are left off above — they are not
  // read whole either way.)
  const named = await p.evaluate(() => window.__autopage.musicNames(1));
  const slashes = named.filter((c) => c.whole && c.slashed)
    .map((c) => `${c.said}${c.bass ? `/${c.bass}` : ""}`).join(" ");
  check(slashes === "A/C",
    `of the symbols read whole, the one with a slash is the only one`
    + ` read as having one: ${slashes || "(none at all)"}`);
  const figured = named.filter((c) => c.whole && c.tail)
    .map((c) => `${c.said}`).join(" ");
  check(figured === "D7 Em7 G6",
    `and a figure on a symbol does not stop it being read: ${figured || "(none)"}`);

  // --- and the lines break where the page broke them ---
  //
  // The engraver breaks lines wherever the music fits, which is a
  // perfectly good way to set a score and the wrong way to set this
  // one. The player is reading a page they already know — so many bars
  // to a line, the chorus starting on the third — and a setting that
  // puts the same music on different lines is a page they have to
  // learn again while the band is playing.
  //
  // The reading already knows where the lines were, and the score it
  // writes already says so. The engraver only has to be told to read
  // those breaks rather than choose its own, and told it only when it
  // draws: the search for a page size halves the page until the music
  // stops fitting, and music whose lines are fixed never stops fitting.
  //
  // A line that will not fit is still broken — nine bars of a lead
  // sheet across a phone held upright have to go somewhere — so what
  // is promised is not that the lines are always the same but that
  // none of the page's are run together: every place the page broke is
  // a place the setting breaks.
  const chartLines = await lines(p);
  check(chartLines.kept,
    `no line of the page is run into the next:`
    + ` [${chartLines.set.join(",")}] set against [${chartLines.read.join(",")}] read`);

  // --- and the photograph does not keep the names the page printed ---
  //
  // The strip of photograph that goes above the engraving used to be cut
  // to take the row of chord symbols in with it, deliberately: a row
  // sits a stave space above the music and straddles the line the band
  // stopped at, and a band that stopped dead on that line took the top
  // half of every letter in it.
  //
  // The names are read now, and set again over the same measures in
  // whatever key the player asked for. So keeping the photograph of them
  // puts the printed names above the set ones: music in B flat wearing a
  // row of names in A across the top, which is what the hymn the worship
  // team sent came back as. One of the two is wrong and nothing on the
  // page says which.
  const over = await p.evaluate(() => window.__autopage.musicHead);
  check(over && over.b <= over.staveTop - over.sp * 0.8,
    `the photographed strip stops above the row of names, so the only`
    + ` names on the page are the ones that were set:`
    + ` ${over ? `${Math.round(over.staveTop - over.b)} pixels clear of the stave,`
      + ` a space being ${Math.round(over.sp)}` : "(no strip at all)"}`);
  // --- and the singing comes with it ---
  //
  // A chord symbol can be read because there are twenty-one things it
  // might be. The words under a stave are not that: the hymn the
  // worship team sent is in Korean, and no reader this could carry
  // would make anything of it. They do not have to be read to be kept
  // — they are the page's own ink — but they do have to end up under
  // the measure they were sung in, wherever the engraver has since put
  // that measure.
  //
  // fixtures/photo-of-words.pdf is a photograph of a page with two
  // verses under every stave, chord symbols over them, a tempo mark, a
  // boxed section mark, a dynamic in the gap and a fingering against a
  // notehead. What must come out is the first verse and nothing else:
  // not the tails of the stave's own low notes, which sit half a space
  // under it and make a band as wide and as dark as any writing.
  console.log(`\n-- and the singing comes with it --`);
  await notNow();
  await p.setInputFiles("#fileInput", `${process.cwd()}/fixtures/photo-of-words.pdf`);
  await p.waitForFunction(() => window.__autopage.picturePages.length > 0, { timeout: 60000 });
  await p.waitForTimeout(1000);
  await notNow();
  if (await p.evaluate(() => document.getElementById("keySet")?.offsetParent === null)) {
    await p.click("#scoreTab");
    await p.waitForTimeout(500);
    await notNow();
  }
  await p.click("#keySet");
  await p.waitForFunction(() => window.__autopage.setAsMusic || window.__autopage.musicWhy,
    { timeout: 900000 });
  const sung = await p.evaluate(() => window.__autopage.musicLyrics);
  check(sung.length > 0,
    `the words under the staves are cut out of the photograph:`
    + ` ${sung.length} line${sung.length === 1 ? "" : "s"} of singing`);
  check(sung.every((l) => l.sung >= 2),
    `and every line has words in its measures: `
    + sung.map((l) => `${l.sung}/${l.count}`).join(" "));
  // A line of writing is about as tall as a stave is; a row of stems is
  // a fifth of that. The strips are measured against their own width,
  // so what this catches is a strip so deep it has taken the music in
  // with the words.
  check(sung.every((l) => l.tall > 0 && l.tall < 0.12),
    `and a line is a line, not a band of the music: `
    + sung.map((l) => l.tall).join(" "));
  const told = await p.evaluate(() =>
    document.getElementById("keySetNote")?.textContent ?? "");
  check(/words are your photograph too/.test(told),
    `and the note says so: ${JSON.stringify(told.trim().slice(0, 140))}`);

  // And on a page of more than one line the setting's lines are the
  // page's exactly, which is the whole of the point — and is how we
  // know the engraver was told at all, since left to itself it sets
  // the same music in lines of its own choosing.
  const sungLines = await lines(p);
  check(sungLines.set.join(",") === sungLines.read.join(","),
    `and the lines of the setting are the lines of the page:`
    + ` [${sungLines.set.join(",")}] set, [${sungLines.read.join(",")}] read`);
  // Narrow the page and the difference is the whole page: left to
  // itself the engraver puts a bar on each line and spills half the
  // music onto a second sheet that nobody ever sees, where the page's
  // own breaks hold all of it on one.
  const itself = await p.evaluate(async () => {
    const se = await import("./score-engrave.js");
    const how = { width: 500, height: 1090, adjust: false };
    const count = (svg) => svg.split('class="system"').slice(1)
      .map((piece) => (piece.match(/class="measure"/g) ?? []).length);
    const xml = window.__autopage.musicXml(1);
    return { alone: count((await se.engrave(xml, how))[0]),
      told: count((await se.engrave(xml, { ...how, breaks: "encoded" }))[0]) };
  });
  check(itself.alone.join(",") !== itself.told.join(",")
    && itself.told.join(",") === sungLines.read.join(","),
    `and it would not have been, left to itself:`
    + ` on a page half the width, [${itself.alone.join(",")}] alone`
    + ` against [${itself.told.join(",")}] told`);

  // --- and a page with nothing sung on it keeps nothing ---
  //
  // The lead sheet has no words at all. What it does have, under its
  // last stave, is a row of stems and noteheads hanging below the line
  // — nine of them, of a height, spread the width of the system. Every
  // test but one takes them for writing.
  await notNow();
  await p.setInputFiles("#fileInput", `${process.cwd()}/fixtures/photo-of-lead-sheet.pdf`);
  await p.waitForFunction(() => window.__autopage.picturePages.length > 0, { timeout: 60000 });
  await p.waitForTimeout(1000);
  await notNow();
  if (await p.evaluate(() => document.getElementById("keySet")?.offsetParent === null)) {
    await p.click("#scoreTab");
    await p.waitForTimeout(500);
    await notNow();
  }
  await p.click("#keySet");
  await p.waitForFunction(() => window.__autopage.setAsMusic || window.__autopage.musicWhy,
    { timeout: 900000 });
  const quiet = await p.evaluate(() => window.__autopage.musicLyrics);
  check(quiet.length === 0,
    `and a page with nothing sung on it keeps nothing: `
    + (quiet.length ? quiet.map((l) => `sys${l.system}`).join(" ") : "no lines"));
}

console.log(failed ? `\n${failed} FAILED` : `\na photograph can be read and set again`);
await b.close();
serving?.close?.();
process.exit(failed ? 1 : 0);
