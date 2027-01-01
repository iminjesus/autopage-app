// Can Volti read back music it drew itself?
//
// Stage four of reading a photograph into music is writing it out again: a
// photographed page is not carried any more, it is engraved afresh at the new
// pitch. That needs marks drawn from nothing — and the test of a drawn mark
// is not that it looks right to me. It is that Volti's own reader, the one
// that has been taught on photographs of printed scores, sees it and says
// what it is.
//
// So this suite draws a bar of music with staff-draw.js onto a blank stave,
// hands the pixels to findHeads, findStems, findBeams, findFlags and
// findSlurs, and asks for the music back. Anything the reader cannot see
// again is a mark that would be lost the next time the page moved.
import { chromium } from "playwright-core";
import { executablePath, serving } from "./browser.mjs";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => { bad++; console.log("FAIL page error:", e.message); });
await p.goto("http://localhost:8123/staff.html", { waitUntil: "networkidle" });

/** Draws a bar at the given stave size and reads it straight back. */
const roundTrip = async (SP) => await p.evaluate(async (SP) => {
  const d = await import("./staff-draw.js");
  const sh = await import("./staff-shift.js");
  const TOP = Math.round(SP * 8), W = Math.round(SP * 64), H = Math.round(SP * 22);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);

  const weight = Math.max(1, Math.round(SP * 0.11));
  const lines = [];
  for (let k = 0; k < 5; k++) {
    const y = TOP + k * SP;
    g.fillStyle = "#000";
    g.fillRect(Math.round(SP * 2), y, W - Math.round(SP * 4), weight);
    lines.push({ y, x0: SP * 2, x1: W - SP * 2, weight });
  }
  const staff = {
    top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
    x0: 0, x1: W - 1, lines, weight,
  };

  // Four quavers beamed in one group, their heads climbing the stave.
  const want = [];
  const beamed = [0, 1, 2, 3].map((k) => ({
    cx: SP * (7 + k * 2.6), cy: TOP + 3 * SP - k * SP * 0.5,
  }));
  const tipOf = (cy) => Math.min(TOP - SP * 0.5, cy - SP * 3.2);
  for (const n of beamed) {
    want.push({ what: "beamed", x: Math.round(n.cx) });
    d.drawHead(g, n.cx, n.cy, SP);
    const foot = d.stemFoot(n.cx, n.cy, SP, true);
    d.drawStem(g, foot.x, foot.y, tipOf(beamed[0].cy), SP);
  }
  {
    const a = d.stemFoot(beamed[0].cx, beamed[0].cy, SP, true);
    const z = d.stemFoot(beamed[3].cx, beamed[3].cy, SP, true);
    d.drawBeam(g, a.x, tipOf(beamed[0].cy), z.x, tipOf(beamed[0].cy), SP);
  }

  // A quaver and a semiquaver, each on its own stem, hooks hanging down.
  const hooked = [{ cx: SP * 20, hooks: 1 }, { cx: SP * 24, hooks: 2 }];
  for (const n of hooked) {
    const cy = TOP + 3 * SP;
    want.push({ what: "hooked", x: Math.round(n.cx) });
    d.drawHead(g, n.cx, cy, SP);
    const foot = d.stemFoot(n.cx, cy, SP, true);
    const tip = cy - SP * 3.4;
    d.drawStem(g, foot.x, foot.y, tip, SP);
    d.drawHook(g, foot.x, tip, 1, n.hooks, SP);
  }

  // A minim with its stem down, which is hollow and keeps its stem.
  {
    const cx = SP * 29, cy = TOP + SP;
    want.push({ what: "minim", x: Math.round(cx) });
    d.drawHead(g, cx, cy, SP, { filled: false });
    const foot = d.stemFoot(cx, cy, SP, false);
    d.drawStem(g, foot.x, foot.y, cy + SP * 3.4, SP);
  }

  // A slur arching over two notes, clear of the stave.
  {
    const a = { x: SP * 34, y: TOP - SP * 1.2 }, z = { x: SP * 41, y: TOP - SP * 1.2 };
    want.push({ what: "slurred", x: Math.round(a.x) }, { what: "slurred", x: Math.round(z.x) });
    d.drawHead(g, a.x, TOP + SP * 0.5, SP);
    d.drawHead(g, z.x, TOP + SP * 0.5, SP);
    d.drawSlur(g, a.x, a.y, z.x, z.y, -SP * 1.1, SP);
  }

  // Four semiquavers under two beams, which asks the other half of the
  // beam question: not where the bar runs but how many bars it has, since
  // that is how short the notes are.
  const doubled = [0, 1, 2, 3].map((k) => ({
    cx: SP * (54 + k * 2.6), cy: TOP + 2 * SP + k * SP * 0.5,
  }));
  {
    const tip = TOP - SP * 1.2;
    for (const n of doubled) {
      want.push({ what: "doubled", x: Math.round(n.cx) });
      d.drawHead(g, n.cx, n.cy, SP);
      const foot = d.stemFoot(n.cx, n.cy, SP, true);
      d.drawStem(g, foot.x, foot.y, tip, SP);
    }
    const a = d.stemFoot(doubled[0].cx, doubled[0].cy, SP, true);
    const z = d.stemFoot(doubled[3].cx, doubled[3].cy, SP, true);
    d.drawBeam(g, a.x, tip, z.x, tip, SP, { beams: 2 });
  }

  // A head two ledger lines below the stave, with the ledgers it needs.
  {
    const cx = SP * 46, cy = staff.bottom + SP * 2;
    want.push({ what: "ledgered", x: Math.round(cx) });
    d.drawLedgers(g, cx, cy, SP, staff.top, staff.bottom, weight);
    d.drawHead(g, cx, cy, SP);
  }

  const data = g.getImageData(0, 0, W, H).data;
  const stems = sh.findStems(data, W, H, 1, staff);
  const beams = sh.findBeams(data, W, H, 1, staff, stems);
  const flags = sh.findFlags(data, W, H, 1, staff, stems, beams);
  const slurs = sh.findSlurs(data, W, H, 1, staff);
  const heads = sh.findHeadsOn(data, W, H, 1, staff);
  return {
    SP, W, H, TOP,
    stems: stems.map((t) => ({ x: Math.round(t.stemX), y: Math.round(t.y), z: Math.round(t.z) })),
    beams: beams.length,
    bars: beams.map((m) => ({ x0: Math.round(m.x0), x1: Math.round(m.x1),
      n: m.stems.length, count: m.count })).sort((a, z) => a.x0 - z.x0),
    flags: flags.map((f) => ({ x: Math.round(f.x), side: f.side, reach: +f.reach.toFixed(2) })),
    slurs: slurs.map((s) => ({ x0: Math.round(s.x0), x1: Math.round(s.x1), over: s.over })),
    heads: heads.map((n) => ({ x: Math.round(n.x), ty: Math.round(n.ty) })),
    want: {
      beamed: beamed.map((n) => Math.round(n.cx)),
      hooked: hooked.map((n) => Math.round(n.cx)),
      heads: want,
    },
  };
}, SP);

