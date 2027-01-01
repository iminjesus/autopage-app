/**
 * @file Writing music, for a page that is read and then written again.
 *
 * Volti's other way of moving a page carries the page's own ink: it lifts the
 * band the music stands in, drops it by half a space a step, and puts it back.
 * That keeps the engraver's hand, and on a printed PDF it is the right answer.
 *
 * On a photograph it is not. A photograph has no band to lift — the ink is
 * grey, the lines bow, and what comes back is the same page slightly spoiled.
 * The user, looking at a rival that reads a photograph into music and engraves
 * it afresh: "volti가 내 잉크를 지킨다는 전제는 필요없어. 사진에 한해서는."
 *
 * So these are the marks, drawn from nothing: a notehead, a stem, a hook, a
 * beam, a slur. Everything is in picture pixels and takes the stave space it
 * is drawn on, so one set of shapes serves a page photographed at any size.
 *
 * The shapes are the ones Volti's own reader accepts. That is not a
 * coincidence and it is the test: what is drawn here is read back by
 * findHeads, findStems, findBeams, findFlags and findSlurs, and has to come
 * back as the same music. A mark the reader cannot see again is a mark that
 * would be lost the next time the page is moved.
 */

/**
 * A notehead: an ellipse leaning up to the right, as an engraver's is.
 *
 * Hollow for a minim or a semibreve, which are told apart by their stem and
 * not by their head, so that is the caller's business.
 */
export function drawHead(ctx, cx, cy, space, { filled = true, ink = "#000" } = {}) {
  ctx.save();
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  ctx.ellipse(cx, cy, space * 0.62, space * 0.42, -0.25, 0, Math.PI * 2);
  if (filled) { ctx.fill(); ctx.restore(); return; }
  // A hollow head is a ring, not a thin outline, and its hole is a hole:
  // cut with the even-odd rule rather than painted white, so that the stave
  // line it sits on still shows through, as it does on a printed page.
  //
  // How thick the ring is matters more than it looks. Stroked at a seventh
  // of a space the head reader lost every minim on a stave drawn large —
  // what it looks for is a blob, and a thin ellipse of a ring is mostly
  // hole. At a ring a fifth of a space thick, with the hole narrower across
  // than along, they come back.
  ctx.ellipse(cx, cy, space * 0.38, space * 0.18, -0.25, 0, Math.PI * 2);
  ctx.fill("evenodd");
  ctx.restore();
}

/** Where a stem stands against its head, and which way it goes. */
export function stemFoot(cx, cy, space, up) {
  return { x: cx + (up ? space * 0.5 : -space * 0.5), y: cy };
}

/**
 * A stem: a upright from the head to the tip.
 *
 * Its width is the stave's own line weight, near enough — thinner and the
 * reader, which asks whether a column is narrow for its height, stops seeing
 * it as a column at all on a page photographed small.
 */
export function drawStem(ctx, x, from, to, space, { ink = "#000" } = {}) {
  const wide = Math.max(1, Math.round(space * 0.16));
  ctx.save();
  ctx.fillStyle = ink;
  ctx.fillRect(Math.round(x - wide / 2), Math.round(Math.min(from, to)),
    wide, Math.round(Math.abs(to - from)));
  ctx.restore();
}

/**
 * A hook, and the ones below it: out to the right of the stem and back,
 * curling inward.
 *
 * `into` is +1 where the stem goes up and the hooks hang down from its tip,
 * −1 where it goes down and they rise from its foot. Each further hook sits
 * just under the last, which is how a semiquaver is told from a quaver.
 */
export function drawHook(ctx, x, tip, into, hooks, space, { ink = "#000" } = {}) {
  ctx.save();
  ctx.fillStyle = ink;
  for (let k = 0; k < hooks; k++) {
    const at = tip + into * space * 0.85 * k;
    ctx.beginPath();
    ctx.moveTo(x, at);
    ctx.quadraticCurveTo(x + space * 1.25, at + into * space * 0.3,
      x + space * 0.45, at + into * space * 1.45);
    ctx.quadraticCurveTo(x + space * 0.85, at + into * space * 0.45,
      x, at + into * space * 0.5);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * A beam between two stems, and the ones below it.
 *
 * Drawn as a parallelogram rather than a stroked line: a beam's ends are cut
 * square to the page, not square to its own slope, and a thick stroked line
 * ends in a slanted edge that leaves a notch against the stem.
 */
export function drawBeam(ctx, x0, y0, x1, y1, space, { beams = 1, ink = "#000", below = true } = {}) {
  const thick = Math.max(1, space * 0.5);
  const step = (thick + space * 0.3) * (below ? 1 : -1);
  ctx.save();
  ctx.fillStyle = ink;
  for (let k = 0; k < beams; k++) {
    const a = y0 + step * k, b = y1 + step * k;
    ctx.beginPath();
    ctx.moveTo(x0, a);
    ctx.lineTo(x1, b);
    ctx.lineTo(x1, b + thick);
    ctx.lineTo(x0, a + thick);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * A slur or a tie: an arc from one point to another, bulging away from the
 * notes, thick in the middle and drawn to nothing at both ends.
 *
 * `sag` is how far the middle stands off the straight line between the ends,
 * negative for an arc over the notes. Drawn as the gap between two curves of
 * the same shape so that the middle is thick and the ends are points, which
 * is what the reader follows: a line of even thickness reads as a bar line
 * lying down.
 */
export function drawSlur(ctx, x0, y0, x1, y1, sag, space, { ink = "#000" } = {}) {
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const waist = Math.max(1, space * 0.26);
  ctx.save();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(mx, my + sag * 2, x1, y1);
  ctx.quadraticCurveTo(mx, my + sag * 2 - Math.sign(sag || 1) * waist * 2, x0, y0);
  ctx.fill();
  ctx.restore();
}

/**
 * The ledger lines a head needs, and only those.
 *
 * A head sitting on the first line above the stave needs one; the next one up
 * needs two. A head in the space between them needs the line below it only.
 */
export function drawLedgers(ctx, cx, cy, space, top, bottom, weight, { ink = "#000" } = {}) {
  const thick = Math.max(1, Math.round(weight));
  const wide = space * 1.6;
  ctx.save();
  ctx.fillStyle = ink;
  for (let y = top - space; y >= cy - space * 0.4; y -= space) {
    ctx.fillRect(Math.round(cx - wide / 2), Math.round(y - thick / 2), Math.round(wide), thick);
  }
  for (let y = bottom + space; y <= cy + space * 0.4; y += space) {
    ctx.fillRect(Math.round(cx - wide / 2), Math.round(y - thick / 2), Math.round(wide), thick);
  }
  ctx.restore();
}
