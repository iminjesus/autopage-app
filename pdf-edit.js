/**
 * A PDF's own drawing, read as the file wrote it.
 *
 * Everything the app does to a score it does to a picture of one: the page
 * is drawn at three times its size and then the ink is pushed around. That
 * is the only way in for a photograph, and it is the wrong way in for a
 * file that still knows what it drew. A page exported by a notation
 * program carries its music as instructions — this glyph here, that line
 * from here to there — and moving a note is then changing a number rather
 * than lifting a band of pixels and hoping what comes with it belongs.
 *
 * What makes that practical is that a transposition is one move. Every
 * note on a stave goes up or down the same number of steps, so its stem,
 * its beam, its slur and its dot go with it by the same amount; nothing
 * has to be re-laid-out and nothing has to be redrawn. The work is to say
 * which instructions are the music and which are the stave it is written
 * on, and then to add one number to the first lot.
 *
 * This module is the reading and writing. It knows nothing about music.
 */

/**
 * Not line by line.
 *
 * The first engraver this was tried on writes one operator to a line, and
 * splitting the stream on newlines read it perfectly. The second wraps at
 * eighty columns, so an operator lands on the line after its operands and
 * a single line reads `l 86.4 698.7 l 86.6 699.1 l`. Every rule written
 * against lines found nothing at all on that file — not wrongly, which
 * would have shown, but silently.
 *
 * So the stream is tokenised. It is a small syntax: numbers, names,
 * strings, arrays, dictionaries, operators, and one awkward corner where
 * an inline image puts raw bytes in the middle of it.
 */
export function tokens(text) {
  const out = [];
  const n = text.length;
  let i = 0;
  const ws = (c) => c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0";
  while (i < n) {
    const c = text[i];
    if (ws(c)) { i++; continue; }
    const at = i;
    if (c === "%") { while (i < n && text[i] !== "\n" && text[i] !== "\r") i++; continue; }
    if (c === "(") {
      let depth = 0;
      for (; i < n; i++) {
        if (text[i] === "\\") { i++; continue; }
        if (text[i] === "(") depth++;
        else if (text[i] === ")" && --depth === 0) { i++; break; }
      }
      out.push({ kind: "string", at, end: i, value: text.slice(at + 1, i - 1) });
      continue;
    }
    if (c === "<" && text[i + 1] === "<") {
      let depth = 0;
      for (; i < n; i++) {
        if (text[i] === "<" && text[i + 1] === "<") { depth++; i++; }
        else if (text[i] === ">" && text[i + 1] === ">") { i++; if (--depth === 0) { i++; break; } }
      }
      out.push({ kind: "dict", at, end: i, value: text.slice(at, i) });
      continue;
    }
    if (c === "<") { while (i < n && text[i] !== ">") i++; i++; out.push({ kind: "hex", at, end: i, value: text.slice(at + 1, i - 1) }); continue; }
    if (c === "[" || c === "]") { i++; out.push({ kind: c, at, end: i, value: c }); continue; }
    if (c === "/") { i++; while (i < n && !ws(text[i]) && !"()<>[]{}/%".includes(text[i])) i++; out.push({ kind: "name", at, end: i, value: text.slice(at + 1, i) }); continue; }
    if (c === "+" || c === "-" || c === "." || (c >= "0" && c <= "9")) {
      i++; while (i < n && ((text[i] >= "0" && text[i] <= "9") || text[i] === "." || text[i] === "-" || text[i] === "+" || text[i] === "e" || text[i] === "E")) i++;
      out.push({ kind: "number", at, end: i, value: Number(text.slice(at, i)) });
      continue;
    }
    i++; while (i < n && !ws(text[i]) && !"()<>[]{}/%".includes(text[i])) i++;
    const op = text.slice(at, i);
    out.push({ kind: "op", at, end: i, value: op });
    // An inline image hides raw bytes between ID and EI, and they are not
    // tokens. Walk to the EI that stands on its own.
    if (op === "BI") {
      const id = text.indexOf("ID", i);
      if (id < 0) break;
      let k = id + 3;
      while (k < n && !(ws(text[k - 1]) && text[k] === "E" && text[k + 1] === "I" && (k + 2 >= n || ws(text[k + 2])))) k++;
      i = Math.min(n, k + 2);
    }
  }
  return out;
}

/** The same tokens, gathered into the operators they belong to. */
export function ops(text) {
  const out = [];
  let args = [];
  let from = -1;
  for (const t of tokens(text)) {
    if (from < 0) from = t.at;
    if (t.kind === "op") {
      out.push({ op: t.value, args, at: from, end: t.end });
      args = []; from = -1;
      continue;
    }
    if (t.kind === "]" || t.kind === "[") continue;
    args.push(t);
  }
  return out;
}

const mul = (m, o) => [
  m[0] * o[0] + m[1] * o[2], m[0] * o[1] + m[1] * o[3],
  m[2] * o[0] + m[3] * o[2], m[2] * o[1] + m[3] * o[3],
  m[4] * o[0] + m[5] * o[2] + o[4], m[4] * o[1] + m[5] * o[3] + o[5],
];

/**
 * What the page draws, and where on the page it draws it.
 *
 * Every mark comes back with the span of the stream it was written in, so
 * that what is decided about it can be written back to that span and
 * nothing else. Positions are the page's own, in points from its corner,
 * whatever nest of transforms the file reached them through.
 */