// A page photographed small and a page photographed large. The shapes are
// written in stave spaces, so both have to come back the same music — and the
// small one is the one that matters, because that is what a phone sends.
for (const SP of [11, 26]) {
  const r = await roundTrip(SP);
  const at = (xs, x, slack) => xs.some((q) => Math.abs(q - x) <= slack);
  const slack = SP * 0.9;

  console.log(`\n-- a stave ${SP} pixels to the space --`);
  const stemX = r.stems.map((t) => t.x);
  check(r.want.beamed.every((x) => at(stemX, x + SP * 0.5, slack)),
    `the four beamed stems are read back: ${JSON.stringify(stemX)}`
    + ` against ${JSON.stringify(r.want.beamed.map((x) => Math.round(x + SP * 0.5)))}`);
  check(r.beams === 2, `and the beams across them, one bar and the other: ${r.beams}`);
  {
    const [one, two] = r.bars;
    check(one && one.n === 4 && one.count === 1,
      `the quavers' beam runs the whole group, one bar thick:`
      + ` ${JSON.stringify(one)}`);
    check(two && two.n === 4 && two.count === 2,
      `and the semiquavers' is two: ${JSON.stringify(two)}`);
  }

  check(r.flags.length === 2,
    `both hooks are read back and nothing else is: ${JSON.stringify(r.flags)}`);
  check(r.flags.every((f) => f.side === "up"),
    `hanging from the top of their stems: ${r.flags.map((f) => f.side).join(" ")}`);
  check(r.flags.length === 2 && r.flags[1].reach > r.flags[0].reach,
    `and the semiquaver's reaches further than the quaver's:`
    + ` ${r.flags.map((f) => f.reach).join(" vs ")}`);

  check(r.slurs.length === 1, `one slur, where one was drawn: ${JSON.stringify(r.slurs)}`);
  check(r.slurs[0]?.over === true, `arching over the notes: ${r.slurs[0]?.over}`);

  const missing = r.want.heads
    .filter((n) => !at(r.heads.map((q) => q.x), n.x, slack))
    .map((n) => `${n.what}@${n.x}`);
  // What the head reader brings back, and what it does not. A mark drawn
  // here that the reader cannot see again is not an engraving fault: the
  // stems, beams, hooks and slurs all come back at both sizes, and these are
  // the same ellipses standing under them. It is the head reader losing
  // ground on a small stave, which is a thing worth knowing the size of.
  // Every head, and nothing that is not one. The count matters as much as
  // the names: a hook read as a notehead in mid-air is both a note that is
  // not there and, because the flag reader asks where the heads are to know
  // which end of the stem its hook is on, a hook lost as well.
  check(!missing.length && r.heads.length === r.want.heads.length,
    `the heads come back, and only the heads: ${r.heads.length}`
    + ` of ${r.want.heads.length}`
    + `${missing.length ? ` — missing ${missing.join(" ")}` : ""}`
    + `${r.heads.length > r.want.heads.length
      ? ` — found ${JSON.stringify(r.heads.map((n) => `${n.x},${n.ty}`))}` : ""}`);
}

