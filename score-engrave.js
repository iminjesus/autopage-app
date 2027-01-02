/**
 * Reading a photographed page as music, and engraving it again.
 *
 * `score-read.js` hands the page to a model that says, for every pixel,
 * what kind of thing that pixel is — and `staff-shift.js` then cuts those
 * marks out of the photograph and slides them up or down. That is moving
 * a picture. It works, and every week it fails in a new way: a tie left
 * behind by the note it belonged to, a ledger line that will not line up,
 * a gap in the stave where the key signature was let in. Each one is
 * fixable and there is always another, because the thing being fixed is
 * pixels, and pixels do not know they are music.
 *
 * This reads the page instead. Each system goes to a transformer trained
 * on photographs of music, which returns what it is: clefs, a key, notes
 * with pitches and durations, chords, beams, slurs, dynamics. That is a
 * score. Transposing a score is arithmetic on pitch — there is nothing to
 * smudge — and the page that comes out is drawn from scratch by an
 * engraver, so its ledger lines, its beams and its stave are correct
 * because they were never anything else.
 *
 * What is lost: the page's own ink, and with it the lyrics, the chord
 * symbols and anything else written on it that is not notes. So this is
 * for photographs, where the ink was never Volti's to keep, and never for
 * a chart whose words are the point.
 *
 * What is risked: a wrong note looks right. A mangled photograph announces
 * itself; a cleanly engraved page does not. The photograph stays, and the
 * reading is always offered beside it, never silently in its place.
 *
 *   homr — https://github.com/liebharc/homr — AGPL-3.0, used under the
 *   permission its LICENSE_EXCEPTION.md gives; weights CC BY-SA 4.0. Its
 *   transformer reads the staves, and its own Python writes the MusicXML,
 *   run here unchanged rather than translated, so that what this produces
 *   is what homr produces.
 *   Pyodide — https://pyodide.org — MPL-2.0, which runs that Python.
 *   Verovio — https://www.verovio.org — LGPL-3.0, which engraves it.
 */

import { runtime, hasGpu } from "./score-read.js";

/** Where each piece comes from. Overridable for tests. */
export const FROM = {
  encoder: new URL("./model/tromr-encoder.onnx", import.meta.url).href,
  decoder: new URL("./model/tromr-decoder.onnx", import.meta.url).href,
  vocab: new URL("./model/tromr-vocab.json", import.meta.url).href,
  python: new URL("./model/py/", import.meta.url).href,
  pyodide: new URL("./model/pyodide/", import.meta.url).href,
  verovio: new URL("./model/verovio/", import.meta.url).href,
};

const CACHE = "volti-model-v1";

// The size the transformer was trained at. A strip given to it at any
// other size reads worse, so every system is drawn into exactly this,
// whatever shape it had on the page.
const WIDE = 1280;
const TALL = 256;

// How much air homr leaves around a system, measured off the strips its
// own pipeline produces: about seven stave spaces above the top line and
// the same below the bottom one. Cutting tighter than this loses the
// ledger lines that carry the high notes; cutting wider shrinks the
// stave until the model cannot see the lines at all.
const AIR = 7;

// The transformer's own limits: where it starts, and what it says when it
// has nothing left to say.
const START = 1, NONE = 0, EOS = 2, MOST = 608;
const DEPTH = 8, HEADS = 8, HEAD = 64;

let vocab = null;
let enc = null;
let dec = null;
let py = null;
let vrv = null;
let ran = null;

/** Which the reading last ran on: "webgpu" or "wasm". */
export const ranOn = () => ran;

/**
 * A big file, fetched once and kept in the browser's cache.
 *
 * None of these are in the app's precache. Together they are a hundred
 * and twenty megabytes, and a service on Sunday morning must not wait for
 * them — reading a page is something done at home, with a signal. Once
 * they are in the cache they are there offline, like the rest of the app.
 */
async function big(url, say, what, mb) {
  let box = null;
  try { box = await caches.open(CACHE); } catch { /* private window */ }
  const had = box && await box.match(url);
  if (had) return await had.arrayBuffer();
  say?.(`fetching ${what}, ${mb} MB, once`);
  let got;
  try {
    got = await fetch(url, { mode: "same-origin" });
  } catch (err) {
    throw new Error(`${what} could not be fetched from ${url} — ${err?.message ?? err}`);
  }
  if (!got.ok) throw new Error(`${what} could not be fetched: ${got.status}`);
  const buf = await got.arrayBuffer();
  try {
    await box?.put(url, new Response(buf.slice(0), { headers: got.headers }));
  } catch { /* out of room: it will be fetched again next time */ }
  return buf;
}