export function marks(text) {
  const shows = [], paths = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  /**
   * A path ends where it is painted, not where its `q` closes.
   *
   * One engraver wraps every line in its own `q … Q`, and closing a path
   * at `Q` read that file perfectly. Another sets the page's scale once
   * and then draws forty stave lines, five bar lines and every stem one
   * after another inside it. Closed at `Q`, the whole page came back as a
   * single path from corner to corner, and the rule that finds a stave by
   * its long flat rules found none at all.
   */
  let open = null;
  let cm = null;                         // the transform this path was given
  let tm = null, tlm = null, size = 1, font = null, leading = 0;
  let rise = 0;
  const num = (a, k) => Number(a[k]?.value ?? 0);
  const put = (o, x, y) => {
    if (!open) open = { at: o.at, ctm, cm, pts: [], parts: [], fill: false, curve: false };
    open.pts.push([ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
  };

  for (const o of ops(text)) {
    switch (o.op) {
      case "q": stack.push([ctm, cm]); break;
      case "Q": { const [c, k] = stack.pop() ?? [ctm, cm]; ctm = c; cm = k; break; }
      case "cm": {
        const m = [num(o.args, 0), num(o.args, 1), num(o.args, 2), num(o.args, 3), num(o.args, 4), num(o.args, 5)];
        ctm = mul(m, ctm);
        cm = { at: o.at, end: o.end, m };
        break;
      }
      case "m": case "l":
        put(o, num(o.args, 0), num(o.args, 1));
        open.parts.push(o);
        break;
      case "c": case "v": case "y":
        open ??= { at: o.at, ctm, cm, pts: [], parts: [], fill: false, curve: false };
        open.curve = true;
        for (let k = 0; k + 1 < o.args.length; k += 2) put(o, num(o.args, k), num(o.args, k + 1));
        open.parts.push(o);
        break;
      case "re": {
        const [x, y, w, h] = [num(o.args, 0), num(o.args, 1), num(o.args, 2), num(o.args, 3)];
        put(o, x, y); put(o, x + w, y + h);
        open.parts.push(o);
        break;
      }
      case "h": break;
      case "S": case "s": case "f": case "F": case "f*":
      case "B": case "B*": case "b": case "b*": case "n": {
        if (!open) break;
        if ("fFB b*".includes(o.op[0]) && o.op !== "n" && o.op !== "S" && o.op !== "s") open.fill = true;
        const xs = open.pts.map((q) => q[0]), ys = open.pts.map((q) => q[1]);
        paths.push({ at: open.at, end: o.end, cm: open.cm, ctm: open.ctm, parts: open.parts,
          fill: open.fill, curve: open.curve, paint: o.op,
          x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
        open = null;
        break;
      }
      case "W": case "W*": break;
      case "BT": tm = tlm = [1, 0, 0, 1, 0, 0]; rise = 0; break;
      case "ET": tm = tlm = null; break;
      case "Tf": font = o.args[0]?.value ?? null; size = num(o.args, 1); break;
      case "TL": leading = num(o.args, 0); break;
      /**
       * A glyph set above its own line: `Ts`, text rise.
       *
       * It is meant for a superscript and this engraver uses it for the
       * stave. A run of repeated notes is written as one show with the
       * line set at one pitch, and the rise lifts the whole run to
       * another. Untracked, seventy of this chart's hundred and
       * seventy-seven noteheads were reported two and three tenths of a
       * point from where they are — which is exactly half a space, so
       * they did not look wrong, they looked like the note next door.
       */
      case "Ts": rise = num(o.args, 0); break;
      case "Tm": tm = tlm = [num(o.args, 0), num(o.args, 1), num(o.args, 2), num(o.args, 3), num(o.args, 4), num(o.args, 5)]; break;
      case "Td": if (tlm) tm = tlm = mul([1, 0, 0, 1, num(o.args, 0), num(o.args, 1)], tlm); break;
      case "TD": if (tlm) { leading = -num(o.args, 1); tm = tlm = mul([1, 0, 0, 1, num(o.args, 0), num(o.args, 1)], tlm); } break;
      case "T*": if (tlm) tm = tlm = mul([1, 0, 0, 1, 0, -leading], tlm); break;
      case "Tj": case "'": case "\"": case "TJ": {
        if ((o.op === "'" || o.op === "\"") && tlm) tm = tlm = mul([1, 0, 0, 1, 0, -leading], tlm);
        const show = o.args.filter((a) => a.kind === "string" || a.kind === "hex");
        if (tm && show.length) {
          const m = mul(mul([1, 0, 0, 1, 0, rise], tm), ctm);
          shows.push({ font, size: Math.abs(tm[3]) * Math.abs(ctm[3]) * (size || 1),
            scale: Math.abs(tm[3]) || 1, hex: show[0].kind === "hex",
            // The matrices themselves, so that a copy of this glyph can be
            // set the way this engraver sets one: the size lives in `Tf`
            // for one of them and in the text matrix for another, and a
            // copy written to the wrong convention comes out a hairline.
            tm: [...tm], ctm: [...ctm],
            str: show[0].value, parts: show.length, x: m[4], y: m[5], at: o.at, end: o.end });
        }
        break;
      }
    }
  }
  return { shows, paths };
}

/**
 * The stream with some spans written differently.
 *
 * Applied back to front so that every span still means what it meant when
 * it was found; an edit that overlaps one already made is refused rather
 * than silently losing one of them.
 */
export function rewrite(text, edits) {
  const sorted = [...edits].sort((a, b) => b.at - a.at);
  let out = text, last = Infinity;
  for (const e of sorted) {
    if (e.end > last) throw new Error(`overlapping edits at ${e.at}..${e.end}`);
    out = out.slice(0, e.at) + e.text + out.slice(e.end);
    last = e.at;
  }
  return out;
}
