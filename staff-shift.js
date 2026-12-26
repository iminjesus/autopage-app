/**
 * Moving the notes on a stave to another key.
 *
 * The chord symbols above a chart are text, and transpose.js moves them by
 * arithmetic. The notes underneath are not text: a notehead is a glyph whose
 * pitch is its height on the stave, and everything attached to it — the stem,
 * the beam, the slur, the ledger lines — is drawn as paths with no names on
 * them. Measured on one real chart: 20,145 drawing operations on a page, of
 * which 415 are glyphs and the rest are lines. Nothing in the file says which
 * line is which notehead's stem.
 *
 * So this does not redraw the music. It moves it.
 *
 * The thing that makes that possible is a fact about keys rather than about
 * PDFs: a change of key moves every note by the SAME number of stave steps.
 * B flat major to G major is two steps down for the first note and two steps
 * down for the last one — B♭→G, A→F♯, G→E, F→D, E♭→C. There is no per-note
 * arithmetic to do on the page at all. Lift the music off the five lines,
 * put the lines back where they were, and drop the music two steps lower:
 * the stems, beams, slurs and dots come along because they were never told
 * what they were attached to in the first place.
 *
 * What still has to be reasoned about, note by note, is the small set of
 * things that are drawn relative to the stave rather than to the note:
 * ledger lines appear and disappear, and the key signature is replaced.
 * Those are what the rest of this file is.
 *
 * It only works on an engraved PDF — one where the noteheads are glyphs.
 * A scan has no glyphs and nothing here will find anything in it.
 */

// ============================================================
// Reading the page
// ============================================================

/**
 * The five-line staves, found in the pixels rather than in the file.
 *
 * The lines are paths, and a path in a PDF arrives as coordinates inside
 * whatever transform was in force when it was drawn. Reading them off the
 * rendered page instead costs one pass over the bitmap and is the same code
 * for every engraver: a stave line is a row of ink that runs most of the way
 * across the page.
 *
 * @param data   RGBA pixels of the rendered page
 * @param w,h    its size in pixels
 * @param scale  pixels per PDF point, so the result can be in points
 */
export function findStaves(data, w, h, scale) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    let ink = 0, first = -1, last = -1;
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4] < 128) { ink++; if (first < 0) first = x; last = x; }
    }
    // Most of the width, and nearly solid across that width. A beam is solid
    // but short; a row of noteheads is long but mostly paper.
    if (last - first > w * 0.4 && ink > (last - first) * 0.8) rows.push({ y, first, last });
  }

  const thick = [];
  for (const r of rows) {
    const p = thick[thick.length - 1];
    if (p && r.y - p.y1 <= 2) { p.y1 = r.y; p.first = Math.min(p.first, r.first); p.last = Math.max(p.last, r.last); }
    else thick.push({ y0: r.y, y1: r.y, first: r.first, last: r.last });
  }

  const staves = [];
  for (const t of thick) {
    const line = { y: (t.y0 + t.y1) / 2 / scale, x0: t.first / scale, x1: t.last / scale,
      weight: (t.y1 - t.y0 + 1) / scale };
    const s = staves[staves.length - 1];
    if (s && line.y - s.lines[s.lines.length - 1].y < 15 && s.lines.length < 5) s.lines.push(line);
    else staves.push({ lines: [line] });
  }

  return staves.filter((s) => s.lines.length === 5).map((s) => {
    const top = s.lines[0].y, bottom = s.lines[4].y;
    return {
      lines: s.lines, top, bottom,
      space: (bottom - top) / 4, half: (bottom - top) / 8,
      weight: Math.max(...s.lines.map((l) => l.weight)),
      x0: Math.min(...s.lines.map((l) => l.x0)), x1: Math.max(...s.lines.map((l) => l.x1)),
    };
  });
}

/**
 * Every glyph on the page, one entry each, in page coordinates with y down.
 *
 * pdf.js hands back text items, and in every engraved score looked at so far
 * a music item holds exactly one glyph. Where one holds more, the advance is
 * shared out evenly, which is wrong for a proportional font and right for the
 * only case that matters here — a run of noteheads, which are all one width.
 */
