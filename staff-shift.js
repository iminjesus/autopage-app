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
 * It works on a PDF where the noteheads are glyphs, and on one where they
 * are drawn. On a photograph of a page it gets as far as the staves — see
 * scan.js, which is given the page when nothing else can read it — and no
 * further: finding a notehead in a photograph is a different trade.
 */
import { cleanScan, findHeads, findWords, looksPhotographed, readCleaned, readSignature } from "./scan.js";
import { drawBeam, drawHead, drawHook, drawLedgers, drawSlur, drawStem } from "./staff-draw.js";
import { chordShapes, chordsNamed, keyOfChords, repaintChords } from "./chord-read.js";
import { transposeChord } from "./transpose.js";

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
/**
 * A page that is not flat.
 *
 * Everything in here asks the page for a row: a stave line is a row of
 * ink most of the way across, a stave is five of them evenly spaced, a
 * notehead's pitch is how far it sits above a row. That holds for a
 * scanner, which presses the paper down, and for a page the file itself
 * describes. It does not hold for a photograph of a book, where the
 * paper lifts away from the spine and every line is a shallow arc.
 *
 * On the piano score the user sent — as good a photograph as this has
 * been given, fourteen hundred pixels wide — the top system's lines
 * bend by two to four stave spaces between one end and the other. No
 * row cuts along them. Tilting the row does not help: the best straight
 * line through the best angle still catches less than half the ink,
 * because the line is not straight. Three of that page's eight staves
 * were invisible, and the music on them kept its printed key while
 * everything around it moved.
 *
 * So the page is flattened first, and everything after it goes on
 * asking for rows.
 *
 * The lines are found by walking them rather than by cutting across
 * them: start where there is ink, step right a column at a time, and
 * let the line pull you up or down a pixel or two as it goes. A line
 * that can be walked most of the way across is a line. Five of them
 * evenly spaced are a stave, and what each stave says about how far the
 * paper has lifted at every column is what the page is unbent by.
 */
function followLine(data, w, h, x0, y0) {
  const dark = (x, y) => y >= 0 && y < h && data[(y * w + x) * 4] < 190;
  const path = new Int16Array(w).fill(-1);
  const lost = Math.max(20, Math.round(w * 0.08));
  let got = 0;
  for (const dir of [1, -1]) {
    let y = y0, miss = 0;
    for (let x = x0 + dir; dir > 0 ? x < w : x >= 0; x += dir) {
      let hit = -1;
      // Straight on first. A line drifts a pixel at a time; jumping two
      // at the first opportunity is how a tracker climbs onto a beam.
      for (const k of [0, -1, 1, -2, 2]) if (dark(x, y + k)) { hit = y + k; break; }
      if (hit < 0) { if (++miss > lost) break; continue; }
      miss = 0; y = hit; path[x] = y; got++;
    }
  }
  path[x0] = y0; got++;
  return { path, got };
}

/** The same line, with its gaps filled in and its ends held. */
function wholeLine(path, w) {
  const out = new Float32Array(w);
  let first = -1, last = -1;
  for (let x = 0; x < w; x++) if (path[x] >= 0) { if (first < 0) first = x; last = x; }
  if (first < 0) return null;
  let at = first;
  for (let x = first; x <= last; x++) {
    if (path[x] >= 0) { at = x; out[x] = path[x]; continue; }
    let next = x;
    while (next <= last && path[next] < 0) next++;
    out[x] = path[at] + (path[next] - path[at]) * ((x - at) / (next - at));
  }
  for (let x = 0; x < first; x++) out[x] = out[first];
  for (let x = last + 1; x < w; x++) out[x] = out[last];
  return out;
}

/**
 * How far the paper has lifted, at every column, all down the page.
 *
 * Returns null when the page is flat enough to leave alone — which is
 * every scanner page, every page a file describes, and most of the
 * photographs that were already working. A page is only unbent when
 * unbending it would move something by more than a quarter of a stave
 * space, because resampling a photograph costs it a little sharpness
 * and there is no reason to spend that on a page that is already flat.
 */
export function bendOf(data, w, h, scale) {
  const dark = (x, y) => y >= 0 && y < h && data[(y * w + x) * 4] < 190;
  // Started from several columns, because one column is wherever the
  // clef or the key signature happens to be: at six per cent across,
  // the only page this was tried on gave up seven of its forty lines,
  // three of them from the same stave, which then had nothing to be
  // recognised by. A line walked from anywhere is the same line, and
  // the first walk to reach it keeps it.
  const lines = [];
  for (const f of [0.06, 0.2, 0.35, 0.5, 0.65, 0.8]) {
    const from = Math.round(w * f);
    for (let y = 1; y < h - 1; y++) {
      // The top edge of a run of ink, so a thick line is started once.
      if (!dark(from, y) || dark(from, y - 1)) continue;
      const { path, got } = followLine(data, w, h, from, y);
      if (got < w * 0.5) continue;
      const whole = wholeLine(path, w);
      if (!whole) continue;
      const mid = whole[w >> 1];
      if (lines.some((l) => Math.abs(l.mid - mid) < 3)) continue;
      let lo = whole[0], hi = whole[0];
      for (let x = 1; x < w; x++) { if (whole[x] < lo) lo = whole[x]; if (whole[x] > hi) hi = whole[x]; }
      lines.push({ whole, mid, bend: hi - lo });
    }
  }
  lines.sort((a, b) => a.mid - b.mid);

  /**
   * Five evenly spaced walked lines are a stave, by the same reasoning
   * as the rows: a beam can be walked too, and a slur, and the rule
   * under a title. None of them has four companions at its own spacing.
   *
   * But "the next five in order" is the wrong way to ask. Walking finds
   * a page's lines generously — forty-six on a piano score that has
   * forty — and one long beam lying between two stave lines breaks
   * every window that contains it, which on this page was every window.
   * So a line is asked instead whether four others stand at some one
   * spacing below it, whatever else happens to lie between them. The
   * smallest spacing that answers is the stave's: a larger one would
   * step over its lines two at a time.
   */
  const staves = [];
  const used = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const near = (y, slack) => {
      let best = -1, off = slack;
      for (let k = 0; k < lines.length; k++) {
        if (used.has(k)) continue;
        const d = Math.abs(lines[k].mid - y);
        if (d < off) { off = d; best = k; }
      }
      return best;
    };
    let five = null;
    for (let j = i + 1; j < lines.length && !five; j++) {
      const gap = lines[j].mid - lines[i].mid;
      if (gap < 3 || gap > h / 20) continue;
      const take = [i, j];
      for (let k = 2; k < 5; k++) {
        const at = near(lines[i].mid + gap * k, gap * 0.3);
        if (at < 0 || take.includes(at)) { take.length = 0; break; }
        take.push(at);
      }
      if (take.length === 5) five = take;
    }
    if (!five) continue;
    for (const k of five) used.add(k);
    staves.push(five.map((k) => lines[k]));
  }
  if (!staves.length) return null;

  const at = staves.map((five) => {
    const off = new Float32Array(w);
    let flat = 0;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (const l of five) sum += l.whole[x];
      off[x] = sum / 5;
      flat += off[x];
    }
    flat /= w;
    for (let x = 0; x < w; x++) off[x] -= flat;
    return { y: flat, off, space: (five[4].mid - five[0].mid) / 4 };
  });

  let worst = 0;
  for (const s of at) for (let x = 0; x < w; x++) worst = Math.max(worst, Math.abs(s.off[x]));
  const spaces = at.map((s) => s.space).sort((a, b) => a - b);
  if (worst < spaces[spaces.length >> 1] * 0.25) return null;
  return { at, worst, staves: at.length };
}

/**
 * Flatten the page, picture and all.
 *
 * Between two staves the lift is taken to run evenly from one to the
 * other, and above the first and below the last it is held: a page
 * lifts off the spine as one sheet, so what its staves say about the
 * curve is what the words and the chord symbols between them are doing
 * too. Whole pixels only — a photograph that has already been enlarged
 * five times does not want a second interpolation — so a mark moves as
 * a mark and nothing is blurred that was not blurred before.
 */
export function unbend(ctx, w, h, bend) {
  const page = ctx.getImageData(0, 0, w, h);
  const src = page.data;
  const out = new ImageData(w, h);
  const to = out.data;
  const { at } = bend;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let off;
      if (y <= at[0].y) off = at[0].off[x];
      else if (y >= at[at.length - 1].y) off = at[at.length - 1].off[x];
      else {
        let k = 0;
        while (k + 1 < at.length && at[k + 1].y < y) k++;
        const a = at[k], b = at[k + 1];
        const t = (y - a.y) / (b.y - a.y);
        off = a.off[x] + (b.off[x] - a.off[x]) * t;
      }
      const sy = y + Math.round(off);
      const q = (y * w + x) * 4;
      if (sy < 0 || sy >= h) {
        to[q] = to[q + 1] = to[q + 2] = 255; to[q + 3] = 255;
        continue;
      }
      const p = (sy * w + x) * 4;
      to[q] = src[p]; to[q + 1] = src[p + 1]; to[q + 2] = src[p + 2]; to[q + 3] = src[p + 3];
    }
  }
  ctx.putImageData(out, 0, 0);
  return out.data;
}

/**
 * Where the bar lines stand on one stave, in the page's own units.
 *
 * A bar line is the only upright on a stave that runs its whole height.
 * A stem is three and a half spaces of four and stops short of one outer
 * line or the other; a clef is wider than it is upright and full of
 * holes. So a column of ink that reaches from the top line to the
 * bottom one, unbroken, is a bar line and very little else is.
 *
 * Neighbouring columns are one bar line: a line drawn at two pixels, or
 * a thick one at the end of a repeat, is not two bars.
 */
export function barsOn(data, w, h, scale, staff) {
  const y0 = Math.max(0, Math.round(staff.top * scale));
  const y1 = Math.min(h - 1, Math.round(staff.bottom * scale));
  const tall = y1 - y0;
  if (tall < 4) return [];
  // The stave's own ink, not the page's. A photograph of a page is grey
  // all over and a line drawn at four pixels to the space is greyer.
  let paper = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = Math.max(0, Math.round(staff.x0 * scale));
      x <= Math.min(w - 1, Math.round(staff.x1 * scale)); x += 4) {
      const v = data[(y * w + x) * 4];
      if (v > paper) paper = v;
    }
  }
  const dim = Math.max(60, paper - 55);
  const from = Math.max(0, Math.round(staff.x0 * scale));
  const to = Math.min(w - 1, Math.round(staff.x1 * scale));
  const runs = [];
  for (let x = from; x <= to; x++) {
    let dark = 0;
    for (let y = y0; y <= y1; y++) if (data[(y * w + x) * 4] < dim) dark++;
    if (dark < tall * 0.92) continue;
    const last = runs[runs.length - 1];
    if (last && x - last.to <= Math.max(2, Math.round(staff.space * scale * 0.5))) last.to = x;
    else runs.push({ from: x, to: x });
  }
  /**
   * And a note hanging off it is not a bar line.
   *
   * A note written high on the stave with its stem turned down reaches
   * from above the top line to below the bottom one, which is the whole
   * height, which is the test so far. On the lead sheet under fixtures it
   * put four bar lines in the second system that nobody drew.
   *
   * What it has that a bar line has not is a notehead: an oval at one end
   * of the upright and at one side of it. So the four corners beside the
   * column are weighed against each other. A bar line's four are alike —
   * the stave's own lines crossing, and whatever note stands nearby. A
   * stem's one corner is its head, and stands out:
   *
   *     a bar line   1.2 to 1.5 times the middling corner
   *     a stem       2.1 to 3.1
   */
  const at = (xa, xb, ya, yb) => {
    let ink = 0;
    let all = 0;
    for (let y = Math.max(0, Math.round(ya)); y <= Math.min(h - 1, Math.round(yb)); y++) {
      for (let x = Math.max(0, Math.round(xa)); x <= Math.min(w - 1, Math.round(xb)); x++) {
        all++;
        if (data[(y * w + x) * 4] < dim) ink++;
      }
    }
    return all ? ink / all : 0;
  };
  const sp = staff.space * scale;
  const headed = (px) => {
    const near = sp * 0.2;
    const far = sp * 1.35;
    const deep = sp * 1.15;
    const corners = [
      at(px - far, px - near, y0, y0 + deep),
      at(px + near, px + far, y0, y0 + deep),
      at(px - far, px - near, y1 - deep, y1),
      at(px + near, px + far, y1 - deep, y1),
    ].sort((a, z) => a - z);
    const middling = (corners[1] + corners[2]) / 2;
    // Solid enough to be a head, as well as louder than its neighbours.
    // The last bar line of a system has nothing at all to its right, so
    // two of its corners are empty paper and a third of a stave line
    // stands out against them by any ratio you like. A notehead fills
    // better than half of the box it is weighed in; nothing else does.
    return corners[3] > 0.55 && middling > 0 && corners[3] / middling > 1.8;
  };
  return runs
    .filter((r) => !headed((r.from + r.to) / 2))
    .map((r) => ((r.from + r.to) / 2) / scale);
}

