/**
 * Moving the music instead of the picture of it.
 *
 * The raster move lifts a band of pixels off a drawn page and puts it down
 * a step higher. It is the only way in for a photograph, and two days of
 * this chart's bugs were all one bug: a band of pixels does not know what
 * is in it, so the stave lines, the ledger lines and the words come up
 * with the notes and have to be picked back out by measurement.
 *
 * A file exported by a notation program never lost that knowledge. Its
 * music is instructions — this glyph at this point, that line from here to
 * there — and a transposition is one move applied to some of them: every
 * note on a stave goes the same number of steps, so its stem, its beam,
 * its slur and its dot go with it by the same amount. Nothing is
 * re-laid-out, nothing is redrawn, and nothing that was not asked to move
 * can move, because moving is adding a number to an instruction and the
 * stave's own instructions are never given one.
 *
 * What this cannot do it refuses to do. Where the page is a photograph,
 * where the signature it needs is written with a mark the page does not
 * have, where a stave cannot be found in the file's own drawing — it
 * returns nothing, and the caller falls back to the picture.
 */
import { marks, rewrite } from "./pdf-edit.js";
import { BOTTOM, classifyGlyphs, degreeOf, FLAT_DEGREES, isHead, keyOfSignature, plan,
  readStaff, respell, SHARP_DEGREES, signShape } from "./staff-shift.js";

/**
 * The staves the file drew.
 *
 * Found in the drawing rather than in a rendering of it: five rules, long,
 * flat and evenly spaced, is what a stave is and what nothing else on a
 * page of music looks like. It costs no rasterising and it is exact — the
 * engraver's own numbers, not a reading of pixels that landed between two
 * rows.
 *
 * Returned the way the rest of the reader wants them, with y counted down
 * from the top of the page, because that is how a glyph's place arrives
 * from pdf.js and the two have to be comparable.
 */
export function stavesFrom(paths, pageHeight, wide = 150) {
  const rules = paths.filter((p) => p.y1 - p.y0 < 1 && p.x1 - p.x0 > wide)
    .map((p) => ({ y: (p.y0 + p.y1) / 2, x0: p.x0, x1: p.x1 }));
  const by = new Map();
  for (const r of rules) {
    const k = Math.round(r.y * 20) / 20;
    const seen = by.get(k);
    if (seen) { seen.x0 = Math.min(seen.x0, r.x0); seen.x1 = Math.max(seen.x1, r.x1); }
    else by.set(k, { y: k, x0: r.x0, x1: r.x1 });
  }
  const ys = [...by.values()].sort((a, b) => a.y - b.y);
  const out = [];
  for (let i = 0; i + 4 < ys.length;) {
    const five = ys.slice(i, i + 5);
    const gaps = [1, 2, 3, 4].map((k) => five[k].y - five[k - 1].y);
    if (Math.max(...gaps) - Math.min(...gaps) > Math.max(...gaps) * 0.08) { i++; continue; }
    // Back to y counted down the page, which turns the five upside down.
    const lines = five.map((r) => ({ y: pageHeight - r.y, x0: r.x0, x1: r.x1, weight: 1 })).reverse();
    const top = lines[0].y, bottom = lines[4].y;
    out.push({ lines, top, bottom, space: (bottom - top) / 4, half: (bottom - top) / 8, weight: 1,
      x0: Math.min(...lines.map((l) => l.x0)), x1: Math.max(...lines.map((l) => l.x1)) });
    i += 5;
  }
  return out;
}

/** Which stave a point on the page belongs to, if any. */
const owner = (staves, yDown, reach = 7) => {
  let best = null, how = Infinity;
  for (const s of staves) {
    const away = yDown < s.top ? s.top - yDown : yDown > s.bottom ? yDown - s.bottom : 0;
    if (away < how) { how = away; best = s; }
  }
  return best && how <= best.space * reach ? best : null;
};

/**
 * The music of one page, moved.
 *
 * Returns the edits to make to this content stream, or null when the page
 * is not one this can speak for.
 */
