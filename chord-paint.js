/**
 * Putting transposed chord symbols onto a rendered page.
 *
 * The music theory lives in transpose.js and is pure. This is the other half:
 * covering what was printed and writing the new symbol where it stood. One
 * copy, used by the app and by the preview page, because the preview is what
 * a chart gets checked against and the two drifting apart would make that
 * check worth nothing.
 */
import { parseChord, transposeChord, CAPO_RE, capoLine } from "./transpose.js";

/**
 * Every chord symbol on a page, with where it sits.
 *
 * Positions come from the PDF's own text, in PDF coordinates — origin bottom
 * left — which is what `placeChords` expects to convert.
 */
export function findChords(textContent) {
  const items = (textContent.items ?? [])
    .map((item) => ({
      text: (item.str ?? "").trim(),
      x: item.transform[4],
      y: item.transform[5],
      w: item.width ?? 0,
      size: Math.abs(item.transform[3]) || 10,
    }))
    .filter((i) => i.text);

  // Reading order, not the order the PDF happens to emit its text in.
  //
  // Nothing that paints cares — every chord is drawn at its own x and y — but
  // the chart's key was being read off the first entry, and the first entry
  // was whatever the generator wrote first. On a Joy to the World whose first
  // printed chord is C, that was an F from further down the page.
  //
  // A line of chords does not share one exact y, so a row is a band rather
  // than a value: half the glyph height, which is wide enough to hold a row
  // and far narrower than the gap to the next stave.
  //
  // Every item is sorted now, not only the ones that look like chords,
  // because a chord symbol is not always one item — see below.
  const row = (a, b) => Math.max(a.size, b.size) * 0.5;
  items.sort((a, b) => {
    // PDF y counts up from the bottom of the page, so higher y is nearer the
    // top and sorts first.
    if (Math.abs(a.y - b.y) > row(a, b)) return b.y - a.y;
    return a.x - b.x;
  });

  // A chord symbol is not always one piece of text.
  //
  // Finale writes "Absus4" as three: the letter in the text font, the flat
  // as a glyph of the *music* font set a little higher, and "sus4" smaller
  // again. Reading one item at a time sees an "A" and transposes that — so
  // on a chart in E flat taken down a semitone, every A flat came back as
  // G sharp, a semitone above where it belongs, while the chords with a
  // plain letter moved correctly. Half a chart right is worse than none of
  // it: a guitarist has no way of telling which half.
  //
  // So a symbol is grown rightwards from its letter for as long as the next
  // piece is touching it and the whole still reads as a chord. "A" takes the
  // flat beside it because "Ab" is a chord; it does not take the lyric that
  // follows, because "Ababy" is not.
  const found = [];
  for (let i = 0; i < items.length; i++) {
    const head = items[i];
    if (!parseChord(head.text)) continue;
    let text = head.text, right = head.x + head.w, rise = head.size;
    let j = i + 1;
    while (j < items.length) {
      const next = items[j];
      if (Math.abs(next.y - head.y) > row(head, next)) break;
      if (next.x - right > Math.max(1.5, head.size * 0.35)) break;
      if (!parseChord(text + next.text)) break;
      text += next.text;
      right = Math.max(right, next.x + next.w);
      // A flat is set above the letter and in a larger font, so the patch
      // that covers the symbol has to reach higher than the letter does or
      // the top of the old flat is left on the page over the new chord.
      rise = Math.max(rise, next.y - head.y + next.size);
      j++;
    }
    found.push({ text, x: head.x, y: head.y, w: right - head.x, size: head.size, rise });
    i = j - 1;
  }
  return found;
}

/**
 * The capo mark, if the page has one, as something paintable.
 *
 * Reported separately from the chords rather than mixed into them, because
 * the chart's key is read off the chords and "Capo3 (G)" is not one. It is
 * shaped like a chord so the same painter can cover it and write it again.
 */
export function findCapo(textContent) {
  for (const item of textContent.items ?? []) {
    const text = (item.str ?? "").trim();
    if (!text || !CAPO_RE.test(text)) continue;
    return {
      text,
      capo: true,
      x: item.transform[4],
      y: item.transform[5],
      w: item.width,
      size: Math.abs(item.transform[3]) || 10,
    };
  }
  return null;
}

/**
 * What a printed thing becomes when the chart moves.
 *
 * One function, because the three places that paint a transposed chart — the
 * screen, the preview and the exported PDF — have to agree about every mark
 * on the page, not just about the chords. A capo number right on screen and
 * wrong in the PDF handed to the band is worse than neither being touched.
 */
export function movedText(item, semitones, flats) {
  return item.capo
    ? capoLine(item.text, semitones)
    : transposeChord(item.text, semitones, flats);
}

/** The chords and the capo together, in the order they should be painted. */
export function findMarks(textContent) {
  const chords = findChords(textContent);
  const capo = findCapo(textContent);
  return capo ? [...chords, capo] : chords;
}

/**
 * The page's own colour around a box, so a patch disappears into it.
 *
 * The whole ring, not one pixel. A single sample is a coin toss on a real
 * chart: the lyric line sits a few pixels above the chords, so the point just
 * outside the corner lands on the descender of a "g" about as often as it
 * lands on paper — and then the patch is painted in ink and leaves a black
 * rectangle where the chord was. The commonest colour around the edge is the
 * paper, because most of the edge is paper even when part of it is not.
 */