export function findStaves(data, w, h, scale) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    let ink = 0, first = -1, last = -1;
    for (let x = 0; x < w; x++) {
      // Grey counts. A stave line is a line because it is long and solid,
      // not because it is black: one whose centre falls between two pixel
      // rows is drawn as two grey ones, and on page two of a chart that put
      // three of a stave's five lines at 136, 128 and 129 against a
      // threshold of 128. Two of the five were then invisible, the stave was
      // never found, and that whole line of music kept its printed key while
      // everything around it moved — "두번째줄 조표가 안바뀌었음". What keeps
      // this from finding lines everywhere is the test below, not the shade.
      if (data[(y * w + x) * 4] < 190) { ink++; if (first < 0) first = x; last = x; }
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

  const lines = thick.map((t) => ({
    y: (t.y0 + t.y1) / 2 / scale, x0: t.first / scale, x1: t.last / scale,
    weight: (t.y1 - t.y0 + 1) / scale,
  }));

  // Five lines, evenly spaced, starting and ending together.
  //
  // Taking any five rows in a row is not enough. A volta bracket, a long
  // hairpin and the rule under a title are all a row of ink most of the way
  // across the page, and one of them sitting a space above a stave gets
  // swept into it: the grid is then built on the bracket, every note is read
  // a step out, and the fifth line is left over to start a group of its own
  // that is thrown away for being too short. The stave comes back wrong, or
  // does not come back at all.
  //
  // What separates them is that the five lines of a stave are drawn as one
  // thing: the same length, from the same place, the same distance apart.
  const staves = [];
  for (let i = 0; i + 4 < lines.length; i++) {
    const five = lines.slice(i, i + 5);
    const gaps = [1, 2, 3, 4].map((k) => five[k].y - five[k - 1].y);
    const lo = Math.min(...gaps), hi = Math.max(...gaps);
    if (lo < 1 || hi > lo * 1.4) continue;
    const left = five.map((l) => l.x0), right = five.map((l) => l.x1);
    const span = Math.max(...right) - Math.min(...left);
    if (Math.max(...left) - Math.min(...left) > span * 0.12) continue;
    if (Math.max(...right) - Math.min(...right) > span * 0.12) continue;
    const last = staves[staves.length - 1];
    if (last && five[0].y - last.lines[4].y < lo * 1.6) continue;   // overlapping windows
    staves.push({ lines: five });
    i += 4;
  }

  /**
   * A line the page lost.
   *
   * Five lines in a row is what a stave is, and asking for five found in
   * a row is asking the photograph for all five at once. A row counts as
   * a line here when it runs most of the way across and is four fifths
   * solid along that run, and on a piano score set at five and a third
   * points to the space — the user's Touchdown Boogie, photographed at
   * fourteen hundred pixels, as good a picture as this has been given —
   * a beamed run of semiquavers lies along a line for a third of a bar
   * and the line underneath it is not four fifths of anything. Three of
   * the five came through on most staves and four on one. Two staves
   * were found on a page that has eight.
   *
   * But three evenly spaced lines already say where the other two are:
   * the spacing is the stave's, and the only question is whether the
   * three are the top three, the middle three or the bottom three. So
   * each placement is tried, the missing rows are looked for where they
   * would have to be, and the one that finds them wins. Half solid is
   * enough there, because the whole reason the line was missed is that
   * something is lying on it.
   *
   * This runs second, on the lines no stave took, so a page that is read
   * today is read exactly as it was.
   */
  const inkRow = (py, need) => {
    const at = Math.round(py * scale);
    for (const y of [at, at - 1, at + 1, at - 2, at + 2]) {
      if (y < 0 || y >= h) continue;
      let ink = 0, first = -1, last = -1;
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4] < 190) { ink++; if (first < 0) first = x; last = x; }
      }
      if (last - first > w * 0.4 && ink > (last - first) * need) {
        return { y: y / scale, x0: first / scale, x1: last / scale, weight: 1 / scale };
      }
    }
    return null;
  };

  const taken = new Set();
  for (const st of staves) for (const l of st.lines) taken.add(l);
  const spare = lines.filter((l) => !taken.has(l));
  for (let i = 0; i + 2 < spare.length; i++) {
    let n = 2;
    while (i + n < spare.length && n < 5) {
      const gaps = [];
      for (let k = 1; k <= n; k++) gaps.push(spare[i + k].y - spare[i + k - 1].y);
      const lo = Math.min(...gaps), hi = Math.max(...gaps);
      if (lo < 1 || hi > lo * 1.4) break;
      n++;
    }
    if (n < 3) continue;
    const run = spare.slice(i, i + n);
    const gap = (run[n - 1].y - run[0].y) / (n - 1);
    const span = Math.max(...run.map((l) => l.x1)) - Math.min(...run.map((l) => l.x0));
    if (Math.max(...run.map((l) => l.x0)) - Math.min(...run.map((l) => l.x0)) > span * 0.12) continue;
    if (Math.max(...run.map((l) => l.x1)) - Math.min(...run.map((l) => l.x1)) > span * 0.12) continue;
    let best = null;
    for (let at = 0; at + n <= 5; at++) {
      const five = [];
      let ok = true;
      for (let k = 0; k < 5; k++) {
        if (k >= at && k < at + n) { five.push(run[k - at]); continue; }
        const found = inkRow(run[0].y + (k - at) * gap, 0.3);
        if (!found) { ok = false; break; }
        five.push(found);
      }
      if (!ok) continue;
      // The one whose filled-in lines sit closest to where they belong.
      const off = five.reduce((sum, l, k) =>
        sum + Math.abs(l.y - (five[0].y + k * gap)), 0);
      if (!best || off < best.off) best = { five, off };
    }
    if (!best) continue;
    staves.push({ lines: best.five });
    i += n - 1;
  }
  staves.sort((a, b) => a.lines[0].y - b.lines[0].y);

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
  let run = 0;
  for (const item of textContent.items ?? []) {
    run++;
    const chars = [...(item.str ?? "")];
    const real = chars.filter((ch) => ch.trim());
    if (!real.length) continue;
    const step = (item.width ?? 0) / Math.max(1, chars.length);
    let n = 0, seen = 0;
    for (const ch of chars) {
      if (ch.trim()) {
        seen++;
        out.push({
          ch, code: ch.codePointAt(0), font: item.fontName,
          x: item.transform[4] + (chars.length > 1 ? n * step : 0),
          ty: pageHeight - item.transform[5],
          w: chars.length > 1 ? step : (item.width ?? 0),
          size: Math.abs(item.transform[3]) || 10,
          // Where a run holds more than one glyph, every one of them after
          // the first is reported at the run's own baseline and spaced
          // evenly across its width. For words that is near enough. For
          // music it is not: five noteheads drawn with one show-text
          // operation come back as five notes at one pitch, evenly spaced.
          // See placeRuns.
          //
          // The first is not a guess: its place is the item's own. Nor is a
          // single glyph followed by a space, which counts as one character
          // for spacing and had been making a guess of every clef on the
          // page — the clef is set as "& " and so looked like a run.
          guessed: real.length > 1 && seen > 1,
          run,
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
    const k = kinds.get(key) ?? { font: g.font, code: g.code, n: 0, on: 0, degrees: new Set(), w: [], off: [], lean: [], at: 0 };
    k.n++;
    // On the stave, or within two ledger lines of it. Lyrics and chord
    // symbols are near a stave — that is what makes them lyrics — but they
    // are never on one.
    if (Math.abs(deg - 4) <= 9) k.on++;
    k.degrees.add(Math.round(deg));
    k.w.push(g.w / staff.space);
    k.off.push(Math.abs(deg - Math.round(deg)));
    // Signed, and kept apart from the one above, because what matters is
    // not how far off a degree this glyph sits but whether it always sits
    // the same distance off.
    k.lean.push(deg - Math.round(deg));
    // How far along the stave it ever gets. A key signature stands at the
    // head of one and nowhere else.
    const across = staff.x1 - staff.x0;
    if (across > 0) k.at = Math.max(k.at, (g.x - staff.x0) / across);
    kinds.set(key, k);
  }
  const mid = (xs) => xs.slice().sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  // How far a kind strays from sitting always in the same place. A notehead
  // that the font hangs a quarter of a step low is still a notehead; one
  // whose glyphs land anywhere is not a notehead at all.
  const spreadOf = (xs) => {
    const m = mid(xs);
    return mid(xs.map((x) => Math.abs(x - m)));
  };
  const all = [...kinds.values()].map((k) => ({ ...k, degrees: k.degrees.size,
    width: mid(k.w), off: mid(k.off), spread: spreadOf(k.lean) }));

  const primary = all
    .filter((k) => k.degrees >= 4 && k.off < 0.15 && k.width > 0.5)
    .sort((a, b) => b.n - a.n)[0];
  if (!primary) return { musicFont: null, heads: new Set(), all };

  const heads = new Set();
  // Kinds whose reported height is not to be trusted. See below.
  const loose = new Set();
  for (const k of all) {
    if (k.font !== primary.font) continue;
    // A mark that never gets past the start of a stave is furniture.
    //
    // Width alone put a sharp among the noteheads. Measured in LilyPond's
    // own font a notehead is 1.30 spaces across, a sharp 1.11 and a flat
    // 0.91 — so the sharp lands at 0.85 of a head and the flat at 0.69, and
    // the line between them is a tenth of a space wide. It held for one
    // sharp and two, because a key signature has to reach three before it
    // sits on three different degrees; from A major on, the sharp was
    // called a notehead, the first notehead on the stave was the first
    // sharp, and the key signature was read as empty. Every piano part in
    // A, E or B came back in C.
    //
    // Where it stands does not depend on the font. A key signature is
    // written once, at the head of the stave; a notehead that never gets
    // past the first fifth of one is a stave with no music on it.
    if (k.n >= 3 && k.at < 0.2) continue;
    /**
     * Always in the same place, rather than always on a degree.
     *
     * This asked for `off < 0.2` — how far the glyph sits from an exact
     * degree — and a hollow notehead in Finale's Maestro hangs a quarter of
     * a step below one, every time, all nineteen of them on the page. They
     * were not noteheads, so their ledger lines were never rubbed out:
     * every half note came back with the line it had been sitting on left
     * behind, half a step below where the note now was. A place no ledger
     * line can be. "덧줄이 없어도 되는곳에 여전히 있음."
     *
     * Which degree it is on is not in doubt — a quarter step rounds to the
     * same answer — so nothing downstream changes. What the old test was
     * really reaching for is a glyph that lands somewhere definite, and
     * that is the spread, not the offset.
     */
    const ratio = k.width / primary.width;
    if (!(ratio >= 0.8 && ratio <= 1.3 && k.degrees >= 3)) continue;
    heads.add(k.code);
    if (k.spread < 0.12) continue;
    /**
     * The right width, on enough different degrees, and never twice in the
     * same place relative to one.
     *
     * Measured on a Finale chart: the hollow notehead, nineteen of them,
     * exactly the width of a filled one, and its reported height creeping
     * down the page — 193.5, 193.6, 193.7, 193.8 for four notes at one
     * pitch on one stave, about a point and a quarter from the top of the
     * page to the bottom, which is half a degree. The last of them reads
     * -5.49, a hair from rounding onto the wrong line.
     *
     * Thrown away for it, every half note on the page was not a note: its
     * ledger line was never rubbed out, and the note went up a step while
     * the line stayed. What the measurement actually shows is a notehead
     * whose height the file reports loosely — and `placeRuns` already knows
     * what to do with a notehead whose place is a guess. It finds the ink
     * and puts it there.
     */
    loose.add(k.code);
  }

  /**
   * A page can set its notes in more than one font.
   *
   * Finale embeds a subset per font it reaches for, and a chart whose half
   * notes came out of a second subset had every one of them read as
   * nothing: ten on the page, all of them on a stave, the width of a
   * notehead and square on their degrees, and not one of them in the font
   * the rest of the music was set in.
   *
   * What that costs is not one note. The band that lifts a stave begins at
   * the first notehead, so a system opening with a half note began its band
   * after it — the note kept the old pitch while everything to its right
   * went up a step, and every slur across that line came out in two pieces
   * at two heights. "이음줄만 좀 깔끔해져도 좋을텐데."
   *
   * Only the kinds that look like noteheads are taken, and not the font
   * they came in: a second subset is usually a handful of marks, and what
   * else it holds has no say in where the music starts. Taken on stricter
   * terms than the primary font's own kinds, too — there is no run of a
   * hundred glyphs here to make the median mean anything.
   */
  const headsOf = new Map([[primary.font, heads]]);
  /**
   * How many different marks a font puts near a stave.
   *
   * The measurements that say what a notehead is were all drawn up against
   * a page's main font, where a kind is a hundred glyphs and a median means
   * something. Set loose on a second font they are three or four glyphs
   * wide, and they let in a page's lyrics: the width of the dash that runs
   * between two syllables is a notehead's width, it is written on four
   * different degrees over the page, and how far it sits off a degree is a
   * number about the stave above it and not about the dash. At nine scales
   * out of fourteen it came back a notehead — and Korean syllables with it
   * — and every one of them was then given the ledger lines a note six
   * spaces under the stave needs. "이젠 가사가 깨짐."
   *
   * Nothing about the glyphs tells them apart. What the fonts they came in
   * does: a subset that carries a notehead carries a handful of marks, and
   * a subset that carries words carries the alphabet.
   */
  const marksIn = new Map();
  for (const k of all) marksIn.set(k.font, (marksIn.get(k.font) ?? 0) + 1);
  for (const k of all) {
    if (k.font === primary.font || k.n < 3) continue;
    if (k.at < 0.2) continue;
    // Every one of them on a stave, not most: one dash that happens to fall
    // between the lines cannot speak for the rest of the line of words.
    if (k.on < k.n) continue;
    if ((marksIn.get(k.font) ?? 0) > 6) continue;
    const ratio = k.width / primary.width;
    if (!(ratio >= 0.8 && ratio <= 1.3 && k.degrees >= 3 && k.off < 0.2 && k.spread < 0.12)) continue;
    if (!headsOf.has(k.font)) headsOf.set(k.font, new Set());
    headsOf.get(k.font).add(k.code);
  }
  return { musicFont: primary.font, heads, loose, all, headsOf,
    fonts: new Set(headsOf.keys()), primaryWidth: primary.width };
}

/**
 * Is this glyph a notehead — in whichever of the page's fonts it was set?
 *
 * `heads` on its own is a set of codes, and a code means nothing without
 * the font it was read in: 46 is an augmentation dot in one subset of a
 * page's font and could be a notehead in the next.
 */
export const isHead = (music, g) => {
  if (!g || !music) return false;
  if (music.headsOf) return music.headsOf.get(g.font)?.has(g.code) ?? false;
  return !!music.heads?.has(g.code) && (!music.musicFont || g.font === music.musicFont);
};

// ============================================================
// Clefs and key signatures
// ============================================================

const LETTERS = "CDEFGAB";
// The bottom line, as a diatonic number where C0 is 0: E4 under a treble clef,
// G2 under a bass one.
export const BOTTOM = { treble: 30, bass: 18 };
// The order accidentals are written in, as stave degrees under a treble clef.
// A bass clef is the same shapes two steps lower.
export const SHARP_DEGREES = [8, 5, 9, 6, 3, 7, 4];   // F C G D A E B
export const FLAT_DEGREES = [4, 7, 3, 6, 2, 5, 1];    // B E A D G C F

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
    .filter((g) => (g.font === music.musicFont || isHead(music, g))
      && nearestStaff(staves, g.ty).staff === staff)
    .sort((a, b) => a.x - b.x);
  if (!mine.length) return null;

  const clef = mine[0];
  const clefDeg = Math.round(degreeOf(staff, clef.ty));
  const kind = clefDeg >= 5 ? "bass" : "treble";

  /**
   * A stave of rests has no notehead to read up to, and it still has a key
   * signature. "3페이지 두번째줄" — a line of three bars' rest kept its two
   * flats while every other stave on the page lost them.
   *
   * Nothing can be moved on such a stave, so the only thing wanted from it
   * is the signature and where it sits. The bound the first notehead gives
   * is replaced by room for seven accidentals, and the run has to start
   * against the clef to count as one — a rest standing where the music
   * starts is further out than that, and it is the only other thing on the
   * stave.
   */
  const firstHead = mine.find((g) => isHead(music, g));
  const headless = !firstHead;
  const upTo = firstHead ?? { x: clef.x + clef.w + staff.space * 8 };

  // Between the clef and the first note: the key signature, then the time
  // signature if there is one. The key signature is the run of marks that
  // share a shape, immediately after the clef.
  //
  // And on the stave. A key signature is written between the five lines and
  // nowhere else, so anything standing well above or below them is not part
  // of it — which a tempo mark is, and a chord symbol's own flat. On the
  // last system of a Finale chart the "♩= 80" over the clef was the first
  // mark after it, so the chart's three flats were read off a crotchet: one
  // sharp, on a page in E flat, and that stave alone came back in the wrong
  // key with its signature printed over the old one.
  const onStave = (g) => Math.abs(degreeOf(staff, g.ty) - 4) <= 6;
  const between = mine.filter((g) => onStave(g)
    && g.x > clef.x + clef.w * 0.5 && g.x < upTo.x - staff.space * 0.4);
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
  if (headless && run.length && run[0].x - (clef.x + clef.w) > staff.space * 1.2) run.length = 0;
  if (run.length) {
    const firstDeg = Math.round(degreeOf(staff, run[0].ty)) + lift;
    const sharp = Math.abs(firstDeg - SHARP_DEGREES[0]) < Math.abs(firstDeg - FLAT_DEGREES[0]);
    signature = { kind: sharp ? "sharp" : "flat", count: run.length };
  }

  // Where the music starts: after everything that is set once at the head of
  // the stave. The clef, the key and the time signature stay exactly where
  // they are when the music moves, so the band that moves has to begin after
  // the last of them.
  // An accidental on the first note of a system is not furniture.
  //
  // Everything fixed at the head of a stave — clef, key, time — stands at
  // least two spaces clear of the first notehead; a sign that belongs to
  // that note is set tight against it, about a third of a space away, at
  // its own height. Counting it with the furniture put the left edge of
  // the moving band to the right of it, so the note moved and its sign
  // stayed behind — and findAccidentals, which starts where the band does,
  // never saw it at all.
  const headDeg = firstHead ? degreeOf(staff, firstHead.ty) : 4;
  const ownsFirst = (g) => firstHead && (firstHead.x - (g.x + g.w)) < staff.space
    && Math.abs(degreeOf(staff, g.ty) - headDeg) < 0.4;
  const beforeNote = mine.filter((g) => g.x < upTo.x - staff.space * 0.3
    && !isHead(music, g) && !ownsFirst(g));
  const lastFixed = beforeNote[beforeNote.length - 1];
  const musicStartX = Math.min(
    lastFixed
      ? Math.max(lastFixed.x + lastFixed.w + staff.space * 0.35, upTo.x - staff.space * 1.6)
      : upTo.x - staff.space * 1.2,
    upTo.x - staff.space * 0.5);

  // Where the next fixed mark after the key signature begins — the time
  // signature, usually. The new key signature may need more room than the
  // old one had, and this is how much there is before it starts rubbing out
  // something that is not its to rub out.
  const keyEnd = run.length ? run[run.length - 1].x + run[run.length - 1].w : clef.x + clef.w;
  const afterKey = beforeNote.filter((g) => g.x > keyEnd - staff.space * 0.1 && g.code !== accCode);
  const nextX = afterKey.length
    ? Math.max(keyEnd, afterKey[0].x - staff.space * 0.25) : musicStartX;

  return { clef, kind, signature, firstHead, headless, musicStartX, nextX,
    // The key signature is a labelled example of one of the three signs:
    // anything else on the stave drawn with this glyph is the same sign.
    accidentalCode: run.length ? run[0].code : null,
    keyX: run.length ? run[0].x : clef.x + clef.w + staff.space * 0.3,
    keyW: run.length ? run[run.length - 1].x + run[run.length - 1].w - run[0].x : 0 };
}

/** The letters a key signature alters, in the order it writes them. */
export function signatureLetters({ kind, count }) {
  const order = kind === "sharp" ? "FCGDAEB" : "BEADGCF";
  return [...order.slice(0, count)];
}

/** What the notes of a stave are called, before anything is moved. */
export function nameNotes(staff, read, music, glyphs, staves = [staff]) {
  const altered = new Set(signatureLetters(read.signature));
  const base = BOTTOM[read.kind];
  const out = [];
  /**
   * Which stave a notehead belongs to: the one its column belongs to.
   *
   * A chord's lowest note can be nearer the stave below than its own. On a
   * piano brace with a tight gap, the bottom note of a right-hand chord sat
   * 14.9pt under its own stave and 14.1pt over the next one, so the left
   * hand took it — and then neither moved it, because it is outside both
   * bands, while its ledger lines went up with the music around it. A
   * notehead with lines through it and nothing under it: "이제 이런 덧줄만
   * 깔끔하면 거의 완벽해."
   *
   * A chord is set in one column, so the note nearest a stave decides for
   * the whole column. Both staves work it out the same way, so neither
   * claims a note twice and neither drops one.
   */
  const column = glyphs.filter((g) => isHead(music, g));
  const middleOfStaff = (st) => (st.top + st.bottom) / 2;
  const owner = (g) => {
    let best = null, how = Infinity;
    for (const o of column) {
      // The same column and the same chord: a notehead four spaces away is
      // another voice's, or another system's.
      if (Math.abs(o.x - g.x) > staff.space * 0.7) continue;
      if (Math.abs(o.ty - g.ty) > staff.space * 4) continue;
      const st = nearestStaff(staves, o.ty).staff;
      const d = Math.abs(o.ty - middleOfStaff(st));
      if (d < how) { how = d; best = st; }
    }
    return best ?? nearestStaff(staves, g.ty).staff;
  };
  const mine = glyphs.filter((g) => isHead(music, g) && owner(g) === staff
    && g.x >= read.musicStartX - staff.space)
    .map((g) => ({ g, raw: degreeOf(staff, g.ty), degree: Math.round(degreeOf(staff, g.ty)) }));

  /**
   * The same pitch, written twice, read as the same pitch.
   *
   * Which line or space a notehead is on is a rounding, and an engraver
   * does not write a pitch at the same height every time. On one chart's
   * bottom stave the four notes of one bar came out two tenths of a step
   * below their line and the four of another five tenths below theirs —
   * one pitch, eight noteheads, and the rounding split them down the
   * middle: four on the line, four in the space under it. They went up a
   * step together, as one band of ink does, and then four of them were
   * given the ledger line that belongs to a note on a line while the other
   * four, at the same height, were not. "동그라미 친 부분 덧줄 정리."
   *
   * Nothing on the page settles it. The ink says the same as the file does
   * — a hair under half a step — and the ledger line under it is drawn as
   * low as the head is, so measuring harder measures the same ambiguity
   * more precisely.
   *
   * What does settle it is that they are one pitch. Two different pitches
   * are a whole step apart and cannot both land inside half of one, so
   * every notehead on a stave within half a step of another is the same
   * note as it, and whatever most of them round to is what all of them
   * are. Only within half a step: an engraving that drifts further than
   * that across a page is one this cannot speak for, and those are left as
   * they were read.
   */
  const order = [...mine].sort((a, b) => a.raw - b.raw);
  for (let i = 0; i < order.length;) {
    // Everything within half a step of the lowest one still unspoken for.
    // Not a chain of near neighbours: a page that writes one pitch at two
    // heights and nothing in between is exactly the page this is for, and
    // a chain has nothing to walk along.
    let j = i;
    while (j + 1 < order.length && order[j + 1].raw - order[i].raw < 0.55) j++;
    const group = order.slice(i, j + 1);
    i = j + 1;
    if (group.length < 2) continue;
    const votes = new Map();
    for (const m of group) votes.set(m.degree, (votes.get(m.degree) ?? 0) + 1);
    const mid = (group[0].raw + group[group.length - 1].raw) / 2;
    let best = group[0].degree, most = -1;
    for (const [deg, n] of votes) {
      if (n > most || (n === most && Math.abs(deg - mid) < Math.abs(best - mid))) { best = deg; most = n; }
    }
    for (const m of group) m.degree = best;
  }

  for (const { g, degree } of mine) {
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
 * Which way round the seven letters the page goes.
 *
 * "오히려 4분음표에도 필요없는 덧줄이 들어감."
 *
 * B flat to F is a fourth down or a fifth up — the same key either way, an
 * octave apart — and `plan` takes the shorter of the two because a tone down
 * must not become a seventh up. For a piano part that already sits low, the
 * shorter move is the wrong one: every bass note drops below its stave and
 * comes back under a ladder of ledger lines that the printed page never had.
 * Counted on the chart that showed it, over three pages: 1002 ledger rows the
 * short way, 459 on the printed page, 137 the other way.
 *
 * So the page is asked. Only when the other way round is a rout — a third of
 * the ledger lines or fewer — is it taken, because this is decided a page at
 * a time and two pages of one score must not land an octave apart. A move of
 * a step or two never comes close: its other way round is a sixth or a
 * seventh, which buries the page.
 */
function octaveFor(prepared, semitones) {
  const rows = (d) => (d >= 10 ? Math.floor((d - 8) / 2) : 0)
    + (d <= -2 ? Math.floor(-d / 2) : 0);
  let near = 0, far = 0, notes = 0;
  for (const { notes: list, fromKey } of prepared) {
    const { steps } = plan(fromKey, semitones);
    if (!steps) return 0;
    /**
     * And never for a small change. "한키 낮췄는데 한옥타브 높이는건
     * 바람직하지 않음."
     *
     * The other way round is always an octave from this one, and an octave
     * is a long way to move a page for the sake of some ledger lines. It is
     * worth it when the move is already a fourth or more — B flat to F is a
     * fourth down or a fifth up, and a player reads either as the same
     * change — but a semitone that comes back a seventh away is not the key
     * change anybody asked for, however tidy it looks.
     */
    if (Math.abs(steps) < 3) return 0;
    const other = steps > 0 ? steps - 7 : steps + 7;
    for (const n of list) {
      near += rows(n.degree + steps);
      far += rows(n.degree + other);
      notes++;
    }
  }
  if (!notes || near <= notes) return 0;
  if (far * 3 >= near) return 0;
  const { steps } = plan(prepared[0].fromKey, semitones);
  return steps > 0 ? -7 : 7;
}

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
 * A stave line is the thinnest ink on a stave — thinner than a stem, than a
 * beam, than the waist of a notehead. That one measurement is the whole of
 * it: on every row the line runs down, ink that is thicker than the line is
 * something else lying on it, and it stays.
 */
function stripLines(band, bw, bh, cores, pad, from = 0, to = bw, dark = 128) {
  const d = band.data;
  const at = (x, y) => (y * bw + x) * 4;
  const ink = (x, y) => x >= 0 && y >= 0 && x < bw && y < bh && d[at(x, y)] < dark;
  const a = Math.max(0, Math.round(from)), b = Math.min(bw, Math.round(to));
  if (b <= a) return;

  // The rubbing is cut a row or two wider than the line, to take the soft
  // edges the renderer puts on it. So a line has two extents: the rows its
  // own ink is on, and the rows that get rubbed out. What is kept is decided
  // against the first and applied to the second.
  //
  //   - Ink carrying on above the line's own rows *and* below them is
  //     something passing through: a stem, a notehead the line runs across,
  //     a beam lying over it, a slur crossing it. All of it stays. This is
  //     what the old test — ink above, ink below, within half a space — was
  //     reaching for, but it asked about ink anywhere up there rather than
  //     ink joined to this pixel, so a slur ending over a note on a line
  //     counted as one thing passing through and kept a piece of the line.
  //
  //   - Ink in the rubbed rows but not on the line's own, carrying on out of
  //     the rubbing, is something resting against the line: the edge of a
  //     slur that hugs it, the shoulder of a notehead in the space below.
  //     That stays, and the line's own rows go — because they are the line,
  //     and leaving them meant a sliver of stave travelling down with the
  //     music under every slurred note and half the noteheads.
  //
  //   - Ink *outside* the line's own rows whose run is taller than the line
  //     is a mark lying against it, even when it stops inside the rubbing.
  //     The rule above asks it to carry on past the whole rubbing, and a
  //     beam lying along a line does not: it is four pixels tall where the
  //     line is three and the rubbing seven, so every beam that touched a
  //     line came back in pieces. Its own rows are kept and the line's own
  //     rows still go — and since the line is drawn again afterwards, right
  //     across the band, the beam reads as whole.
  //
  //     Only outside the core. Keeping a whole run for being thicker than
  //     the line keeps the line's rows too wherever something rests on it,
  //     and then a sliver of stave travels down with the music under every
  //     slur and half the noteheads.
  //
  //   - Anything else is the line and its soft edges.
  //
  // What this cannot do is tell a line from something exactly as thin lying
  // exactly on it. There is nothing there to tell apart.
  const rows = [];
  for (const c of cores) {
    for (let y = c.top - pad; y <= c.bot + pad; y++) if (y >= 0 && y < bh) rows.push([y, c]);
  }
  const keep = [];
  for (const [y, c] of rows) {
    for (let x = a; x < b; x++) {
      if (!ink(x, y)) continue;
      let top = y; while (top > 0 && ink(x, top - 1)) top--;
      let bot = y; while (bot < bh - 1 && ink(x, bot + 1)) bot++;
      const through = top < c.top && bot > c.bot;
      const resting = (y < c.top && top < c.top - pad) || (y > c.bot && bot > c.bot + pad);
      const taller = (y < c.top || y > c.bot) && bot - top + 1 > c.bot - c.top + 1;
      if (through || resting || taller) keep.push(at(x, y));
    }
  }
  for (const [y] of rows) for (let x = a; x < b; x++) { const i = at(x, y); d[i] = d[i + 1] = d[i + 2] = 255; }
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

/**
 * How heavy this page draws its stave lines, in whole pixels.
 *
 * Measured over every stave on the page and not one at a time, because one
 * at a time it comes back 2 for most of them and 1 for a few — and a stave
 * redrawn a pixel lighter than the ones above and below it is the one the
 * eye picks out. "세번째줄 오선지는 흐리고."
 *
 * A line is bare for most of its length, so the middle column along it is
 * the line on its own, and it is read to the paper rather than to the black:
 * a printed line is a black row with a grey one against it, and a crisp
 * black row by itself is lighter than that.
 */
/**
 * Read a photograph again, after it has been moved.
 *
 * The finders read a cleaned scan — contrast pulled out, the page put
 * straight — and what is on the screen is the photograph itself. So a
 * test that wants to check the notes landed where they should has to put
 * the page through the same door the reader came in by, and these are
 * that door. They do nothing the reader does not already do; they only
 * let somebody else do it.
 */
export function cleanScanFor(data, w, h, scale) {
  return cleanScan(data, w, h, scale, findStaves);
}

export function findHeadsOn(data, w, h, scale, staff, opts = {}) {
  return findHeads(data, w, h, scale, staff, opts);
}

export function readSignatureOn(data, w, h, scale, staff, heads) {
  return readSignature(data, w, h, scale, staff, heads);
}

export function staveWeight(pixels, w, h, scale, staves) {
  const seen = [];
  for (const staff of staves) {
    for (const l of staff.lines ?? []) {
      const y = Math.round((l.y ?? l) * scale);
      if (y < 1 || y >= h - 1) continue;
      const from = Math.max(0, Math.round((staff.x0 ?? 0) * scale));
      const to = Math.min(w, Math.round((staff.x1 ?? w / scale) * scale));
      if (to - from < 40) continue;
      const here = [];
      for (let k = 1; k < 60; k++) {
        const x = from + Math.round(((to - from) * k) / 60);
        if (pixels[(y * w + x) * 4] >= 215) continue;
        let t = y; while (t > 0 && pixels[((t - 1) * w + x) * 4] < 215) t--;
        let b = y; while (b < h - 1 && pixels[((b + 1) * w + x) * 4] < 215) b++;
        here.push(b - t + 1);
      }
      here.sort((a, b) => a - b);
      if (here.length) seen.push(here[here.length >> 1]);
    }
  }
  seen.sort((a, b) => a - b);
  return seen.length ? seen[seen.length >> 1] : null;
}

/** The ledger lines a note needs: the lines of the stave, carried on past it. */
function ledgersFor(degree) {
  const out = [];
  for (let d = 10; d <= degree; d += 2) out.push(d);
  for (let d = -2; d >= degree; d -= 2) out.push(d);
  return out;
}

/**
 * One ledger line, centred where the notehead is and as long as this
 * engraver draws them.
 *
 * Both of those used to come off the notehead's own width, and that width is
 * an advance rather than a measurement: Finale reports 8.48pt for a head
 * drawn in a stave whose spaces are 5pt, where the head itself is nearer
 * 6pt. A ledger of `w * 1.66` was then 14pt where the printed ones are 6.7,
 * so three notes in a row came back joined into one 26pt line running under
 * the music — a sixth stave line, where the page had three short dashes.
 * "여기가 가로줄이 그냥없으면 되는데 있어서 엄청 헷갈리네."
 *
 * Measured instead, off the lines about to be rubbed out. Finale draws them
 * 1.33 stave spaces long and LilyPond 2.07, and neither number is worth
 * guessing when the page is right there.
 */
const drawLedger = (ctx, staff, scale, cx, len, degree, thick, shape = null, off = 0) => {
  const y = (staff.bottom - degree * staff.half) * scale;
  const left = Math.round((cx - len / 2) * scale), wide = Math.round(len * scale);
  // In the shape and the shade the page draws its own, when there was one to
  // read: a printed line is a black row with a grey one against it, and a
  // crisp black bar of the same height is a different line beside it. Only
  // when there is nothing to copy is one drawn from the reckoned weight.
  if (shape && shape.length) {
    const was = ctx.fillStyle;
    for (const [dy, v] of shape) {
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(left, Math.round(y) + off + dy, wide, 1);
    }
    ctx.fillStyle = was;
    return;
  }
  ctx.fillRect(left, Math.round(y - thick / 2), wide, thick);
};

/**
 * The ledger line a note is sitting on now: how long it is, and where its
 * middle sits in the notehead.
 *
 * Null when there is nothing there to measure, or when what is there is too
 * long to be one line — two notes close enough for their ledgers to touch,
 * or a beam lying along the row.
 */
export function measureLedger(band, bw, bh, scale, bx, by, y, n, space) {
  const py = Math.round(y * scale) - by;
  if (py < 0 || py >= bh) return null;
  const at = (x, row = py) => band.data[(((row) * bw + x) * 4)];
  let x = Math.round((n.x + n.w * 0.46) * scale) - bx;
  if (x < 0 || x >= bw || at(x) >= 128) return null;
  let l = x; while (l > 0 && at(l - 1) < 128) l--;
  let r = x; while (r < bw - 1 && at(r + 1) < 128) r++;
  const len = (r - l + 1) / scale;
  if (len < space * 0.5 || len > space * 3) return null;
  /**
   * And how thick it is, measured at the thinnest place along it.
   *
   * It was measured at one spot a quarter of the way along, on the
   * reasoning that a stem or a notehead would not be standing there. They
   * are: a ledger line and the head sitting on it are one piece of ink, and
   * a quarter of the way along that piece is often inside the head. The
   * answer then came back a whole space — the head's own height — and the
   * rubbing, which is sized from this, took a space-high band out of every
   * ledger row. Which is to say it rubbed out the noteheads. "여전히
   * 음표머리가 깎임."
   *
   * Seven columns along the run were the next try, and the middle answer of
   * those is no better: a ledger line is about a sixth of a space thick and
   * the head sitting on it is a whole space, so the head wins four of the
   * seven and the middle answer is the head's. Rubbing that band out of
   * every ledger row took a third of the height out of every notehead
   * standing on one — which is why a half note came back looking like a bare
   * ledger line with a sliver of ink on it: "2분음표에 특히 필요없는 덧줄이
   * 보임. 4분음표는 검은색이어서 안보이는지도."
   *
   * So: the ends of the run, where a ledger is only ever a line. It reaches
   * about a fifth of a space past the head on either side, and that is the
   * one part of it the head cannot be standing in. The middle answer of
   * those, capped: a ledger is about the weight of a stave line, and a run
   * that measures thicker has run into something.
   */
  const cap = Math.max(2, Math.round(space * 0.3 * scale));  // a line, not a head
  /**
   * How far past its own ink a line's soft edge can reach.
   *
   * The reading below follows the line out to the paper — a renderer greys
   * the edge of a line rather than dropping it, and a grey row left behind
   * travels with the music just as a black one does — and it took paper to
   * mean anything lighter than 245. On a watermarked page that is not
   * paper. 밤편지 carries a pale blue stamp across the middle of it at
   * 234, so the walk went out of the ledger line, into the watermark, and
   * kept going: the line's middle came back 33 rows below where the line
   * is and its shape came back 23 rows deep.
   *
   * Every ledger line on that stave was then painted as a grey block two
   * and a half spaces further down — in the gap under the stave, which is
   * where the words are. "여기 깨진거 보이지?"
   *
   * A row or two is what the comment on the reading already said it was
   * after, so that is what it gets. The threshold is left alone: it is the
   * right question asked over too long a distance.
   */
  const soft = 2;
  const deep = [], wide = [], off = [], shape = [];
  for (const k of [2, 3, 4, 28, 29, 30]) {
    const probe = Math.round(l + ((r - l) * k) / 32);
    if (probe <= l || probe >= r || at(probe) >= 128) continue;
    let t = py; while (t > 0 && at(probe, t - 1) < 128) t--;
    let b2 = py; while (b2 < bh - 1 && at(probe, b2 + 1) < 128) b2++;
    deep.push(b2 - t + 1);
    /**
     * And nothing else from a probe that ran into the head.
     *
     * The probes stand at the ends of the run, where only the line is —
     * unless the line is not on this row at all, and then the run is the
     * head and every probe is inside it. The reading cannot fail: it comes
     * back with the head's measurements under the line's name.
     *
     * `thick` was clamped against that and the shape was taken only from a
     * probe that found a line, but where the line lies and how far its edge
     * greys were taken from every probe. A head is a space tall and sits
     * below the row it hangs from, so its middle is five rows down: every
     * ledger line on that stave was drawn two thirds of a step low and
     * twice its own weight, which put the pair of them close enough to
     * touch and the notehead between them instead of on the lower one.
     * "맨밑쪽에 덧줄이 좀 겹침."
     *
     * A probe that found no line says nothing about the line, and a row
     * where no probe found one has no line on it to measure.
     */
    if (b2 - t + 1 > cap) continue;
    // And the shape of it, row by row, read to the paper: a line is a black
    // row with a grey one against it, and a crisp black bar the same height
    // is not the same line. This is what the new ones are painted with.
    //
    // Only from a probe that found a line, and the thinnest of those.
    //
    // The thickness is clamped, because a run that measures thick has run
    // into the head it carries. The shape was not: it was whatever the
    // first probe saw. Where four low notes stand close enough that their
    // ledgers touch, the reader follows one run across all four, and a
    // probe a sixteenth of the way along a run that long is inside the
    // first head. The shape then came back a space tall, every ledger of
    // that stave was painted as a bar a space deep, and the row of notes
    // came out as a row of black blocks. "맨 밑에줄은 뭉개짐."
    if (!shape.length || b2 - t + 1 < shape.deep) {
      let t3 = t; while (t3 > 0 && t - t3 < soft && at(probe, t3 - 1) < 245) t3--;
      let b4 = b2; while (b4 < bh - 1 && b4 - b2 < soft && at(probe, b4 + 1) < 245) b4++;
      shape.length = 0;
      shape.deep = b2 - t + 1;
      for (let y = t3; y <= b4; y++) shape.push([y - py, at(probe, y)]);
    }
    // And the same run read to the paper, which is a row or two wider: the
    // renderer greys the edges of a line rather than dropping them, and a
    // grey row left behind travels with the music just as a black one does.
    let t2 = t; while (t2 > 0 && t - t2 < soft && at(probe, t2 - 1) < 245) t2--;
    let b3 = b2; while (b3 < bh - 1 && b3 - b2 < soft && at(probe, b3 + 1) < 245) b3++;
    wide.push(b3 - t2 + 1);
    // Where it actually lies, against where the stave says it should. The
    // row is worked out from the lines the reader found, and the engraver's
    // own line can sit a pixel or two off it; a rubbing centred on the
    // reckoning rather than on the ink is a rubbing a row short at one end.
    off.push((t2 + b3) / 2 - py);
  }
  if (!deep.length || !wide.length) return null;
  deep.sort((a, b) => a - b);
  wide.sort((a, b) => a - b);
  off.sort((a, b) => a - b);
  // Clamped, not thrown away. A run that measures thick has run into
  // something — the head it carries, most often — but its length and its
  // middle are still the page's own answer and worth keeping.
  return { len, mid: (((l + r) / 2 + bx) / scale - n.x) / n.w,
    thick: Math.min(cap, deep[deep.length >> 1]),
    soft: Math.min(cap + 2, wide[wide.length >> 1]),
    off: off[off.length >> 1], shape };
}

// What to draw when the page has no ledger line to measure: a note arriving
// on one it did not have before, on a stave where nothing else is out there.
// Between Finale's 1.33 spaces and LilyPond's 2.07.
const LEDGER_SPACES = 1.7;
// And where the middle of a ledger line sits inside the notehead's advance.
// Measured at 0.425 on Finale and 0.475 on LilyPond.
const LEDGER_MID = 0.46;

const middleOf = (a) => (a.length
  ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
  : null);

/** A flat, a sharp or a natural, drawn rather than fetched from a font. */
function drawAccidental(ctx, kind, cx, cy, space, scale, ink = "#000") {
  const S = space * scale, x = cx * scale, y = cy * scale;
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineCap = "butt";
  if (kind === "flat") {
    ctx.lineWidth = S * 0.11;
    ctx.beginPath(); ctx.moveTo(x, y - S * 1.55); ctx.lineTo(x, y + S * 0.42); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y + S * 0.42);
    ctx.bezierCurveTo(x + S * 0.62, y - S * 0.1, x + S * 0.42, y - S * 0.62, x, y - S * 0.1);
    ctx.lineWidth = S * 0.13; ctx.stroke();
  } else if (kind === "natural") {
    // Two uprights that each stop half way, and two bars between them. The
    // halves are what tells it from a sharp at a glance and at small sizes.
    //
    // Narrow. A natural is the tallest of the three and the slimmest, and
    // the one drawn here was as wide as it was in the days when it was the
    // only sign this could draw: beside a note in a run of semiquavers it
    // reached the notehead. Engravers draw it about half a space across.
    // The uprights on whole pixels. A stroke half way across two of them is
    // drawn at half strength in each, and a natural an eighth of a space
    // wide has nothing to spare: one upright came out black and the other
    // grey, which reads as a mark that is not quite printed.
    // Narrow, but not narrower than the engraver's. Set beside one of this
    // page's own naturals — the ones a move leaves alone, so the two stand
    // side by side on the same stave — the drawn one came out about four
    // fifths of the width: "두번째 제자리표가 약간 좁음." Measured on that
    // bar, the printed uprights stand 0.42 of a space apart and these stood
    // 0.28. The old worry was a natural as wide as a sharp reaching the
    // notehead beside it; this is still well under half of that.
    const up = Math.max(1, Math.round(S * 0.11));
    ctx.fillRect(Math.round(x - S * 0.2 - up / 2), Math.round(y - S * 0.82), up, Math.round(S * 1.22));
    ctx.fillRect(Math.round(x + S * 0.2 - up / 2), Math.round(y - S * 0.4), up, Math.round(S * 1.22));
    ctx.lineWidth = S * 0.2;
    ctx.beginPath(); ctx.moveTo(x - S * 0.23, y - S * 0.28); ctx.lineTo(x + S * 0.23, y - S * 0.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - S * 0.23, y + S * 0.4); ctx.lineTo(x + S * 0.23, y + S * 0.28); ctx.stroke();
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

const NAME_OF_SIGN = { "-1": "flat", "0": "natural", "1": "sharp" };

// How far each sign's ink reaches either side of its anchor, in spaces, as
// this draws them. A flat is anchored on its stem; the other two on their
// middle.
const SIGN_LEFT = { flat: 0.07, natural: 0.27, sharp: 0.53 };
const SIGN_RIGHT = { flat: 0.52, natural: 0.27, sharp: 0.53 };

/**
 * Where to set the new sign: inside the space the old one took, as far from
 * the notehead as that space allows.
 *
 * The old sign and the new are not the same width — a flat replaced by a
 * natural, a natural by a sharp — and the gap to the notehead is the gap
 * the engraver left. Centring the new sign on the old spends half of any
 * room it saves on moving closer to the note:
 * "제자리표가 좀 넓어서 그런지 음표를 약간 가리네".
 *
 * So it is set against the left of what the old sign occupied, which is
 * where nothing can be in its way: the old sign was there. A sign wider
 * than the one it replaces is set against the right of it instead, so that
 * what it overruns is the empty side.
 */
export const signAt = (a, kind, space) => {
  const left = a.inkL ?? a.x, wide = a.inkW ?? a.w;
  return Math.min(left + (SIGN_LEFT[kind] ?? 0.3) * space,
    left + wide - (SIGN_RIGHT[kind] ?? 0.3) * space);
};

/**
 * The same sounding note, named in the new key.
 *
 * A note that carries no accidental never grows one: transposing maps a scale
 * degree to a scale degree, so a note the old signature spelt is a note the
 * new signature spells. Only a note with a sign beside it can change, and
 * what it changes to is arithmetic — keep the pitch, take the letter the move
 * gives it, and see what is left over.
 *
 * E natural in B flat is the sharpened fourth. Down a minor third it is the
 * sharpened fourth of G, which is C sharp — not C natural, which is the
 * mistake that looks right because the letters line up.
 */
export function respell(letter, sign, semitones, steps) {
  const heard = (PITCH[letter] + sign + 144) % 12;
  const to = (heard + semitones + 144) % 12;
  const i = LETTERS.indexOf(letter);
  const letterTo = LETTERS[((i + steps) % 7 + 7) % 7];
  let left = to - PITCH[letterTo];
  left = ((left + 18) % 12) - 6;        // nearest way round, so B sharp is not A
  return { letter: letterTo, sign: left };
}

/**
 * The spelling a player would rather read.
 *
 * respell() keeps the letter the move gives it, which is right by the numbers
 * and sometimes unreadable. In E flat, up a semitone, into E:
 *
 *   B natural  ->  B sharp,  which is C
 *   E natural  ->  E sharp,  which is F
 *   F sharp    ->  F double sharp, which is G — and there is no sign for it,
 *                  so nothing was written at all and the note came out wrong.
 *
 * Each of those is a plain note one letter along, and that is what the page
 * should say. So the three spellings of the arriving pitch are compared and
 * the one with the fewest accidentals wins; the move's own letter breaks a
 * tie, which keeps A natural as A sharp rather than respelling it B flat.
 *
 * The note itself then has to go up or down the extra step, which is what
 * `extra` is for: "제자리 있는 음표를 한칸만 올리고 플랫은 제자리로 바꿔줘".
 */
export function bestSpelling(letter, sign, semitones, steps) {
  let best = null;
  for (const extra of [0, 1, -1]) {
    const to = respell(letter, sign, semitones, steps + extra);
    const score = Math.abs(to.sign) * 10 + Math.abs(extra);
    if (!best || score < best.score) best = { letter: to.letter, sign: to.sign, extra, score };
  }
  return { letter: best.letter, sign: best.sign, extra: best.extra };
}

/**
 * The accidentals written in the music, and the note each belongs to.
 *
 * Not the key signature, which is set once at the head of the stave and is
 * replaced rather than moved. These are the ones beside a note: they sit a
 * little to its left, at exactly its height, and they have to travel with it.
 *
 * Which sign each one is matters, because the arithmetic needs the pitch it
 * makes. The key signature is a labelled example — its glyphs are sharps or
 * flats and the degrees they sit on say which — so any mark sharing that code
 * is known. For the other two, a sharp is half again as wide as a natural,
 * and a flat is the only one of the three whose ink is nearly all above the
 * line it sits on.
 */
export function findAccidentals(staff, read, notes, glyphs, music, staves, pixels) {
  const out = [];
  // Why a mark that might have been a sign was not taken for one. Four
  // rounds of this went by on a mark the reader never reported at all, and
  // "not reported" has half a dozen reasons that look the same from
  // outside. Kept on the result for the diagnostics to carry.
  const dropped = [];
  out.dropped = dropped;
  const drop = (g, why) => { if (dropped.length < 14) dropped.push(`${Math.round(g.x)}${why}`); };
  if (!read.accidentalCode) { /* no labelled example; width and ink still work */ }
  for (const g of glyphs) {
    if (g.font !== music.musicFont) continue;
    if (nearestStaff(staves, g.ty).staff !== staff) continue;
    // A notehead is not a sign. But which codes count as noteheads is
    // decided from the widths the file reports, and those are not the same
    // everywhere — so the one code we know is an accidental, because the
    // key signature is written in it, is worth saying out loud when it
    // lands among the heads.
    if (music.heads.has(g.code)) {
      if (g.code === read.accidentalCode) drop(g, "head");
      continue;
    }
    if (g.x < read.musicStartX) { drop(g, "before"); continue; }
    const deg = degreeOf(staff, g.ty);
    /**
     * The nearest note to the right in height, not one within a hair of it.
     *
     * A sign sits at its note's own degree, and asking for that to within
     * four tenths of a step is asking the stave to have been found to
     * within a fifth of a space. It is read off pixels, and two devices
     * drawing the same file do not land on the same pixels: one of them
     * read this flat at 1.10 steps below the line where the other read it
     * at 1.45, and the second threw it away for having no note of its own
     * — so a D flat stayed a flat through a move that should have made it
     * a natural, and nothing else on the page differed at all.
     *
     * A degree is half a space, so a step of slack is still inside the
     * notehead the sign belongs to. Which note it is was never really in
     * doubt: it is the next one along.
     */
    const near = notes.filter((n) => n.x > g.x
      && n.x - (g.x + g.w) < staff.space * 1.4);
    let note = null, gap = Infinity;
    for (const n of near) {
      const d = Math.abs(n.degree - deg);
      if (d < gap) { gap = d; note = n; }
    }
    if (!note || gap > 1) { drop(g, `nonote${near.length ? gap.toFixed(1) : ""}`); continue; }
    // A mark drawn with the key signature's own glyph is that sign, whatever
    // width the file claims for it.
    //
    // The width is there to throw out a rest that happened to line up with a
    // notehead — a rest is about two spaces wide and a sign about one — and
    // the file's widths are not always the mark's. Finale sets a line of
    // music as runs of text and the width that comes back is the run's
    // share, not the glyph's: on one chart the three flats of the key
    // signature came back as 1.01, 1.01 and 0.85 spaces, and the one flat in
    // the music as 1.49. It was thrown out for being a rest, so the note
    // under it kept its flat and sounded a semitone wrong in the new key.
    const known = read.accidentalCode === g.code;
    const wide = g.w / staff.space;
    const shape = pixels ? signShape(pixels, g, staff, note.x - staff.space * 0.08) : null;
    /**
     * And the shape gets a say before the width throws it out.
     *
     * A cap set a hair above what one chart reported is a cap that drops
     * the same mark somewhere else, because the same file does not report
     * the same widths everywhere: one device found three signs on a page
     * where this found four, and the one it lost was the flat — reported
     * at 1.48 spaces against a cap of 1.45 — so a D flat stayed a flat
     * through a move that should have made it a natural. The same page
     * read here, on the same build, found it. Four rounds of looking at
     * photographs could not tell us that; the device saying what it found
     * could. "앱 완전히 닫았다 열었는데도 똑같애."
     *
     * What the cap is for is a rest that happens to line up with a
     * notehead, and a rest has no upright: one is a flat, two are a sharp
     * or a natural, and anything else still has to answer to the cap.
     */
    const upright = shape && shape.uprights >= 1 && shape.uprights <= 2;
    if (!known && !upright && wide > 1.45) { drop(g, `wide${wide.toFixed(2)}`); continue; }
    // Which of the three it is, read off its shape.
    //
    // Width was asked first and it answered for the flats as well. A flat
    // is wider than a natural — four fifths of a space against two thirds —
    // so in a sharp key, where the key signature is no help because its
    // glyphs are sharps, every flat in the music was read as a sharp. Down
    // a semitone from G that is most of the page: a chart in G going to G
    // flat has a flat beside half the notes that carry a sign at all, and
    // each one was moved as though it said the opposite.
    //
    // What tells a flat from the other two is its shape, not its size. A
    // sharp is two uprights crossed by two bars, a natural is two uprights
    // joined by two bars, and a flat is one upright with a bowl hung off
    // it. Counting the tall columns of ink says which, in any font and any
    // key; width then separates the sharp from the natural, which it does
    // well once the flat is out of the way.
    let sign;
    //
    // Two readings of the shape rather than one, because a font this has
    // never seen may draw any of them a little differently and a flat read
    // as a sharp is a note moved the wrong way. Both are things only a flat
    // does; a sharp and a natural are symmetrical about the line they sit
    // on and built on two uprights apiece.
    if (known) sign = read.signature.kind === "sharp" ? 1 : -1;
    else if (!shape) sign = wide > 0.72 && wide < 0.95 ? -1 : wide > 0.78 ? 1 : 0;
    else {
      sign = shape.uprights === 1 || mostlyAbove(pixels, g, staff) ? -1
        : shape.uprights === 2 ? (shape.offset > 0.12 ? 0 : 1)
        : wide > 0.78 ? 1 : 0;
    }
    out.push({ ...g, note, sign,
      inkL: shape?.inkL ?? g.x, inkW: shape?.inkW ?? g.w });
  }
  return out;
}

/**
 * The shape of one of the three signs: how many uprights, and whether they
 * are level with each other.
 *
 * Width is no use for telling them apart. Across two fonts a natural
 * measures two thirds of a space and four fifths of one, a flat four fifths,
 * and a sharp one and a tenth — so any threshold that separates a natural
 * from a sharp in one font reads the other font's naturals as sharps, which
 * is a note moved a semitone too far.
 *
 * The shapes do not move:
 *
 *   a flat    one upright, with a bowl hung off the bottom of it.
 *   a sharp   two uprights crossed by two bars, level with each other —
 *             the glyph reads the same turned upside down.
 *   a natural two uprights joined by two bars, the left one high and the
 *             right one low, offset by about a fifth of the glyph.
 *
 * Measured: a fifth (0.18 to 0.23 of the box) for every natural in three
 * fonts, against a twenty-fifth (0.04) for a sharp.
 */
export function signShape(p, g, staff, limit = Infinity) {
  const { data, width, height, scale } = p;
  const ink = (x, y) => x >= 0 && y >= 0 && x < width && y < height && data[((y | 0) * width + (x | 0)) * 4] < 128;
  const x0 = Math.round(g.x * scale);
  // Never past the notehead it belongs to. A sign is always left of its
  // note, and on a page where the two touch there is no blank column to
  // stop at — the ink runs straight on into the head and the sign measures
  // half as wide again as it is.
  const x1 = Math.round(Math.min(g.x + Math.min(g.w, staff.space * 1.3), limit) * scale);
  const yTop = Math.round((g.ty - staff.space * 1.7) * scale);
  const yBot = Math.round((g.ty + staff.space * 1.2) * scale);
  const tall = Math.round(staff.space * 0.95 * scale);
  // The tallest unbroken run of ink in each column, and where it sits.
  const cols = [];
  for (let x = x0; x <= x1; x++) {
    let best = 0, run = 0, from = -1, lo = -1, hi = -1;
    for (let y = yTop; y <= yBot; y++) {
      if (!ink(x, y)) { run = 0; continue; }
      if (run === 0) from = y;
      run++;
      if (run > best) { best = run; lo = from; hi = y; }
    }
    cols.push(best >= tall ? { lo, hi } : null);
  }
  const groups = [];
  for (let i = 0; i < cols.length; i++) {
    if (!cols[i]) continue;
    let lo = cols[i].lo, hi = cols[i].hi;
    while (i < cols.length && cols[i]) {
      lo = Math.min(lo, cols[i].lo);
      hi = Math.max(hi, cols[i].hi);
      i++;
    }
    groups.push((lo + hi) / 2);
  }
  const box = Math.max(1, yBot - yTop);
  // And where its ink actually is: the first unbroken group of columns from
  // the left of the box. The width a file gives a glyph is the width of its
  // place in a run of text, which on some engravers' output is nearly twice
  // the mark — and a new sign set from that width lands on top of the note
  // it belongs to.
  let left = -1, right = -1;
  for (let x = x0; x <= x1; x++) {
    let any = false;
    for (let y = yTop; y <= yBot && !any; y++) if (ink(x, y)) any = true;
    if (any) { if (left < 0) left = x; right = x; }
    else if (left >= 0 && x > right + 1) break;
  }
  return {
    uprights: groups.length,
    // How far the right upright hangs below the left, as a fraction of the
    // glyph. Only a natural does this.
    offset: groups.length === 2 ? (groups[1] - groups[0]) / box : 0,
    inkL: left < 0 ? null : left / scale,
    inkW: left < 0 ? null : (right - left + 1) / scale,
  };
}

/** Is a mark's ink nearly all above the line it sits on? Only a flat's is. */
function mostlyAbove(p, g, staff) {
  const { data, width, height, scale } = p;
  const ink = (x, y) => x >= 0 && y >= 0 && x < width && y < height && data[((y | 0) * width + (x | 0)) * 4] < 128;
  let up = 0, down = 0;
  const x0 = Math.round((g.x - staff.space * 0.1) * scale);
  const x1 = Math.round((g.x + g.w + staff.space * 0.1) * scale);
  const y = g.ty * scale, reach = staff.space * 1.5 * scale;
  for (let x = x0; x <= x1; x++) {
    for (let k = 1; k <= reach; k++) {
      if (ink(x, y - k)) up++;
      if (ink(x, y + k)) down++;
    }
  }
  return up > down * 2.2;
}

/**
 * The stem a column of notes shares: which side it is on and what is on its end.
 *
 * Read off the page rather than worked out, because the page is the only
 * thing that knows. A stem's direction is not free — it follows the note
 * furthest from the middle line — so a note that crosses that line in the
 * move needs its stem on the other side, and a stem left pointing the old way
 * is the first thing a player notices.
 *
 * A beam or a flag on the end puts the stem out of reach: both are drawn from
 * where the stem ends, and redrawing them needs to know what the group is,
 * which is a rhythm, which is not on offer. Those are reported and left.
 */
export function readStems(data, w, h, scale, staff, notes) {
  const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[((y | 0) * w + (x | 0)) * 4] < 128;
  const columns = [];
  for (const n of [...notes].sort((a, b) => a.x - b.x)) {
    const last = columns[columns.length - 1];
    if (last && Math.abs(n.x - last[0].x) < staff.space * 0.35) last.push(n);
    else columns.push([n]);
  }
  const sp = staff.space * scale;

  const out = [];
  for (const col of columns) {
    const top = col.reduce((a, n) => (n.ty < a.ty ? n : a));
    const foot = col.reduce((a, n) => (n.ty > a.ty ? n : a));

    // Where the notehead sits, measured a quarter of a space off its middle.
    // On its middle is where the stave line is, and a scan along a stave line
    // finds one run of ink a page wide.
    const seed = Math.round((top.x + top.w * 0.35) * scale);
    const cap = Math.round(staff.space * 2.5 * scale);
    let row = Math.round((top.ty - staff.space * 0.24) * scale);
    if (!ink(seed, row)) row = Math.round((top.ty + staff.space * 0.24) * scale);
    if (!ink(seed, row)) { out.push({ col, side: null, why: "no ink at the notehead" }); continue; }
    let left = seed, right = seed;
    while (seed - left < cap && ink(left - 1, row)) left--;
    while (right - seed < cap && ink(right + 1, row)) right++;
    if (right - left >= cap) { out.push({ col, side: null, why: "the run never ended" }); continue; }
    const middle = (left + right) / 2;
    const reach = ((right - left) / 2) * 1.06;

    // Which side the stem is on, by how much ink stands beside the column
    // rather than by following an edge. A notehead is an oblique ellipse and
    // its stem stands at the widest point, so a quarter of a space off that
    // point there is paper between the two: a scan that stops at the first
    // gap stops at the ellipse and reports a note with no stem. On one chart
    // that was 138 notes out of 143.
    const tally = (x0, x1, y0, y1) => {
      let n = 0, best = 0, at = x0;
      for (let x = Math.round(x0); x <= Math.round(x1); x++) {
        let col = 0;
        for (let y = Math.round(y0); y <= Math.round(y1); y++) if (ink(x, y)) { col++; n++; }
        if (col > best) { best = col; at = x; }
      }
      return { n, best, at };
    };
    const above = tally(middle, middle + reach + sp * 0.3, top.ty * scale - sp * 2.8, top.ty * scale - sp * 1.1);
    const below = tally(middle - reach - sp * 0.3, middle, foot.ty * scale + sp * 1.1, foot.ty * scale + sp * 2.8);
    const need = sp * 1.2;
    if (Math.max(above.best, below.best) < need) { out.push({ col, side: null, why: "no stem beside the note" }); continue; }
    const side = above.best >= below.best ? "up" : "down";
    const stemX = side === "up" ? above.at : below.at;

    // Follow it to its end from inside the notehead, where it certainly is.
    const step = side === "up" ? -1 : 1;
    let y = Math.round((side === "up" ? foot.ty : top.ty) * scale);
    const far = y + step * sp * 5;
    while (y !== far && ink(stemX, y + step)) y += step;
    const tipY = y;
    const length = Math.abs(tipY - Math.round((side === "up" ? foot.ty : top.ty) * scale));

    // A beam or a flag is ink lying sideways at the end of the stem — but so
    // is a stave line, and a stem is a whole number of half-spaces long, so
    // its end lands on one about half the time.
    //
    // Width cannot tell them apart. This asked how far the ink spread either
    // side of the stem: a line spreads the width of the page, and so does a
    // beam over four semiquavers. Thickness can. A stave line is drawn at a
    // fraction of a space and a beam at about half of one, which is why a
    // beam reads as black and a line as grey at any size. So the ink beside
    // the stem is measured the short way, at two distances out on each side,
    // and anything thicker than a line is a beam.
    //
    // It matters because of what is done with the answer: a stem is only
    // turned if it is free, and a semiquaver whose stem is turned is left
    // standing on its own above the stave with its beam still lying under
    // it. The reading before this one called every semiquaver on the page
    // free, because it took the narrowest of three readings and the gap
    // between two beams is as narrow as the stem.
    const fatAt = (x, y) => {
      if (!ink(x, y)) return 0;
      let t = y, b2 = y;
      while (ink(x, t - 1)) t--;
      while (ink(x, b2 + 1)) b2++;
      return b2 - t + 1;
    };
    const lineThick = staff.weight * scale;
    let spread = 0;
    for (const dx of [-sp * 1.1, -sp * 0.6, sp * 0.6, sp * 1.1]) {
      for (let k = 0; k <= Math.round(sp * 0.6); k++) {
        spread = Math.max(spread, fatAt(Math.round(stemX + dx), tipY - step * k));
      }
    }
    const beamed = spread > lineThick + 1.5;

    let thick = 1;
    const mid = tipY - step * length / 2;
    while (thick < sp * 0.4 && ink(stemX + (side === "up" ? -thick : thick), mid)) thick++;

    out.push({ col, side, beamed, stemX, tipY, length, thick,
      noteLeft: (middle - reach) / scale, noteRight: (middle + reach) / scale });
  }
  return out;
}

/** Which way a column's stem should point, by the note furthest from the middle. */
/**
 * The stems on a stave, found without being told where the notes are.
 *
 * The stem reader works from the noteheads, which is right on a page
 * the file describes, where every head is known. On a photograph the
 * heads are found rather than given, and a page that gives up a quarter
 * of them gives up a quarter of its stems with them — and then the
 * beams, because a beam that loses a stem in the middle is read as two
 * beams or as none.
 *
 * A beam does not need the heads. It needs the stems, and a stem is
 * plain enough on its own: a run of ink down a single column, two
 * spaces long or more, narrow wherever it is not crossing something.
 * The qualification matters — a stem crosses stave lines, and at a
 * stave line the ink beside it runs the width of the page — so
 * narrowness is asked at several heights and most of them must agree.
 */
export function findStems(data, w, h, scale, staff) {
  const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h
    && data[((y | 0) * w + (x | 0)) * 4] < 128;
  const sp = staff.space * scale;
  // As wide as a third of a space, or as the page's own ink if that is
  // fatter: a photograph whose lines are half a space thick has notes
  // to match, and nothing on it is as thin as a third of a space.
  const narrow = Math.max(3,
    Math.round(Math.max(sp * 0.35, (staff.weight ?? 1) * scale * 0.95)));
  const lineAt = (staff.lines ?? []).map((l) => Math.round((l.y ?? l) * scale));
  const onLine = (y) => lineAt.some((ly) =>
    Math.abs(y - ly) <= Math.max(2, (staff.weight ?? 1) * scale * 0.75));
  const top = Math.max(0, Math.round((staff.top - staff.space * 5) * scale));
  const foot = Math.min(h - 1, Math.round((staff.bottom + staff.space * 5) * scale));
  const x0 = Math.max(0, Math.round(staff.x0 * scale));
  const x1 = Math.min(w - 1, Math.round(staff.x1 * scale));

  const runs = [];
  for (let x = x0; x <= x1; x++) {
    let y = top;
    while (y <= foot) {
      if (!ink(x, y)) { y++; continue; }
      let z = y;
      while (z + 1 <= foot && ink(x, z + 1)) z++;
      const tall = z - y + 1;
      if (tall >= sp * 1.8 && tall <= sp * 7) {
        let thin = 0, asked = 0;
        for (let k = 1; k <= 7; k++) {
          const at = Math.round(y + (tall * k) / 8);
          // Not where a stave line crosses. On a bold photograph the
          // lines are half a space thick, and a sounding taken on one
          // measures the width of the page: of twelve hundred tall runs
          // on such a page, thirty-five were called narrow and the rest
          // were thrown out for being as wide as the paper.
          if (onLine(at)) continue;
          asked++;
          let l = x; while (l > x0 && ink(l - 1, at)) l--;
          let r = x; while (r < x1 && ink(r + 1, at)) r++;
          if (r - l + 1 <= narrow) thin++;
        }
        // Three of the seven, not four. A stem with two hooks on it is
        // only bare for the part below them, and a semiquaver drawn
        // with its flags reaching two spaces down a four-space stem was
        // not being found at all. Where the lines have eaten some of
        // the soundings, three of what is left.
        if (thin >= Math.min(3, Math.max(1, Math.round(asked * 0.45)))
          && thin >= asked * 0.4) runs.push({ x, y, z });
      }
      y = z + 1;
    }
  }

  // One stem is several neighbouring columns saying the same thing.
  // Joined to whichever group it continues, not to whichever was made
  // last. A column of a dense page holds several tall runs at once, and
  // comparing only against the newest group broke every thick stem into
  // a row of one-pixel stems: on a bold photograph a stem half a space
  // wide came out as fifteen separate stems, each too thin to have
  // anything beside it.
  const groups = [];
  let open = [];
  let atX = -2;
  for (const r of runs) {
    if (r.x !== atX) {
      open = open.filter((g) => r.x - g.x1 <= 1);
      atX = r.x;
    }
    const fits = open.find((g) => r.x - g.x1 <= 1 && r.y < g.z + sp && r.z > g.y - sp);
    if (fits) {
      fits.x1 = r.x; fits.cols.push(r);
      fits.y = Math.min(fits.y, r.y); fits.z = Math.max(fits.z, r.z);
    } else {
      const made = { x0: r.x, x1: r.x, y: r.y, z: r.z, cols: [r] };
      groups.push(made); open.push(made);
    }
  }

  const out = [];
  for (const q of groups) {
    if (q.x1 - q.x0 + 1 > narrow) continue;
    const ys = q.cols.map((r) => r.y).sort((a, b) => a - b);
    const zs = q.cols.map((r) => r.z).sort((a, b) => a - b);
    const y = ys[ys.length >> 1], z = zs[zs.length >> 1];
    const stemX = Math.round((q.x0 + q.x1) / 2);

    // Which end the beam is on, by the same measure the stem reader
    // uses: a stave line is drawn at a fraction of a space and a beam
    // at about half of one, so the ink beside the end is measured the
    // short way and anything thicker than a line is a beam.
    const fatAt = (x, at) => {
      if (!ink(x, at)) return 0;
      let a = at, b = at;
      while (ink(x, a - 1)) a--;
      while (ink(x, b + 1)) b++;
      return b - a + 1;
    };
    // Measured beyond a notehead's reach. The stem reader can sample
    // close in because it is told which end the note is on and only
    // asks about the other; this one is asking both ends, and half a
    // space from the stem at the note's end is the note. A chord of
    // three then reads as a beam — and on a page of piano chords, every
    // one of them did, which put the tip at the wrong end and lost the
    // beam that was really there. A notehead is a space and a quarter
    // wide and sits against the stem; a beam goes on to the next stem.
    const spreadAt = (end, into) => {
      let most = 0;
      for (const dx of [-sp * 1.7, -sp * 1.25, sp * 1.25, sp * 1.7]) {
        for (let k = 0; k <= Math.round(sp * 0.6); k++) {
          most = Math.max(most, fatAt(Math.round(stemX + dx), end + k * into));
        }
      }
      return most;
    };
    const line = staff.weight * scale + 1.5;
    const atTop = spreadAt(y, 1) > line, atFoot = spreadAt(z, -1) > line;
    const beamed = atTop || atFoot;
    // Which end, when both answer, is not decided here. On a piano
    // score it is close to a coin toss — a down-stem's upper end stands
    // among the chords of the part above and reads as thick as any beam
    // — and deciding it wrongly made ninety-six neighbouring stems
    // disagree about which end their shared beam was on. The beam
    // finder is given both ends and lets the beam itself say.
    const side = !beamed ? null : atTop && !atFoot ? "up" : !atTop ? "down"
      : spreadAt(y, 1) >= spreadAt(z, -1) ? "up" : "down";
    out.push({
      col: [], side, beamed, up: atTop, down: atFoot,
      tipY: side === "down" ? z : y,
      // How wide the stem itself came out. On a bold photograph it is
      // half a space, and anything looking for what stands beside the
      // stem has to start beyond that and not guess.
      stemX, wide: q.x1 - q.x0 + 1, y, z, length: z - y + 1,
    });
  }
  return out;
}

/**
 * Which notes a beam holds together, and how many beams hold them.
 *
 * The stem reader already answers the only hard question a photograph
 * asks about a beam — is there one at the end of this stem — by
 * measuring the ink beside the stem's tip the short way: a stave line
 * is drawn at a fraction of a space and a beam at about half of one.
 * What it does not say is which stems share a beam, where that beam
 * begins and ends, or whether it is one beam or two. None of that can
 * be had from a stem on its own, and all of it is needed to draw the
 * beam again somewhere else.
 *
 * Shape alone does not find a beam. Asked for ink that is wider than a
 * notehead and thicker than a stave line, the user's piano score
 * answers with every beam on it and also with its chord stacks, its
 * mf, its mp and the serifs of its title: a stack of three noteheads a
 * third apart is wide and thick, and so is a bold italic letter.
 *
 * What a beam is, and those things are not, is a bar lying across the
 * ends of two stems. So the stems are asked first, and a beam is only
 * a beam if the ink runs all the way from one stem's tip to the next
 * one's along the line between them. The count is then read straight
 * off the page: a vertical cut between two stems crosses one run of
 * ink for a quaver and two for a semiquaver, with paper in between.
 */
export function findBeams(data, w, h, scale, staff, stems, front = null) {
  const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h
    && data[((y | 0) * w + (x | 0)) * 4] < 128;
  const sp = staff.space * scale;
  /**
   * Every end of every stem that has a beam's worth of ink beside it.
   *
   * A stem found without its notehead cannot say which of its ends the
   * note is on, and guessing is worse than not guessing: a down-stem's
   * upper end stands among the chords of the part above and measures as
   * thick as any beam. So both ends are offered, each as its own
   * candidate, and a beam is whichever set of them lines up. A stem
   * can only be in one beam, so the longer run wins the stem.
   */
  const ends = [];
  for (const t of stems) {
    if (!t.beamed || !Number.isFinite(t.stemX)) continue;
    // Nothing in front of the music: a clef and a key signature are
    // neither stems nor beams, whatever they measure like.
    //
    // And when nobody says where the music starts, the same ruler the
    // notehead finder uses: no stave anywhere starts its music within
    // three and a half spaces of its own left edge, because the clef
    // and whatever follows it are in the way. Without it a treble clef
    // on the photographed menuet came back as two beams three bars
    // thick — its bowl and its tail read as stems and joined.
    const bar = front !== null ? front * scale : staff.x0 * scale + sp * 3.5;
    if (t.stemX < bar) continue;
    if (t.up === undefined) {
      if (t.side && Number.isFinite(t.tipY)) {
        ends.push({ t, tip: t.tipY, into: t.side === "up" ? 1 : -1, side: t.side });
      }
      continue;
    }
    if (t.up) ends.push({ t, tip: t.y, into: 1, side: "up" });
    if (t.down) ends.push({ t, tip: t.z, into: -1, side: "down" });
  }

  /** Does the beam run from one tip to the next? */
  const slack = Math.max(3, Math.round(sp * 0.35));
  const joined = (p, q) => {
    const a = { stemX: p.t.stemX, tipY: p.tip }, b = { stemX: q.t.stemX, tipY: q.tip };
    const span = b.stemX - a.stemX;
    if (span < sp * 0.4 || span > sp * 6) return false;
    // A beam leans, but not much: an engraver holds it to about a space
    // in three. Two stems whose ends are four spaces apart over a span
    // of two are not sharing a beam — they are a stem read from the
    // wrong end and its neighbour, and joining them drew a beam
    // diagonally across the stave. A space in two was tried and let
    // those back in; at a space in three the page loses three stems out
    // of a hundred and forty and no beams at all.
    if (Math.abs(b.tipY - a.tipY) > span * 0.35) return false;
    // Inward from the tip, because the tip is the beam's outer edge: a
    // stem that ends on a beam ends at the top of it going up, and at
    // the bottom of it going down.
    let hit = 0, tried = 0, thick = 0;
    for (let x = Math.round(a.stemX + 1); x < Math.round(b.stemX); x++) {
      const at = a.tipY + ((b.tipY - a.tipY) * (x - a.stemX)) / span;
      tried++;
      // At the line between the tips, not merely somewhere near it. A
      // piano score is dense enough that a window a space deep finds
      // ink almost everywhere, and asked that loosely the page joined
      // notes that share nothing.
      //
      // Thickness was tried here and does not work on a photograph:
      // where a beam touches the notehead under it, or the beam below
      // it, the run at that column is the whole stack and no single
      // measurement tells a beam from what it is resting on. What does
      // hold is above — a beam is a straight bar of limited slope — so
      // the line is asked only to be there.
      // The deepest ink in the window, not the first.
      //
      // Taking the first was wrong in a way that only a dense page
      // shows: the window is a third of a space either side of the
      // line, a stave line is often inside it, and a stave line is
      // thin. So column after column reported thin ink with the beam
      // sitting two pixels further down, and a bar of four quavers came
      // back as two beams of two — the pairs whose line happened to
      // miss the stave line joined, and the pair whose line crossed one
      // did not. Four of the eight joins in one bar of the photographed
      // boogie failed that way, every one of them with the ink there
      // from end to end.
      let deepest = 0;
      for (let k = -slack; k <= slack; k++) {
        const y = Math.round(at + k);
        if (!ink(x, y)) continue;
        let a2 = y, b2 = y;
        while (ink(x, a2 - 1)) a2--;
        while (ink(x, b2 + 1)) b2++;
        if (b2 - a2 + 1 > deepest) deepest = b2 - a2 + 1;
        k = b2 - Math.round(at);   // on past this run, not through it
      }
      if (deepest) hit++;
      if (deepest >= sp * 0.28) thick++;
    }
    // Ink all the way, and beam-thick for at least half of it. The
    // first half alone passes any join whose line happens to run along
    // a stave line, which is how a beam came to be drawn slanting
    // across a bar of the bass. Asking every column to be beam-thick
    // does not work — where a beam touches the notehead under it the
    // run is the whole stack, and where it is faint there is nothing —
    // but half of them is enough to tell a beam from a stave line.
    return tried > 0 && hit > tried * 0.85 && thick > tried * 0.5;
  };

  /** One run of ink for a quaver, two for a semiquaver, paper between. */
  const countAt = (e, x, at) => {
    const into = e.into;
    let bars = 0, run = 0;
    for (let k = -2; k <= sp * 2.6; k++) {
      if (ink(x, Math.round(at + k * into))) { run++; continue; }
      if (run > Math.max(2, staff.weight * scale + 1)) bars++;
      run = 0;
    }
    if (run > Math.max(2, staff.weight * scale + 1)) bars++;
    return bars;
  };

  const runs = [];
  for (const side of ["up", "down"]) {
    const mine = ends.filter((e) => e.side === side).sort((a, b) => a.t.stemX - b.t.stemX);
    for (let i = 0; i < mine.length;) {
      const group = [mine[i]];
      let j = i;
      while (j + 1 < mine.length && joined(mine[j], mine[j + 1])) group.push(mine[++j]);
      i = j + 1;
      if (group.length >= 2) runs.push(group);
    }
  }
  // The longer run first, so a stem that could belong to two beams goes
  // to the one with more to say for it.
  runs.sort((a, b) => b.length - a.length);

  const out = [];
  const taken = new Set();
  for (const group of runs) {
    if (group.some((e) => taken.has(e.t))) continue;
    for (const e of group) taken.add(e.t);
    const a = group[0], z = group[group.length - 1];
    // Counted between the first two stems rather than at either of them,
    // where the stem's own ink joins the beam's and no paper is left to
    // tell one bar from the next.
    const half = Math.round((group[0].t.stemX + group[1].t.stemX) / 2);
    const run = z.t.stemX - a.t.stemX || 1;
    const at = a.tip + ((z.tip - a.tip) * (half - a.t.stemX)) / run;
    out.push({
      side: a.side,
      x0: a.t.stemX / scale, y0: a.tip / scale,
      x1: z.t.stemX / scale, y1: z.tip / scale,
      count: Math.max(1, countAt(a, half, at)),
      stems: group.map((e) => e.t),
    });
  }
  return out;
}

/**
 * The flags: a hook on one stem, where a beam is a bar across two.
 *
 * What a flag and a beam have in common is that both are ink standing
 * beside the end of a stem, which is why the stem reader calls a
 * flagged quaver beamed. What separates them is shape and company. A
 * beam is wide and thin and goes on to the next stem; a flag is narrow
 * and tall and goes nowhere — a space or so across, a space and a half
 * down for a quaver, and half as much again for each further hook.
 *
 * And it is always on the right of the stem, whichever way the stem
 * points. That settles the end, which is the thing a stem found without
 * its notehead cannot say for itself: going up, the note is at the
 * bottom and on the left, so the right-hand side of the top is the only
 * place a flag can be; going down the note is at the top and on the
 * right, which is the one case where both ends have something on the
 * right of them — and there the note is wide and short where the flag
 * is narrow and tall.
 *
 * Only stems no beam has taken are asked. A beamed note has no flag.
 */
export function findFlags(data, w, h, scale, staff, stems, beams = [], words = [],
  front = null) {
  const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h
    && data[((y | 0) * w + (x | 0)) * 4] < 128;
  const sp = staff.space * scale;
  const held = new Set();
  for (const bm of beams) for (const t of bm.stems ?? []) held.add(t);

  const lineAt = (staff.lines ?? []).map((l) => Math.round((l.y ?? l) * scale));
  const lineThick = Math.max(2, Math.round(staff.weight * scale)) + 2;
  const onLine = (y) => lineAt.some((ly) => Math.abs(y - ly) <= lineThick);

  /**
   * What stands on the right of this end of the stem — the one mark
   * that hangs there, not every mark the neighbourhood contains.
   *
   * Measured as one joined piece, grown from the ink touching the stem
   * at the tip. Asked as a box instead, a column a space out gets the
   * next note's ink three spaces down the page and calls it part of the
   * hook, which made every quaver on a piano score read as a
   * demisemiquaver.
   */
  const hookAt = (stemX, end, into, stemWide = 0) => {
    // Clear of the stem itself. Started on it, the piece grown here is
    // the stem: it runs the whole depth of the box and every quaver
    // reads as a demisemiquaver. How far clear is the stem's own
    // measured width where there is one — a third of a space is not
    // clear of a stem half a space thick, and on such a page no quaver
    // on it was read at all.
    const x0 = Math.round(stemX + Math.max(3, stemWide / 2 + 2, sp * 0.32));
    // A hook is about a space across. The box is cut to that and no
    // wider: on a photograph the top of a hook blurs into the beam of
    // the notes after it, and a box a space and a half wide lets the
    // piece walk into it and come back as wide as a notehead.
    const x1 = Math.round(x0 + sp * 1.15);
    const deep = Math.round(sp * 3);
    const bw = x1 - x0 + 1;
    const seen = new Uint8Array(bw * (deep + 1));
    // How far this pixel was reached by walking along a stave line.
    const ran = new Uint8Array(bw * (deep + 1));
    // Enough to cross a line at a slant, not enough to walk to the next
    // note along one. A hook crossing a line three pixels thick needs
    // three sideways; at seven it reached the beam of the notes after
    // it and the piece came out as wide as the box.
    const sideways = Math.max(2, Math.round(sp * 0.22));
    const at = (x, k) => (k * bw) + (x - x0);
    // The seed: ink against the stem, anywhere in the first space and a
    // bit, and never on a stave line.
    //
    // Both halves of that were learnt from one quaver. A printed hook
    // does not start at the very tip — it hangs from a little below it,
    // here six tenths of a space down — so a seed of four tenths found
    // nothing of the hook. And the tip itself was sitting on a stave
    // line, so what the seed did find was the line: the piece grown
    // from it was half a space deep and a space and a third wide, which
    // is a notehead's shape, and the quaver was read as having no hook.
    const stack = [];
    for (let x = x0; x <= Math.min(x1, x0 + 2); x++) {
      for (let k = 0; k <= Math.round(sp * 1.2); k++) {
        const y = Math.round(end + k * into);
        if (onLine(y) || !ink(x, y)) continue;
        stack.push([x, k]); seen[at(x, k)] = 1;
      }
    }
    let far = 0, wide = 0, filled = 0;
    while (stack.length) {
      const [x, k] = stack.pop();
      filled++;
      // Measured off the lines only. What the piece is doing where it
      // lies inside a stave line says nothing about its shape, and the
      // line is four pixels of the sixteen in a space.
      if (!onLine(Math.round(end + k * into))) {
        if (k > far) far = k;
        if (x - stemX > wide) wide = x - stemX;
      }
      // Across a stave line, never along it. A hook that reaches past a
      // line touches ink that runs the width of the page, and a piece
      // grown through it spreads sideways to the edge of the box and is
      // thrown out for being as wide as it is tall — which is how a
      // semiquaver drawn with two hooks went unread while the quaver
      // beside it, whose hook stopped short of the line, did not.
      // On a stave line the piece may still step sideways, but only a
      // little: a hook crosses a line at a slant and needs a sideways
      // step to do it, and forbidding that outright stopped the flood
      // at the first line under the tip — on a page of quavers every
      // hook measured half a space deep and a space and a third wide,
      // which is a notehead's shape, not a hook's. Running *along* a
      // line is what has to be stopped, so the sideways steps taken on
      // one are counted and the piece may not live there.
      const along = onLine(Math.round(end + k * into));
      for (const [dx, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (along && dk === 0 && ran[at(x, k)] >= sideways) continue;
        const nx = x + dx, nk = k + dk;
        if (nx < x0 || nx > x1 || nk < 0 || nk > deep) continue;
        if (seen[at(nx, nk)]) continue;
        seen[at(nx, nk)] = 1;
        if (!ink(nx, Math.round(end + nk * into))) continue;
        ran[at(nx, nk)] = along && dk === 0 ? ran[at(x, k)] + 1 : 0;
        stack.push([nx, nk]);
      }
    }
    // And how many hooks, counted where they are separate: a space out
    // from the stem, a semiquaver's two curls have paper between them.
    // How many curls, counted where they are separate — at more than
    // one distance out, because where two curls part company depends on
    // how the hooks are drawn, and with paper between them rather than
    // merely a gap, because a photographed hook is speckled and a
    // single-pixel gap is not a second hook.
    const longRun = Math.max(2, staff.weight * scale);
    const realGap = Math.max(2, Math.round(sp * 0.25));
    const seenBars = [];
    for (const f of [0.6, 0.8, 1.0]) {
      const cut = Math.round(stemX + sp * f);
      if (cut < x0 || cut > x1) continue;
      const runs = [];
      let run = 0;
      for (let k = 0; k <= deep + 1; k++) {
        const on = k <= deep && seen[at(cut, k)]
          && ink(cut, Math.round(end + k * into));
        if (on) { run++; continue; }
        if (run) runs.push([k - run, k - 1]);
        run = 0;
      }
      let n = 0, was = null;
      for (const [a2, b2] of runs) {
        if (was && a2 - was[1] - 1 < realGap) { was[1] = b2; continue; }
        if (was && was[1] - was[0] + 1 > longRun) n++;
        was = [a2, b2];
      }
      if (was && was[1] - was[0] + 1 > longRun) n++;
      seenBars.push(n);
    }
    // The middle answer of the three, not the largest. A hook is a
    // curve, and a curve can cross one vertical cut twice — on a
    // photograph that reads as two curls where there is one, and every
    // quaver on the page came back a semiquaver. Two curls are two at
    // most distances out; one that looks like two at a single distance
    // is one.
    seenBars.sort((a, b) => a - b);
    const bars = seenBars.length ? seenBars[seenBars.length >> 1] : 0;
    // And how much of it is pressed against the stem. A flag leaves the
    // stem as soon as it starts and comes back once; two noteheads
    // stacked beside a stem are against it the whole way. Without this
    // every chord in the bass of a piano score reads as a flag, because
    // a stack of two is narrow and tall in exactly the way a hook is.
    let touch = 0;
    const side = Math.round(stemX + Math.max(2, stemWide / 2 + 1, sp * 0.22));
    for (let k = 0; k <= deep; k++) {
      if (k > far) break;
      if (ink(side, Math.round(end + k * into))) touch++;
    }
    return { far, wide, ink: filled, bars, touch };
  };

  /**
   * And a letter is not a flag.
   *
   * A D has a straight stroke with a bowl hanging on its right, which
   * is a flag in every measurement taken here: narrow, tall, and on the
   * correct side. On a lead sheet with no quaver anywhere on it, the
   * four flags found were the four D chord symbols. So the lettering
   * the page has already been asked about is kept out, as it is for the
   * noteheads.
   */
  const lettered = (x, y) => words.some((t) =>
    x > (t.x - staff.space * 0.3) * scale && x < (t.x + t.w + staff.space * 0.3) * scale
    && y > (t.ty - staff.space * 0.3) * scale && y < (t.ty + t.h + staff.space * 0.3) * scale);

  const out = [];
  for (const t of stems) {
    if (!Number.isFinite(t.stemX)) continue;
    // Nothing in front of the music. A treble clef is a tall narrow
    // piece with its curl on the right, and a sharp is a short one; on
    // a page with no quaver anywhere on it those two were the flags.
    if (front !== null && t.stemX < front * scale) continue;
    if (lettered(t.stemX, (t.y + t.z) / 2)) continue;
    // And a full stem's length. A flat's upright and a natural's left
    // bar are two spaces and a half of ink standing on end with the
    // rest of the glyph hanging off their right — which is a stem with
    // a hook on it by every measurement taken here, and on a piano
    // score every flat and natural in the bass was read as a quaver.
    // A note whose stem carries a hook needs the room to draw it: its
    // stem runs three spaces and more, where no accidental does.
    if (t.length < sp * 2.8) continue;

    // And a sharp is two uprights side by side, close enough together
    // that no two notes ever are. Its right-hand one is three spaces of
    // ink with the bars of the glyph hanging off it, which passes the
    // length above — the sharp beside a beamed note was read as a
    // quaver. Two notes are never within a space of each other; the two
    // strokes of a sharp are two thirds of one apart.
    if (stems.some((o) => o !== t && Math.abs(o.stemX - t.stemX) < sp * 1.1
      && Math.min(o.z, t.z) - Math.max(o.y, t.y) > t.length * 0.5)) continue;
    // Both ends, always — not only the ones the stem reader called
    // thick. It decides that by measuring a space and a quarter to a
    // space and seven tenths out from the stem, which is past anything
    // a chord of three could reach and also past anything a hook does:
    // a hook is a space wide. So a flagged quaver reads as thick at its
    // notehead end and bare at its hook end, and asking only about the
    // thick ends meant the hook end was never looked at. Two thirds of
    // this page's hooks were invisible for that reason alone.
    const ends = [
      { tip: t.y, into: 1, side: "up" },
      { tip: t.z, into: -1, side: "down" },
    ];
    // Which end is the hook's: the one the notehead is not at.
    //
    // Measuring both ends and keeping whichever reads deeper is wrong,
    // and wrong in the one case that matters. A quaver's notehead sits
    // beside the far end of its stem among the rest of the bar's ink,
    // and on a photograph that end measures deeper than the hook does —
    // so the hook was being reported at the notehead, pointing the
    // wrong way. Where the stem points is not something to be inferred
    // from ink beside it when the page has already been asked where its
    // noteheads are.
    // Failing that, the end with a *thick* mark past it is the
    // notehead's.
    //
    // A stem is found as a vertical run, and that run stops where the
    // notehead starts rather than going through it — so the head sits
    // just outside one end and there is nothing at all outside the
    // other. Which end a hook is on is then not a thing to be measured
    // at all: it is the end the note is not at.
    //
    // Measuring both ends and keeping whichever reads deeper was the
    // first try and it is wrong in the case that matters. A quaver's
    // notehead sits among the rest of the bar's ink, and on a
    // photograph that end measures deeper than the hook does, so the
    // hook was reported at the notehead, pointing the wrong way.
    {
      /**
       * How thick the ink just past this end is.
       *
       * A notehead is a blob a space and a quarter across and four
       * fifths of one down, and the run a stem is found as stops where
       * it starts — so the head sits just outside one end of the stem.
       * What sits outside the other end is a beam, which is a quarter
       * of a space thick, or nothing at all. Thickness tells them
       * apart where presence does not: asked only whether there is
       * *something* past the end, both ends of a beamed quaver answer
       * yes and the test decides nothing.
       */
      const pastEnd = (tip, into) => {
        let most = 0;
        for (let dx = -Math.round(sp * 1.2); dx <= sp * 1.2; dx++) {
          const x = Math.round(t.stemX + dx);
          for (let k = Math.max(2, Math.round(sp * 0.2)); k <= sp * 1.1; k++) {
            const y = Math.round(tip - k * into);
            if (!ink(x, y)) continue;
            let a2 = y; while (ink(x, a2 - 1)) a2--;
            let b2 = y; while (ink(x, b2 + 1)) b2++;
            if (b2 - a2 + 1 > most) most = b2 - a2 + 1;
            break;
          }
        }
        return most;
      };
      const headed = Math.round(sp * 0.55);
      const thick = ends.map((e) => pastEnd(e.tip, e.into));

      const free = ends.filter((e, i) => thick[i] < headed);
      if (free.length) { ends.length = 0; ends.push(...free); }
    }

    let best = null;
    for (const e of ends) {
      const q = hookAt(t.stemX, e.tip, e.into, t.wide ?? 0);
      // Tall, and not as wide as it is tall. A notehead is a space and
      // a quarter across and four fifths of one down; a flag is the
      // other way round.
      // Hangs at least a space, is taller than it is wide, and leaves
      // the stem. The last is what tells a hook from a chord: two
      // noteheads stacked beside a stem are narrow and tall in exactly
      // the way a hook is, and they are against the stem the whole way
      // where a hook is only against it where it starts.
      if (q.far < sp * 0.9) continue;
      if (q.far < q.wide * 1.1) continue;
      if (q.touch > q.far * 0.7) continue;
      // And enough ink to be a hook at all. A hook is a solid sweep,
      // something like a quarter of a square space of it; a ledger line
      // with the shoulder of a notehead on its end measures tall and
      // narrow and leaves a box drawn over bare paper.
      if (q.ink < sp * sp * 0.15) continue;
      if (!best || q.far > best.q.far) best = { e, q };
    }
    if (!best) continue;
    // Counted where the curls are separate if they can be, and from how
    // far the piece reaches if they have run together: a quaver's hook
    // reaches about a space and a half, and each one after it adds
    // about three quarters of that again.
    // Counted where the curls are separate, and one otherwise. How deep
    // the piece reaches does not say how many hooks made it: on one
    // engraving a single quaver hook hangs two and a half spaces, which
    // by depth alone is three of them. Only paper between curls is
    // evidence of a second curl.
    const hooks = Math.min(4, Math.max(1, best.q.bars));
    out.push({
      side: best.e.side, hooks,
      x: t.stemX / scale, y: best.e.tip / scale,
      reach: best.q.far / scale, stem: t,
    });
  }
  return out;
}

/**
 * The slurs and the ties: a curve over two notes.
 *
 * The third of the things a photograph is not read for, and the one
 * least like the other two. A beam is thick and a flag is a blob; a
 * slur is a hair. It is as thin as a stave line and that is the whole
 * difficulty — the page is full of thin ink that is not a slur: the
 * five lines themselves, the ledger lines, the rules under the words,
 * the two strokes of a hairpin.
 *
 * What no other thin mark on the page does is bend. A stave line is
 * straight for the width of the page, a ledger line is straight for a
 * space and a half, and a hairpin is two straight strokes. A slur
 * leaves its first note, rises (or falls, under the notes), and comes
 * back down to the second. So it is followed as a chain of thin runs,
 * one to a column, and then asked how far it departs from the straight
 * line between its ends. Straight enough and it was never a slur.
 *
 * Told this way a tie and a slur are the same mark, which for moving a
 * page they are: both are a curve from one note to another, and both
 * have to travel with them.
 */
export function findSlurs(data, w, h, scale, staff, words = [], front = null) {
  const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h
    && data[((y | 0) * w + (x | 0)) * 4] < 128;
  const sp = staff.space * scale;
  const thin = Math.max(2, Math.round((staff.weight ?? 1) * scale * 2));
  const x0 = Math.max(0, Math.round((front ?? staff.x0) * scale));
  const x1 = Math.min(w - 1, Math.round(staff.x1 * scale));
  // A slur sits over or under its notes, never far from them.
  const top = Math.max(0, Math.round(staff.top * scale - sp * 5));
  const bot = Math.min(h - 1, Math.round(staff.bottom * scale + sp * 5));

  const lineAt = (staff.lines ?? []).map((l) => Math.round((l.y ?? l) * scale));
  const onLine = (y) => lineAt.some((ly) =>
    Math.abs(y - ly) <= Math.max(2, (staff.weight ?? 1) * scale * 1.5));

  const lettered = (x, y) => words.some((t) =>
    x > t.x * scale && x < (t.x + t.w) * scale
    && y > t.ty * scale && y < (t.ty + t.h) * scale);

  /** The thin run a column holds at this height, if it holds one. */
  const runAt = (x, want, slack) => {
    for (let k = 0; k <= slack; k++) {
      for (const y of k ? [want - k, want + k] : [want]) {
        const at = Math.round(y);
        if (!ink(x, at)) continue;
        let a = at; while (a > top && ink(x, a - 1)) a--;
        let z = at; while (z < bot && ink(x, z + 1)) z++;
        if (z - a + 1 > thin) continue;
        // Never a stave line. They are as thin as a slur and they are
        // everywhere, so a curve that touches one is offered the line
        // as its next step, takes it, flattens out and follows it to
        // the end of the page: on a page with one slur and one tie,
        // every chain found was a line. A slur crossing a line covers
        // only a few columns of it, which the misses below bridge.
        if (onLine((a + z) / 2)) continue;
        return (a + z) / 2;
      }
    }
    return null;
  };

  const seen = new Set();
  const key = (x, y) => `${x},${Math.round(y)}`;
  const out = [];
  const slack = Math.max(2, Math.round(sp * 0.3));

  for (let x = x0; x < x1 - sp; x++) {
    for (let y = top; y <= bot; y++) {
      if (!ink(x, y) || ink(x, y - 1)) continue;
      let z = y; while (z < bot && ink(x, z + 1)) z++;
      const cy = (y + z) / 2;
      if (z - y + 1 > thin) { y = z; continue; }
      y = z;
      if (onLine(cy)) continue;
      if (seen.has(key(x, cy))) continue;

      // Follow it to the right, one column at a time, guessing where it
      // goes next from where it has been going.
      const path = [{ x, y: cy }];
      let at = cy, slope = 0, miss = 0;
      for (let nx = x + 1; nx <= x1 && miss < Math.max(4, sp * 2.5); nx++) {
        // Where the curve is inside a stave line it cannot be seen, so
        // it is coasted: the prediction carries on and the column is
        // not counted as a miss. Near its top a slur runs almost
        // level, and a shallow crossing hides it for twenty columns
        // and more — the slur over the notes came back in two pieces
        // with the part that grazed the line missing from both.
        const got = runAt(nx, at + slope, slack);
        // A column that shows nothing is coasted rather than given up
        // on: the prediction carries forward and the curve is picked up
        // where it reappears. Near its top a slur runs almost level,
        // and where it does that alongside a stave line it is inside
        // the line and cannot be seen for forty columns together — the
        // slur over the notes came back as two short pieces with the
        // middle of it missing from both.
        if (got === null) { miss++; at += slope; continue; }
        miss = 0;
        const back = path[Math.max(0, path.length - 5)];
        slope = path.length > 2 ? (got - back.y) / (nx - back.x) : 0;

        at = got;
        path.push({ x: nx, y: got });
      }
      for (const q of path) seen.add(key(q.x, q.y));
      if (path.length < sp * 1.2) continue;

      // And it is not one of the five lines. They are thin, they are
      // long, and on a photograph they bend: every one of them was
      // being read as a slur across four bars.
      let onLines = 0;
      for (const q of path) if (onLine(q.y)) onLines++;

      const a = path[0], b = path[path.length - 1];
      if (onLines > path.length * 0.6) continue;
      const span = b.x - a.x;
      if (span < sp * 1.2 || span > sp * 24) continue;
      // How far it departs from the straight line between its ends.
      let sag = 0;
      let over = 0, under = 0;
      for (const q of path) {
        const on = a.y + ((b.y - a.y) * (q.x - a.x)) / span;
        const d = q.y - on;
        if (d < -0.5) over++; else if (d > 0.5) under++;
        if (Math.abs(d) > Math.abs(sag)) sag = d;
      }
      // Arched, and arched one way. A stave line is straight, a ledger
      // line is straight and short, a hairpin is two straight strokes,
      // and a letter's stroke wanders both ways at once.
      if (Math.abs(sag) < Math.max(2, sp * 0.22)) continue;
      if (Math.abs(sag) > sp * 4) continue;
      // And arched for its length. A photographed page is never quite
      // flat, so its stave lines do depart from straight — by a space
      // and a quarter over a whole system, which passes a test that
      // only asks for a fixed amount of bend. A slur rises a good
      // fraction of its own width; a line that wanders does not.
      if (Math.abs(sag) < span * 0.07) continue;
      const one = sag < 0 ? over : under;
      if (one < (over + under) * 0.85) continue;
      // Most of its length seen, not all of it: the part of a curve
      // that lies inside a stave line is not there to be read.
      if (path.length < span * 0.55) continue;
      if (lettered(a.x, a.y) && lettered(b.x, b.y)) continue;

      out.push({
        x0: a.x / scale, y0: a.y / scale,
        x1: b.x / scale, y1: b.y / scale,
        sag: sag / scale, over: sag < 0,
        ty: (sag < 0 ? Math.min(a.y, b.y) + sag : Math.max(a.y, b.y) + sag) / scale,
      });
    }
  }
  return out;
}

export function stemWanted(col, shift = 0) {
  const far = col.reduce((a, n) =>
    Math.abs(n.degree + shift - 4) > Math.abs(a.degree + shift - 4) ? n : a);
  return far.degree + shift >= 4 ? "down" : "up";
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
/**
 * One notehead, half a space from where the rest of the music landed.
 *
 * A change of key moves every note by the same number of steps — that is the
 * whole principle the band move rests on. Respelling breaks it for one note
 * at a time: where B natural has to read as C, that head alone goes up a step
 * further than its neighbours.
 *
 * It is the band move again, the size of a notehead. The head is lifted with
 * the stave lines rubbed out of the copy, its place is whited and the lines
 * drawn back through it, and the copy goes down half a space higher with
 * multiply. The stem comes along for free: the piece of it inside the box
 * rises with the head, which is exactly what a stem does when its note moves,
 * and the only thing left to do is fill the gap where the rest of the stem
 * carries on the other way.
 *
 * A head in a chord is left alone. The column shares one stem and one set of
 * ledger lines, and moving a single head out of it is a different problem.
 */
/**
 * Rub out an old accidental, and nothing else.
 *
 * What it says is wrong in the new key, so it has to go whatever replaces
 * it — and what went was its box: a column two spaces wide and nearly four
 * tall, whited and the stave lines drawn back across it. Everything else
 * inside went with it. On a beamed group the beam passes a space above the
 * notehead, which is inside the box, so every sign in the music took a bite
 * out of the beam over it.
 *
 * A mark that runs out of the box is not the mark the box is for — the same
 * rule a pin is cut by. The lines are rubbed out of a copy first, so that
 * the sign is a piece of ink in its own right rather than part of the stave
 * it crosses; what is left inside is the sign and it goes, and the rows a
 * line runs along come back from the line's own pixels either side.
 */
function rubAccidental(ctx, scale, staff, a, thick) {
  const space = staff.space;
  const edge = space * 0.2;
  const bx = Math.round((a.x - edge) * scale);
  /**
   * And stopping short of the notehead it belongs to.
   *
   * What this rubs out is a mark that keeps to itself: ink that reaches the
   * edge of the box is something passing through — a stem, a beam, a slur —
   * and is left alone. A flat is wider than a sharp or a natural, and on a
   * close-set page the box drawn around one reached past its own notehead.
   * The flat was then one piece of ink with the head, the head's stem left
   * the box, and so the flat stayed: a D flat that should have come back a
   * natural came back a flat with a natural drawn over it. Measured on the
   * page: 182 pixels of ink in the box, none of them rubbed, where the
   * naturals beside it rubbed 212 of 212. "조옮김 하면 제자리가 되야지."
   */
  const edgeOf = a.x - edge + Math.min(a.w, space * 1.3) + edge * 2;
  const bw = Math.round(Math.min(edgeOf, a.note ? a.note.x - space * 0.06 : edgeOf) * scale) - bx;
  // Tall enough for a flat. Its stem is the tallest part of any of the
  // three signs and reached above a box cut at two spaces: the rest of it
  // came off and the top of the stem stayed, a grey tick in the air over
  // the natural drawn in its place.
  const by = Math.round((a.ty - space * 2.05) * scale);
  const bh = Math.round(space * 3.8 * scale);
  if (bw < 3 || bh < 3 || bx < 1 || by < 1
    || bx + bw + 1 > ctx.canvas.width || by + bh + 1 > ctx.canvas.height) return false;

  // The box and a one-pixel ring of the page around it, so that a mark can
  // be asked whether it carries on outside.
  const rw = bw + 2, rh = bh + 2;
  const ring = ctx.getImageData(bx - 1, by - 1, rw, rh);
  const marks = { data: new Uint8ClampedArray(ring.data) };
  const pad = Math.max(1, Math.round(thick * 0.6));
  const coreOf = (y) => {
    const top = Math.round(y * scale - thick / 2) - (by - 1);
    return { top, bot: top + thick - 1 };
  };
  const online = new Uint8Array(rh);
  for (const l of staff.lines) {
    const c = coreOf(l.y);
    for (let y = c.top - pad; y <= c.bot + pad; y++) if (y >= 0 && y < rh) online[y] = 1;
  }
  stripLines(marks, rw, rh, staff.lines.map((l) => coreOf(l.y)), pad);

  const dark = (x, y) => marks.data[(y * rw + x) * 4] < 250;
  const state = new Uint8Array(rw * rh);
  const doomed = new Uint8Array(rw * rh);
  for (let y = 1; y < rh - 1; y++) {
    for (let x = 1; x < rw - 1; x++) {
      if (state[y * rw + x] || !dark(x, y)) continue;
      const stack = [x, y], mine = [];
      state[y * rw + x] = 1;
      let out = false;
      while (stack.length) {
        const qy = stack.pop(), qx = stack.pop();
        mine.push(qy * rw + qx);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = qx + dx, ny = qy + dy;
            if (nx < 1 || ny < 1 || nx >= rw - 1 || ny >= rh - 1) {
              if (nx >= 0 && ny >= 0 && nx < rw && ny < rh && dark(nx, ny)) out = true;
              continue;
            }
            if (state[ny * rw + nx] || !dark(nx, ny)) continue;
            state[ny * rw + nx] = 1;
            stack.push(nx, ny);
          }
        }
      }
      if (!out) for (const i of mine) doomed[i] = 1;
    }
  }

  /**
   * And if nothing in the box kept to itself, the box goes anyway.
   *
   * The rule here is that ink reaching the edge is something passing
   * through and is left alone. It is a good rule and it fails completely
   * when the accidental is touching that something: then there is nothing
   * it will rub at all, and the old sign stays on the page with the new one
   * drawn over the top of it. On a close-set page a flat touches the head
   * it belongs to, or the beam above it, often enough to matter.
   *
   * The reader found an accidental here and the move has decided what
   * should stand in its place, so leaving the old one is not one of the
   * answers. The stave's own lines are already off this copy, so what goes
   * is the mark and whatever is touching it inside the box — a pixel or two
   * of a stem, which the drawing puts back.
   */
  // Not "when nothing else was rubbed", which is what this used to say.
  //
  // That reads as: if the careful rule found something it could take, trust
  // it. But the careful rule can take a speck of something else and leave
  // the sign — one stray mark inside the box and the whole fallback is off,
  // and whether there is a stray mark depends on the size the page happens
  // to be drawn at. A rule that works at one size and not another is not a
  // rule. "다른키로갔다와도 똑같애 플랫보이지?"
  //
  // The sign's own ink goes every time. It is found by walking in from the
  // left of the box along the sign's own rows — the box stops short of the
  // notehead, so what is in there is the sign, and whatever is touching it
  // inside the box, which is a pixel or two of a stem at worst.
  const seedTop = Math.max(1, Math.round((a.ty - space * 0.9) * scale) - (by - 1));
  const seedBot = Math.min(rh - 2, Math.round((a.ty + space * 0.9) * scale) - (by - 1));
  const seedFrom = Math.max(1, Math.round(a.x * scale) - (bx - 1) - 1);
  let sx = -1, sy = -1;
  for (let x = seedFrom; x < rw - 1 && sx < 0; x++) {
    for (let y = seedTop; y <= seedBot; y++) if (dark(x, y)) { sx = x; sy = y; break; }
  }
  if (sx >= 0) {
    const seen = new Uint8Array(rw * rh);
    const stack = [sx, sy];
    seen[sy * rw + sx] = 1;
    while (stack.length) {
      const qy = stack.pop(), qx = stack.pop();
      doomed[qy * rw + qx] = 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = qx + dx, ny = qy + dy;
          if (nx < 1 || ny < 1 || nx >= rw - 1 || ny >= rh - 1) continue;
          if (seen[ny * rw + nx] || !dark(nx, ny)) continue;
          seen[ny * rw + nx] = 1;
          stack.push(nx, ny);
        }
      }
    }
  }
  const back = ctx.getImageData(bx, by, bw, bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!doomed[(y + 1) * rw + (x + 1)]) continue;
      const i = (y * bw + x) * 4;
      let j = -1;
      if (online[y + 1]) {
        for (let k = 1; k < bw && j < 0; k++) {
          if (x - k >= 0 && !doomed[(y + 1) * rw + (x - k + 1)]) j = (y * bw + x - k) * 4;
          else if (x + k < bw && !doomed[(y + 1) * rw + (x + k + 1)]) j = (y * bw + x + k) * 4;
        }
      }
      // And where a stave line crosses a box with nothing left of it to copy
      // from, the page just outside the box says what that row looks like.
      const beside = online[y + 1] ? ring.data[((y + 1) * rw) * 4] : 255;
      for (let c = 0; c < 3; c++) {
        back.data[i + c] = j < 0 ? (online[y + 1] ? beside : 255) : back.data[j + c];
      }
      back.data[i + 3] = 255;
    }
  }
  ctx.putImageData(back, bx, by);
  return true;
}

function nudgeHead(ctx, scale, staff, note, stem, extra, dy, thick, ledgers = []) {
  const lift = Math.round(extra * staff.half * scale);
  if (!lift) return false;
  if (stem && stem.col.length > 1) return false;
  const at = note.ty - dy;
  const over = Math.max(2, Math.round(note.w * 0.45 * scale));
  const hx = Math.round(note.x * scale) - over;
  const hw = Math.round(note.w * scale) + over * 2;
  const hy = Math.round((at - staff.space * 0.8) * scale);
  const hh = Math.max(2, Math.round(staff.space * 1.6 * scale));
  if (hw < 4 || hx < 0 || hy < 0 || hx + hw > ctx.canvas.width || hy + hh > ctx.canvas.height) return false;

  // The mark alone, with the stave lines rubbed out of the copy.
  const marks = ctx.getImageData(hx, hy, hw, hh);
  /**
   * What this page calls paper.
   *
   * White, on a page somebody exported. Not on a photograph: its paper
   * comes back at about nine tenths of white, so nothing in the box is
   * ever bright enough to be copied from, every pixel takes the fallback
   * instead, and the fallback is white — a white card laid over the page
   * round every note that moves. Which is what it did, and the notes were
   * in the right places on a page of forty white boxes.
   *
   * So the page is asked rather than assumed: most of a box round a
   * notehead is paper, so most of what is in it is the colour of paper,
   * and a good way up the order is a value no ink reaches. A page that
   * really is white answers 255 and nothing below changes at all.
   */
  const lit = [];
  for (let i = 0; i < marks.data.length; i += 4) lit.push(marks.data[i]);
  lit.sort((a, b) => a - b);
  const paper = lit[Math.min(lit.length - 1, Math.floor(lit.length * 0.85))] ?? 255;
  const bare = paper >= 250 ? 250 : paper - 10;
  const pad = Math.max(1, Math.round(thick * 0.6));
  const coreOf = (y) => {
    const top = Math.round(y * scale - thick / 2) - hy;
    return { top, bot: top + thick - 1 };
  };
  /**
   * And what this page calls ink.
   *
   * Everything above is about telling ink from paper, and the test for
   * ink was "darker than half way to black". A photograph's ink is not:
   * it comes back at about two thirds of the brightness of its paper,
   * which is nowhere near. So on a photograph nothing in the box counted
   * as ink, nothing counted as passing through the stave line, and the
   * line was rubbed clean through every notehead sitting on one — each
   * head came back in two pieces with a bar of paper across it.
   *
   * Half way between what this box's ink measures and what its paper
   * does, then — and the question is what the ink measures, not what the
   * paper does. The photograph this was found on had been levelled and
   * its paper came back at 252, all but white, while its ink sat at 167.
   * Asked about the paper it answered "white page" and went on using 128
   * and rubbing the heads in half.
   */
  const dim = lit[Math.floor(lit.length * 0.05)] ?? 0;
  const inked = dim < 128 ? 128 : Math.round((dim + paper) / 2);
  stripLines(marks, hw, hh, staff.lines.map((l) => coreOf(l.y)), pad, 0, hw, inked);

  // What the box looks like once the head has left it. Not white with the
  // lines drawn back across it: a line drawn again is a hard bar of black
  // where the page's own is one row of black between two of grey, and a
  // stretch of it the width of a notehead reads as a thickening of the
  // stave. The line is already in the box, on both sides of the head, so
  // the gap the head leaves is filled from the row it is in — the page's
  // own line, its own grey, put back where it was.
  const rows = (ys) => {
    const out = new Uint8Array(hh);
    for (const y of ys) {
      const c = coreOf(y);
      for (let k = c.top - pad; k <= c.bot + pad; k++) if (k >= 0 && k < hh) out[k] = 1;
    }
    return out;
  };
  const online = rows(staff.lines.map((l) => l.y));
  // A ledger line belongs to the note, not to the stave, so it does not
  // stay behind and it does not travel either: a note that has come down
  // off its ledger is not on a ledger any more.
  //
  // It cannot simply be rubbed out of the copy the way a stave line is.
  // Where it runs through the notehead the two are one piece of ink, so
  // the rule that keeps what passes through a line keeps the ledger either
  // side of the head — and those two stubs went down with it. What the
  // copy keeps is the ledger inside the head's own width, where it cannot
  // be seen; what the page keeps is nothing at all.
  const rubbed = rows(ledgers.map((deg) => staff.bottom - deg * staff.half));
  const headL = Math.round(note.x * scale) - hx;
  const headR = Math.round((note.x + note.w) * scale) - hx;
  for (let y = 0; y < hh; y++) {
    if (!rubbed[y] || online[y]) continue;
    for (let x = 0; x < hw; x++) {
      if (x > headL && x < headR) continue;
      const i = (y * hw + x) * 4;
      marks.data[i] = marks.data[i + 1] = marks.data[i + 2] = 255;
    }
  }
  const back = ctx.getImageData(hx, hy, hw, hh);

  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const i = (y * hw + x) * 4;
      // Everything that was ink goes, except what the rubbing called the
      // stave line. Clearing only what the copy carries away is not the
      // same thing: where a notehead sits on a line the rubbing takes a
      // row or two of the head with the line, and those rows are in
      // neither picture — not carried up with the head, not cleared from
      // where it was. They stayed behind as a grey shadow under the note.
      const line = online[y] && marks.data[i] >= bare;
      const clear = rubbed[y] ? !online[y] : back.data[i] < bare && !line;
      if (!clear) continue;
      // Off a line there was nothing but paper under the head.
      let j = -1;
      if (online[y]) {
        for (let k = 1; k < hw && j < 0; k++) {
          if (x - k >= 0 && marks.data[(y * hw + x - k) * 4] >= bare) j = (y * hw + x - k) * 4;
          else if (x + k < hw && marks.data[(y * hw + x + k) * 4] >= bare) j = (y * hw + x + k) * 4;
        }
      }
      for (let c = 0; c < 3; c++) back.data[i + c] = j < 0 ? paper : back.data[j + c];
      back.data[i + 3] = 255;
    }
  }
  ctx.putImageData(back, hx, hy);

  // The stem on the far side of the box does not move, so where the head has
  // gone one way the stem has to be made up the other. It is made up out of
  // itself: the first row the box did not touch is carried across the gap,
  // which gets the stem's own width and its own grey without having to
  // measure either.
  //
  // Only a column whose ink carries on well past the box — a stem does, a
  // stave line is three rows and does not — or the donor row would be a
  // stave line and the gap would fill in solid.
  const gap = Math.abs(lift);
  const edge = lift > 0 ? hy + hh : hy - 1;
  const beyond = lift > 0 ? edge + gap : edge - gap;
  if (gap > 0 && edge >= 0 && edge < ctx.canvas.height && beyond >= 0 && beyond < ctx.canvas.height) {
    const donor = ctx.getImageData(hx, edge, hw, 1);
    const far = ctx.getImageData(hx, beyond, hw, 1).data;
    const fill = ctx.createImageData(hw, gap);
    let any = false;
    for (let x = 0; x < hw; x++) {
      const carry = donor.data[x * 4] < 200 && far[x * 4] < 200;
      for (let k = 0; k < gap; k++) {
        const i = (k * hw + x) * 4;
        for (let c = 0; c < 3; c++) fill.data[i + c] = carry ? donor.data[x * 4 + c] : 255;
        fill.data[i + 3] = carry ? 255 : 0;
      }
      if (carry) any = true;
    }
    if (any) {
      const pad2 = document.createElement("canvas");
      pad2.width = hw;
      pad2.height = gap;
      pad2.getContext("2d").putImageData(fill, 0, 0);
      ctx.drawImage(pad2, hx, lift > 0 ? hy + hh - gap : hy);
    }
  }

  /**
   * Laid down over the page, and on a photograph laid down rather than
   * multiplied into it.
   *
   * Multiplying is right on a white page: the paper in the copy is 255
   * and multiplies to nothing, so only the mark lands and the stave line
   * underneath shows through it. On a photograph the paper is not 255
   * and neither is anything else. Where the copy still holds a piece of
   * stave line — and it does, through any head the line runs across,
   * because that ink is the head's as much as the line's — the piece
   * lands on the line already there and the two multiply to a hard black
   * bar across the note, with the stub of it sticking out either side.
   *
   * So on a photograph the copy is given an edge instead: paper becomes
   * clear, ink becomes the ink this page writes in, and what is in
   * between becomes partly clear in proportion. Then a notehead covers
   * the line it sits on, which is what a notehead does.
   */
  const pen = document.createElement("canvas");
  pen.width = hw;
  pen.height = hh;
  if (inked !== 128) {
    const span = Math.max(1, paper - dim);
    for (let i = 0; i < marks.data.length; i += 4) {
      const v = marks.data[i];
      const a = Math.max(0, Math.min(255, Math.round(((paper - v) * 255) / span)));
      marks.data[i] = marks.data[i + 1] = marks.data[i + 2] = dim;
      marks.data[i + 3] = a;
    }
  }
  pen.getContext("2d").putImageData(marks, 0, 0);
  ctx.save();
  if (inked === 128) ctx.globalCompositeOperation = "multiply";
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(pen, hx, hy - lift);
  ctx.restore();
  return true;
}