export function glyphsOf(textContent, pageHeight) {
  const out = [];
  for (const item of textContent.items ?? []) {
    const chars = [...(item.str ?? "")];
    const real = chars.filter((ch) => ch.trim());
    if (!real.length) continue;
    const step = (item.width ?? 0) / Math.max(1, chars.length);
    let n = 0;
    for (const ch of chars) {
      if (ch.trim()) {
        out.push({
          ch, code: ch.codePointAt(0), font: item.fontName,
          x: item.transform[4] + (chars.length > 1 ? n * step : 0),
          ty: pageHeight - item.transform[5],
          w: chars.length > 1 ? step : (item.width ?? 0),
          size: Math.abs(item.transform[3]) || 10,
        });
      }
      n++;
    }
  }
  return out;
}

/** Which stave a mark belongs to, and how far outside it sits. */
export function nearestStaff(staves, ty) {
  let best = null, away = Infinity;
  for (const s of staves) {
    const d = ty < s.top ? s.top - ty : ty > s.bottom ? ty - s.bottom : 0;
    if (d < away) { away = d; best = s; }
  }
  return { staff: best, away };
}

/** Where a mark sits on a stave, counting half-spaces up from the bottom line. */
export const degreeOf = (staff, ty) => (staff.bottom - ty) / staff.half;

/**
 * Which glyph is a notehead, without being told the font.
 *
 * Every engraver numbers its own music font differently — the quarter notehead
 * is U+0000 in LilyPond's Emmentaler and "$" in Sibelius's Opus — so a list of
 * codes is a list that works on one publisher's charts. These three facts hold
 * for both, and for any font that follows the same typesetting conventions:
 *
 *   it is the commonest mark on a page of music;
 *   it appears at many different heights, where a rest or a clef appears at one;
 *   it sits on a whole step of the stave, within a fraction of a step.
 *
 * Width then picks up its siblings — the open noteheads of half and whole
 * notes — and rules out the augmentation dot, which is a third of the width
 * and would otherwise look exactly like a notehead by every other test.
 */
export function classifyGlyphs(glyphs, staves) {
  const kinds = new Map();
  for (const g of glyphs) {
    const { staff, away } = nearestStaff(staves, g.ty);
    if (!staff || away > staff.space * 7) continue;
    const deg = degreeOf(staff, g.ty);
    const key = g.font + "\u0000" + g.code;
    const k = kinds.get(key) ?? { font: g.font, code: g.code, n: 0, degrees: new Set(), w: [], off: [] };
    k.n++;
    k.degrees.add(Math.round(deg));
    k.w.push(g.w / staff.space);
    k.off.push(Math.abs(deg - Math.round(deg)));
    kinds.set(key, k);
  }
  const mid = (xs) => xs.slice().sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  const all = [...kinds.values()].map((k) => ({ ...k, degrees: k.degrees.size, width: mid(k.w), off: mid(k.off) }));

  const primary = all
    .filter((k) => k.degrees >= 4 && k.off < 0.15 && k.width > 0.5)
    .sort((a, b) => b.n - a.n)[0];
  if (!primary) return { musicFont: null, heads: new Set(), all };

  const heads = new Set();
  for (const k of all) {
    if (k.font !== primary.font) continue;
    const ratio = k.width / primary.width;
    if (ratio >= 0.8 && ratio <= 1.3 && k.degrees >= 3 && k.off < 0.2) heads.add(k.code);
  }
  return { musicFont: primary.font, heads, all, primaryWidth: primary.width };
}

// ============================================================
// Clefs and key signatures
// ============================================================

const LETTERS = "CDEFGAB";
// The bottom line, as a diatonic number where C0 is 0: E4 under a treble clef,
// G2 under a bass one.
const BOTTOM = { treble: 30, bass: 18 };
// The order accidentals are written in, as stave degrees under a treble clef.
// A bass clef is the same shapes two steps lower.
const SHARP_DEGREES = [8, 5, 9, 6, 3, 7, 4];   // F C G D A E B
const FLAT_DEGREES = [4, 7, 3, 6, 2, 5, 1];    // B E A D G C F

/**
 * The clef, read from where its own glyph sits.
 *
 * A clef is positioned by the line it names — that is what a clef is — so the
 * glyph's baseline lands on the G line under a treble clef and on the F line
 * under a bass one. Degrees 2 and 6. This holds in both fonts measured, and
 * it has to hold in any font, because a clef drawn anywhere else would be
 * pointing at the wrong line.
 */