/** The two halves of the transformer, ready to run. */
async function reader(say, only) {
  if (enc && dec && (!only || ran === only)) return;
  const o = await runtime(say);
  const [a, b, v] = await Promise.all([
    big(FROM.encoder, say, "the reader's eye", 50),
    big(FROM.decoder, say, "the reader's voice", 45),
    (await fetch(FROM.vocab)).json(),
  ]);
  vocab = v;
  // One at a time, the way `score-read` asks, and for the same reason: a
  // page read on the graphics card takes seconds and a page read on the
  // processor takes a minute, and somebody about to wait should be told
  // which. The decoder is asked for a word at a time, hundreds of times,
  // so if either of the two is going to run on the card it is this one.
  for (const on of only ? [only] : hasGpu() ? ["webgpu", "wasm"] : ["wasm"]) {
    try {
      const how = { executionProviders: [on], graphOptimizationLevel: "all" };
      enc = await o.InferenceSession.create(a, how);
      dec = await o.InferenceSession.create(b, how);
      ran = on;
      break;
    } catch (e) {
      enc = dec = null;
      if (on === "wasm") throw e;
    }
  }
  say?.(ran === "webgpu" ? "reading on the graphics card" : "reading on the processor");
}

/**
 * Which staves belong together.
 *
 * Volti finds five-line staves, one at a time; a piano system is two of
 * them and the transformer wants both at once, because a piano score's
 * two hands are one stream of music and it reads them interleaved. Inside
 * a system the two staves are close; between systems they are far. So
 * each stave is paired with its neighbour when that neighbour is nearer
 * than the one after it.
 */
export function grandStaves(staves) {
  const gaps = [];
  for (let i = 1; i < staves.length; i++) gaps.push(staves[i].top - staves[i - 1].bottom);
  // A page of single staves has one gap, repeated. Comparing each gap with
  // the one after it finds a pair in that too — the last two staves, where
  // there is no gap after to lose to — so the question is first whether
  // this page has two kinds of gap at all.
  const near = Math.min(...gaps, Infinity);
  const far = Math.max(...gaps, 0);
  const out = [];
  if (!gaps.length || far < near * 1.6) {
    for (let i = 0; i < staves.length; i++) out.push([i, i]);
    return out;
  }
  const between = (near + far) / 2;
  for (let i = 0; i < staves.length; i++) {
    if (out.length && out[out.length - 1][1] === i) continue;
    if (i + 1 < staves.length && gaps[i] < between) out.push([i, i + 1]);
    else out.push([i, i]);
  }
  return out;
}

/** One system, drawn into the shape the transformer reads. */
export function stripOf(source, staves, pair, scale) {
  const [a, z] = pair;
  const sp = (staves[a].space + staves[z].space) / 2;
  const top = staves[a].top - AIR * sp;
  const bot = staves[z].bottom + AIR * sp;
  const x0 = Math.min(staves[a].x0, staves[z].x0);
  const x1 = Math.max(staves[a].x1, staves[z].x1);
  const c = document.createElement("canvas");
  c.width = WIDE; c.height = TALL;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff";
  g.fillRect(0, 0, WIDE, TALL);
  g.imageSmoothingQuality = "high";
  g.drawImage(source, x0 * scale, top * scale, (x1 - x0) * scale, (bot - top) * scale,
    0, 0, WIDE, TALL);
  return g.getImageData(0, 0, WIDE, TALL);
}

/** The largest of a row of numbers, which is all greedy decoding is. */
function best(t) {
  const n = t.dims[t.dims.length - 1];
  const d = t.data;
  const at = d.length - n;
  let top = 0;
  for (let i = 1; i < n; i++) if (d[at + i] > d[at + top]) top = i;
  return top;
}

/**
 * One system, read.
 *
 * The encoder looks at the whole strip once. The decoder then says one
 * symbol at a time, each from what it said before, keeping what it has
 * worked out so far in thirty-two tensors that go back in at the next
 * step. After the first step it is given one column of the encoder's
 * answer instead of all of it — the model was exported that way.
 */