// --- and engraved again, in another key -------------------------------------
//
// Stage four: the marks come off the page and go back on at the new pitch.
// The test is the same round trip as above with a move in the middle — draw
// a bar, read it, rub out what was read and engrave it a space lower, read
// it again. Every note has to be there, one space down, and everything that
// was not read — the rests and the words a real page carries — has to be
// exactly where it was.
{
  const r = await p.evaluate(async () => {
    const d = await import("./staff-draw.js");
    const sh = await import("./staff-shift.js");
    const SP = 22, TOP = SP * 8, W = Math.round(SP * 40), H = Math.round(SP * 22);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const weight = Math.max(1, Math.round(SP * 0.11));
    const lines = [];
    for (let k = 0; k < 5; k++) {
      const y = TOP + k * SP;
      g.fillStyle = "#000";
      // Centred on y, as findStaves reports a line: the reader's staff.lines
      // carry the middle of the line, not its first row.
      g.fillRect(Math.round(SP * 2), y - Math.floor(weight / 2),
        W - Math.round(SP * 4), weight);
      lines.push({ y, x0: SP * 2, x1: W - SP * 2, weight });
    }
    const staff = { top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
      x0: 0, x1: W - 1, lines, weight };

    // Six notes on their own stems, hooks on two of them.
    const notes = [];
    for (let k = 0; k < 6; k++) {
      const cx = SP * (7 + k * 4), cy = TOP + 3 * SP - k * SP * 0.5;
      d.drawHead(g, cx, cy, SP);
      const foot = d.stemFoot(cx, cy, SP, true);
      const tip = cy - SP * 3.4;
      d.drawStem(g, foot.x, foot.y, tip, SP);
      if (k >= 4) d.drawHook(g, foot.x, tip, 1, 1, SP);
      notes.push({ cx, cy });
    }
    // And a mark nobody reads, which must not move: a blob standing in for
    // a rest, in the middle of the stave between two notes.
    const restX = Math.round(SP * 17), restY = Math.round(TOP + SP * 1.6);
    g.fillStyle = "#000";
    g.fillRect(restX, restY, Math.round(SP * 0.5), Math.round(SP * 1.2));
    const restWas = g.getImageData(restX - 2, restY - 2,
      Math.round(SP * 0.5) + 4, Math.round(SP * 1.2) + 4).data.slice();

    const read = () => {
      const data = g.getImageData(0, 0, W, H).data;
      const stems = sh.findStems(data, W, H, 1, staff);
      const beams = sh.findBeams(data, W, H, 1, staff, stems);
      return {
        stems, beams,
        flags: sh.findFlags(data, W, H, 1, staff, stems, beams),
        slurs: sh.findSlurs(data, W, H, 1, staff),
        heads: sh.findHeadsOn(data, W, H, 1, staff),
      };
    };
    const was = read();
    const did = sh.engraveStaff(g, 1, staff, was, 2);
    const now = read();
    const restNow = g.getImageData(restX - 2, restY - 2,
      Math.round(SP * 0.5) + 4, Math.round(SP * 1.2) + 4).data;
    let restSame = true;
    for (let i = 0; i < restWas.length; i += 4) {
      if (Math.abs(restWas[i] - restNow[i]) > 8) { restSame = false; break; }
    }
    return {
      SP, did,
      wasHeads: was.heads.map((n) => [Math.round(n.x), Math.round(n.ty)]),
      nowHeads: now.heads.map((n) => [Math.round(n.x), Math.round(n.ty)]),
      wasFlags: was.flags.length, nowFlags: now.flags.length,
      wasStems: was.stems.length, nowStems: now.stems.length,
      restSame,
    };
  });

  console.log(`\n-- rubbed out and engraved a space lower --`);
  check(r.did && r.did.rubbed > 0,
    `the read marks come off the page: ${JSON.stringify(r.did)}`);
  check(r.nowHeads.length === r.wasHeads.length,
    `every note is still there afterwards: ${r.nowHeads.length}`
    + ` of ${r.wasHeads.length}`);
  const moved = r.wasHeads.map(([x, y], i) => {
    const mine = r.nowHeads.find((q) => Math.abs(q[0] - x) < r.SP * 0.8);
    return mine ? mine[1] - y : null;
  });
  const want = r.SP;
  check(moved.every((m) => m !== null && Math.abs(m - want) <= 2),
    `and each one a space lower, ${want} pixels: ${JSON.stringify(moved)}`);
  check(r.nowFlags === r.wasFlags,
    `the hooks come with them: ${r.nowFlags} of ${r.wasFlags}`);
  check(r.nowStems >= r.wasStems - 1,
    `and the stems: ${r.nowStems} of ${r.wasStems}`);
  check(r.restSame,
    `what was never read is left exactly where it was — a rest does not`
    + ` move when the key changes: ${r.restSame}`);
}