export function backgroundAround(ctx, x, y, w, h) {
  const m = 3;
  const sx = Math.max(0, Math.round(x - m));
  const sy = Math.max(0, Math.round(y - m));
  const sw = Math.min(ctx.canvas.width - sx, Math.round(w + m * 2));
  const sh = Math.min(ctx.canvas.height - sy, Math.round(h + m * 2));
  if (sw < 3 || sh < 3) return "#fff";

  let data;
  try {
    data = ctx.getImageData(sx, sy, sw, sh).data;
  } catch {
    return "#fff";
  }

  const seen = new Map();
  const note = (px, py) => {
    const i = (py * sw + px) * 4;
    // Quantised, so the anti-aliased near-whites of a scan all count as the
    // same paper rather than as a hundred different colours.
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  };
  for (let px = 0; px < sw; px++) {
    note(px, 0);
    note(px, sh - 1);
  }
  for (let py = 1; py < sh - 1; py++) {
    note(0, py);
    note(sw - 1, py);
  }

  let best = null;
  let bestCount = -1;
  for (const [key, count] of seen) {
    if (count > bestCount || (count === bestCount && key > best)) {
      best = key;
      bestCount = count;
    }
  }
  if (best === null) return "#fff";
  const channel = (shift) => ((best >> shift) & 0xf) * 17;
  return `rgb(${channel(8)},${channel(4)},${channel(0)})`;
}

/**
 * Cover each chord on an already-rendered page and write the new one.
 *
 * @param ctx        the canvas the page has just been drawn on
 * @param chords     from findChords, for this page
 * @param semitones  how far to move them
 * @param flats      whether the key it lands in is written with flats
 */
/**
 * The stave lines of a page that has just been read, as rules a patch must
 * not cross: in canvas pixels, with half the line's own thickness, so a
 * patch can stop clear of the line rather than on it.
 *
 * Takes the report `transposePage` returns, so a caller that has no staves
 * to go on — a chart with no music on it — passes nothing and loses nothing.
 */
export function staveRules(report, scale) {
  const out = [];
  for (const st of report?.perStaff ?? []) {
    const g = st.geometry;
    if (!g?.lines?.length) continue;
    const half = Math.max(1, ((g.weight ?? 1) * scale) / 2);
    for (const l of g.lines) out.push({ y: (typeof l === "number" ? l : l.y) * scale, half });
  }
  return out;
}

/**
 * @param rules  lines the patch must not take out, in canvas pixels:
 *               `{ y, half }` for each, the centre and half its thickness.
 *               Stave lines, in practice. A chord symbol sits a little above
 *               the top line of its stave, and the patch that lifts the old
 *               symbol reaches below the baseline — brackets and commas hang
 *               there — so on a chart whose symbols sit close to the music it
 *               took a bite out of the top line under every chord it changed.
 *               Measured on fixtures/words-and-music-in-g.pdf: the top line
 *               came back in three pieces, with 67 and 63 pixel gaps under
 *               the two symbols that moved.
 */
export function placeChords(ctx, chords, semitones, flats, scale, rules = []) {
  if (!semitones) return 0;
  const canvas = ctx.canvas;
  let painted = 0;

  for (const c of chords) {
    const moved = movedText(c, semitones, flats);
    if (!moved || moved === c.text) continue;
    painted++;

    const x = c.x * scale;
    const y = canvas.height - c.y * scale; // baseline, in canvas coordinates
    const h = c.size * scale;
    const pad = Math.max(2, h * 0.18);
    // How far above the baseline the old symbol reached, which is not always
    // how tall its letter is.
    const over = Math.max(h, (c.rise ?? c.size) * scale);
    // Brackets and a comma hang below the baseline, and a patch that stops at
    // it leaves their feet behind on the page under the new chord.
    const below = Math.max(3, h * 0.32);
    let top = y - over - pad;
    let bottom = y + below;
    // Stopping short of any line the padding would have crossed. The symbol's
    // own extent — its baseline and how far above it the letters reach — is
    // never given up; what is given up is the margin around it, which exists
    // for descenders and soft edges and is not worth a hole in the stave.
    for (const r of rules) {
      const edge = r.y - r.half - 1, over2 = r.y + r.half + 1;
      if (edge > y && edge < bottom) bottom = edge;
      if (over2 < y - over && over2 > top) top = over2;
    }
    const boxW = c.w * scale + pad * 2;
    const boxH = Math.max(1, bottom - top);

    ctx.fillStyle = backgroundAround(ctx, x - pad, top, boxW, boxH);
    ctx.fillRect(x - pad, top, boxW, boxH);

    ctx.fillStyle = "#000";
    ctx.textBaseline = "alphabetic";
    let size = h;
    const font = (s) => `600 ${s}px ui-sans-serif, system-ui, Helvetica, Arial, sans-serif`;
    ctx.font = font(size);
    // Shrink only when the new symbol is wider than the old one, so that a C
    // turning into a C# does not run into the chord beside it.
    const room = Math.max(c.w * scale, h * 1.2);
    const width = ctx.measureText(moved).width;
    if (width > room * 1.35) ctx.font = font(size * ((room * 1.35) / width));
    ctx.fillText(moved, x, y);
  }
  // How many were rewritten, for a screen that says what it managed rather
  // than what it attempted.
  return painted;
}