async function readStrip(o, px, onStep) {
  const x = new Float32Array(WIDE * TALL);
  // what homr normalizes by, and the numbers are its own
  for (let i = 0; i < x.length; i++) x[i] = (px.data[i * 4] / 255 - 0.7931) / 0.1738;
  onStep?.(0, 0, "looking");
  await breathe();
  const began = performance.now();
  const ctx = (await enc.run({
    input: new o.Tensor("float32", x, [1, 1, TALL, WIDE]),
  })).output;
  const one = new o.Tensor("float32", ctx.data.slice(0, ctx.dims[2]), [1, 1, ctx.dims[2]]);
  const num = (v) => new o.Tensor("int64", BigInt64Array.from([BigInt(v)]), [1, 1]);
  let cache = [];
  for (let i = 0; i < DEPTH * 4; i++) {
    cache.push(new o.Tensor("float32", new Float32Array(0), [1, HEADS, 0, HEAD]));
  }
  let rhythm = START, pitch = NONE, lift = NONE, art = NONE, slur = NONE;
  const said = [];
  for (let step = 0; step < MOST; step++) {
    const feed = {
      rhythms: num(rhythm), pitchs: num(pitch), lifts: num(lift),
      articulations: num(art), slurs: num(slur),
      context: step === 0 ? ctx : one,
      cache_len: new o.Tensor("int64", BigInt64Array.from([BigInt(step)]), [1]),
    };
    for (let i = 0; i < cache.length; i++) feed["cache_in" + i] = cache[i];
    const r = await dec.run(feed);
    cache = cache.map((_, i) => r["cache_out" + i]);
    rhythm = best(r.out_rhythms);
    pitch = best(r.out_pitchs);
    lift = best(r.out_lifts);
    art = best(r.out_articulations);
    slur = best(r.out_slurs);
    const where = best(r.out_positions);
    if (rhythm === EOS) break;
    said.push([vocab.rhythm[rhythm], vocab.pitch[pitch], vocab.lift[lift],
      vocab.articulation[art], vocab.slur[slur], vocab.position[where]].join(" "));
    // Said out loud every so often, and the screen given a moment to draw
    // it. A system is two or three hundred of these, and `await` on its
    // own does not let a browser paint: a card that only moves when a
    // whole system is done does not move at all for minutes, which is
    // exactly what a stuck one looks like. "이 상태에서 안 움직여."
    if ((step & 7) === 7) {
      onStep?.(step + 1, said.length, "reading");
      await breathe();
      // Is this going to finish today?
      //
      // The card is asked for a word at a time, hundreds of times over,
      // and each ask is a handful of small tensors in and the same back
      // out. That shape is the one a graphics card is worst at: the work
      // is nothing and the crossing is everything. On a processor it is a
      // tenth of a second a symbol, measured; on a phone's card it can be
      // very much worse, and there is no way to know which from here
      // except to start and watch the clock.
      //
      // So the clock is watched. If the first stretch is crawling, the
      // reading says so and is begun again on the processor, which is
      // slow but known. Nobody should sit in front of a bar that is not
      // moving while a faster road is right there.
      if (step === clock.check && !moved && (ran === "webgpu" || clock.pretendCard)
        && (performance.now() - began) / (step + 1) > clock.crawl) {
        throw new Slow((performance.now() - began) / (step + 1));
      }
    }
  }
  return said;
}

/** A moment for the screen, which `await` alone does not give it. */
const breathe = () => new Promise((ok) => setTimeout(ok, 0));

/**
 * How far in to look at the clock, and how slow is too slow, a symbol.
 *
 * Open so that a test can make the reader impatient and prove the road
 * back works. A container has no graphics card, so the only way to see
 * that branch run is to say there is one.
 */
export const clock = { check: 23, crawl: 700, pretendCard: false };

/** Set once the card has been given up on, so it is asked about once. */
let moved = false;

/** Thrown when the card is slower than the processor would be. */
class Slow extends Error {
  constructor(ms) {
    super(`${Math.round(ms)} ms a symbol`);
    this.ms = ms;
  }
}