// Carrying the marks instead of redrawing them.
//
// `engraveStaff` above rubs a note out and draws a new one. On a page this
// has read in full that is right. On a photograph it is not: a drawn note is
// a different hand from the one beside it, and everything the reading missed
// stays at the old pitch. `carryStaff` moves the page's own ink instead —
// the same pixels, somewhere else — and leaves the stave's lines alone.
//
// So what is checked here is not that the note is drawn well. It is that
// the note that comes back is the one that went in, that it is where it
// should be, and that the stave it crossed is still whole.
{
  const r = await p.evaluate(async () => {
    const d = await import("./staff-draw.js");
    const sh = await import("./staff-shift.js");
    const SP = 22, TOP = SP * 8, W = Math.round(SP * 40), H = Math.round(SP * 22);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const weight = Math.max(1, Math.round(SP * 0.11));
    const lines = [];
    for (let k = 0; k < 5; k++) {
      const y = TOP + k * SP;
      g.fillStyle = "#000";
      g.fillRect(Math.round(SP * 2), y - Math.floor(weight / 2),
        W - Math.round(SP * 4), weight);
      lines.push({ y, x0: SP * 2, x1: W - SP * 2, weight });
    }
    const staff = { top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
      x0: 0, x1: W - 1, lines, weight };

    // Five notes on stems, two of them sitting on a line so that the carry
    // has to deal with ink the stave runs through.
    const notes = [];
    for (let k = 0; k < 5; k++) {
      const cx = SP * (7 + k * 5), cy = TOP + SP * (k % 2 ? 2 : 1.5);
      d.drawHead(g, cx, cy, SP);
      const foot = d.stemFoot(cx, cy, SP, true);
      d.drawStem(g, foot.x, foot.y, cy - SP * 3.4, SP);
      notes.push({ x: cx, y: cy });
    }
    // A mark nobody points at: it must not move.
    const restX = W - SP * 5, restY = TOP + SP * 2;
    g.fillStyle = "#000";
    g.fillRect(restX, restY, Math.round(SP * 0.7), Math.round(SP * 0.7));
    const restWas = g.getImageData(restX - 2, restY - 2,
      Math.round(SP * 0.7) + 4, Math.round(SP * 0.7) + 4).data.join();

    // The rows the stave's lines are on, clear of every note, before and
    // after: a line the carry has eaten shows up here and nowhere else.
    const clear = Math.round(SP * 4);
    const lineWas = lines.map((l) =>
      g.getImageData(clear, Math.round(l.y) - 1, Math.round(SP * 2), 3).data.join());

    // How much ink each note is made of, before and after. A head the
    // stave runs through arrives at the new pitch with a slot out of it
    // unless the slices of line it was sitting on are carried too, and
    // that shows up as ink and in no other way: the head is still found,
    // still at the right pitch, and notched.
    const inkAt = (src, cx, cy) => {
      const box = Math.round(SP * 1.6);
      const d2 = src.getImageData
        ? src.getImageData(cx - box, cy - box, box * 2, box * 2).data : null;
      let n = 0;
      for (let k = 0; k < d2.length; k += 4) if (d2[k] < 128) n++;
      return n;
    };
    // Less what the stave itself puts in the box at that height, which is
    // not the same above and below a line.
    const bare = Math.round(SP * 2.5);
    const inkWas = notes.map((n) => inkAt(g, n.x, n.y) - inkAt(g, bare, n.y));

    const wasHeads = sh.findHeadsOn(g.getImageData(0, 0, W, H).data, W, H, 1, staff)
      .map((k) => [k.x, k.ty]);
    const did = sh.carryStaff(g, 1, staff, notes, 1);
    const inkNow = notes.map((n) =>
      inkAt(g, n.x, n.y - SP / 2) - inkAt(g, bare, n.y - SP / 2));
    const after = g.getImageData(0, 0, W, H).data;
    const nowHeads = sh.findHeadsOn(after, W, H, 1, staff).map((k) => [k.x, k.ty]);
    const lineNow = lines.map((l) =>
      g.getImageData(clear, Math.round(l.y) - 1, Math.round(SP * 2), 3).data.join());
    const restNow = g.getImageData(restX - 2, restY - 2,
      Math.round(SP * 0.7) + 4, Math.round(SP * 0.7) + 4).data.join();
    return { SP, did, wasHeads, nowHeads, inkWas, inkNow,
      linesKept: lineWas.filter((v, i) => v === lineNow[i]).length,
      restSame: restWas === restNow };
  });

  console.log(`\n-- carried up a step, in the page's own ink --`);
  check(r.did && r.did.found === 5,
    `every mark pointed at is followed: ${JSON.stringify(r.did)}`);
  check(r.nowHeads.length === r.wasHeads.length,
    `every note is still there afterwards: ${r.nowHeads.length} of ${r.wasHeads.length}`);
  const moved = r.wasHeads.map(([x, y]) => {
    const mine = r.nowHeads.find((q) => Math.abs(q[0] - x) < r.SP * 0.8);
    return mine ? Math.round(mine[1] - y) : null;
  });
  check(moved.every((m) => m !== null && Math.abs(m + r.SP / 2) <= 2),
    `and each one a step higher, ${r.SP / 2} pixels: ${JSON.stringify(moved)}`);
  check(r.linesKept === 5,
    `the stave keeps all five of its own lines: ${r.linesKept} of 5`);
  check(r.restSame,
    `and a mark nobody pointed at does not move: ${r.restSame}`);
  const kept = r.inkWas.map((v, i) => Math.round((r.inkNow[i] / v) * 100));
  check(kept.every((k) => k >= 85),
    `each note arrives whole, not notched by the line it sat on:`
    + ` ${JSON.stringify(kept.map((k) => `${k}%`))}`);
}