export function readStaff(staff, glyphs, music, staves = [staff]) {
  // Whose glyph it is, judged against every stave on the page and not just
  // this one. Asked "is it within seven spaces of me?", a treble stave in a
  // piano brace says yes to the bass stave's high notes — and then draws
  // them a ladder of ledger lines down from its own bottom line.
  const mine = glyphs
    .filter((g) => g.font === music.musicFont && nearestStaff(staves, g.ty).staff === staff)
    .sort((a, b) => a.x - b.x);
  if (!mine.length) return null;

  const clef = mine[0];
  const clefDeg = Math.round(degreeOf(staff, clef.ty));
  const kind = clefDeg >= 5 ? "bass" : "treble";

  const firstHead = mine.find((g) => music.heads.has(g.code));
  if (!firstHead) return null;

  // Between the clef and the first note: the key signature, then the time
  // signature if there is one. The key signature is the run of marks that
  // share a shape, immediately after the clef.
  const between = mine.filter((g) => g.x > clef.x + clef.w * 0.5 && g.x < firstHead.x - staff.space * 0.4);
  const accCode = between.length ? between[0].code : null;
  const accidentals = between.filter((g) => g.code === accCode);
  const run = [];
  for (const g of accidentals) {
    if (!run.length || g.x - run[run.length - 1].x < staff.space * 2.2) run.push(g);
  }

  // Sharps start high on the stave and flats start in the middle: the first
  // sharp is F, the top line but one under a treble clef, and the first flat
  // is B, the middle line. Nothing else distinguishes the two runs without
  // knowing what the shapes mean.
  const lift = kind === "bass" ? 2 : 0;
  let signature = { kind: "none", count: 0 };
  if (run.length) {
    const firstDeg = Math.round(degreeOf(staff, run[0].ty)) + lift;
    const sharp = Math.abs(firstDeg - SHARP_DEGREES[0]) < Math.abs(firstDeg - FLAT_DEGREES[0]);
    signature = { kind: sharp ? "sharp" : "flat", count: run.length };
  }

  // Where the music starts: after everything that is set once at the head of
  // the stave. The clef, the key and the time signature stay exactly where
  // they are when the music moves, so the band that moves has to begin after
  // the last of them.
  const beforeNote = mine.filter((g) => g.x < firstHead.x - staff.space * 0.3 && !music.heads.has(g.code));
  const lastFixed = beforeNote[beforeNote.length - 1];
  const musicStartX = lastFixed
    ? Math.max(lastFixed.x + lastFixed.w + staff.space * 0.35, firstHead.x - staff.space * 1.6)
    : firstHead.x - staff.space * 1.2;

  return { clef, kind, signature, firstHead, musicStartX,
    keyX: run.length ? run[0].x : clef.x + clef.w + staff.space * 0.3,
    keyW: run.length ? run[run.length - 1].x + run[run.length - 1].w - run[0].x : 0 };
}

/** The letters a key signature alters, in the order it writes them. */
export function signatureLetters({ kind, count }) {
  const order = kind === "sharp" ? "FCGDAEB" : "BEADGCF";
  return [...order.slice(0, count)];
}

/** What the notes of a stave are called, before anything is moved. */
export function nameNotes(staff, read, heads, glyphs, staves = [staff]) {
  const altered = new Set(signatureLetters(read.signature));
  const base = BOTTOM[read.kind];
  const out = [];
  for (const g of glyphs) {
    if (!heads.has(g.code) || g.font !== read.clef.font) continue;
    if (nearestStaff(staves, g.ty).staff !== staff) continue;
    if (g.x < read.musicStartX - staff.space) continue;
    const degree = Math.round(degreeOf(staff, g.ty));
    const dn = base + degree;
    const letter = LETTERS[((dn % 7) + 7) % 7];
    out.push({ x: g.x, ty: g.ty, w: g.w, degree, letter,
      octave: Math.floor(dn / 7),
      alter: altered.has(letter) ? (read.signature.kind === "sharp" ? 1 : -1) : 0 });
  }
  return out.sort((a, b) => a.x - b.x);
}

// ============================================================
// The move itself
// ============================================================

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_KEYS = ["C", "G", "D", "A", "E", "B", "F#"];
const FLAT_KEYS = ["C", "F", "Bb", "Eb", "Ab", "Db", "Gb"];