/** Every system of the page, read, in the order a reader would. */
export async function readPage(source, staves, scale, say, onSystem) {
  const o = await runtime(say);
  await reader(say);
  const pairs = grandStaves(staves);
  const said = [];
  const counts = [];
  for (let i = 0; i < pairs.length; i++) {
    const strip = stripOf(source, staves, pairs[i], scale);
    const tell = (step, got, what) => onSystem?.(i + 1, pairs.length, step, got, what);
    let mine;
    try {
      mine = await readStrip(o, strip, tell);
    } catch (err) {
      if (!(err instanceof Slow)) throw err;
      say?.(`the graphics card is slow here (${err.message}) — `
        + `beginning again on the processor`);
      enc = dec = null;
      moved = true;
      await reader(say, "wasm");
      mine = await readStrip(o, strip, tell);
    }
    counts.push(mine.length);
    for (const one of mine) said.push(one);
    said.push("newline . . . . .");      // how homr separates systems
  }
  return { said, counts, systems: pairs.length };
}

/**
 * Python, with homr's own writer in it.
 *
 * Laying a stream of symbols out into measures, voices, ties, stems and
 * beams is two thousand lines of homr's Python, and translating two
 * thousand lines is two thousand chances to differ from it. So the Python
 * runs here instead, unchanged, and what this produces is what homr
 * produces — which is a thing a test can check, and does.
 */
async function python(say) {
  if (py) return py;
  say?.("loading the score writer");
  const { loadPyodide } = await import(/* @vite-ignore */ FROM.pyodide + "pyodide.mjs");
  const at = await loadPyodide({ indexURL: FROM.pyodide });
  /**
   * The writer's own files, fetched and laid out where Python expects.
   *
   * Each one is looked at before it is written. A file server that has
   * not got a file does not say nothing — it says "not found" and hands
   * over a page of HTML saying so, and a page of HTML written to disk
   * under a .py name is a Python file until Python reads it. Which it
   * did, two minutes into a reading, and complained about a decimal
   * literal in a stylesheet:
   *
   *     File "/homr/homr/__init__.py", line 14
   *       .container { margin: 50px auto 40px auto; ... }
   *     SyntaxError: invalid decimal literal
   *
   * That was GitHub Pages, which runs Jekyll, which leaves out every
   * file whose name begins with an underscore — so all four of homr's
   * `__init__.py` were missing and nothing said so until the end. The
   * missing files are put back by `.nojekyll` at the root. This is the
   * other half: a reading that cannot be done is a reading that stops at
   * once, naming the file.
   */
  const told = await fetch(FROM.python + "files.json");
  if (!told.ok) throw new Error(`the writer is missing files.json (${told.status})`);
  const list = await told.json();
  at.FS.mkdir("/homr");
  for (const f of list) {
    const got = await fetch(FROM.python + f);
    if (!got.ok) throw new Error(`the writer is missing ${f} (${got.status})`);
    const text = await got.text();
    if (/^\s*<(!doctype|html)/i.test(text)) {
      throw new Error(`the writer's ${f} came back as a web page, not a file`);
    }
    const parts = f.split("/");
    parts.pop();
    let dir = "/homr";
    for (const d of parts) { dir += "/" + d; try { at.FS.mkdir(dir); } catch { /* there */ } }
    at.FS.writeFile("/homr/" + f, text);
  }
  at.runPython(`
import sys
sys.path.insert(0, "/homr")
import json
import xml.etree.ElementTree as ET
from homr.music_xml_generator import generate_xml, XmlGeneratorArguments
from homr.transformer.vocabulary import EncodedSymbol, remove_duplicated_symbols
from homr.triplet_restoration import restore_unmarked_triplets


def harmony(root):
    """One chord symbol, as MusicXML says one.

    Root, and a minor m where the page had one. Nothing else is written,
    because nothing else was read: a symbol with more on it than its own
    root is left off the page rather than set down as a chord nobody
    played.
    """
    step, rest = root[0], root[1:]
    minor = rest.endswith("m")
    if minor:
        rest = rest[:-1]
    h = ET.Element("harmony", {"print-frame": "no"})
    r = ET.SubElement(h, "root")
    ET.SubElement(r, "root-step").text = step
    if rest in ("#", "b"):
        ET.SubElement(r, "root-alter").text = "1" if rest == "#" else "-1"
    ET.SubElement(h, "kind").text = "minor" if minor else "major"
    return h


def with_bass(h, bass):
    """The note under the slash, where the page wrote one."""
    b = ET.SubElement(h, "bass")
    ET.SubElement(b, "bass-step").text = bass[0]
    if bass[1:] in ("#", "b"):
        ET.SubElement(b, "bass-alter").text = "1" if bass[1:] == "#" else "-1"
    return h


def put_chords(root, chords):
    """Each chord over the measure and the note the page put it over.

    A chord symbol belongs before the note it is sung against, which is
    how MusicXML says where one stands. The page gives how far across its
    own measure the symbol was written; the measure gives how far through
    itself each note is. The nearest note wins.
    """
    measures = list(root.iter("measure"))
    by_measure = {}
    for c in chords:
        by_measure.setdefault(int(c["measure"]), []).append(c)
    for number, here in sorted(by_measure.items()):
        if number < 1 or number > len(measures):
            continue
        measure = measures[number - 1]
        kids = list(measure)
        marks = []
        at = 0
        for kid in kids:
            if kid.tag == "note":
                marks.append((at, kid))
                if kid.find("chord") is None:
                    at += int(kid.findtext("duration", "0") or 0)
            elif kid.tag in ("backup", "forward"):
                step = int(kid.findtext("duration", "0") or 0)
                at += -step if kid.tag == "backup" else step
        if not marks or at <= 0:
            continue
        for c in sorted(here, key=lambda c: c["at"], reverse=True):
            want = float(c["at"]) * at
            _, note = min(marks, key=lambda m: abs(m[0] - want))
            h = harmony(c["said"])
            if c.get("bass"):
                with_bass(h, c["bass"])
            measure.insert(list(measure).index(note), h)


def write(said, title, chords=None):
    staff = [EncodedSymbol(*line.split(" ")) for line in said]
    # what homr does once a voice's systems are joined: the clef, key and
    # time that a continuation system repeats are not new ones, and the
    # transformer marks only some of the triplets it reads
    staff = restore_unmarked_triplets(remove_duplicated_symbols(staff))
    # Nothing is told about a lower staff, so the page decides from what
    # was read on it. A lead sheet is one stave to a system and has no
    # bass clef anywhere on it; saying it has one put an empty stave under
    # every line of it: "낮은음자리표도 없는데 굳이 남겨놔야돼?"
    root = generate_xml(XmlGeneratorArguments(True), [staff], title, None, None)
    if chords:
        put_chords(root, chords)
    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="unicode")
`);
  py = at;
  return py;
}