// Room made at the head of a stave.
//
// A page in C has no key signature and no gap where one would go, so a
// signature in D flat has to be pushed into. What must survive that is the
// stave: its lines in one piece across the gap, everything left of the gap
// where it was, and everything right of it moved by exactly as much.
{
  const r = await p.evaluate(async () => {
    const d = await import("./staff-draw.js");
    const sh = await import("./staff-shift.js");
    const SP = 20, TOP = SP * 6, W = Math.round(SP * 50), H = Math.round(SP * 16);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const weight = Math.max(1, Math.round(SP * 0.11));
    const lines = [];
    for (let k = 0; k < 5; k++) {
      const y = TOP + k * SP;
      g.fillStyle = "#000";
      g.fillRect(Math.round(SP * 2), y - Math.floor(weight / 2),
        W - Math.round(SP * 4), weight);
      lines.push({ y, x0: SP * 2, x1: W - SP * 2, weight });
    }
    const staff = { top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
      x0: SP * 2, x1: W - SP * 2, lines, weight };
    // A mark standing in for a clef, left of where the room opens, and
    // three notes right of it.
    g.fillStyle = "#000";
    g.fillRect(Math.round(SP * 2.5), TOP, Math.round(SP * 0.5), SP * 4);
    for (let k = 0; k < 3; k++) d.drawHead(g, SP * (8 + k * 6), TOP + SP * 2, SP);

    const headsAt = () => sh.findHeadsOn(g.getImageData(0, 0, W, H).data, W, H, 1, staff)
      .map((k) => Math.round(k.x));
    // Whole runs along each line, the way the app's own check counts them.
    const runsOn = () => lines.map((l) => {
      const row = g.getImageData(0, Math.round(l.y), W, 1).data;
      let runs = 0, on = false;
      for (let x = 0; x < W; x++) {
        const dark = row[x * 4] < 128;
        if (dark && !on) runs++;
        on = dark;
      }
      return runs;
    });
    const was = headsAt(), wasRuns = runsOn();
    const clef = g.getImageData(Math.round(SP * 2.5) - 2, TOP, Math.round(SP * 0.5) + 4, SP * 4)
      .data.join();
    const by = Math.round(SP * 3);
    const did = sh.makeRoom(g, 1, staff, Math.round(SP * 4), by,
      { top: TOP - SP * 3, bot: TOP + SP * 7 });
    const now = headsAt(), nowRuns = runsOn();
    const clefNow = g.getImageData(Math.round(SP * 2.5) - 2, TOP, Math.round(SP * 0.5) + 4, SP * 4)
      .data.join();
    return { SP, by, did, was, now, wasRuns, nowRuns, clefSame: clef === clefNow };
  });

  console.log(`\n-- room made at the head of the stave --`);
  check(r.did && r.did.by === r.by, `the room is the room asked for: ${JSON.stringify(r.did)}`);
  check(r.now.length === r.was.length,
    `every note is still there: ${r.now.length} of ${r.was.length}`);
  const moved = r.was.map((x, i) => r.now[i] - x);
  check(moved.every((m) => Math.abs(m - r.by) <= 2),
    `and each one pushed right by ${r.by}: ${JSON.stringify(moved)}`);
  check(r.nowRuns.every((n, i) => n === r.wasRuns[i]),
    `the stave's lines cross the gap in one piece:`
    + ` ${JSON.stringify(r.wasRuns)} -> ${JSON.stringify(r.nowRuns)}`);
  check(r.clefSame, `and what stood left of the gap has not moved: ${r.clefSame}`);
}