/**
 * The key a signature describes, and the key it becomes.
 *
 * Only the major name is needed, and only its letter: a chart in E minor and
 * a chart in G major carry the same signature and their notes sit in the same
 * places, so the same number of steps moves either of them.
 */
export function keyOfSignature({ kind, count }) {
  const name = kind === "sharp" ? SHARP_KEYS[count] : FLAT_KEYS[count];
  return name ?? "C";
}

/**
 * How far the notes move, in stave steps, and what the new signature is.
 *
 * The step count is not computed from the semitones — it is the distance
 * between the two key names' letters. That is the whole reason this works:
 * the letter distance is the same for every note in the chart, because
 * transposing is a renaming of the letters and nothing else.
 */
export function plan(fromKey, semitones) {
  const from = ((PITCH[fromKey[0]] + (fromKey[1] === "#" ? 1 : fromKey[1] === "b" ? -1 : 0)) % 12 + 12) % 12;
  const to = ((from + semitones) % 12 + 12) % 12;
  // Spell the arrival the way a chart would: five keys take sharps, the
  // rest take flats, which is the same rule transpose.js uses for chords.
  const sharpAt = [7, 2, 9, 4, 11].includes(to);
  const toName = (sharpAt ? SHARP_KEYS : FLAT_KEYS).find((k) =>
    ((PITCH[k[0]] + (k[1] === "#" ? 1 : k[1] === "b" ? -1 : 0)) % 12 + 12) % 12 === to) ?? "C";

  const letterOf = (n) => LETTERS.indexOf(n[0]);
  let steps = letterOf(toName) - letterOf(fromKey);
  // Seven letters, so the two ways round differ by a seventh. Take the short
  // one, or a tone down becomes a seventh up and the page falls off the stave.
  if (steps > 3) steps -= 7;
  if (steps < -3) steps += 7;

  const sharps = SHARP_KEYS.indexOf(toName);
  const signature = sharps > 0
    ? { kind: "sharp", count: sharps }
    : { kind: "flat", count: Math.max(0, FLAT_KEYS.indexOf(toName)) };
  return { toKey: toName, steps, signature };
}

/**
 * Take the staff lines out of a copied band.
 *
 * A stave line is ink with paper above and below it. A stem crossing that
 * line is ink with more ink above and below. That one test is the whole of
 * it, and it is why a beam survives the removal with its edges intact: every
 * column of a beam has ink on both sides of the line it crosses.
 */
function stripLines(band, bw, bh, lineRows, reach, from = 0, to = bw) {
  const d = band.data;
  const at = (x, y) => (y * bw + x) * 4;
  const ink = (x, y) => x >= 0 && y >= 0 && x < bw && y < bh && d[at(x, y)] < 128;
  const rows = new Set(lineRows);
  const a = Math.max(0, Math.round(from)), b = Math.min(bw, Math.round(to));
  if (b <= a) return;
  // How far past the rubbed-out band to look, in pixels. It has to clear the
  // band itself — a line found at one pixel is rubbed out over five, to take
  // its soft edges with it, and a reach shorter than that never sees past the
  // rubbing, so every stem fails the test and the page comes back with its
  // stems in dashes. It also has to reach the body of a notehead the line
  // runs through, which on a small stave is most of a space away. And it
  // must stop well short of the next note up or down, or a ledger line with
  // a chord stacked round it looks like ink too and is kept. Two fifths of a
  // space sits between those three. The sweep walks out of the band first
  // and then looks.
  const extra = Math.max(2, Math.round(reach));
  const keep = [];
  for (const y of rows) {
    for (let x = a; x < b; x++) {
      if (!ink(x, y)) continue;
      let above = false, below = false;
      let u = y; while (rows.has(u)) u--;
      for (let k = 0; k < extra; k++) if (ink(x, u - k)) { above = true; break; }
      let d2 = y; while (rows.has(d2)) d2++;
      for (let k = 0; k < extra; k++) if (ink(x, d2 + k)) { below = true; break; }
      if (above && below) keep.push(at(x, y));
    }
  }
  for (const y of rows) for (let x = a; x < b; x++) { const i = at(x, y); d[i] = d[i + 1] = d[i + 2] = 255; }
  for (const i of keep) { d[i] = d[i + 1] = d[i + 2] = 0; }
}