/**
 * What key the reading itself says the page is in.
 *
 * The transformer reads each system alone and writes a key signature at
 * the head of each, so a page comes back with one answer per system and
 * nothing making them agree. Counting them is the cheapest way to ask the
 * reading what it thinks: four systems saying four flats and one saying
 * none is a page in four flats with one system misread, not a page that
 * changes key every line.
 *
 * Returns the count that won, whether it won outright, and the tally, so
 * a caller can decide what to do about a tie. Null when the reading has
 * no key signature in it at all.
 */
export function keyVote(said) {
  const seen = new Map();
  for (const line of said) {
    if (!line.startsWith("keySignature_")) continue;
    const n = Number.parseInt(line.slice("keySignature_".length), 10);
    if (Number.isInteger(n)) seen.set(n, (seen.get(n) ?? 0) + 1);
  }
  if (!seen.size) return null;
  let best = null;
  let most = -1;
  let tied = false;
  for (const [n, count] of seen) {
    if (count > most) { best = n; most = count; tied = false; } else if (count === most) tied = true;
  }
  return { best, tied, counts: [...seen.entries()].sort((a, z) => z[1] - a[1]) };
}

/**
 * How many measures each system of a reading has.
 *
 * The reading runs the systems together, one after another, separated by
 * the newline the transformer writes between them. Counting the bar
 * lines in each is how a photograph's own measures are matched up with
 * the ones about to be engraved: if the two disagree there is no sense
 * in putting a chord over the fourth measure of either.
 */
export function measuresPerSystem(said) {
  const out = [];
  let here = 0;
  let any = false;
  for (const line of said) {
    if (line.startsWith("newline")) { out.push(here + (any ? 1 : 0)); here = 0; any = false; continue; }
    // Two bar lines with nothing between them are one bar line. A repeat
    // at the end of a system comes back as a repeat mark and a bar line,
    // one after the other, and counting both made a system of eight
    // measures into one of nine — which put every chord symbol after it
    // a measure out, and the last one off the end of the piece.
    if (/^(barline|doublebarline|bolddoublebarline|repeat)/.test(line)) {
      if (any) here++;
      any = false;
      continue;
    }
    // A measure is a measure because there is something to play in it.
    // Between the repeat at the end of a system and the bar line that
    // closes it stands a voltaStop, which is a bracket rather than a
    // beat; counting it as a measure of its own made a system of eight
    // into one of nine, and put every chord symbol after it a measure
    // out with the last one off the end of the piece.
    if (/^(note|rest|chord)/.test(line)) any = true;
  }
  if (any || here) out.push(here + (any ? 1 : 0));
  return out;
}