// The paper put back where something was rubbed out.
//
// Moving a mark leaves a hole, and the hole has to be filled with
// something. A single shade is the obvious choice and it fails twice: the
// light pixels of a column holding a notehead are mostly the grey halo
// around it, so the shade comes out too dark; and a patch with no grain
// in it reads as a patch among grain however well its shade is matched.
// On a photograph both show, and what they look like is a pale slab the
// shape of the chord that used to be there.
//
// So this page has grain, and the test is whether what is given back is
// the same paper as what is around it — in shade and in spread.
{
  const r = await p.evaluate(async () => {
    const d = await import("./staff-draw.js");
    const sh = await import("./staff-shift.js");
    const SP = 20, TOP = SP * 6, W = Math.round(SP * 40), H = Math.round(SP * 16);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });

    // Paper: not white, and not even. A photograph of a page is about
    // nine tenths of white with a few levels of grain on it, and it
    // shades across the sheet.
    const grain = g.createImageData(W, H);
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const lean = 238 - (x / W) * 12;
        const v = Math.max(0, Math.min(255, Math.round(lean + (rnd() - 0.5) * 22)));
        grain.data[i] = grain.data[i + 1] = grain.data[i + 2] = v;
        grain.data[i + 3] = 255;
      }
    }
    g.putImageData(grain, 0, 0);

    const weight = Math.max(1, Math.round(SP * 0.11));
    const lines = [];
    for (let k = 0; k < 5; k++) {
      const y = TOP + k * SP;
      g.fillStyle = "#222";
      g.fillRect(Math.round(SP * 2), y - Math.floor(weight / 2),
        W - Math.round(SP * 4), weight);
      lines.push({ y, x0: SP * 2, x1: W - SP * 2, weight });
    }
    const staff = { top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
      x0: SP * 2, x1: W - SP * 2, lines, weight };

    const notes = [];
    for (let k = 0; k < 4; k++) {
      const cx = SP * (9 + k * 6), cy = TOP + SP * (k % 2 ? 2 : 1.5);
      d.drawHead(g, cx, cy, SP);
      const foot = d.stemFoot(cx, cy, SP, true);
      d.drawStem(g, foot.x, foot.y, cy - SP * 3.4, SP);
      notes.push({ x: cx, y: cy });
    }

    // The page's own paper, read where nothing is drawn and nothing will
    // be: a strip below the stave, across the same columns the notes are
    // in, so the shading across the sheet is the same as theirs.
    const shade = (box) => {
      const v = [];
      for (let k = 0; k < box.length; k += 4) if (box[k] >= 200) v.push(box[k]);
      if (!v.length) return null;
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
      return { mean, sd, n: v.length };
    };
    const own = shade(g.getImageData(SP * 6, TOP + SP * 5.5, SP * 22, SP * 2).data);

    const before = new Uint8ClampedArray(g.getImageData(0, 0, W, H).data);
    const did = sh.carryStaff(g, 1, staff, notes, 1);
    const after = g.getImageData(0, 0, W, H).data;

    // Every pixel that was ink and is now paper: the hole each mark left.
    const back = [];
    for (let k = 0; k < after.length; k += 4) {
      if (before[k] < 150 && after[k] >= 200) back.push(after[k]);
    }
    const mean = back.reduce((a, b) => a + b, 0) / (back.length || 1);
    const sd = Math.sqrt(back.reduce((a, b) => a + (b - mean) ** 2, 0) / (back.length || 1));
    return { did, own, back: { mean, sd, n: back.length } };
  });

  console.log(`\n-- the paper put back is the page's own --`);
  check(r.did && r.did.found === 4,
    `all four marks are carried: ${JSON.stringify(r.did?.found)}`);
  check(r.back.n > 400,
    `and each leaves a hole to fill: ${r.back.n} pixels`);
  check(Math.abs(r.back.mean - r.own.mean) <= 4,
    `the paper given back is the shade of the paper around it:`
    + ` ${r.back.mean.toFixed(1)} against ${r.own.mean.toFixed(1)}`);
  check(r.back.sd >= r.own.sd * 0.5,
    `and has the page's grain, not a flat fill:`
    + ` spread ${r.back.sd.toFixed(1)} against ${r.own.sd.toFixed(1)}`);
}