/**
 * The same removal, turned on its side, for bar lines.
 *
 * A bar line belongs to the stave: it spans exactly the five lines, and it
 * has to go on doing that after the music has moved. Left in the band it
 * comes down with the notes and ends up a short dash hanging below the
 * stave, with a redrawn one beside it. So it is taken out of the copy the
 * way the stave lines are, keeping only the ink that has ink on both sides
 * of it — a beam or a slur passing through.
 */
function stripColumns(band, bw, bh, cols, reach) {
  const d = band.data;
  const at = (x, y) => (y * bw + x) * 4;
  const ink = (x, y) => x >= 0 && y >= 0 && x < bw && y < bh && d[at(x, y)] < 128;
  const set = new Set(cols);
  const extra = Math.max(2, Math.round(reach));
  const keep = [];
  for (const x of set) {
    for (let y = 0; y < bh; y++) {
      if (!ink(x, y)) continue;
      let left = false, right = false;
      let l = x; while (set.has(l)) l--;
      for (let k = 0; k < extra; k++) if (ink(l - k, y)) { left = true; break; }
      let r = x; while (set.has(r)) r++;
      for (let k = 0; k < extra; k++) if (ink(r + k, y)) { right = true; break; }
      if (left && right) keep.push(at(x, y));
    }
  }
  for (const x of set) for (let y = 0; y < bh; y++) { const i = at(x, y); d[i] = d[i + 1] = d[i + 2] = 255; }
  for (const i of keep) { d[i] = d[i + 1] = d[i + 2] = 0; }
}

/** The ledger lines a note needs: the lines of the stave, carried on past it. */
function ledgersFor(degree) {
  const out = [];
  for (let d = 10; d <= degree; d += 2) out.push(d);
  for (let d = -2; d >= degree; d -= 2) out.push(d);
  return out;
}

const drawLedger = (ctx, staff, scale, x, w, degree, thick) => {
  const y = (staff.bottom - degree * staff.half) * scale;
  const over = w * 0.33;
  ctx.fillRect(Math.round((x - over) * scale), Math.round(y - thick / 2),
    Math.round((w + over * 2) * scale), thick);
};