export function planPage({ texts, glyphs, pageHeight, semitones, pageWidth = 612, pixels = null }) {
  /**
   * The page is read whole, and only written stream by stream.
   *
   * A page may be cut into one stream per system, and reading each of
   * them on its own looked like it ought to work: the system's staff is
   * in it and so are its notes. It does not work, because the glyphs
   * arrive from pdf.js for the whole page at once, and a reader given one
   * stave and eight systems' worth of glyphs hands that stave all of
   * them. Six of this chart's seven systems came back as bass clefs with
   * no key signature, which is not a near miss — it is the reading of a
   * stave with another system's clef sitting on it.
   *
   * So the marks of every stream are gathered first and labelled with the
   * stream they came from, the page is read once as a page, and each edit
   * is posted back to the stream that owns it.
   */
  /**
   * A page's content streams are one stream, and must be read as one.
   *
   * It is tempting to read each separately — this chart is written as
   * eight of them, and the first guess is one per system. They are not.
   * Every one is 6950 bytes but the last, which is a file cut into equal
   * pieces, and the format allows the cut to fall between any two tokens.
   * Read apart, three of this page's twenty-four key-signature flats
   * simply were not there: they sat across a seam. Joined, all
   * twenty-four are, and every system reads its key.
   */
  const spans = [];
  let joined = "";
  for (const t of texts) {
    const at = joined.length ? joined.length + 1 : 0;
    joined = joined.length ? joined + "\n" + t : t;
    spans.push([at, at + t.length]);
  }
  const seen = marks(joined);
  const wide = Math.min(150, pageWidth * 0.25);

  /**
   * The pen is not the music, and it is kept out by where it is written.
   *
   * A page this app has saved carries the user's own handwriting in a
   * stream of its own: no stave ruled in it and not a glyph set in it,
   * only strokes. Nothing in a stroke says it is not a slur, and a long
   * flat one would measure like a ledger line, so such a stream's marks
   * are never offered to the classifier. The streams are read together
   * now, but which of them a mark was written in is still known, and
   * that is what this asks.
   */
  const rule = (p) => p.y1 - p.y0 < 1 && p.x1 - p.x0 > wide;
  const inside = (at, i) => at >= spans[i][0] && at < spans[i][1];
  const pen = spans.map((_, i) =>
    !seen.shows.some((h) => inside(h.at, i)) && !seen.paths.some((q) => rule(q) && inside(q.at, i)));
  const paths = seen.paths.filter((q) => !pen.some((is, i) => is && inside(q.at, i)));
  const shows = seen.shows.filter((h) => !pen.some((is, i) => is && inside(h.at, i)));
  const staves = stavesFrom(paths, pageHeight, wide);
  if (!staves.length) return { why: "no stave in the page's own drawing" };

  const kinds = classifyGlyphs(glyphs, staves);
  if (!kinds.musicFont) return { why: "the notes here are drawn, not set in a font" };

  /**
   * Which character is a notehead, asked of one reader; where it is,
   * asked of the other.
   *
   * pdf.js runs adjacent text together: five separate `Tj`, each with its
   * own text matrix, come back as one item reading "œœœœœ" at the first
   * one's height, and the five glyphs are then spread along it at that
   * one height. On a rising figure four of the five are reported half a
   * space from where they are — which does not look wrong, it looks like
   * the note next door, and seventy of this chart's hundred and
   * seventy-seven noteheads were quietly never moved.
   *
   * The stream has each one's matrix and cannot be wrong about it. What
   * it does not know is which character is a notehead rather than a rest
   * or a letter, and that is exactly what the glyph reader is good at. So
   * the question is asked once, of the shows whose place both readers
   * agree on, and the answer — this font, this character — is then
   * applied to every show, agreed or not.
   */
  const close = (a, b) => Math.abs(a) < b;
  const mark = (s) => `${s.font}\u0000${s.str}`;
  const heads = new Set();
  for (const s of shows) {
    const g = glyphs.find((q) => close(q.x - s.x, 0.6) && close(q.ty - (pageHeight - s.y), 0.6));
    if (g && isHead(kinds, g)) heads.add(mark(s));
  }
  if (!heads.size) return { why: "no notehead on this page could be named" };
  const isHeadShow = (s) => heads.has(mark(s));

  /**
   * A line to copy when one has to be drawn.
   *
   * The stave a note moves out of may have no ledger line ruled on it at
   * all, and then there is nothing there to copy. Any one on the page
   * will do: it is the engraver's own line, with the width and the
   * colour and the way of painting it uses for every other, and where it
   * goes is worked out in page points, so which stave it was first drawn
   * under does not matter.
   */
  const ruler = paths.find((p) => p.y1 - p.y0 < 1
    && p.x1 - p.x0 > staves[0].space * 0.8 && p.x1 - p.x0 < staves[0].space * 4);

  const edits = [];
  const signs = [];
  // Shaped the way the drawn-page engine shapes it, because what comes
  // after a move is the same either way: the chord symbols go where the
  // staves are not, and they should not have to ask which engine moved
  // the notes.
  const perStaff = [];
  // What the page's own key signature marks say, which is known from where
  // they stand rather than from their shape.
  const known = new Map();
  const report = { staves: staves.length, streams: pen.filter((p) => !p).length, moved: 0, left: 0,
    notes: 0, tucked: 0, signs: 0, chords: 0, signChange: 0,
    arcs: 0, beams: 0, steps: 0, rewritten: 0, shoved: 0, rungs: { kept: 0, gone: 0, drawn: 0 } };

  for (const staff of staves) {
    const read = readStaff(staff, glyphs, kinds, staves);
    if (!read) continue;
    const from = read.signature.kind === "none" ? "C" : keyOfSignature(read.signature);
    const { steps, signature, toKey } = plan(from, semitones);
    report.steps = steps;
    perStaff.push({ toSignature: signature, toKey,
      geometry: { lines: staff.lines, weight: staff.weight } });
    if (!steps && signature.count === read.signature.count && signature.kind === read.signature.kind) continue;
    const lift = steps * staff.half;                  // points up the page
    const band = { top: staff.top - staff.space * 6, bottom: staff.bottom + staff.space * 6 };

    // --- the glyphs: noteheads, and the dots that belong to them ---
    const near = (a, b) => Math.abs(a) < b;
    /**
     * A notehead belongs to the nearest stave, however far out it sits.
     *
     * The band that keeps the classifier honest about stems and beams is
     * the wrong rule here. A note is known to be a note by the character
     * it is set in, not by where it is, and a bass part can run six, eight
     * or ten ledger lines under its stave. Held to the band, half the
     * noteheads of a part written low stayed where they were while the
     * rest of the stave moved, which is the one outcome worse than not
     * moving at all.
     */
    const here = (s) => {
      // One stave each. A mark in the gap is near two of them, and asked
      // twice it is moved twice — or, since the second answer lands on
      // the first, refused as two edits over one span.
      return owner(staves, pageHeight - s.y, Infinity) === staff
        && s.x >= staff.x0 - staff.space && s.x <= staff.x1 + staff.space;
    };
    const onStaff = shows.filter(here);
    const touched = new Set();
    const notes = onStaff.filter(isHeadShow);
    for (const s of onStaff) {
      const head = isHeadShow(s);
      // A dot stands just to the right of a head and level with it.
      const dot = !head && s.size < staff.space * 4
        && notes.some((n) => s.x > n.x + staff.space * 0.4 && s.x < n.x + staff.space * 2.4
          && near(s.y - n.y, staff.space * 0.75));
      /**
       * And whatever is tucked in front of one goes with it too.
       *
       * Usually a sharp, a flat or a natural; sometimes a bracket round
       * one, sometimes a mark this has no name for. It does not matter
       * which. A thing set at music size, standing in the slot to the
       * left of a notehead and level with it, is that note's own and
       * means nothing anywhere else — left behind while the note moves,
       * it does not merely look unfinished, it says something false
       * about whichever note it ends up beside.
       *
       * This moves them. It does not yet rewrite them, so a sharp that
       * the new key should spell as a natural is still a sharp, on the
       * right line.
       */
      const its = head || dot || !(s.size > staff.space * 2)
        || !(s.x > (read.musicStartX ?? 0) - staff.space) ? null
        : notes.find((n) => s.x < n.x - staff.space * 0.1 && s.x > n.x - staff.space * 3.2
          && near(s.y - n.y, staff.space * 0.4));
      if (!head && !dot && !its) continue;
      touched.add(s.at);
      if (its) {
        // Held back, not written yet: a sign that has to be rewritten is
        // written in the same breath as it is moved, and two edits over
        // one glyph are refused — rightly, since the second would land on
        // the first and one of them would be lost.
        signs.push({ s, note: its, staff, read, steps, lift });
        report.tucked++;
        continue;
      }
      // Lift it, draw it, put the pen back, so the rest of the chain never
      // knows. Both numbers are worked out; writing the second as a minus
      // in front of the first spells `--2.49` on the way down, which is
      // not a number, and the glyph after it goes nowhere this can read.
      const sc = s.scale || 1;
      const up = (lift / sc).toFixed(5), back = (-lift / sc).toFixed(5);
      edits.push({ at: s.at, end: s.end,
        text: `0 ${up} Td ${joined.slice(s.at, s.end)} 0 ${back} Td` });
      report.notes++;
    }

    // --- the drawing: stems, beams, slurs, ties, ledger lines ---
    const ruled = [];
    const onRule = (yPdf) => staff.lines.some((l) => near(pageHeight - l.y - yPdf, 0.4));
    /**
     * A beam has a stem at each end of it. A slur has none.
     *
     * The two measure alike — filled, under a space tall, a few spaces
     * long — and told apart by their measurements alone a slur is a beam,
     * and moves. On a page laid down whole that is nearly harmless: the
     * arc goes up with its notes. On a page a writer has taken apart
     * first it is not. Preview, re-saving a chart, leaves a slur as one
     * middling scrap with forty smaller ones strung along its taper; the
     * middling one is the size of a beam and moves, the forty are too
     * small to name and stay, and the arc comes out twice — once in the
     * new place and once in the old. "이음줄이 두개 나오네."
     *
     * Gathering the scraps back into their arc was tried three ways and
     * each one gathered the whole bar instead, because on a page of music
     * everything touches everything. What tells the two apart is not the
     * shape but what is at the ends of it: a beam joins stems, and that
     * is the whole of what a beam is for.
     *
     * So a slur does not move. It stays where it was engraved, half a
     * space from its notes — which is where the painted move leaves it
     * too, and has done all along without anyone minding.
     */
    const stems = [];
    for (const p of paths) {
      const mid = pageHeight - (p.y0 + p.y1) / 2;
      if (owner(staves, mid) !== staff) continue;
      if (mid < band.top || mid > band.bottom) continue;
      const w = p.x1 - p.x0, h = p.y1 - p.y0, S = staff.space;
      if (w < 1 && h > S * 0.5 && h < S * 6 && !(onRule(p.y0) && onRule(p.y1))
        && notes.some((n) => n.x < p.x1 + S * 0.6 && n.x + S > p.x0 - S * 0.6)) stems.push(p);
    }
    const stemAt = (x, y0, y1) => stems.some((q) =>
      q.x0 - staff.space * 0.35 < x && q.x1 + staff.space * 0.35 > x
      && q.y0 < y1 + staff.space * 0.6 && q.y1 > y0 - staff.space * 0.6);
    for (const p of paths) {
      const mid = pageHeight - (p.y0 + p.y1) / 2;
      if (owner(staves, mid) !== staff) continue;
      if (mid < band.top || mid > band.bottom) continue;
      if (p.x1 < staff.x0 - staff.space || p.x0 > staff.x1 + staff.space) continue;
      const w = p.x1 - p.x0, h = p.y1 - p.y0, S = staff.space;
      let is = null;
      if (h < 1 && w > S * 0.8 && w < S * 4) is = "ledger";
      else if (h < 1) is = null;                                      // a rule, or something flat and long
      // A stem has a notehead at the foot of it. The tempo mark over a
      // stave carries a little note of its own, set in the words' font
      // and drawn with a real stem, and that stem stands inside the band
      // and measures like any other: moved, it leaves its head behind.
      else if (w < 1 && h > S * 0.5 && h < S * 6 && !(onRule(p.y0) && onRule(p.y1))
        && notes.some((n) => n.x < p.x1 + S * 0.6 && n.x + S > p.x0 - S * 0.6)) is = "stem";
      else if (w < 1) is = null;                                      // a bar line
      else if (p.fill && h < S * 2 && w > S * 0.4
        && stemAt(p.x0, p.y0, p.y1) && stemAt(p.x1, p.y0, p.y1)) is = "beam";
      if (!is) {
        report.left++;
        if (p.fill && h < S * 2 && w > S * 0.4) report.arcs++;   // a slur, or something shaped like one
        continue;
      }
      if (is === "ledger") { ruled.push(p); continue; }   // answered below, as a grid
      const d = p.ctm?.[3] || 1;
      const by = lift / d;
      for (const o of p.parts) {
        const nums = o.args.map((a) => a.value);
        if (o.op === "re") nums[1] += by;
        else for (let k = 1; k < nums.length; k += 2) nums[k] += by;
        edits.push({ at: o.at, end: o.end,
          text: `${nums.map((n) => trim(n)).join(" ")} ${o.op}` });
      }
      report.moved++;
      if (is === "beam") report.beams++;
    }

    /**
     * A ledger line belongs to the stave, not to the note.
     *
     * Moving it with the note was the obvious thing and it is wrong. The
     * ledger lines are the stave's own ruling continued past its edge —
     * fixed rungs, one space apart, in the same places for every note on
     * that stave. A note that moves does not carry its rungs up with it:
     * it stops needing the outermost one, or starts needing a new one,
     * and the rest stay exactly where they were. Carried along, they
     * come to rest half a space off the grid, and then the note that is
     * genuinely on that line has nothing under it while a note in the
     * space has a line through it.
     *
     * So none of them move. Each is kept if some note still wants a rung
     * there, taken away if none does, and where a note has moved out to a
     * rung that was never ruled, one is drawn by copying a line the
     * engraver drew — its own width, its own colour, its own way of
     * painting, shifted to where it is wanted.
     */
    const rungs = (deg) => {
      const out = [];
      if (deg <= -1.5) for (let g = -2; g >= deg - 0.4; g -= 2) out.push(g);
      if (deg >= 9.5) for (let g = 10; g <= deg + 0.4; g += 2) out.push(g);
      return out;
    };
    const gridY = (g) => pageHeight - (staff.bottom - g * staff.half);   // page y, counted up
    const degOfLine = (p) => Math.round(degreeOf(staff, pageHeight - (p.y0 + p.y1) / 2));
    const centre = (n) => n.x + staff.space * 0.6;
    const covers = (p, n) => centre(n) > p.x0 - staff.space * 0.4 && centre(n) < p.x1 + staff.space * 0.4;

    // Where each note will be, and what it will want under or over it.
    const wants = notes.map((n) => ({ n, deg: degreeOf(staff, pageHeight - n.y) + steps }));
    const model = ruled[0] ?? ruler ?? null;
    for (const p of ruled) {
      const g = degOfLine(p);
      const kept = wants.some((w) => covers(p, w.n) && rungs(w.deg).some((r) => r === g));
      if (kept) { report.rungs.kept++; continue; }
      for (const o of p.parts) edits.push({ at: o.at, end: o.end, text: "" });
      edits.push({ at: p.end - p.paint.length, end: p.end, text: "" });
      report.rungs.gone++;
    }
    for (const w of wants) {
      for (const g of rungs(w.deg)) {
        if (ruled.some((p) => covers(p, w.n) && degOfLine(p) === g)) continue;
        if (!model) return { why: "a note moves out past the stave and there is no ruled line to copy" };
        const a = model.ctm?.[0] || 1, dd = model.ctm?.[3] || 1;
        const dx = (centre(w.n) - (model.x0 + model.x1) / 2) / a;
        const dy = (gridY(g) - (model.y0 + model.y1) / 2) / dd;
        const drawn = model.parts.map((o) => {
          const nums = o.args.map((q) => q.value);
          if (o.op === "re") { nums[0] += dx; nums[1] += dy; }
          else for (let k = 0; k + 1 < nums.length; k += 2) { nums[k] += dx; nums[k + 1] += dy; }
          return `${nums.map((q) => trim(q)).join(" ")} ${o.op}`;
        }).join(" ");
        edits.push({ at: model.end, end: model.end, text: ` ${drawn} ${model.paint}` });
        report.rungs.drawn++;
      }
    }

    /**
     * The key signature: fewer of the mark the page already writes, or
     * more of it, copied from the ones that are there.
     *
     * Nothing is drawn here. A sharp the page has never written is a
     * sharp this has no way to make — the shape lives inside the
     * engraver's font and there is no honest guess at it — so a move
     * that asks for one is refused and the caller falls back to the
     * picture, which can draw.
     */
    if (signature.kind !== read.signature.kind && signature.count && read.signature.count) {
      return { why: `this key wants ${signature.count} ${signature.kind}s and the page writes only ${read.signature.kind}s` };
    }
    const run = shows.filter((s) => {
      const yDown = pageHeight - s.y;
      return yDown > staff.top - staff.space * 3 && yDown < staff.bottom + staff.space * 3
        && s.x >= read.keyX - 0.6 && s.x <= read.keyX + read.keyW + 0.6
        && glyphs.some((q) => near(q.x - s.x, 0.6) && near(q.ty - yDown, 0.6) && q.code === read.accidentalCode);
    }).sort((a, b) => a.x - b.x);
    if (signature.count > run.length && !run.length) {
      return { why: `this key wants ${signature.count} ${signature.kind}${signature.count === 1 ? "" : "s"} and there is no such mark here to copy` };
    }
    for (const q of run) {
      const was = read.signature.kind === "sharp" ? 1 : -1;
      if (!known.has(mark(q))) known.set(mark(q), { sign: was, show: q });
    }
    const degs = signature.kind === "sharp" ? SHARP_DEGREES : FLAT_DEGREES;
    const up = read.kind === "bass" ? 2 : 0;
    const where = (k) => pageHeight - (staff.bottom - (degs[k] - up) * staff.half);

    for (const s of run.slice(signature.count)) {
      edits.push({ at: s.at, end: s.end, text: "" });
      report.signs++; report.signChange--;
    }
    if (signature.count > run.length) {
      // Set where the page sets them: the step along is the one it used,
      // and the mark sits off its own line by however far the last one did.
      const model = run[run.length - 1];
      const pitch = run.length > 1 ? (model.x - run[0].x) / (run.length - 1) : staff.space * 1.15;

      /**
       * A longer signature needs the room for it.
       *
       * Two flats becoming four is two more marks on a stave that was
       * engraved for two, and the engraver left exactly the room it
       * needed. Written without making room, the third and fourth are
       * drawn straight through the time signature — not crowded, printed
       * on top of it, so that neither can be read.
       *
       * So whatever stands between the signature and the first note
       * moves over by as much as the signature grew. If that would push
       * it into the music the page is handed back instead, because a
       * time signature shoved under a notehead is no better than one
       * written through.
       */
      const grow = (signature.count - run.length) * pitch;
      const first = Math.min(...notes.map((n) => n.x));
      const between = onStaff.filter((q) => !touched.has(q.at)
        && q.x > read.keyX + read.keyW + 0.1 && q.x < first - staff.space * 0.2
        && pageHeight - q.y > staff.top - staff.space && pageHeight - q.y < staff.bottom + staff.space);
      const edge = between.length
        ? Math.max(...between.map((q) => q.x)) + staff.space * 1.4
        : read.keyX + read.keyW;
      if (edge + grow > first - staff.space * 0.4) {
        return { why: `the longer key signature has nowhere to go on this stave` };
      }
      for (const q of between) {
        const over = (grow / (q.scale || 1)).toFixed(5), home = (-grow / (q.scale || 1)).toFixed(5);
        edits.push({ at: q.at, end: q.end,
          text: `${over} 0 Td ${joined.slice(q.at, q.end)} ${home} 0 Td` });
        report.shoved++;
      }
      const off = model.y - where(run.length - 1);
      // Written the way this one was written: the same text matrix with its
      // own translate moved, inside the block the model stands in, so the
      // font and its size are already what they should be. The matrix is
      // put back afterwards, because whatever follows was placed relative
      // to it.
      const same = (m) => m.map(trim).join(" ") + " Tm";
      const add = [];
      for (let k = run.length; k < signature.count; k++) {
        const to = [...model.tm];
        to[4] += (run[0].x + pitch * k - model.x) / (model.ctm[0] || 1);
        to[5] += (where(k) + off - model.y) / (model.ctm[3] || 1);
        add.push(`${same(to)} (${model.str})Tj`);
        report.signs++; report.signChange++;
      }
      edits.push({ at: model.end, end: model.end,
        text: " " + add.join(" ") + " " + same(model.tm) });
    }
  }
  /**
   * What each sign has to say in the new key.
   *
   * A sharp is not a sharp after the move. In E flat an E natural goes up
   * a step to an F, and the two are a semitone apart where the move is
   * two, so the F wants a sharp. Carried across unchanged the mark is not
   * untidy, it is the wrong note — which is what this did until now, on
   * every page that has a sign on an E or a B.
   *
   * How much a mark must change by does not need the mark read: it is the
   * same number for every sign on a letter, namely what a natural on that
   * letter would want after the move. Where that is nought the mark is
   * right where it stands whatever it says, and under most moves most
   * letters come out nought. Where it is not, the mark has to be read,
   * and reading which of the three it is wants its shape and so wants the
   * drawn page. Given it, the sign is read and the mark swapped for the
   * one the page already uses for what it must now say. Without it, or
   * without such a mark anywhere on the page to copy, the page is handed
   * back — a mark rewritten by guess is the one thing here that could
   * make a page say something false.
   */
  const says = new Map();                 // what a mark on the page means
  const writes = new Map();               // and which mark says that
  if (pixels) {
    /**
     * Every instance of a mark, and only an answer they all agree on.
     *
     * The shape is read off the drawn page, and one reading is not
     * evidence: the same glyph in the same file came back with one
     * upright twice and none the third time, measured at the same box.
     * A mark read wrong and then rewritten is a wrong note, so a glyph
     * whose instances disagree is treated as one this cannot read.
     *
     * No upright at all is an answer too, and a useful one. A sign is
     * built on uprights — one for a flat, two for the others — and a
     * thing standing beside a notehead with none is not a sign but an
     * articulation, a bracket, a mark of some other kind. It travels
     * with its note like anything else there and never wants rewriting.
     */
    const votes = new Map();
    for (const { s, note, staff } of signs) {
      const seen = signShape(pixels, { x: s.x, ty: pageHeight - s.y, w: staff.space * 1.3 },
        staff, note.x - staff.space * 0.08);
      const was = !seen ? null : seen.uprights === 0 ? "none"
        : seen.uprights === 1 ? -1
        : seen.uprights === 2 ? (seen.offset > 0.12 ? 0 : 1) : null;
      const key = mark(s);
      if (!votes.has(key)) votes.set(key, []);
      votes.get(key).push({ was, s });
    }
    for (const [key, all] of votes) {
      const first = all[0].was;
      if (first === null || all.some((v) => v.was !== first)) continue;   // no agreement, no answer
      says.set(key, first);
      if (first !== "none" && !writes.has(first)) writes.set(first, all[0].s);
    }
  }
  for (const [key, it] of known) {
    if (!says.has(key)) says.set(key, it.sign);
    if (!writes.has(it.sign)) writes.set(it.sign, it.show);
  }
  for (const { s, note, staff, read, steps, lift } of signs) {
    const deg = Math.round(degreeOf(staff, pageHeight - note.y));
    const letter = LETTERS[(((BOTTOM[read.kind] + deg) % 7) + 7) % 7];
    const by = respell(letter, 0, semitones, steps).sign;
    const was = by ? says.get(mark(s)) : "none";
    let text = joined.slice(s.at, s.end);
    if (by && was !== "none") {
      if (was == null) {
        return { why: `a sign on ${letter} must be rewritten and this cannot read which sign it is` };
      }
      const other = writes.get(was + by);
      if (!other || other.font !== s.font) {
        return { why: `a sign on ${letter} must become ${NAMED[was + by] ?? "a double sign"}`
          + ", and the page has not got one to copy" };
      }
      text = joined.slice(other.at, other.end);
      report.rewritten++;
    }
    const sc = s.scale || 1;
    edits.push({ at: s.at, end: s.end,
      text: `0 ${(lift / sc).toFixed(5)} Td ${text} 0 ${(-lift / sc).toFixed(5)} Td` });
  }

  report.perStaff = perStaff;
  return { edits, report, joined };
}

const NAMED = { "-2": "a double flat", "-1": "a flat", 0: "a natural", 1: "a sharp", 2: "a double sharp" };

const LETTERS = "CDEFGAB";

const trim = (n) => (Math.round(n * 1e4) / 1e4).toString();

/** The same page, stream by stream, with its music a few steps along. */
export function shiftPage(args) {
  const got = planPage(args);
  if (!got || got.why) return got ?? { why: "nothing here to move" };
  // One stream back, whatever it arrived as: the pieces were only ever a
  // way of cutting the file up, and nothing is owed to where the cuts were.
  return { text: rewrite(got.joined, got.edits), report: got.report };
}