export function shiftStaff(ctx, scale, staff, read, notes, steps, others, opts = {}) {
  // Up the page is up in pitch — and the drop is a whole number of pixels.
  //
  // A step is half a space, and half a space is rarely a whole number of
  // pixels. Drop the band by two and a half of them and the browser does not
  // move it: it *resamples* it. Every beam, stem and notehead is mixed across
  // two rows at roughly half strength each, and because the band goes back on
  // with multiply, half strength is grey. Nothing is in the wrong place and
  // nothing is missing, yet the whole stave comes back looking like a bad
  // photocopy — the inner beam of a group of semiquavers fades to almost
  // nothing, and that is the beam that says whether they are semiquavers.
  //
  // So the drop is rounded first and the music lands on a whole pixel, as the
  // five lines already do. It costs under half a pixel of pitch — a tenth of
  // a space, which nobody can see — and it buys back black that is black.
  const dropPx = Math.round(steps * staff.half * scale);
  const dy = dropPx / scale;
  const thick = Math.max(1, Math.round(staff.weight * scale));

  // Nothing to move is nothing to touch.
  //
  // A semitone down from G is G flat, and the two share their letters, so
  // every note stays exactly where it is: a change of key signature and no
  // change of position at all. Five of the seven letters do this going down
  // a semitone.
  //
  // The band was lifted, rubbed out and put back down in the same place
  // anyway — and every rule in here that is not perfect spends that pass
  // damaging the page. A slur grazing a stave line came back nicked by a
  // move that moved nothing, which is a page made worse for no reason:
  // "G에서 G flat으로 바꾸면 음표는 하나도 안 바꿀텐데 이미 slur가 깨져 있어".
  //
  // The signature still changes, and an accidental in the music still has to
  // be worked out again for the new key. That is the whole of the work.
  if (!steps) {
    let written = 0;
    for (const a of opts.accidentals ?? []) {
      // Its place is still right; what it says is not. So only its own box
      // is rubbed out, with the lines put back through it.
      rubAccidental(ctx, scale, staff, a, thick);
      const stem = (opts.stems ?? []).find((t) => t.col.includes(a.note));
      const went = a.extra
        ? nudgeHead(ctx, scale, staff, a.note, stem, a.extra, 0, thick, ledgersFor(a.note.degree))
        : false;
      if (went) {
        ctx.save();
        ctx.fillStyle = "#000";
        for (const deg of ledgersFor(a.note.degree + a.extra)) {
          // Nothing has been lifted off the page in this branch, so there
          // is nothing to measure: the stave's own spaces decide it.
          drawLedger(ctx, staff, scale, a.note.x + a.note.w * LEDGER_MID,
            staff.space * LEDGER_SPACES, deg, thick);
        }
        ctx.restore();
      }
      if (a.to === undefined || a.to === null) continue;
      drawAccidental(ctx, NAME_OF_SIGN[String(a.to)], signAt(a, NAME_OF_SIGN[String(a.to)], staff.space),
        a.ty - (went ? a.extra * staff.half : 0), staff.space, scale);
      written++;
    }
    return { moved: 0, pinned: 0, stemsTurned: 0,
      accidentals: (opts.accidentals ?? []).length, accidentalsWritten: written };
  }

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
  // The page as it stands, read once: a guard has to know whether the ink
  // inside it carries on outside.
  const page = pins.length === 0 && others.length
    ? ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)
    : null;
  for (const g of others) {
    if (g.x + g.w < x0 || g.x > x1) continue;
    // A word is kept as a word. Splitting a run of text into letters and
    // guarding each one needs every letter's width, and a text item only
    // carries the width of the whole run — so a proportional word comes
    // apart, the guards land between the letters, and the title above the
    // top stave comes back with pieces rubbed out of it.
    //
    // A drawn mark is kept to its own outline. A rest, a lyric rule, a
    // repeat dot has a bounding box in the file, and a guard two and a half
    // spaces tall around something half a space tall takes whatever else is
    // near it: the rules under the words reach up through the slurs, so a
    // piece of every slur stayed behind while the rest of it went down a
    // step, and the curve came back in pieces at two heights.
    //
    // A mark that was drawn rather than set is kept to its own outline. It
    // came out of the file with a height, and a guard two and a half spaces
    // tall around something half a space tall takes whatever else is near
    // it: the rules under the words reach up through the slurs, so a piece
    // of every slur stayed behind while the rest of it went down a step, and
    // the curve came back in pieces at two heights.
    const drawn = g.chars === undefined;
    const edge = staff.space * 0.14;
    const high = g.text ? g.size * 1.05 : drawn ? g.size / 2 + edge : staff.space * 2.4;
    const low = g.text ? g.size * 0.4 : drawn ? g.size / 2 + edge : staff.space * 1.8;
    const side = drawn ? edge : staff.space * 0.45;
    // Whether the band reaches it at all, not whether its baseline is
    // inside. A band edge that falls through the middle of the second verse
    // takes the top half of every word a step down and leaves the bottom
    // half where it was, which reads as the line having been printed twice,
    // badly. The guard is clamped to the band below, so the half outside is
    // left alone either way.
    if (g.ty + low < staff.top - up || g.ty - high > staff.bottom + down) continue;
    const px = Math.max(bx, Math.round((g.x - side) * scale));
    const py = Math.max(0, Math.round((g.ty - high) * scale));
    const pw = Math.min(ctx.canvas.width - px, Math.round((g.w + side * 2) * scale));
    const ph = Math.min(ctx.canvas.height - py, Math.round((high + low) * scale));
    if (pw <= 1 || ph <= 1) continue;
    // Trimmed to the ink that is actually in it.
    //
    // Every number above is a guess at how much room a mark needs, and the
    // guess has to be generous or it clips the mark. The part of the box
    // that turns out to be paper belongs to whatever is moving underneath:
    // a lyric rule is a dash half a space tall, its guard is a text line
    // two and a half spaces tall, and the slur arching over it was inside
    // the guard. The slur came back in two pieces with the middle left
    // behind.
    //
    // So the box is read, the ink in it is found, and the pin is cut to
    // that. A guard that holds nothing at all is not a pin: it was rubbing
    // a hole in the music for a mark that is not there.
    const seen = ctx.getImageData(px, py, pw, ph);
    // And to the ink that belongs to it. Trimming the box is not enough
    // when something else runs through the middle of it: a slur passing
    // over a word is inside the word's guard, so the slur's own pixels were
    // taken out of the copy and laid back down where they had been, and the
    // curve came back with a gap and a stray piece below it.
    //
    // A mark that runs out of the guard is not the mark the guard is for.
    // Everything that is passing through — a slur, a tie, a beam, a
    // hairpin — leaves by one side and comes back in on the other, while
    // the word, the rest, the clef, the rule the guard was drawn around
    // sits inside it. So each piece of ink in the box is followed, and one
    // that touches the edge with more of itself outside is put back to
    // paper before the box is used as a pin.
    const spread = (x, y) => {
      const stack = [x, y], mine = [];
      let out = false;
      state[y * pw + x] = 1;
      while (stack.length) {
        const qy = stack.pop(), qx = stack.pop();
        mine.push(qy * pw + qx);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = qx + dx, ny = qy + dy;
          if (nx < 0 || ny < 0 || nx >= pw || ny >= ph) {
            const ax = px + nx, ay = py + ny;
            if (ax >= 0 && ay >= 0 && ax < ctx.canvas.width && ay < ctx.canvas.height
              && page.data[(ay * ctx.canvas.width + ax) * 4] < 250) out = true;
            continue;
          }
          if (state[ny * pw + nx] || seen.data[(ny * pw + nx) * 4] >= 250) continue;
          state[ny * pw + nx] = 1;
          stack.push(nx, ny);
        }
      }
      return { mine, out };
    };
    const state = new Uint8Array(pw * ph);
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        if (state[y * pw + x] || seen.data[(y * pw + x) * 4] >= 250) continue;
        const blob = spread(x, y);
        if (!blob.out) continue;
        for (const at of blob.mine) {
          seen.data[at * 4] = seen.data[at * 4 + 1] = seen.data[at * 4 + 2] = 255;
        }
      }
    }
    let top = -1, bot = -1, left = -1, right = -1;
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        if (seen.data[(y * pw + x) * 4] >= 250) continue;
        if (top < 0) top = y;
        bot = y;
        if (left < 0 || x < left) left = x;
        if (x > right) right = x;
      }
    }
    if (top < 0) continue;
    const qx = px + Math.max(0, left - 1), qy = py + Math.max(0, top - 1);
    const qw = Math.min(ctx.canvas.width - qx, right - left + 3);
    const qh = Math.min(ctx.canvas.height - qy, bot - top + 3);
    if (qw > 0 && qh > 0) pins.push({ px: qx, py: qy, data: ctx.getImageData(qx, qy, qw, qh) });
  }

  // 2. the band, with the five lines taken out of the copy
  const band = ctx.getImageData(bx, by, bw, bh);
  // Where a line's own ink is, and how far past it the rubbing goes.
  const coreOf = (y) => {
    const top = Math.round(y * scale - thick / 2) - by;
    return { top, bot: top + thick - 1 };
  };
  const pad = Math.max(1, Math.round(thick * 0.6));
  const reach = Math.max(2, Math.round(staff.space * scale * 0.4));
  /**
   * The stave's own lines, kept rather than redrawn. "오선지는 고정시키면
   * 안돼?"
   *
   * They used to be rubbed off the copy and five new ones drawn across the
   * band, which meant deciding how heavy to draw them — and whatever that
   * decision was, it was not what the engraver had put down. A pixel light
   * and the stave is faint; a pixel heavy and the page darkens. A stave
   * redrawn a pixel lighter than the ones above and below it is the one the
   * eye picks out.
   *
   * So the pixels the rubbing takes off are kept, and put back afterwards
   * exactly where they were and exactly as they were — soft edges, sub-pixel
   * position and all. Only what the rubbing decided was the line comes back:
   * ink it kept is something crossing the line, and that travels with the
   * music.
   */
  const before = new Uint8ClampedArray(band.data);
  stripLines(band, bw, bh, staff.lines.map((l) => coreOf(l.y)), pad);
  // Row by row, the shade the rubbing took off. Not the pixels themselves:
  // where a stem or a notehead crosses the line, the rubbing keeps the ink
  // and it travels with the music, so putting the pixels back as they were
  // would leave the line in pieces wherever anything stood on it. The middle
  // shade of what came off that row is the line's own, and it goes back
  // across the whole band.
  const lineBack = new ImageData(bw, bh);
  let lineBackAny = false;
  for (const l of staff.lines) {
    const c = coreOf(l.y);
    for (let y = c.top - pad; y <= c.bot + pad; y++) {
      if (y < 0 || y >= bh) continue;
      const took = [];
      for (let x = 0; x < bw; x++) {
        const i = (y * bw + x) * 4;
        if (band.data[i] === 255 && before[i] !== 255) took.push(before[i]);
      }
      if (took.length < bw * 0.2) continue;
      took.sort((a, b) => a - b);
      const v = took[took.length >> 1];
      if (v >= 250) continue;
      for (let x = 0; x < bw; x++) {
        const i = (y * bw + x) * 4;
        lineBack.data[i] = lineBack.data[i + 1] = lineBack.data[i + 2] = v;
        lineBack.data[i + 3] = 255;
      }
      lineBackAny = true;
    }
  }

  // And the bar lines, which span the stave and must go on spanning it.
  const cols = [];
  const across = Math.ceil((staff.weight * scale) / 2) + 1;
  const barCols = [];
  for (const bar of opts.barlines ?? []) {
    const from = Math.round((bar.x0 ?? bar.at) * scale) - bx - across;
    const to = Math.round((bar.x1 ?? bar.at) * scale) - bx + across;
    for (let x = from; x <= to; x++) {
      if (x < 0 || x >= bw) continue;
      cols.push(x);
      barCols.push([x, Math.round(bar.y0 * scale) - by, Math.round(bar.y1 * scale) - by]);
    }
  }
  /**
   * The bar lines too, kept rather than redrawn. "겹세로줄 처리가 깔끔하지
   * 않음."
   *
   * One line was drawn back per bar, at the stave's reckoned weight — so a
   * double bar came back single, a thick one came back thin, and a repeat's
   * dots did not come back at all. What comes off the copy goes back on,
   * column by column, in the shade it was: whatever the engraver drew there,
   * however many lines it was made of.
   *
   * Column by column, not pixel by pixel, for the same reason as the stave's
   * lines: where a slur crosses a bar line the rubbing keeps that ink and it
   * travels with the music, so the bar would come back with a bite out of it.
   */
  const barBefore = cols.length ? new Uint8ClampedArray(band.data) : null;
  if (cols.length) stripColumns(band, bw, bh, cols, reach);
  const barBack = [];
  for (const [x, cy0, cy1] of barCols) {
    const took = [];
    for (let y = Math.max(0, cy0); y <= Math.min(bh - 1, cy1); y++) {
      const i = (y * bw + x) * 4;
      if (band.data[i] === 255 && barBefore[i] !== 255) took.push(barBefore[i]);
    }
    if (took.length < (cy1 - cy0) * 0.5) continue;
    took.sort((a, b) => a - b);
    barBack.push([x, Math.max(0, cy0), Math.min(bh - 1, cy1), took[took.length >> 1]]);
  }

  // The ledger lines a note has now. They are stave lines that happen to be
  // an inch long, and they come off the same way: painting white over them
  // instead takes a slice out of every notehead stacked in the same chord,
  // because a chord's other notes sit exactly where its ledger lines run.
  // Read first, then rubbed out: how long this engraver's ledger lines are,
  // and where in the notehead they sit. The new ones are drawn to match.
  const seen = [], weights = [];
  for (const n of notes) {
    for (const deg of ledgersFor(n.degree)) {
      const got = measureLedger(band, bw, bh, scale, bx, by,
        staff.bottom - deg * staff.half, n, staff.space);
      if (!got) continue;
      seen.push(got);
      // How thick it is, but not from the row the note itself is sitting on.
      // The reading is taken at the ends of the run, and at the note's own
      // row those ends are the ends of the notehead — where the oval has
      // tapered to five pixels on a page whose ledger lines are two. Half
      // the readings on a stave came back the notehead's, and the lines were
      // then drawn a pixel heavier than the ones the move never touched.
      // Measured on one stave: six readings of 2.1 spaces by 2px, which are
      // the lines, and six of 1.3 by 5, which are the heads. "2분음표에
      // 덧줄 두드러짐." How long it is and where its middle sits are safe
      // from that — the head stands inside the line's span, not past it —
      // so those still come from every row.
      if (deg !== n.degree) weights.push(got);
    }
  }
  /**
   * And how long it is, and where it sits — from the same rows as the
   * weight, and not from the row the note is standing on.
   *
   * This used to take every row, on the reasoning that the head stands
   * inside the line's span and so cannot lengthen it. What it can do is
   * stand there when the line does not. The reading follows a run of ink
   * across a single row, and on a note's own row there is always the
   * head's ink to find, so the reading never comes back empty — it comes
   * back the head. Where the engraver's line sits a pixel off the row the
   * stave reckons, that is all it finds: one notehead, a space and a
   * quarter wide, reported as a ledger line two and a fifth across.
   *
   * On the stave that showed it: eight such readings between five and six
   * points, against five of the line itself at eleven, and the middle
   * answer was the head's. Nothing is drawn from this — the drawing was
   * right — but the rubbing is sized from it, and a line longer than a
   * ledger line can be is left alone, on the grounds that it is a slur.
   * So that stave's ledger lines were never rubbed out: four of them went
   * up a step with the music and came to rest half a step above the notes
   * they had carried, with the new ones drawn underneath. "덧줄 정리."
   *
   * The weight already came from these rows and not from the note's own.
   * Where every low note on a stave sits on its one ledger there is no
   * other row to ask, and then the head's answer is the only one there is.
   */
  const spans = weights.length ? weights : seen;
  const ledgerLen = middleOf(spans.map((g) => g.len)) ?? staff.space * LEDGER_SPACES;
  const ledgerMid = middleOf(spans.map((g) => g.mid)) ?? LEDGER_MID;
  /**
   * And how thick, which decides what the rubbing counts as the line.
   *
   * `thick` comes from the stave's own weight, and on this chart that
   * rounds to a single pixel where a ledger line is drawn three. The
   * rubbing keeps anything thicker than the line it is taking off — that
   * rule is there so a beam lying along a stave line survives — so with a
   * one-pixel core it kept two rows of every three-pixel ledger and took
   * off one. The ledger then travelled up with the music and landed half a
   * step out, which is a place no ledger line can be: "덧줄이 없어도 되는곳에
   * 여전히 있음". Measured: ink 117 of 117 kept, 115 after the rub.
   *
   * A stave line survives that because it is drawn again right across the
   * band afterwards. A ledger line is not.
   */
  /**
   * And never more than a line's worth thicker than the stave's own lines.
   *
   * A ledger line is a stave line that happens to be short: the same pen
   * drew it. The measurement is still worth taking — the stave's weight
   * rounds to one pixel on a chart whose lines are drawn three, which is
   * the fault that started this — but it is a measurement of a run of ink,
   * and a run that passes through a hollow notehead comes back the
   * thickness of the head's wall. Measured on one stave:
   * `[8,8,4,8,4,8,4,8,8,6]`, where the line is four.
   *
   * Taking the middle of that gives eight, and a rubbing eight pixels deep
   * swallows the whole side wall of a hollow head — which is then not ink
   * passing through the line any more, so the rubbing takes it. Half a
   * notehead, gone.
   *
   * The clamp used to be a pixel over the stave's own weight, and on a chart
   * whose stave lines come out one pixel and whose ledger lines come out
   * three, a pixel over is two. Two of the three rows came off and the third
   * travelled up with the music, landing against a stave line — close enough
   * to read as part of it, and under a run of notes in the space below the
   * stave it reads as a ledger line those notes have not got. An F in the
   * bass clef with a line under it is an E. "덧줄이 오선지에 너무 가까워서
   * 남아 있는거 같은데… 덧줄이 있으면 '미'로 착각함." Measured: stave lines
   * 1px, ledger lines 3px, rubbing 2px.
   *
   * So the clamp is a fraction of a space as well, which is what a ledger
   * line's weight actually follows. It can afford to be loose now: the
   * measurement is taken at the ends of the run, where only the line is, so
   * a notehead can no longer get into it, and a fifth of a space is still
   * nothing like a notehead's whole one.
   */
  const ledgerCap = Math.max(thick + 1, Math.round(staff.space * scale * 0.28));
  // What the rubbing takes: the line read all the way out to the paper, so
  // that no greyed edge of it is left to travel with the music.
  const ledgerThick = Math.max(2,
    Math.min(ledgerCap + 2, middleOf(weights.map((g) => g.soft)) ?? thick + 2));
  // Centred where that ink is, not where the reckoning puts it.
  const ledgerOff = Math.round(middleOf(weights.map((g) => g.off)) ?? 0);
  // And drawn in the shape the page draws them: the middle-length reading of
  // the rows a printed one covers, each with its own shade.
  const shapes = weights.map((g) => g.shape).filter((a) => a && a.length);
  shapes.sort((a, b) => a.length - b.length);
  const ledgerShape = shapes.length ? shapes[shapes.length >> 1] : null;
  // And the weight to draw a new one in, which is the line's own body: a
  // drawn line has no greyed edge of its own to allow for.
  const ledgerInk = Math.max(thick,
    Math.min(ledgerCap, middleOf(weights.map((g) => g.thick)) ?? thick));
  /**
   * And a row of margin either side of it, because a line is never only the
   * rows it is thick.
   *
   * A ledger drawn three pixels wide lands on four when its centre falls
   * between two of them, and the renderer greys the outer row rather than
   * dropping it. Rubbing exactly three took three and left the fourth: a
   * single pale row, in the wrong place by a half step once the music had
   * moved under it. Inside a hollow notehead that row is a line across the
   * middle of the note, and inside a filled one it is invisible — which is
   * the whole of "2분음표에 특히 필요없는 덧줄이 보임. 4분음표는 검은색이어서
   * 안보이는지도". Measured on a page of half notes: a 1-pixel remnant at
   * every rubbed row below the stave, none above, because only the rows
   * below happened to land between pixels.
   *
   * The margin cannot take a notehead with it. What the rubbing keeps is
   * ink taller than the core, and a head's side wall is a whole space —
   * fifteen pixels against six.
   *
   * A row either side, not one row in all. The margin was written as a row
   * off the top and the same count of rows kept, which is the core shifted
   * up rather than widened: a line whose centre fell the other way between
   * two pixels left its bottom row behind. On a bass stave of a piano part
   * that row travelled up with the music and came to rest half a step out,
   * one pixel of grey above each of the ledger lines just drawn — close
   * enough to the new one to read as a second line, far enough to confuse.
   * It showed on one bar of a system and not on the bar beside it, because
   * which way a line falls between two pixels is settled by where it is on
   * the page. "덧줄들이 너무 붙어서 여러개가 겹쳐나오니까 없어야 할곳에도
   * 남아있고 그런거 같아."
   */
  const ledgerCore = (y) => {
    const top = Math.round(y * scale + ledgerOff - ledgerThick / 2) - by - 1;
    return { top, bot: top + ledgerThick + 1 };
  };

  /**
   * Every ledger row in the band, right across the stave.
   *
   * "덧줄은 유지 음표만 위아래로 이동 음표 위치에따라 맨위 맨아래 필요없는
   * 덧줄 지우기."
   *
   * A ledger line belongs to the stave, and the stave does not move when the
   * key does. So the rows come off the copy the way the stave's own lines
   * do — across the whole band, without being told which notes are on them —
   * and what the notes need is drawn again afterwards. Rubbing per note
   * meant the rub was only as good as the reading: a notehead the reader
   * missed kept its line, the line went up a step with the music, and it
   * landed half a step off a degree, where no ledger line can be.
   *
   * This was tried once before, at the old unbounded depth, and took bites
   * out of a slur. The depth is now the stave's own weight and two pixels,
   * which is a line and nothing else, and the checks that measure the slurs
   * and the noteheads are watching.
   */
  // Only as far out as the music goes. Past the last note that needs a
  // ledger there are no ledger lines, and the band down there is lyrics and
  // the slurs that arch over them — and a slur at the top of its arc is ink
  // lying flat, which is what a line looks like. Measured: rubbing to the
  // edge of the band cut one into 15 pieces where the page has 13.
  let high = 8, low = 0;
  for (const n of notes) {
    for (const d of [n.degree, n.degree + steps]) {
      if (d > high) high = d;
      if (d < low) low = d;
    }
  }
  /**
   * Around two things, rather than through them.
   *
   * What the rubbing cannot tell apart is a line and something exactly as
   * thin lying exactly on it, and a ledger row has two such things on it.
   *
   * A notehead in the space beside the row has its top or bottom edge on it.
   * Rubbed, every note in that space comes back with a flat slice off it —
   * and the row is rubbed right across the stave because one note somewhere
   * on it needed a ledger line. "여기가 잘리네." A head's own width is the
   * one place the line does not have to come off: what is left there is
   * behind the head or inside it, where the printed page had ledger ink too.
   *
   * And a slur passing under the stave is flattest at the bottom of its
   * curve, which is where it crosses these rows. A ledger line is straight:
   * read its ink at both ends of a run and in the middle and it sits on the
   * same rows. A slur drifts. So a run that drifts is left alone.
   */
  const inkMid = (x, top, bot) => {
    let t = null, b2 = null;
    for (let y = top; y <= bot; y++) {
      if (y < 0 || y >= bh || band.data[(y * bw + x) * 4] >= 128) continue;
      if (t === null) t = y;
      b2 = y;
    }
    return t === null ? null : (t + b2) / 2;
  };
  const straight = (l, r, core) => {
    const top = core.top - pad - 2, bot = core.bot + pad + 2;
    const at3 = [l + Math.max(1, Math.round((r - l) * 0.1)), (l + r) >> 1,
      r - Math.max(1, Math.round((r - l) * 0.1))].map((x) => inkMid(x, top, bot));
    if (at3.some((v) => v === null)) return true;
    return Math.max(...at3) - Math.min(...at3) <= 0.5;
  };
  // And nothing longer than a ledger line can be. Two of them touching is
  // possible and left alone; a slur crossing the row is not a ledger at all.
  const tooLong = Math.round(ledgerLen * scale * 1.6);
  /**
   * Which noteheads are filled, read a quarter of the way up and down them.
   *
   * Not across the middle, which is where a ledger line runs: a hollow head
   * sitting on one measures as solid there. A quarter of the way up, a
   * filled head is solid right across and a hollow one is its two walls
   * with its own paper between them.
   */
  const solid = new Map(), inkOf = new Map();
  for (const n of notes) {
    // Well inside the oval, which is narrower a quarter of the way up than
    // it is across its middle: asking the full width there answers paper on
    // a perfectly solid head.
    const fx0 = Math.max(0, Math.round((n.x + n.w * 0.28) * scale) - bx);
    const fx1 = Math.min(bw, Math.round((n.x + n.w * 0.72) * scale) - bx);
    let ink = 0, all = 0;
    for (const away of [-0.28, 0.28]) {
      const y = Math.round((n.ty + staff.space * away) * scale) - by;
      if (y < 0 || y >= bh) continue;
      for (let x = fx0; x < fx1; x++) {
        all++; if (band.data[(y * bw + x) * 4] < 128) ink++;
      }
    }
    solid.set(n, all > 8 && ink > all * 0.78);
    /**
     * And how far the head's own ink reaches, off the same two rows.
     *
     * The width a file gives a notehead is the width of its place in a run
     * of text, which on this chart is a fifth of a space wider than the
     * oval on the right-hand side. The square a head is put back from is
     * cut to that width, so it brought back the strip of paper beside the
     * head — and the old ledger line that was running through it. The row
     * came off the head and the line came back beside it: a dash on the
     * right of every low note, at the height of the note itself.
     * "오른쪽 동그라미 낮은음자리표 파에 덧줄이 아직 좀 남아있음."
     *
     * Read a quarter of a space off the head's own row, where the ledger
     * line is not, so that it measures the head and not the line.
     */
    let lo = Infinity, hi = -Infinity;
    for (const away of [-0.28, 0.28]) {
      const y = Math.round((n.ty + staff.space * away) * scale) - by;
      if (y < 0 || y >= bh) continue;
      const from = Math.max(0, Math.round((n.x - n.w * 0.2) * scale) - bx);
      const to = Math.min(bw, Math.round((n.x + n.w * 1.2) * scale) - bx);
      for (let x = from; x < to; x++) {
        if (band.data[(y * bw + x) * 4] >= 128) continue;
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
    }
    if (hi >= lo) inkOf.set(n, { lo, hi });
  }
  // The copy as it stands, with the stave's lines and the bar lines already
  // off it and the ledger rows still on. A filled head's own square of this
  // goes back down after the move, which is what lets the ledger rows come
  // off right across it.
  const beforeLedgers = new Uint8ClampedArray(band.data);
  /**
   * The line that is on this row, not the one the page's medians reckon.
   *
   * How thick a ledger is and how far its ink sits off the reckoned row are
   * both taken as a median over the whole stave, and a median is a pixel
   * out on some of the lines it describes — more so the smaller the page is
   * drawn, and the app draws it at whatever fits the screen, not at the
   * scale this is measured at. A row the core misses by a pixel leaves that
   * pixel behind, and it travels with the music.
   *
   * So the core is widened to the ink this row actually has: the middle
   * answer of the thin runs along it, read out to the paper. Anything too
   * tall to be a line — a head, a stem, a beam — is passed over, and the
   * core is only ever widened, never narrowed.
   */
  const tune = (core) => {
    const mid = (core.top + core.bot) >> 1;
    if (mid < 1 || mid >= bh - 1) return core;
    const lim = Math.max(2, Math.round(staff.space * scale * 0.33));
    const tops = [], bots = [];
    for (let x = 0; x < bw; x += 2) {
      if (band.data[(mid * bw + x) * 4] >= 245) continue;
      let t = mid; while (t > 0 && band.data[((t - 1) * bw + x) * 4] < 245) t--;
      let b2 = mid; while (b2 < bh - 1 && band.data[((b2 + 1) * bw + x) * 4] < 245) b2++;
      if (b2 - t + 1 > lim) continue;
      tops.push(t); bots.push(b2);
    }
    if (tops.length < 3) return core;
    tops.sort((a, b) => a - b); bots.sort((a, b) => a - b);
    return {
      top: Math.min(core.top, tops[tops.length >> 1]),
      bot: Math.max(core.bot, bots[bots.length >> 1]),
    };
  };
  /**
   * The square of the copy a filled head is put back from, or nothing when
   * the band does not hold all of it.
   *
   * A head hanging below its own stave can sit at the very edge of the
   * band, and a square that runs off the edge cannot be lifted. The rubbing
   * has to know which heads those are: it takes its row off a filled head
   * outright on the understanding that the head comes back afterwards, and
   * where it does not come back, taking the row off cuts the head in half.
   * A chord's bottom note came back as a sliver of its own underside.
   * "동그라미 부근 맨아래음표 깨짐."
   */
  const boxOf = (n) => {
    // The head's own ink where it was found, and the width the file gives
    // it where it was not. One of them is the oval; the other is the room
    // the oval was set in.
    const ink = inkOf.get(n);
    const sx = ink ? ink.lo - 1 : Math.round((n.x - n.w * 0.08) * scale) - bx;
    const sy = Math.round((n.ty - staff.space * 0.56) * scale) - by;
    const sw = ink ? ink.hi - ink.lo + 3 : Math.round(n.w * 1.16 * scale);
    // Clipped to the band rather than given up on: a head at the edge gets
    // back as much of itself as the band holds, which is better than the
    // bite the rubbing leaves.
    const sh = Math.min(Math.round(staff.space * 1.12 * scale), bh - 1 - sy);
    if (sx < 0 || sy < 0 || sw < 3 || sh < 3 || sx + sw >= bw) return null;
    return { sx, sy, sw, sh };
  };
  const restored = new Set(notes.filter((n) => solid.get(n) && boxOf(n)));
  const rubRow = (y, deg) => {
    const core = tune(ledgerCore(y));
    const row = Math.max(0, Math.min(bh - 1, (core.top + core.bot) >> 1));
    // Only where the row is at the head's edge, never where it runs through
    // the middle of one. A head sitting on a ledger line has that line
    // through it on the printed page and will have one through it again, so
    // the old one has to come off or it travels; a head in the space beside
    // the row has only its own edge there, and that is not a ledger line.
    // A filled head is put back from the copy afterwards, so the row comes
    // off right across it and nothing of the old line is left to travel on
    // its own. A hollow head cannot be put back that way — the line inside
    // it would show through — so its own width is left alone.
    const skip = notes.filter((n) => Math.abs(n.degree - deg) === 1 && !solid.get(n))
      .map((n) => [
      // The whole of it. A notehead is an oval, so the row along its edge
      // crosses the curve at both ends, and leaving only the middle of the
      // width alone takes the oval's corners off and leaves a rectangle.
      // This is only the hollow heads now — a filled one is put back from
      // the copy instead, so its row comes off whole.
      Math.round((n.x - n.w * 0.06) * scale) - bx,
      Math.round((n.x + n.w * 1.06) * scale) - bx]);
    let x = 0;
    while (x < bw) {
      if (band.data[(row * bw + x) * 4] >= 128) { x++; continue; }
      let z = x; while (z < bw && band.data[(row * bw + z) * 4] < 128) z++;
      if (z - x > tooLong || !straight(x, z - 1, core)) skip.push([x, z]);
      x = z;
    }
    skip.sort((a, b) => a[0] - b[0]);
    let from = 0;
    for (const [a, z] of skip) {
      if (a > from) stripLines(band, bw, bh, [core], pad, from, Math.min(a, bw));
      from = Math.max(from, z);
    }
    if (from < bw) stripLines(band, bw, bh, [core], pad, from, bw);
    /**
     * And across a filled head, taken right off.
     *
     * What the stripping keeps is ink taller than the core, so that a stem
     * or a beam crossing the row survives it. A ledger line touching the
     * head it carries is one piece of ink with that head and taller than
     * the core, so it survived as well — and then travelled with the music
     * and came to rest half a step out.
     *
     * At the size the test harness draws a page there is a hairline of
     * paper between a head and the line along its edge, and the stripping
     * found it. At the size the app draws one on a phone the renderer
     * closes that hairline, and it did not. Which is why this was signed
     * off twice on a page that still had it. "새로고침했는데 여전히 다르네."
     *
     * A filled head is put back from the copy afterwards, so the row can
     * come off it outright and the put-back can decide what belongs.
     */
    /**
     * Across the line as well as across the head.
     *
     * The run at a ledger row is the line and the head it carries in one
     * piece, and a run with a head in it does not read as straight, so the
     * stripping passes over the whole of it — the line with the head.
     * Taking the row off over the head's own width then leaves the tip of
     * the old line sticking out beside it. It travels with the music and
     * comes to rest half a step out: a dash beside every low note, and
     * four low notes in a bar make eight of them. "왼쪽 동그라미 쪽에서
     * 점들 있어서 좀 지저분."
     *
     * So the row comes off over the line as this engraver draws it — which
     * is where the new one is about to be drawn, so nothing is taken that
     * is not about to be put back.
     *
     * Never over a hollow head, though. A filled one comes back from the
     * copy afterwards and a hollow one does not, so a hollow head beside a
     * low note would come back with a bite out of it.
     */
    const spare = notes.filter((n) => Math.abs(n.degree - deg) === 1 && !solid.get(n))
      .map((n) => [Math.round((n.x - n.w * 0.06) * scale) - bx,
        Math.round((n.x + n.w * 1.06) * scale) - bx]);
    /**
     * The line where this note has it, not where the row's median puts it.
     *
     * How far a ledger sits off the row the stave reckons is one number
     * for the whole stave, and on a chart whose engraver is not consistent
     * one number does not fit: on the bottom stave of this one, one bar's
     * ledgers sit two tenths of a step below the line and another bar's
     * six tenths. The band taken off is cut to the middle answer, so the
     * lower bar's lines kept their bottom two rows — a dash either side of
     * every notehead at its own height, once the music had moved up to
     * meet them.
     *
     * The row is still the row; what is read here is only how far the ink
     * on it strays at this one note. Read beside the head, where the line
     * is on its own, and only taken when what is found is thin enough to
     * be a line.
     */
    const lineBy = (cx, from, reach, thin) => {
      if (cx < 0 || cx >= bw) return null;
      for (let d = 0; d <= reach; d++) {
        for (const y2 of d ? [from + d, from - d] : [from]) {
          if (y2 < 1 || y2 >= bh - 1 || band.data[(y2 * bw + cx) * 4] >= 128) continue;
          let t = y2; while (t > 0 && band.data[((t - 1) * bw + cx) * 4] < 128) t--;
          let b2 = y2; while (b2 < bh - 1 && band.data[((b2 + 1) * bw + cx) * 4] < 128) b2++;
          return b2 - t + 1 > thin ? null : { t, b: b2 };
        }
      }
      return null;
    };
    for (const n of notes) {
      const standing = !solid.get(n) && n.degree === deg && inkOf.has(n);
      if (!standing && (!restored.has(n) || Math.abs(n.degree - deg) > 1)) continue;
      const mid = (n.x + n.w * ledgerMid) * scale;
      const reach = (ledgerLen * scale) / 2;
      const x0 = Math.max(0, Math.round(Math.min((n.x - n.w * 0.06) * scale, mid - reach)) - bx);
      const x1 = Math.min(bw, Math.round(Math.max((n.x + n.w * 1.06) * scale, mid + reach)) - bx);
      let top = core.top, bot = core.bot;
      const ink = inkOf.get(n);
      const row = (core.top + core.bot) >> 1;
      const stray = Math.max(2, Math.round(staff.space * 0.45 * scale));
      const thin = Math.max(2, Math.round(staff.space * 0.4 * scale));
      let lineT = -1, lineB = -1;
      for (const cx of [(ink ? ink.lo : x0) - 2, (ink ? ink.hi : x1 - 1) + 2]) {
        const got = lineBy(cx, row, stray, thin);
        if (!got) continue;
        top = Math.min(top, Math.max(got.t, core.top - stray));
        bot = Math.max(bot, Math.min(got.b, core.bot + stray));
        lineT = lineT < 0 ? got.t : Math.min(lineT, got.t);
        lineB = Math.max(lineB, got.b);
      }
      /**
       * And a hollow head keeps its walls and loses the line between them.
       *
       * A filled head is put back from the copy afterwards, so the row can
       * come off it outright. A hollow one cannot — the copy has the line
       * in it — so its width used to be left alone altogether, and a half
       * note that no longer needs a ledger kept the whole of the one it
       * had, drawn straight through the middle of it. "2분음표에 필요없는
       * 덧줄있음."
       *
       * The stripping cannot sort it out either: what it keeps is ink that
       * carries on above the line and below it, and a hollow head's walls
       * are at their widest exactly where the line is, so at that column
       * they do neither.
       *
       * Where they are is written a row above the line and a row below it,
       * though: there the head is two short runs with its own paper
       * between them. A wall at the line's own row stands between where it
       * is above and where it is below, so the two together say which
       * columns are the head's. Everything else across the span is the
       * line.
       */
      const walls = new Uint8Array(bw);
      if (standing) {
        const ink2 = inkOf.get(n);
        // The row above the line's own ink and the row below it, which is
        // not the same as the row above and below the band that comes off:
        // that band is cut wide enough to take the line's soft edges and
        // on this page it begins five rows above the line, which is up
        // inside the head where the oval's own arc crosses the middle.
        // Probed there, what was kept was the hole and what came off were
        // the walls.
        for (const probe of [(lineT < 0 ? top : lineT) - 1, (lineB < 0 ? bot : lineB) + 1]) {
          if (probe < 0 || probe >= bh) continue;
          for (let x = Math.max(0, ink2.lo - 1); x <= Math.min(bw - 1, ink2.hi + 1); x++) {
            if (band.data[(probe * bw + x) * 4] >= 128) continue;
            for (let k = Math.max(0, x - 1); k <= Math.min(bw - 1, x + 1); k++) walls[k] = 1;
          }
        }
      }
      for (let y = Math.max(0, top - pad); y <= Math.min(bh - 1, bot + pad); y++) {
        for (let x = x0; x < x1; x++) {
          if (walls[x] || spare.some(([a, z]) => x >= a && x < z)) continue;
          const i = (y * bw + x) * 4;
          band.data[i] = band.data[i + 1] = band.data[i + 2] = 255;
        }
      }
    }
  };
  /**
   * Out as far as the furthest note that was found, and no further.
   *
   * Rubbing every row the band reaches would also take the ledger lines of a
   * note the reader missed, which otherwise travel with the music and come
   * to rest half a step out. It also cuts the slurs that pass under a stave
   * over a line of words — 252 pieces of one curve down to 166 — and a slur
   * in pieces is worse than a line in the wrong place. The rubbing goes
   * round a run that curves and round a notehead's own width, and that is
   * still not enough to tell a slur from a line over the whole width of a
   * stave.
   */
  for (const [first, step, limit] of [[10, 2, high], [-2, -2, low]]) {
    for (let deg = first; step > 0 ? deg <= limit : deg >= limit; deg += step) {
      const y = staff.bottom - deg * staff.half;
      if (y < staff.top - up || y > staff.bottom + down) break;
      rubRow(y, deg);
    }
  }

  /**
   * There was a sweep here, and it ate the noteheads.
   *
   * The ledger lines belonging to notes the reader missed are never rubbed,
   * so after the notes had had their turn the ledger rows were swept for
   * what was left: at a ledger degree the page uses, as long as this
   * engraver draws them, thin, and with paper above and below.
   *
   * A hollow notehead is all four of those. Its top edge is a thin
   * horizontal run about a notehead wide, with paper above it and the
   * inside of the head below — and a head sitting in the space beside a
   * ledger puts that edge exactly on the ledger's row. Every half note and
   * whole note in the piano part came back with its top or bottom stroke
   * taken off: "음표동그라미가 작아짐".
   *
   * A leftover ledger line is a line in the wrong place. A notehead with a
   * bite out of it is the note itself damaged, which is worse, so the sweep
   * is out until it can tell the two apart. What a hollow head has that a
   * ledger line does not is a matching run a space away with the same ends
   * — that is the test to write, and it needs measuring on a page that has
   * both.
   */

  // The accidentals beside the notes, which are redrawn rather than moved:
  // what they have to say changes with the key, so the old mark is no use
  // even though its place is.
  const wipe = (x0, y0, x1, y1) => {
    const a = Math.max(0, Math.round(x0 * scale) - bx), b = Math.min(bw, Math.round(x1 * scale) - bx);
    const c = Math.max(0, Math.round(y0 * scale) - by), d = Math.min(bh, Math.round(y1 * scale) - by);
    for (let y = c; y < d; y++) for (let x = a; x < b; x++) {
      const i = (y * bw + x) * 4;
      band.data[i] = band.data[i + 1] = band.data[i + 2] = 255;
    }
  };
  for (const a of opts.accidentals ?? []) {
    wipe(a.x - staff.space * 0.14, a.ty - staff.space * 2.05,
         a.x + a.w + staff.space * 0.14, a.ty + staff.space * 1.75);
  }

  // And the stems that are about to point the other way. Only the part clear
  // of the notehead is rubbed out, which is all of it for a note on its own —
  // and a note on its own is the only kind whose stem is turned here.
  const flipped = (opts.stems ?? []).filter((t) => t.flip);
  for (const t of flipped) {
    const n = t.col[0];
    const x0 = (t.stemX - (t.side === "up" ? t.thick : 0) - 1) / scale;
    const x1 = (t.stemX + (t.side === "up" ? 0 : t.thick) + 1) / scale;
    const edge = n.ty + (t.side === "up" ? -staff.space * 0.52 : staff.space * 0.52);
    const tip = t.tipY / scale + (t.side === "up" ? -1 : 1);
    wipe(x0, Math.min(edge, tip), x1, Math.max(edge, tip));
  }

  // And everything that is staying put is taken out of the copy too. Putting
  // it back afterwards is only half of pinning: left in the band it is drawn
  // a second time, a step or two lower, and the page comes back with a ghost
  // of its own words under them.
  // Its own ink, not its box.
  //
  // A pin is a mark that must not move, so what has to come out of the copy
  // is the mark — and what had been coming out was the rectangle round it.
  // Anything else inside that rectangle was rubbed out of the music for no
  // reason, and then the rectangle was stamped back over whatever had moved
  // into its place. A slur arching over a lyric rule came back in two
  // pieces with the middle missing, because the rule's box was a text line
  // tall and the slur was inside it.
  for (const pin of pins) {
    const px0 = Math.max(0, pin.px - bx), py0 = Math.max(0, pin.py - by);
    const px1 = Math.min(bw, pin.px - bx + pin.data.width);
    const py1 = Math.min(bh, pin.py - by + pin.data.height);
    for (let y = py0; y < py1; y++) {
      for (let x = px0; x < px1; x++) {
        // Anything that is not paper, not merely what is dark: a mark's
        // soft edge is pale enough to pass a test for ink and dark enough
        // to see, and leaving it in the copy sent a ghost of every lyric
        // rule up a step above the rule itself.
        const j = ((y + by - pin.py) * pin.data.width + (x + bx - pin.px)) * 4;
        if (pin.data.data[j] >= 250) continue;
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
  const tmp = document.createElement("canvas");
  tmp.width = bw; tmp.height = bh;
  tmp.getContext("2d").putImageData(band, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, bx, by - dropPx);
  // And the lines, back where they were, under whatever landed on them.
  if (lineBackAny) {
    const pen = document.createElement("canvas");
    pen.width = bw; pen.height = bh;
    pen.getContext("2d").putImageData(lineBack, 0, 0);
    ctx.drawImage(pen, bx, by);
  }
  ctx.restore();

  // 4. the marks that do not move, back where they were — their ink only,
  // so that what moved underneath them is still there around it.
  if (pins.length) {
    const pen = document.createElement("canvas");
    const pctx = pen.getContext("2d");
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    for (const p of pins) {
      pen.width = p.data.width; pen.height = p.data.height;
      pctx.putImageData(p.data, 0, 0);
      ctx.drawImage(pen, p.px, p.py);
    }
    ctx.restore();
  }

  // 5. bar lines, back in the shade and the shape they were drawn in
  //
  // Darkening only. A bar line is five columns wide to the rubbing and the
  // outermost of them are mostly paper, so painting one of those over the
  // stave puts a pale notch through all five lines — a line in five pieces
  // where a bar crosses it.
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  for (const [x, cy0, cy1, v] of barBack) {
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(bx + x, by + cy0, 1, cy1 - cy0 + 1);
  }
  ctx.restore();
  ctx.save();
  ctx.fillStyle = "#000";

  // 5b. the heads whose spelling took a letter the move did not give them
  const nudged = new Set();
  for (const a of opts.accidentals ?? []) {
    if (!a.extra || !a.note) continue;
    const stem = (opts.stems ?? []).find((t) => t.col.includes(a.note));
    if (nudgeHead(ctx, scale, staff, a.note, stem, a.extra, dy, thick)) nudged.add(a.note);
  }

  // 6. the ledger lines the notes need where they have landed
  for (const n of notes) {
    const extra = nudged.has(n) ? (n.extraStep ?? 0) : 0;
    /**
     * And nothing for a note that is not on this stave.
     *
     * "저기 줄들은 뭐야?" — a ladder of nine ledger lines under every note of
     * a melody line, drawn straight down through the words.
     *
     * The stave those notes belong to was not found, so the stave below it
     * took them: ten notes at degrees 23 to 28, which is eleven ledger lines
     * above a stave they are nowhere near. They do not move — they are
     * outside the band that is lifted — but their ledger lines were drawn
     * all the same, from this stave's reckoning, and landed in the gap
     * between the two staves, over the lyrics.
     *
     * Five ledger lines is already an extreme note. Past that the reading is
     * wrong, and a note the reader cannot place is better left undrawn for.
     * Only the drawing is held back: the note still counts as read, because
     * a stave that throws its notes away is a stave that does not move at
     * all, and a page that will not move is worse than a stray line on it.
     */
    if (Math.abs(n.degree + steps + extra - 4) > 14) continue;
    for (const deg of ledgersFor(n.degree + steps + extra)) {
      // In the weight the page draws its ledger lines, not the weight it
      // draws its stave lines. On a chart whose stave is hairline and whose
      // ledgers are heavy, drawing them at the stave's weight puts a line a
      // third as dark as the one beside it under every note that needs one,
      // and on a phone, where the page is scaled down to the screen, a
      // single-pixel line is grey where a three-pixel one is black. A row of
      // notes then has a row of ledger lines of two different colours:
      // "전체적으로 덧줄이 흔들려."
      drawLedger(ctx, staff, scale, n.x + n.w * ledgerMid, ledgerLen, deg, ledgerInk,
        ledgerShape, ledgerOff);
    }
  }

  // 6b. and the rows half a step out, where no ledger line can be
  //
  // "오히려 4분음표에도 필요없는 덧줄이 들어감."
  //
  // Rubbing the ledger rows out of the copy only reaches the rows the reader
  // knew to ask for: it goes out as far as the furthest note it found, and a
  // note it missed takes its ledger lines with it into the new key. They land
  // half a step off a row, which is a place no engraver puts one, and the
  // page comes back with a ladder of lines that do not line up with anything.
  // Measured on the chart that showed it: 111 such dashes on the printed
  // page, 141 after the move.
  //
  // There was a sweep here once and it ate the noteheads, because a hollow
  // head's top edge is also a thin horizontal run about a notehead wide with
  // paper above it. What it has that a ledger has not is a wall: at either
  // end of that edge the ink carries on down to the edge a space below. A
  // ledger line, stacked above another ledger line, has paper in between.
  // So that is the question asked here, and only here — on rows that are
  // already impossible.
  //
  // Starting at the space just outside the stave, not the one past it. Bb to
  // C moves the notes a single step, so a ledger line the first rubbing
  // missed lands half a space under the bottom line rather than a whole one
  // — close enough to the stave to read as part of it, and much too close to
  // be a ledger line. "덧줄과 오선지 간격이 너무 작아졌어." A notehead sits
  // there too, on every other page, which is what the wall is for.
  const outRows = [];
  for (const [first, step, limit] of [[9, 2, high + 2], [-1, -2, low - 2]]) {
    for (let deg = first; step > 0 ? deg <= limit : deg >= limit; deg += step) {
      const y = staff.bottom - deg * staff.half;
      if (y < staff.top - up || y > staff.bottom + down) break;
      outRows.push(Math.round(y * scale));
    }
  }
  if (outRows.length) {
    const out = ctx.getImageData(bx, by, bw, bh);
    const od = out.data;
    const dark = (x, y) => x >= 0 && x < bw && y >= 0 && y < bh && od[(y * bw + x) * 4] < 128;
    const wall = Math.round(staff.space * scale);
    const tall = ledgerThick + 2;
    const minLen = Math.round(staff.space * scale * 0.55);
    const maxLen = Math.round(staff.space * scale * 3);
    // A column that runs from this row to the one a space away without a
    // break: the side of a notehead, and the one thing a stray ledger has
    // nothing like.
    const walled = (x, y) => {
      for (const dir of [1, -1]) {
        let k = 0;
        while (k <= wall * 1.25 && dark(x, y + dir * k)) k++;
        if (k > wall * 0.75) return true;
      }
      return false;
    };
    for (const py of outRows) {
      const y = py - by;
      if (y < 1 || y >= bh - 1) continue;
      let x = 0;
      while (x < bw) {
        if (!dark(x, y)) { x++; continue; }
        let z = x; while (z < bw && dark(z, y)) z++;
        const len = z - x, mid = (x + z) >> 1;
        let keep = len < minLen || len > maxLen;
        // Thin, or it is not a line at all.
        if (!keep) {
          let t = y; while (t > 0 && dark(mid, t - 1)) t--;
          let b2 = y; while (b2 < bh - 1 && dark(mid, b2 + 1)) b2++;
          if (b2 - t + 1 > tall) keep = true;
        }
        if (!keep) {
          const near = Math.max(1, Math.round(len * 0.12));
          if (walled(x + near, y) || walled(z - 1 - near, y)) keep = true;
        }
        if (!keep) {
          for (let k = y - 1; k <= y + 1; k++) {
            if (k < 0 || k >= bh) continue;
            for (let q = x; q < z; q++) {
              let t = k; while (t > 0 && dark(q, t - 1)) t--;
              let b2 = k; while (b2 < bh - 1 && dark(q, b2 + 1)) b2++;
              if (b2 - t + 1 > tall) continue;  // something crossing it stays
              const i = (k * bw + q) * 4;
              od[i] = od[i + 1] = od[i + 2] = 255;
            }
          }
        }
        x = z;
      }
    }
    ctx.putImageData(out, bx, by);
  }

  /**
   * 6c. and the filled heads, put back from the copy where they landed.
   *
   * A head standing on a ledger row, or in the space beside one, has that
   * row taken off it and the gap travels with it: eleven pixels tall, back
   * as seven, with a bite out of it. Nothing in the rubbing can tell the
   * head's edge from the line it is lying on.
   *
   * So the square of the copy the head was in — the stave's own lines and
   * the bar lines already off it, the ledger rows still on — is laid down
   * again where the head landed. Multiplied, so it can only put ink back.
   * Everything in that square moved by the same step as the rest of the
   * band, so it lands where it belongs.
   *
   * Every ledger row but the head's own is left out of the square.
   *
   * The piece of the head's own row inside the square is inside the head,
   * where no one can see it. A neighbouring row is not: a head standing in
   * the space beside a ledger has that line along its edge, inside the
   * square, and putting the square back carried the line along with the
   * head — a second ledger half a space above the one just drawn, the
   * width of the notehead, on every low note of the stave.
   * "두번째줄 낮은음자리표 f에서 여전히 덧줄보임."
   */
  const putBack = notes.filter((n) => restored.has(n));
  if (putBack.length) {
    const pen = document.createElement("canvas");
    const pctx = pen.getContext("2d");
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.imageSmoothingEnabled = false;
    for (const n of putBack) {
      const { sx, sy, sw, sh } = boxOf(n);
      const own = Math.round(degreeOf(staff, n.ty));
      const skip = (yb) => {
        const deg = (staff.bottom - (yb + by) / scale) / staff.half;
        const row = Math.round(deg / 2) * 2;
        if (row > -2 && row < 10) return false;   // the stave's own, already off
        if (row === own) return false;            // the head's own, behind the head
        // A row wider each way than the rub takes. The renderer greys the
        // edge of a line rather than dropping it, and a grey row carried
        // back with the head is a faint second ledger along its edge.
        const core = ledgerCore(staff.bottom - row * staff.half);
        return yb >= core.top - 1 && yb <= core.bot + 1;
      };
      // On such a row, what belongs to the head and what belongs to the line
      // are the same ink, so the row cannot simply be dropped: a head lying
      // in the space between two ledgers is bounded by one above and one
      // below, and dropping both left it a block with its top and bottom
      // sliced off.
      //
      // So each row is asked whether a line runs along it at all. A ledger
      // reaches about a fifth of a space past the head on either side; the
      // head's own edge reaches nothing like as far as the head's middle.
      // The run of ink through the head's centre on that row, against the
      // run on the nearest row no line touches: clearly longer means a
      // line, and the row is dropped. Otherwise it is the head's own edge
      // and the row is kept whole.
      //
      // Masking the row pixel by pixel against that nearer row was the
      // first try. It keeps the line wherever the head is under it, which
      // is the head's whole width — so a notehead-wide piece of the old
      // ledger still travelled, and showed up as a faint line half a space
      // above the drawn one on the bars where it fell the wrong way
      // between pixels. It showed at the size the app draws the page, not
      // at the size the test harness does, which is why it was signed off
      // twice. "새로고침했는데 여전히 다르네."
      const runAt = (yb, cx) => {
        if (yb < 0 || yb >= bh) return 0;
        const at = (x) => beforeLedgers[((yb * bw) + x) * 4] < 200;
        if (!at(cx)) return 0;
        let l = cx; while (l > 0 && at(l - 1)) l--;
        let r = cx; while (r < bw - 1 && at(r + 1)) r++;
        return r - l + 1;
      };
      const cx = Math.max(0, Math.min(bw - 1,
        Math.round((n.x + n.w * LEDGER_MID) * scale) - bx));
      const box = new ImageData(sw, sh);
      for (let y = 0; y < sh; y++) {
        const yb = y + sy;
        let off = false, away = 0;
        if (skip(yb)) {
          const step = (yb + by) / scale < n.ty ? 1 : -1;
          let r = yb + step, guard = 0;
          while (r > 0 && r < bh - 1 && skip(r) && guard++ < 16) r += step;
          const here = runAt(yb, cx), there = runAt(r, cx);
          off = here > 0 && here > there * 1.2 + 2;
          // How far to look the other way, clear of the line itself: what
          // carries on past a ledger is a stem or a beam, and cutting one
          // leaves a gap where it meets the head.
          away = yb - step * (Math.abs(r - yb) + 2);
        }
        for (let x = 0; x < sw; x++) {
          const a = ((yb * bw) + (x + sx)) * 4, b = (y * sw + x) * 4;
          const drop = off && !(away >= 0 && away < bh
            && beforeLedgers[((away * bw) + (x + sx)) * 4] < 200);
          box.data[b] = drop ? 255 : beforeLedgers[a];
          box.data[b + 1] = drop ? 255 : beforeLedgers[a + 1];
          box.data[b + 2] = drop ? 255 : beforeLedgers[a + 2];
          box.data[b + 3] = 255;
        }
      }
      pen.width = sw; pen.height = sh;
      pctx.putImageData(box, 0, 0);
      // A head the spelling moved a step of its own goes down a step of its
      // own too, or it comes back twice: once where the band put it and
      // once where the spelling did.
      const extra = nudged.has(n) ? (n.extraStep ?? 0) : 0;
      ctx.drawImage(pen, bx + sx,
        by + sy - dropPx - Math.round(extra * staff.half * scale));
    }
    ctx.restore();
  }

  // 7. the stems that have changed sides
  for (const t of flipped) {
    const n = t.col[0];
    const to = t.side === "up" ? "down" : "up";
    const y = (n.ty - dy) * scale;
    const x = to === "up" ? Math.round(t.noteRight * scale) - t.thick : Math.round(t.noteLeft * scale);
    const from = y + (to === "up" ? -staff.space * 0.52 * scale : staff.space * 0.52 * scale);
    ctx.fillRect(x, to === "up" ? from - t.length : from, t.thick, t.length);
  }
  ctx.restore();

  // 8. and the accidentals, in the sign the new key needs or not at all
  let written = 0;
  for (const a of opts.accidentals ?? []) {
    if (a.to === undefined || a.to === null) continue;
    const extra = a.note && nudged.has(a.note) ? a.extra : 0;
    drawAccidental(ctx, NAME_OF_SIGN[String(a.to)], signAt(a, NAME_OF_SIGN[String(a.to)], staff.space),
      a.ty - dy - extra * staff.half, staff.space, scale);
    written++;
  }

  return { moved: notes.length, band: [bx, by, bw, bh], pinned: pins.length,
    stemsTurned: flipped.length, accidentals: (opts.accidentals ?? []).length, accidentalsWritten: written };
}

/**
 * Which pixels of a band are a stave line of this page's own.
 *
 * `data` is the band, `bw` by `bh`, lifted from the canvas at `top`.
 * Anything darker than `cut` counts as ink. One byte a pixel comes back,
 * set where the pixel belongs to a line.
 *
 * The comments inside are the whole reason this is a function and not a
 * row per line: each was paid for.
 */
function linesInBand(data, bw, bh, top, scale, staff, cut, thick) {
  const sp = staff.space * scale;
  const onLine = new Uint8Array(bw * bh);
  const bd = data;
  // A line counts as ink at a gentler threshold than a notehead does.
  // `cut` is halfway between the paper and the blackest thing on the
  // page, which is a notehead; a photographed stave line is grey, and at
  // that threshold it is dark in some columns and not in others, so the
  // mask comes out dashed and the gaps are where the flood escapes. Here
  // anything appreciably darker than the paper is a candidate, and what
  // keeps noteheads out is the height of the run, not its shade.
  const lit = [];
  for (let k = 0; k < bw * bh; k += 7) if (bd[k * 4] >= 170) lit.push(bd[k * 4]);
  lit.sort((a, b) => a - b);
  const paper = lit.length ? lit[lit.length >> 1] : 255;
  const grey = Math.max(cut, Math.round(paper * 0.87));
  const dark = (x, y) => x >= 0 && y >= 0 && x < bw && y < bh && bd[(y * bw + x) * 4] < grey;
  const look = Math.max(2, Math.round(sp * 0.33));

  /**
   * How thick this page's lines actually are, measured, not reckoned.
   *
   * `staff.weight` is what the reader thinks a line weighs, and on a
   * photograph it is not close enough: on the page this was worked out on
   * it came back at six pixels where the lines are three, and six pixels
   * makes the test for "thin enough to be a line" nine, which is most of
   * a notehead, and the protected band fifteen, which is a whole space.
   * The mask that came out was a row of red bricks across the music and
   * barely on the lines, so the carrying left every chord in slices.
   *
   * What the page says is simple enough to ask: run down each line, take
   * the height of the ink run at every column that has one, and take the
   * middling height. Noteheads and stems are in there too, which is why
   * it is the median and not the mean.
   */
  const runAt = (x, ly, cap) => {
    let hit = -1;
    for (let r = 0; r <= look && hit < 0; r++) {
      if (dark(x, ly - r)) hit = ly - r; else if (dark(x, ly + r)) hit = ly + r;
    }
    if (hit < 0) return null;
    let a = hit; while (dark(x, a - 1)) a--;
    let z = hit; while (dark(x, z + 1)) z++;
    if (z - a + 1 > cap) return null;
    return [a, z];
  };
  const cap = Math.max(3, Math.round(sp * 0.6));
  const tall = [];
  for (const l of staff.lines ?? []) {
    const ly = Math.round((l.y ?? l) * scale) - top;
    for (let x = 0; x < bw; x += 3) {
      const r = runAt(x, ly, cap);
      if (r) tall.push(r[1] - r[0] + 1);
    }
  }
  tall.sort((a, b) => a - b);
  const weigh = tall.length ? tall[tall.length >> 1] : Math.max(1, Math.round(thick));

  // Half again as thick as the line itself is as much as a line ever
  // swells; past that it is a stem, a notehead or a beam lying along it.
  const thin = Math.min(Math.round(sp * 0.6), Math.max(3, Math.round(weigh * 1.6)));
  // The line, and one pixel either side for the edge a camera softens.
  const half = Math.ceil(weigh / 2) + 1;
  for (const l of staff.lines ?? []) {
    const ly = Math.round((l.y ?? l) * scale) - top;
    const at = new Float32Array(bw).fill(-1);
    for (let x = 0; x < bw; x++) {
      const r = runAt(x, ly, thin);
      if (r) at[x] = (r[0] + r[1]) / 2;
    }
    // Where a beam lies along the line, the run through it is a beam's
    // thickness and the test above rightly refuses to call it a line — so
    // the line goes unprotected exactly where something rests on it.
    //
    // Two ways of filling those columns in were tried and both are worse
    // than leaving them empty: interpolating from the columns either side
    // wanders off the line over a long gap, and falling back to the row
    // the reader reported puts the protection a few pixels off the line on
    // a bent page. Either way the flood is stepped over rows the line is
    // not on, and it then runs *along* the line it was meant to be kept
    // off, and a single notehead takes the stave with it. An unprotected
    // column costs a gap; a wrongly protected one costs the stave.
    for (let x = 0; x < bw; x++) {
      if (at[x] < 0) continue;
      const c = Math.round(at[x]);
      for (let y = c - half; y <= c + half; y++) {
        if (y >= 0 && y < bh) onLine[y * bw + x] = 1;
      }
    }
  }
  return onLine;
}

/**
 * Rub a box at the head of a stave clean, and leave the stave standing.
 *
 * For a page whose marks are carried: an old key signature has to go, and
 * nothing comes along afterwards to redraw the stave, so the lines that
 * run through it have to be the ones the page already has — bent, soft
 * and grey, and continuous with the rest of the stave either side. Paper
 * everywhere the page's own lines are not does exactly that, and it is
 * the same mask the carrying uses, which is where it was worked out.
 */
/**
 * This page's own paper, to put back where something has been rubbed out.
 *
 * A single shade is the obvious fill and it is wrong twice over. It is
 * the wrong shade, because the light pixels of a column that holds a
 * notehead are mostly the grey halo around it and their average sits
 * well below paper — eighteen levels below, on the page this was worked
 * out on. And it is the wrong surface: a photographed page has grain,
 * and a patch with none reads as a patch however well its shade is
 * matched, which is what a rubbed-out chord left behind.
 *
 * So nothing is reckoned. Every row of every column that is plainly
 * paper is kept, and a rubbed pixel is handed one of them from its own
 * column, at the same height every time so a rubbed area keeps the
 * grain's own run down the page instead of flickering through it. A
 * column with no paper of its own — one standing in a beam the whole
 * way down — borrows from the whole band, and a band with none at all
 * falls back to the shade.
 */
function paperLike(data, bw, bh, paper) {
  // Plainly paper: above the halo around a mark, and reckoned from this
  // band's own paper rather than a fixed number, because a photograph
  // runs darker at one end of a page than the other.
  const plain = Math.max(170, paper - 18);
  const down = [];
  const across = [];
  for (let y = 0; y < bh; y++) across.push([]);
  for (let x = 0; x < bw; x++) {
    const col = [];
    for (let y = 0; y < bh; y++) {
      if (data[(y * bw + x) * 4] >= plain) { col.push(y); across[y].push(x); }
    }
    down.push(col);
  }
  // The nearest few, not any. A band runs from the margin above a stave
  // to the margin below it, and the margin is the brightest paper on the
  // page: a rubbed-out signature given rows from anywhere in its own
  // column comes back as a white slab with the margin's shade. A few
  // rows either side of where the mark was is the paper that was around
  // it, and cycling through them keeps the grain.
  const spread = 5;
  const pick = (sorted, want, seed) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < want) lo = mid + 1; else hi = mid; }
    const from = Math.max(0, Math.min(sorted.length - spread, lo - (spread >> 1)));
    return sorted[from + (seed % Math.min(spread, sorted.length))];
  };
  return (x, y) => {
    if (down[x].length) return data[(pick(down[x], y, y) * bw + x) * 4];
    if (across[y].length) return data[(y * bw + pick(across[y], x, x)) * 4];
    return paper;
  };
}