// The gap mended from a photograph, not from a drawing.
//
// Two ways this went wrong on a phone, both of them invisible on the
// clean page above, because both come of a photograph's stave being
// grey and soft rather than black and exact.
//
// The lines vanished. The mending keeps the donor column's lines and
// replaces everything else with paper, and it decided which was which by
// shade — so a line at two hundred and ten against paper at two hundred
// and thirty was paper, and the key signature was left standing in a
// white band with no stave under it.
//
// And a beam came through as a stave line. How thin a line may be was
// taken from the weight the reader reports, which on a photograph is the
// blur: five and six pixels where the lines are two. At that latitude a
// column of beams passes as a column of stave, and repeated the width of
// the gap it is a black bar across the signature.
{
  const r = await p.evaluate(async () => {
    const sh = await import("./staff-shift.js");
    const SP = 16, TOP = SP * 6, W = Math.round(SP * 40), H = Math.round(SP * 16);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#e9e9e9"; g.fillRect(0, 0, W, H);
    const weight = 2;
    const lines = [];
    for (let k = 0; k < 5; k++) {
      const y = TOP + k * SP;
      // Grey, the way a camera gives them, not black.
      g.fillStyle = "#b4b4b4";
      g.fillRect(SP * 2, y - 1, W - SP * 4, weight);
      lines.push({ y, x0: SP * 2, x1: W - SP * 2, weight });
    }
    // And the weight the reader would report for them: the blur, not the
    // line. This is the number that let a beam through.
    const staff = { top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
      x0: SP * 2, x1: W - SP * 2, lines, weight: 5 };

    // A beamed group, close to the stave the way a bass run is: four
    // beams stacked, each about as thick as the line-finder's old idea of
    // a line, and wide enough to be the nearest column to the gap.
    g.fillStyle = "#101010";
    for (let k = 0; k < 4; k++) {
      g.fillRect(SP * 5, TOP + SP * 3 + k * 5, SP * 14, 4);
    }
    for (let k = 0; k < 6; k++) g.fillRect(SP * (6 + k * 2), TOP + SP, 2, SP * 2.4);

    const at = Math.round(SP * 4);
    const by = Math.round(SP * 3);
    const did = sh.makeRoom(g, 1, staff, at, by,
      { top: TOP - SP * 3, bot: TOP + SP * 7, mend: "page" });

    // Down every column of the gap: the run of ink at each line's row.
    // A line has to be there, and nothing in that column may be thick.
    const runs = [];
    let worst = 0, missing = 0;
    for (let x = at + 2; x < at + by - 2; x++) {
      const col = g.getImageData(x, 0, 1, H).data;
      const dark = (y) => y >= 0 && y < H && col[y * 4] < 210;
      for (const l of lines) {
        const ly = Math.round(l.y);
        let hit = -1;
        for (let d = 0; d <= 3 && hit < 0; d++) {
          if (dark(ly - d)) hit = ly - d; else if (dark(ly + d)) hit = ly + d;
        }
        if (hit < 0) { missing++; continue; }
        let a = hit; while (dark(a - 1)) a--;
        let b2 = hit; while (dark(b2 + 1)) b2++;
        worst = Math.max(worst, b2 - a + 1);
        runs.push(b2 - a + 1);
      }
    }
    return { SP, did: !!did, missing, worst, cols: by - 4, runs: runs.length };
  });

  console.log(`\n-- the gap mended from a photograph keeps its stave --`);
  check(r.did, `the room is opened: ${r.did}`);
  check(r.missing === 0,
    `every line is there in every column of the gap: ${r.missing} missing of`
    + ` ${r.cols * 5}`);
  check(r.worst <= Math.round(r.SP * 0.3),
    `and none of it is a black bar: thickest run ${r.worst} px,`
    + ` a line is ${Math.round(r.SP * 0.3)} at most`);
}

await b.close();
serving?.close?.();
console.log(bad ? `\n${bad} failed` : "\nVolti reads back the music it wrote");
process.exit(bad ? 1 : 0);