/** A flat, a sharp or a natural, drawn rather than fetched from a font. */
function drawAccidental(ctx, kind, cx, cy, space, scale) {
  const S = space * scale, x = cx * scale, y = cy * scale;
  ctx.save();
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
  ctx.lineCap = "butt";
  if (kind === "flat") {
    ctx.lineWidth = S * 0.11;
    ctx.beginPath(); ctx.moveTo(x, y - S * 1.55); ctx.lineTo(x, y + S * 0.42); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y + S * 0.42);
    ctx.bezierCurveTo(x + S * 0.62, y - S * 0.1, x + S * 0.42, y - S * 0.62, x, y - S * 0.1);
    ctx.lineWidth = S * 0.13; ctx.stroke();
  } else {
    ctx.lineWidth = S * 0.1;
    for (const dx of [-0.21, 0.21]) {
      ctx.beginPath();
      ctx.moveTo(x + S * dx, y - S * 0.78); ctx.lineTo(x + S * dx, y + S * 0.72);
      ctx.stroke();
    }
    for (const dy of [-0.2, 0.34]) {
      ctx.beginPath();
      ctx.moveTo(x - S * 0.42, y + S * dy + S * 0.12);
      ctx.lineTo(x + S * 0.42, y + S * dy - S * 0.12);
      ctx.lineWidth = S * 0.22; ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Move one stave's music to another key.
 *
 * Everything that is not a notehead stays where it is — the rests, the lyrics,
 * the chord symbols, the bar numbers — so they are lifted out before the move
 * and put back after it. Bar lines are drawn rather than written, so they are
 * redrawn; they are the only path on the page that belongs to the stave
 * rather than to the notes.
 *
 * @returns what it did, for a test to check rather than a person to read
 */
export function shiftStaff(ctx, scale, staff, read, notes, steps, others, opts = {}) {
  const dy = steps * staff.half;                 // up the page is up in pitch
  const thick = Math.max(1, Math.round(staff.weight * scale));
  // How far above and below the stave the band reaches. Six spaces is about
  // as far as a ledger note ever goes, but a piano brace puts the next stave
  // closer than that — and a band that reaches into its neighbour lifts the
  // neighbour's lines and drops them two steps lower, which is a page with
  // extra staves printed through it. Each stave gets its own half of the gap.
  const want = opts.pad ?? staff.space * 6.5;
  const up = Math.min(want, (opts.gapAbove ?? Infinity) / 2);
  const down = Math.min(want, (opts.gapBelow ?? Infinity) / 2);
  const x0 = read.musicStartX, x1 = staff.x1;
  const bx = Math.round(x0 * scale), bw = Math.round((x1 - x0) * scale);
  const by = Math.round((staff.top - up) * scale);
  const bh = Math.round((staff.bottom - staff.top + up + down) * scale);
  if (bw < 4 || bh < 4) return { moved: 0 };

  // 1. everything in the band that is not a notehead, kept aside
  const pins = [];
  for (const g of others) {
    if (g.x + g.w < x0 || g.x > x1) continue;
    if (g.ty < staff.top - up || g.ty > staff.bottom + down) continue;
    // A word is kept as a word. Splitting a run of text into letters and
    // guarding each one needs every letter's width, and a text item only
    // carries the width of the whole run — so a proportional word comes
    // apart, the guards land between the letters, and the title above the
    // top stave comes back with pieces rubbed out of it.
    const high = g.text ? g.size * 1.05 : staff.space * 2.4;
    const low = g.text ? g.size * 0.4 : staff.space * 1.8;
    const px = Math.max(bx, Math.round((g.x - staff.space * 0.45) * scale));
    const py = Math.max(0, Math.round((g.ty - high) * scale));
    const pw = Math.min(ctx.canvas.width - px, Math.round((g.w + staff.space * 0.9) * scale));
    const ph = Math.min(ctx.canvas.height - py, Math.round((high + low) * scale));
    if (pw > 1 && ph > 1) pins.push({ px, py, data: ctx.getImageData(px, py, pw, ph) });
  }

  // 2. the band, with the five lines taken out of the copy
  const band = ctx.getImageData(bx, by, bw, bh);
  const lineRows = [];
  const half = Math.ceil((staff.weight * scale) / 2) + 1;
  for (const l of staff.lines) {
    const centre = Math.round(l.y * scale) - by;
    for (let k = -half; k <= half; k++) lineRows.push(centre + k);
  }
  const reach = Math.max(2, Math.round(staff.space * scale * 0.4));
  stripLines(band, bw, bh, lineRows.filter((y) => y >= 0 && y < bh), reach);

  // And the bar lines, which span the stave and must go on spanning it.
  const cols = [];
  const across = Math.ceil((staff.weight * scale) / 2) + 1;
  for (const bar of opts.barlines ?? []) {
    const centre = Math.round(bar.at * scale) - bx;
    for (let k = -across; k <= across; k++) if (centre + k >= 0 && centre + k < bw) cols.push(centre + k);
  }
  if (cols.length) stripColumns(band, bw, bh, cols, reach);

  // The ledger lines a note has now. They are stave lines that happen to be
  // an inch long, and they come off the same way: painting white over them
  // instead takes a slice out of every notehead stacked in the same chord,
  // because a chord's other notes sit exactly where its ledger lines run.
  const ledgerOver = (n) => n.w * 0.45;
  for (const n of notes) {
    for (const deg of ledgersFor(n.degree)) {
      const centre = Math.round((staff.bottom - deg * staff.half) * scale) - by;
      const rows = [];
      for (let k = -half; k <= half; k++) if (centre + k >= 0 && centre + k < bh) rows.push(centre + k);
      const over = ledgerOver(n);
      stripLines(band, bw, bh, rows, reach,
        (n.x - over) * scale - bx, (n.x + n.w + over) * scale - bx);
    }
  }

  // And everything that is staying put is taken out of the copy too. Putting
  // it back afterwards is only half of pinning: left in the band it is drawn
  // a second time, a step or two lower, and the page comes back with a ghost
  // of its own words under them.
  for (const pin of pins) {
    const px0 = Math.max(0, pin.px - bx), py0 = Math.max(0, pin.py - by);
    const px1 = Math.min(bw, pin.px - bx + pin.data.width);
    const py1 = Math.min(bh, pin.py - by + pin.data.height);
    for (let y = py0; y < py1; y++) {
      for (let x = px0; x < px1; x++) {
        const i = (y * bw + x) * 4;
        band.data[i] = band.data[i + 1] = band.data[i + 2] = 255;
      }
    }
  }

  // 3. wipe, put the lines back, drop the music in lower or higher
  ctx.save();
  ctx.fillStyle = "#fff";
  ctx.fillRect(bx, by, bw, bh);
  // Whole pixels. A line drawn on a fraction is antialiased into the row
  // above and the row below, and five lines a page redrawn a shade heavier
  // every time is a page that gets darker each time the key is changed.
  ctx.fillStyle = "#000";
  for (const l of staff.lines) {
    ctx.fillRect(bx, Math.round(l.y * scale - thick / 2), bw, thick);
  }
  const tmp = document.createElement("canvas");
  tmp.width = bw; tmp.height = bh;
  tmp.getContext("2d").putImageData(band, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(tmp, bx, by - dy * scale);
  ctx.restore();

  // 4. the marks that do not move, back where they were
  for (const p of pins) ctx.putImageData(p.data, p.px, p.py);

  // 5. bar lines, which belong to the stave and not to the notes
  ctx.save();
  ctx.fillStyle = "#000";
  for (const bar of opts.barlines ?? []) {
    if (bar.at < x0 || bar.at > x1) continue;
    ctx.fillRect(Math.round(bar.at * scale - thick / 2), Math.round(bar.y0 * scale),
      thick, Math.round((bar.y1 - bar.y0) * scale));
  }

  // 6. the ledger lines the notes need where they have landed
  for (const n of notes) {
    for (const deg of ledgersFor(n.degree + steps)) drawLedger(ctx, staff, scale, n.x, n.w, deg, thick);
  }
  ctx.restore();

  return { moved: notes.length, band: [bx, by, bw, bh], pinned: pins.length };
}

/** Rub out the old key signature and write the new one in its place. */
export function replaceSignature(ctx, scale, staff, read, signature) {
  const space = staff.space;
  const from = read.keyX - space * 0.45;
  const width = Math.max(read.keyW + space * 0.9, signature.count * space * 0.95 + space * 0.5);
  ctx.save();
  ctx.fillStyle = "#fff";
  ctx.fillRect(from * scale, (staff.top - space * 2.2) * scale, width * scale, (staff.bottom - staff.top + space * 4.4) * scale);
  ctx.fillStyle = "#000";
  for (const l of staff.lines) {
    const thick = Math.max(1, Math.round(staff.weight * scale));
    ctx.fillRect(Math.round(from * scale), Math.round(l.y * scale - thick / 2),
      Math.round(width * scale), thick);
  }
  const lift = read.kind === "bass" ? 2 : 0;
  const degrees = (signature.kind === "sharp" ? SHARP_DEGREES : FLAT_DEGREES).slice(0, signature.count);
  degrees.forEach((deg, i) => {
    const cx = from + space * 0.5 + i * space * 0.92;
    const cy = staff.bottom - (deg - lift) * staff.half;
    drawAccidental(ctx, signature.kind, cx, cy, space, scale);
  });
  ctx.restore();
  return degrees.length;
}

/**
 * Bar lines, with the extent they actually have.
 *
 * A bar line is ink that runs the height of a stave and nothing like as wide.
 * How far past the stave it runs is not a thing to guess at: in a piano brace
 * it carries on down to the next stave, and on a lead sheet it stops at the
 * bottom line. Both are on the same page of the same chart. So the run is
 * followed from the stave outwards and reported, and redrawn exactly that
 * long — each stave redrawing its own half of whatever joins them.
 */
export function findBarlines(data, w, h, scale, staff, limit = {}) {
  const ink = (x, y) => y >= 0 && y < h && data[(y * w + x) * 4] < 128;
  const top = Math.round(staff.top * scale), bottom = Math.round(staff.bottom * scale);
  const need = (bottom - top) * 0.93;
  const hits = [];
  for (let x = Math.round(staff.x0 * scale); x <= Math.round(staff.x1 * scale); x++) {
    let n = 0;
    for (let y = top; y <= bottom; y++) if (ink(x, y)) n++;
    if (n >= need) hits.push(x);
  }
  const runs = [];
  for (const x of hits) {
    const p = runs[runs.length - 1];
    if (p && x - p.x1 < staff.space * 0.6 * scale) p.x1 = x;
    else runs.push({ x0: x, x1: x });
  }
  const ceiling = Math.round((limit.top ?? staff.top) * scale);
  const floor = Math.round((limit.bottom ?? staff.bottom) * scale);
  return runs.map((r) => {
    const mid = Math.round((r.x0 + r.x1) / 2);
    let y0 = top, y1 = bottom;
    while (y0 - 1 >= ceiling && ink(mid, y0 - 1)) y0--;
    while (y1 + 1 <= floor && ink(mid, y1 + 1)) y1++;
    return { at: mid / scale, y0: y0 / scale, y1: y1 / scale };
  });
}

// ============================================================
// All of it, for one page
// ============================================================

/**
 * Read a rendered page, then move every stave on it.
 *
 * The canvas is changed in place, which is what the app does with chord
 * symbols already: the page is drawn, and then the parts that the key
 * changes are painted over. Nothing is written back to the PDF.
 */
export function transposePage(ctx, scale, textContent, pageHeight, semitones) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const staves = findStaves(pixels, w, h, scale);
  if (!staves.length) return { staves: 0, notes: 0, why: "no staves — a scan, or not music" };

  const glyphs = glyphsOf(textContent, pageHeight);
  const music = classifyGlyphs(glyphs, staves);
  if (!music.musicFont) return { staves: staves.length, notes: 0, why: "no noteheads — the notes are not glyphs" };

  const done = [];
  let moved = 0;
  for (const staff of staves) {
    const read = readStaff(staff, glyphs, music, staves);
    if (!read) continue;
    const notes = nameNotes(staff, read, music.heads, glyphs, staves);
    if (!notes.length) continue;
    const fromKey = keyOfSignature(read.signature);
    const { toKey, steps, signature } = plan(fromKey, semitones);
    const others = [
      // Words whole, music a glyph at a time.
      ...(textContent.items ?? []).filter((i) => i.str?.trim() && i.fontName !== music.musicFont)
        .map((i) => ({ x: i.transform[4], ty: pageHeight - i.transform[5], w: i.width ?? 0,
          size: Math.abs(i.transform[3]) || 10,
          // A word, not a mark. Several characters in a run is what tells
          // them apart: a lyric or a chord symbol is a word and needs a
          // guard as tall as its own letters, while an augmentation dot is
          // one character set in a music font at the size of the stave —
          // and guarding that at its own size punches a hole six spaces
          // tall through the middle of the music.
          text: i.str.trim().length > 1 })),
      ...glyphs.filter((g) => g.font === music.musicFont && !music.heads.has(g.code)),
    ];
    const i = staves.indexOf(staff);
    const gapAbove = i > 0 ? staff.top - staves[i - 1].bottom : undefined;
    const gapBelow = i + 1 < staves.length ? staves[i + 1].top - staff.bottom : undefined;
    const reach = {
      top: staff.top - Math.min(staff.space * 6.5, (gapAbove ?? Infinity) / 2),
      bottom: staff.bottom + Math.min(staff.space * 6.5, (gapBelow ?? Infinity) / 2),
    };
    const barlines = findBarlines(pixels, w, h, scale, staff, reach);
    shiftStaff(ctx, scale, staff, read, notes, steps, others, { barlines, gapAbove, gapBelow });
    replaceSignature(ctx, scale, staff, read, signature);
    moved += notes.length;
    done.push({ clef: read.kind, fromKey, toKey, steps, notes: notes.length,
      was: notes.slice(0, 8).map((n) => n.letter + (n.alter < 0 ? "b" : n.alter > 0 ? "#" : "") + n.octave),
      // For a test rather than for a reader: where every note was, and the
      // geometry to work out where it should have landed.
      list: notes,
      geometry: { top: staff.top, bottom: staff.bottom, space: staff.space, half: staff.half,
        weight: staff.weight, x0: staff.x0, x1: staff.x1,
        lines: staff.lines.map((l) => l.y), musicStartX: read.musicStartX },
      signature: read.signature });
  }
  return { staves: staves.length, notes: moved, musicFont: music.musicFont, perStaff: done };
}