function rubBetweenLines(ctx, scale, staff, x0, wide, y0, bh) {
  const x = Math.max(0, Math.round(x0));
  const w = Math.min(Math.round(wide), ctx.canvas.width - x);
  const y = Math.max(0, Math.round(y0));
  const h = Math.min(Math.round(bh), ctx.canvas.height - y);
  if (w <= 0 || h <= 0) return false;
  let box;
  try { box = ctx.getImageData(x, y, w, h); } catch { return false; }
  const v = box.data;
  let light = 0, n = 0;
  for (let k = 0; k < w * h; k++) if (v[k * 4] >= 170) { light += v[k * 4]; n++; }
  const paper = n ? Math.round(light / n) : 255;
  const thick = Math.max(1, Math.round((staff.weight ?? 1) * scale));
  const cut = Math.max(40, Math.round(paper * 0.72));
  const onLine = linesInBand(v, w, h, y, scale, staff, cut, thick);
  const like = paperLike(v, w, h, paper);
  // Read before any of it is written: once the first column has been
  // filled the page is no longer its own donor.
  const fill = new Uint8ClampedArray(w * h);
  for (let k = 0; k < w * h; k++) if (!onLine[k]) fill[k] = like(k % w, (k / w) | 0);
  for (let k = 0; k < w * h; k++) {
    if (onLine[k]) continue;
    v[k * 4] = v[k * 4 + 1] = v[k * 4 + 2] = fill[k];
    v[k * 4 + 3] = 255;
  }
  ctx.putImageData(box, x, y);
  return true;
}