/**
 * What the page says, as MusicXML.
 *
 * `fifths` is the key the page is to be written in, counted the way a key
 * signature is: one for each sharp, minus one for each flat. Given, it
 * replaces the signature at the head of every system — which is the point,
 * because the transformer reads each system on its own and can disagree
 * with itself: on the test photograph it reads the first system in C and
 * the second in G, which no engraver ever wrote. One answer a reader can
 * see and fix beats two a reader cannot. Which answer to give is the
 * caller's to decide; `keyVote` is half of how.
 */
export async function toMusicXML(said, title, say, opts = {}) {
  const at = await python(say);
  const fifths = opts.fifths;
  const told = Number.isInteger(fifths)
    ? said.map((line) => (line.startsWith("keySignature_")
      ? `keySignature_${fifths}${line.slice(line.indexOf(" "))}`
      : line))
    : said;
  at.FS.writeFile("/homr/said.json", JSON.stringify(told));
  at.FS.writeFile("/homr/chords.json", JSON.stringify(opts.chords ?? []));
  at.globals.set("_title", title ?? "");
  return at.runPython(
    `write(json.load(open("/homr/said.json")), _title,`
    + ` json.load(open("/homr/chords.json")))`);
}

/** The engraver, fetched once. */
async function engraver(say) {
  if (vrv) return vrv;
  say?.("loading the engraver");
  const make = (await import(/* @vite-ignore */ FROM.verovio + "verovio-module.mjs")).default;
  const { VerovioToolkit } = await import(/* @vite-ignore */ FROM.verovio + "verovio.mjs");
  vrv = new VerovioToolkit(await make());
  return vrv;
}

/**
 * The score, drawn — in whatever key is asked for.
 *
 * `by` is in semitones, the way the rest of Volti counts. The engraver
 * wants an interval, and which one matters: a semitone up from C is D flat
 * and not C sharp unless the music says so, so the names below are the
 * ones a musician would write for a score going up by that much.
 */
const STEP = ["P1", "m2", "M2", "m3", "M3", "P4", "A4", "P5", "m6", "M6", "m7", "M7"];

export async function engrave(xml, opts = {}) {
  const tk = await engraver(opts.say);
  const by = ((opts.by ?? 0) % 12 + 12) % 12;
  const up = (opts.by ?? 0) >= 0;
  const how = { transpose: by ? (up ? "" : "-") + STEP[up ? by : 12 - by] : "" };
  tk.setOptions({
    pageWidth: opts.width ?? 2100,
    pageHeight: opts.height ?? 2970,
    scale: opts.scale ?? 40,
    // Normally the page is as tall as the music needs. Drawn in place of a
    // photograph it is the other way round: the page is the shape the file's
    // page is, and the music is set to fit it, so that one page of the file
    // stays one page on the screen and turning still means turning.
    adjustPageHeight: opts.adjust ?? true,
    // Room under each system, for a page whose words are kept as the
    // photograph has them rather than set again: the engraver puts
    // systems as close as the music allows, which is closer than a line
    // of words under every one of them.
    //
    // Every one of these is named on every call, wanted or not, and
    // that matters more than it looks. The engraver is one object that
    // lives as long as the tab does, and setting options merges into
    // what it already holds rather than replacing it. Named only when
    // wanted, an option stays behind: a page set with its own line
    // breaks left the next page being measured with them too, which is
    // a measurement that can never fail and drove the search for a page
    // size down to its floor; a page transposed and then asked for in
    // its own key again came back still transposed. So the defaults are
    // written out here, and what the engraver holds is what it was told
    // this time.
    spacingSystem: opts.apart ?? 12,
    pageMarginBottom: opts.apart ? 160 : 50,
    // Where the lines break. "auto" lets the engraver choose, which is
    // what it is for; "encoded" makes it break where the score says,
    // which is where the page the score was read from broke.
    breaks: opts.breaks ?? "auto",
    footer: "none",
    header: "auto",
    ...how,
  });
  if (!tk.loadData(xml)) throw new Error("the engraver could not read the score");
  const pages = tk.getPageCount();
  const out = [];
  for (let i = 1; i <= pages; i++) out.push(tk.renderToSVG(i));
  return out;
}