/**
 * A column of this page's own empty stave, at `at`, or nothing.
 *
 * Five runs thin enough to be lines, one through each of the stave's own
 * rows, and no other ink worth the name — a stem, a ledger line or a slur
 * passing through would be repeated the whole width of a patch as a smear.
 * `shade` comes back on it: how dark its lines are, so a caller offered
 * several can take one that matches the stave it is mending.
 */
function plainColumn(ctx, scale, staff, y0, bh, at) {
  if (at < 0 || at >= ctx.canvas.width) return null;
  const sp = staff.space * scale;
  const thick = Math.max(1, Math.round((staff.weight ?? 1) * scale));
  const look = Math.max(2, Math.round(sp * 0.33));
  // A line's own thickness and a little over for the soft edge a camera
  // gives it. Three quarters of a space — the figure the stripping uses —
  // lets a beam lying along a line through, and then the patch is filled
  // with a column of beam.
  // Thin against the stave's own spacing, not against the weight the
  // reader reported for it. On a photograph that weight is the blur: it
  // came back as five and six pixels where the lines are two, which let
  // a column of beams through as a column of stave — and a beam repeated
  // the width of a patch is a black bar across the key signature. A
  // stave line is about a tenth of a space; a fifth is generous.
  const thin = Math.min(Math.max(3, Math.round(thick * 2)),
    Math.max(3, Math.round(sp * 0.22)));
  let col;
  try { col = ctx.getImageData(at, y0, 1, bh); } catch { return null; }
  const v = col.data;
  const dark = (k) => k >= 0 && k < bh && v[k * 4] < 170;
  let ink = 0;
  for (let k = 0; k < bh; k++) if (dark(k)) ink++;
  let lines = 0, sum = 0, n = 0;
  // Which rows its lines are actually on, for a caller that has to put
  // them back: knowing is better than measuring, and measuring is what
  // goes wrong — a photographed stave line is grey, not black, and any
  // rule that tells paper from ink by shade will call some of them paper.
  const rows = [];
  for (const l of staff.lines ?? []) {
    const ly = Math.round((l.y ?? l) * scale) - y0;
    if (ly < 1 || ly >= bh - 1) continue;
    lines++;
    let hit = -1;
    for (let r = 0; r <= look && hit < 0; r++) {
      if (dark(ly - r)) hit = ly - r; else if (dark(ly + r)) hit = ly + r;
    }
    if (hit < 0) return null;
    let a = hit; while (dark(a - 1)) a--;
    let b = hit; while (dark(b + 1)) b++;
    if (b - a + 1 > thin) return null;
    ink -= b - a + 1;
    for (let k = a; k <= b; k++) { sum += v[k * 4]; n++; }
    rows.push([a, b]);
  }
  // Anything at all beyond the five lines disqualifies the column. A
  // ledger line is one run of four pixels and a column holding one was
  // let through at twice a line's thickness — repeated the width of a
  // patch it came out as a short black bar under the stave, which is
  // exactly what a ledger line looks like and exactly where a reader
  // would not expect one. Two pixels is grain.
  if (!lines || ink > 2) return null;
  col.shade = n ? sum / n : 255;
  col.rows = rows;
  return col;
}

/**
 * Mend a patch at the head of a stave with the page's own stave.
 *
 * For a page whose marks are carried rather than lifted: nothing redraws
 * the stave afterwards, so the patch has to match the stave the page
 * already has — which bends, and is soft and grey where a drawn line is
 * hard and black. A column of plain stave has all five lines at the
 * heights this page has them, in the shade this page drew them, on the
 * paper this page is printed on, and repeating it across the patch
 * answers all three at once.
 *
 * Plain is the hard part: either side of a key signature is a clef on one
 * hand and a time signature or the first chord on the other, so the
 * search runs outwards from both. The nearest column that is no paler
 * than the middling one — nearest because a photographed stave changes
 * along its length, no paler because the nearest is sometimes the pale
 * tail of a line running out under a clef.
 */
function mendFromPage(ctx, scale, staff, x0, wide, y0, bh) {
  const sp = staff.space * scale;
  const found = [];
  for (let k = 2; k <= Math.round(sp * 8); k++) {
    for (const at of [x0 - k, x0 + wide + k]) {
      const col = plainColumn(ctx, scale, staff, y0, bh, at);
      if (col) found.push(col);
    }
  }
  if (!found.length) return false;
  const middling = [...found].sort((a, b) => a.shade - b.shade)[found.length >> 1].shade;
  const donor = found.find((c) => c.shade <= middling) ?? found[0];
  // The stave's own lines come from one column, so that they meet the
  // page's lines at both ends of the gap and do not wobble across it.
  // The paper between them comes from whichever column is to hand,
  // because one column repeated sixty times is sixty identical columns —
  // a smooth pale slab with a vertical weave, and on a photographed page
  // that reads as a patch from across the room however well its shade is
  // matched. This page has grain; the gap gets the page's own.
  // Its lines are the rows it reported, and nothing else is. Deciding
  // that here by shade is what emptied the gap: a photographed stave line
  // is grey — two hundred and ten against paper at two hundred and
  // thirty — so on a page read at a phone's size every line in the patch
  // came out as paper, and the key signature was left standing in a white
  // band with no stave under it.
  const onLine = new Uint8Array(bh);
  for (const [a, b] of donor.rows ?? []) {
    for (let y = Math.max(0, a); y <= Math.min(bh - 1, b); y++) onLine[y] = 1;
  }
  const made = new ImageData(1, bh);
  for (let x = Math.max(0, x0); x < x0 + wide && x < ctx.canvas.width; x++) {
    for (let y = 0; y < bh; y++) {
      const i = y * 4;
      const v = onLine[y]
        ? donor.data[i]
        : found[(x + y) % found.length].data[i];
      made.data[i] = made.data[i + 1] = made.data[i + 2] = v;
      made.data[i + 3] = 255;
    }
    ctx.putImageData(made, x, y0);
  }
  return true;
}

/**
 * Open a gap in a stave, by pushing everything from `fromX` rightwards.
 *
 * A page in C has no key signature, and a page going to D flat needs room
 * for five flats. On the first system of a chart there is sometimes room
 * between the clef and the time signature to squeeze them into. On the
 * systems after it there is none at all: the clef is followed by the first
 * note about a space later, and `replaceSignature` shrinking five flats
 * into one space draws a smudge where a key should be.
 *
 * So the room is made. Everything from `fromX` to the right edge of the
 * canvas moves right by `by` pixels, the gap it leaves is filled with the
 * page's own paper, and the stave's lines are drawn back across it in the
 * shade they are drawn in just past the gap.
 *
 * Two things this relies on, and the caller has to keep both:
 *
 *   - the same `by` for every stave on the page, or the bar lines of a
 *     brace stop meeting;
 *   - bands that tile rather than overlap, or the strip between two staves
 *     is pushed right twice and the bar line through it comes out in two
 *     pieces.
 *
 * The music ends up further into the right margin than the page printed
 * it. That is where the room comes from, and a photograph has margin.
 */
export function makeRoom(ctx, scale, staff, fromX, by, opts = {}) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const d = Math.round(by);
  const x0 = Math.round(fromX);
  if (!(d > 0) || x0 < 0 || x0 + d >= w) return null;
  const sp = staff.space * scale;
  const y0 = Math.max(0, Math.round(opts.top ?? (staff.top * scale - sp * 5)));
  const y1 = Math.min(h, Math.round(opts.bot ?? (staff.bottom * scale + sp * 5)));
  if (y1 - y0 < 4 || w - x0 - d < 1) return null;

  const strip = ctx.getImageData(x0, y0, w - x0 - d, y1 - y0);
  ctx.putImageData(strip, x0 + d, y0);
  // The paper of this band, not of the page.
  //
  // A photograph is not one shade of white: the Boogie runs from 233 at
  // the top of the page to 225 at the foot, and a gap opened at the foot
  // and filled with the page's own average reads as a pale card stuck on
  // it. So the fill is measured from the strip that was just moved, which
  // is the paper this gap is standing in.
  let light = 0, lit = 0;
  for (let i = 0; i < strip.data.length; i += 4) {
    const v = strip.data[i];
    if (v >= 170) { light += v; lit++; }
  }
  const paper = opts.paper ?? (lit > 64 ? (() => {
    const n = Math.round(light / lit);
    return `rgb(${n},${n},${n})`;
  })() : "#fff");
  const thick = Math.max(1, Math.round((staff.weight ?? 1) * scale));
  const bh = y1 - y0;
  ctx.save();
  if (!(opts.mend === "page" && mendFromPage(ctx, scale, staff, x0, d, y0, bh))) {
    fillWithStave(ctx, scale, staff, x0, d, y0, bh, paper, thick, x0 + d, opts.ink);
  }
  ctx.restore();
  return { from: x0, by: d, top: y0, bot: y1 };
}

/**
 * Fill a patch at the head of a stave: the page's own paper, and the
 * stave's lines across it.
 *
 * The lines are drawn the way `liftStave` draws them — straight, at the
 * rows the reader reports, in the page's own ink at the page's own
 * thickness — and not copied off the page, because `liftStave` redraws
 * every line of every stave it moves, right across the stave, a moment
 * after this runs. A patch carrying the photograph's own bent line reads
 * as a second stave six pixels below the first: that was tried, and on
 * the Boogie every new key signature came out written across two staves.
 *
 * Matching the mover is what matters; whether a photographed stave is
 * better than a drawn one is the mover's question, not this one's.
 */
function fillWithStave(ctx, scale, staff, x0, wide, y0, bh, paper, thick, toward, ink) {
  const sp = staff.space * scale;
  ctx.fillStyle = paper;
  ctx.fillRect(x0, y0, wide, bh);
  // A stave line is about a tenth of a space thick, and the measured
  // weight on a blurred page is the blur — the same guard `liftStave` has.
  const weight = Math.min(Math.max(1, Math.round(sp * 0.14)),
    Math.max(1, Math.round(thick || 1)));
  ctx.fillStyle = ink ?? "#000";
  const across = Math.max(wide, (toward ?? x0) - x0);
  for (const l of staff.lines ?? []) {
    const y = Math.round((l.y ?? l) * scale) - Math.floor(weight / 2);
    if (y + weight < y0 || y > y0 + bh) continue;
    ctx.fillRect(x0, y, across, weight);
  }
}

/** Rub out the old key signature and write the new one in its place. */
export function replaceSignature(ctx, scale, staff, read, signature, weight, shade = null,
  opts = {}) {
  /**
   * What to rub out with, and what to draw in.
   *
   * Black on white, on a page that is black on white. A photograph is
   * neither: its paper came back at 252 on the one this was tried on and
   * its ink at 167, so a signature rubbed out with #fff left a white card
   * at the head of every stave, and the sharps drawn on it stood out
   * blacker than every other mark on the page — a new signature that
   * announced itself as new.
   *
   * The caller measures both off the page it is holding and passes them
   * in. Nobody who has a white page has to.
   */
  const paper = shade?.paper ?? "#fff";
  const ink = shade?.ink ?? "#000";
  const space = staff.space;
  const from = read.keyX - space * 0.45;

  // What it wants, and what there is.
  //
  // One sharp becomes six flats on the way from G to G flat, and the room a
  // single sharp was printed in is a sixth of what six flats would like. The
  // box was cut to what the new signature wanted, so it rubbed out the time
  // signature beside it and reached on into the first bar, and a key change
  // that deletes the music is worse than one that is tight to read.
  //
  // So it takes the room there is — up to the time signature, or up to the
  // first note when there is none — and sets the accidentals closer together
  // to fit. Six flats where one sharp stood are cramped. They are also all
  // there, and so is the bar after them.
  //
  // Closer together is not enough on its own. Six flats set at a sixth of
  // their own width are six flats printed on top of one another, which is
  // a black smudge where the key used to be. So they are drawn smaller as
  // well as closer, by the same fraction: six small flats in a row say
  // what the key is, and a smudge does not.
  const least = read.keyW + space * 0.9;
  const room = Math.max(least, (read.nextX ?? read.musicStartX) - from);
  const want = Math.max(least, signature.count * space * 0.95 + space * 0.5);
  const shrink = Math.max(0.33, Math.min(1, room / want));
  const size = space * shrink;
  const width = Math.max(least, Math.min(want * shrink, room));
  const pitch = signature.count > 1
    ? Math.min(space * 0.92, (width - size * 0.95) / (signature.count - 1))
    : space * 0.92;
  // Whole pixels, and the same whole pixels for both.
  //
  // The rubbing was cut on the fraction and the lines put back on the
  // round, so wherever the two disagreed a column came out white with no
  // line drawn over it: a one-pixel break through all five lines, just
  // after the key signature, on every system of the page.
  /**
   * And what is rubbed out is the room the old signature had, not the
   * room the new one needs.
   *
   * The box was cut to `width`, which is sized to the new signature and
   * floored at `read.keyW` — the width of the old one *as it was read*.
   * On a photograph a three-sharp signature is three hairlines against a
   * clef, and when only the first of them is made out, `keyW` is one
   * sharp wide. One sharp's worth is rubbed out, three are drawn, and
   * the two the reader missed are still standing: six sharps at the head
   * of every stave where the page has three. The hymn the worship team
   * sent did exactly that, and the key came out "완전 이상".
   *
   * The space between the clef and whatever comes next — the time
   * signature, or the first note where there is none — belongs to the
   * key signature whatever was read of it. That is `room`, and it is
   * already trusted as the most the new signature may take, so it is no
   * less safe to rub out. The new accidentals are still laid out inside
   * `width`, so nothing about how they are drawn changes.
   */
  const x0 = Math.round(from * scale);
  const wide = Math.round(Math.max(width, room) * scale);
  const y0 = Math.round((staff.top - space * 2.2) * scale);
  const high = Math.round((staff.bottom - staff.top + space * 4.4) * scale);
  /**
   * And the lines put back in the weight they are drawn in just to the right
   * of here, not the weight the reader measured.
   *
   * The stave's weight rounds to a single pixel on a chart whose lines are
   * printed as a black row with a grey one against it. Drawn at that, the
   * stave under the new key signature came back lighter than the rest of
   * the stave beside it.
   */
  const thick = weight ?? (() => {
    const reck = Math.max(1, Math.round(staff.weight * scale));
    // Reading the canvas can fail — a tainted one, a context that has lost
    // its backing — and a key signature drawn a shade light is nothing
    // beside a page that will not move at all. Whatever happens here, the
    // reckoned weight is a good enough answer.
    try {
      const at = Math.max(0,
        Math.min(ctx.canvas.width - 1, x0 + wide + Math.round(space * 0.4 * scale)));
      const seen = [];
      for (const l of staff.lines) {
        const y = Math.round(l.y * scale);
        if (!(y >= 1) || y >= ctx.canvas.height - 1) continue;
        const col = ctx.getImageData(at, Math.max(0, y - 6), 1, 13).data;
        const dark = (k) => k >= 0 && k < 13 && col[k * 4] < 215;
        if (!dark(6)) continue;
        let t = 6; while (dark(t - 1)) t--;
        let b = 6; while (dark(b + 1)) b++;
        seen.push(b - t + 1);
      }
      seen.sort((a, b) => a - b);
      const got = seen.length ? seen[seen.length >> 1] : reck;
      return Math.max(reck, Math.min(reck + 2, got));
    } catch {
      return reck;
    }
  })();
  ctx.save();
  // A page whose marks are carried has nothing redrawing its stave after
  // this, so the patch is mended with the page's own stave instead of a
  // drawn one. A page whose band is lifted has `liftStave` coming along
  // behind to draw every line straight across the stave, and a patch
  // carrying the photograph's bend would sit six pixels under it.
  if (opts.mend === "page" && rubBetweenLines(ctx, scale, staff, x0, wide, y0, high)) {
    ctx.fillStyle = "#000";
    const lift0 = read.kind === "bass" ? 2 : 0;
    const degs = (signature.kind === "sharp" ? SHARP_DEGREES : FLAT_DEGREES)
      .slice(0, signature.count);
    degs.forEach((deg, i) => {
      drawAccidental(ctx, signature.kind, from + size * 0.5 + i * pitch,
        staff.bottom - (deg - lift0) * staff.half, size, scale, ink);
    });
    ctx.restore();
    return degs.length;
  }
  ctx.fillStyle = paper;
  ctx.fillRect(x0, y0, wide, high);
  // The lines go back across the whole head of the stave, not just the box.
  //
  // The page's own line is drawn with soft edges — three rows of 64, 0 and
  // 191 — and the one put back is a hard bar of three black rows a shade
  // higher. Wherever a strip of the original survived between two redrawn
  // stretches it read lighter, and two of them did: a few pixels at each
  // end of the key signature, on every system of the page. The box was cut
  // to what the signature needs, which is not where the music starts.
  //
  // Drawing the lines from the stave's own edge to where the band begins
  // leaves no strip of the original between them, and adds no ink anywhere
  // the lines were not already: the clef and the time signature are drawn
  // over the lines, not instead of them.
  // As far as the music, when there is nothing in between.
  //
  // The page's own line is soft — three rows of 64, 0 and 191 — and the one
  // put back is a hard bar of three black rows. Wherever a strip of the
  // original survives between two redrawn stretches it reads lighter, and
  // one did: the box is cut to what the signature needs, which stopped four
  // pixels short of where the moved band begins, on every system.
  //
  // Only over empty stave. Where a time signature stands between the key
  // and the music the box stops at it, because drawing anything across it
  // is how this used to rub it out.
  const toward = read.nextX !== undefined && read.nextX < read.musicStartX
    ? x0 + wide
    : Math.max(x0 + wide, Math.round(read.musicStartX * scale));
  // Each row of each line in the shade it is drawn in just past the patch,
  // rather than a black bar the reckoned weight. A stave redrawn heavier
  // than the stave it runs into is as plain to see as one redrawn lighter.
  //
  // Asked of plain stave, and of more than one column of it.
  //
  // One column was read, a little past the box, and the rows of it darker
  // than paper were taken for the line. On the first system of a chart
  // that column stands in the time signature: a solid glyph taller than
  // the window, so every row of the window read as ink and each of the
  // five lines went back as a thirteen-row black bar. The key signature
  // came out a black ladder with the sharps sitting on top of it, on both
  // staves of the brace. "첫페이지가 또 불안하네."
  //
  // So the run is followed from the line's own row outwards, which is what
  // a line is, and a run too tall to be one — a time signature, a
  // notehead, a stem crossing — is passed over for the next column along.
  const shades = (l) => {
    const y = Math.round(l.y * scale);
    const top0 = y - 6;
    const cap = Math.max(2, Math.round(space * 0.5 * scale));
    const got = [];
    if (top0 >= 0 && top0 + 13 <= ctx.canvas.height) {
      for (let k = 1; k <= 16; k++) {
        const at = toward + Math.round(space * 0.6 * k * scale);
        if (at < 0 || at >= ctx.canvas.width) break;
        let col;
        try { col = ctx.getImageData(at, top0, 1, 13).data; } catch { break; }
        if (col[6 * 4] >= 215) continue;
        let t = 6; while (t > 0 && col[(t - 1) * 4] < 215) t--;
        let b = 6; while (b < 12 && col[(b + 1) * 4] < 215) b++;
        if (b - t + 1 > cap) continue;
        const rows = [];
        for (let i = t; i <= b; i++) rows.push([top0 + i, col[i * 4]]);
        got.push(rows);
      }
    }
    if (got.length) {
      got.sort((a, b) => a.length - b.length);
      return got[got.length >> 1];
    }
    const top = Math.round(l.y * scale - thick / 2);
    return Array.from({ length: thick }, (_, k) => [top + k, 0]);
  };
  for (const l of staff.lines) {
    for (const [y, v] of shades(l)) {
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x0, y, toward - x0, 1);
    }
    ctx.fillStyle = "#000";
  }
  const lift = read.kind === "bass" ? 2 : 0;
  const degrees = (signature.kind === "sharp" ? SHARP_DEGREES : FLAT_DEGREES).slice(0, signature.count);
  degrees.forEach((deg, i) => {
    const cx = from + size * 0.5 + i * pitch;
    const cy = staff.bottom - (deg - lift) * staff.half;
    drawAccidental(ctx, signature.kind, cx, cy, size, scale, ink);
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
    // And how wide the whole run is, not just where its middle is. A double
    // bar's two lines are closer together than a stave space, so they come
    // back as one run — and a rubbing cut two pixels either side of that
    // run's middle lands between them and takes neither. Both then travel
    // with the music: "겹세로줄은 같이 올라가거나 내려감."
    return { at: mid / scale, x0: r.x0 / scale, x1: r.x1 / scale,
      y0: y0 / scale, y1: y1 / scale };
  });
}


/**
 * The bar lines, and not the stems that look exactly like them.
 *
 * A bar line is a column of ink spanning the stave. So is a stem, when a
 * beamed group hangs low notes under a high beam — and on a small, densely
 * set chart that is most of them. Six stems of one group were taken for bar
 * lines, and each had its column cut out of the music that was about to
 * move and a bar line drawn back over the gap. That is what shredded the
 * beams.
 *
 * Two things tell them apart, and neither is the column itself.
 *
 * A bar line closes the stave and stops: nothing of it carries on above the
 * top line. A stem carries on, because it is reaching for its beam — a
 * space and a half to three spaces of it, measured on the chart this was
 * found on, against seven hundredths of a space for every real bar line on
 * the page. The exception is a piano brace, whose bar line carries on all
 * the way down to the stave below, so what is rejected is a column that
 * leaves the stave and then stops in mid-air.
 *
 * And a stem has a notehead at its foot, where a bar line has nothing
 * beside it at all. That catches the stems whose beam lies inside the
 * stave, which never leave it.
 */
export function barlinesOf(data, w, h, scale, staff, limit, notes = []) {
  const ink = (x, y) => y >= 0 && y < h && data[(y * w + x) * 4] < 128;
  const top = Math.round(staff.top * scale);
  const ceiling = Math.round((limit.top ?? staff.top) * scale);
  // How far above the top line the column carries on. A bar line stops at
  // the stave; a stem carries on to its beam. The exception is the bar line
  // of a piano brace, which carries on all the way to the stave above — so
  // what is rejected is a column that leaves the stave and then stops in
  // mid-air, which only a stem does.
  // How far the column itself carries on above the top line.
  //
  // Joined to the stave, not merely somewhere above it: a slur or a tie
  // passes over a bar line a space and a half up, with paper in between,
  // and counting that rubbed out half the real bar lines on the page. One
  // blank row is allowed through, because a stem meets its beam across the
  // top line's own soft edge.
  const above = (bar) => {
    const x = Math.round(bar.at * scale);
    let up = 0, blank = 0;
    for (let k = 1; top - k >= ceiling; k++) {
      if (ink(x, top - k)) { up = k; blank = 0; continue; }
      if (++blank > 1) break;
    }
    return { up: up / (staff.space * scale), reached: top - up <= ceiling + 1 };
  };
  return findBarlines(data, w, h, scale, staff, limit).filter((bar) => {
    if (notes.some((n) => Math.abs(n.x + n.w / 2 - bar.at) < staff.space * 0.8)) return false;
    const { up, reached } = above(bar);
    return up <= 0.3 || reached;
  });
}

// ============================================================
// Scores whose notes are drawn rather than set
// ============================================================

/**
 * Every filled shape on a page, in the page's own coordinates with y down.
 *
 * Some scores have no music font at all. A chart from SongSelect is built in
 * a browser by jsPDF: the words and the chord symbols are text, and the
 * stave, the notes, the clef and the key signature are drawn — a notehead is
 * a filled ellipse of twenty-five points, not a glyph. The whole of the
 * reader above looks for glyphs and finds none, and reports that the notes
 * are not glyphs, which is true and useless.
 *
 * They are still exactly where they are. A shape has a size and a place, and
 * that is all a notehead has ever needed to be read: a notehead is an
 * ellipse about one space tall and a third as wide again, sitting on a step
 * of a stave. So the page is walked a second way, through its drawing
 * operations, keeping the transform stack so each shape can be put back into
 * page coordinates.
 */
/**
 * How many pixels of picture there are behind a point of page.
 *
 * A photographed page is a picture laid on a page of some size in points,
 * and the two have nothing to do with each other: the chart the worship
 * team sent is a five-hundred-pixel picture on a page eight hundred
 * points wide, so every point of it is six tenths of a pixel and a chord
 * letter five points tall is three pixels of photograph. Rendering that
 * at three pixels to the point makes a letter fifteen pixels tall which
 * can be measured, boxed, squashed and matched against every letter in
 * the alphabet, and none of it means anything: the information is not
 * there and no amount of rendering puts it back.
 *
 * The report said "read at 2526 by 2067" and that was the canvas. It is
 * the number I went looking for the fault with, and it sent me looking
 * in the wrong place for an afternoon.
 *
 * Returns null for a page with no picture on it, which is a page that
 * has its drawing instead and does not need asking.
 */
export function pictureOf(opList, OPS, pageWidth, pageHeight) {
  if (!opList || !OPS || !(pageWidth > 0)) return null;
  let best = null;
  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    if (fn !== OPS.paintImageXObject && fn !== OPS.paintJpegXObject
      && fn !== OPS.paintInlineImageXObject) continue;
    const args = opList.argsArray[i] ?? [];
    const w = typeof args[1] === "number" ? args[1] : args[0]?.width;
    const h = typeof args[2] === "number" ? args[2] : args[0]?.height;
    if (!(w > 0) || !(h > 0)) continue;
    if (!best || w * h > best.w * best.h) best = { w, h };
  }
  if (!best) return null;
  // Across the page, because a picture of a page is laid across it: the
  // height can be anything if somebody cropped the staves off the bottom.
  //
  // And in dots to the inch as well, because that is the number a player
  // can do something about. A page is seventy-two points to the inch
  // whatever is printed on it, so the same measure that says a letter is
  // nine pixels tall says the photograph of it is a hundred and seventy
  // dots to the inch, and anybody who has ever scanned anything knows
  // what to do with that.
  return { ...best, fine: best.w / pageWidth, dpi: (best.w / pageWidth) * 72 };
}

export function shapesOf(opList, OPS, pageHeight) {
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const out = [];
  let pending = null;
  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i], args = opList.argsArray[i];
    if (fn === OPS.save) stack.push(ctm.slice());
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, args);
    else if (fn === OPS.constructPath) {
      const cmds = args[0], coords = args[1];
      const xs = [], ys = [];
      let k = 0;
      for (const cmd of cmds) {
        // A rectangle is four numbers that are not two points: x, y, then a
        // width and a height. Read as points it puts the shape's corner at
        // the origin and every stave line comes back the height of the page.
        if (cmd === OPS.rectangle) {
          const [x, y, rw, rh] = [coords[k], coords[k + 1], coords[k + 2], coords[k + 3]];
          const a = at(ctm, x, y), b = at(ctm, x + rw, y + rh);
          xs.push(a[0], b[0]); ys.push(a[1], b[1]);
          k += 4;
        } else {
          const take = cmd === OPS.moveTo || cmd === OPS.lineTo ? 2
            : cmd === OPS.curveTo ? 6
            : cmd === OPS.curveTo2 || cmd === OPS.curveTo3 ? 4 : 0;
          for (let j = 0; j < take; j += 2) {
            const q = at(ctm, coords[k + j], coords[k + j + 1]);
            xs.push(q[0]); ys.push(q[1]);
          }
          k += take;
        }
      }
      if (!xs.length) { pending = null; continue; }
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      // Whether the outline bends. A notehead is an ellipse and a stave
      // line is a rectangle, and counting commands cannot tell them apart
      // across engravers — one draws an ellipse in four curves, another in
      // more. Having any curve at all is the thing they share.
      pending = { x: Math.min(...xs), x1: Math.max(...xs),
        ty: pageHeight - y1, ty1: pageHeight - y0,
        curved: cmds.some((cmd) => cmd === OPS.curveTo || cmd === OPS.curveTo2 || cmd === OPS.curveTo3) };
    } else if (pending && (fn === OPS.fill || fn === OPS.eoFill || fn === OPS.fillStroke
      || fn === OPS.eoFillStroke || fn === OPS.closeFillStroke || fn === OPS.closeEOFillStroke
      // Stroked as well as filled. The rule after a held syllable is a line
      // somebody drew rather than a shape they filled, and left out of this
      // it is left out of everything that keeps still — so the words stay
      // and the line under them walks off a step.
      || fn === OPS.stroke || fn === OPS.closeStroke)) {
      out.push({ ...pending, w: pending.x1 - pending.x, h: pending.ty1 - pending.ty,
        mid: (pending.ty + pending.ty1) / 2,
        stroked: fn === OPS.stroke || fn === OPS.closeStroke });
      pending = null;
    }
  }
  return out;
}

/** A notehead: an ellipse about a space tall and half again as wide. */
const looksLikeHead = (sh, space) =>
  !sh.stroked && sh.h > space * 0.68 && sh.h < space * 1.3 &&
  sh.w / sh.h > 1.05 && sh.w / sh.h < 1.85 &&
  sh.curved;

/**
 * Read a stave whose music is drawn, not set.
 *
 * The clef gives itself away by its size: a treble clef is seven spaces tall
 * and hangs below the bottom line, a bass clef is half that and sits in the
 * top half. Nothing else at the head of a stave is that big.
 *
 * What follows it, up to the first note, is the key signature and then the
 * time signature. They are told apart by shape rather than by drawing: a
 * time signature is two marks at the same x, one above the other, and an
 * accidental is alone where it stands.
 */
export function readDrawnStaff(staff, shapes, staves) {
  const sp = staff.space;
  const mine = shapes
    .filter((sh) => nearestStaff(staves, sh.mid).staff === staff)
    .sort((a, b) => a.x - b.x);
  // Within reach of the stave. A tempo mark is a note and a number set well
  // above it, and its notehead read as a note put a ledger ladder up the
  // page while its stem was counted into the key signature — three sharps
  // on a chart in one, and a system transposed to the wrong key.
  const near = (sh, spaces) => sh.mid > staff.top - sp * spaces && sh.mid < staff.bottom + sp * spaces;
  const heads = mine.filter((sh) => looksLikeHead(sh, sp) && near(sh, 4));
  if (!heads.length) return null;
  const firstHead = heads.reduce((a, b) => (b.x < a.x ? b : a));

  const clef = mine.find((sh) => sh.x < firstHead.x && sh.h > sp * 4.6 && sh.w < sp * 4);
  if (!clef) return null;
  const kind = clef.h > sp * 5.6 || clef.ty1 > staff.bottom + sp * 0.6 ? "treble" : "bass";

  const between = mine.filter((sh) => sh.x > clef.x1 - sp * 0.2 && sh.x < firstHead.x - sp * 0.3
    && sh.h > sp * 0.9 && sh.h < sp * 3.4 && !looksLikeHead(sh, sp) && near(sh, 1.6));
  const columns = [];
  for (const sh of between) {
    const last = columns[columns.length - 1];
    if (last && Math.abs(sh.x - last[0].x) < sp * 0.5) last.push(sh);
    else columns.push([sh]);
  }
  // A column of two stacked marks is a time signature, not two accidentals.
  const marks = columns.filter((col) => col.length === 1).map((col) => col[0]);

  const base = BOTTOM[kind];
  const lift = kind === "bass" ? 2 : 0;
  let signature = { kind: "none", count: 0 };
  if (marks.length) {
    const first = Math.round(degreeOf(staff, marks[0].mid)) + lift;
    const sharp = Math.abs(first - SHARP_DEGREES[0]) < Math.abs(first - FLAT_DEGREES[0]);
    signature = { kind: sharp ? "sharp" : "flat", count: marks.length };
  }

  const fixed = mine.filter((sh) => sh.x < firstHead.x - sp * 0.3 && sh.h > sp * 0.8);
  const last = fixed[fixed.length - 1];
  // Never past the first note. The band starts after whatever is set at the
  // head of the stave, and that was taken as "after the right-hand edge of
  // the last of them" — but a mark can begin before the first note and reach
  // well past it, and then the band began in the middle of the first bar and
  // the notes in front of it were left exactly where they were. Reported as
  // "-2로 해보니까 3번째 음부터 적용됨": three notes of each system standing
  // still while the rest of the line moved, with a beam stretched between.
  const musicStartX = Math.min(
    last ? Math.max(last.x1 + sp * 0.35, firstHead.x - sp * 1.6) : firstHead.x - sp * 1.2,
    firstHead.x - sp * 0.5);

  const altered = new Set(signatureLetters(signature));
  const notes = heads.filter((sh) => sh.x >= musicStartX - sp).map((sh) => {
    const degree = Math.round(degreeOf(staff, sh.mid));
    const dn = base + degree;
    const letter = LETTERS[((dn % 7) + 7) % 7];
    return { x: sh.x, ty: sh.mid, w: sh.w, degree, letter,
      octave: Math.floor(dn / 7),
      alter: altered.has(letter) ? (signature.kind === "sharp" ? 1 : -1) : 0 };
  }).sort((a, b) => a.x - b.x);

  // A stacked column is a time signature, and it is where the room for a new
  // key signature runs out.
  const stacked = columns.filter((col) => col.length > 1);
  const keyEndX = marks.length ? marks[marks.length - 1].x1 : clef.x1;
  const nextX = stacked.length
    ? Math.max(keyEndX, stacked[0][0].x - sp * 0.25) : musicStartX;

  return { clef: { x: clef.x, w: clef.w, font: null }, kind, signature, firstHead, musicStartX, nextX,
    accidentalCode: null, keyX: marks.length ? marks[0].x : clef.x1 + sp * 0.3,
    keyW: marks.length ? marks[marks.length - 1].x1 - marks[0].x : 0,
    notes, drawn: true };
}

/** Marks that stay put on a drawn stave: rests, which live inside the stave. */
export function drawnFurniture(staff, shapes, staves) {
  const sp = staff.space;
  // The rules a lyric is written on: the long thin line after a held
  // syllable and the dash between two of them. They belong to the words,
  // not to the notes, and a word that keeps still with its underline a step
  // below it looks like a different kind of mistake. A ledger line is the
  // same shape, so the test is distance: these sit well clear of the stave,
  // where no ledger line on a lead sheet ever gets to.
  const rules = shapes.filter((sh) =>
    nearestStaff(staves, sh.mid).staff === staff &&
    sh.h < sp * 0.3 && sh.w > sp * 0.8 && sh.w < sp * 30 &&
    (sh.mid > staff.bottom + sp * 2.2 || sh.mid < staff.top - sp * 2.2))
    .map((sh) => ({ x: sh.x, ty: sh.mid, w: sh.w, size: sp * 0.6, text: false }));

  return rules.concat(shapes.filter((sh) =>
    nearestStaff(staves, sh.mid).staff === staff &&
    !looksLikeHead(sh, sp) &&
    // Wide enough to be a rest and not a stem. A stem is a tenth of a space
    // across and two or three tall, which is a rest's height exactly — pin
    // one and the note goes without it, leaving the beam hanging off a stub.
    sh.w > sp * 0.35 && sh.w < sp * 1.6 && sh.h > sp * 1.1 && sh.h < sp * 3.4 &&
    sh.ty > staff.top - sp * 0.8 && sh.ty1 < staff.bottom + sp * 0.8)
    .map((sh) => ({ x: sh.x, ty: sh.mid, w: sh.w, size: sh.h, text: false })));
}

/**
 * Noteheads whose position was a guess, put where the ink says they are.
 *
 * A PDF does not have to draw one note at a time. Finale draws a beamed
 * group with a single show-text operation — "œ œ œœœ" — and pdf.js reports
 * that as one item with one position, so every notehead in it comes back at
 * the run's own baseline, evenly spaced across its width. On the chart this
 * was written for that is a third to a half of the notes on every stave:
 * read as a row of notes at one pitch, in the wrong places.
 *
 * Everything downstream believes those positions. The ledger lines of a note
 * at the wrong height are rubbed off the wrong rows, and the box that keeps
 * an accidental is cut out of the wrong place — which is why a page that
 * moved correctly in every other respect came back with its beams shredded
 * and slices taken out of its noteheads.
 *
 * The page itself knows better. A notehead is the one solid thing of its
 * size on a stave, and the finder written for photographs finds it on a
 * rendered page without any trouble at all. So the glyph says *that* there
 * is a note and roughly where along the stave; the ink says where it sits.
 *
 * Only the guessed ones are moved, and only onto ink that no properly
 * placed glyph has already claimed.
 */
export function placeRuns(data, w, h, scale, staves, glyphs, music) {
  if (!music?.musicFont) return 0;
  const head = (g) => isHead(music, g);

  // A run that does not start with a notehead is one piece of drawing.
  //
  // What is lost in a run is the places of the chunks pdf.js joined
  // together, and it joins them because they follow one another along a
  // line — which is what a row of noteheads does. A rest and its dot are
  // written in one go, so the dot really is at the rest's own height, and
  // treating it as a guess sent it up a step on its own while the rest
  // stayed where it belonged.
  const first = new Map();
  for (const g of glyphs) if (g.run !== undefined && !first.has(g.run)) first.set(g.run, g);
  for (const g of glyphs) if (g.guessed && !head(first.get(g.run))) g.guessed = false;

  if (!glyphs.some((g) => g.guessed && head(g))) return 0;

  let put = 0;
  for (const staff of staves) {
    const mine = glyphs.filter((g) => head(g) && nearestStaff(staves, g.ty).staff === staff);
    const loose = mine.filter((g) => g.guessed);
    if (!loose.length) continue;
    const ink = findHeads(data, w, h, scale, staff);
    if (!ink.length) continue;

    // The notes that came out of the file one at a time are right already,
    // and the ink under them is spoken for.
    const taken = new Set();
    for (const g of mine) {
      if (g.guessed) continue;
      let best = null, away = staff.space * 0.8;
      for (const hd of ink) {
        const d = Math.abs(hd.x - (g.x + g.w / 2));
        if (!taken.has(hd) && d < away) { away = d; best = hd; }
      }
      if (best) taken.add(best);
    }

    // And a width that means something: the guessed one is the run's width
    // shared out, which is whatever the spacing happened to be.
    const widths = mine.filter((g) => !g.guessed).map((g) => g.w).sort((a, b) => a - b);
    const width = widths.length ? widths[widths.length >> 1] : staff.space * 1.2;

    // Closest pair first, so a note does not take the ink of its neighbour
    // when the neighbour is nearer to it.
    const pairs = [];
    for (const g of loose) {
      for (const hd of ink) {
        if (taken.has(hd)) continue;
        const d = Math.abs(hd.x - (g.x + g.w / 2));
        if (d <= staff.space * 1.6) pairs.push({ g, hd, d });
      }
    }
    pairs.sort((a, b) => a.d - b.d);
    const done = new Set();
    for (const { g, hd, d } of pairs) {
      if (done.has(g) || taken.has(hd)) continue;
      done.add(g); taken.add(hd);
      g.w = width;
      g.x = hd.x - width / 2;
      g.ty = hd.ty;
      g.guessed = false;
      put++;
    }
  }
  return put;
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
/**
 * One page, one key signature.
 *
 * Every stave of a system is written in the same key, and every system on
 * the page normally is too, so these are not twelve readings of twelve
 * things — they are twelve readings of one thing, and they can hold each
 * other up. On a photograph they have to. A lone sharp standing after the
 * clef and a crotchet standing after the clef are the same width, the same
 * height and at the same place on the stave, and no amount of measuring
 * one of them settles which it is. Nine staves saying the same thing
 * settles it.
 *
 * It costs the case where the key changes half way down a page, which is
 * rare, against a wrong key on three staves of every page, which was
 * happening every time.
 *
 * And a stave that read nothing does not get a vote against one that read
 * something. Every stave counted the same, so "no accidentals" — which is
 * what the reader says both when a page really is in C and when it could
 * not make sense of what stands after the clef — was winning ties against
 * staves that had actually seen a sharp. On a hand-copied page of the
 * user's own, three staves of seven read one sharp, one misread a flat and
 * three read nothing; nothing won, the page was called C major, and a song
 * in G was moved to D.
 *
 * Seeing a mark and naming it is evidence. Seeing nothing is the absence
 * of evidence, and the two do not weigh the same. So the staves that named
 * something are counted among themselves first, and the page is only in C
 * when not one stave on it named an accidental.
 *
 * Two staves, though, not one: a single stave saying sharp against six
 * saying nothing is more likely to be a notehead that measured like a
 * sharp than a key signature six staves missed. One stave is a reading;
 * two agreeing is a signature. A page with only one stave read on it has
 * nothing to agree with and is taken at its word.
 */
export function agreeSignature(read) {
  const votes = new Map();
  for (const r of read) {
    if (!r.signature) continue;
    const as = `${r.signature.kind}:${r.signature.count}`;
    votes.set(as, (votes.get(as) ?? 0) + 1);
  }
  const lone = read.filter((r) => r.signature).length < 2;
  let agreed = null, agree = 0;
  for (const [as, n] of votes) {
    if (as === "none:0") continue;
    if (n > agree) { agreed = as; agree = n; }
  }
  if (agreed && agree < 2 && !lone) { agreed = null; agree = 0; }
  if (!agreed && votes.get("none:0")) { agreed = "none:0"; agree = votes.get("none:0"); }
  return { agreed, agree };
}

/**
 * Move everything a stave's music is made of, by lifting the band.
 *
 * The other engine moves noteheads. On a page the file describes that is
 * no limitation, because the file says "this is a beam" and a beam is
 * moved by adding a number to it; on a photograph there is no such
 * sentence, so the head is rubbed out, drawn again a step higher, and
 * the stem it was on and the beam over it stay exactly where they were.
 * On a melody line that is nearly invisible. On the user's Touchdown
 * Boogie, a piano score of continuous beamed runs, it leaves the page
 * worse than it found it: every head a step out of the beam it hangs
 * from, every beam at the old pitch.
 *
 * What makes this possible at all is that a transposition moves every
 * note by the same number of degrees. A major second up is one degree
 * for every note on the page, whatever it is spelt; so is a minor third
 * down. Which means the music does not need taking apart into notes,
 * stems and beams and moving piece by piece. It can be slid, whole, by
 * that one distance — beams, stems, flags, accidentals, dots, ties and
 * slurs together, in the page's own ink, never redrawn.
 *
 * What may not slide is what the stave is rather than what is on it: its
 * five lines, its bar lines, the clef and signature at the front, and
 * the lettering, which is the lyrics, the dynamics, the fingering and
 * the chord symbols. Those four are what this keeps; everything else in
 * the band goes up or down by the lift.
 *
 * `plain` is the page cleaned to black and white, which decides what is
 * ink; the pixels moved are the photograph's own, out of the canvas, so
 * the music keeps the paper it was printed on.
 */
/** Pixels of photograph to a stave space before the page's own ink is
 * worth carrying rather than redrawing. */
export const CARRIABLE = 10;

export function liftStave(ctx, plain, w, h, scale, staff, steps, words = [], front = null,
  thick = 1, shade = null) {
  const lift = Math.round(steps * staff.half * scale);
  if (!lift) return 0;
  const y0 = Math.max(0, Math.round((staff.top - staff.space * 4.5) * scale));
  const y1 = Math.min(h - 1, Math.round((staff.bottom + staff.space * 4.5) * scale));
  const x0 = Math.max(0, Math.round(staff.x0 * scale));
  const x1 = Math.min(w - 1, Math.round(staff.x1 * scale));
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw < 20 || bh < 20) return 0;
  const sp = staff.space * scale;
  const dark = (x, y) => plain[(y * w + x) * 4] < 128;

  const stays = new Uint8Array(bw * bh);
  const mark = (x, y) => { stays[(y - y0) * bw + (x - x0)] = 1; };
  const kept = (x, y) => stays[(y - y0) * bw + (x - x0)] === 1;

  // The front of the stave: the clef, the signature and the time, which
  // the mover has already rewritten by the time this runs.
  const head = Math.min(x1, Math.round((front ?? staff.x0 + staff.space * 3.5) * scale));
  for (let x = x0; x <= head; x++) for (let y = y0; y <= y1; y++) mark(x, y);

  /**
   * The stave's own lines, found rather than taken on trust.
   *
   * The reader gives a line's place as the middle of the rows it came
   * out of, which on a photograph whose lines are six or eight pixels
   * thick is several pixels from where any particular column's ink
   * actually is — on the hymn the worship team sent, up to eight. Two
   * rows either side of the nominal place then miss the line entirely,
   * nothing is kept, and the whole stave goes up with the music. So
   * each column is asked where its own line is, within a third of a
   * space of where it was said to be.
   *
   * And only where the ink is the line: a stem crossing one goes on
   * through it, and keeping the row across would leave a row of every
   * stem behind at the old pitch. Those gaps are drawn in afterwards.
   */
  // Thin, as this page draws thin. A stave line is a tenth of a space
  // on an engraved page and more than half of one on the hymn the
  // worship team sent, which is a five-hundred-pixel photograph shown
  // five times its own size: its lines come out eighteen pixels where
  // its spaces are thirty-one. A fixed fraction of a space called those
  // lines thick, kept none of them, and sent the whole stave up with
  // the music. What the page says its own lines are is the measure.
  const thin = Math.min(Math.round(sp * 0.75),
    Math.max(3, Math.round((staff.weight ?? thick ?? 1) * scale * 1.5)));
  const look = Math.max(2, Math.round(sp * 0.33));
  const found = [];
  for (const l of staff.lines ?? []) {
    const ly = Math.round((l.y ?? l) * scale);
    const seen = [];
    for (let x = x0; x <= x1; x++) {
      let hit = -1;
      for (let r = 0; r <= look && hit < 0; r++) {
        if (ly - r >= y0 && dark(x, ly - r)) hit = ly - r;
        else if (ly + r <= y1 && dark(x, ly + r)) hit = ly + r;
      }
      if (hit < 0) continue;
      let a = hit; while (a > y0 && dark(x, a - 1)) a--;
      let z = hit; while (z < y1 && dark(x, z + 1)) z++;
      if (z - a + 1 > thin) continue;
      for (let y = a; y <= z; y++) mark(x, y);
      seen.push((a + z) / 2);
    }
    seen.sort((a, b) => a - b);
    found.push(seen.length ? seen[seen.length >> 1] : ly);
  }

  // The bar lines, which are a narrow run of ink from the top line to
  // the bottom one and belong to the stave, not to the music.
  const top = Math.round(staff.top * scale), bot = Math.round(staff.bottom * scale);
  for (let x = x0; x <= x1; x++) {
    let run = 0;
    for (let y = top; y <= bot; y++) if (dark(x, y)) run++;
    if (run < (bot - top) * 0.9) continue;
    // The column itself and the one either side, and no wider: a bar
    // line is a line, and a wide skirt round it freezes whatever note
    // happens to stand against it.
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      if (xx < x0 || xx > x1) continue;
      for (let y = Math.max(y0, top - 2); y <= Math.min(y1, bot + 2); y++) {
        if (dark(xx, y)) mark(xx, y);
      }
    }
  }

  // And the lettering, which the page has already been asked about.
  for (const wd of words) {
    const a = Math.max(x0, Math.round((wd.x - staff.space * 0.2) * scale));
    const z = Math.min(x1, Math.round((wd.x + wd.w + staff.space * 0.2) * scale));
    const u = Math.max(y0, Math.round((wd.ty - staff.space * 0.2) * scale));
    const d = Math.min(y1, Math.round((wd.ty + wd.h + staff.space * 0.2) * scale));
    for (let y = u; y <= d; y++) for (let x = a; x <= z; x++) mark(x, y);
  }

  const band = ctx.getImageData(x0, y0, bw, bh);
  const was = new Uint8ClampedArray(band.data);
  const take = (x, y, to) => {
    const from = ((y - y0) * bw + (x - x0)) * 4;
    for (let c = 0; c < 3; c++) band.data[to + c] = was[from + c];
    band.data[to + 3] = 255;
  };

  /**
   * Where a mark has left, the page's own paper, taken from beside it.
   *
   * One grey for the whole band leaves the band showing: a photograph is
   * lit from one side, and a page the shadow runs across is three or
   * four greys from top to bottom, so an emptied band filled with the
   * average of it comes out as a rectangle somebody has painted over. On
   * the hymn the worship team sent, which is shadowed down its left
   * edge, every stave got one. The paper nearest the mark in its own
   * column is the paper that was under the mark.
   */
  const reach = Math.round(sp * 3);
  const paperAt = (x, y, to) => {
    for (let r = 1; r <= reach; r++) {
      const up = y - r, dn = y + r;
      if (up >= y0 && !dark(x, up)) { take(x, up, to); return; }
      if (dn <= y1 && !dark(x, dn)) { take(x, dn, to); return; }
    }
    band.data[to] = band.data[to + 1] = band.data[to + 2] = 255;
    band.data[to + 3] = 255;
  };

  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const to = ((y - y0) * bw + (x - x0)) * 4;
    if (kept(x, y) && dark(x, y)) { take(x, y, to); continue; }
    const from = y + lift;
    if (from >= y0 && from <= y1 && dark(x, from) && !kept(x, from)) { take(x, from, to); continue; }
    if (!dark(x, y)) { take(x, y, to); continue; }
    paperAt(x, y, to);
  }
  ctx.putImageData(band, x0, y0);

  /**
   * And the stave, drawn again across what has moved over it.
   *
   * Keeping the line where the ink is the line and nothing else is right
   * about the line and wrong about everywhere a stem, a beam or a
   * notehead crosses it: there the run is not thin, the pixels go up
   * with the music, and the line comes back with a bite out of it at
   * every note. On the hymn the worship team sent, which is blurred
   * enough that most things touch, the top two lines of every stave
   * came back in pieces.
   *
   * A stave line is five straight lines in known places. Nothing is
   * gained by carrying the photograph's own across, so after the music
   * has moved they are simply drawn, the page's own thickness in the
   * page's own ink.
   */
  ctx.save();
  ctx.fillStyle = shade?.ink ?? "#000";
  // A stave line is about a tenth of a space thick, and the measured
  // weight on a blurred page is the blur: four of those drawn over a
  // stave close it up into a bar of black.
  const weight = Math.min(
    Math.max(1, Math.round(sp * 0.14)),
    Math.max(1, Math.round((thick || staff.weight || 1) * scale)));
  for (const [k, l] of (staff.lines ?? []).entries()) {
    const ly = Math.round(found[k] ?? ((l.y ?? l) * scale)) - Math.floor(weight / 2);
    const a = Math.max(x0, Math.round((l.x0 ?? staff.x0) * scale));
    const z = Math.min(x1, Math.round((l.x1 ?? staff.x1) * scale));
    if (z > a) ctx.fillRect(a, ly, z - a + 1, weight);
  }
  ctx.restore();
  return 1;
}

/**
 * The page as Volti reads it, on the page the person is looking at.
 *
 * A photograph is turned and flattened before anything is read off it: a
 * page shot at half a degree has its staves found by straightening it
 * first, and a book held open lifts away from the spine, so its lines are
 * arcs that no straight row cuts along and the picture is resampled column
 * by column until they lie flat. Both of those already happened — inside
 * the move, on a copy, and thrown away if the page was not being moved.
 *
 * So until now the page only came out straight once it had been put in
 * another key, which is the wrong way round: the cleaning is not part of
 * transposing, it is what reading a photograph *is*. "지금은 트랜스포즈
 * 해야 악보가 반듯하게 되고 그런게보여서."
 *
 * Only a photograph. A PDF that was engraved is already flat and already
 * straight, and Volti's promise there is the engraver's own ink, untouched.
 * And only when it pays: both steps are kept only if they find more staves
 * than the page did as it stands, and the page goes back exactly as it was
 * when they do not.
 *
 * Returns what it did, or null if it did nothing.
 */
export function flattenPage(ctx, scale) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  if (w < 8 || h < 8) return null;
  const pixels = ctx.getImageData(0, 0, w, h).data;
  if (!looksPhotographed(pixels)) return null;
  const scan = cleanScan(pixels, w, h, scale, findStaves);
  if (!scan || !scan.staves.length) return null;

  let turned = 0;
  if (scan.straightened && scan.level) {
    const img = ctx.getImageData(0, 0, w, h);
    img.data.set(scan.level);
    ctx.putImageData(img, 0, 0);
    turned = scan.slope ?? 0;
  }

  let unbent = 0, staves = scan.staves.length;
  const bend = bendOf(scan.pixels, w, h, scale);
  if (bend) {
    const before = ctx.getImageData(0, 0, w, h);
    unbend(ctx, w, h, bend);
    const flat = cleanScan(ctx.getImageData(0, 0, w, h).data, w, h, scale, findStaves);
    if (flat && flat.staves.length > scan.staves.length) {
      unbent = bend.worst;
      staves = flat.staves.length;
    } else ctx.putImageData(before, 0, 0);
  }

  if (!turned && !unbent) return { staves, turned: 0, unbent: 0, changed: false };
  return { staves, turned, unbent, changed: true };
}

export function transposePage(ctx, scale, textContent, pageHeight, semitones, shapes = null,
  told = null, fine = null, opts = {}) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const pixels = ctx.getImageData(0, 0, w, h).data;
  let staves = findStaves(pixels, w, h, scale);

  // A page that yields nothing — or next to nothing — might still be music,
  // badly photographed.
  //
  // Tried when the page looks like a photograph, and when it yields no
  // staves at all whatever it looks like.
  //
  // "Next to nothing" rather than "nothing" because one page of twelve staves
  // gave up two without cleaning, and stopping there is how a page comes back
  // reading a sixth of itself. The cleaned result is kept only when it finds
  // more than the page did as it stands — and when it is not kept, nothing
  // here has happened: the earlier version held on to the cleaned page even
  // while using the page's own staves, and then painted a one-bit copy of
  // the whole thing over the canvas. A readable chart with a watermark on it
  // came back looking like a bad photocopy, with rings drawn on it.
  let scan = null;
  let tried = null;
  if (!staves.length || looksPhotographed(pixels)) {
    tried = cleanScan(pixels, w, h, scale, findStaves);
  }

  const glyphs = glyphsOf(textContent, pageHeight);
  const music = classifyGlyphs(glyphs, scan ? scan.staves : staves);
  // Two kinds of score, read two ways. An engraved one sets its notes in a
  // music font; a chart built in a browser draws them. The difference ends
  // here: from the next line down both are a list of notes with places.
  const drawn = !music.musicFont;
  // A kind whose height the file reports loosely is a kind whose every
  // glyph is a guess, however it was written out.
  if (music?.loose?.size) {
    for (const g of glyphs) {
      if (g.font === music.musicFont && music.loose.has(g.code)) g.guessed = true;
    }
  }
  if (!drawn) placeRuns(pixels, w, h, scale, staves, glyphs, music);

  // Now that the page has said which kind it is, which is the only thing
  // the question turns on.
  scan = readCleaned(tried, drawn) ? tried : null;
  if (scan) staves = scan.staves;

  let scanned = null;
  if (scan) {
    // The page the reader is actually looking at, on the screen the person
    // is looking at. Straightened, because the rings below are drawn at
    // positions on the straightened page and three pixels of lean is enough
    // to put a ring beside a note instead of round it.
    if (scan.straightened && scan.level) {
      const img = ctx.getImageData(0, 0, w, h);
      img.data.set(scan.level);
      ctx.putImageData(img, 0, 0);
    }

    /**
     * And flattened, if the paper was not flat.
     *
     * Levelling turns a page that was photographed at a slight angle.
     * It cannot help a page that is not a plane: a book held open
     * lifts away from the spine, and its lines come out as shallow
     * arcs that no straight row cuts along. Everything downstream
     * asks the page for rows, so the page is given rows to answer
     * with — the picture is resampled column by column until its
     * staves lie flat.
     *
     * This is a change to the page the reader is looking at, and the
     * only one of its kind here: the music is still the photograph's
     * own ink, in the photograph's own places along the stave, but
     * the paper no longer curls. It is done only when it finds more
     * staves than the curved page did, and the page is put back
     * exactly as it was when it does not.
     */
    const bend = bendOf(scan.pixels, w, h, scale);
    if (bend) {
      const before = ctx.getImageData(0, 0, w, h);
      unbend(ctx, w, h, bend);
      const flat = cleanScan(ctx.getImageData(0, 0, w, h).data, w, h, scale, findStaves);
      if (flat && flat.staves.length > scan.staves.length) {
        scan = flat;
        staves = flat.staves;
        scan.unbent = bend.worst;
      } else ctx.putImageData(before, 0, 0);
    }

    // And the noteheads, and the clef and key signature over them, which is
    // as far as a photograph goes for now.
    const heads = [];
    const read = [];
    for (const [i, st] of scan.staves.entries()) {
      const mine = findHeads(scan.pixels, w, h, scale, st);
      for (const hd of mine) heads.push({ ...hd, staff: i });
      const sig = readSignature(scan.pixels, w, h, scale, st, mine);
      read.push({
        clef: sig?.kind ?? null,
        signature: sig?.signature ?? null,
        // And where it stands, so another signature can be put there.
        keyX: sig?.keyX ?? null, keyW: sig?.keyW ?? null,
        musicStartX: sig?.musicStartX ?? null,
        key: sig?.signature && sig.signature.count !== undefined && sig.kind
          ? keyOfSignature(sig.signature) : null,
        notes: mine.length,
      });
    }
    const { agreed, agree } = agreeSignature(read);
    let signature = null, key = null;
    if (agreed) {
      const [kind, count] = agreed.split(":");
      signature = { kind, count: Number(count) };
      key = keyOfSignature(signature);
      for (const r of read) { r.signature = signature; r.key = r.clef ? key : null; }
    }
    // And which of the ink is lettering, which a photograph does not say
    // and a PDF does: the lyrics and the chord symbols have to stay where
    // they are when the notes move.
    const words = findWords(scan.plain ?? scan.pixels, w, h, scale, scan.staves, heads);
    scanned = { cut: scan.cut, slope: scan.slope, straightened: scan.straightened,
      staves: scan.staves.length,
      // The staves themselves, so the page can be read again after it has
      // been moved — which is the only way to know that a notehead rubbed
      // out and drawn again is still a notehead.
      at: scan.staves, heads, read, words,
      key, signature, agree, voted: read.filter((r) => r.clef).length };
  }
  if (!staves.length) {
    return { staves: 0, notes: 0, scan: scanned,
      why: "no staves — a scan too faint or too crooked to read, or not music" };
  }

  /**
   * Nothing drawn to move — or a photograph, which is the same thing said
   * about a different page.
   *
   * A photograph's picture comes through the file as a shape, so asking
   * only whether the file has shapes answered yes and sent it down the
   * engraved road, to look for notes in a drawing that has none. Asking
   * whether there is any lettering instead caught a drawn score that
   * happens to have no text on it. What actually matters is whether the
   * page was read as a photograph at all, and by here that question has
   * been settled: a page with a reading is one, and a page without is
   * not.
   */
  if (drawn && (!shapes?.length || scanned)) {
    /**
     * A photograph moves one notehead at a time.
     *
     * An engraved page is moved in bands: the whole strip of ink under a
     * stave goes down together and the marks that must not travel — the
     * rests, the lyrics, the bar lines — are kept back and laid down
     * again afterwards. That needs the page to say which mark is which,
     * and a photograph does not say. It is ink on paper. Move the band
     * and the bar lines go with it and stand proud of their own stave.
     *
     * So nothing is moved but the noteheads, and each one on its own, by
     * the same hand that has been correcting single heads on engraved
     * pages all along: the box around it is copied with the stave lines
     * rubbed out of the copy, the hole it leaves is filled from the rows
     * either side of it so the lines come back in the page's own grey
     * rather than a drawn black, the stem is made up out of its own ink
     * across the gap the head left, and the head is laid down again half
     * a space along, multiplied over the page so the lines show through
     * it.
     *
     * What this does not do yet is the key signature, which would have
     * to be drawn rather than moved, and the accidentals, which are
     * found on an engraved page by asking which glyph they are and on a
     * photograph are not found at all. So the notes land right and the
     * page still says the old key at the front of each stave.
     */
    /**
     * Read whether or not anything is being moved.
     *
     * This used to need a transposition before it would read the page at
     * all, and the key readout is fed by the reading — so a photograph
     * showed no key until the moment somebody moved it, and the first
     * thing they learnt about what this page is printed in was learnt
     * from a page that is no longer printed in it. Worse: a key read
     * wrongly only showed itself after the move it had already spoilt.
     *
     * Nought semitones finds everything and moves nothing. The loop
     * below already stops at every stave whose step count is nought, so
     * all this costs is the reading, which is what was wanted.
     */
    if (scanned) {
      const thick = Math.max(1, Math.round(
        (staves[0]?.weight ?? staveWeight(pixels, w, h, scale, staves) / scale) * scale));
      /**
       * The ink and the paper of this page, measured once.
       *
       * The signature is not moved, it is drawn: the old one is rubbed
       * out and a new one put in its place, because three sharps where
       * two flats were is not two flats somewhere else. A drawing has to
       * be made in some colour, and black on white is the wrong pair for
       * a photograph — a white card at the head of every stave with
       * sharps on it blacker than anything else on the page.
       *
       * So: what nine tenths of the page is, which is its paper, and what
       * a fiftieth of it is, which is its ink.
       */
      const all = [];
      for (let k = 0; k < pixels.length; k += 64) all.push(pixels[k]);
      all.sort((a, b) => a - b);
      const grey = (n) => `rgb(${n},${n},${n})`;
      const shade = {
        paper: grey(all[Math.floor(all.length * 0.9)] ?? 255),
        ink: grey(all[Math.floor(all.length * 0.02)] ?? 0),
      };
      /**
       * What the page says it is in, before anything is moved.
       *
       * A key signature at four pixels to the space is three smudges
       * against a clef that touches them, and on the hymn this was found
       * on it read as no sharps at all — C, for a page in A. The chord
       * symbols above the same staves read as letters. A player finding
       * the key of a lead sheet reads its first chord, not its
       * signature; so does this now, and the picker is left for a page
       * that has neither.
       */
      const inkShapes = chordShapes(document.createElement("canvas"));
      // Read once and used twice: the key comes off the first of them,
      // and the page's own chord names are worth handing back whole.
      const named = chordsNamed(pixels, w, h, scale, staves,
        scanned.words ?? [], inkShapes, fine);
      const inkKey = keyOfChords(pixels, w, h, scale, staves,
        scanned.words ?? [], inkShapes, fine, named);

      /**
       * Room for a key signature the page has no room for.
       *
       * A page in C has no signature at all, and one going to D flat wants
       * five flats. On the first system of a chart there is sometimes a
       * gap between the clef and the time signature to squeeze them into.
       * On the systems after it there is none: the clef is followed by the
       * first note about a space later, and `replaceSignature` shrinking
       * five flats into one space draws a smudge where a key should be.
       * The Boogie the worship team sent has eight staves and the widest
       * gap on any of them is two and a half spaces, for something that
       * wants five and a quarter.
       *
       * So the music is pushed right far enough for the widest of them,
       * and the same distance on every stave, because a brace whose two
       * staves move by different amounts has bar lines that no longer
       * meet. What it is pushed into is the right margin, which a
       * photograph has and which is why this is possible at all; if it is
       * not there, nothing moves and the signatures are squeezed as
       * before, which is what used to happen to all of them.
       */
      /**
       * The front of each stave: its clef, where its key signature goes,
       * and where its music begins.
       *
       * Read off the page by default. A caller that knows better may say
       * so in `opts.fronts`, one entry per stave, any of `clef`, `keyX`,
       * `keyW` and `musicStartX`, in points.
       *
       * It is worth the seam because the front is what this page cannot
       * read. On the Boogie the worship team sent, three of eight staves
       * come back with no clef at all, one treble stave reads as another
       * treble where a bass is, and two more put the key an inch into the
       * first bar — so the signature, which has to go between the clef
       * and the music, is drawn over the music instead. Everything below
       * works once somebody says where the front is; nothing below can
       * find out.
       */
      const frontOf = (i) => {
        const sig = scanned.read[i];
        const said = opts.fronts?.[i] ?? null;
        const clef = said?.clef ?? sig?.clef ?? null;
        if (!clef) return null;
        const keyX = said?.keyX ?? sig?.keyX ?? null;
        if (keyX == null) return null;
        return { kind: clef, keyX, keyW: said?.keyW ?? sig?.keyW ?? 0,
          musicStartX: said?.musicStartX ?? sig?.musicStartX ?? null };
      };
      const seatOf = (i, st) => {
        const sig = frontOf(i);
        const fromKey = told ?? inkKey ?? sig?.key ?? scanned.key;
        const chosen = fromKey ? plan(fromKey, semitones) : null;
        const count = chosen?.steps && chosen.signature && sig
          ? chosen.signature.count : 0;
        const keyX = sig?.keyX ?? (st.x0 + st.space * 3.5);
        const next = sig?.musicStartX ?? null;
        // Only a stave that was read asks for room.
        //
        // A stave the reader found no clef on has no idea where its music
        // begins, and `room` of nothing asks for the whole signature's
        // width. Three of the Boogie's eight are like that, so the page
        // asked for five and a quarter spaces, which is more margin than
        // it has, and the answer was to open nothing at all — five staves
        // that could have had a proper signature went without one for the
        // sake of three that were going to go without one anyway.
        //
        // A reading that puts the music *before* the key is no reading
        // either, and one stave here does.
        const heard = sig && next != null && next > keyX;
        return { st, keyX, count, heard,
          room: heard ? next - keyX + st.space * 0.45 : 0,
          want: count && heard ? count * st.space * 0.95 + st.space * 0.5 : 0 };
      };
      const seats = staves.map((st, i) => seatOf(i, st));
      // What each stave's music was pushed right by, in points. The reading
      // is not touched: `scan.heads` and `scan.read` say where the marks
      // were on the page that came in, which is what they are for and what
      // the tests mark their work against. Where something is drawn on the
      // page going out, this is added there and nowhere else.
      const pushed = staves.map(() => 0);
      const pushFrom = new Array(staves.length).fill(0);
      let opened = 0;
      /**
       * And only where there is no room to speak of.
       *
       * Squeezing a signature into the room the old one had is what this
       * has always done, and on a chart it works: six flats where one
       * sharp stood come out cramped and all there. Pushing the music
       * right is for the other case — a page with no signature at all,
       * whose first note stands a space after the clef — and it is not
       * free: the music ends up further into the margin than the page
       * printed it, and every long line on the page is cut and mended
       * where the gap opens. On the five engraved charts under test that
       * mending is visible and the squeeze is not, so the wide answer is
       * kept for the staves that have nothing to squeeze into: less than
       * about a space and a half, which is not room for two accidentals.
       */
      const widest = Math.max(0, ...seats.map((s) =>
        s.room < s.st.space * 1.6 ? (s.want - s.room) * scale : 0));
      const rightmost = Math.max(...staves.map((st) => st.x1 * scale));
      // As much as is wanted, or as much as the margin has — not all or
      // nothing. A signature given four fifths of the room it wanted is
      // four fifths of the way to being read at arm's length, and
      // `replaceSignature` squeezes whatever is left over as it always did.
      const by = Math.min(Math.ceil(widest), Math.floor(w - 2 - rightmost));
      if (widest >= 1 && by >= 1) {
        // Bands that tile. Overlapping ones push the strip between two
        // staves right twice, and the bar line through it comes out in two
        // pieces — so each band reaches halfway to its neighbour and no
        // further, and the title above and the small print below, which
        // belong to no stave, do not move at all.
        //
        // Above the first stave and below the last there is no neighbour to
        // stop at, and five spaces of reach is enough to take the tempo
        // mark and the composer's name with the music: on the Boogie the
        // heading sits four and a half spaces over the first line, so half
        // of "Glenn R. Hunter" travelled right and the other half stayed,
        // and the page came out signed twice. What separates a stave from
        // whatever is printed above it is blank paper, so the outer edges
        // stop at the first clear row instead of at a fixed distance.
        const src = scan?.pixels ?? pixels;
        const cut = scanned.cut ?? 128;
        const clear = (y, from) => {
          if (y < 0 || y >= h) return false;
          let dark = 0;
          for (let x = from; x < w; x += 2) {
            if (src[(y * w + x) * 4] < cut && ++dark > 2) return false;
          }
          return true;
        };
        const edgeOf = (st, dir) => {
          const sp = st.space * scale;
          const from = Math.max(0, Math.round(st.x0 * scale));
          const edge = dir < 0 ? st.top * scale : st.bottom * scale;
          const far = Math.round(edge + dir * sp * 5);
          for (let y = Math.round(edge + dir * sp * 1.2);
            dir < 0 ? y >= far : y <= far; y += dir) {
            if (clear(y, from)) return y;
          }
          return far;
        };
        const edges = staves.map((st, i) => {
          const up = i > 0 ? (staves[i - 1].bottom + st.top) / 2 * scale : edgeOf(st, -1);
          const down = i < staves.length - 1
            ? (st.bottom + staves[i + 1].top) / 2 * scale : edgeOf(st, 1);
          return { top: Math.max(0, Math.round(up)), bot: Math.min(h, Math.round(down)) };
        });
        const paperAt = Number(shade.paper.match(/\d+/)?.[0] ?? 255);
        for (const [i, s] of seats.entries()) {
          const from = Math.round((s.keyX - s.st.space * 0.45) * scale);
          if (!makeRoom(ctx, scale, s.st, from, by,
            { ...edges[i], ink: shade.ink, mend: opts.carry ? "page" : "draw" })) continue;
          opened++;
          pushed[i] = by / scale;
          // Where the page was cut, in canvas pixels. A model's reading is
          // of the page as it was photographed; this stave's ink to the
          // right of here is no longer where the model saw it.
          pushFrom[i] = from;
          // The stave itself is longer now — its music ends further right
          // than it did — and the mover works from that, so this one does
          // change. The working pixels change with it, because `liftStave`
          // decides what is ink from them and not from the canvas.
          s.st.x1 += by / scale;
          for (const arr of [scan?.plain, scan?.pixels]) {
            if (!arr) continue;
            for (let y = edges[i].top; y < edges[i].bot; y++) {
              const row = y * w * 4;
              for (let x = w - 1; x >= from + by; x--) {
                const to = row + x * 4, at = row + (x - by) * 4;
                arr[to] = arr[at]; arr[to + 1] = arr[at + 1];
                arr[to + 2] = arr[at + 2]; arr[to + 3] = arr[at + 3];
              }
              for (let x = from; x < from + by && x < w; x++) {
                const to = row + x * 4;
                arr[to] = arr[to + 1] = arr[to + 2] = paperAt; arr[to + 3] = 255;
              }
            }
          }
        }
      }

      const perStaff = [];
      let moved = 0;
      let signs = 0;
      for (const [i, st] of staves.entries()) {
        /**
         * What the player says it is in, before what this made of it.
         *
         * A page photographed from a small picture can be past reading:
         * the hymn this was found on is five hundred pixels across, its
         * three sharps are twenty-five pixels end to end, and they run
         * into each other and into the clef at any size it is drawn. The
         * page then reads as C major and is moved as one — the notes
         * land in the right places, because the step count happens not
         * to depend on the key, but the signature drawn at the front
         * names a key the page is not in, which is worse than useless to
         * somebody reading it.
         *
         * Nobody looking at the page is in any doubt about what key it is
         * in. This is how they say so.
         */
        const fromKey = told ?? inkKey ?? scanned.read[i]?.key ?? scanned.key;
        const front = frontOf(i);
        const chosen = fromKey ? plan(fromKey, semitones) : null;
        // What this stave's music was pushed right by to make room for the
        // signature, in points. Reported, because the reading above
        // describes the page that came in and the canvas now holds a page
        // whose music stands this much further right: anyone matching one
        // against the other — the tests here do — needs the difference.
        const push = pushed[i];
        /**
         * The noteheads of this stave, and nothing that is lettering.
         *
         * A chord symbol is a round mark about a space across sitting
         * just above the stave, and so is a notehead: on a handwritten
         * lead sheet the C, the D and the G over the first system were
         * read as notes and moved two degrees, which left the chords
         * smeared and one of them turned into an o. Nothing measured
         * about those marks tells them apart, but the page has already
         * been asked which of its ink is lettering, for the lyrics —
         * and the chord symbols are lettering by the same reading.
         */
        const letters = scanned.words ?? [];
        const mine = scanned.heads.filter((hd) => hd.staff === i
          && !letters.some((wd) => hd.x > wd.x - st.space * 0.15
            && hd.x < wd.x + wd.w + st.space * 0.15
            && hd.ty > wd.ty - st.space * 0.15
            && hd.ty < wd.ty + wd.h + st.space * 0.15));
        perStaff.push({
          clef: front?.kind ?? scanned.read[i]?.clef ?? "?", fromKey, toKey: chosen?.toKey ?? null,
          steps: chosen?.steps ?? 0, notes: mine.length, was: [],
          toSignature: chosen?.signature ?? null, push,
          geometry: { lines: st.lines, weight: st.weight ?? 1 }, signs: [], dropped: [] });
        if (!chosen?.steps) continue;
        /**
         * The sign at the front, put in the new key.
         *
         * Before the notes, because the box it rubs out reaches a little
         * way into the stave and only empty stave is behind it: a head
         * already moved into that reach would be rubbed out again.
         */
        // Decided here rather than at the mover, because the signature's
        // patch is put in before the music moves and has to be mended the
        // way whatever moves it leaves the stave.
        /**
         * And what to point the carrying at.
         *
         * `opts.marks` is a reading somebody else did — the model, on a
         * photograph — in the page's own points. Volti's own reading of
         * a photograph finds about a third of the notes, which is not
         * enough to transpose a page with, so where a better reading is
         * offered it is the one used. The rest of the page is still
         * Volti's reading: the staves, the key, the words.
         *
         * Taken by the band, not by `staff`, because the reading that
         * found them need not have numbered its staves the way this one
         * does.
         */
        const over = i > 0 ? (staves[i - 1].bottom + st.top) / 2 : st.top - st.space * 5;
        const under = i < staves.length - 1
          ? (st.bottom + staves[i + 1].top) / 2 : st.bottom + st.space * 5;
        const given = opts.marks?.length
          ? opts.marks.filter((m) => m.y > over && m.y <= under
            && m.x >= st.x0 - st.space && m.x <= st.x1 + st.space)
          : null;
        const seeds = given ?? mine;
        const carrying = !!opts.carry && seeds.length >= 4;
        const startX = front?.musicStartX != null ? front.musicStartX + push
          : scanned.read[i]?.musicStartX != null
            ? scanned.read[i].musicStartX + push : null;
        if (front && chosen.signature) {
          replaceSignature(ctx, scale, st, { ...front, musicStartX: startX },
            chosen.signature, thick, shade, { mend: carrying ? "page" : "draw" });
          signs++;
        }
        /**
         * And the music, in one piece.
         *
         * Head by head was the first way and it is what a photograph
         * allows if you only trust the heads: rub one out, draw it a
         * step higher, leave the page alone otherwise. On a melody that
         * is almost right — the stem is short, the flag is small, and
         * what is left behind is a few pixels. On a piano score it is
         * not: every beam stays at the old pitch while the heads under
         * it climb, and the page comes out worse than it went in.
         *
         * Every note moves by the same number of degrees, so the music
         * does not have to be taken apart to be moved.
         */
        /**
         * And which of the two moves this page can take.
         *
         * Moving the page's own ink needs the page's own ink to be worth
         * moving. The hymn the worship team sent is a five-hundred-pixel
         * photograph of a page eight hundred points wide — six pixels to
         * a stave space, its lines eighteen pixels thick once it is shown
         * at size and its spaces thirty-one — and at that the marks are
         * not marks any more but one run of grey. Sliding it half a space
         * slides mush half a space. A notehead rubbed out and drawn again
         * as a clean ellipse is better than anything that could be cut
         * out of that page, and the beams it leaves behind are the price.
         *
         * Ten pixels of photograph to a space is where the ink becomes
         * worth carrying: their Touchdown Boogie has thirteen and comes
         * out whole, beams and all.
         */
        const perSpace = fine ? fine * st.space : null;
        /**
         * Which mover: the band, or the marks one at a time.
         *
         * `liftStave` takes everything in the band that is not a stave
         * line and moves it together. On a chart that is right and it is
         * proven. On a photograph it is not: a notehead sitting on a line
         * is two pieces, the piece on the line stays, and every note comes
         * back with a grey shadow where it used to be; and a bar of
         * beamed quavers, which has no paper between its marks, comes back
         * as a smear. `carryStaff` follows each mark's own ink instead and
         * moves that, which costs a reading — somebody has to say where
         * the marks are — and gives a page whose notes are still the
         * photograph's own noteheads.
         *
         * It is asked for rather than guessed at. The one signal here that
         * would tell a photograph from a chart is `looksPhotographed`, and
         * it answers true for an engraved PDF that pdf.js has drawn,
         * because the antialiasing looks like a camera. The caller knows:
         * the app asks the *file* whether the page is a picture, which is
         * the same question `flattenPage` is turned on by.
         */
        if (carrying) {
          const marks = seeds.map((hd) =>
            ({ x: (hd.x + push) * scale, y: (hd.y ?? hd.ty) * scale }));
          const did = carryStaff(ctx, scale, st, marks, chosen.steps, {
            from: startX ?? st.x0,
            // The reading is of the photograph. If room was opened at the
            // head of this stave, its music is no longer where the model
            // saw it, so the reading is read back through the same cut.
            mask: opts.mask
              ? { ...opts.mask, push: push * scale, pushFrom: pushFrom[i] }
              : null,
          });
          if (did?.found) moved += did.found;
          perStaff[perStaff.length - 1].carried = did?.found ?? 0;
        } else if (perSpace === null || perSpace >= CARRIABLE) {
          if (liftStave(ctx, scan?.plain ?? scan?.pixels ?? pixels, w, h, scale, st,
            chosen.steps, push
              ? letters.map((wd) => (wd.x > st.x0 + st.space * 3 ? { ...wd, x: wd.x + push } : wd))
              : letters, startX, thick, shade)) {
            moved += mine.length;
          }
        } else for (const hd of mine) {
          // Where the head is, from its middle: the mover takes a left
          // edge and a width, as a glyph gives them, and a photograph
          // gives a centre and nothing else.
          const wide = st.space * 1.25;
          if (nudgeHead(ctx, scale, st, { x: hd.x + push - wide / 2, ty: hd.ty, w: wide },
            null, chosen.steps, 0, thick)) moved++;
        }
      }
      /**
       * And the chords, which are the half a team actually reads.
       *
       * The notes have moved by now and the chord symbols have not,
       * because on a photograph a chord symbol is ink like everything
       * else. A page in that state disagrees with itself, and a player
       * reading the chords off it plays the old key over the new one.
       *
       * `pixels` is the page as it was drawn, before any of this: the
       * reading needs the grey, and the chords sit above the staves
       * where nothing has been touched, so the positions still hold.
       */
      let rooted = { done: [], left: 0 };
      if (semitones) {
        const pageKey = told ?? inkKey ?? scanned.key;
        const toKey = pageKey ? plan(pageKey, semitones)?.toKey : null;
        const flats = toKey ? toKey.includes("b") : semitones < 0;
        rooted = repaintChords(ctx, pixels, w, h, scale, staves, scanned.words ?? [],
          inkShapes, (root) => transposeChord(root, semitones, flats), shade, fine);
      }
      // How much photograph there is behind one space of the stave, which
      // is the measure that decides what can be read off a page and the
      // one a player can act on. The lead sheet under fixtures carries
      // eighteen and every symbol on it is read; the hymn the worship
      // team sent carries six; their Touchdown Boogie, photographed four
      // times larger, carries thirteen, because it is engraved at five
      // and a third points to the space where the hymn is at ten. Dots
      // to the inch alone says the fixture and the Boogie are the same
      // picture, and they are not the same page.
      const spaces = staves.map((st) => st.space).sort((a, b) => a - b);
      const perSpace = fine && spaces.length
        ? fine * spaces[spaces.length >> 1] : null;
      return { staves: staves.length, notes: moved, signs, opened, inkKey, fine, perSpace,
        // What the page names over its own staves, and where its bars
        // stand, so the engraving can put the names back over the right
        // ones. Both in the page's units, like everything else here.
        chords: named.map(({ r, ...rest }) => rest),
        bars: staves.map((st) => barsOn(pixels, w, h, scale, st)),
        unbent: scan?.unbent ?? null,
        inked: rooted.done.length, left: rooted.left, rooted: rooted.done,
        scan: scanned, perStaff,
        why: !semitones ? undefined
          : moved ? null
          : "the staves and notes were found on a photograph, "
            + "but this page's key could not be read" };
    }
    return { staves: staves.length, notes: 0, scan: scanned,
      why: scanned
        ? "the staves were found on a photograph; nothing to move"
        : "no noteheads — the notes are neither glyphs nor shapes" };
  }

  const done = [];
  let moved = 0;

  // Read every stave before moving any of them, because which octave the
  // page lands in is one decision for the whole page.
  // One weight for the page's stave lines, measured before anything moves.
  const pageWeight = staveWeight(pixels, w, h, scale, staves);

  const prepared = [];
  /**
   * A stave with nothing on it still has a key signature.
   *
   * A line of rests is a stave with no notes, and a stave with no notes used
   * to be passed over altogether — so the two flats stayed at the front of
   * it while every other stave on the page lost them. A page in two keys at
   * once, and the one in the old key is the line that looks emptiest.
   * "3페이지 두번째줄."
   */
  const signsOnly = [];
  for (const staff of staves) {
    const read = drawn ? readDrawnStaff(staff, shapes, staves)
      : readStaff(staff, glyphs, music, staves);
    if (!read) continue;
    const notes = drawn ? read.notes : nameNotes(staff, read, music, glyphs, staves);
    const fromKey = keyOfSignature(read.signature);
    if (!notes.length) { signsOnly.push({ staff, read, fromKey }); continue; }
    prepared.push({ staff, read, notes, fromKey });
  }
  const lift = octaveFor(prepared, semitones);

  for (const { staff, read, fromKey } of signsOnly) {
    replaceSignature(ctx, scale, staff, read, plan(fromKey, semitones).signature, pageWeight);
  }

  for (const { staff, read, notes, fromKey } of prepared) {
    const chosen = plan(fromKey, semitones);
    const { toKey, signature } = chosen;
    const steps = chosen.steps + lift;
    // The accidentals written beside the notes, and the stems the notes
    // share. Both are read from the page as it was drawn, before anything
    // on it has been touched.
    const accidentals = drawn ? []
      : findAccidentals(staff, read, notes, glyphs, music, staves,
        { data: pixels, width: w, height: h, scale });
    for (const a of accidentals) {
      const to = bestSpelling(a.note.letter, a.sign, semitones, steps);
      // A note that carried a sign still carries one.
      //
      // A sign the new key already gives is a sign an engraver setting the
      // page fresh would not write, and that was the rule here. But this
      // page is not being set fresh: there was a sign beside that note a
      // moment ago, the reader saw it, and taking it away leaves a note
      // that looks like it was never altered at all. A flat in E flat that
      // becomes a plain note in E came back with nothing beside it —
      // "플랫있던곳은 제자리 기호 붙여야 하는데 여전히 안붙어있음" — and so
      // did a note that had moved a step to be spelt properly.
      //
      // Writing it again is a courtesy accidental, which is what an
      // engraver transposing a part does and is never wrong to read.
      a.to = Math.abs(to.sign) > 1 ? undefined : to.sign;
      a.handled = Math.abs(to.sign) <= 1;
      // And the note itself, where the spelling took a letter it was not
      // given. The step is the note's alone, so it is kept on the note.
      a.extra = a.handled ? to.extra : 0;
      a.note.extraStep = a.extra;
    }
    const kept = new Set(accidentals.filter((a) => a.handled).map((a) => a));

    const stems = readStems(pixels, w, h, scale, staff, notes);
    let leftAlone = 0;
    for (const t of stems) {
      const turn = Boolean(t.side) && stemWanted(t.col, 0) !== stemWanted(t.col, steps);
      // Only a note on its own, with a plain stem, that was following the
      // rule to begin with. A beam is drawn from where its stems end, so
      // turning one means redrawing the beam, which means knowing what the
      // group is, which is a rhythm. A stem that was already pointing the
      // other way is pointing that way for a reason — a second voice — and
      // turning it would take a side in an argument nobody asked about.
      t.flip = turn && !t.beamed && t.col.length === 1 && t.side === stemWanted(t.col, 0);
      if (turn && !t.flip) leftAlone++;
    }

    const handledAt = new Set([...kept].map((a) => `${a.x.toFixed(2)}:${a.ty.toFixed(2)}`));

    // A dot belongs to its note and travels with it. It is small, it sits a
    // little to the right of a notehead at that note's own height, and if it
    // is pinned like a rest it stays behind while the note goes — a dotted
    // half left with its dot a space and a half above it, which is the sort
    // of thing that looks like a different note rather than like a mistake.
    // Engravers do not agree on where to keep it: LilyPond sets it in the
    // music font, Sibelius in a second font of its own, so the test is where
    // it is rather than what it is made of.
    const travels = (g) => g.w < staff.space * 0.8 && notes.some((n) =>
      g.x > n.x + n.w * 0.3 && g.x < n.x + n.w + staff.space * 1.3 &&
      Math.abs(g.ty - n.ty) <= staff.space * 0.75);
    const others = [
      // Words whole, music a glyph at a time.
      ...(textContent.items ?? []).filter((i) => i.str?.trim()
        && !(music.fonts ?? new Set([music.musicFont])).has(i.fontName))
        .map((i) => ({ x: i.transform[4], ty: pageHeight - i.transform[5], w: i.width ?? 0,
          chars: i.str.trim().length,
          size: Math.abs(i.transform[3]) || 10,
          // A word, not a mark. Several characters in a run is what tells
          // them apart: a lyric or a chord symbol is a word and needs a
          // guard as tall as its own letters, while an augmentation dot is
          // one character set in a music font at the size of the stave —
          // and guarding that at its own size punches a hole six spaces
          // tall through the middle of the music.
          text: i.str.trim().length > 1 }))
        .filter((g) => g.chars > 1 || !travels(g)),
      // An accidental this move is redrawing is neither pinned nor moved: it
      // is rubbed out and written again, in whatever the new key needs.
      ...(drawn
        // On a drawn stave the only marks that stay are the rests. An
        // accidental is the same height and nearly the same width as one,
        // and what tells them apart is not the shape but the company: an
        // accidental has a notehead immediately to its right, at its own
        // height, and a rest has the bar to itself.
        ? drawnFurniture(staff, shapes, staves).filter((g) => !notes.some((n) =>
            n.x > g.x && n.x - (g.x + g.w) < staff.space * 1.4 &&
            Math.abs(n.ty - g.ty) < staff.space * 0.6))
        // A mark whose place is a guess cannot be pinned.
        //
        // A pin is a rectangle of the page kept back and laid down again
        // after the move, so a pin in the wrong place stamps the old page
        // over the new one. The marks a run reports at evenly spaced
        // positions — the rests, the dots, the flags that Finale draws in
        // the same show-text operation as the notes — were pinned at those
        // positions, and the result was a beam in pieces with square bites
        // out of the noteheads under it. Moving a rest a step is wrong and
        // looks it; stamping the old page over the new is wrong and reads
        // as damage.
        : glyphs.filter((g) => g.font === music.musicFont && !music.heads.has(g.code)
            && !g.guessed
            && !handledAt.has(`${g.x.toFixed(2)}:${g.ty.toFixed(2)}`)
            && !travels(g))),
    ];
    const i = staves.indexOf(staff);
    /**
     * Where one stave's half of the gap ends and the next one's begins.
     *
     * It used to be the middle, and the middle is wrong on a piano brace: the
     * right hand's chords hang down into the gap and the left hand's reach
     * up, and they do not meet in the middle. A chord four ledger lines below
     * its stave then had its top notes inside the band and its bottom note
     * outside — so the top notes moved and the bottom one did not, and the
     * ledger lines nobody rubbed stayed where they were while the ones that
     * moved landed half a step out. Measured on page two of the chart, a
     * column read down from the stave: `-2.9x3  -4.6x10  -5.7x2  -7.7x2`.
     *
     * So the gap is split at its emptiest row instead. The two bands still
     * tile it exactly — one stops where the next begins — which is the whole
     * reason it was the middle to start with: two bands that overlap move the
     * ink in the overlap twice.
     */
    const partAt = (above, below) => {
      const edge = Math.max(1, Math.round(staff.space * 0.5 * scale));
      const lo = Math.round(above * scale) + edge, hi = Math.round(below * scale) - edge;
      const mid = (above + below) / 2;
      if (hi - lo < 2) return mid;
      const from = Math.max(0, Math.round(staff.x0 * scale));
      const to = Math.min(w, Math.round(staff.x1 * scale));
      // The middle of the longest run of paper, not the emptiest single row.
      // A chord hanging in the gap covers only a few columns, so a row
      // through it is nearly as empty as the paper below it — and picking
      // the emptiest row put the split through the chord.
      const tiny = Math.max(1, Math.round((to - from) * 0.004));
      let runFrom = null, bestFrom = null, bestTo = null;
      for (let y = lo; y <= hi + 1; y++) {
        let n = 0;
        if (y <= hi) for (let x = from; x < to; x++) if (pixels[(y * w + x) * 4] < 200) n++;
        if (y <= hi && n <= tiny) { if (runFrom === null) runFrom = y; continue; }
        if (runFrom !== null) {
          if (bestFrom === null || y - runFrom > bestTo - bestFrom) { bestFrom = runFrom; bestTo = y; }
          runFrom = null;
        }
      }
      return bestFrom === null ? mid : (bestFrom + bestTo - 1) / 2 / scale;
    };
    // Given to shiftStaff as a gap it will halve, so that half of it is the
    // distance to the split.
    const gapAbove = i > 0 ? 2 * (staff.top - partAt(staves[i - 1].bottom, staff.top)) : undefined;
    const gapBelow = i + 1 < staves.length
      ? 2 * (partAt(staff.bottom, staves[i + 1].top) - staff.bottom) : undefined;
    const reach = {
      top: staff.top - Math.min(staff.space * 6.5, (gapAbove ?? Infinity) / 2),
      bottom: staff.bottom + Math.min(staff.space * 6.5, (gapBelow ?? Infinity) / 2),
    };
    const barlines = barlinesOf(pixels, w, h, scale, staff, reach, notes);
    const did = shiftStaff(ctx, scale, staff, read, notes, steps, others,
      { barlines, gapAbove, gapBelow, stems,
        accidentals: accidentals.filter((a) => a.handled) });
    replaceSignature(ctx, scale, staff, read, signature, pageWeight);
    moved += notes.length;
    done.push({ clef: read.kind, fromKey, toKey, steps, notes: notes.length,
      drawn, toSignature: signature,
      stemsTurned: did.stemsTurned, stemsLeft: leftAlone, accidentals: did.accidentals,
      accidentalsWritten: did.accidentalsWritten,
      was: notes.slice(0, 8).map((n) => n.letter + (n.alter < 0 ? "b" : n.alter > 0 ? "#" : "") + n.octave),
      // The accidentals in the music, and what each was made into: the sign
      // (-1 flat, 0 natural, 1 sharp, null for one the new key already
      // gives) and how many steps the note went on its own account.
      dropped: accidentals.dropped ?? [],
      signs: accidentals.map((a) => ({ x: a.x, ty: a.note.ty, letter: a.note.letter,
        nx: a.note.x, nw: a.note.w, half: staff.half,
        was: a.sign, to: a.to, extra: a.extra ?? 0, handled: Boolean(a.handled) })),
      // For a test rather than for a reader: where every note was, and the
      // geometry to work out where it should have landed.
      list: notes,
      geometry: { top: staff.top, bottom: staff.bottom, space: staff.space, half: staff.half,
        weight: staff.weight, x0: staff.x0, x1: staff.x1,
        lines: staff.lines.map((l) => l.y), musicStartX: read.musicStartX,
        keyX: read.keyX, keyW: read.keyW },
      signature: read.signature });
  }
  return { staves: staves.length, notes: moved, drawn, scan: scanned,
    musicFont: music.musicFont ?? "none — the notes are drawn", perStaff: done,
    why: moved ? undefined : "the staves were found, but no notes were read off them" };
}

/**
 * Take the read music off a photographed stave and engrave it again, in
 * another key.
 *
 * This is the other way of moving a page, and it is for photographs only.
 * Volti's first way carries the page's own ink: it lifts the band the music
 * stands in, drops it half a space a step, and puts it back, so the
 * engraver's hand survives the move. On a printed PDF that is the right
 * answer. On a photograph there is no band to lift — the ink is grey, the
 * lines bow, and what comes back is the same page slightly spoiled. The
 * user, looking at a rival that reads a photograph into music and engraves
 * it afresh: "volti가 내 잉크를 지킨다는 전제는 필요없어. 사진에 한해서는."
 *
 * What is moved is everything that was read: noteheads, the stems under
 * them, the beams across them, the hooks on them, the slurs over them. What
 * is not read is not touched and does not move, which is right for nearly
 * all of it — a rest, a dot, a dynamic, a word and a bar line all stand
 * where they stood whatever key the music is in.
 *
 * And what is taken off is exactly what is drawn again. Each mark's own
 * piece of ink is followed out from the mark and rubbed, with the stave's
 * lines put back through the hole; nothing is rubbed that nothing replaces.
 * A piece can hold more than the reader saw — a notehead it missed, an
 * accidental touching a stem — and that is the cost of this way of moving a
 * page, and the reason it is offered for photographs and not for engraving.
 *
 * `steps` is in stave steps, half a space each, as everywhere else here.
 */
export function engraveStaff(ctx, scale, staff, parts, steps, opts = {}) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const sp = staff.space * scale;
  if (!(sp > 3)) return null;
  const dy = Math.round(steps * staff.half * scale);
  const thick = Math.max(1, Math.round(staff.weight * scale));

  const heads = parts.heads ?? [];
  const stems = parts.stems ?? [];
  const beams = parts.beams ?? [];
  const flags = parts.flags ?? [];
  const slurs = parts.slurs ?? [];
  if (!heads.length && !stems.length) return null;

  // The band this works in: the stave and what hangs off it, and no further
  // than halfway to the staves either side.
  const top = Math.max(0, Math.round(staff.top * scale - sp * (opts.above ?? 5)));
  const bot = Math.min(h, Math.round(staff.bottom * scale + sp * (opts.below ?? 5)));
  const x0 = Math.max(0, Math.round((opts.from ?? staff.x0) * scale));
  const x1 = Math.min(w, Math.round(staff.x1 * scale));
  const bw = x1 - x0, bh = bot - top;
  if (bw < sp * 4 || bh < sp * 4) return null;

  const band = ctx.getImageData(x0, top, bw, bh);

  // The paper and the ink, as this photograph has them. A hole filled with
  // white on a grey page is snow; ink drawn black on a grey page is another
  // hand; and a rubbing that takes only what is darker than half grey takes
  // half of a photographed notehead and leaves the rest.
  let light = 0, lit = 0, darkest = 255;
  for (let i = 0; i < band.data.length; i += 4) {
    const v = band.data[i];
    if (v >= 170) { light += v; lit++; } else if (v < darkest) darkest = v;
  }
  const paper = lit ? Math.round(light / lit) : 255;
  // The darkest the page gets, not the average of what is dark: every mark
  // on a photograph has a soft edge, and averaging the edges in makes an
  // ink that is paler than any ink on the page.
  const tone = Math.min(90, darkest);
  const ink = `rgb(${tone},${tone},${tone})`;
  const cut = Math.max(40, Math.round((paper + tone) / 2));
  // A copy with the stave lines taken out, so that following a notehead's
  // own ink does not walk the whole stave. The lines go back afterwards.
  const marks = new ImageData(new Uint8ClampedArray(band.data), bw, bh);
  const coreOf = (y) => {
    const t = Math.round(y * scale - thick / 2) - top;
    return { top: t, bot: t + thick - 1 };
  };
  const pad = Math.max(1, Math.round(thick * 0.6));
  const cores = staff.lines.map((l) => coreOf(l.y));
  stripLines({ data: marks.data }, bw, bh, cores, pad, 0, bw, cut);
  // Which rows the stave's own lines were taken out of. A stem crossing a
  // line is two pieces once the line is gone, and following the lower one
  // leaves a stub of the upper standing above the stave — so ink is
  // followed *over* these rows, and they are rubbed on the way across and
  // given their line back at the end.
  const onLine = new Uint8Array(bh);
  for (const c of cores) {
    for (let y = c.top - pad; y <= c.bot + pad; y++) {
      if (y >= 0 && y < bh) onLine[y] = 1;
    }
  }

  // The paper and the ink, as this photograph has them. A hole filled with
  // white on a grey page is snow, and a mark drawn in black on grey ink is
  // a different hand.

  // --- off ------------------------------------------------------------------
  const md = marks.data;
  const isInk = (x, y) => x >= 0 && y >= 0 && x < bw && y < bh && md[(y * bw + x) * 4] < cut;
  const doomed = new Uint8Array(bw * bh);
  const seen = new Uint8Array(bw * bh);
  const limit = Math.round(sp * sp * 400);
  let rubbed = 0;
  const follow = (sx, sy) => {
    if (!isInk(sx, sy) || seen[sy * bw + sx]) return;
    const stack = [sx, sy];
    seen[sy * bw + sx] = 1;
    let n = 0;
    while (stack.length && n < limit) {
      const y = stack.pop(), x = stack.pop();
      if (!onLine[y]) { doomed[y * bw + x] = 1; n++; }
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= bw) continue;
        for (let dk = -1; dk <= 1; dk++) {
          if (!dx && !dk) continue;
          let ny = y + dk;
          // Step over the line's own rows without rubbing them.
          //
          // Rubbing them and drawing the line back was the first try, and
          // on a photograph it came out as a dashed stave: the reader's
          // five lines are straight and a photographed stave is not, so
          // the rubbing took the real line and the mending put a straight
          // one somewhere near it. The line the page has is better than
          // any line this could draw, so it stays. What is lost is the
          // ink of a stem where it crosses a line, which is a pixel or two
          // hidden inside the line itself.
          while (dk && ny >= 0 && ny < bh && onLine[ny]) ny += dk;
          if (!isInk(nx, ny) || seen[ny * bw + nx]) continue;
          seen[ny * bw + nx] = 1;
          stack.push(nx, ny);
        }
      }
    }
    rubbed += n;
  };
  // From each mark that will be drawn again, and from nowhere else.
  for (const n of heads) follow(Math.round(n.x * scale) - x0, Math.round(n.ty * scale) - top);
  for (const t of stems) {
    follow(Math.round(t.stemX) - x0, Math.round((t.y + t.z) / 2) - top);
  }
  for (const m of beams) {
    follow(Math.round(m.x0 * scale) - x0, Math.round(m.y0 * scale) - top);
    follow(Math.round(m.x1 * scale) - x0, Math.round(m.y1 * scale) - top);
  }
  for (const f of flags) {
    follow(Math.round(f.x * scale + sp * 0.6) - x0,
      Math.round(f.y * scale + (f.side === "up" ? sp * 0.8 : -sp * 0.8)) - top);
  }
  for (const s of slurs) {
    follow(Math.round((s.x0 + s.x1) / 2 * scale) - x0,
      Math.round(((s.y0 + s.y1) / 2 + (s.sag ?? 0)) * scale) - top);
  }

  // A pixel wider than the ink itself. Every mark on a photographed page
  // has a soft edge — the rubbing follows ink and stops at the halfway
  // grey, and what is left behind is a ring of that grey in the shape of
  // the notehead that used to be there. Growing the rubbing by a pixel or
  // two takes the ghost with it.
  const grow = Math.max(1, Math.round(sp * 0.09));
  const wider = new Uint8Array(doomed);
  const near = Math.min(250, paper - 12);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!doomed[y * bw + x]) continue;
      for (let dk = -grow; dk <= grow; dk++) {
        const ny = y + dk;
        if (ny < 0 || ny >= bh) continue;
        for (let dx = -grow; dx <= grow; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= bw) continue;
          // Only what is not already paper: growing into clean paper
          // would do nothing, and growing into a neighbouring mark that
          // nobody read would rub out a rest.
          if (!onLine[ny] && band.data[(ny * bw + nx) * 4] < near) wider[ny * bw + nx] = 1;
        }
      }
    }
  }
  doomed.set(wider);

  for (let i = 0, k = 0; i < band.data.length; i += 4, k++) {
    if (!doomed[k]) continue;
    band.data[i] = band.data[i + 1] = band.data[i + 2] = paper;
  }

  ctx.putImageData(band, x0, top);

  // --- and on again ---------------------------------------------------------
  const at = (v) => v * scale;
  for (const m of beams) {
    drawBeam(ctx, at(m.x0), at(m.y0) + dy, at(m.x1), at(m.y1) + dy, sp,
      { beams: m.count ?? 1, ink, below: m.side !== "down" });
  }
  for (const t of stems) {
    drawStem(ctx, t.stemX, t.y + dy, t.z + dy, sp, { ink });
  }
  for (const f of flags) {
    drawHook(ctx, at(f.x), at(f.y) + dy, f.side === "up" ? 1 : -1,
      f.hooks ?? 1, sp, { ink });
  }
  for (const s of slurs) {
    drawSlur(ctx, at(s.x0), at(s.y0) + dy, at(s.x1), at(s.y1) + dy,
      at(s.sag ?? 0), sp, { ink });
  }
  for (const n of heads) {
    const cy = at(n.ty) + dy;
    drawLedgers(ctx, at(n.x), cy, sp, at(staff.top), at(staff.bottom), thick, { ink });
    drawHead(ctx, at(n.x), cy, sp, { filled: n.filled !== false, ink });
  }

  return { heads: heads.length, stems: stems.length, beams: beams.length,
    flags: flags.length, slurs: slurs.length, rubbed, dy, paper };
}

/**
 * The model's reading of one band, a class to each of its pixels.
 *
 * The reading is done at a width of its own — the model takes 320-pixel
 * squares and the page is resized to suit — so it is sampled back up to
 * the canvas rather than the canvas sampled down to it. Nearest pixel:
 * a class is a name, and halfway between a stem and paper is not a thing.
 */
function maskOf(mask, x0, top, bw, bh) {
  const { what, w: mw, h: mh, by } = mask ?? {};
  if (!what || !(mw > 0) || !(mh > 0) || !(by > 0)) return null;
  const push = Math.round(mask.push ?? 0);
  const cut = Math.round(mask.pushFrom ?? 0);
  const out = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const my = Math.min(mh - 1, Math.max(0, Math.round((top + y) * by)));
    for (let x = 0; x < bw; x++) {
      const here = x0 + x;
      // Inside the gap the room opened there is nothing to read: it is
      // paper the page never had, and the model never saw it.
      if (push && here >= cut && here < cut + push) continue;
      const was = push && here >= cut + push ? here - push : here;
      const mx = Math.min(mw - 1, Math.max(0, Math.round(was * by)));
      out[y * bw + x] = what[my * mw + mx];
    }
  }
  return out;
}

/**
 * The separate marks in a band the model has read.
 *
 * Anything the model did not call nothing or stave is a mark, and marks
 * that touch are one mark: a notehead and its stem, a chord and the stem
 * through it, a beamed group and everything hanging off it. That is the
 * right grouping for carrying — what is joined on the page moves together
 * or it comes apart — and it is the grouping a flood fill was reaching
 * for without the means to tell a stave line from a beam.
 */
function partsOf(drawn, bw, bh) {
  const label = new Int32Array(bw * bh);
  const queue = new Int32Array(bw * bh);
  let count = 0;
  for (let k = 0; k < label.length; k++) {
    if (label[k] || !isMark(drawn[k])) continue;
    count++;
    let head = 0, tail = 0;
    queue[tail++] = k;
    label[k] = count;
    while (head < tail) {
      const at = queue[head++];
      const y = (at / bw) | 0, x = at % bw;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= bh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= bw) continue;
          const nk = ny * bw + nx;
          if (label[nk] || !isMark(drawn[nk])) continue;
          label[nk] = count;
          queue[tail++] = nk;
        }
      }
    }
  }
  return { label, count };
}

const isMark = (c) => c !== 0 && c !== 4;

/**
 * The mark a seed is pointing at, or none.
 *
 * A reading says where a notehead's middle is, which is inside the head
 * and therefore inside its mark — but the middle is reckoned from a box,
 * and a box's middle can fall in the gap of a minim. So the seed is
 * allowed to look about it, nearest first.
 */
function nearestPart(label, drawn, bw, bh, sx, sy, reach) {
  for (let r = 0; r <= reach; r++) {
    for (let k = -r; k <= r; k++) {
      for (const [px, py] of [[sx + k, sy - r], [sx + k, sy + r],
        [sx - r, sy + k], [sx + r, sy + k]]) {
        if (px < 0 || py < 0 || px >= bw || py >= bh) continue;
        const lab = label[py * bw + px];
        if (lab) return lab;
      }
    }
  }
  return 0;
}

/**
 * Carry the marks on a photographed stave to a new pitch — their own ink,
 * not a drawing of it.
 *
 * `engraveStaff` rubs a mark out and draws it again. That is right for a
 * page this has read in full, and wrong for a photograph: the drawn note is
 * a different hand from the one beside it, and everything the reading missed
 * is left at the old pitch. The page Transpio returns for the same
 * photograph keeps every mark the camera caught — the paper, the tempo, the
 * fingering pencilled under bar two, the publisher's line at the foot — and
 * moves the notes themselves. Its noteheads are still photographs.
 *
 * So: follow each mark's own ink, lift those pixels, and put them down
 * `steps` stave steps away. The stave's lines never move and are never
 * rubbed, because the line a page has is better than any line this can draw.
 *
 * `marks` are seeds in canvas pixels — a point anywhere on each mark that
 * should travel. A reading gives one per notehead; the flood takes the stem,
 * the beam and the accidental with it, which is what should happen, since
 * every note on the stave moves by the same amount.
 *
 * `steps` is in stave steps, half a space each, and counts the way
 * `liftStave` and `plan` count: a positive number carries the marks *up*
 * the page, as a transposition up does. (`engraveStaff` next door counts
 * the other way; it is the drawing side and says so in its own comment.)
 */
export function carryStaff(ctx, scale, staff, marks, steps, opts = {}) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const sp = staff.space * scale;
  if (!(sp > 3) || !marks?.length || !steps) return null;
  const dy = -Math.round(steps * staff.half * scale);
  const thick = Math.max(1, Math.round((staff.weight ?? 1) * scale));

  const top = Math.max(0, Math.round(staff.top * scale - sp * (opts.above ?? 5)));
  const bot = Math.min(h, Math.round(staff.bottom * scale + sp * (opts.below ?? 5)));
  const x0 = Math.max(0, Math.round((opts.from ?? staff.x0) * scale));
  const x1 = Math.min(w, Math.round(staff.x1 * scale));
  const bw = x1 - x0, bh = bot - top;
  if (bw < sp * 4 || bh < sp * 4) return null;

  const band = ctx.getImageData(x0, top, bw, bh);
  let light = 0, lit = 0, darkest = 255;
  for (let i = 0; i < band.data.length; i += 4) {
    const v = band.data[i];
    if (v >= 170) { light += v; lit++; } else if (v < darkest) darkest = v;
  }
  const paper = lit ? Math.round(light / lit) : 255;
  // Halfway between the paper and the blackest thing in the band is a
  // notehead's threshold, and a stem is not a notehead: on a photograph a
  // stem is a grey hair at 150 where the heads are at 30, so at that
  // threshold the heads were carried and their stems stayed behind, and
  // the page came back with every note hanging off a stump. Anything
  // appreciably darker than the paper is ink; what keeps the stave out of
  // it is the line mask, not the shade.
  const cut = Math.max(40, Math.round(paper * 0.72));

  // The band as it stands, kept aside: the rubbing writes into the band
  // as it goes, and a donor that has already been rubbed is not paper,
  // it is the fill handing itself back.
  const like = paperLike(new Uint8ClampedArray(band.data), bw, bh, paper);

  // Where this page's stave lines actually are, column by column.
  //
  // A row mask is what `engraveStaff` uses, and it is enough for a page
  // that has been straightened into one. A photograph of a book held open
  // is not that page: its lines still wander a third of a space across the
  // width, so the rows the reader reports are right in the middle of the
  // stave and wrong at both ends. Where they are wrong the lines survive
  // the stripping, the flood walks along one, and a single notehead takes
  // the whole stave with it — forty marks came back as fourteen blobs and
  // forty-five thousand pixels on the stave this was first seen on.
  //
  // So each line is followed the way `liftStave` follows it: from its
  // reported row, the nearest dark pixel within a third of a space, and
  // the run through it kept only if it is thin enough to be a line.
  const onLine = linesInBand(band.data, bw, bh, top, scale, staff, cut, thick);
  const bd = band.data;
  const dark = (x, y) => x >= 0 && y >= 0 && x < bw && y < bh && bd[(y * bw + x) * 4] < cut;

  // A copy with those lines taken out, so that following a notehead's own
  // ink does not walk the whole stave — and so that what travels is the
  // mark, without the sliver of line it was sitting on.
  const off = new ImageData(new Uint8ClampedArray(band.data), bw, bh);
  for (let k = 0; k < onLine.length; k++) {
    if (!onLine[k]) continue;
    const i = k * 4;
    off.data[i] = off.data[i + 1] = off.data[i + 2] = paper;
  }

  const od = off.data;
  const isInk = (x, y) => x >= 0 && y >= 0 && x < bw && y < bh && od[(y * bw + x) * 4] < cut;
  const going = new Uint8Array(bw * bh);
  const seen = new Uint8Array(bw * bh);
  const limit = Math.round(sp * sp * 400);
  let found = 0;
  const follow = (sx, sy) => {
    // The seed is a reading's idea of where the note is, which is within a
    // pixel or two of the ink and not always on it.
    let at = null;
    const reach = Math.round(sp * 0.6);
    for (let r = 0; r <= reach && !at; r++) {
      for (let k = -r; k <= r && !at; k++) {
        for (const [px, py] of [[sx + k, sy - r], [sx + k, sy + r],
          [sx - r, sy + k], [sx + r, sy + k]]) {
          if (isInk(px, py)) { at = [px, py]; break; }
        }
      }
    }
    if (!at || seen[at[1] * bw + at[0]]) return false;
    const stack = [at[0], at[1]];
    seen[at[1] * bw + at[0]] = 1;
    let n = 0;
    while (stack.length && n < limit) {
      const y = stack.pop(), x = stack.pop();
      if (!onLine[y * bw + x]) { going[y * bw + x] = 1; n++; }
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= bw) continue;
        for (let dk = -1; dk <= 1; dk++) {
          if (!dx && !dk) continue;
          let ny = y + dk;
          while (dk && ny >= 0 && ny < bh && onLine[ny * bw + nx]) ny += dk;
          if (!isInk(nx, ny) || seen[ny * bw + nx]) continue;
          seen[ny * bw + nx] = 1;
          stack.push(nx, ny);
        }
      }
    }
    found++;
    return true;
  };
  /**
   * The mark as the model drew it, where there is a model.
   *
   * Everything above this line is a flood fill with three numbers in it:
   * what counts as ink, how far a seed may be from it, and which rows are
   * stave. Every fault this page has ever come back with was one of those
   * three being wrong somewhere — heads carried without their stems
   * because a stem is grey where a head is black, a single note taking
   * the whole stave because the flood walked along a line, a head arriving
   * notched because the rows it sat on were held back. The numbers are
   * now right for this page, and the next photograph will have its own.
   *
   * A model that has read the page does not need them. It says for each
   * pixel which of six things it is, and a mark is a run of pixels it
   * calls something other than nothing or stave. No threshold, no reach,
   * no walking: the mark is given.
   *
   * What the model does not give is the stave. It calls somewhere between
   * two fifths and nineteen twentieths of each line stave and leaves the
   * rest unlabelled, so the lines are still measured from the page. That
   * is the one place this page is read by its ink, and it is the one
   * place reading by ink works: a stave line is a thin straight thing on
   * paper, which is all `linesInBand` asks of it.
   *
   * A seed the model has no mark under falls back to the flood. The
   * reading is not complete — on the page this was worked out on the
   * model finds nine marks in ten — and a note it missed is better
   * carried by a guess than left where it was.
   */
  const drawn = opts.mask ? maskOf(opts.mask, x0, top, bw, bh) : null;
  let byModel = 0;
  if (drawn) {
    const { label, count } = partsOf(drawn, bw, bh);
    const mine = new Uint8Array(count + 1);
    for (const m of marks) {
      const sx = Math.round(m.x) - x0, sy = Math.round(m.y) - top;
      const lab = nearestPart(label, drawn, bw, bh, sx, sy, Math.round(sp * 0.6));
      if (lab) { mine[lab] = 1; byModel++; }
    }
    if (byModel) {
      for (let k = 0; k < label.length; k++) {
        if (mine[label[k]] && !onLine[k]) { going[k] = 1; seen[k] = 1; }
      }
      found = byModel;
    }
    // Whatever the model did not place, the flood still can.
    for (const m of marks) {
      const sx = Math.round(m.x) - x0, sy = Math.round(m.y) - top;
      if (!nearestPart(label, drawn, bw, bh, sx, sy, Math.round(sp * 0.6))) follow(sx, sy);
    }
  } else {
    for (const m of marks) follow(Math.round(m.x) - x0, Math.round(m.y) - top);
  }
  if (!found) return null;

  // Take the soft edge with the mark, or a grey ring of it is left behind.
  const near = Math.min(250, paper - 12);
  const grow = Math.max(1, Math.round(sp * 0.09));
  const wider = new Uint8Array(going);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!going[y * bw + x]) continue;
      for (let dk = -grow; dk <= grow; dk++) {
        const ny = y + dk;
        if (ny < 0 || ny >= bh) continue;
        for (let dx = -grow; dx <= grow; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= bw || onLine[ny * bw + nx]) continue;
          if (band.data[(ny * bw + nx) * 4] < near) wider[ny * bw + nx] = 1;
        }
      }
    }
  }
  going.set(wider);

  /**
   * And the slices of line the flood had to step over.
   *
   * A notehead sitting on a stave line is in three parts: above the
   * line, the line's own rows, and below. The flood steps over the
   * middle, because a flood that may walk along a line takes the stave
   * with it — so what arrives at the new pitch is a head with a slot
   * through it the width of a line, and the first page done this way
   * came back with every chord notched.
   *
   * Those rows are a line and a notehead at once and there is no telling
   * them apart, so they are copied and not rubbed: the head arrives
   * whole, and the line is left standing where it always was. A gap
   * between two pixels of one mark, no taller than a line, is inside the
   * mark; a taller one is the paper between a notehead and the beam over
   * it, and welding that shut would make one mark of two.
   */
  const take = new Uint8Array(going);
  {
    const shut = Math.max(3, Math.round(sp * 0.45));
    for (let x = 0; x < bw; x++) {
      let from = -1;
      for (let y = 0; y < bh; y++) {
        if (!going[y * bw + x]) continue;
        if (from >= 0 && y - from > 1 && y - from - 1 <= shut) {
          for (let g = from + 1; g < y; g++) take[g * bw + x] = 1;
        }
        from = y;
      }
    }
  }

  // Off, then down. Two passes and a copy, because a mark moved half a space
  // lands on the place another mark is still standing in.
  const was = new Uint8ClampedArray(od);
  let lifted = 0, laid = 0;
  for (let k = 0; k < going.length; k++) {
    if (!going[k]) continue;
    const i = k * 4;
    const v = like(k % bw, (k / bw) | 0);
    band.data[i] = band.data[i + 1] = band.data[i + 2] = v;
    lifted++;
  }
  for (let k = 0; k < take.length; k++) {
    if (!take[k]) continue;
    const y = (k / bw) | 0, x = k % bw;
    const ny = y + dy;
    if (ny < 0 || ny >= bh) continue;
    const j = (ny * bw + x) * 4;
    const v = was[k * 4];
    if (v < band.data[j]) {
      band.data[j] = band.data[j + 1] = band.data[j + 2] = v;
      laid++;
    }
  }

  ctx.putImageData(band, x0, top);
  return { marks: marks.length, found, lifted, laid, dy, paper, cut };
}
