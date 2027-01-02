/**
 * Volti — automatic page turning for PDF sheet music.
 *
 * Named for what is printed at the foot of an orchestral page when the next
 * one has to be got to in a hurry: volti subito, turn at once.
 *
 * The app never tries to know where in the score the player is. It answers one
 * question per page: has the player reached the end of it yet?
 *
 * Two weak signals combine into one reliable trigger:
 *
 *   1. Coarse timing opens a window. A rehearsal pass measures how long each
 *      page ran, so the app knows roughly when the end is due. It only has to
 *      be right within a few seconds, and it re-anchors on every turn so error
 *      never accumulates across pages.
 *   2. Inside that window only, a chroma template matcher confirms the moment
 *      against how the end of that page sounded during the rehearsal.
 *
 * Neither works alone: timing drifts, and the matcher would fire on false
 * positives if it listened across the whole page. Gated together they don't.
 *
 * Nothing here reads the score. No optical music recognition, no staff
 * detection — the templates come from the audio, so the PDF is only ever drawn.
 * See docs/design.md.
 */

// Shown on screen so a bug report can name the build it came from, rather than
// leaving "did the pull actually take?" as an open question.
const BUILD = "2027-01-02r the set names, written in letters the page has";

import * as pdfjsLib from "./vendor/pdf.js";
import { spelling, keyName, parseChord, keyFromChords, signaturePitch,
         capoLine, CAPO_MAX } from "./transpose.js";
import { findChords, findCapo, findMarks, placeChords, staveRules } from "./chord-paint.js";
import * as metronome from "./tempo.js";
import { pitchFrom, noteFrom, IN_TUNE_CENTS } from "./tuner.js";
import { packBackup, readBackup, unpack, countBackup } from "./backup.js";
import * as practice from "./practice.js";
import * as dates from "./dates.js";
import * as wire from "./marks-wire.js";
import {
  findPage, pageShape, pageMap, warpBand, flatten, pagePoints, convex,
} from "./photo-page.js";
import {
  titleFrom, fromMetadata, fromFileName, pickSearch, creditNames,
} from "./score-title.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.js";

// --- Tuning constants ---
const MAX_CACHED_PAGES = 6;
const MAX_DPR = 2; // a 3x phone triples raster cost for no gain on a score

const state = {
  doc: null,
  page: 1,
  pageCount: 0,
  name: null, // the file it came from, for error messages
  scoreId: null, // its key in the store: a hash of its contents
  measures: new Map(), // page -> measures counted from the PDF's own drawing ops
  templates: new Map(), // page -> chroma heard just before a previous turn
  turnAt: null, // seconds; when the schedule says this page ends
  turnedBy: null, // what fired the last turn
  turnLog: [], // recent turns with their cause, so none of them is a mystery
  anchorIsEarly: false, // the anchor sits `leadBars` before the page's first bar
};

const el = {};
for (const id of [
  "score", "scoreCanvas", "scoreEmpty", "fileInput", "scoreError", "loading",
  "pageStack", "pageClip", "inkCanvas", "inkBar", "saveMarkedBtn",
  "cueLayer", "linkCard", "linkWhat", "linkUrl", "linkSave", "linkCancel", "linkRemove",
  "linkFind", "linkAt", "linkSwap", "linkNote", "linkPaste", "linkBits",
  "memoTabType", "memoTabDraw", "memoText", "memoPad", "memoCanvas",
  "memoPen", "memoErase", "memoUndo", "memoClear", "memoNote", "memoTabRec",
  "memoTabLink",
  "takeBox", "takeBtn", "takeBtnLabel", "takeStrip", "takeKeepRow", "takeKeep",
  "takePlayer",
  "findWrap", "findBox", "findWords", "findGo", "findFrom", "findSlot",
  "scoreLog", "folderRow",
  "findHits", "findSaid", "ytKey", "ytKeyRow", "ytKeySave", "ytKeyToggle", "ytKeyNote",
  "aimLayer", "aimWhat", "aimDrop",
  "noteCard", "noteText", "noteDraw", "notePlay", "noteEdit", "noteClose",
  "noteWho", "noteEarlier", "noteLog",
  "readCard", "readWhat", "readHint", "readBar", "readBarFill", "readAsk", "readNo", "readYes",
  "scanCard", "scanWhat", "scanClose", "scanStage", "scanCanvas", "scanPages",
  "scanNameRow", "scanName", "scanInput", "scanAddWrap", "scanAddLabel",
  "scanSkip", "scanKeep", "scanMake", "scanMusic", "scanHint",
  "penBtn", "hiliteBtn", "eraseBtn", "undoInkBtn", "clearInkBtn", "inkDoneBtn",
  "penColours", "hiliteColours",
  "nav", "prevBtn", "nextBtn",
  "setupPanel", "setupToggle", "allowBtn", "swapFileInput",
  "dock", "scoreTab", "writeTab", "tempoTab", "sheetScore", "sheetWrite",
  "sheetTempo", "sheetSetup",
  "bpmNow", "bpmUp", "bpmDown", "tempoPlay", "tapTempo",
  "tunerBtn", "tunerBox", "tunerNote", "tunerNeedle", "tunerCents",
  "beatsRow", "beatsNow", "beatsUp", "beatsDown", "tempoStop",
  "loopFromNow", "loopFromUp", "loopFromDown",
  "loopToNow", "loopToUp", "loopToDown",
  "loopRepsNow", "loopRepsUp", "loopRepsDown",
  "loopRepeatNow", "loopRepeatUp", "loopRepeatDown",
  "loopPlay", "loopLive",
  "sampleBtn", "startCalibrateBtn", "startCalibrateState", "recent", "recentPanel",
  "installHint", "installText", "installBtn", "shareBtn", "installDismiss", "qrBox",
  "installSteps", "installArrow", "panelInstallBtn", "panelInstallHow",
  "offlineState", "offlineBtn", "screenState", "reloadBtn", "copyDiagBtn",
  "toast",
  "keyRow", "keyNow", "keyUp", "keyDown", "keyReset", "keyRead", "keyReadRow",
  "keyReadNote", "keySet", "keySetRow", "keySetNote", "keyBand",
  "keyPrintedField", "keyPrinted",
  "thumbsField", "thumbsOn",
  "marksRow", "marksNote", "marksTheirsRow", "sendMarksBtn",
  "dropMarksBtn", "marksTo", "marksToLabel",
  "marksPdfRow", "marksPdfBtn", "tellBtn",
  "tellCard", "tellCanvas", "tellSend", "tellLink", "tellClose", "tellNote",
  "myName", "peopleList", "personName", "personMail", "addPersonBtn", "peopleNote",
  "peopleWho",
  "camPreview", "gestureAsym", "gestureStatus", "calibrateBtn", "cancelCalibBtn",
  "watch", "calibStatus",
  "holdField", "holdInput", "holdLabel", "swapField", "swapInput",
  "pinsField", "pinsInput",
  "modeField", "modeTilt", "modeWink", "gestureHelp",
]) el[id] = document.getElementById(id);

/**
 * What this page did not have.
 *
 * Almost always one thing: an index.html a version behind the app.js beside
 * it. GitHub Pages sends a ten-minute max-age and there is no build step to
 * fingerprint filenames with, so a browser tab opened just after a deploy can
 * genuinely hold the old page and the new script together.
 */
const missingEls = Object.keys(el).filter((id) => !el[id]);

/**
 * Bind a listener, or carry on without it.
 *
 * This used to be `el.thing.addEventListener(...)` straight down the file, so
 * a single element the page did not have threw at the top level and took the
 * whole module with it — the gesture, the page turns, the chooser, everything,
 * because none of it had been defined yet. A button that is missing should
 * cost you that button.
 */
function on(id, type, handler, opts) {
  if (!el[id]) return;
  el[id].addEventListener(type, handler, opts);
}

/**
 * Wall clock, in seconds. The arming window tolerates several seconds of error
 * by design, so there is no reason to reach for the audio clock here.
 */
const nowSeconds = () => performance.now() / 1000;

// ============================================================
// Score view — draw the PDF, nothing more
//
// It does have to be *fast*. A page turn that visibly stutters is worse than no
// automation at all, so neighbouring pages are rasterized ahead of time and the
// turn itself is only a blit.
// ============================================================

const pageCache = new Map(); // "page@layout@key" -> {canvas, cssW, cssH}

// ============================================================
// Writing on the score
//
// A chart gets marked up in rehearsal — a repeat nobody will remember, the bar
// the key changes in, "watch me here" — and then played from for weeks. So the
// marks are part of the score and always on screen; only the tools for
// changing them come and go, and the screen a player performs from stays as
// empty as it was before any of this existed.
//
// Strokes are stored normalised, 0..1 of the page box, in a record of their
// own. Normalised so the same mark lands on the same note on a phone, on the
// iPad, and after a rotation. In its own record so that putting a line on a
// page never rewrites the megabytes of PDF it sits on.
// ============================================================

/**
 * Where this score's ink lives — for whoever is at the stand.
 *
 * Scoped like the pins, and for a reason that is more obvious than the pins
 * were: a teacher circling a bar in red is the commonest thing that happens
 * to a score in a lesson, and on a shared tablet that circle belongs to the
 * pupil it was drawn for. Reported as "펜으로 메모한건 사람에 관계없이 계속
 * 남음", which it did, because scoping the pins and leaving the ink was half
 * a feature wearing the other half's name.
 *
 * `inFolder()` is empty when nobody is picked, so every device that has
 * never named anybody reads exactly the key it always has.
 */
// The folder in hand, or "" for none. Not remembered per score: it is who is
// sitting at the stand, and that changes between pupils, not between pieces.
const FOLDER_NOW = "autopage.folder";
let folderNow = "";
let folders = [];

const folderKey = (folderId) => `folder:${folderId}`;
const inFolder = () => (folderNow ? `${folderNow}:` : "");

const INK_OF = (id) => `ink:${inFolder()}${id}`;
const INK_SAVE_MS = 500;
const INK_HISTORY = 24;
// Both in page widths, so ink thickens with the page instead of becoming a
// hairline on a tablet and a smear on a phone.
const PEN_WIDTH = 0.0032;
const ERASE_RADIUS = 0.013;

// A highlighter is a band, not a line: wide enough to cover a line of lyrics
// or a row of chord symbols, and see-through, because its whole job is to be
// under the notes rather than over them.
const HILITE_WIDTH = 0.022;
const HILITE_ALPHA = 0.38;

let marks = new Map(); // page number -> strokes, each {c, w, p:[x,y,...], h?}
let inking = false;
let inkTool = "pen";
let inkColour = "#d4303a";
let hiliteColour = "#ffd400";
let inkHistory = [];
let inkSaveTimer = null;
let inkAspect = 1; // page height / width, for judging distance fairly
let drawing = null;
// Once a stylus has been used on this screen, a finger is a palm resting on
// the stand — not a line. Nobody who owns a pencil draws with their hand.
let penSeen = false;

const inkCtx = () => el.inkCanvas.getContext("2d");
const strokesOn = (n) => marks.get(n) ?? [];

function strokesHere() {
  if (!marks.has(state.page)) marks.set(state.page, []);
  return marks.get(state.page);
}

/**
 * Match the ink surface to the page that was just rasterized.
 *
 * Same backing size, same CSS size, same grid cell — so the two canvases are
 * the same box by construction and no code has to keep them lined up.
 */
function sizeInk(entry) {
  if (!el.inkCanvas) return;
  if (el.inkCanvas.width !== entry.canvas.width) el.inkCanvas.width = entry.canvas.width;
  if (el.inkCanvas.height !== entry.canvas.height) el.inkCanvas.height = entry.canvas.height;
  el.inkCanvas.style.width = `${entry.cssW}px`;
  el.inkCanvas.style.height = `${entry.cssH}px`;
  inkAspect = entry.cssW ? entry.cssH / entry.cssW : 1;
}

function paintStroke(ctx, stroke, W, H) {
  const p = stroke.p;
  if (p.length < 2) return;
  ctx.save();
  // The whole stroke as one path, at one alpha. Segment by segment, every
  // round cap would composite over its neighbour and the band would come out
  // twice as strong down the middle as at its ends.
  if (stroke.h) ctx.globalAlpha = HILITE_ALPHA;
  ctx.strokeStyle = stroke.c;
  ctx.lineWidth = Math.max(1, stroke.w * W);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(p[0] * W, p[1] * H);
  // A tap is a dot. Without this a single point draws nothing at all, and the
  // pen looks broken to anyone who tests it by prodding the screen once.
  if (p.length === 2) ctx.lineTo(p[0] * W + 0.01, p[1] * H);
  else for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * W, p[i + 1] * H);
  ctx.stroke();
  ctx.restore();
}

/** Repaint the current page's marks. Only on a turn, an undo or a resize. */
function redrawInk() {
  if (!el.inkCanvas) return;
  const ctx = inkCtx();
  const W = el.inkCanvas.width;
  const H = el.inkCanvas.height;
  ctx.clearRect(0, 0, W, H);
  // Highlighter first, pen second: a marker goes under the writing, the way
  // it does on paper.
  const here = strokesOn(state.page);
  for (const stroke of here) if (stroke.h) paintStroke(ctx, stroke, W, H);
  for (const stroke of here) if (!stroke.h) paintStroke(ctx, stroke, W, H);
}

function inkPoint(ev) {
  const r = el.inkCanvas.getBoundingClientRect();
  if (!r.width || !r.height) return [0, 0];
  return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height];
}

// ============================================================
// Sending markings to somebody who has the same score
//
// The Save button hands over a PDF with the writing drawn into it, and that
// is right for anybody who does not have this app: it opens anywhere, it
// prints, and nothing can go wrong with it. It is also final. The writing
// has become part of the page, indistinguishable from the printed notes —
// it cannot be erased, cannot be told apart from the music, and cannot be
// turned off to see the score clean.
//
// Between a teacher and a pupil that is the wrong thing to send. What they
// want is the other person's markings *on their own copy*: live ink, in a
// colour that says who wrote it, that can be rubbed out — with their own
// bookmarks, pins, tempo and practice history untouched.
//
// So the strokes travel, not the paper. They are already the right shape
// for it: a list of points in page fractions, a few kilobytes, no pixels.
//
// Why a score's id travels with them: a score here is identified by the
// hash of its bytes, so the same piece from three sources is one entry.
// That is right, and it means markings only land correctly on the very same
// file. The id says whether they do, and the name is so the app can say
// which score it wanted rather than quietly doing nothing.
// ============================================================

const MARKS_FORMAT = 1;

/**
 * Who wrote these.
 *
 * Carried on every imported stroke so the two hands can be told apart on the
 * page, and so a set of markings can be taken off again in one go. Without
 * it, accepting a teacher's corrections would be a decision that could only
 * be undone stroke by stroke with an eraser.
 */
const MARKS_FROM = "autopage.marksFrom";

/**
 * A filename everything can handle.
 *
 * The same rules as the marked PDF's name, and for the same reason: this
 * travels through a share sheet into whatever app is picked, and on Android
 * that means a content provider that is not equally forgiving about
 * punctuation. Letters, digits, spaces, hyphens and underscores.
 */
/**
 * What the email says, written for the person who receives it.
 *
 * It carried "Attach the file: <name>" — an instruction meant for the
 * sender, sitting in a message only the recipient ever reads. From a real
 * inbox the day after it shipped: a message telling its reader to attach
 * something, with nothing attached, because the line never reached anybody
 * who could act on it.
 *
 * The sender is told in the app, by the toast this is the button on. Here
 * there is only what the other end needs.
 *
 * Out here as a function so a test can read the words that are actually
 * sent. Rebuilt inside the test instead, the check was about what the test
 * remembered and not about the app at all.
 */
const marksMail = (from, file) => [
  `${from} has sent you markings for "${state.name}".`,
  "",
  `They are in the attached file, ${file}.`,
  "",
  "Open Volti, press Open, and choose that file — the markings land on your",
  "own copy of the score as ink you can rub out.",
  "",
  new URL("./", location.href).href,
].join("\n");

/**
 * A name a file system will take, or the fallback.
 *
 * The fallback is a parameter because not every caller wants one. A score
 * with no name is still a file and "score" is a reasonable thing to call it;
 * a *person* who is not there is not called "score", and the first go at
 * putting the recipient in the file name produced
 * "menuet-in-g score 2026-12-22 markings.txt" for a send addressed to
 * nobody. An empty string asks for nothing rather than for a default.
 */
const plainName = (name, fallback = "score") =>
  (name ?? fallback)
    .replace(/\.pdf$/i, "")
    .replace(/[^\p{L}\p{N} _-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim() || fallback;

function marksFile(from) {
  const pages = {};
  for (const [page, strokes] of marks) {
    if (strokes.length) pages[page] = strokes;
  }
  // The pins, and the conversation on each one.
  //
  // Without this the record stops at the edge of the device it was written
  // on: a teacher writes on a bar, and the pupil never sees it. Only what a
  // pin *is* and what was said on it — never the voice takes, which are
  // megabytes and live in their own store, and never which folder it came
  // from, because that is who is holding this iPad and not a fact about the
  // music.
  const pins = cues
    .map((c) => ({ id: c.id, p: c.p, x: c.x, y: c.y, url: c.url, log: logOf(c) }))
    .filter((c) => c.id && c.log.length);

  return {
    volti: MARKS_FORMAT,
    kind: "marks",
    cues: pins,
    // Everything a server would need to route this later is already here, so
    // the same object can be posted instead of saved without changing shape.
    score: { id: state.scoreId, name: state.name ?? "", pages: state.pageCount },
    from: String(from ?? "").trim().slice(0, 40),
    at: Date.now(),
    pages,
  };
}

/** The strokes somebody else sent, if this file is for this score. */
function readMarksFile(text) {
  let got = null;
  try {
    got = JSON.parse(text);
  } catch {
    // Which kind of nothing it is. "That is not a markings file" is the same
    // sentence for a file that never got written, a file from another app
    // and a file cut off halfway, and the three want different things done
    // about them — so the one fact that tells them apart is said.
    const n = String(text ?? "").length;
    return {
      ok: false,
      why: n
        ? `That file has ${n} characters in it, but they are not markings.`
        : "That file is empty — whatever saved it wrote nothing.",
    };
  }
  if (got?.kind !== "marks" || !got?.pages) {
    return { ok: false, why: "That is not a markings file." };
  }
  if (Number(got.volti) > MARKS_FORMAT) {
    return { ok: false, why: "That file was made by a newer version of this app." };
  }
  if (got.score?.id && state.scoreId && got.score.id !== state.scoreId) {
    // Named, because "nothing happened" is the worst possible answer and
    // the usual cause is simply having the wrong score open.
    const wanted = got.score.name || "another score";
    // The score comes back with the refusal. "Those markings are for Hark the
    // Herald" is a dead end if the only thing holding them up is which score
    // is open and Hark the Herald is right there in the library.
    return {
      ok: false,
      score: got.score,
      why: `Those markings are for ${wanted}, not this score.`,
    };
  }
  let count = 0;
  const pages = new Map();
  for (const [page, strokes] of Object.entries(got.pages)) {
    const n = Number(page);
    if (!Number.isInteger(n) || n < 1 || !Array.isArray(strokes)) continue;
    const clean = strokes.filter(
      (st) => st && typeof st.c === "string" && Array.isArray(st.p) && st.p.length >= 2
    );
    if (clean.length) {
      pages.set(n, clean);
      count += clean.length;
    }
  }
  // The pins, cleaned the same way. Anything missing a position or an empty
  // log is dropped rather than trusted: this file came off somebody else's
  // phone through a share sheet, and a pin with no `x` would be drawn in the
  // corner of the page for ever.
  const pins = [];
  for (const c of Array.isArray(got.cues) ? got.cues : []) {
    if (!c || typeof c.id !== "string") continue;
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
    const log = (Array.isArray(c.log) ? c.log : []).filter(
      (e) => e && Number.isFinite(e.at) &&
        (String(e.memo ?? "").trim() || Array.isArray(e.draw) && e.draw.length)
    );
    if (!log.length) continue;
    // What a take is, without the sound of it. The audio travels as its own
    // file and may not have come; a reference with nothing behind it is
    // still worth having, because it says a recording exists and who made
    // it, which is the difference between "not sent" and "not mentioned".
    const takes = (Array.isArray(c.takes) ? c.takes : [])
      .filter((t) => t && typeof t.id === "string" && Number.isFinite(t.at))
      .map((t) => ({
        id: t.id,
        at: t.at,
        ms: Number.isFinite(t.ms) ? t.ms : 0,
        by: String(t.by ?? "").slice(0, 40),
        note: String(t.note ?? "").slice(0, 120),
        bpm: Number.isFinite(t.bpm) ? t.bpm : 0,
      }));
    pins.push({
      id: c.id,
      p: Number.isInteger(c.p) && c.p > 0 ? c.p : 1,
      x: c.x, y: c.y,
      url: playable(c.url) ? c.url : undefined,
      log,
      takes,
    });
  }
  const notes = pins.reduce((n, c) => n + c.log.length, 0);

  // A send can be all notes and no ink. Before pins travelled, "no strokes"
  // and "nothing in it" were the same sentence; they are not any more, and
  // refusing a teacher's three notes because they drew nothing would be the
  // feature failing at exactly the moment it works.
  if (!count && !notes) return { ok: false, why: "There are no markings in that file." };
  return {
    ok: true, from: String(got.from ?? "").slice(0, 40), at: got.at,
    pages, count, pins, notes,
    // Which score these are for, carried out as well as checked on the way
    // in. Without it a set of markings that arrives before its score has
    // nothing to be filed under and nothing to be named by, and the only
    // thing left to say is "that score".
    score: {
      id: typeof got.score?.id === "string" ? got.score.id : "",
      name: String(got.score?.name ?? "").slice(0, 120),
    },
  };
}

/**
 * The markings, as a link.
 *
 * This exists because of one complaint, and the complaint is right: you add
 * your teacher's address once, you tap their name, and the phone still asks
 * you who to send it to. The reason is that a browser can do exactly one of
 * two things, never both — the share sheet carries a file but has no field
 * for a recipient, and `mailto:` fills in the recipient but cannot attach
 * anything. So the address was copied to the clipboard and you pasted it,
 * every single time.
 *
 * The way out is to stop sending a file. A set of markings is a few hundred
 * points; gzipped and base64'd it fits in a URL, and a URL goes in the body
 * of a mail that already knows who it is addressed to. One tap, no typing,
 * nothing to attach.
 *
 * Two things fall out of it for free. The recipient taps a link rather than
 * an attachment, which is the only thing an Android phone will reliably open
 * in an installed web app — tapping a `.txt` does not offer Volti at all,
 * measured on the device. And everything after `#` is never sent to a
 * server, by the oldest rule in HTTP, so the markings reach the other person
 * without passing through GitHub or anybody else.
 *
 * The limit is the URL. Past `LINK_LIMIT` the mail app, or something between
 * here and the inbox, will truncate it and the markings arrive broken, which
 * is worse than arriving as a file. So the length is measured and the file
 * route is still there underneath for a heavily written-on score.
 */
const LINK_KEY = "m";
const LINK_LIMIT = 6000;

/**
 * Where a short link's bytes are kept, or "" for nowhere.
 *
 * A self-contained link carries the markings in itself and is about 2,700
 * characters — ten lines of base64 filling the screen of whoever opens the
 * mail, reported twice as looking terrible, with a screenshot. Two
 * kilobytes of handwriting cannot be written in twenty characters by
 * anybody, so the only way to a short link is for something to hold the
 * bytes and hand back a number. That something is `worker/`, about eighty
 * lines on Cloudflare.
 *
 * It holds ciphertext. The key is made here, never sent anywhere, and
 * travels in the fragment of the link — the part after `#`, which by the
 * oldest rule in HTTP no server ever receives. So the host keeps a few
 * kilobytes of noise belonging to nobody it can name, for thirty days.
 *
 * Empty until the worker is deployed, and empty is not a broken state: the
 * self-contained link is still built and still works. The same is true of a
 * phone with no signal, or an outage. The short link is an improvement on a
 * thing that already works, which is the only safe way to add a server to
 * an app that has to survive a Sunday.
 */
const SHARE_HOST = "https://volti-marks.iminjesus.workers.dev";
const SHARE_HOST_KEY = "autopage.shareHost";
const SHARE_KEY = "g";
const SHARE_TIMEOUT_MS = 8000;
const SHARE_DAYS = 30;

const b64url = (bytes) => {
  let s = "";
  // In chunks: String.fromCharCode(...bytes) on a long array overflows the
  // call stack, and a score with a lot of ink on it is a long array.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const unB64url = (text) => {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

async function gzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function squash(bytes) {
  // Safari got CompressionStream late and some browsers still have not. The
  // uncompressed form is three times the size and will usually still fit, so
  // the feature degrades to "works for smaller sets of markings" rather than
  // to nothing at all. The letter says which it is, so the other end never
  // has to guess.
  if (typeof CompressionStream !== "function") return `p${b64url(bytes)}`;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return `z${b64url(out)}`;
  } catch (err) {
    return `p${b64url(bytes)}`;
  }
}

async function unsquash(payload) {
  const how = payload.slice(0, 1);
  const bytes = unB64url(payload.slice(1));
  // `p` and `z` are the JSON forms, kept because a link already sent is a
  // link somebody may open next week, and a format nobody can read is the
  // same as markings that were never sent.
  if (how === "p") return new TextDecoder().decode(bytes);
  if (how !== "z" && how !== "b") throw new Error("unknown form");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  if (how === "z") return new TextDecoder().decode(out);
  // Back through the reader downstream as JSON, so the packed form gets the
  // same checks a file gets — the wrong score, a newer format, no markings
  // in it at all — rather than a second set of checks that could disagree.
  return JSON.stringify(wire.unpack(out, MARKS_FORMAT));
}

/**
 * Locked here, opened there, and the host in between holds noise.
 *
 * AES-GCM with a key this device invents and keeps out of every request.
 * The nonce rides at the front of the blob because it is not a secret and
 * has to arrive with it; the key rides in the fragment of the link, which
 * is the one part of a URL that is never transmitted.
 *
 * A key is 128 bits — 22 characters of base64 — because the link is the
 * thing being kept short and 128 bits is not the weak part of anything.
 */
async function lock(bytes) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, true, [
    "encrypt",
    "decrypt",
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes)
  );
  const blob = new Uint8Array(iv.length + sealed.length);
  blob.set(iv, 0);
  blob.set(sealed, iv.length);
  return { blob, key: b64url(new Uint8Array(await crypto.subtle.exportKey("raw", key))) };
}

async function unlock(blob, keyText) {
  const key = await crypto.subtle.importKey(
    "raw", unB64url(keyText), { name: "AES-GCM" }, false, ["decrypt"]
  );
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: blob.subarray(0, 12) }, key, blob.subarray(12)
    )
  );
}

/**
 * Hand the locked bytes to the host and take back a number.
 *
 * Returns null for every kind of failure — no host configured, no signal,
 * a refusal, a slow answer — because every one of them has the same right
 * answer: build the long link instead. A sender who is offline gets an ugly
 * email, not an error.
 */
/**
 * The deployed host, or one put there by hand.
 *
 * The override exists for two honest reasons and no others. A test cannot
 * reach the real worker — this container has no route to it — so the round
 * trip is driven against a stub on another port, and a round trip nobody
 * can drive is a round trip that loses somebody's lesson quietly. And the
 * worker's address is not known until it is deployed, so this is how it can
 * be tried before it is baked into the line above.
 */
function shareHost() {
  let set = "";
  try {
    set = localStorage.getItem(SHARE_HOST_KEY) || "";
  } catch (err) {
    set = "";
  }
  if (set) return set;
  // Not from a checkout. A test run or an afternoon's work on a laptop
  // would otherwise write real entries into the real store, where they sit
  // for thirty days — and the suite calls this dozens of times. The
  // deployed host belongs to the deployed app; anywhere else falls back to
  // the self-contained link unless somebody has said otherwise above.
  try {
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return "";
  } catch (err) {
    // If the address cannot be read, prefer the configured host.
  }
  return SHARE_HOST;
}

async function putAway(blob) {
  const host = shareHost();
  if (!host) return null;
  const giveUp = AbortSignal.timeout
    ? AbortSignal.timeout(SHARE_TIMEOUT_MS)
    : undefined;
  try {
    const res = await fetch(`${host}/m`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: blob,
      signal: giveUp,
    });
    if (!res.ok) return null;
    const got = await res.json();
    return typeof got?.id === "string" && got.id ? got.id : null;
  } catch (err) {
    return null;
  }
}

async function fetchAway(id) {
  const res = await fetch(`${shareHost() || "."}/m/${encodeURIComponent(id)}`);
  if (res.status === 404) {
    const e = new Error(`those markings are no longer there \u2014 a link lasts ${SHARE_DAYS} days`);
    e.gone = true;
    throw e;
  }
  if (!res.ok) throw new Error(`the markings could not be fetched (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The app's own address with a set of markings folded into the fragment. */
async function marksLink(file) {
  /**
   * Packed, not stringified.
   *
   * The first version put the JSON in the link and measured 1,643 characters,
   * which was a measurement of a test fixture rather than of handwriting: the
   * fixture's coordinates ran in a pattern and gzip ate the pattern. Real ink
   * measured 28,911 characters for forty strokes — five times the budget — so
   * the link would never have been used and the address would have gone back
   * to being typed by hand, which was the whole complaint.
   *
   * `marks-wire.js` quantises and delta-codes instead. If packing fails for
   * any reason the JSON still goes, because a long link that works beats a
   * short one that throws.
   */
  /**
   * Unless there are pins, and then the JSON goes.
   *
   * `wire` knows strokes and nothing else, so a pin's conversation packed
   * into it would not come out the other end. That was taken as a reason not
   * to send a link at all once a score had pins on it — which is every score
   * the moment the feature anybody cares about is used, and is why "저번에는
   * 링크열면 바로 됐는데" stopped being true.
   *
   * Gzipped JSON carries the lot. It is bigger than the wire form, and for a
   * score with a lot of ink it will be too big — but that is a thing to
   * measure, not to assume, and the length check at the call site already
   * falls back to the file and says so.
   */
  let payload;
  if (file.cues?.length) {
    payload = await squash(new TextEncoder().encode(JSON.stringify(file)));
  } else {
    try {
      payload = `b${b64url(await gzip(wire.pack(file)))}`;
    } catch (err) {
      payload = await squash(new TextEncoder().encode(JSON.stringify(file)));
    }
  }
  const home = new URL("./index.html", location.href);
  home.search = "";

  // Short if the host will take it, self-contained if anything at all goes
  // wrong. Never both, and never neither.
  try {
    const { blob, key } = await lock(unB64url(payload.slice(1)));
    const id = await putAway(blob);
    if (id) {
      // The form marker travels too, so the other end knows how to unpack
      // what it fetches without the host having to say.
      home.hash = `${SHARE_KEY}=${id}.${payload.slice(0, 1)}${key}`;
      return home.href;
    }
  } catch (err) {
    // Fall through to the long link, which needs nothing from anybody.
  }

  home.hash = `${LINK_KEY}=${payload}`;
  return home.href;
}

/**
 * The mail, addressed, with the markings inside the link in its body.
 *
 * Its own function because its length is the thing that decides whether the
 * link route can be used at all, and a decision made on a string built
 * somewhere else is a decision no test can check.
 */
/**
 * Hand the link to whatever app the person wants to send it in.
 *
 * Returns true when the sheet took it, "cancelled" when they changed their
 * mind — which is an answer, not a failure, and must not then open a mail
 * window over the top of it — and false when there is no sheet at all, which
 * is every desktop and is what `mailto:` is still here for.
 */
async function linkToChat(to, me, link) {
  if (typeof navigator.share !== "function") return false;
  try {
    await navigator.share({
      // The same words, in the same order, as the file a send would make:
      // the piece, who it is for, the day. A chat ignores the title, but a
      // mail picked out of the same sheet makes it the subject line — and
      // then a teacher's sent folder sorts the way their Drive folder would.
      title: [plainName(state.name), plainName(to?.name ?? "", ""), dates.stamp()]
        .filter(Boolean)
        .join(" "),
      // `url` on its own, and not only inside the sentence.
      //
      // A chat app handed `text` alone gets a paragraph with 500 characters
      // of base64 in the middle of it, and what it does with that is its own
      // business — one makes it tappable, one wraps it, one decides it is a
      // document. Handed `url` it has a URL, which every one of them knows
      // what to do with. The sentence still goes as `text`, so the message
      // reads as a message.
      text: marksChat(me),
      url: link,
    });
    return true;
  } catch (err) {
    if (err?.name === "AbortError") return "cancelled";
    // A sheet that refuses is not a sheet. Mail is the way through.
    return false;
  }
}

/** What a mail about these markings is called. */
function marksSubject() {
  return `${state.name ? plainName(state.name) : "Volti"} \u2014 markings`;
}

function marksMailto(to, me, link) {
  return (
    `mailto:${encodeURIComponent(to.mail)}` +
    `?subject=${encodeURIComponent(marksSubject())}` +
    `&body=${encodeURIComponent(marksLinkMail(me, link))}`
  );
}

/**
 * What a link like that says, written for the person who gets the mail.
 *
 * An earlier version told its reader to attach a file — an instruction for
 * the sender, in a message only the recipient ever reads.
 *
 * The readable part comes first and the address is last, on its own line
 * with nothing after it. It cannot be hidden behind a short label like
 * "Open markings": that needs an HTML message, and `mailto:` carries plain
 * text only. What it can do is stay out of the way, so the mail reads as a
 * sentence with a link under it rather than as a wall of characters with a
 * sentence lost in the middle of it.
 */
/**
 * The same thing, said the way a chat message is said.
 *
 * The mail version explains what the markings do when they land, because a
 * mail is read once with time to spare. A chat message is read in a queue of
 * other chat messages, and six lines of explanation above a link is a wall
 * somebody scrolls past. One sentence, then the link on its own line so the
 * app makes it tappable.
 */
function marksChat(from) {
  const who = String(from ?? "").trim() || "Somebody";
  // The piece, not the file. "menuet-in-g.pdf" in a message to a pupil is
  // the sender's filing system leaking into somebody else's chat.
  //
  // No link in here: it travels as `url` beside this, so the chat app can
  // see it is a link rather than find it in the middle of a sentence.
  return `${who} \u2014 markings on "${plainName(state.name)}"`;
}

function marksLinkMail(from, link) {
  const who = String(from ?? "").trim() || "somebody";
  return [
    `${who} has sent you markings on "${plainName(state.name)}".`,
    "",
    "They land on your own copy as ink you can rub out, and your own writing",
    "is left alone.",
    "",
    "Tap to open them in Volti:",
    link,
  ].join("\n");
}


/**
 * Put somebody else's strokes on the page, as strokes.
 *
 * Added to what is already there rather than replacing it: markings arriving
 * from a teacher are a second opinion on the pupil's own work, and throwing
 * that work away to accept them would be a trade nobody agreed to.
 */
/**
 * Somebody else's pins, added to the ones already here.
 *
 * Append-only, like the strokes above and for the same reason: what arrives
 * is a second voice on the pupil's own work, and replacing their record with
 * it would be a trade nobody agreed to.
 *
 * An entry is identified by when it was started and who wrote it. That pair
 * is the same entry on both devices — a note amended on one of them keeps
 * its `at` — so a collision is not two notes, it is one note in two states,
 * and the one edited last wins. Anything else quietly loses whichever side
 * typed second.
 */
/**
 * Somebody else's recordings, as references, with the sound still on its way.
 *
 * Written with no blob. The audio arrives as its own file — through the share
 * sheet, maybe a moment later, maybe never if the sheet would not carry it —
 * and `takeAudio` fills it in by id when it does. A take with no sound yet is
 * drawn as what it is rather than left out, because left out it is a
 * recording the sender believes they sent.
 */
function landTakes(pinId, takes, from) {
  if (!takes?.length || !state.scoreId) return;
  (async () => {
    const here = new Set((await takesFor(state.scoreId, pinId)).map((t) => t.id));
    for (const t of takes) {
      if (here.has(t.id)) continue;
      await putTake({
        id: t.id, scoreId: state.scoreId, pinId,
        at: t.at, bpm: t.bpm, blob: null, note: t.note, ms: t.ms,
        by: t.by || from || "them", star: false,
      });
    }
    const pin = cues.find((c) => c.id === pinId);
    if (pin) await countTakes(pin);
    renderCues();
    if (cueEditing?.id === pinId) await loadTakes(pinId);
  })().catch(() => {});
}

/**
 * The sound for a reference that is already here.
 *
 * Matched on the take's own id, out of the file name, because a file name is
 * the only part of a shared file that survives the trip intact. A file for a
 * take nobody has a reference to is kept all the same: the two halves can
 * arrive in either order, and the markings may be in the next message.
 */
async function takeAudio(file) {
  const found = TAKE_FILE.exec(file.name ?? "");
  if (!found) return false;
  const id = found[1];
  try {
    const had = await dbDo("readonly", (store) => store.get(id), TAKES_STORE);
    const blob = new Blob([await file.arrayBuffer()], { type: file.type || "audio/webm" });
    await putTake(had
      ? { ...had, blob }
      : { id, scoreId: state.scoreId, pinId: "", at: Date.now(), bpm: 0,
          blob, note: "", ms: 0, by: "them", star: false });
    if (had?.pinId) {
      const pin = cues.find((c) => c.id === had.pinId);
      if (pin) await countTakes(pin);
      if (cueEditing?.id === had.pinId) await loadTakes(had.pinId);
    }
    renderCues();
    return true;
  } catch (err) {
    return false;
  }
}

function mergeCues(pins, from) {
  let added = 0;
  for (const incoming of pins) {
    // By id first: once a pin has travelled, both devices call it the same
    // thing and a reply lands on the question.
    //
    // Then by where it is, because two people can mark the same bar before
    // either has sent anything, and then the ids differ. `CUE_NEAR` is this
    // app's own idea of "the same spot" — it is what decides which pin a
    // long press opens — so a second pin inside it is not just untidy, it is
    // a note that cannot be tapped at all. Its words go on the pin that is
    // already there.
    const here = cues.find((c) => c.id === incoming.id)
      ?? cues.find((c) => c.p === incoming.p &&
        Math.abs(c.x - incoming.x) < CUE_NEAR &&
        Math.abs((c.y - incoming.y) * inkAspect) < CUE_NEAR);
    if (!here) {
      // A pin that does not exist on this device yet — a teacher's new note
      // on a bar the pupil never marked. It arrives whole.
      const made = { id: incoming.id, p: incoming.p, x: incoming.x, y: incoming.y };
      if (incoming.url) made.url = incoming.url;
      setLog(made, incoming.log.map((e) => ({ ...e, by: e.by || from || "them" })));
      cues.push(made);
      added += incoming.log.length;
      landTakes(made.id, incoming.takes, from);
      continue;
    }
    const log = [...logOf(here)];
    const seen = new Map(log.map((e, i) => [`${e.at}|${e.by ?? ""}`, i]));
    for (const e of incoming.log) {
      const by = e.by || from || "them";
      const key = `${e.at}|${by}`;
      const at = seen.get(key);
      if (at === undefined) {
        log.push({ ...e, by });
        seen.set(key, log.length - 1);
        added += 1;
      } else if ((e.ed ?? e.at) > (log[at].ed ?? log[at].at)) {
        log[at] = { ...e, by };
      }
    }
    log.sort(dates.byTime);
    setLog(here, log);
    landTakes(here.id, incoming.takes, from);
  }
  if (added || pins.length) {
    saveCues();
    renderCues();
  }
  return added;
}

function mergeMarks({ from, pages, pins = [] }) {
  // Every page it is about to touch, so one undo really does take the whole
  // import back off — the claim this comment used to make while recording
  // only the page that happened to be on screen.
  pushInkHistory([...pages.keys()]);
  for (const [page, strokes] of pages) {
    const have = marks.get(page) ?? [];
    marks.set(page, [...have, ...strokes.map((st) => ({ ...st, s: from || "them" }))]);
  }
  if (pins.length) mergeCues(pins, from);
  saveMarksSoon();
  redrawInk();
  render();
}

/** Take one person's markings back off, without touching your own. */
function removeMarksFrom(who) {
  let gone = 0;
  for (const [page, strokes] of marks) {
    const keep = strokes.filter((st) => (st.s ?? "") !== who);
    gone += strokes.length - keep.length;
    marks.set(page, keep);
  }
  if (gone) {
    saveMarksSoon();
    redrawInk();
    render();
  }
  return gone;
}

/** Everybody whose markings are on this score, other than the player. */
function marksAuthors() {
  const who = new Set();
  for (const [, strokes] of marks) for (const st of strokes) if (st.s) who.add(st.s);
  return [...who];
}

/**
 * People you swap markings with.
 *
 * On this device and nowhere else. The app has no server and no account, so
 * this is not an address book in any shared sense — it is a list kept so an
 * address does not have to be found again every time, and so the share sheet
 * is one tap closer.
 *
 * Which is the honest limit of it: a browser cannot send mail. Tapping a name
 * copies the address and opens the sheet; the sending is the mail app's, and
 * the paste is the player's. Saying that plainly in the panel is better than
 * a button that looks like it sends and does not.
 */
const PEOPLE_KEY = "autopage.people";
const MAX_PEOPLE = 12;

function readPeople() {
  try {
    const got = JSON.parse(remembered(PEOPLE_KEY) ?? "[]");
    return Array.isArray(got) ? got.filter((x) => x?.name) : [];
  } catch {
    return [];
  }
}

function writePeople(list) {
  remember(PEOPLE_KEY, list.length ? JSON.stringify(list.slice(0, MAX_PEOPLE)) : null);
  showPeople();
  // The row of names in Score is this same list, so it is redrawn with it.
  showFolders();
}

function addPerson(name, mail) {
  const person = {
    name: String(name ?? "").trim().slice(0, 40),
    mail: String(mail ?? "").trim().slice(0, 80),
  };
  if (!person.name) return "A name, so you can tell them apart.";
  // Loose on purpose. An address this app never sends to does not need
  // validating to the letter, and a rule that rejects somebody's real
  // address is worse than one that lets a typo through.
  if (person.mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.mail)) {
    return "That does not look like an email address.";
  }
  const people = readPeople();
  const already = people.findIndex((x) => x.name === person.name);
  if (already >= 0) {
    // Their folder is theirs, whatever else is corrected about them.
    if (people[already].folderId) person.folderId = people[already].folderId;
    // Replaced where they stand. Adding a name that is already there is a
    // corrected address, not a second person — and somebody fixing a typo
    // did not ask for their teacher to move to the end of the list.
    people[already] = person;
    writePeople(people);
    return "";
  }
  if (people.length >= MAX_PEOPLE) return `That is as many people as this keeps (${MAX_PEOPLE}).`;
  writePeople([...people, person]);
  return "";
}

function showPeople() {
  const people = readPeople();
  if (el.myName && document.activeElement !== el.myName) {
    el.myName.value = remembered(MARKS_FROM) ?? "";
  }

  if (el.peopleList) {
    el.peopleList.replaceChildren(...people.map((who) => {
      const chip = document.createElement("span");
      chip.className = "person";
      const label = document.createElement("button");
      label.type = "button";
      label.className = "person-send";
      label.textContent = who.mail ? `${who.name} · ${who.mail}` : who.name;
      label.disabled = true; // in Setup this is the list, not the sending
      const drop = document.createElement("button");
      drop.type = "button";
      drop.className = "person-drop";
      drop.textContent = "\u00d7";
      drop.setAttribute("aria-label", `Remove ${who.name}`);
      drop.addEventListener("click", async () => {
        // Their folder goes with them: one list, one removal. The scores are
        // shared and stay, and what was written under them stays too —
        // unreachable, not destroyed, because a mis-tap that silently burns
        // a term of lesson notes is the one failure this app must not have.
        //
        // The list first, and the folder after it, awaited. The other way
        // round these two race: `removeFolder` reloads the folders, and that
        // reload is where a folder with nobody in the list is matched back
        // in by name — so a removal fired without waiting could see the
        // person gone, the record not yet deleted, and **put them back**.
        // It failed about one run in three, which is the worst rate there is.
        writePeople(readPeople().filter((x) => x.name !== who.name));
        if (who.folderId) await removeFolder(who.folderId).catch(() => {});
        showFolders();
      });
      chip.append(label, drop);
      return chip;
    }));
  }

  const offering = Boolean(people.length) && Boolean(state.scoreId);
  if (el.marksToLabel) el.marksToLabel.hidden = !offering;
  if (el.marksTo) {
    el.marksTo.hidden = !people.length || !state.scoreId;
    el.marksTo.replaceChildren(...people.map((who) => {
      const chip = document.createElement("span");
      chip.className = "person";
      const go = document.createElement("button");
      go.type = "button";
      go.className = "person-send";
      go.textContent = who.name;
      go.addEventListener("click", () => {
        sendMarks(who).catch((err) => showMarksSwap(err.message));
      });
      chip.append(go);
      return chip;
    }));
  }
}

function showMarksSwap(said = "") {
  const open = Boolean(state.scoreId);
  // A PDF copy is only worth offering once there is something on the page
  // that the printed score does not already say — the same test the pen
  // bar's button uses, so the two never disagree about whether there is
  // anything to hand over.
  // A copy of the handwriting, always — and always at the key the page was
  // printed in.
  //
  // The notes move here and nowhere else. A PDF of a moved page would leave
  // as a file in a key no engraver set, to be printed and read by somebody
  // who never saw this app. The handwriting is a different thing: it is the
  // player's own and it is wanted whatever the screen is showing, so the
  // copy is made from the file as it was printed, with the writing on it.
  const worthPdf = open && Boolean(state.doc) && anyMarks();
  // A name is the button once there is a name. The general one stays only
  // until then, so the feature is reachable before anybody is added and
  // stops being a second way to do what the names already do after.
  const anyone = readPeople().length > 0;
  for (const [node, on] of [
    [el.marksToLabel, open && anyone],
    [el.marksRow, open],
    [el.marksPdfRow, worthPdf],
  ]) if (node) node.hidden = !on;
  // The standing explanation of the difference between sending by name and
  // sending as a file has gone from under the button. It was two sentences
  // of file-format reasoning in front of somebody who is sending their
  // markings to one person, and both buttons say what they do.
  // What the copy will be, when the screen is showing something else. The
  // writing is in it either way; the key it is printed in is not the key on
  // the screen, and finding that out after sending it to somebody is finding
  // it out too late.
  const keyHeld = worthPdf && transposeBy !== 0
    ? "The PDF comes out in the printed key, with your writing on it. The notes move in Volti only."
    : "";
  if (el.marksNote) {
    el.marksNote.hidden = !(said || keyHeld);
    el.marksNote.textContent = said || keyHeld;
  }
  const theirs = open ? marksAuthors() : [];
  if (el.marksTheirsRow) el.marksTheirsRow.hidden = !theirs.length;
  if (el.dropMarksBtn && theirs.length) {
    el.dropMarksBtn.textContent = `Remove ${theirs.join(" and ")}\u2019s markings`;
    el.dropMarksBtn.dataset.who = theirs[0];
  }
}

/**
 * @param to  Somebody from the list, or nothing for "just give me the file".
 *
 * Their address goes to the clipboard before the sheet opens, not after: the
 * sheet takes the tap with it, and a clipboard write afterwards would be
 * racing a dialog for the one gesture the browser allows.
 */
/**
 * The markings, and the recordings beside them rather than inside them.
 *
 * A take is a few hundred kilobytes of audio. Packed into the markings file
 * it would be the markings file — two kilobytes of real information wearing
 * a megabyte, and a share sheet that refuses the lot because of the half
 * nobody asked about.
 *
 * So the file carries what a take *is* — which pin, when, how long, who —
 * and the audio travels as its own file in the same share. Which means the
 * two halves can arrive separately, or one without the other, and that is
 * the point: a pupil on a bad connection gets the record of what was said
 * and a line saying the sound did not come, rather than nothing at all.
 *
 * Named by the take's own id, because the file name is the only part of a
 * shared file that survives the trip intact, and it is what the other end
 * matches on.
 */
const TAKE_FILE = /^take-([A-Za-z0-9_-]+)\.(webm|ogg|m4a|mp4|mp3|wav)$/i;
const takeFileName = (take) => `take-${take.id}.${takeExt(take.blob?.type ?? "")}`;

function takeExt(type) {
  if (/ogg/i.test(type)) return "ogg";
  if (/mp4|m4a|aac/i.test(type)) return "m4a";
  if (/mpeg|mp3/i.test(type)) return "mp3";
  if (/wav/i.test(type)) return "wav";
  return "webm";
}

async function marksParcel(from) {
  const file = marksFile(from);
  const audio = [];
  if (!state.scoreId) return { file, audio };
  const me = String(from ?? "").trim().slice(0, 40);
  for (const pin of file.cues) {
    const takes = await takesFor(state.scoreId, pin.id);
    if (!takes.length) continue;
    pin.takes = takes.map((t) => ({
      id: t.id,
      at: t.at ?? 0,
      ms: t.ms ?? 0,
      by: (t.by ?? "").trim() || me,
      note: String(t.note ?? "").slice(0, 120),
      bpm: t.bpm || undefined,
    }));
    for (const t of takes) {
      if (t.blob) audio.push(new File([t.blob], takeFileName(t), { type: t.blob.type || "audio/webm" }));
    }
  }
  return { file, audio };
}

/**
 * What the file is called, which is the only thing a folder of them shows.
 *
 * `.txt`, not `.json`: the Web Share file list is an allowlist of types and
 * `application/json` is not on it, and mail providers strip what they do not
 * recognise. The extension is a label chosen to travel.
 *
 * One function because two places have to agree about it — the writing, and
 * the `accept` list of the input that has to be able to offer it back. They
 * did not: the markings became `.txt` and both Open inputs went on asking
 * for `.json`, so the phone's picker greyed out the file the app had itself
 * just written. "open a score에서 아까 저장한 txt파일 불러오면 … 안열림."
 */
function marksFileName(to = null) {
  const forWhom = plainName(to?.name ?? "", "");
  return [plainName(state.name), forWhom, dates.stamp()]
    .filter(Boolean)
    .join(" ") + " markings.txt";
}

/**
 * Markings, to somebody who has the same score.
 *
 * Two roads, both carrying the markings inside a link: a name goes by mail,
 * because a mail has somewhere to put an address, and everybody else goes to
 * the share sheet, because a chat does not. The file road is gone with the
 * button that called it — what a folder wants is the PDF, which means
 * something without this app.
 */
async function sendMarks(to = null) {
  if (!state.scoreId) return;
  const { file, audio } = await marksParcel(remembered(MARKS_FROM) ?? "");
  const count = Object.values(file.pages).reduce((n2, st) => n2 + st.length, 0);
  // Notes count as something written. A teacher who typed three notes and
  // drew nothing was told there was nothing on this score — the refusal
  // arriving at exactly the moment the feature works.
  const written = file.cues.reduce((n2, c) => n2 + c.log.length, 0);
  if (!count && !written) return showMarksSwap("Nothing written on this score yet.");

  const me = remembered(MARKS_FROM) || "Volti";
  const heard = file.cues.reduce((n2, c) => n2 + (c.takes?.length ?? 0), 0);
  const marksSaid = [
    count ? `${count} marking${count === 1 ? "" : "s"}` : "",
    written ? `${written} note${written === 1 ? "" : "s"}` : "",
    heard ? `${heard} recording${heard === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1");

  /**
   * An address we already know: one tap, and the mail is addressed.
   *
   * This is the whole point of keeping the address. It used to be copied to
   * the clipboard so it could be pasted into the share sheet's recipient
   * field by hand, every time, which was reported as exactly as annoying as
   * it sounds. A `mailto:` fills the recipient in; it cannot attach a file;
   * so the markings travel in the link instead of beside it.
   */
  let tooBig = 0;
  // The link carries the pins now, so this no longer gives up before
  // measuring. It used to: the wire format knows strokes and nothing else,
  // and rather than send markings with the notes missing it sent nothing by
  // link at all — which turned the one-tap route off for every score that
  // had been written on, and left the four-step one as the only way.
  const carries = file.cues?.length ?? 0;
  if (to?.mail) {
    const link = await marksLink(file);
    const href = marksMailto(to, me, link);
    if (href.length <= LINK_LIMIT) {
      /**
       * A name is an address, and an address is the one thing a share sheet
       * cannot fill in.
       *
       * The sheet was tried here for a day, so the link could reach a chat.
       * It cost the thing the address was kept for: "이메일주소가 지정된대로
       * 안들어가고 내가 다시 입력해야 링크가 보내짐" — which is the complaint
       * that put the address here in the first place, arriving again because
       * `navigator.share` has no recipient field and never will.
       *
       * So a name sends mail, addressed. The chat has its own door below,
       * where there is no name to lose.
       */
      noteStart(`markings mailed to a known address — link ${link.length}, mail ${href.length}`);
      location.href = href;
      const said = `${marksSaid} addressed to ${to.name}. Nothing to attach \u2014 send it.`;
      setProgress(said);
      setTimeout(() => setProgress(""), 8000);
      return showMarksSwap(said);
    }
    // Too much ink to survive a URL. Truncated markings arriving silently
    // would be worse than a file, so the file route takes over and says so.
    tooBig = href.length;
  }

  /**
   * No address: the sheet, and what goes into it is the link.
   *
   * "혹시 카톡으로도 보낼수 있을까" — this is where that lives. A chat cannot
   * be addressed from here any more than a sheet can, so nothing is lost by
   * going through the sheet, and the one thing that matters is what is put
   * into it:
   *
   *   a file in a chat   downloaded, found in Files, shared again, handed
   *                      to Volti
   *   a link in a chat   tapped
   *
   * The same markings either way. Only the road is different, and one of
   * the roads is four steps long for somebody who did not ask to learn
   * about Files. The file is still here, below, for markings too big to
   * travel in a URL.
   */
  if (!to?.mail) {
    const link = await marksLink(file);
    if (link.length <= LINK_LIMIT) {
      const chat = await linkToChat(to, me, link);
      if (chat === "cancelled") return showMarksSwap("");
      if (chat) {
        noteStart(`markings shared as a link — ${link.length} characters`);
        const said = to
          ? `${marksSaid} sent to ${to.name} as a link.`
          : `${marksSaid} sent as a link.`;
        setProgress(said);
        setTimeout(() => setProgress(""), 8000);
        return showMarksSwap(said);
      }
    } else {
      tooBig = link.length;
    }
  }

  // Before the sheet, not after: the sheet takes the tap with it, and a
  // clipboard write afterwards would be racing a dialog for the one gesture
  // the browser allows.
  let copied = false;
  if (to?.mail) {
    copied = await navigator.clipboard?.writeText(to.mail).then(() => true).catch(() => false) ?? false;
  }
  if (tooBig) {
    noteStart(`markings too big for a link (${tooBig} chars) — sending the file`);
  }
  if (carries && tooBig) {
    noteStart(`${carries} pin${carries === 1 ? "" : "s"} were in it when it would not fit`);
  }
  /**
   * `.txt`, not `.json`.
   *
   * Tapping a name opened a download instead of the share sheet, and the
   * reason is that the sheet refused the file: the Web Share file list is an
   * allowlist of types, and `application/json` is not on it. `canShare`
   * answers false, the code falls through to saving, and the player is left
   * holding a file and no way to send it — which is what was reported.
   *
   * Plain text goes everywhere, and it is a second gift: mail providers are
   * suspicious of unusual attachments and cheerfully strip a `.json`. The
   * contents are unchanged; only the label is one that travels.
   */
  /**
   * The piece, who it is for, and the day.
   *
   * A teacher keeping a folder per student wants the file to say what it is
   * without opening it, and two from different weeks to sort next to each
   * other under the same song. Nobody should be typing a name onto a file at
   * a music stand.
   *
   * Who it is for, and not who it is from: in a folder of these the sender
   * is the same person every time and says nothing, while the name of the
   * pupil is the one thing that tells two files apart when they go through
   * Downloads on the way to being filed. With no name — the general send,
   * which is addressed to nobody — that part is simply left out rather than
   * standing there as "unknown".
   */
  const name = marksFileName(to);
  const bytes = new TextEncoder().encode(JSON.stringify(file));
  const out = await handOver(bytes, name, {
    type: "text/plain",
    what: "Markings",
    ext: ".txt",
    // Addressed to a person, so the sheet first. The save dialog cannot
    // reach one, and a button with somebody's name on it that opens a Save
    // dialog is the oldest complaint in this file.
    prefer: "share",
    text: `Markings for "${state.name}" from ${me}. Open it in Volti.`,
    beside: audio,
  });
  if (out.how === "cancelled") return showMarksSwap("");

  // Written down, because the fallback is invisible from outside: the player
  // sees a download and cannot tell whether the sheet was refused, cancelled,
  // or never offered. It went in the start log so Copy diagnostics carries it
  // — the next report says which, instead of somebody guessing from here.
  noteStart(
    `markings ${out.how}${out.why ? ` (${out.why})` : ""}` +
    ` — share:${typeof navigator.share} canShare:${typeof navigator.canShare}` +
    `${navigator.canShare ? ` txt:${navigator.canShare({
      files: [new File(["x"], "x.txt", { type: "text/plain" })],
    })}` : ""}`
  );

  const marks2 = marksSaid;
  if (out.how === "shared") {
    // When the sheet would not carry the audio, the markings went alone —
    // and that has to be said, because the other end will show the
    // recordings as names with no sound and nobody would know why.
    const short = audio.length && (out.sent ?? 0) < audio.length
      ? ` The recordings were too much for the share sheet — send them on their own.`
      : "";
    const said = (to
      ? `${marks2} sent${copied ? ` — ${to.name}\u2019s address is on the clipboard, paste it in.` : `, for ${to.name}.`}`
      : `${marks2} sent.`) + short;
    setProgress(said);
    setTimeout(() => setProgress(""), 8000);
    return showMarksSwap(said);
  }

  /**
   * No share sheet, so the file has to land somewhere by itself.
   *
   * This used to report a handing-over that never happened: `handOver`
   * returns "downloaded" as an instruction to the caller, and this caller
   * never carried it out. On a browser with no sheet, tapping a name said
   * the markings had been saved and produced no file at all.
   */
  downloadTo(bytes, name, "text/plain");
  const said = `${marks2} saved as ${name}.`;
  setProgress(
    // The one instruction the sender must not miss, where only the sender
    // can see it. It used to be in the email as well, which is how an email
    // went out telling its *recipient* to attach a file — see below.
    to?.mail
      ? `${said} It is in your downloads: attach it before you send.`
      : said,
    "busy",
    // A browser cannot attach a file to a mailto, so the mail is opened
    // with everything it *can* carry — who, what, and where to open it —
    // and the attaching is the one step left.
    to?.mail
      ? {
          label: `Email ${to.name}`,
          run: () => {
            location.href =
              `mailto:${encodeURIComponent(to.mail)}` +
              `?subject=${encodeURIComponent(`${state.name} — markings`)}` +
              `&body=${encodeURIComponent(marksMail(me, name))}`;
          },
        }
      : null
  );
  showMarksSwap(said);
}

/**
 * Markings for a score that is not open, kept until it is.
 *
 * "카톡으로 보냈을때 링크를 열면 이렇게 나오고 마킹한 페이지가 열리지 않음",
 * under a message saying eight markings had been added. Both were true at
 * once, which is the worst possible pair: `readMarksFile` only refuses a
 * mismatched score when there *is* one open, so with nothing open it went
 * through, `mergeMarks` put the strokes in memory, and `saveMarks` — whose
 * first line is `if (!id) return` — dropped them on the floor. The app said
 * "added" and meant nothing of the kind.
 *
 * So they wait here instead, under the id of the score they belong to, and
 * land the moment it is opened. One at a time per score, newest wins: a
 * teacher who sends twice before the pupil opens anything meant the second
 * one.
 */
const PARKED_MARKS = "autopage.parkedMarks";
const PARKED_KEEP = 8;

function readParked() {
  try {
    const got = JSON.parse(remembered(PARKED_MARKS) ?? "{}");
    return got && typeof got === "object" ? got : {};
  } catch (err) {
    return {};
  }
}

function parkMarks(id, text) {
  if (!id || !text) return false;
  const all = readParked();
  all[id] = text;
  // Oldest out first. A parcel shelf with no end to it is a quota failure
  // waiting for the one person this is for.
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - PARKED_KEEP))) delete all[old];
  try {
    remember(PARKED_MARKS, JSON.stringify(all));
    return true;
  } catch (err) {
    return false;
  }
}

/** Anything waiting for this score, applied and taken off the shelf. */
async function takeParkedMarks(id) {
  if (!id) return;
  const all = readParked();
  const text = all[id];
  if (!text) return;
  delete all[id];
  remember(PARKED_MARKS, JSON.stringify(all));
  await receiveMarks(new Blob([text], { type: "text/plain" }));
}

/** Whether a score with this id is in this browser, bytes and all. */
async function haveScore(id) {
  if (!id) return false;
  try {
    const rec = await dbDo("readonly", (store) => store.get(id));
    return Boolean(rec?.bytes);
  } catch (err) {
    return false;
  }
}

/**
 * Markings name a score. If it is in here, open it and put them on.
 *
 * Reported as "open a score에서 아까 저장한 txt파일 불러오면 열려야되는데
 * 안열림", and quite right: the file was opened with the button that opens
 * scores, and the answer was a sentence asking them to go and open a score.
 * The app knew which one, and it had it.
 *
 * The markings are parked *before* the score is opened rather than merged
 * after, because opening is where parked markings are applied — one road in
 * for the link from a chat, the file from a folder, and this. Returns
 * whether it happened, so the caller can fall back to saying so.
 */
async function openFromMarks(score, text) {
  if (!score?.id || score.id === state.scoreId) return false;
  if (!await haveScore(score.id)) return false;
  if (!parkMarks(score.id, text)) return false;
  setProgress(`Opening "${plainName(score.name ?? "")}"…`);
  await openStored(score.id);
  return true;
}

/**
 * Open takes a Volti text file, whichever of the two it is.
 *
 * There are two now, and in a folder they are the same thing: a `.txt` with
 * a piece and a date on it. One holds markings and one holds a whole
 * backup, and Open only ever understood the first — so opening the other
 * answered "That is not a markings file", which is true, useless, and
 * indistinguishable from the app being broken. Reported twice, as "txt파일도
 * 안열리고" and "open a score에서 txt도 안열려".
 *
 * The same reasoning that put markings through Open rather than behind a
 * "Receive markings" button: the app's job is to know what it has been
 * handed, not to make somebody say. A backup opened here is restored, which
 * is what the player meant by opening it.
 */
async function receiveText(file) {
  if (!file) return;
  const text = await file.text();
  let got = null;
  try {
    got = JSON.parse(text);
  } catch (err) {
    got = null;
  }

  /**
   * A file with a link in it, which is what the folder route writes.
   *
   * Saving the mail instead of the markings makes the folder readable, and
   * it would be a poor trade if the file then could not be opened the
   * obvious way. Somebody who taps the link gets the markings; somebody who
   * hands the file to Open should get exactly the same thing rather than
   * "that file has 420 characters in it, but they are not markings".
   *
   * Only the self-contained kind. A `#g=` link fetches its markings from a
   * host, which is a round trip and a different set of ways to fail, so
   * that one is left to the link itself.
   */
  if (!got) {
    const found = /#m=([A-Za-z0-9_-]+)/.exec(String(text ?? ""));
    if (found) {
      try {
        const inside = await unsquash(found[1]);
        return receiveMarks(new Blob([inside], { type: "text/plain" }), inside);
      } catch (err) {
        const said = "That link could not be read \u2014 it may have been broken across lines.";
        setProgress(said, "problem");
        return showMarksSwap(said);
      }
    }
  }

  // A backup: a format number and the stores. Markings carry `kind: "marks"`
  // and no stores, so the two cannot be confused in either direction.
  if (got && typeof got === "object" && got.kind !== "marks" && got.stores) {
    try {
      const out = await restoreEverything(text);
      const said = out.added
        ? `${out.added} put back from the backup, ${out.kept} already here. Reopening…`
        : `Nothing to put back — all ${out.kept} were already here.`;
      setProgress(said);
      if (out.added) setTimeout(() => location.reload(), 1600);
    } catch (err) {
      setProgress(err.message, "problem");
    }
    return;
  }

  return receiveMarks(file, text);
}

async function receiveMarks(file, already = null) {
  if (!file) return;
  const text = already ?? await file.text();
  const got = readMarksFile(text);
  if (!got.ok) {
    // Refused only because the wrong score is open, and the right one is
    // here: open it instead of explaining the problem to somebody who would
    // then have to do exactly this by hand.
    if (await openFromMarks(got.score, text)) return;
    // Over everything, because markings now arrive through Open and the
    // player may never have had the Markings panel in front of them. A
    // refusal nobody sees is the same as nothing happening.
    setProgress(got.why, "problem");
    return showMarksSwap(got.why);
  }
  /**
   * Nothing to put them on.
   *
   * This is the case the link from a chat lands in: a chat opens links in a
   * browser of its own, which has its own storage and no scores in it at
   * all. Saying "added" over an empty screen is the app describing something
   * that did not happen.
   */
  if (!state.scoreId) {
    if (await openFromMarks(got.score, text)) return;
    const name = got.score?.name ? `"${plainName(got.score.name)}"` : "that score";
    const kept = parkMarks(got.score?.id, text);
    const said = kept
      ? `Markings for ${name} are waiting. Open that score and they will be on it.`
      : `Markings for ${name} arrived, but ${name} is not open. Open it and tap the link again.`;
    setProgress(said);
    showMarksSwap(said);
    return;
  }

  mergeMarks(got);
  const who = got.from || "someone";
  // Both halves counted, because they are different things to have received
  // and "3 markings" said of three written notes reads as nothing arriving.
  // Undo is named only for the ink, which is the only half it takes back:
  // notes on a pin are a record and are removed from the pin.
  const bits = [];
  if (got.count) bits.push(`${got.count} marking${got.count === 1 ? "" : "s"}`);
  if (got.notes) bits.push(`${got.notes} note${got.notes === 1 ? "" : "s"}`);
  const said = `${bits.join(" and ")} from ${who} added.` +
    (got.count ? " Undo takes the markings back off." : "");
  setProgress(said);
  setTimeout(() => setProgress(""), 8000);
  showMarksSwap(said);
}

/**
 * One entry per action, and an action may touch more than one page.
 *
 * It used to record the current page only, which is every stroke ever drawn
 * by hand — you cannot write on two pages at once. Importing somebody's
 * markings can land on four, and one undo then took one page back and left
 * the rest, with nothing on screen saying which. The test that caught it was
 * looking at the leftovers: three strokes removed where two were sent.
 *
 * @param pages  Which pages this action is about to change.
 */
function pushInkHistory(pages = [state.page]) {
  inkHistory.push({
    pages: [...new Set(pages)].map((page) => ({
      page,
      strokes: strokesOn(page).map((s) => ({ ...s, p: s.p.slice() })),
    })),
  });
  while (inkHistory.length > INK_HISTORY) inkHistory.shift();
}

/** How far a point is from a stroke, in page widths. */
function distToStroke(stroke, x, y) {
  const p = stroke.p;
  let best = Infinity;
  for (let i = 0; i < p.length - 2; i += 2) {
    best = Math.min(best, distToSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]));
    if (best <= ERASE_RADIUS) return best;
  }
  if (p.length === 2) best = Math.min(best, distToSegment(x, y, p[0], p[1], p[0], p[1]));
  return best;
}

function distToSegment(x, y, ax, ay, bx, by) {
  // y is normalised against the other edge, so everything is converted into
  // page widths first — otherwise the eraser is an ellipse on a portrait page.
  const k = inkAspect;
  const px = x - ax;
  const py = (y - ay) * k;
  const vx = bx - ax;
  const vy = (by - ay) * k;
  const len = vx * vx + vy * vy;
  const t = len ? Math.max(0, Math.min(1, (px * vx + py * vy) / len)) : 0;
  const dx = px - t * vx;
  const dy = py - t * vy;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Rub out whole strokes, not pixels.
 *
 * A half-erased pencil line is a mess you cannot undo; a line that is either
 * there or gone is one you can. It also keeps the stored shape honest — what
 * is saved is the strokes you made, not a bitmap of what is left of them.
 */
function eraseAt([x, y]) {
  const here = strokesOn(state.page);
  if (!here.length) return false;
  const kept = here.filter((s) => distToStroke(s, x, y) > ERASE_RADIUS);
  if (kept.length === here.length) return false;
  marks.set(state.page, kept);
  redrawInk();
  return true;
}

function inkDown(ev) {
  if (!inking || !state.doc) return;
  if (ev.pointerType === "pen") penSeen = true;
  if (penSeen && ev.pointerType === "touch") return; // a palm, not a pen
  if (ev.pointerType === "mouse" && ev.button !== 0) return;
  ev.preventDefault();
  try {
    el.inkCanvas.setPointerCapture(ev.pointerId);
  } catch {
    // Capture is a nicety; without it a stroke just ends at the page edge.
  }

  if (inkTool === "erase") {
    pushInkHistory();
    drawing = { erasing: true, changed: eraseAt(inkPoint(ev)) };
    return;
  }

  pushInkHistory();
  const [x, y] = inkPoint(ev);
  const stroke = inkTool === "hilite"
    ? { c: hiliteColour, w: HILITE_WIDTH, p: [x, y], h: 1 }
    : { c: inkColour, w: PEN_WIDTH, p: [x, y] };
  strokesHere().push(stroke);
  drawing = { stroke };
  paintStroke(inkCtx(), stroke, el.inkCanvas.width, el.inkCanvas.height);
}

function inkMove(ev) {
  if (!drawing) return;
  ev.preventDefault();
  // Every sample the browser took between frames, not just the last one — a
  // fast line is the one that most needs the points in the middle of it.
  const coalesced = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
  const samples = coalesced.length ? coalesced : [ev];

  if (drawing.erasing) {
    for (const e of samples) if (eraseAt(inkPoint(e))) drawing.changed = true;
    return;
  }

  const p = drawing.stroke.p;

  // A see-through band cannot be extended a segment at a time — each new
  // piece would lay its alpha over the last one's cap. The band is repainted
  // whole, which also puts it back underneath the pen strokes it was drawn
  // across.
  if (drawing.stroke.h) {
    for (const e of samples) p.push(...inkPoint(e));
    redrawInk();
    return;
  }

  const ctx = inkCtx();
  const W = el.inkCanvas.width;
  const H = el.inkCanvas.height;
  ctx.strokeStyle = drawing.stroke.c;
  ctx.lineWidth = Math.max(1, drawing.stroke.w * W);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const e of samples) {
    const [x, y] = inkPoint(e);
    // Only the new segment is drawn. Repainting the whole page on every move
    // is what makes a pen feel like it is dragging something heavy.
    ctx.beginPath();
    ctx.moveTo(p[p.length - 2] * W, p[p.length - 1] * H);
    ctx.lineTo(x * W, y * H);
    ctx.stroke();
    p.push(x, y);
  }
}

function inkUp() {
  if (!drawing) return;
  const done = drawing;
  drawing = null;
  // Nothing happened, so nothing to undo either.
  if (done.erasing && !done.changed) inkHistory.pop();
  saveMarksSoon();
}

function undoInk() {
  const back = inkHistory.pop();
  if (!back?.pages?.length) return;
  for (const { page, strokes } of back.pages) marks.set(page, strokes);
  // Undo lands on the page the mark was made on, even if a turn happened in
  // between. Silently editing a page nobody is looking at is worse than
  // moving. For an import that spanned pages, the first one it touched.
  const land = back.pages[0].page;
  if (land !== state.page) turnTo(land);
  else redrawInk();
  saveMarksSoon();
}

function clearInkPage() {
  if (!strokesOn(state.page).length) return;
  pushInkHistory();
  marks.set(state.page, []);
  redrawInk();
  saveMarksSoon();
}

function saveMarksSoon() {
  marksVersion += 1;
  readyCopy = null;
  showSaveMarked();
  // And the panel's copy of the same button, which now turns on the first
  // mark rather than on the panel being opened again afterwards.
  showMarksSwap();
  prepareMarkedSoon();
  clearTimeout(inkSaveTimer);
  inkSaveTimer = setTimeout(() => saveMarks().catch(() => {}), INK_SAVE_MS);
}

async function saveMarks() {
  const id = state.scoreId;
  if (!id) return;
  const pages = {};
  for (const [n, strokes] of marks) if (strokes.length) pages[n] = strokes;
  try {
    if (!Object.keys(pages).length) {
      await dbDo("readwrite", (store) => store.delete(INK_OF(id)));
    } else {
      await dbDo("readwrite", (store) => store.put({ id, pages, at: Date.now() }, INK_OF(id)));
    }
  } catch (err) {
    console.warn("could not save marks:", err.message);
  }
}

async function loadMarks(id) {
  marks = new Map();
  inkHistory = [];
  drawing = null;
  try {
    const rec = await dbDo("readonly", (store) => store.get(INK_OF(id)));
    for (const [n, strokes] of Object.entries(rec?.pages ?? {})) {
      if (Array.isArray(strokes)) marks.set(Number(n), strokes);
    }
  } catch {
    // Marks are a nicety. A score that opens without them is still a score.
  }
}

/**
 * A score that is gone has no marks — nothing should outlive the PDF.
 *
 * It hands back what it deleted, because "remove" is offered back for eight
 * seconds and an undo that returns the score without the writing on it is a
 * quiet way to lose work.
 */
async function dropMarks(id) {
  try {
    const rec = await dbDo("readonly", (store) => store.get(INK_OF(id)));
    await dbDo("readwrite", (store) => store.delete(INK_OF(id)));
    return rec ?? null;
  } catch {
    // An orphaned marks record is a few kilobytes nobody will ever see.
    return null;
  }
}

/** Put back marks stashed by dropMarks. */
async function restoreMarks(records) {
  for (const rec of records ?? []) {
    if (!rec?.id) continue;
    try {
      await dbDo("readwrite", (store) => store.put(rec, INK_OF(rec.id)));
    } catch {
      // Same as above: the score is back, which is the part that matters.
    }
  }
}

/**
 * The open score with its markings written in, as an ordinary PDF.
 *
 * The handwriting, at the key the page was printed in. The stored file is
 * not touched and the strokes stay editable — this is a copy to hand to
 * somebody, not a conversion.
 *
 * Not the moved key. What the key change does is move the notes, and that
 * happens here and nowhere else: a PDF of a moved page leaves as a file in a
 * key no engraver set, to be printed and read by somebody who never saw this
 * app and has no way of knowing. The writing is the player's own and comes
 * out whatever the screen is showing — on the page as it was printed.
 */
async function markedCopy() {
  const rec = await dbDo("readonly", (store) => store.get(state.scoreId));
  const bytes = rec?.bytes;
  if (!bytes) throw new Error("that score is not stored, so there is nothing to copy");

  // Loaded here rather than at the top: it carries a PDF writer, and most
  // launches never export anything. The service worker has it cached, so this
  // works with no network.
  const { burnIntoPdf, markedName } = await import("./export-pdf.js");
  // Kept so the name can be made again at the moment of saving without an
  // await. The module is in the registry by then, but `await import` is
  // still an await, and the whole reason the copy is burned early is that
  // the save dialog and the share sheet only open while the tap is live.
  nameMarked = markedName;

  // The handwriting and nothing else. The key is left where the engraver put
  // it, whatever the screen is showing.
  const { bytes: out, report } = await burnIntoPdf(bytes, { marks });
  return { bytes: out, name: markedName(state.name), from: rec.from ?? null, report };
}

/**
 * Hand the finished file to the device.
 *
 * Two routes, because which one works depends on where this is running.
 * Added to the home screen on an iPad there is no browser chrome and no
 * downloads list, and an anchor with a download attribute can end up opening
 * the file rather than saving it. The share sheet is the route that offers
 * Save to Files, and it is also how a copy reaches somebody else without
 * going near Drive.
 *
 * It may refuse: the sheet has to open while the browser still counts the tap
 * as live, and burning the ink into the PDF is an await that goes well past
 * that on Safari. So it is attempted and the anchor catches the refusal —
 * the same shape as the sign-in window elsewhere in here.
 */
/**
 * @param prefer  "save" (the default) opens the save dialog first, so the
 *                file goes where the player chose; "share" goes for the
 *                share sheet first, so it can go to a person.
 *
 * The order is not a detail, and it belongs to the button, not to the file.
 * Both orders have been reported as the wrong one, for different buttons:
 *
 *   "send my markings 하면 저장하는 화면이 나와"  — a teacher's name opened a
 *   Save dialog. Addressed to a person; the picker cannot reach one.
 *
 *   "pdf copy를 했으면 pdf를 보내야하는데 저장이 나오고" — the same, for the
 *   PDF meant for anyone.
 *
 *   "a file a folder 를 클릭하면 send a link to a chat이랑 똑같이 나오되" — the
 *   opposite. A button that says folder opened the sheet and so could not be
 *   told apart from the one next to it.
 *
 * So neither order is right in general. A button that names a *person* asks
 * for "share"; a button that names a *place* asks for "save". Both keep the
 * other as a fallback, because a phone without a picker and a desktop
 * without a sheet both exist.
 */
async function handOver(
  bytes,
  name,
  { canPrompt = true, type = "application/pdf", what = "PDF", ext = ".pdf",
    prefer = "save", text = "", beside = [] } = {}
) {
  const sheet = async () => {
    const file = new File([bytes], name, { type });
    // The recordings go beside the markings, not inside them. If the sheet
    // will not take the lot — too many files, too many megabytes, a browser
    // that only does one — the markings go on their own rather than nothing
    // going at all, and the caller is told which happened.
    let files = [file, ...beside];
    if (beside.length && !navigator.canShare?.({ files })) files = [file];
    if (!navigator.canShare?.({ files })) return null;
    try {
      await navigator.share({ files, title: name, ...(text ? { text } : {}) });
      return { how: "shared", sent: files.length - 1 };
    } catch (err) {
      if (err?.name === "AbortError") return { how: "cancelled" };
      return { how: "downloaded", why: `share ${err?.name ?? "?"}` };
    }
  };

  // Neither a save dialog nor a share sheet will open unless the browser
  // still counts the tap as happening, and after a burn that has gone to
  // disk and back it does not. Asking anyway produces a refusal and no
  // file, so when the tap is spent the copy goes straight to the device:
  // not the folder you wanted, but a file you have.
  if (!canPrompt) return { how: "downloaded", why: "tap spent" };

  // The save dialog: the one that asks *where*. Null when the browser has
  // none, so the caller can fall through to the other route rather than
  // branching on the feature twice.
  const pick = async () => {
    if (!window.showSaveFilePicker) return null;
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: what, accept: { [type]: [ext] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
      return { how: "saved" };
    } catch (err) {
      if (err?.name === "AbortError") return { how: "cancelled" };
      return { how: "downloaded", why: `picker ${err?.name ?? "?"}` };
    }
  };

  if (prefer === "share") {
    const shared = await sheet();
    if (shared) return shared;
    // No sheet, so no person to hand it to — and *not* the save dialog
    // instead. A button with somebody's name on it that opens a Save dialog
    // is the original complaint; a download is at least not that.
    return { how: "downloaded", why: "no sheet" };
  }

  const saved = await pick();
  if (saved) return saved;
  // No dialog, which is most phones. The sheet has Files and Drive in it, so
  // it can still reach a folder — it just takes one more tap to get there.
  const shared = await sheet();
  if (shared) return shared;
  return { how: "downloaded", why: "no picker" };
}

function downloadTo(bytes, name, type = "application/pdf") {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return "downloaded";
}

const anyMarks = () => [...marks.values()].some((s) => s.length);

// ============================================================
// Everything on this device, in one file
//
// Browsers clear site data when they are short of room, and they do not ask
// first. What is in this one is a year of somebody's lessons.

/** Every store in the database, by name, as key-and-value rows. */
async function readEverything() {
  const db = await openDb();
  const names = [...db.objectStoreNames];
  const stores = {};
  for (const name of names) {
    stores[name] = await new Promise((resolve, reject) => {
      const tx = db.transaction(name, "readonly");
      const st = tx.objectStore(name);
      const keys = st.getAllKeys();
      const vals = st.getAll();
      tx.oncomplete = () =>
        resolve(keys.result.map((key, i) => ({ key, value: vals.result[i] })));
      tx.onerror = () => reject(tx.error);
    });
  }
  // Every key, not every key that starts with "autopage". The pen's ink is
  // under `ink:` and lives in the database, but the next thing somebody adds
  // may not follow the naming — and a backup that quietly leaves something
  // out is worse than none, because it is believed.
  const local = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key) local[key] = localStorage.getItem(key);
  }
  return { local, stores };
}

/**
 * Everything this device holds, in one file.
 *
 * No button calls this any more — "back up관련 버튼 다 없애줘" — so nothing
 * in the app makes a backup. What is kept is the way *back*: a backup file
 * handed to Open a score is still restored, which is the half that matters
 * on a device whose storage has been cleared, and it needs no button at all
 * because Open is on the first screen.
 *
 * Kept rather than deleted because it is the only thing that can produce
 * one, and putting the button back is then a line of markup.
 */
async function backupEverything() {
  const { local, stores } = await readEverything();
  const file = await packBackup({ local, stores, build: BUILD });
  const text = JSON.stringify(file);
  const bytes = new TextEncoder().encode(text);
  const n = countBackup(file);
  // The same local day the markings are stamped with. toISOString is UTC,
  // and a backup made on Tuesday evening filed as Wednesday is one nobody
  // can find on the day they remember making it.
  //
  // Whose device it is, where that has been said. Two teachers' backups in
  // one shared folder are otherwise the same file name on the same day.
  const whose = plainName(remembered(MARKS_FROM) ?? "", "");
  const when = [whose, dates.stamp()].filter(Boolean).join(" ");
  // Plain text, for the same reason the markings are: mail providers strip
  // an unfamiliar attachment, and a backup that does not arrive is not one.
  const out = await handOver(bytes, `volti backup ${when}.txt`, {
    type: "text/plain",
    what: "Volti backup",
    ext: ".txt",
    prefer: "share",
    text: "A Volti backup. Keep it somewhere that is not this phone.",
  });
  if (out.how === "downloaded") downloadTo(bytes, `volti backup ${when}.txt`, "text/plain");
  return { ...n, bytes: bytes.byteLength, how: out.how };
}

/**
 * Put back what is missing, and leave alone what is here.
 *
 * Never overwrite. The device in front of somebody is the one with their
 * afternoon's work on it, and a restore that replaces it to be thorough has
 * destroyed the thing it was run to protect. On an empty device — the case
 * this exists for — there is nothing to leave alone and everything lands.
 */
async function restoreEverything(text) {
  const got = readBackup(text);
  let added = 0;
  let kept = 0;

  for (const [key, value] of Object.entries(got.local)) {
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, value);
      added++;
    } else {
      kept++;
    }
  }

  const db = await openDb();
  for (const [name, rows] of Object.entries(got.stores)) {
    if (!db.objectStoreNames.contains(name) || !Array.isArray(rows)) continue;
    for (const row of rows) {
      const had = await dbDo("readonly", (store) => store.get(row.key), name).catch(() => null);
      if (had !== undefined && had !== null) {
        kept++;
        continue;
      }
      const value = unpack(row.value);
      // One store keys its own records and the other does not, so the put
      // has to match: handing a key to a store with a keyPath throws.
      await dbDo("readwrite", (store) =>
        (store.keyPath ? store.put(value) : store.put(value, row.key)), name);
      added++;
    }
  }
  return { added, kept, at: got.at, build: got.build };
}


/**
 * Which kinds of file this device will let the app hand over.
 *
 * Web Share takes an allowlist of types, and it is not the same everywhere —
 * sending the markings as `application/json` was refused on the player's
 * phone, which is why tapping a teacher's name opened a download instead of
 * the share sheet. It could not be reproduced here: headless Linux Chromium
 * has no Web Share API at all, so every answer about it from this machine is
 * a guess.
 *
 * The device is the only thing that knows, so it is asked, and the answer
 * goes where Copy diagnostics will carry it. Choosing between `.txt` and
 * something more distinctive then stops being an argument and becomes a
 * reading.
 */
const SHARE_TRIES = [
  ["txt", "text/plain"],
  ["json", "application/json"],
  ["csv", "text/csv"],
  ["pdf", "application/pdf"],
  ["bin", "application/octet-stream"],
  ["volti", "text/plain"],
];

function shareReport() {
  if (typeof navigator.canShare !== "function") {
    return `share: canShare ${typeof navigator.canShare}, share ${typeof navigator.share}`;
  }
  const said = SHARE_TRIES.map(([ext, type]) => {
    let ok = false;
    try {
      ok = navigator.canShare({ files: [new File(["x"], `x.${ext}`, { type })] });
    } catch {
      ok = false;
    }
    return `${ext}${ok ? "\u2713" : "\u2717"}`;
  }).join(" ");
  return `share: ${said}`;
}

/**
 * The copy, burned before it is asked for.
 *
 * Both routes to saving a file — the save dialog and the share sheet — may
 * only be opened while the browser still counts the tap as happening, and
 * burning the ink into the PDF is an await that goes well past that on
 * Safari. Doing the work on the press therefore loses the sheet and falls
 * through to a plain download, which is how asking to save a file to a
 * folder produced a mystery file in Downloads instead.
 *
 * So it is prepared while nobody is waiting, as soon as there is something
 * worth saving, and the press has only to hand it over. Thrown away whenever
 * the marks or the key change, because then it is no longer the copy.
 */
/**
 * The burned bytes, and *not* the name they are to be saved under.
 *
 * The name has the day in it, and the key this is cached against is
 * `scoreId|transposeBy|marksVersion` — what the *contents* depend on. A day
 * is not in it, and must not be: nothing about the PDF changes at midnight,
 * and re-burning it would be work for nothing.
 *
 * So the name was stale wherever the copy was not. A tab lives for days on a
 * phone with eighty of them open, so Thursday's save went out under Monday's
 * name — and, being the same name, overwrote Monday's file, which is why
 * the folder read as though nothing had been saved since:
 * "최근에 저장했음에도 날짜가 처음 다운로드 받은 날짜로 나옴".
 *
 * The bytes are cached because burning them costs the tap. The name costs
 * nothing, so it is made at the press, every time.
 */
let readyCopy = null; // { key, bytes }
let nameMarked = null; // markedName, from export-pdf.js, once it has loaded
let preparing = null;
let prepareTimer = null;
let marksVersion = 0;

// What a copy's contents depend on. Not the key any more: a copy is only
// made at the key the page was printed in.
const copyKey = () => `${state.scoreId}|${marksVersion}`;

function prepareMarkedSoon() {
  clearTimeout(prepareTimer);
  prepareTimer = setTimeout(() => {
    if (!state.doc || !anyMarks()) return;
    const key = copyKey();
    if (readyCopy?.key === key || preparing) return;
    preparing = markedCopy()
      .then((copy) => {
        readyCopy = { key, bytes: copy.bytes };
      })
      .catch(() => {
        // It will be tried again on the press. Nothing is owed here.
      })
      .finally(() => {
        preparing = null;
      });
  }, 600);
}

/**
 * Offer the copy only when there is something in it.
 *
 * A button that exports an unmarked score is a button that makes a duplicate
 * of a file for no reason, and the panel has enough in it already.
 */
function showSaveMarked() {
  const btn = el.saveMarkedBtn;
  if (!btn) return;
  const worth = Boolean(state.doc) && anyMarks();
  btn.hidden = !worth;
  if (!worth) return;

  btn.textContent = saveMarkedLabel();
}

// What it makes, not what somebody hoped it did. The writing is saved as it
// is drawn; this button has only ever produced a copy to give away.
const saveMarkedLabel = () => "PDF";

/**
 * Write the markings into a copy and hand it to the device.
 *
 * It goes to the device and no further. Putting a copy back in a shared
 * folder needed two separate things to line up — the app being granted that
 * folder, and the person signed in being allowed to add to it, which on a
 * folder shared read-only they are not — and neither is settled by code
 * alone. That code existed and is gone with the rest of Drive; the share
 * sheet is what reaches anyone else now. The upload, the folder picker and
 * still here and still tested; nothing calls them until that is worked out.
 */
async function saveMarked(ev) {
  if (!state.doc) return;
  // Whichever button this was: the pen bar's and Setup's both call it, and
  // the feedback used to go to the pen bar's whichever had been pressed —
  // so pressing the one in Setup looked like pressing nothing at all.
  const button = ev?.currentTarget instanceof HTMLButtonElement
    ? ev.currentTarget
    : el.saveMarkedBtn;
  const wasLabel = button?.textContent;

  // Nothing awaited before handOver when the copy is already burned: the save
  // dialog and the share sheet may only open while the browser still counts
  // this tap as happening, and one await past that is the difference between
  // a folder to choose and a file appearing in Downloads.
  const ready = readyCopy?.key === copyKey() && nameMarked ? readyCopy : null;
  if (ready) {
    try {
      // Named now, not when it was burned. Synchronous, so the tap survives.
      const name = nameMarked(state.name);
      /**
       * "PDF with my writing, for a folder" — a place, so where first.
       *
       * It asked who first until now, because it was the button for handing
       * a copy to somebody and a separate one filed. That one is gone —
       * "a file for a folder버튼 아예없애고 pdf with my writing 버튼 누르면
       * 선택하는 폴더에 저장하게해줘" — so this is the filing button and
       * takes the filing order. A browser with no save dialog still falls
       * through to the sheet, where Drive and Files are.
       */
      const out = await handOver(ready.bytes, name, { prefer: "save" });
      if (out.how === "downloaded") downloadTo(ready.bytes, name);
      reportSaved(out, name, ready.bytes.byteLength);
    } catch (err) {
      setProgress(`Could not save the copy: ${err.message}`, "problem");
    }
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent = "Saving…";
  }
  try {
    setProgress("Writing the markings in…");
    const copy = await markedCopy();
    readyCopy = { key: copyKey(), bytes: copy.bytes };
    // The tap was spent on the burning, so this one goes to the device
    // rather than asking for a sheet that will not open.
    const out = await handOver(copy.bytes, copy.name, { canPrompt: false });
    if (out.how === "downloaded") downloadTo(copy.bytes, copy.name);
    reportSaved(out, copy.name, copy.bytes.byteLength);
  } catch (err) {
    setProgress(`Could not save the copy: ${err.message}`, "problem");
    console.warn("marked copy failed:", err);
  } finally {
    if (button) {
      button.disabled = false;
      // Its own label back, not the pen bar's: the two say different things.
      button.textContent = wasLabel ?? saveMarkedLabel();
    }
  }
}

function reportSaved({ how, why }, name, size) {
  // In the notebook too, because "the file is empty" or "nothing happened"
  // needs to say which of the routes produced it, how big the app thought it
  // was, and what the browser said when it refused.
  if (how !== "cancelled") {
    noteStart(`save ${how}${why ? ` (${why})` : ""} ${size ?? "?"}B ${name}`);
  }
  if (how === "cancelled") return setProgress("");
  // "Saving", not "Downloading": download is the browser's word for what it
  // is doing, and the player pressed Save. And not "Saved" either — on
  // Android the browser is still asking whether to accept it, and answering
  // that question on its behalf is the app talking over it.
  //
  // When the sheet that would have let them choose a folder refused, say so
  // and name the refusal. It explains why they are looking at their
  // browser's download prompt instead of a folder, which is otherwise a
  // mystery, and it is the one fact needed to make the sheet work.
  if (how === "downloaded") {
    const aside = why && why.startsWith("share ") ? `\nthis browser would not open the share sheet — ${why.slice(6)}` : "";
    return setProgress(`Saving ${name}…${aside}`);
  }
  setProgress(`${how === "shared" ? "Sent" : "Saved"} ${name}`);
}

/**
 * Said once, the first time the pen is picked up.
 *
 * "Why do I press download to save?" — because nothing here was ever saving
 * and nothing anywhere said so. The writing goes to storage as it is drawn;
 * the only button that looked like saving made a copy to give away.
 *
 * Once, and then never again: an app that explains itself every time is
 * worse than one that explained itself badly the first time.
 */
const PEN_TOLD = "autopage.penTold";

function sayWritingIsKept() {
  if (remembered(PEN_TOLD)) return;
  remember(PEN_TOLD, "yes");
  setProgress("Your writing is saved as you go — there is nothing to press.");
  setTimeout(() => setProgress(""), 6000);
}

function setInking(on) {
  const was = inking;
  inking = on && !!state.doc;
  document.body.classList.toggle("inking", inking);
  // The pencil in the corner is lit for exactly as long as the pen is up, and
  // its menu — the toolbar — is open for exactly as long as that.
  if (el.writeTab) el.writeTab.setAttribute("aria-pressed", String(inking));
  if (inking && openMenu !== "write") showMenu("write");
  if (!inking && openMenu === "write") showMenu(null);
  if (was && !inking) {
    // Putting the pen down is a good moment to be certain it is all on disk,
    // rather than trusting the half-second that may not have elapsed.
    drawing = null;
    clearTimeout(inkSaveTimer);
    saveMarks().catch(() => {});
  }
  showInkTool();
}

function setInkTool(tool) {
  inkTool = tool;
  showInkTool();
}

/** A highlighter colour as it comes out on white paper, for its own swatch. */
function onPaper(hex, alpha) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (v) => Math.round(v * alpha + 255 * (1 - alpha));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function showInkTool() {
  for (const [id, tool] of [["penBtn", "pen"], ["hiliteBtn", "hilite"], ["eraseBtn", "erase"]]) {
    if (!el[id]) continue;
    el[id].classList.toggle("is-on", inkTool === tool);
    el[id].setAttribute("aria-pressed", String(inkTool === tool));
  }
  // The row of colours belongs to the tool in hand. The eraser keeps whichever
  // row was last up, so putting it down does not also change what the pen is.
  if (el.penColours) el.penColours.hidden = inkTool === "hilite";
  if (el.hiliteColours) el.hiliteColours.hidden = inkTool !== "hilite";
  for (const b of document.querySelectorAll(".ink-swatch")) {
    const want = b.dataset.hi ? hiliteColour : inkColour;
    b.classList.toggle("is-on", (b.dataset.ink ?? b.dataset.hi) === want);
  }
}

// ============================================================
// Key
//
// The chord symbols move, and so do the notes.
//
// For a long time only the chords did, because what is in the PDF is "draw
// this shape here" and not "this is a D", and a staff that is 95% right is
// worse than one nobody touched — somebody sings it. What changed is that
// the page can be read: the stave lines are found in the pixels, the
// noteheads are the glyphs sitting on them, and a change of key moves every
// note by the same number of steps. That last part is why this is not
// typesetting. Nothing is laid out again; a band of the page is lifted,
// the stave lines are rubbed out of the copy, and it is put back down half
// a space at a time with the marks that must not move pinned in place.
//
// The screen says what it managed, every moment it is true, and a page it
// could not read says so rather than looking like one it chose not to.
// ============================================================

const KEY_OF = (id) => `autopage-key:${id}`;
/** What the player said this score is printed in, when it could not say. */
const PRINTED_OF = (id) => `autopage-printed:${id}`;
/** The keys a major signature can name, in the order the circle runs. */
const PRINTED_KEYS = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];
let printedKey = null;

// ============================================================
// The click
//
// The reason a metronome is in a score reader at all: the tempo belongs to
// the song, and a metronome in an app of its own cannot know which song is
// on the screen. So it is stored beside the key, per score, and the next time
// that chart is opened the number is already right.
// ============================================================

// ============================================================
// What the professionals did here
//
// A recording does not follow the score. It adds an intro, plays the first
// verse three times, repeats the chorus to the end — so where bar 34 lands in
// it cannot be worked out from a tempo and a start time, however carefully.
// The first repeat breaks the arithmetic.
//
// So there is no arithmetic. A link is pinned to a place on the page, with
// the time already in it, by somebody who heard the recording get there. Two
// or three per song, put in once, and nothing between them is guessed at.
// ============================================================

/* ======================================================================== *
 *  Folders, which are people
 *
 *  A teacher's iPad has one copy of the Czerny and three pupils who play out
 *  of it. Without folders all three write on the same pins: 지혜's question
 *  and 민준's answer land on the same bar of the same score, and the record
 *  that was the whole point becomes a muddle nobody can untangle afterwards.
 *
 *  So a folder is not filing. It is the scope of the conversation, and it is
 *  in the storage key:
 *
 *      no folder   autopage-cues:<scoreId>
 *      a folder    autopage-cues:<folderId>:<scoreId>
 *
 *  Which means every device that exists today — no folders, no prefix — keeps
 *  reading exactly what it already has. A pupil's own iPad has one person on
 *  it and never needs a folder at all.
 *
 *  The pins are scoped and so is the recording the pins point into, because a
 *  pin holding "play from 1:12" is meaningless against somebody else's video.
 *  The search words for a piece are not scoped: what a piece is called is not
 *  personal.
 * ======================================================================== */

const CUES_OF = (id) => `autopage-cues:${inFolder()}${id}`;
// The player's own YouTube key. One per device, not one per score.
const YT_KEY = "autopage-yt-key";
const REC_OF = (id) => `autopage-rec:${inFolder()}${id}`;
let recording = null; // the video this score's pins point into

/**
 * A recording shared in from another app and not yet put anywhere.
 *
 * `{ url, second, where }` — the address, the moment it starts at if the
 * sending app said one, and the cache entry it is still parked in. It stays
 * parked until it is pinned or waved off, because the trip it saves is the
 * one made on a phone with the score not yet open: arriving, opening the
 * score and finding the parcel gone would be worse than the paste.
 *
 * Declared up here rather than beside the code that fills it. `renderCues`
 * reads it through `showAim`, and a `let` below that call is in its dead zone
 * when it runs.
 */
let shareWaiting = null;

/**
 * What the last YouTube search came back with.
 *
 * Per search, not per score, so there is nothing to remember across one.
 * Declared up here because `showFind` empties it, and a `let` below that call
 * is in its dead zone when it runs.
 */
let findHits = [];
const CUE_NEAR = 0.035; // a press this close to a pin is a press on it
let cues = [];
let cueEditing = null;

/**
 * A pin's own name for itself.
 *
 * A pin used to be identified by where it was, which was enough while the
 * only thing it carried was a link. It is not enough once a player's own
 * recordings hang off it: dragging a pin off the notes would make it a
 * different pin and the recordings would be orphaned by the very feature
 * added so the pin could be got out of the way.
 *
 * So the position is what the pin *is for* and the id is what it *is*.
 */
const newPinId = () =>
  `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function loadCues(id) {
  recording = remembered(REC_OF(id));
  if (!playable(recording)) recording = null;
  cues = [];
  try {
    const saved = JSON.parse(remembered(CUES_OF(id)) ?? "[]");
    if (!Array.isArray(saved)) return;
    let gained = false;
    cues = saved
      // A pin earns its place by carrying something: a link to a recording,
      // or the player's own takes. It used to be the link alone, which would
      // have thrown away every pin that holds only their own playing — the
      // whole point of what is being built here.
      // A pin earns its place by carrying something: a note somebody wrote
      // or drew, a link to a recording, or their own takes. Leaving notes
      // off this list is how a pin with nothing but a note would have
      // vanished on the next load without a word.
      // `log?.length` as well as the mirror: the mirror is always written
      // beside the log, but a pin that arrived from somewhere else with only
      // its history is still a pin, and dropping it here would be silent.
      .filter((c) => c && Number.isFinite(c.x) && Number.isFinite(c.y) &&
        (memoHasAny(c) || c.log?.length || playable(c.url) || (c.takes ?? 0) > 0))
      .map((c) => {
        if (!playable(c.url)) delete c.url; // a bad address is not a pin's position
        if (!c.id) {
          c.id = newPinId();
          gained = true;
        }
        return c;
      });
    // Pins made before ids existed get one now, and it has to stick: an id
    // handed out fresh on every load would be no id at all.
    if (gained) saveCues();
  } catch {
    // A half-written setting is no pins, which is where everyone starts.
  }
}

function saveCues() {
  if (state.scoreId) remember(CUES_OF(state.scoreId), cues.length ? JSON.stringify(cues) : null);
}

/**
 * Whether the recording pins are on the score at all.
 *
 * A pin is a blue disc sitting on top of the music, and where it has to sit
 * is where the recording gets to — which on a dense page is on top of the
 * notes. From the stand: a play button over the middle of the chorus.
 *
 * So they can be put away. Not per score: somebody who does not want discs
 * on their music does not want them on any of it, and having to turn them
 * off once per song is the same complaint again.
 */
const PINS_KEY = "autopage.cuePins";
/**
 * Read at startup, not here.
 *
 * `remembered` is a `const` arrow four thousand lines further down, so
 * calling it while this line is being evaluated is a temporal dead zone —
 * `ReferenceError`, thrown during module evaluation, which does not break
 * the pins but the whole of app.js: no score, no camera, no page turning.
 * The first run of the new test could not even find `window.__autopage`.
 *
 * Shown until something says otherwise, because a player who has never
 * touched this setting pinned those recordings on purpose.
 */
let pinsShown = true;

/** What was chosen last time. Called from the startup sequence, by which
 *  point everything it needs exists. */
function loadPins() {
  pinsShown = remembered(PINS_KEY) !== "off";
  showPins();
}

function setPins(on) {
  pinsShown = Boolean(on);
  remember(PINS_KEY, pinsShown ? null : "off");
  showPins();
}

function showPins() {
  if (el.cueLayer) el.cueLayer.hidden = !pinsShown;
  if (el.pinsInput) el.pinsInput.checked = pinsShown;
}

/**
 * A time somebody read off a player, in whatever shape they wrote it down.
 *
 * This exists so that pinning the second place in a song is four keystrokes
 * instead of a trip through YouTube's share sheet. The first pin carries the
 * whole address; after that the score knows which recording it means and a
 * time is enough.
 */
function seconds(text) {
  const t = String(text).trim().toLowerCase();

  let m = /^(\d+)m\s*(\d+)s?$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);

  m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(t);
  if (m) {
    const [, h, mm, ss] = m;
    return Number(ss) < 60 ? Number(h ?? 0) * 3600 + Number(mm) * 60 + Number(ss) : null;
  }

  // An "s" on the end is the one way to mean seconds outright: "107s".
  m = /^(\d+)s$/.exec(t);
  if (m) return Number(m[1]);

  // Bare digits are the clock with the colon left out, because that is what
  // somebody reading 1:57 off a player types: 157. Treating them as seconds
  // put 157 at two and a half minutes, which is nowhere anybody meant.
  m = /^(\d{1,4})$/.exec(t);
  if (m) {
    const n = m[1];
    if (n.length <= 2) return Number(n); // under a minute, written as itself
    const ss = Number(n.slice(-2));
    return ss < 60 ? Number(n.slice(0, -2)) * 60 + ss : null;
  }
  return null;
}

/** The other way round, so a pin being edited shows the time it was given. */
function clock(at) {
  const m = Math.floor(at / 60);
  const s = String(at % 60).padStart(2, "0");
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A plain audio or video file, which the browser itself can be told to seek. */
const MEDIA = /\.(mp3|m4a|aac|wav|ogg|opus|flac|mp4|m4v|webm|mov)$/i;

/**
 * The score's recording, started at a given second.
 *
 * A media file is seeked with a media fragment — "#t=107" — which the
 * browser's own player honours, so an audio file on Drive lands on the bar
 * rather than at the top of the song. Everything else gets "?t=", which is
 * what YouTube reads.
 */
function atSecond(url, at) {
  const u = new URL(url);
  if (MEDIA.test(u.pathname)) {
    u.hash = `t=${at}`;
    return u.toString();
  }
  u.searchParams.delete("t");
  u.searchParams.delete("start");
  u.searchParams.set("t", String(at));
  return u.toString();
}

/**
 * The paste button goes wherever the box it fills goes.
 *
 * Its own function because the box is un-hidden in two places: here, when the
 * link half opens, and by "Change the recording", which reveals it on a score
 * that already has one without going through `showLinkBits` at all. Written
 * inline the first time, the button simply was not there on that second
 * route — which is the route somebody takes when they are *replacing* a link,
 * and so exactly the person who has one on the clipboard.
 */
function showPaste() {
  if (!el.linkPaste) return;
  el.linkPaste.hidden = (el.linkUrl?.hidden ?? true) || !canPaste();
}

/**
 * Whether the browser will hand over what was copied.
 *
 * Firefox has never implemented `readText` outside an extension, and Safari
 * only grants it behind its own paste prompt. There is no point offering a
 * button that will apologise: where this is false the field is still a field
 * and the keyboard still pastes into it.
 */
function canPaste() {
  return typeof navigator?.clipboard?.readText === "function";
}

/**
 * One address into the two boxes it belongs in.
 *
 * Pasted or shared in, a link to a recording tends to carry the moment with
 * it. The address is the score's and the moment is the pin's, so a link that
 * arrives whole is split between the two boxes — the same split the share
 * route makes before the card is ever opened.
 */
function takeLink(said) {
  if (!playable(said)) return false;
  if (el.linkUrl) el.linkUrl.value = bareLink(said);
  const second = startOf(said);
  if (el.linkAt && second !== null) el.linkAt.value = clock(second);
  showLinkNote(bareLink(said));
  return true;
}

/**
 * The same link with the moment taken off it.
 *
 * The opposite of `atSecond`, and needed because a share from YouTube carries
 * the moment in the address when "start at" is ticked. The score's recording
 * is the video; the moment belongs to the pin and goes in the Start at box,
 * where it can be read and corrected. Left in the address, the whole score
 * would point at a recording that is really one bar of one.
 */
function bareLink(url) {
  try {
    const u = new URL(url);
    if (MEDIA.test(u.pathname)) {
      if (/^t=/.test(u.hash.replace(/^#/, ""))) u.hash = "";
      return u.toString();
    }
    u.searchParams.delete("t");
    u.searchParams.delete("start");
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * Services that will open the song but ignore the moment.
 *
 * Spotify has no start time for a track: the old "spotify:...#mm:ss" form
 * stopped working in the desktop client and open.spotify.com links never had
 * one. The link still opens, which is worth something, but the pin lands at
 * the top of the song — and that is the whole point of a pin, so it is said
 * before five of them have been put in rather than after.
 */
function ignoresTime(url) {
  try {
    return /(^|\.)spotify\.(com|link)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function showLinkNote(url) {
  if (!el.linkNote) return;
  const warn = Boolean(url) && ignoresTime(url);
  el.linkNote.hidden = !warn;
  if (warn) {
    el.linkNote.textContent =
      "Spotify has no start time for a song — this will open it at the top.";
  }
}

/**
 * Only a web address, and only one a browser will follow out of the page.
 *
 * This is the one place the app puts something a person typed into an href.
 * "javascript:" in there runs in this page with everything it can reach, so
 * the scheme is checked rather than the spelling.
 */
/**
 * Leave for a page that is not this app.
 *
 * `window.open` is the obvious way and on its own it is not enough. A
 * home-screen web app on iOS has no tabs to open a tab in, so the call comes
 * back having done nothing at all — which is indistinguishable, to the person
 * holding the iPad, from a pin that is broken. Navigating is what reaches
 * Safari from inside an installed app, and iOS leaves the app where it was.
 *
 * The fallback only runs when the open really did fail, so nothing changes
 * anywhere it already worked, and the worst it can do is go somewhere instead
 * of going nowhere.
 *
 * `noopener` is dropped and the opener cleared by hand, because with it the
 * call returns null *by specification* and there is then no way to tell a
 * window that was blocked from one that opened.
 */
function leaveFor(url) {
  if (!playable(url)) return false;

  // Installed on an iOS home screen, `window.open` is not asked at all.
  //
  // The first go at this trusted what it returned: open a window, and if that
  // gave nothing, go there instead. It was reported still broken, from build
  // 2026-12-14c, on exactly the device it was written for. The reason is that
  // Safari in an installed app does not report failure — it hands back a
  // window object, perfectly truthy, that has nowhere to be and does nothing.
  // So `if (opened) return true` fired and the fallback it was all built for
  // never ran.
  //
  // `navigator.standalone` is Safari's own and true only here, which is
  // exactly and only where there is no tab to open a tab in. There is nothing
  // to detect and nothing to fall back from: navigating is the way out, and
  // iOS leaves the installed app where it was.
  if (window.navigator.standalone === true) {
    try {
      location.href = url;
      return true;
    } catch (err) {
      return false;
    }
  }

  let opened = null;
  try {
    opened = window.open(url, "_blank");
  } catch (err) {
    opened = null;
  }
  if (opened) {
    try { opened.opener = null; } catch (err) { /* already detached */ }
    return true;
  }

  // An installed app that is not iOS — Android, or a desktop one — can open a
  // window perfectly well and reports honestly when it has not. Everywhere
  // else, a browser that refused refused on purpose, and navigating the page
  // out from under somebody to get round that is not this app's decision.
  //
  // Three existing tests said so before anybody did: they stub `window.open`
  // to return nothing, and an ungated fallback walked the whole suite off to
  // YouTube. A fix that needs the tests of unchanged behaviour rewritten has
  // changed behaviour it should not have.
  if (!isStandalone()) return false;
  try {
    location.href = url;
    return true;
  } catch (err) {
    return false;
  }
}

function playable(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** The pins on the page being shown. */
function renderCues() {
  showScoreLog();
  // Here because this runs whenever a score becomes the one on screen, which
  // is exactly when a parcel that arrived with nothing open becomes placeable.
  showAim();
  if (!el.cueLayer) return;
  el.cueLayer.replaceChildren();
  for (const cue of cues) {
    if (cue.p !== state.page) continue;
    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "cue";
    pin.style.left = `${cue.x * 100}%`;
    pin.style.top = `${cue.y * 100}%`;
    // A note and a recording are different things to find on a page, so
    // they are different marks. A pin you have to open to discover which
    // is a pin you stop tapping.
    const noted = memoHasAny(cue);
    const heard = playable(cue.url);
    pin.classList.toggle("is-note", noted);
    // A pin can hold both, and one that holds both used to look exactly like
    // one that holds a note: the recording went silent on the page. The badge
    // is the difference, because the mark is all there is to go on before
    // anything is tapped.
    pin.classList.toggle("has-rec", noted && heard);
    pin.textContent = noted ? "\u270E" : "\u25B6";
    pin.setAttribute("aria-label", noted && heard
      ? `Open the note and the recording pinned here — drag to move it${memoHasText(cue) ? `: ${cue.memo.slice(0, 60)}` : ""}`
      : noted
        ? `Open the note pinned here — drag to move it${memoHasText(cue) ? `: ${cue.memo.slice(0, 60)}` : ""}`
        : "Play a recording from here — drag to move it");
    /**
     * What tapping this pin does.
     *
     * A note is read here; a bare recording link still goes straight out,
     * because one tap to hear the bar is the whole point of that pin.
     *
     * A pin holding both opens the card, because the note cannot be read any
     * other way and the recording can — but only now that the card leads with
     * a button saying which bar it plays from, and only now that the pin
     * itself shows there are two things under it. Before both of those it was
     * a recording that had quietly stopped opening.
     */
    const act = () => {
      // A note is read, not opened for editing. Writing is behind Edit, which
      // is the right way round: a note is written once and read at every
      // rehearsal after it.
      if (noted) {
        openNote(cue, pin);
        return;
      }
      if (!heard) {
        openLinkCard([cue.x, cue.y]);
        return;
      }
      leaveFor(cue.url);
    };

    dragPin(pin, cue, act);

    // The keyboard's way in, and any browser that gives no pointer events.
    // A touch that the browser decided was a tap arrives here too, and
    // `dragPin` has already acted on it by then — hence the flag.
    pin.addEventListener("click", (e) => {
      e.stopPropagation();
      notePin(`click${pin.dataset.acted === "yes" ? " (already acted)" : ""}`);
      if (pin.dataset.acted === "yes") {
        delete pin.dataset.acted;
        return;
      }
      act();
    });
    el.cueLayer.append(pin);
  }
}

/**
 * Drag a pin to somewhere it is not in the way.
 *
 * The position is a fraction of the page rather than pixels, like everything
 * else pinned here, so it stays where it was put when the score is re-laid
 * out at a different size — which is the whole reason cues are stored that
 * way and would be thrown away by dragging in pixels.
 *
 * A threshold before it counts as a drag: a finger on a 34px disc moves a
 * pixel or two on the way to a tap, and a pin that slides whenever it is
 * played would be worse than one that is in the way.
 */
/**
 * How far a pointer may wander before it is moving the pin rather than tapping
 * it, in CSS pixels, by what is doing the pointing.
 *
 * Four was the number for everything, and it was a guess — written down here
 * as "a finger on a 34px disc moves a pixel or two on the way to a tap". It
 * does not. Measured on a phone afterwards:
 *
 *     drift  3px  ->  the card opens
 *     drift  4px  ->  nothing happens at all
 *     drift  8px  ->  nothing happens at all
 *
 * A tap that drifted four pixels counted as a drag, so the click that followed
 * was thrown away and tapping a pin did nothing — which is exactly how it was
 * reported, for notes and recordings alike, because both go through that one
 * click. Every test of pins used a mouse, and a mouse drifts nothing.
 *
 * A mouse is precise and can keep four. A finger gets what the platform itself
 * allows a tap, which is about a dozen; a pen sits between the two.
 */
const DRAG_SLOP = { mouse: 4, pen: 8, touch: 12 };
const slopFor = (type) => DRAG_SLOP[type] ?? DRAG_SLOP.touch;

/**
 * What happened the last few times a pin was touched.
 *
 * Three releases have now gone out for this, each fixing something real and
 * none of them the thing being reported, because each was a bug I reproduced
 * by theory on a desktop and then shipped as though it were theirs. A phone is
 * not a theory. This writes down what the phone actually did, so the Setup
 * report can be read out instead of guessed at.
 */
const PIN_LOG = 6;
let pinLog = [];

function notePin(what) {
  pinLog.unshift(what);
  if (pinLog.length > PIN_LOG) pinLog.length = PIN_LOG;
}

/**
 * What is on top of each pin, where the finger lands.
 *
 * The decisive line, and one call. If a tap does nothing *and* dragging does
 * nothing, the events are not reaching the pin at all, and the only question
 * left is what is in front of it — the nav columns down both margins are
 * fifteen per cent of the width and sit over the music, which is exactly the
 * sort of thing that would swallow a pin in a margin and nothing else.
 */
function pinReport() {
  const pins = [...document.querySelectorAll(".cue")];
  const head = `pins on page ${state.page}: ${pins.length}` +
    `${document.body.classList.contains("inking") ? "   BODY.INKING" : ""}`;
  if (!pins.length) return head;

  const name = (node) => {
    if (!node) return "nothing";
    const cls = typeof node.className === "string" && node.className
      ? `.${node.className.trim().split(/\s+/).join(".")}`
      : "";
    return `${node.tagName}${node.id ? `#${node.id}` : ""}${cls}`;
  };

  const lines = pins.map((pin, i) => {
    const box = pin.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const on = document.elementFromPoint(cx, cy);
    const mine = on === pin || pin.contains(on);
    return `  ${i + 1} ${pin.textContent} at ${Math.round(cx)},${Math.round(cy)} ` +
      `${Math.round(box.width)}px  top: ${name(on)}${mine ? "" : "   COVERED"}`;
  });

  return [head, ...lines, pinLog.length ? `  touched: ${pinLog.join(" | ")}` : "  touched: nothing yet"]
    .join("\n");
}

function dragPin(pin, cue, act) {
  let from = null;

  pin.addEventListener("pointerdown", (e) => {
    notePin(`down ${e.pointerType}${e.isPrimary ? "" : " secondary"}`);
    if (e.pointerType === "mouse" && e.button !== 0) return;
    delete pin.dataset.acted;
    const box = el.cueLayer.getBoundingClientRect();
    if (!box.width || !box.height) return;
    from = {
      x: e.clientX, y: e.clientY, box, moved: false,
      slop: slopFor(e.pointerType),
      // Where it was, so a finger that wandered and came back can be put back.
      was: { x: cue.x, y: cue.y },
    };
    try {
      pin.setPointerCapture(e.pointerId);
    } catch (err) {
      // Not fatal: without capture a move that leaves the pin stops arriving,
      // which is a worse drag, not a broken tap. Worth knowing about, though.
      notePin(`capture failed: ${err.message}`);
    }
    // The page must not scroll under a finger that is moving a pin.
    e.preventDefault();
  });

  pin.addEventListener("pointermove", (e) => {
    if (!from) return;
    if (!from.moved &&
        Math.abs(e.clientX - from.x) < from.slop &&
        Math.abs(e.clientY - from.y) < from.slop) return;
    from.moved = true;
    pin.classList.add("is-dragging");
    const x = Math.min(1, Math.max(0, (e.clientX - from.box.left) / from.box.width));
    const y = Math.min(1, Math.max(0, (e.clientY - from.box.top) / from.box.height));
    cue.x = x;
    cue.y = y;
    pin.style.left = `${x * 100}%`;
    pin.style.top = `${y * 100}%`;
  });

  const done = (e) => {
    if (!from) return;
    const held = from;
    from = null;
    pin.classList.remove("is-dragging");
    try {
      pin.releasePointerCapture(e.pointerId);
    } catch {
      // Already released, which is the state we were after anyway.
    }

    // Judged on where the pointer finished, not on the furthest it strayed. A
    // thumb rolls off a small target and back onto it inside one tap, and
    // counting that as a drag is the same lost tap by a slower route.
    const away = Math.hypot((e.clientX ?? held.x) - held.x, (e.clientY ?? held.y) - held.y);
    const moved = held.moved && away >= held.slop;

    if (held.moved && !moved) {
      cue.x = held.was.x;
      cue.y = held.was.y;
      pin.style.left = `${cue.x * 100}%`;
      pin.style.top = `${cue.y * 100}%`;
    }

    notePin(`${e.type} away ${Math.round(
      Math.hypot((e.clientX ?? held.x) - held.x, (e.clientY ?? held.y) - held.y)
    )}px slop ${held.slop}${held.moved ? " dragging" : ""}`);

    // Either way this pointer has been dealt with, and either way a browser may
    // follow it with a click. `acted` says so, and the click handler stops
    // there — it is the only thing standing between a dragged pin and the
    // recording opening because somebody moved it off the notes.
    pin.dataset.acted = "yes";

    if (!moved) {
      notePin("acted");
      // Acted on here rather than left to that click, because a browser
      // decides for itself whether a touch that travelled was a tap — and past
      // its own threshold it synthesises no click at all. A thumb that strays
      // eighteen pixels and comes back would then be put neatly back and do
      // nothing, which is the complaint again by a quieter route.
      act?.();
      return;
    }

    // Saved: a pin that goes back where it was the next time the score is
    // opened has not been moved.
    saveCues();
  };
  pin.addEventListener("pointerup", done);
  pin.addEventListener("pointercancel", done);
}

/**
 * A player's own recordings of one passage.
 *
 * The pin is the passage. There is no name to type and none to get wrong:
 * the place on the page is the identity, so takes made at bar 33 in November
 * and bar 33 in December sit on the same pin and can be played one after the
 * other. That is the whole idea — improvement you can hear in place.
 *
 * Each take carries the tempo it was played at, which comes free from the
 * practice loop, so the comparison is visible before a note is played:
 *
 *     12/6   84 BPM
 *     12/1   68 BPM
 *     11/24  60 BPM
 */

/**
 * How many takes one pin keeps.
 *
 * Audio is the first thing in this app that is big. A minute of Opus is
 * about a quarter of a megabyte, and somebody practising daily would fill a
 * phone inside a year without ever being asked. Starred takes are kept
 * whatever happens — the first clean run-through of a hard passage is worth
 * more than the twenty after it — and the rest fall off the end.
 *
 * Six, not twelve. Six thirty-second takes of an instrument is about four
 * megabytes on one pin, and a score has twenty pins on it. Six is enough
 * for "until I like it" and small enough that nobody has to think about
 * it — which is the point, because the player never deletes a take, they
 * stop caring about it and it ages off the end.
 */
const TAKES_PER_PIN = 6;

const newTakeId = () =>
  `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Oldest first, because that is the order improvement reads in. */
function takesFor(scoreId, pinId) {
  return dbDo(
    "readonly",
    (store) => store.index("pin").getAll(IDBKeyRange.bound(
      [scoreId, pinId, -Infinity], [scoreId, pinId, Infinity]
    )),
    TAKES_STORE
  ).catch(() => []);
}

function putTake(take) {
  return dbDo("readwrite", (store) => store.put(take), TAKES_STORE);
}

function dropTake(id) {
  return dbDo("readwrite", (store) => store.delete(id), TAKES_STORE);
}

/**
 * Keep the pin's count on the pin itself.
 *
 * Denormalised deliberately: `loadCues` is synchronous and decides whether a
 * pin with no link still belongs on the page. Making that await a database
 * read would turn drawing the score into an async cascade, for a number that
 * changes only when a take is added or removed.
 */
async function countTakes(pin) {
  const all = await takesFor(state.scoreId, pin.id);
  const was = pin.takes ?? 0;
  pin.takes = all.length;
  if (pin.takes !== was) saveCues();
  return all;
}

/**
 * Add a take to a pin, and let the oldest unstarred ones go.
 *
 * The pruning happens here rather than on some timer, because this is the
 * moment the player can be told — and the moment it is fair to: a recording
 * that disappears while nobody is looking is a recording nobody will trust
 * the app with again.
 */
async function addTake({ pinId, at = Date.now(), bpm = 0, blob = null, note = "", ms = 0 }) {
  if (!state.scoreId || !pinId) return null;
  // `ms` is how long it runs. Read off the recorder rather than off the
  // blob, because an audio element only knows the duration once it has
  // loaded the thing, and the strip has to say "0:08" before anybody taps.
  // Signed, like a note is. A recording that travels to somebody else and
  // arrives unattributed is a voice on a bar with no name on it, and on a
  // pin that two people have both played into that is the only thing worth
  // knowing about it.
  const take = {
    id: newTakeId(), scoreId: state.scoreId, pinId, at, bpm, blob, note, ms,
    by: whoAmI(), star: false,
  };
  await putTake(take);

  const all = await takesFor(state.scoreId, pinId);
  const spare = all.filter((t) => !t.star);
  const over = spare.length - TAKES_PER_PIN;
  for (let i = 0; i < over; i++) await dropTake(spare[i].id);

  const pin = cues.find((c) => c.id === pinId);
  if (pin) await countTakes(pin);
  return take;
}

/**
 * Recording a take, and then another, and then another.
 *
 * The thing that makes retakes bearable is that nothing is ever thrown away
 * on purpose. There is no "discard?", no "overwrite?", no bin: you press
 * the button again and the one before it slides down the strip. Six live
 * there; the seventh pushes the oldest unstarred one off. A take you want
 * to keep gets a star and then nothing can reach it.
 *
 * Two things here are not UI decisions, they are this app's own scar
 * tissue:
 *
 * The microphone is opened once when the card opens and held until it
 * closes. Asking for it per take costs a few hundred milliseconds and a
 * flickering permission dot, and "again" has to be instant or it is not
 * one tap, it is one tap and a wait.
 *
 * And the camera goes down while the card is up. A camera and a microphone
 * open at once is the most fragile combination on an Android phone, and
 * twenty-five rounds of this app's history are about the camera alone.
 * Nobody turns pages hands-free while recording a memo about bar 17.
 */
// Thirty seconds. Measured on an iPad: 22 KB a second at Safari's own
// choice of bitrate, so three minutes would have been four megabytes for
// one take and six of them on a pin. A passage somebody is working on is
// seconds long, and the exchange is "play me this bit", not a performance.
const TAKE_MAX_MS = 30000;
const TAKE_BITRATE = 128000;

let micStream = null;
let recorder = null;
let recChunks = [];
let recStartedAt = 0;
let recTick = null;

/** The types a browser will actually record, best first. */
const TAKE_TYPES = [
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/webm",
  "audio/mp4",
];

function takeType() {
  if (typeof MediaRecorder !== "function") return "";
  for (const t of TAKE_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch (err) {
      // An older implementation without the check: let the recorder choose.
    }
  }
  return "";
}

/**
 * Open the microphone and keep it open.
 *
 * Returns the stream, or throws with something a person can act on. A
 * refusal and an absent microphone are different problems with different
 * fixes, and "could not record" tells somebody neither.
 */
async function warmMic() {
  if (micStream && micStream.getAudioTracks().some((t) => t.readyState === "live")) {
    return micStream;
  }
  coolMic();
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("this browser cannot record audio");
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      /**
       * All three off, because what gets recorded here is an instrument.
       *
       * They are the right settings for a voice and the wrong ones for
       * music. Noise suppression hears a quiet passage and a reverb tail as
       * noise and takes them away. Echo cancellation eats into a sustained
       * note. And automatic gain flattens the dynamics — which is the whole
       * joke, because the thing a teacher records is usually "the left hand
       * is too heavy here", and gain control removes precisely the
       * difference being demonstrated.
       */
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
  } catch (err) {
    const name = err?.name ?? "";
    if (name === "NotAllowedError") {
      throw new Error("the microphone is not allowed — turn it on for this site and try again");
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      throw new Error("no microphone was found on this device");
    }
    throw new Error(`the microphone did not open — ${name || err?.message || "no reason given"}`);
  }
  return micStream;
}

function coolMic() {
  if (!micStream) return;
  for (const track of micStream.getTracks()) {
    try {
      track.stop();
    } catch (err) {
      // Already gone.
    }
  }
  micStream = null;
}

/** `recording` is already this score's video address, hence the long name. */
const takeRunning = () => Boolean(recorder && recorder.state === "recording");

/** How long the take in progress has been running, in milliseconds. */
const takeElapsed = () => (recStartedAt ? Date.now() - recStartedAt : 0);

/**
 * Start a take. The microphone is already open by the time this is called,
 * so there is nothing to wait for between the tap and the first sample.
 */
async function startTake() {
  if (takeRunning()) return;
  const stream = await warmMic();
  const type = takeType();
  recChunks = [];
  /**
   * 128 kbps, which is a music number rather than a speech one.
   *
   * An iPad records `audio/mp4` and nothing else, and left alone Safari
   * chose about 177 kbps — 665 KB for thirty seconds, which does not fit
   * through the store's door. 32 kbps would fit four times over and sound
   * like a telephone, which is useless for the one thing this is for.
   *
   * Whether Safari honours the hint at all is not known here and has to be
   * measured on the device; `TAKE_MAX_MS` and the store's limit both leave
   * room for it being ignored.
   */
  recorder = new MediaRecorder(stream, {
    ...(type ? { mimeType: type } : {}),
    audioBitsPerSecond: TAKE_BITRATE,
  });
  recorder.addEventListener("dataavailable", (e) => {
    if (e.data && e.data.size) recChunks.push(e.data);
  });
  recStartedAt = Date.now();
  // A take that was started and forgotten is a phone recording the inside of
  // a bag until the battery goes. Three minutes is far past any memo.
  recTick = setInterval(() => {
    if (takeElapsed() > TAKE_MAX_MS) stopTake().catch(() => {});
  }, 1000);
  recorder.start();
}

/**
 * Stop it, and hand back what was recorded.
 *
 * Resolves with the blob — or null if nothing came out, which is a real
 * outcome on a device whose microphone is muted at the hardware switch and
 * must not look like success.
 */
async function stopTake() {
  if (!recorder) return null;
  const mine = recorder;
  const ran = takeElapsed();
  clearInterval(recTick);
  recTick = null;
  recStartedAt = 0;

  const done = new Promise((resolve) => {
    mine.addEventListener("stop", () => resolve(), { once: true });
  });
  try {
    if (mine.state !== "inactive") mine.stop();
  } catch (err) {
    // Already stopped; the promise above still settles below.
  }
  // Not the `pause` helper: it is declared six thousand lines below this and
  // reaching back for it is the temporal-dead-zone trap that once took the
  // whole of app.js down. Two seconds is a long time for a recorder that is
  // already stopping, and a recorder that never fires `stop` must not hang
  // the button for ever.
  await Promise.race([done, new Promise((r) => setTimeout(r, 2000))]);
  recorder = null;

  const chunks = recChunks;
  recChunks = [];
  if (!chunks.length) return null;
  const blob = new Blob(chunks, { type: chunks[0]?.type || takeType() || "audio/webm" });
  return blob.size ? { blob, ms: ran } : null;
}

function cueNear([x, y]) {
  return cues.find(
    (c) => c.p === state.page &&
      Math.abs(c.x - x) < CUE_NEAR && Math.abs((c.y - y) * inkAspect) < CUE_NEAR
  ) ?? null;
}

/**
 * A note left on a spot of the page.
 *
 * Typed or written, because in a lesson both happen: "left hand too heavy"
 * is a sentence and a fingering is a shape, and asking somebody to turn one
 * into the other is asking them not to bother.
 *
 * The writing is kept as strokes, not as a picture. Points are fractions of
 * the pad they were drawn in, exactly as the markings on the score are
 * fractions of the page, so a note written on a phone comes back the same
 * shape on an iPad. It is also a hundredth of the size of the image, which
 * matters because all of this lives in localStorage beside the pins.
 */
const MEMO_MAX_STROKES = 120;
const MEMO_PEN = "#15171c";
const MEMO_PAPER = "#ffffff";
const MEMO_WIDTH = 0.012;      // of the pad's width
const MEMO_ERASE_NEAR = 0.045;

let memoKind = "type";
let memoTool = "pen";
let memoStrokes = [];
let memoHistory = [];
let memoDrawing = null;

/** Four decimals: a tenth of a pixel on any pad anybody will ever see. */
const memoRound = (v) => Math.round(v * 10000) / 10000;

/* ======================================================================== *
 *  A pin is a conversation, not a note
 *
 *  A teacher writes on a bar. The pupil answers on the same bar a few days
 *  later, and the teacher answers that at the next lesson. What is worth
 *  keeping is not the last thing anybody said — it is the sequence, with the
 *  dates on it, because the sequence is the only record of a pupil getting
 *  better at something.
 *
 *  A pin used to hold one `memo` and one `draw`, and writing replaced them.
 *  Every answer overwrote the question.
 *
 *  So `cue.log` is the entries, oldest first, each with when and who. And
 *  `cue.memo` / `cue.draw` stay exactly where they were, mirroring the newest
 *  entry — every reader of a pin keeps working untouched, which on a feature
 *  that has already cost this app three releases is worth more than the
 *  tidiness of one source of truth. The mirror is written in one place.
 * ======================================================================== */

/**
 * The entries on a pin, oldest first, whatever shape it was saved in.
 *
 * A pin written before this existed has a memo and no log, and its entry is
 * dated 0 — which `spellDay` says as "before this was kept" rather than
 * inventing a Thursday in 1970.
 */
function logOf(cue) {
  if (Array.isArray(cue?.log) && cue.log.length) return cue.log;
  if (!memoHasAny(cue)) return [];
  return [{ at: 0, by: "", memo: cue.memo, draw: cue.draw }];
}

/** Whoever this device belongs to, as they have named themselves. */
const whoAmI = () => (remembered(MARKS_FROM) ?? "").trim();

/**
 * Keep what is written, rather than replacing what was there.
 *
 * Appends, with one exception: the same person on the same day is still
 * writing the same note. Without that, fixing a typo thirty seconds later
 * would file two entries and the record would read as a conversation with
 * yourself.
 */
function addEntry(cue, { memo, draw, at = Date.now(), by = whoAmI() }) {
  const log = [...logOf(cue)];
  const last = log[log.length - 1];
  const entry = { at, by, memo: memo || undefined, draw: draw?.length ? draw : undefined };
  const stillWriting = last && last.at > 0 && (last.by ?? "") === by && dates.sameDay(last.at, at);
  // `ed` is when this entry was last changed, which is the only way two
  // people who both amended the same note can be told apart when one of them
  // sends it to the other. Set only on an amendment: a first writing is
  // already dated by `at`.
  if (stillWriting) log[log.length - 1] = { ...entry, at: last.at, ed: at };
  else log.push(entry);
  setLog(cue, log);
  return cue;
}

/**
 * The log, and the mirror of its newest entry, written together.
 *
 * One place, because two places is where they come apart — and the day they
 * do, a pin shows one thing and its history says another.
 */
/**
 * Whether opening this pin means carrying on, or answering.
 *
 * Mine, and today: still writing it, so the card opens with the words in it.
 * Anybody else's, or any other day: this is an answer, and an answer that
 * opens with the other person's words already typed is not an answer — it is
 * a trap that overwrites the thing being replied to.
 */
function amending(cue, now = Date.now()) {
  const log = logOf(cue);
  const last = log[log.length - 1];
  if (!last) return true;
  if (!last.at) return false;
  return (last.by ?? "") === whoAmI() && dates.sameDay(last.at, now);
}

function setLog(cue, log) {
  const live = log.filter((e) => e && (String(e.memo ?? "").trim() || e.draw?.length));
  cue.log = live.length ? live : undefined;
  const newest = live[live.length - 1];
  cue.memo = newest?.memo || undefined;
  cue.draw = newest?.draw?.length ? newest.draw : undefined;
  return cue;
}

const memoHasText = (cue) => Boolean(String(cue?.memo ?? "").trim());
const memoHasDraw = (cue) => Array.isArray(cue?.draw) && cue.draw.length > 0;
const memoHasAny = (cue) => memoHasText(cue) || memoHasDraw(cue);

function memoPoint(ev) {
  const box = el.memoCanvas?.getBoundingClientRect();
  if (!box?.width || !box?.height) return [0, 0];
  return [
    memoRound((ev.clientX - box.left) / box.width),
    memoRound((ev.clientY - box.top) / box.height),
  ];
}

function memoCtx() {
  const c = el.memoCanvas;
  if (!c) return null;
  const box = c.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = Math.round(box.width * dpr);
  const h = Math.round(box.height * dpr);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c.getContext("2d");
}

function drawMemo() {
  const ctx = memoCtx();
  if (!ctx) return;
  const { width, height } = el.memoCanvas;
  paintStrokes(ctx, width, height, memoStrokes);
}

/**
 * A handwritten note, painted into whatever canvas is asked for.
 *
 * Pulled out of `drawMemo` so the reading card can show the same strokes at a
 * different size. They are stored as fractions of the pad they were drawn on,
 * so they scale on their own; what must not change is the paper.
 */
function paintStrokes(ctx, width, height, strokes) {

  /**
   * The paper is painted, not styled.
   *
   * It was a CSS background, and a phone reported the pad coming up dark
   * with the black pen invisible on it. A browser's own dark mode rewrites
   * a background colour and does not touch what a canvas has drawn, so the
   * paper went dark and the ink stayed dark — the one combination that
   * leaves nothing to see.
   *
   * Painted here, the paper and the ink are the same kind of thing. A
   * browser that recolours one recolours the other, and whatever it does
   * they keep their contrast. (Chromium's forced dark does not reproduce
   * it; this was not confirmed on the device that saw it, so it is fixed
   * in the way that cannot depend on which browser it is.)
   */
  ctx.fillStyle = MEMO_PAPER;
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const st of strokes ?? []) {
    if (!Array.isArray(st?.p) || st.p.length < 2) continue;
    ctx.strokeStyle = st.c || MEMO_PEN;
    ctx.lineWidth = Math.max(1, (st.w || MEMO_WIDTH) * width);
    ctx.beginPath();
    ctx.moveTo(st.p[0] * width, st.p[1] * height);
    for (let i = 2; i + 1 < st.p.length; i += 2) {
      ctx.lineTo(st.p[i] * width, st.p[i + 1] * height);
    }
    // A single tap is a dot, not nothing: a full stop on a note is a mark
    // somebody meant to make.
    if (st.p.length === 2) ctx.lineTo(st.p[0] * width + 0.01, st.p[1] * height);
    ctx.stroke();
  }
}

function pushMemoHistory() {
  memoHistory.push(memoStrokes.map((st) => ({ ...st, p: [...st.p] })));
  if (memoHistory.length > 40) memoHistory.shift();
}

function memoEraseAt([x, y]) {
  const before = memoStrokes.length;
  memoStrokes = memoStrokes.filter((st) => {
    for (let i = 0; i + 1 < st.p.length; i += 2) {
      if (Math.abs(st.p[i] - x) < MEMO_ERASE_NEAR &&
          Math.abs(st.p[i + 1] - y) < MEMO_ERASE_NEAR) return false;
    }
    return true;
  });
  return memoStrokes.length !== before;
}

function showMemoTool() {
  for (const [id, tool] of [["memoPen", "pen"], ["memoErase", "erase"]]) {
    if (!el[id]) continue;
    el[id].classList.toggle("is-on", memoTool === tool);
    el[id].setAttribute("aria-pressed", String(memoTool === tool));
  }
}

/**
 * What this card is, said in its own line.
 *
 * It read "A note here" while somebody was recording into it, which is the
 * small kind of wrong that makes a screen feel like it is not listening.
 */
function showCardWhat() {
  if (!el.linkWhat) return;
  const had = Boolean(cueEditing?.existing);
  el.linkWhat.textContent = memoKind === "rec"
    ? (takeList.length ? "Recorded here" : "Record this passage")
    : had ? "The note pinned here" : "A note here";
}

function showMemoKind() {
  const drawing = memoKind === "draw";
  const taping = memoKind === "rec";
  const linking = memoKind === "link";
  if (el.memoText) el.memoText.hidden = drawing || taping || linking;
  if (el.memoPad) el.memoPad.hidden = !drawing;
  if (el.takeBox) el.takeBox.hidden = !taping;
  // The fourth panel, shown the way the other three are. It used to be
  // behind a line of small text, which made three of these a choice and the
  // fourth a secret.
  linkBitsOpen = linking;
  showLinkBits();
  // Pin saves a note or an address. The first take has already made the
  // pin, so on this tab there is nothing left for it to do and a button
  // that does nothing is worse than no button.
  if (el.linkSave) el.linkSave.hidden = taping;
  if (el.linkCancel) el.linkCancel.textContent = taping ? "Done" : "Cancel";
  showCardWhat();
  // The microphone follows the tab it belongs to, so a card opened to type
  // a sentence never asks for it at all.
  micForCard(taping);
  if (!taping) stopTakePlayer();
  for (const [id, kind] of [["memoTabType", "type"], ["memoTabDraw", "draw"],
                            ["memoTabRec", "rec"], ["memoTabLink", "link"]]) {
    if (!el[id]) continue;
    el[id].classList.toggle("is-on", memoKind === kind);
    el[id].setAttribute("aria-pressed", String(memoKind === kind));
  }
  if (drawing) {
    // Measured now rather than at load: the pad has no size until it is
    // shown, and a canvas sized at zero draws nothing for ever after.
    requestAnimationFrame(drawMemo);
  }
}

function sayMemo(message, kind = "") {
  if (!el.memoNote) return;
  el.memoNote.hidden = !message;
  el.memoNote.textContent = message;
  el.memoNote.classList.toggle("is-problem", kind === "problem");
}

/**
 * The takes on this pin, and which of them is the one.
 *
 * `takeShown` is what is being listened to; it starts as the chosen take,
 * which is the starred one if there is one and otherwise the newest. That
 * is also what the pin itself plays, so starring is the whole of "this is
 * the one I meant".
 */
let takeList = [];
let takeShown = null;
let takeClock = null;

const chosenTake = (all) => all.find((t) => t.star) ?? all[all.length - 1] ?? null;

const takeLength = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function stopTakePlayer() {
  if (!el.takePlayer) return;
  try {
    el.takePlayer.pause();
  } catch (err) {
    // Nothing was playing.
  }
  if (el.takePlayer.src) {
    URL.revokeObjectURL(el.takePlayer.src);
    el.takePlayer.removeAttribute("src");
  }
}

/**
 * Play one take.
 *
 * The object URL is revoked the moment anything else plays. A card opened
 * and closed twenty times while somebody gets a passage right would
 * otherwise leak twenty recordings' worth of memory, and these are
 * megabytes rather than kilobytes.
 */
function playTake(take) {
  if (!el.takePlayer || !take?.blob) return;
  stopTakePlayer();
  el.takePlayer.src = URL.createObjectURL(take.blob);
  el.takePlayer.play().catch(() => {
    // Refused, or the card closed under it. The chip is still there to tap.
  });
}

function showTakes() {
  if (!el.takeStrip) return;
  el.takeStrip.hidden = takeList.length === 0;
  el.takeStrip.replaceChildren(...takeList.map((take, i) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "take-chip";
    chip.classList.toggle("is-on", take.id === takeShown?.id);
    chip.classList.toggle("is-kept", Boolean(take.star));
    // A take whose sound has not arrived. The reference travelled in the
    // markings and the audio travels as its own file, so there is a moment —
    // or a share sheet that refused the megabytes — where this is all there
    // is. Saying "no sound yet" is the difference between a recording that
    // is on its way and one the sender only thinks they sent.
    const silent = !take.blob;
    chip.classList.toggle("is-silent", silent);
    const who = (take.by ?? "").trim();
    chip.textContent = `${take.star ? "\u2605 " : ""}${takeLength(take.ms ?? 0)}` +
      (silent ? " \u00b7 no sound yet" : "");
    chip.setAttribute("aria-label",
      `Take ${i + 1} of ${takeList.length}, ${takeLength(take.ms ?? 0)}` +
      `${who ? `, from ${who}` : ""}${take.star ? ", kept" : ""}` +
      `${silent ? ", sound not arrived" : ""}`);
    chip.addEventListener("click", () => {
      takeShown = take;
      showTakes();
      if (silent) {
        sayMemo(`${who || "Somebody"} sent this recording, but the sound has not ` +
          "arrived. Ask them to send the file on its own.", "problem");
        return;
      }
      playTake(take);
    });
    return chip;
  }));
  if (el.takeKeepRow) el.takeKeepRow.hidden = !takeShown;
  showCardWhat();
  if (el.takeKeep) el.takeKeep.textContent = takeShown?.star ? "Keep another instead" : "Keep this one";
}

function showTakeButton() {
  if (!el.takeBtn) return;
  const on = takeRunning();
  el.takeBtn.classList.toggle("is-recording", on);
  el.takeBtn.setAttribute("aria-pressed", String(on));
  if (!el.takeBtnLabel) return;
  // "Again", not "Record", once there is something to be again. The word is
  // the feature: it says that pressing it costs nothing and asks nothing,
  // which is what makes a sixth attempt as cheap as the first.
  el.takeBtnLabel.textContent = on
    ? `Stop  ${takeLength(takeElapsed())}`
    : takeList.length ? "Again" : "Record";
}

async function loadTakes(pinId) {
  takeList = pinId && state.scoreId ? await takesFor(state.scoreId, pinId) : [];
  takeShown = chosenTake(takeList);
  showTakes();
  showTakeButton();
}

/**
 * The microphone, open for as long as the Record tab is.
 *
 * Asking for it per take costs a few hundred milliseconds and a flickering
 * permission dot, and "again" has to be instant or it is not one tap, it is
 * one tap and a wait. Measured: a second take starts 1ms after the first
 * one ends when the stream is held.
 *
 * And the camera goes down while it is open. A camera and a microphone at
 * once is the most fragile thing a phone does, and an iPad was asked
 * directly — mic-check.html — before any of this was built. Nobody turns
 * pages hands-free while recording bar seventeen anyway.
 */
function micForCard(want) {
  if (!want) {
    if (!takeRunning()) coolMic();
    return;
  }
  if (gestureWanted && (gestureTimer || starting)) letGoOfCamera("recording a take");
  warmMic().catch((err) => sayMemo(err.message, "problem"));
}

let linkBitsOpen = false;
// A recording handed in from another app and not yet put anywhere: `{ url,
// second }` while the card is open with it, null otherwise.
let linkOffer = null;

/**
 * @param at    where on the page, as fractions.
 * @param offer a recording handed in from outside — `{ url, second }` — which
 *              opens the link half already filled in. Everything else about
 *              the card is the same; this only saves the typing.
 */
function openLinkCard(at, offer) {
  const existing = cueNear(at);
  // A pin needs an identity before anything is filed under it. The cue is
  // not pushed into `cues` until it carries something, so tapping the page
  // and changing your mind leaves nothing behind.
  cueEditing = { at, existing, id: existing?.id ?? newPinId() };

  // Only what this person is still writing. Somebody else's note, or an
  // older one of mine, is the thing being answered rather than the draft.
  const carryOn = amending(existing);
  memoStrokes = ((carryOn && existing?.draw) || []).map((st) => ({ ...st, p: [...st.p] }));
  memoHistory = [];
  memoTool = "pen";
  // Whichever one this note is already written in. A note somebody drew
  // must not open on an empty keyboard, and vice versa.
  // Whichever one this note is already in. A note somebody drew must not
  // open on an empty keyboard, and a pin that is nothing but recordings
  // must not open on an empty pad.
  // Before the tab is chosen, because the tab is chosen partly by it: a
  // recording handed in from outside opens the card on Link, and reading
  // last card's value here opened it on Type with the address below.
  linkOffer = offer ?? null;
  // Whichever one this pin is already in, so it opens on what is there.
  memoKind = memoStrokes.length && !(carryOn && memoHasText(existing))
    ? "draw"
    : (!memoHasAny(existing) && (existing?.takes ?? 0) > 0) ? "rec"
    : (!memoHasAny(existing) && (playable(existing?.url) || linkOffer)) ? "link"
    : "type";
  if (el.memoText) el.memoText.value = (carryOn && existing?.memo) || "";
  showMemoTool();
  sayMemo("");
  takeList = [];
  takeShown = null;
  showTakes();
  // After the tab is chosen, because choosing it is what opens the
  // microphone — and before the takes arrive, so the strip fills in rather
  // than appearing from nowhere.
  showMemoKind();
  loadTakes(cueEditing.id).catch(() => {});

  el.linkUrl.value = linkOffer?.url ?? recording ?? "";
  const was = linkOffer ? linkOffer.second : existing ? startOf(existing.url) : null;
  el.linkAt.value = was === null || was === undefined ? "" : clock(was);
  el.linkRemove.hidden = !existing;
  showCardWhat();
  // Named by what it does. "Open the recording, to find the moment" describes
  // the app's own plumbing; "Play from 1:12" is the thing somebody came to the
  // card for, and this is the one control on it that leaves for the recording.
  if (el.linkFind) {
    const at = existing ? startOf(existing.url) : null;
    el.linkFind.textContent = at === null
      ? "Play the recording"
      : `Play from ${clock(at)}`;
  }
  showLinkNote(recording);
  showLinkBits();
  el.linkCard.hidden = false;
  if (memoKind === "type" && el.memoText) el.memoText.focus();
}

/**
 * The link half, folded away.
 *
 * Pinning a moment of a recording is still the right thing for "listen to
 * this bit". It is under a line of small text because the common case at a
 * music stand is a teacher's own words, and a card that asks for a URL
 * first says the opposite about what this is for.
 */
function showLinkBits() {
  const show = linkBitsOpen;
  if (el.linkBits) el.linkBits.hidden = !show;
  // Hidden on a score that already has a recording — "Change the recording"
  // is the way to a different one — unless something was just handed in, in
  // which case the whole point is to see what arrived.
  if (el.linkUrl) el.linkUrl.hidden = !show || (Boolean(recording) && !linkOffer);
  showPaste();
  if (el.linkAt) el.linkAt.hidden = !show;
  if (el.linkSwap) el.linkSwap.hidden = !show || !recording;
  // Only when there is a recording to open.
  if (el.linkFind) el.linkFind.hidden = !show || !recording;
  if (el.linkNote) el.linkNote.hidden = !show || !el.linkNote.textContent;
  // And the search comes over while the link half is open, because an empty
  // "Paste the link to the recording" is the one place somebody needs it most.
  // It goes back to Setup when the card closes.
  findGoesIn(show ? el.findSlot : null);
  if (show) showFind(true);
}

/**
 * The second a stored link starts at, so editing a pin shows its time.
 *
 * Read as a URL means it, not as a person would: "t=107" in an address is a
 * hundred and seven seconds, where 107 typed into the box is 1:07. Reading
 * one with the other's rule moved every pin by forty seconds the moment it
 * was opened to be looked at.
 */
function startOf(url) {
  try {
    const t = new URL(url).searchParams.get("t");
    if (t === null) return null;
    if (/^\d+$/.test(t)) return Number(t);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
    if (!m || !(m[1] || m[2] || m[3])) return null;
    return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  } catch {
    return null;
  }
}

/** The song, as well as the file can say it. */
function songName() {
  return fromFileName(state.name);
}

function closeLinkCard() {
  // Stop a take that is still running rather than leaving the microphone on
  // behind a closed card. Its bytes are kept: somebody who taps Cancel part
  // way through has still played the passage.
  if (takeRunning()) {
    keepTake().catch(() => {});
  } else {
    coolMic();
  }
  clearInterval(takeClock);
  takeClock = null;
  stopTakePlayer();
  takeList = [];
  takeShown = null;
  if (el.takeStrip) el.takeStrip.replaceChildren();
  if (el.linkSave) el.linkSave.hidden = false;
  if (el.linkCancel) el.linkCancel.textContent = "Cancel";
  // Back to Setup, so the next person to open the panel finds it there.
  findGoesIn(null);
  linkOffer = null;
  // Cancelled rather than pinned: the parcel is still waiting, so the sheet
  // that says so comes back.
  showAim();
  cueEditing = null;
  memoStrokes = [];
  memoHistory = [];
  memoDrawing = null;
  sayMemo("");
  el.linkCard.hidden = true;
}

const BPM_OF = (id) => `autopage-bpm:${id}`;
const BEATS_OF = (id) => `autopage-beats:${id}`;
// The plan belongs to the song: four bars at 60 is a particular passage of a
// particular piece, and carrying it to the next score would be nonsense.
const LOOP_OF = (id) => `autopage-loop:${id}`;
/**
 * And the sessions belong to the song too.
 *
 * This is the one thing in the app that is worth more the longer it is kept.
 * A plan can be set again in ten seconds; a year of "which passages you
 * worked on, how many times, and what tempo you got them to" cannot be got
 * back, and it is the only record of having got better at something.
 *
 * Newest first, and capped: a practice log is read from the end, and an
 * unbounded list in localStorage is a quota failure waiting for the one
 * person who practises every day — which is exactly the person this is for.
 */
const SESSIONS_OF = (id) => `autopage-practice:${id}`;
const SESSIONS_KEEP = 200;
const DEFAULT_BPM = 120;
const DEFAULT_BEATS = 4;

// Whether the click has been started on this score. The transport in the
// corner only exists once there is something to stop: before that it would be
// a second start button, four pixels from the first.
let tempoArmed = false;

/**
 * The stop button in the corner.
 *
 * A click coming out of a panel that is shut needs a way to be stopped that
 * is not three taps away — and once stopped it becomes a play button, because
 * the next run-through is the next thing that happens in a rehearsal. It
 * stays out of the way while the tempo menu itself is open, which has the
 * same two buttons in it, spelled out.
 */
function showTransport() {
  if (!el.tempoStop) return;
  el.tempoStop.hidden = !(tempoArmed && openMenu !== "tempo");
  el.tempoStop.classList.toggle("is-stopped", !metronome.ticking());
  el.tempoStop.setAttribute(
    "aria-label", metronome.ticking() ? "Stop the click" : "Start the click");
}

function showTempo() {
  if (metronome.ticking()) tempoArmed = true;
  if (el.bpmNow) el.bpmNow.textContent = String(metronome.tempo());
  if (el.beatsNow) el.beatsNow.textContent = String(metronome.bar());
  if (el.tempoPlay) el.tempoPlay.textContent = metronome.ticking() ? "Stop" : "Start";
  // Lit while it is ticking, because the menu it lives in is shut most of the
  // time and a click with no visible source is a mystery.
  if (el.tempoTab) el.tempoTab.setAttribute("aria-pressed", String(metronome.ticking()));
  // The click going off ends the loop, whoever turned it off.
  //
  // Stop on the transport above, or the floating stop button, used to silence
  // the click and leave the loop "running" — counting nothing, because no
  // beats were arriving, with the panel still offering to stop it and the
  // session never written down. One state, reachable by the most obvious
  // button on the panel, that nothing could get out of. This is the single
  // place every transport change passes through, which is why the check is
  // here rather than on each button.
  if (!metronome.ticking() && practice.status().running) stopLoop();
  showTransport();
}

function setTempo(n) {
  metronome.setTempo(n);
  if (state.scoreId) remember(BPM_OF(state.scoreId), String(metronome.tempo()));
}

function setBar(n) {
  metronome.setBar(n);
  if (state.scoreId) remember(BEATS_OF(state.scoreId), String(metronome.bar()));
}

// ============================================================
// The practice loop
//
// practice.js does the arithmetic and knows nothing about the page, the panel
// or the score. This is the part that does: it shows the plan, keeps it with
// the song, puts the view back at the top of each go, and writes the session
// down when it ends.
// ============================================================

/** The page the loop began on, so each go can start where the passage does. */
let loopPage = 0;

function loopPlan() {
  if (!state.scoreId) return;
  remember(LOOP_OF(state.scoreId), JSON.stringify(practice.current()));
}

function readSessions(id) {
  try {
    const got = JSON.parse(remembered(SESSIONS_OF(id)) ?? "[]");
    return Array.isArray(got) ? got : [];
  } catch {
    return [];
  }
}

function writeSession(session) {
  if (!session || !state.scoreId) return;
  const all = [session, ...readSessions(state.scoreId)].slice(0, SESSIONS_KEEP);
  remember(SESSIONS_OF(state.scoreId), JSON.stringify(all));
}

/**
 * The plan, in the panel. Separate from the running readout below, because
 * one of them changes four times a minute and the other does not.
 */
function showLoop() {
  const plan = practice.current();
  const st = practice.status();
  if (el.loopFromNow) el.loopFromNow.textContent = String(plan.fromBpm);
  if (el.loopToNow) el.loopToNow.textContent = String(plan.toBpm);
  if (el.loopRepsNow) el.loopRepsNow.textContent = String(plan.repsPerStep);
  if (el.loopRepeatNow) el.loopRepeatNow.textContent = String(plan.repeats);
  if (el.loopPlay) {
    el.loopPlay.textContent = st.running ? "Stop the loop" : "Start the loop";
    el.loopPlay.classList.toggle("btn-primary", !st.running);
    el.loopPlay.classList.toggle("btn-secondary", st.running);
  }

  if (el.loopLive) {
    el.loopLive.hidden = !st.running;
    if (st.running) {
      const barNow = Math.floor(st.beats / Math.max(1, metronome.bar())) + 1;
      // Which go, what tempo, and how far through the passage — in that
      // order, because that is the order somebody glances for them.
      const round = plan.repeats > 1 ? `Loop ${st.rounds + 1}/${plan.repeats}  ·  ` : "";
      el.loopLive.textContent =
        `${round}Go ${st.reps + 1}  ·  ${st.bpm} BPM  ·  bar ${Math.min(barNow, plan.bars)}/${plan.bars}`;
    }
  }

}

/**
 * The per-passage history used to be shown under the button, and is not any
 * more: "passage필요없음 start the loop버튼 밑에는 아무말도 쓰지마".
 *
 * The sessions themselves are still written. A plan can be set again in ten
 * seconds; what tempo a passage was got to over a year cannot be got back,
 * and nothing about taking the display away is a reason to stop keeping it.
 * `loopSessions` on the debug surface still reads them.
 */

function startLoop() {
  /**
   * The order matters, and it caught me out at once.
   *
   * `showTempo` now ends a loop whose click has stopped, which is right — but
   * it runs on every transport change, including the `setTempo` below. Set
   * the tempo after marking the loop running and before starting the click,
   * and the guard sees "running, not ticking" and kills the loop in the same
   * tick it began. The panel read "Go 1" for ever and no session was ever
   * written; a screenshot found it, the arithmetic tests could not.
   *
   * So: the tempo first, while no loop is running and the guard cannot fire,
   * then begin, then the click — which also means the very first beat is at
   * the plan's starting tempo rather than at whatever the last song left.
   */
  setTempo(practice.current().fromBpm);
  practice.begin();
  loopPage = state.page;
  // Inside the tap, because this is what opens the audio device.
  if (!metronome.ticking()) metronome.start();
  showLoop();
}

function stopLoop() {
  // The click is stopped first: whatever happens to the record, the sound
  // stopping is what the person who pressed the button asked for.
  metronome.stop();
  writeSession(practice.end());
  showLoop();
}

function toggleLoop() {
  practice.status().running ? stopLoop() : startLoop();
}

/**
 * Each beat of the click, counted.
 *
 * The tempo comes back from practice.js rather than being read off it, and it
 * is put through `setTempo` so a ramp's steps are kept with the song like any
 * other tempo change — stopping halfway through a session and coming back
 * later should not start again from the bottom.
 */
metronome.onEachBeat(() => {
  const st = practice.status();
  if (!st.running) return;
  const was = st.bpm;
  const now = practice.beat(metronome.bar());
  if (now !== was) setTempo(now);
  // The ramp finished and practice.js has switched itself off.
  if (!practice.status().running) return stopLoop();
  // Redrawn here rather than only from practice.js's own change callback,
  // which fires once a go. "bar 2 of 4" is the part of the readout somebody
  // glances at mid-passage, and once a go it was simply wrong — it showed
  // bar 1 for the whole of every repeat.
  showLoop();
});

// Back to where the passage starts. A loop over a page break otherwise leaves
// the player on the wrong page after every go, which is the chore this is
// supposed to be removing rather than adding.
practice.watchReps(() => {
  if (state.page !== loopPage) turnTo(loopPage);
});

practice.watch(() => showLoop());
let transposeBy = 0;
let chordsByPage = new Map();
let keyChord = null;
const pending = new Map();
let showToken = 0; // guards against a slow render landing after a newer turn

// ============================================================
// The margin
//
// A page is printed with white round it, and a phone is a great deal taller
// than a page is: fitting the paper to the glass spends a quarter of the
// screen on the paper's own border and then letterboxes what is left. The
// margin is the one part of the page nobody reads.
//
// So the ink is measured once, when the score is opened, and the page is
// scaled to *that* instead. The paper still exists — it is drawn in full and
// the marks are still fractions of the whole page, so nothing an old
// annotation refers to has moved — it is just that the border hangs off the
// edges of the window instead of sitting inside it.
// ============================================================

/** Below a thumbnail's worth of pixels the measurement stops being reliable. */
const TRIM_SCAN_W = 120;
/** Anything paler than this is paper, not ink. Scans are rarely pure white. */
const TRIM_WHITE = 245;
/** A sliver left on, so the music never touches the edge of the glass. */
const TRIM_PAD = 0.012;
/** Less than this is not worth having rendered the page twice for. */
const TRIM_MIN = 0.02;
/** A score is a few pages. Past this it is a book, and the open stalls. */
const TRIM_MAX_PAGES = 40;

let pageTrim = null;

/** Where the ink is on one page, as insets from each edge (0..1). */
async function inkBox(page) {
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: TRIM_SCAN_W / base.width });
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(vp.width));
  c.height = Math.max(1, Math.round(vp.height));
  const g = c.getContext("2d", { alpha: false, willReadFrequently: true });
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;

  const d = g.getImageData(0, 0, c.width, c.height).data;
  let minX = c.width, maxX = -1, minY = c.height, maxY = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i] < TRIM_WHITE || d[i + 1] < TRIM_WHITE || d[i + 2] < TRIM_WHITE) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null; // a blank page says nothing about the margins
  return {
    l: minX / c.width,
    t: minY / c.height,
    r: 1 - (maxX + 1) / c.width,
    b: 1 - (maxY + 1) / c.height,
  };
}

const tighter = (a, b) => !a ? b : !b ? a : {
  l: Math.min(a.l, b.l), t: Math.min(a.t, b.t),
  r: Math.min(a.r, b.r), b: Math.min(a.b, b.b),
};

/**
 * One margin for the whole score, not one per page.
 *
 * Per page would mean the music changing size on every turn, which is a worse
 * thing to do to a player than a wide margin. So it is the smallest margin any
 * page has: whatever reaches furthest out on any page decides the box, and no
 * page is ever cropped.
 */
async function measureTrim(doc) {
  if (doc.numPages > TRIM_MAX_PAGES) return null;
  let box = null;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    let one = null;
    try {
      one = await inkBox(page);
    } catch {}
    page.cleanup();
    box = tighter(box, one);
  }
  return box;
}

/** The printed ink, plus anything written on it, plus a sliver. */
function trimFor(box) {
  if (!box) return null;

  // Handwriting is part of the page too. Somebody who wrote "2x" out in the
  // margin last Sunday is not going to be told it was never there.
  for (const strokes of marks.values()) {
    for (const stroke of strokes) {
      for (let i = 0; i + 1 < stroke.p.length; i += 2) {
        const [x, y] = [stroke.p[i], stroke.p[i + 1]];
        box = tighter(box, { l: x, t: y, r: 1 - x, b: 1 - y });
      }
    }
  }

  const t = {
    l: Math.max(0, box.l - TRIM_PAD),
    t: Math.max(0, box.t - TRIM_PAD),
    r: Math.max(0, box.r - TRIM_PAD),
    b: Math.max(0, box.b - TRIM_PAD),
  };
  // A measurement this aggressive is a measurement that went wrong.
  if (t.l + t.r > 0.5 || t.t + t.b > 0.5) return null;
  if (Math.max(t.l, t.t, t.r, t.b) < TRIM_MIN) return null;
  return t;
}

/** How much of the page is left once the margin is off: {w, h} as fractions. */
function kept() {
  if (!pageTrim) return { w: 1, h: 1 };
  return { w: 1 - pageTrim.l - pageTrim.r, h: 1 - pageTrim.t - pageTrim.b };
}

/**
 * The room there is for a page: the score area less its padding.
 *
 * Not the bounding box. The padding is the status bar's — on a home-screen
 * app the page is drawn underneath it — and a page fitted to the box rather
 * than to the room inside it is a page with the clock on its top stave.
 */
function scoreBox() {
  const cs = getComputedStyle(el.score);
  return {
    width: el.score.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    height: el.score.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom),
  };
}

function layoutKey() {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const r = scoreBox();
  const k = kept();
  return `${Math.round(r.width)}x${Math.round(r.height)}@${dpr}+${k.w.toFixed(3)}x${k.h.toFixed(3)}`;
}

function fitScale(baseViewport) {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const r = scoreBox();
  const k = kept();
  // The window is fitted to the ink, not to the paper. The paper then comes
  // out larger than the window, which is the whole point, and the clip hides
  // the overhang.
  const scale = Math.min(
    r.width / (baseViewport.width * k.w),
    r.height / (baseViewport.height * k.h),
  );
  return { scale: scale * dpr, dpr };
}

/** The window onto the page, and where the page sits behind it. */
function sizeClip(entry) {
  if (!el.pageClip) return;
  const k = kept();
  el.pageClip.style.width = `${entry.cssW * k.w}px`;
  el.pageClip.style.height = `${entry.cssH * k.h}px`;
  el.pageStack.style.marginLeft = `${-entry.cssW * (pageTrim?.l ?? 0)}px`;
  el.pageStack.style.marginTop = `${-entry.cssH * (pageTrim?.t ?? 0)}px`;
}

/**
 * Reading the stave needs three pixels to the point, and a phone does not.
 *
 * Two is enough to find the lines and not enough to keep a beam's edge
 * through the rubbing out; past three it is slower for nothing a reader can
 * see. A page fitted to a phone is drawn at about one and a half, so the
 * move is done on a copy drawn at three and the result is scaled down to
 * what the screen wanted. It costs one more canvas for as long as the page
 * takes to draw, and it means the notes land in the same places on a phone
 * as on a tablet.
 */
const READ_SCALE = 3;

/** staff-shift.js, which is only loaded by a page that is actually moving. */
let staffShift = null;
/** The last page the stave reader threw on, for the diagnostics. */
let staffTrouble = null;
/** What the last move managed, so the screen can say it rather than guess. */
let lastMove = { notes: 0, chords: 0, left: 0, key: null };

// ============================================================
// Reading a photograph with a model
//
// Volti's own reading finds about a third of the notes on a photograph of
// a piano score, and a third of the notes is not a transposition. The
// model finds nearly all of them, and all of the clefs, which is the
// other thing this cannot do. What it costs is seventy-odd megabytes the
// first time and a wait while the page is read, so it is asked for once
// and then never again, and the wait is shown.
// ============================================================

/** Whether the player has agreed to fetch the model, once and for good. */
const MODEL_SAID = "autopage-model";
/** And which scores they have said "not now" to. */
const MODEL_NOT = (id) => `autopage-model-not:${id}`;
/** What the model made of each page, in points, so a key change is free. */
const modelRead = new Map();
/** Which pages the file itself says are a picture of a page. */
const photographed = new Map();

/**
 * And the other way of reading one: as music rather than as marks.
 *
 * `score-read.js` says where the notes are and `staff-shift.js` slides
 * them, which gives back the player's own photograph with its notes in
 * another key — and every week a new way for that to go wrong, because
 * what is being moved is pixels. This reads the page instead: what it
 * holds is a score, and a score set again by an engraver has nothing
 * left to smudge.
 *
 * Kept per page and not per key. The reading is of the page as printed;
 * which key it comes out in is the engraver's business, and changing
 * key once a page has been read costs a third of a second rather than
 * the minute the reading took.
 */
const musicRead = new Map();
/** Whether the player is looking at the reading or at their photograph. */
let asMusic = false;
/** Why the page could not be read, if it could not. */
let musicWhy = null;
/** True while a score is being read, which holds the page still. */
let readingNow = false;
/** Pages that could not be read, named so the panel can say which. */
let musicMissed = [];
/** How long the last reading took, so that somebody can be told. */
let musicMs = 0;

let engraveMod = null;
const loadEngrave = () => (engraveMod ??= import("./score-engrave.js"));

/** A key's name, as a count of sharps — or of flats, counted backwards. */
const fifthsOf = (name, keyOfSignature) => {
  if (!name) return null;
  for (let i = 0; i <= 7; i++) {
    if (keyOfSignature({ kind: "sharp", count: i }) === name) return i;
    if (i && keyOfSignature({ kind: "flat", count: i }) === name) return -i;
  }
  return null;
};

/**
 * The page, read as music.
 *
 * Read from the page as printed, at the size the reader reads at — the
 * same size a move renders at, and for the same reason: a phone shows a
 * page at five pixels to the stave space and nothing can be found in
 * that.
 */
/**
 * The photographed page above its first stave, trimmed to what is on it.
 *
 * Returns null when there is nothing up there worth keeping — a page
 * that starts with music, or one whose margin is blank.
 */
async function headOf(canvas, im, first, scale, chordTop = null) {
  // A stave is given in the page's own units, not the canvas's pixels —
  // `stripOf` multiplies by the scale for the same reason. Reading the
  // numbers raw cut a band a third of the way up the title and called it
  // the title, so the page came back wearing the bottom of its own name.
  const sp = (first.space || 10) * scale;
  const staveTop = first.top * scale;
  const cut = Math.max(0, Math.round(staveTop - sp * 1.6));
  if (cut < sp * 2) return null;
  /**
   * Where the ink starts and stops, so the margin is not carried along.
   *
   * Against the paper's own brightness, not a fixed shade. A title is set
   * in a face with thin strokes in it — the upstroke of a T, the loop of
   * a B — and on a page laid out at five pixels to the stave space those
   * strokes land on one pixel and come back grey. Told that ink is
   * anything under 150, this found the middle band of the title where the
   * letters are solid and called everything above it paper, so the page
   * came back with the tops of its own title sliced off.
   *
   * Every pixel is looked at rather than every other one, for the same
   * reason: a row that has four grey pixels in it has two when you skip
   * half of them, and the rule cannot tell two from none.
   */
  const { data } = im;
  const w = canvas.width;
  // Looked at down to the stave itself, not only to where the band is
  // meant to stop. A row of chord symbols sits a stave space above the
  // music and straddles that line, and a band that stops dead on the
  // line takes the top half of every letter in it and leaves the rest.
  /**
   * And the row of chord names is not part of the title.
   *
   * It used to be, deliberately: a row of symbols sits a stave space
   * above the music and straddles the line the band stops at, and a band
   * that stops dead on that line takes the top half of every letter in
   * it and leaves the rest. Keeping the row whole was the neat answer
   * while the names could not be read.
   *
   * They can now. They are read off the page and set again over the same
   * measures, in whatever key the player asked for — so keeping the
   * photograph of them puts the printed names above the set ones, and a
   * page of music in B flat wears a row of names in A across the top of
   * it. One of the two is wrong and nothing on the page says which.
   *
   * So where a row was read, the band stops above it, and the names on
   * the page are the set ones alone. Where none was, nothing changes.
   */
  const below = Math.max(0, Math.round(staveTop - sp * 0.35));
  const lim = chordTop != null
    ? Math.min(below, Math.max(0, Math.round(chordTop * scale - sp * 0.4)))
    : below;
  let paper = 0;
  for (let y = 0; y < lim; y++) {
    for (let x = 0; x < w; x += 8) {
      const v = data[(y * w + x) * 4];
      if (v > paper) paper = v;
    }
  }
  const dim = Math.max(60, paper - 45);
  let top = -1;
  let bottom = -1;
  let begun = -1;
  for (let y = 0; y <= lim; y++) {
    let dark = 0;
    if (y < lim) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4] < dim) dark++;
    if (dark >= 3) {
      if (begun < 0) begun = y;
      if (top < 0) top = y;
    } else if (begun >= 0) {
      // A block of ink that began above the line belongs to the title
      // block and is kept whole, however far past the line it runs. One
      // that began below it is the music's own — high notes, ledger
      // lines — and is left where it is, to be set again rather than
      // photographed and set both.
      if (begun < cut) bottom = y - 1;
      begun = -1;
    }
  }
  // And if stopping above the names leaves nothing, the names were not
  // where this thought they were, and the old band is used instead.
  if ((top < 0 || bottom - top < sp) && lim < below) {
    return headOf(canvas, im, first, scale, null);
  }
  if (top < 0 || bottom - top < sp) return null;
  // And a good deal of air above what was found, because being a little
  // generous costs a strip of paper and being mean costs the title.
  const a = Math.max(0, top - Math.round(sp * 2.5));
  const b = Math.min(lim, bottom + Math.round(sp * 0.6));
  try {
    const bitmap = await createImageBitmap(canvas, 0, a, w, b - a,
      { resizeWidth: Math.min(w, 2000), resizeQuality: "high" });
    // How tall the strip is against the width of the page it was cut
    // from, measured here rather than read off the bitmap afterwards.
    // Asking a bitmap its shape after asking for it to be resized is
    // asking two browsers the same question and hoping: the first
    // attempt scaled the title up until it ran off both edges of the
    // screen and lost the tops of its letters.
    // The band it was cut from, so a test can see that it was measured in
    // the canvas's own pixels: the gap between where the cut stops and
    // where the first stave starts is a stave space or two, and nothing
    // like the twenty it was when the two were counted in different units.
    return { bitmap, tall: (b - a) / w, band: { a, b, cut, lim, staveTop, sp } };
  } catch {
    return null;
  }
}

async function readAsMusic(n, say) {
  const had = musicRead.get(n);
  if (had) return had;
  const page = await state.doc.getPage(n);
  const { scale } = fitScale(page.getViewport({ scale: 1 }));
  const big = Math.max(scale, READ_SCALE);
  const wide = page.getViewport({ scale: big });
  const work = document.createElement("canvas");
  work.width = Math.max(1, Math.floor(wide.width));
  work.height = Math.max(1, Math.floor(wide.height));
  const wctx = work.getContext("2d", { alpha: false, willReadFrequently: true });
  wctx.fillStyle = "#fff";
  wctx.fillRect(0, 0, work.width, work.height);
  await page.render({ canvasContext: wctx, viewport: wide }).promise;
  const got = await readCanvasAsMusic(work, big, say, await keyVoltiRead(n), n);
  musicRead.set(n, got);
  return got;
}

/**
 * A page of music, read off a canvas, whatever drew it.
 *
 * `big` is how many canvas pixels there are to a page unit, which is what
 * tells a stave from a bar line: the same number the renderer was given,
 * or for a photograph the width of the picture over the width of the page
 * it is about to become.
 */
async function readCanvasAsMusic(work, big, say, named = null, n = 0) {
  const wctx = work.getContext("2d", { alpha: false, willReadFrequently: true });
  try {
    const { flattenPage, cleanScanFor, keyOfSignature } = await loadStaffShift();
    flattenPage(wctx, big);
    const im = wctx.getImageData(0, 0, work.width, work.height);
    const scan = cleanScanFor(im.data, work.width, work.height, big);
    if (!scan?.staves?.length) throw new Error("no staves could be found on the page");
    const se = await loadEngrave();
    // What the card says while it runs. A system is two or three hundred
    // symbols read one after another, so it counts them out loud: a bar
    // that only moves four times in four minutes is a bar nobody can tell
    // from a stuck one, and the first thing it got told was "안 움직여".
    // Two hundred and sixty is a long system, used for the bar alone.
    const { said, systems } = await se.readPage(work, scan.staves, big, say,
      (which, all, step, got, what) => say?.(
        what === "looking"
          ? `system ${which} of ${all} — looking at it`
          : `system ${which} of ${all} — ${got} symbol${got === 1 ? "" : "s"}`,
        (which - 1 + Math.min(0.99, step / 260)) / all));
    // The key is Volti's to say. The reader takes each system on its own
    // and can disagree with itself across a page — first system in C,
    // second in G, which nobody ever wrote. Volti reads the key once,
    // for the page, and shows it in a box a player can correct.
    /**
     * Which key the page is written in, and who gets to say.
     *
     * Volti's, when it has one. It reads the key once for the whole page
     * — off the signature on the stave, or off the page's own first
     * chord where there is no signature to read — and it shows what it
     * read in a box a player can correct. The transformer reads each
     * system alone and writes a key signature at the head of each, so a
     * page comes back with one answer per system and nothing making them
     * agree: on the test photograph, C for the first system and G for
     * the second, which no engraver ever wrote. One answer a player can
     * see and fix beats several a player cannot.
     *
     * For a while this went the other way, on the strength of a page I
     * read as being in four flats while Volti called it C. The page was
     * in C. What the other way round produced was a lead sheet in three
     * sharps set in one flat, from a reading that agreed with itself and
     * was wrong.
     *
     * The count of what the reading said is still worth having, for the
     * page Volti cannot read at all — an unsigned page, no chord names,
     * nothing to go on. There, several answers beat none.
     */
    const mine = fifthsOf(named, keyOfSignature);
    const vote = se.keyVote(said);
    const fifths = Number.isInteger(mine) ? mine : vote ? vote.best : null;
    /**
     * And the top of the page, kept as it was photographed.
     *
     * The reader reads notes. It does not read the title, or who wrote
     * it, or the tempo, or "(Swing quavers)", or the copyright line at
     * the foot — so a page set from a reading arrives with all of that
     * gone, which is a strange thing to hand somebody who asked for
     * their own music back: "제목이랑 이런게 다 사라졌어."
     *
     * None of it can be read, but none of it needs to be. It is above
     * the first stave, it is in the player's own ink, and it photographs
     * perfectly well — it is only the notes that had to be set again. So
     * the strip above the first stave is cut out and kept, and it goes
     * back on top of the engraving.
     *
     * Trimmed to its ink, so a page with a wide margin does not spend
     * that margin twice.
     */
    // And what the page names over its staves, put back over the same
    // measures. The engraver sets the notes again; the names are the
    // page's own and belong to the player, not to the reading.
    const over = n ? await chordsOverMeasures(n, said, se) : { chords: [], left: 0 };
    // Where the page's own chord names were read, the photographed strip
    // stops above them: they are set again below, and a page wearing both
    // is a page in two keys.
    const rowTop = (() => {
      const got = staffChordsByPage.get(n)?.chords ?? [];
      const st = scan.staves[0];
      const room = (st.space || 10) * 5;
      const mine = got.filter((c) => c.ty < st.top && c.ty > st.top - room);
      return mine.length ? Math.min(...mine.map((c) => c.ty)) : null;
    })();
    const head = await headOf(work, im, scan.staves[0], big, rowTop);
    // No title from the engraver where the page's own is being kept: two
    // titles, one set and one photographed, is worse than either.
    const xml = await se.toMusicXML(said, head ? "" : plainName(state.name ?? ""), say,
      { ...(Number.isInteger(fifths) ? { fifths } : {}), chords: over.chords });
    // Named, so the panel can show the key the page was actually set in
    // rather than the one Volti read — which is the one worth showing,
    // because it is the one that can be wrong in a way a player will see.
    const setKey = Number.isInteger(fifths)
      ? keyOfSignature(fifths >= 0
        ? { kind: "sharp", count: fifths }
        : { kind: "flat", count: -fifths })
      : null;
    // And the words under the staves, which are the page's own and are
    // kept as they were printed rather than set again.
    const lyrics = await lyricsOf(work, im, big, over.plan).catch(() => []);
    return { said, xml, systems, on: se.ranOn(), key: named, head, lyrics,
      fifths, setKey, vote: vote?.counts ?? null,
      chords: over.chords.length, chordsLeft: over.left, placed: over.chords };
  } finally {
    work.width = work.height = 0;
  }
}

/**
 * And drawn, in whatever key the player has asked for.
 *
 * Set to the shape of the file's own page, and shrunk until it fits one,
 * so that a page of the file stays a page on the screen. A reading that
 * spilled onto a second page would put the rest of the music somewhere
 * no page turn goes.
 */
async function drawAsMusic(n, ctx, canvas) {
  const se = await loadEngrave();
  const got = musicRead.get(n);
  const { xml } = got;

  /**
   * How big a page to set it on, which is how big the staves come out.
   *
   * Not the engraver's `scale`: that is how large the drawing is rendered
   * and says nothing about how much of the paper the music covers — a
   * page asked for at forty and at a hundred and ten comes back looking
   * exactly the same once it is fitted to a screen. What decides the size
   * of a stave is the size of the page it is set on. A small page with
   * the same music on it has big staves.
   *
   * So the page is shrunk, at the shape of the screen, until the music
   * stops fitting on one; the smallest page it still fits is the one with
   * the largest notes, and that is the one drawn. Found by halving rather
   * than by trying every size, because this runs again on every key
   * change and an engraving is a third of a second.
   */
  /**
   * The photographed title block goes on first, and the music is set in
   * what is left. Never more than a third of the page: a photograph with
   * a deep margin should not cost two thirds of the staves to keep a
   * line of text.
   */
  /**
   * The photographed title block goes on first, the music in what is
   * left, and the strip is never drawn wider than the page it came from.
   * It was cut across the whole width of that page, so the whole width is
   * where it belongs; if it is too tall for the room it is allowed, it
   * shrinks — both ways, and centred — rather than being cropped.
   */
  const head = got.head;
  const pad = head ? Math.round(canvas.height * 0.012) : 0;
  let headW = 0;
  let headH = 0;
  if (head) {
    headW = canvas.width;
    headH = Math.round(canvas.width * head.tall);
    const most = Math.round(canvas.height * 0.33) - pad * 2;
    if (headH > most) {
      headW = Math.round(most / head.tall);
      headH = most;
    }
    headH += pad * 2;
  }
  const want = (canvas.height - headH) / canvas.width;
  const sizeOf = (svg) => {
    const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
    return box ? { w: +box[1], h: +box[2] } : null;
  };
  // And room under each system for the words, where there are words. The
  // engraver sets systems as close together as the music allows, which
  // is closer than a line of Korean under every one of them.
  const apart = got.lyrics?.length ? { apart: 20 } : {};
  const setOn = async (wide, scale) => se.engrave(xml, {
    by: transposeBy, width: Math.round(wide), height: Math.round(wide * want),
    adjust: false, ...apart, ...(scale ? { scale } : {}),
  });
  /**
   * And the width is remembered, because the halving is not free.
   *
   * Seven engravings to find it, and it was being found again on every
   * draw — every page turn and every key change, on the main thread, with
   * the app unable to do anything else meanwhile. A reader who had just
   * waited minutes for the reading found they could not change key or
   * turn a page, which is not a thing to make anyone pay for twice.
   *
   * What it depends on is how much music is on the page, and that does
   * not change with the key. So it is kept and checked: engrave at the
   * remembered width, and only go looking again if the music has stopped
   * fitting — which a key with more accidentals in it can just about do.
   */
  let hi = got.wide ?? 0;
  if (hi) {
    const pages = await setOn(hi);
    if (pages.length !== 1) hi = 0;
  }
  if (!hi) {
    let lo = 420;          // smaller than any page of music will fit on
    hi = 5200;             // and bigger than any page needs
    for (let step = 0; step < 7 && hi - lo > 40; step++) {
      const mid = (lo + hi) / 2;
      if ((await setOn(mid)).length === 1) hi = mid; else lo = mid;
    }
    got.wide = hi;
  }

  /**
   * And once more, at the size it is actually going to be drawn.
   *
   * The engraver's `scale` does not change the setting — the same music
   * on the same page comes out laid out the same — it changes how many
   * pixels across the picture says it is. Left alone it says 480, and a
   * 480-pixel picture stretched to fill a phone is a blurred one: "왜
   * 이렇게 흐려?". Asked for at the width of the canvas it lands on, it
   * is drawn once, at its own size, and every line is where the engraver
   * put it.
   */
  const shown = Math.max(10, Math.min(1000, Math.round(100 * canvas.width / hi)));
  const set = splitSetting((await setOn(hi, shown))[0]);
  const svg = set.svg;

  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    const box = sizeOf(svg) ?? { w: img.width || 1, h: img.height || 1 };
    // Fitted whole and centred, never stretched: a stave squashed the
    // wrong way is a stave whose note heads are the wrong shape, and the
    // first thing a reader would say is that the reading is bad.
    const room = canvas.height - headH;
    const by = Math.min(canvas.width / box.w, room / box.h);
    const w = box.w * by;
    const h = box.h * by;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    if (head) {
      // Not flush with the edge. The strip was trimmed to its ink, which
      // took the page's own top margin with it, and a title printed hard
      // against the top of the glass reads as a title that got cut off.
      ctx.drawImage(head.bitmap,
        Math.round((canvas.width - headW) / 2), pad, headW, headH - pad * 2);
    }
    const atX = (canvas.width - w) / 2;
    const atY = headH + (room - h) / 2;
    ctx.drawImage(img, atX, atY, w, h);
    lastWords = set.text;
    putWords(ctx, set.text, { atX, atY, by });
    putLyrics(ctx, set.place, got.lyrics, { atX, atY, by, box });
  } finally {
    URL.revokeObjectURL(url);
  }
}
/**
 * The lettering taken out of the engraving, to be drawn by hand.
 *
 * The engraver writes its music as glyphs of a font it carries with it,
 * and that font travels inside the drawing: a few hundred kilobytes of
 * it, spelt out in the file. Its lettering — the chord names, the
 * measure numbers, the name of the part — is not a font it carries. It
 * is asked for by name, "Times, Tinos, serif", and whoever draws the
 * picture is expected to have one.
 *
 * A drawing loaded as a picture and painted onto a canvas is not given
 * the page's fonts. On a desktop it finds a serif of its own and
 * nobody notices. On the phone the worship team reads from, it finds
 * nothing, and every letter in the setting is simply absent: the chord
 * symbols, the measure numbers and the word "Voice", all three gone at
 * once while every note and stave stood there perfectly. Which is what
 * "코드는 하나도 못읽음" was — not a reading that found no chords, but
 * a page that could not write them down.
 *
 * So the lettering is lifted out of the drawing and written onto the
 * canvas afterwards. Canvas text is drawn by the browser itself, in
 * whatever serif the device has, and a device with no serif at all has
 * no way of showing anything. The music glyphs stay where they are —
 * their font is in the file and wants no help.
 */
/** The lettering of the setting last drawn, for a test to count. */
let lastWords = [];

function splitSetting(svg) {
  const hold = document.createElement("div");
  hold.setAttribute("aria-hidden", "true");
  hold.style.cssText = "position:absolute;left:-99999px;top:0;"
    + "width:1px;height:1px;overflow:hidden";
  hold.innerHTML = svg;
  const root = hold.querySelector("svg");
  if (!root) return { svg, text: [], place: null };
  document.body.appendChild(hold);
  try {
    // Where the measures ended up, read before anything is taken out of
    // them: a measure's box shrinks when the chord name over it goes.
    const place = measuresOf(hold);
    const text = [];
    for (const t of [...hold.querySelectorAll("text")]) {
      const inner = [...t.querySelectorAll("tspan")].filter((n) => !n.querySelector("tspan"));
      for (const run of (inner.length ? inner : [t])) {
        const say = run.textContent ?? "";
        if (!say.trim()) continue;
        const how = getComputedStyle(run);
        // A glyph of the engraver's own font is left exactly where it
        // is. That font is in the drawing and draws itself.
        if (/Leipzig|Bravura|Leland|Petaluma|Gootville/i.test(how.fontFamily)) continue;
        let at = null;
        try { at = run.getStartPositionOfChar(0); } catch { at = null; }
        if (!at) continue;
        const size = parseFloat(how.fontSize);
        if (!(size > 0)) continue;
        // The start position is where the letter actually lands, with
        // whatever centring the engraver asked for already done, so the
        // canvas is told to draw from there and centre nothing itself.
        text.push({ say, x: at.x, y: at.y, size,
          lean: how.fontStyle === "italic" || how.fontStyle === "oblique",
          bold: Number(how.fontWeight) >= 600 || how.fontWeight === "bold" });
        run.textContent = "";
      }
      if (!(t.textContent ?? "").trim()) t.remove();
    }
    return { svg: new XMLSerializer().serializeToString(root), text, place };
  } catch {
    return { svg, text: [], place: null };
  } finally {
    hold.remove();
  }
}

/** Where the engraver put each measure, and how much room is under each system. */
function measuresOf(hold) {
  const bars = [...hold.querySelectorAll("g.measure")];
  if (!bars.length) return null;
  const boxes = bars.map((g) => {
    try { return g.getBBox(); } catch { return null; }
  });
  const sysOf = bars.map((g) => g.closest("g.system") ?? null);
  const foot = new Map();
  for (const [i, sys] of sysOf.entries()) {
    const box = boxes[i];
    if (!box || !sys) continue;
    foot.set(sys, Math.max(foot.get(sys) ?? -Infinity, box.y + box.height));
  }
  const order = [...foot.keys()].sort((a, b) => foot.get(a) - foot.get(b));
  const at = sysOf.map((sys) => (sys ? order.indexOf(sys) : -1));
  return { boxes, at, feet: order.map((sys) => foot.get(sys)) };
}

/** And the lettering written on, at the size the page is drawn. */
function putWords(ctx, text, { atX, atY, by }) {
  if (!text?.length) return;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";
  for (const run of text) {
    const size = run.size * by;
    if (!(size > 0.5)) continue;
    ctx.font = `${run.lean ? "italic " : ""}${run.bold ? "bold " : ""}`
      + `${size}px "Times New Roman", Times, Tinos, serif`;
    ctx.fillText(run.say, atX + run.x * by, atY + run.y * by);
  }
  ctx.restore();
}

/**
 * And the words put back under the measures they were printed under.
 *
 * The engraver is asked where its measures ended up rather than told:
 * the setting is re-spaced on every key change and the lines may break
 * somewhere else entirely, so a strip of words that knows its measure
 * number can always be put where that measure now is, and one that went
 * by position could not.
 *
 * Drawn onto the page rather than into the drawing, because the drawing
 * is the engraver's and a photograph is not something it would have
 * made. The sums are the ones that put the drawing there.
 */
function putLyrics(ctx, place, lyrics, { atX, atY, by, box }) {
  if (!lyrics?.length || !place || !box) return;
  const { boxes, at, feet } = place;
  if (!feet.length) return;
  const gapOf = (k) => (k + 1 < feet.length ? feet[k + 1] - feet[k] : box.h - feet[k]);
  /**
   * One size of writing for the page.
   *
   * The room under each system is not the same — the engraver leaves
   * what the music needs — and a line set to fill its own gap comes
   * out half again as big as the line above it. A page of singing is
   * written at one size, so the smallest gap sets it and every line
   * on the page is that tall.
   */
  const gaps = feet.map((_, k) => gapOf(k)).filter((g) => g > 0);
  if (!gaps.length) return;
  const line = Math.min(box.h * 0.042, Math.min(...gaps) * 0.62);
  if (!(line > 0)) return;
  for (const l of lyrics) {
    // The measures this line of words was sung over, wherever the
    // engraver has since put them. They can be on two systems of the
    // setting where they were on one of the page; each takes its own
    // slice, and the slice goes where its measure went.
    for (let j = 0; j < l.count; j++) {
      const i = l.first - 1 + j;
      const bb = boxes[i];
      const k = at[i];
      if (!bb || k < 0) continue;
      const gap = gapOf(k);
      if (gap <= 0 || !(bb.width > 0)) continue;
      const cut = l.slices[j];
      if (!cut) continue;
      // Kept on the page: a system's first measure is drawn from the
      // clef, which stands outside the margin, and its last can hang
      // a tie past the end.
      const from = Math.max(0, bb.x);
      const upto = Math.min(box.w, bb.x + bb.width);
      if (upto - from < 1) continue;
      const sx = cut.x0;
      const sw = Math.max(1, cut.x1 - cut.x0 + 1);
      // Squared up, not stretched to the bar. The engraver's bars are
      // not the widths the page had — a bar of four quavers is wide
      // where the page wrote it narrow — and a slice pulled out to fill
      // one comes out wider than the same writing in the bar beside it.
      const k2 = line / l.bitmap.height;
      let dw = sw * k2;
      let dh = line;
      if (dw > upto - from) {
        dh *= (upto - from) / dw;
        dw = upto - from;
      }
      try {
        ctx.drawImage(l.bitmap, sx, 0, sw, l.bitmap.height,
          atX + (from + (upto - from - dw) / 2) * by,
          atY + (feet[k] + (gap - dh) * 0.45) * by,
          dw * by, dh * by);
      } catch { /* a slice that will not draw is a slice left off */ }
    }
  }
}

/** The question on screen, if it is on screen. */
let modelAsk = null;

function showRead(what, hint, { ask = false, at = null } = {}) {
  if (!el.readCard) return;
  el.readCard.hidden = false;
  el.readWhat.textContent = what;
  el.readHint.textContent = hint ?? "";
  el.readHint.hidden = !hint;
  el.readAsk.hidden = !ask;
  el.readBar.hidden = at === null;
  if (at !== null) el.readBarFill.style.width = `${Math.round(at * 100)}%`;
}

function hideRead() {
  if (el.readCard) el.readCard.hidden = true;
}

on("readYes", "click", () => { modelAsk?.("yes"); });
on("readNo", "click", () => { modelAsk?.("no"); });

/**
 * And the way back, for somebody who said "not now" and has changed
 * their mind.
 *
 * "Not now" is remembered for this score, which is right — it is a
 * decision about this piece on this morning on whatever connection this
 * is — but it was remembered with no way out of it but to open another
 * score and come back. Forgetting it here and asking again is the whole
 * of the button.
 *
 * The drawn pages have to go: they are the pages as moved without a
 * reading, and a page already drawn in this key comes out of the cache
 * rather than being drawn again. Clearing them is what makes the answer
 * show up on the page the player is looking at.
 */
on("keyRead", "click", async () => {
  if (state.scoreId) remember(MODEL_NOT(state.scoreId), null);
  if (!await mayRead()) { showKey(); return; }
  pageCache.clear();
  modelRead.clear();
  await showPage(state.page);
  showKey();
});

/**
 * And the other reading, which gives back a new page instead of this one.
 *
 * Both ways out of the same trouble, and which is wanted is not Volti's
 * to decide. One keeps the player's photograph and moves what is on it.
 * The other throws the photograph's ink away and prints the music it
 * found, which comes out clean and cannot carry a word of the lyrics.
 * So it is a button, and pressing it again goes back.
 *
 * The reading is kept once it is made. Pressing this after a key change
 * costs nothing: the page is set again from the same reading, in the new
 * key, in a third of a second.
 */
/**
 * Which measure of the engraving each chord symbol on the page stands
 * over, and how far into it.
 *
 * The page knows where its symbols are and where its bar lines are, both
 * across the paper. The reading knows how many measures each system has.
 * Put together, a symbol written a third of the way into the second
 * measure of the third system is a symbol over the eleventh measure of
 * the piece, a third of the way in — and that is all MusicXML needs to
 * put it back where the page had it.
 *
 * The bar lines are used when the page and the reading agree on how many
 * measures a system has. When they do not, the measures are taken as
 * evenly spaced, which they are not, but which still puts every symbol
 * in the right measure on a page whose bars are anything like even. The
 * hymn that started this is photographed at six pixels to the stave
 * space, where a clef fills the stave as squarely as a bar line does and
 * twenty-one bar lines are found in a system of four.
 *
 * Only symbols read whole. A root with an unread seventh or sus4 behind
 * it is left off rather than written down as a plain triad.
 */
async function chordsOverMeasures(n, said, se) {
  const got = staffChordsByPage.get(n);
  if (!got?.chords?.length || !got.at?.length) return { chords: [], left: 0 };
  const systems = se.grandStaves(got.at);
  const per = se.measuresPerSystem(said);
  if (!systems.length || systems.length !== per.length) {
    return { chords: [], left: 0, why: `the page has ${systems.length} systems`
      + ` and the reading ${per.length}` };
  }
  const before = [];
  let running = 0;
  for (const m of per) { before.push(running); running += m; }
  const edgesOf = (i) => {
    const st = got.at[systems[i][0]];
    const m = per[i];
    const bars = (got.bars[systems[i][0]] ?? []).filter((x) => x > st.x0 && x <= st.x1 + 1);
    if (bars.length === m) return [st.x0, ...bars];
    const out = [];
    for (let k = 0; k <= m; k++) out.push(st.x0 + ((st.x1 - st.x0) * k) / m);
    return out;
  };
  const edges = systems.map((_, i) => edgesOf(i));
  // Where the measures of this page fall, kept for whatever else needs
  // to find its way from a place on the photograph to a measure of the
  // setting: the words under the staves go by the same reckoning as the
  // names over them.
  const plan = { systems, per, before, edges, staves: got.at };
  const out = [];
  let left = 0;
  for (const c of got.chords) {
    if (!c.said) continue;
    // Which system it was written over: the nearest stave below it.
    let at = -1;
    let gap = Infinity;
    for (const [i, pair] of systems.entries()) {
      const st = got.at[pair[0]];
      const d = st.top - c.ty;
      if (d >= 0 && d < gap) { gap = d; at = i; }
    }
    if (at < 0) continue;
    if (!c.whole) { left++; continue; }
    const row = edges[at];
    let j = 0;
    while (j < per[at] - 1 && c.x >= row[j + 1]) j++;
    const wide = row[j + 1] - row[j];
    out.push({
      measure: before[at] + j + 1,
      at: wide > 0 ? Math.max(0, Math.min(0.999, (c.x - row[j]) / wide)) : 0,
      said: c.said,
      bass: c.bass,
    });
  }
  return { chords: out, left, plan };
}

/**
 * The words under the staves, cut out of the photograph.
 *
 * A chord symbol can be read because there are twenty-one things it
 * might be. A line of Korean under a stave is not that, and no reader
 * this could carry would make anything of it. But it does not have to be
 * read to be kept: it is the page's own ink, it photographs perfectly
 * well, and what it needs is to end up under the same measure it was
 * printed under.
 *
 * So it is cut measure by measure and set down measure by measure. The
 * engraver re-spaces the music and may break the lines elsewhere, which
 * is exactly why the measure is the unit: a strip of words follows its
 * measure wherever the measure goes.
 */
async function lyricsOf(canvas, im, scale, plan) {
  if (!plan?.systems?.length) return [];
  const { data } = im;
  const w = canvas.width;
  const h = canvas.height;
  const out = [];
  for (const [i, pair] of plan.systems.entries()) {
    const low = plan.staves[pair[pair.length - 1]];
    if (!low) continue;
    const sp = (low.space || 10) * scale;
    const from = Math.round(low.bottom * scale + sp * 0.5);
    // As far as the next system's own staves, or a few spaces down at
    // the foot of the page. Anything below that belongs to nothing.
    // As far down as words could be and no further. The next system's
    // own chord names stand a couple of spaces above its staves, so
    // stopping at the staves takes them in; and under the last system of
    // a page there is a copyright line that belongs to nobody's singing.
    const next = plan.systems[i + 1];
    const to = Math.min(h - 1, next
      ? Math.round(plan.staves[next[0]].top * scale - sp * 2.4)
      : Math.round(low.bottom * scale + sp * 7));
    if (to - from < sp * 0.6) continue;
    const x0 = Math.max(0, Math.round(low.x0 * scale));
    const x1 = Math.min(w - 1, Math.round(low.x1 * scale));
    if (x1 - x0 < sp * 4) continue;
    // Against the paper's own brightness, as the title block is: a line
    // of words on a photographed page is grey, not black.
    let paper = 0;
    for (let y = from; y <= to; y++) {
      for (let x = x0; x <= x1; x += 8) {
        const v = data[(y * w + x) * 4];
        if (v > paper) paper = v;
      }
    }
    const dim = Math.max(60, paper - 45);
    /**
     * And which band of ink down there is the singing.
     *
     * Not the first band, and not the widest. What is directly under a
     * stave is the stems and tails of its own lowest notes, and they are
     * spread across the width of the system as convincingly as any line
     * of words; a copyright line at the foot of a page is wide too.
     *
     * What a line of writing is, and nothing else down there is, is
     * dark. Twenty stems are twenty strokes a pixel or two wide. A line
     * of Korean across the same width is ten times the ink. So the rows
     * are counted, the darkest found, and the band is as far either side
     * of it as the rows stay a quarter as dark — which is the line of
     * words, whether or not a stem's tail is touching it.
     */
    const rows = new Int32Array(to - from + 1);
    for (let y = from; y <= to; y++) {
      let dark = 0;
      for (let x = x0; x <= x1; x++) if (data[(y * w + x) * 4] < dim) dark++;
      rows[y - from] = dark;
    }
    const a = Math.max(x0, Math.round(plan.edges[i][0] * scale));
    const z = Math.min(x1, Math.round(plan.edges[i][plan.per[i]] * scale));
    if (z - a < sp * 4) continue;
    /**
     * And which band of ink down there is the singing.
     *
     * Under a stave comes the tails and heads of its own low notes, and
     * they make a band as wide and as dark as any writing. Further down
     * there can be a second verse, a fingering, the foot of the page.
     * So every band is tried in turn, from the stave down, and the
     * first one that reads as writing is the line.
     */
    const bands = [];
    let open = -1;
    let seen = -1;
    const shut = () => {
      if (open >= 0) bands.push({ a: open, b: seen });
      open = -1;
    };
    for (let y = from; y <= to; y++) {
      if (rows[y - from] >= 3) {
        if (open < 0) open = y;
        seen = y;
      } else if (open >= 0 && y - seen > sp * 0.35) shut();
    }
    shut();
    /**
     * What a line of singing looks like, and what it is not.
     *
     * It stands clear of the music — the tails of a stave's own notes
     * sit half a space under it, words a space and a half at the very
     * least. It is several separate marks, each about as tall as the
     * others and each as broad as it is tall: a stem is a stroke two
     * pixels across and passes every other test there is. And it runs
     * most of the way along the system, because that is what words
     * under music do.
     */
    const readBand = (band) => {
      if (band.b - band.a < sp * 0.4) return null;
      // A copyright line at the foot of a page is a band like any
      // other, and it is not anybody's words to the tune.
      if (band.a > low.bottom * scale + sp * 4.5) return null;
      // Trimmed up from its foot where it has run together with the
      // note heads over it, because writing sits on a line.
      const off = Math.max(band.a, band.b - Math.round(sp * 3));
      let at = off;
      let peak = 0;
      for (let y = off; y <= band.b; y++) {
        if (rows[y - from] > peak) { peak = rows[y - from]; at = y; }
      }
      const edge = Math.max(2, peak * 0.08);
      let top = at;
      let bot = at;
      while (top > off && rows[top - 1 - from] >= edge) top--;
      while (bot < band.b && rows[bot + 1 - from] >= edge) bot++;
      if (bot - top < sp * 0.3) return null;
      const pad = Math.max(1, Math.round(sp * 0.3));
      const up = Math.max(from, top - pad);
      const down = Math.min(to, bot + pad);
      if (up < low.bottom * scale + sp * 1.1) return null;
      /**
       * And which bar each syllable was sung in.
       *
       * Cutting the line at the bar lines cuts syllables: a word sung
       * across a bar line had half of itself put in one bar of the
       * setting and half in the next, with the join showing. So the
       * writing is read as writing first — runs of ink with paper
       * between them — and each run goes whole into the bar its middle
       * stood in.
       */
      const ink = new Int32Array(z - a + 1);
      for (let y = up; y <= down; y++) {
        for (let x = a; x <= z; x++) if (data[(y * w + x) * 4] < dim) ink[x - a]++;
      }
      const tallOf = (c0, c1) => {
        let lo = down;
        let hi = up;
        for (let y = up; y <= down; y++) {
          for (let x = c0 + a; x <= c1 + a; x++) {
            if (data[(y * w + x) * 4] >= dim) continue;
            if (y < lo) lo = y;
            if (y > hi) hi = y;
            break;
          }
        }
        return hi - lo + 1;
      };
      const slices = plan.edges[i].slice(0, plan.per[i]).map(() => null);
      const join = Math.max(2, Math.round(sp * 0.45));
      const runs = [];
      let run = -1;
      let last = -1;
      const place = () => {
        if (run < 0) return;
        runs.push({ tall: tallOf(run, last), wide: last - run + 1 });
        const middle = (run + last) / 2 + a;
        let j = 0;
        while (j < plan.per[i] - 1 && middle >= plan.edges[i][j + 1] * scale) j++;
        const had = slices[j];
        slices[j] = had
          ? { x0: Math.min(had.x0, run), x1: Math.max(had.x1, last) }
          : { x0: run, x1: last };
        run = -1;
      };
      for (let c = 0; c < ink.length; c++) {
        if (ink[c] > 0) {
          if (run < 0) run = c;
          last = c;
        } else if (run >= 0 && c - last > join) place();
      }
      place();
      const body = runs.filter((r) => r.tall >= sp * 0.4);
      if (body.length < 3) return null;
      const heights = body.map((r) => r.tall).sort((g, q) => g - q);
      const widths = body.map((r) => r.wide).sort((g, q) => g - q);
      if (widths[widths.length >> 1] < sp * 0.6) return null;
      const mid = heights[heights.length >> 1];
      if (mid < sp * 0.9) return null;
      if (body.filter((r) => r.tall >= mid * 0.6 && r.tall <= mid * 1.6).length < 3) {
        return null;
      }
      const spread = body.reduce((n, r) => n + r.wide, 0);
      if (spread < (z - a) * 0.2) return null;
      return { up, down, slices };
    };
    let sung = null;
    for (const band of bands) {
      sung = readBand(band);
      if (sung) break;
    }
    if (!sung) continue;
    /**
     * And the line is kept whole, in one piece, with the bars marked
     * on it.
     *
     * Cutting it up bar by bar and setting each piece on its own gave
     * every bar a strip of its own shape, and a strip set to the width
     * of its bar is as tall as its own shape makes it: one bar's words
     * came out twice the height of the next bar's. A line of singing is
     * one line, at one size.
     */
    try {
      const bitmap = await createImageBitmap(canvas,
        a, sung.up, z - a + 1, sung.down - sung.up + 1);
      out.push({
        system: i,
        first: plan.before[i] + 1,
        count: plan.per[i],
        bitmap,
        tall: (sung.down - sung.up + 1) / (z - a + 1),
        slices: sung.slices,
      });
    } catch { /* a strip that will not cut is a strip left off */ }
  }
  return out;
}

/**
 * What Volti itself makes of this page's key, asked for rather than
 * hoped for.
 *
 * It used to be whatever the panel had got round to working out, which
 * is the page on screen and only after the thread has gone quiet. A
 * score read straight off the scanner is read the moment it opens, so
 * there was nothing there, and the key was left to the reading alone —
 * which put a lead sheet in three sharps into one flat.
 */
async function keyVoltiRead(n) {
  if (printedKey) return printedKey;
  if (!staffKeyByPage.has(n)) await readStaffKey(n).catch(() => {});
  return staffKeyByPage.get(n) ?? staffKey ?? null;
}

/**
 * The photographs, read as music without ever having been a PDF.
 *
 * "pdf로 만드는과정없이 그림파일을 바로 read a score해서." The pages are
 * bound into a PDF all the same — that is what the app opens, pins and
 * keeps — but the reading no longer goes through it. A photograph put
 * into a PDF and taken out again is a photograph that has been resampled
 * on the way in and on the way out, and thickened ink is exactly what
 * that looks like: "volti에서 만든 pdf때문에 두꺼워진거야. jpg파일은
 * 이렇게두껍지는않았어." These are the straightened pixels themselves.
 *
 * A stave is measured in page units, so the scale handed to the reader
 * is the width of the picture over the width of the page it is about to
 * become — the same page the binder is about to make of it.
 */
async function readPhotographs(shots, tell) {
  const failed = [];
  for (let i = 0; i < shots.length; i++) {
    const n = i + 1;
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(new Blob([shots[i].bytes], { type: "image/jpeg" }));
      const work = document.createElement("canvas");
      work.width = bitmap.width;
      work.height = bitmap.height;
      const g = work.getContext("2d", { alpha: false, willReadFrequently: true });
      g.fillStyle = "#fff";
      g.fillRect(0, 0, work.width, work.height);
      g.drawImage(bitmap, 0, 0);
      const box = pagePoints(bitmap.width, bitmap.height);
      const big = bitmap.width / box.width;
      musicRead.set(n, await readCanvasAsMusic(work, big,
        (what, part) => tell(n, what, part), await keyVoltiRead(n), n));
    } catch (err) {
      failed.push(`page ${n} — ${String(err?.message ?? err)}`);
    } finally {
      bitmap?.close?.();
    }
  }
  return failed;
}

/**
 * Read a whole score as music, with the card kept honest, and show it.
 *
 * `read` is handed a way to say where it has got to and fills `musicRead`
 * itself; what it gives back is the pages it could not do. There are two
 * doors into this: the button on a score that is already open, which
 * reads the pages back out of the PDF, and a set of photographs just
 * taken, which never become one.
 */
async function readWholeScore(all, read) {
  musicWhy = null;
  const at = performance.now();
  const here = state.page;
  readingNow = true;
  try {
    showRead("Reading this score as music",
      all === 1 ? "this takes a minute, once"
        : `${all} pages, a minute or so each — once`, { at: 0 });
    const failed = await read((n, what, part) => showRead(
      all === 1 ? "Reading this score as music" : `Reading page ${n} of ${all}`,
      what, { at: ((n - 1) + (part ?? 0)) / all }));
    if (!musicRead.size) throw new Error(failed[0] ?? "nothing could be read");
    musicMissed = failed;
    asMusic = true;
  } catch (err) {
    musicWhy = String(err?.message ?? err);
  } finally {
    readingNow = false;
    hideRead();
  }
  musicMs = Math.round(performance.now() - at);
  pageCache.clear();
  if (state.page !== here && here >= 1 && here <= all) state.page = here;
  await showPage(state.page);
  showKey();
}

on("keySet", "click", async () => {
  if (asMusic) {
    asMusic = false;
    pageCache.clear();
    await showPage(state.page);
    showKey();
    return;
  }
  const all = state.pageCount || 1;
  await readWholeScore(all, async (tell) => {
    /**
     * Every page of the file, not the one that happens to be on screen.
     *
     * A score is the thing somebody opened; a page is where they were
     * standing when they pressed the button. Reading one page left the
     * rest as photographs and the panel explaining why, which is an
     * explanation nobody asked for an answer to: "페이지별로가 아니라
     * 올린거 전체를 read해줘."
     *
     * A page that cannot be read does not stop the others. A title page
     * with no staves on it is a normal thing for a score to have, and
     * losing the other five pages to it would not be.
     */
    const failed = [];
    for (let n = 1; n <= all; n++) {
      if (musicRead.has(n)) continue;
      try {
        await readAsMusic(n, (what, part) => tell(n, what, part));
      } catch (err) {
        failed.push(`page ${n} — ${String(err?.message ?? err)}`);
      }
    }
    return failed;
  });
});

/**
 * Asked once, before anything is fetched.
 *
 * Not a setting buried in Setup, because the moment it matters is the
 * moment somebody has just asked for a photograph in another key and is
 * waiting — and not asked again after that, because a question that
 * comes back every time is a question nobody reads.
 */
/**
 * Whether this score is a photograph, asked of the file if need be.
 *
 * What the renders so far found is the cheap answer and usually the right
 * one: a score opened in its printed key draws page one before anybody
 * touches the key, and that draw looks in the file.
 *
 * A score left in another key does not. Volti remembers the key a score
 * was last in, so it opens already moved, every draw goes down the
 * transposing path, and nothing ever records what the file is. The
 * question then never got asked and the page moved the old way without
 * saying so — which is how a morning's work can look from a phone like no
 * work at all.
 *
 * So when nothing is known, the file is asked directly. It costs one
 * operator list of the page the reader is on, and the answer is not a
 * guess: a photograph is one picture covering the page and nothing else
 * drawn.
 */
async function anyPhotograph() {
  if ([...photographed.values()].some(Boolean)) return true;
  if (photographed.has(state.page)) return false;
  try {
    const { pictureOf } = await loadStaffShift();
    const page = await state.doc.getPage(state.page);
    const vp = page.getViewport({ scale: 1 });
    const ops = await page.getOperatorList();
    const shot = pictureOf(ops, pdfjsLib.OPS, vp.width, vp.height);
    photographed.set(state.page, !!shot);
    return !!shot;
  } catch {
    return false;
  }
}

async function mayRead() {
  if (remembered(MODEL_SAID) === "yes") return true;
  // "Not now" is remembered for this score and not for good. Yes is
  // forever, because after it the files are on the device and there is
  // nothing left to agree to; no is about this piece, on this morning,
  // on whatever connection this is, and a decision taken under those is
  // not a decision about every score ever opened.
  const no = state.scoreId ? MODEL_NOT(state.scoreId) : null;
  if (no && remembered(no)) return false;
  let here = false;
  try { ({ ready: here } = { ready: await (await import("./score-read.js")).ready() }); }
  catch { here = false; }
  // Already on the device from another score: nothing to fetch, so
  // nothing to ask about.
  if (here) { remember(MODEL_SAID, "yes"); return true; }
  const answer = await new Promise((done) => {
    modelAsk = done;
    showRead("Read this score properly?",
      "It is a photograph, and on one of those Volti finds about a third of "
      + "the notes on its own. A reader that finds nearly all of them is "
      + "about 70 MB, fetched once and kept for next time — offline too.",
      { ask: true });
  });
  modelAsk = null;
  hideRead();
  if (answer === "yes") remember(MODEL_SAID, "yes");
  else if (no) remember(no, "1");
  return answer === "yes";
}

/**
 * The noteheads and the clefs of one page, read once and kept.
 *
 * `wctx` holds the page as it was rendered and `big` is how many pixels a
 * point is on it. What comes back is in points, so the same reading
 * serves every key this page is ever moved to.
 */
/**
 * This page is a picture — and the panel has to hear about it.
 *
 * Opening a score draws the panel first and the page after it, so at the
 * moment the key row is written nothing yet knows what the file is. The
 * way back to the reading was therefore hidden on exactly the score it
 * exists for, and stayed hidden until something else happened to redraw
 * the row. Changing the key does that, which is why the tests never saw
 * it: they all changed the key.
 *
 * So the row is written again when the answer arrives, and only for the
 * page being looked at — the pages made ready behind it are not what the
 * panel is describing.
 */
function notePicture(n, shot) {
  const knew = photographed.get(n);
  photographed.set(n, !!shot);
  if (n === state.page && knew !== !!shot) showKey();
}

/** Why the reading did not happen, page by page, to be said on screen. */
const readTrouble = new Map();

async function readPageWithModel(n, wctx, big) {
  if (modelRead.has(n)) return modelRead.get(n);
  readTrouble.delete(n);
  let got = null;
  try {
    const { cleanScanFor } = await loadStaffShift();
    const sr = await import("./score-read.js");
    const im = wctx.getImageData(0, 0, wctx.canvas.width, wctx.canvas.height);
    const scan = cleanScanFor(im.data, im.width, im.height, big);
    const staves = scan?.staves ?? [];
    if (!staves.length) throw new Error("no staves to read between");
    // Only over the staves. The model does not need telling where they
    // are and Volti already knows, and on a piano score that is two
    // windows in three saved on blank paper between the systems.
    const bands = staves.map((st) =>
      [(st.top - st.space * 2.5) * big, (st.bottom + st.space * 2.5) * big]);
    showRead(`Reading page ${n}`, "", { at: 0 });
    const read = await sr.readPage(wctx.canvas, {
      bands,
      say: (line, at) => showRead(`Reading page ${n}`, line, { at: at ?? null }),
    });
    got = {
      marks: sr.marksOf(read, big), fronts: sr.frontsOf(read, staves, big),
      // The reading itself, not only the places it found things. The
      // mover cuts each mark out of this rather than hunting for its ink
      // with a threshold, which is where every ragged page came from.
      mask: { what: read.what, w: read.width, h: read.height, by: read.by },
      heads: read.heads.length, on: read.on, ms: read.ms,
    };
  } catch (err) {
    /**
     * A page the model cannot be run on is a page that moves the old way.
     *
     * This used to go in the report and nowhere else, on the grounds that
     * it is not an error anybody can do anything about. That was wrong in
     * both halves. Most of what can go wrong here is a download that did
     * not happen — no signal, a network that blocks the host the weights
     * are on, a tab that ran out of room for fifty-seven megabytes — and
     * every one of those is something a person can do something about,
     * starting with knowing about it.
     *
     * And silence here cost a morning: the page moved the old way, looked
     * exactly as it had before, and nothing on screen distinguished "the
     * model was not asked for" from "the model was asked for and could
     * not be fetched".
     */
    readTrouble.set(n, String(err?.message ?? err));
    staffTrouble = `page ${n}: the reader — ${err?.message ?? err}`;
    got = null;
  }
  hideRead();
  modelRead.set(n, got);
  return got;
}
/** What became of the accidentals, page by page, for the diagnostics. */
const signsByPage = new Map();
/** What straightening the photograph did, page by page, for the diagnostics. */
const flattenedPages = new Map();
const loadStaffShift = async () => (staffShift ??= await import("./staff-shift.js"));

let vectorShift = null;
const loadVectorShift = async () => (vectorShift ??= await import("./vector-shift.js"));

/**
 * The page moved by its own drawing, rather than by painting over it.
 *
 * A move done this way is the file saying the new key itself: the glyphs
 * the engraver set, shifted, so the lyrics underneath are untouched and
 * the result is as sharp as the page was. It cannot do every page — a
 * scan has no drawing to move, and some pages ask for a mark they have
 * not got — and when it cannot, it says so and the painted move runs
 * instead, exactly as before.
 *
 * Kept per page and key, because turning back to a page should not do
 * the work again.
 */
const moved = new Map();
const movedByPage = new Map();
// A way back to the painted move, for a Sunday where something is wrong
// with the new one and there is no time to find out what: ?vector=0.
const BY_DRAWING = new URLSearchParams(location.search).get("vector") !== "0";
async function movedPage(n, semitones, pageHeight, pageWidth, glyphs, pixels) {
  const key = `${n}:${semitones}`;
  if (moved.has(key)) return moved.get(key);
  let out = null;
  try {
    const { shiftPage } = await loadVectorShift();
    const L = await import("./vendor/pdf-lib.js");
    const doc = await L.PDFDocument.load(state.bytes);
    const node = doc.getPage(n - 1).node;
    const c = node.Contents();
    const parts = c instanceof L.PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
    const texts = parts.map((q) =>
      new TextDecoder("latin1").decode(L.decodePDFRawStream(q).decode()));
    const got = shiftPage({ texts, glyphs, pageHeight, pageWidth, semitones, pixels });
    if (got && !got.why) {
      const stream = doc.context.flateStream(
        Uint8Array.from(got.text, (ch) => ch.charCodeAt(0) & 255));
      node.set(L.PDFName.of("Contents"), doc.context.register(stream));
      const made = await pdfjsLib.getDocument({ data: await doc.save() }).promise;
      out = { page: await made.getPage(n), report: got.report, doc: made };
    } else out = { why: got?.why ?? "nothing to move" };
  } catch (err) {
    out = { why: err?.message ?? String(err) };
  }
  moved.set(key, out);
  // A moved page is a whole second copy of the file, so a set played
  // through every key is a set that quietly holds a dozen of them. The
  // oldest goes, and its document with it — a page kept and a document
  // dropped is a page that throws the next time it is drawn.
  while (moved.size > 8) {
    const [first] = moved.keys();
    moved.get(first)?.doc?.destroy?.();
    moved.delete(first);
  }
  return out;
}

async function rasterize(n) {
  const page = await state.doc.getPage(n);
  const { scale, dpr } = fitScale(page.getViewport({ scale: 1 }));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // The page set from its reading, where there is one and the player asked
  // for it. Before either branch below, because this page is not being
  // moved at all: what was read is the page as printed, and the key it
  // comes out in is decided by the engraver a line further down.
  if (asMusic && musicRead.has(n)) {
    /**
     * And drawn at every pixel the screen has, not at two of every three.
     *
     * `MAX_DPR` is 2 because a three-times phone triples the cost of
     * rasterising a photograph for no gain — the photograph has only so
     * much in it, and past a point the extra pixels magnify grain. An
     * engraving is not like that. It is drawn from an outline, it is
     * sharp at any size, and on a 3x screen a canvas drawn at 2x is
     * stretched by half again before anybody sees it. Which is the rest
     * of "흐리고": not a blurred picture, a sharp one shown too big.
     *
     * It costs: a 3x canvas is 2.25 times the memory of a 2x one. It is
     * spent only on the page being looked at, only when it is a setting
     * rather than a photograph, and only up to three.
     */
    const full = Math.min(3, window.devicePixelRatio || 1);
    if (full > dpr) {
      canvas.width = Math.round(canvas.width * full / dpr);
      canvas.height = Math.round(canvas.height * full / dpr);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    await drawAsMusic(n, ctx, canvas);
    page.cleanup();
    const at = Math.max(dpr, full);
    return { canvas, cssW: canvas.width / at, cssH: canvas.height / at };
  }

  // Onto the page that was just drawn, before it is cached — so a turn into a
  // transposed page is the same blit as any other and costs nothing extra.
  if (!transposeBy) {
    // And a photograph is turned and flattened here, where it can be seen.
    //
    // Both of those already happened inside a move, on a copy of the page,
    // and were thrown away when the page was not being moved — so a
    // photographed score only came out straight once it had been put into
    // another key. That is the wrong way round: the cleaning is not part of
    // transposing, it is what reading a photograph is. "지금은 트랜스포즈
    // 해야 악보가 반듯하게 되고 그런게보여서."
    //
    // An engraved PDF is not touched: it is already flat and already
    // straight, and what Volti promises there is the engraver's own ink.
    //
    // Asked of the file and not of the pixels. Whether a page *looks*
    // photographed is decided by how soft the edges of its marks are, and
    // an engraved PDF drawn onto a canvas at screen size has soft edges
    // too — pdf.js antialiases it, so the menuet comes back saying it is a
    // photograph. What cannot be mistaken is what is in the file: a
    // photograph is one picture covering the page and nothing else drawn.
    let shot = null;
    try {
      const { pictureOf } = await loadStaffShift();
      const ops = await page.getOperatorList();
      shot = pictureOf(ops, pdfjsLib.OPS, viewport.width / scale, viewport.height / scale);
    } catch (err) {
      flattenedPages.set(n, { threw: String(err?.message ?? err) });
    }
    // Kept, because the question about reading this score properly is
    // asked before any key change and so before any of this runs again:
    // `lastMove` only learns about the picture while a page is being
    // moved, and by then it is too late to ask.
    notePicture(n, shot);
    if (!shot) {
      await page.render({ canvasContext: ctx, viewport }).promise;
    } else {
      // At the size the reader reads at, not the size the screen shows.
      //
      // A phone fits a page of music into eight hundred pixels, which is
      // five or six to the stave space, and at five the stave finder finds
      // nothing at all — so straightening the picture the screen is about
      // to show would be straightening a page with no staves on it. The
      // move already renders big and draws the result down for exactly this
      // reason; this does the same.
      const big = Math.max(scale, READ_SCALE);
      const work = big === scale ? canvas : document.createElement("canvas");
      const wide = page.getViewport({ scale: big });
      if (work !== canvas) {
        work.width = Math.max(1, Math.floor(wide.width));
        work.height = Math.max(1, Math.floor(wide.height));
      }
      const wctx = work.getContext("2d", { alpha: false, willReadFrequently: true });
      wctx.fillStyle = "#fff";
      wctx.fillRect(0, 0, work.width, work.height);
      await page.render({ canvasContext: wctx, viewport: wide }).promise;
      try {
        const { flattenPage } = await loadStaffShift();
        const at = performance.now();
        const flat = flattenPage(wctx, big);
        flattenedPages.set(n, { ...(flat ?? { staves: 0, changed: false }),
          ms: Math.round(performance.now() - at) });
      } catch (err) {
        flattenedPages.set(n, { threw: String(err?.message ?? err) });
      }
      if (work !== canvas) {
        ctx.drawImage(work, 0, 0, canvas.width, canvas.height);
        work.width = work.height = 0;
      }
    }
  } else {
    const big = Math.max(scale, READ_SCALE);
    const work = big === scale ? canvas : document.createElement("canvas");
    const wide = page.getViewport({ scale: big });
    if (work !== canvas) {
      work.width = Math.max(1, Math.floor(wide.width));
      work.height = Math.max(1, Math.floor(wide.height));
    }
    const wctx = work.getContext("2d", { alpha: false, willReadFrequently: true });
    wctx.fillStyle = "#fff";
    wctx.fillRect(0, 0, work.width, work.height);
    await page.render({ canvasContext: wctx, viewport: wide }).promise;

    const text = await page.getTextContent();
    // The notes, where the page is music rather than a chord chart.
    //
    // Some charts draw their notes instead of setting them, so the drawing
    // is read as well as the text. That is the only way in for anything
    // built by jsPDF, which is what SongSelect hands a worship team.
    let staves = null;
    // First, the page moving itself. wctx holds the page as it was drawn,
    // which is the one thing the file cannot say: which of the three a
    // sign is lives in its shape. So it is read off here, before the
    // moved page is drawn over it.
    let byDrawing = null;
    if (state.bytes && BY_DRAWING) {
      const { glyphsOf } = await loadStaffShift();
      const im = wctx.getImageData(0, 0, work.width, work.height);
      byDrawing = await movedPage(n, transposeBy, wide.height / big, wide.width / big,
        glyphsOf(text, wide.height / big),
        { data: im.data, width: im.width, height: im.height, scale: big });
    }
    let shot = null;
    if (byDrawing?.page) {
      wctx.fillStyle = "#fff";
      wctx.fillRect(0, 0, work.width, work.height);
      await byDrawing.page.render({ canvasContext: wctx, viewport: wide }).promise;
      staves = { perStaff: byDrawing.report.perStaff, notes: byDrawing.report.moved, vector: true };
    } else try {
      const { transposePage, shapesOf, pictureOf } = await loadStaffShift();
      const ops = await page.getOperatorList();
      const shapes = shapesOf(ops, pdfjsLib.OPS, wide.height / big);
      shot = pictureOf(ops, pdfjsLib.OPS, wide.width / big, wide.height / big);
      // Recorded here as well as on a plain draw. A score Volti opens
      // already in another key never takes the plain path at all, so
      // without this nothing ever learns the file is a photograph.
      notePicture(n, shot);
      /**
       * And a better reading of it, where the page is a photograph.
       *
       * `shot` is not a guess: it is non-null only when this page was
       * drawn from a picture, which is the file saying so. On such a
       * page Volti's own reading finds about a third of the notes, so
       * the model is offered — once — and what it says is handed to the
       * move as the marks to carry and the clefs to put a key signature
       * after.
       */
      let told = null;
      if (shot && transposeBy && remembered(MODEL_SAID) === "yes") {
        told = await readPageWithModel(n, wctx, big);
      }
      staves = transposePage(wctx, big, text, wide.height / big, transposeBy, shapes,
        printedKey, shot?.fine ?? null,
        told
          ? { carry: true, marks: told.marks, fronts: told.fronts, mask: told.mask }
          : {});
      staves = told
        ? { ...staves, read: told.heads, readOn: told.on, readMs: told.ms }
        : { ...staves, readWhy: readTrouble.get(n) ?? null };
    } catch (err) {
      // A page the stave reader cannot cope with is a page whose chords
      // still move. It was a chord chart a moment ago and it is one now.
      staves = null;
      staffTrouble = `page ${n}: ${err?.message ?? err}`;
    }

    // And the chords, which have always moved on their own. After the notes,
    // because the stave's band is redrawn in that pass and the chord symbols
    // sit inside it — pinned, so they come back where they were, which is
    // where the new ones have to go.
    //
    // Which spelling: the key signature the stave reader found, when it
    // found one, because that is printed evidence. Only when there is no
    // stave to read does the key get inferred from the chords themselves.
    //
    // findMarks, not findChords: the capo line is painted with them, because
    // a chart whose chords moved and whose capo did not is a chart in two
    // keys at once — the staff in the new one, the guitar in the old.
    if (!chordsByPage.has(n)) chordsByPage.set(n, findMarks(text));
    const sig = staves?.perStaff?.[0]?.toSignature;
    const flats = sig ? sig.kind === "flat" : spelling(keyChord, transposeBy);
    const chords = placeChords(wctx, chordsByPage.get(n), transposeBy, flats, big,
      staveRules(staves, big));
    /**
     * And a page where nothing moved is put back the way it was printed.
     *
     * A key signature is a label. Rewriting one on a page whose notes and
     * chords all stayed where they were does not move the music: it tells
     * the player the music is in a key it is not in, which is worse than
     * doing nothing, because doing nothing is at least honest. On the
     * hymn the worship team sent — a photograph coarse enough that every
     * notehead and every symbol was left alone — the only thing a key
     * change did was put fresh sharps at the head of each stave.
     *
     * So when the move comes back with no note moved, no chord written
     * over and no symbol replaced, the page is drawn again from the file
     * and the panel says why.
     */
    /**
     * And a page that would come out in two keys at once is put back too.
     *
     * On a photograph a chord symbol is ink, and some of it cannot be
     * made out. Each one that cannot is left exactly as printed, which
     * is right for that symbol and ruinous for the page: the hymn the
     * worship team sent, asked for a semitone up, came back with seven
     * symbols in B flat and ten still in A, side by side along the same
     * line — Bb, E/G#, Ab, Cm7, Esus4, F. A chart in one key a player
     * can read. A chart in two a player cannot, and has no way of
     * knowing which half to trust.
     *
     * A line in the band saying ten were left is not enough, and was
     * not: the page looks moved.
     *
     * Under a move of any size every chord symbol on the page changes,
     * so one left behind is one too many. The whole page goes back to
     * what was printed, and the panel points at reading it as music,
     * which sets the page again instead of painting over it.
     */
    const stranded = transposeBy ? (staves?.left ?? 0) : 0;
    let undone = null;
    if (transposeBy && stranded && (chords || staves?.inked)) {
      wctx.fillStyle = "#fff";
      wctx.fillRect(0, 0, work.width, work.height);
      await page.render({ canvasContext: wctx, viewport: wide }).promise;
      undone = `${stranded} chord symbol${stranded > 1 ? "s" : ""} could not be`
        + ` rewritten, so the page is left as printed rather than set in two`
        + ` keys at once  ·  read it as music instead`;
    } else if (transposeBy && !chords && !(staves?.notes) && !(staves?.inked)) {
      wctx.fillStyle = "#fff";
      wctx.fillRect(0, 0, work.width, work.height);
      await page.render({ canvasContext: wctx, viewport: wide }).promise;
      undone = "Nothing on this page could be moved";
    }
    // And what became of the accidentals, which is the one part of a move
    // that cannot be checked by looking at a photograph of a phone: a flat
    // and a natural are four pixels apart at the size a page is shown.
    // Kept per page, not just for the last one drawn. The page a reader is
    // looking at is not the last page drawn: the next one is made ready
    // behind it, so a line about "the last page" is a line about the page
    // nobody is looking at. Which is what happened.
    const signs = (staves?.perStaff ?? []).flatMap((st) => st.signs ?? []);
    signsByPage.set(n, {
      found: signs.length,
      rewritten: signs.filter((a) => a.handled && a.to !== a.was).length,
      // And where each one is across the page, so a mark on the glass can
      // be matched to a mark in here.
      // Grouped by stave and not cut to a round number. Flattened and
      // sliced, the first stave's rejects filled the list and the stave
      // the question was about never got a word in.
      dropped: (staves?.perStaff ?? [])
        .map((st, i) => ((st.dropped ?? []).length ? `s${i}[${st.dropped.join(" ")}]` : ""))
        .filter(Boolean),
      list: signs.slice(0, 10).map((a) =>
        `${Math.round(a.x)}:${a.letter ?? "?"}${a.was > 0 ? "#" : a.was < 0 ? "b" : "n"}`
        + `->${a.handled ? (a.to > 0 ? "#" : a.to < 0 ? "b" : "n") : "left"}`),
    });
    // Which engine moved it, and why not the other one — the single most
    // useful line in a report from a phone, because the two fail in
    // completely different ways and look the same in a photograph.
    //
    // Per page, for the same reason the signs are: the last page drawn is
    // not the page anybody is looking at. The next one is made ready
    // behind it, so a line about "the last move" is a line about the page
    // nobody can see — which is exactly what it said when asked.
    movedByPage.set(n, { by: staves?.vector ? "drawing" : "painting", why: byDrawing?.why ?? null });
    lastMove = {
      notes: staves?.notes ?? 0,
      // On a photograph the chord symbols are ink, and the only count of
      // them is the one the mover kept while it wrote them over.
      chords: chords || (staves?.inked ?? 0),
      left: staves?.left ?? 0,
      perSpace: staves?.perSpace ?? null,
      shotW: shot?.w ?? null,
      // What the model made of this page, for the report: a page that
      // came back wrong is a page where the first question is whether
      // the notes were found at all.
      read: staves?.read ?? null,
      readOn: staves?.readOn ?? null,
      readWhy: staves?.readWhy ?? null,
      readMs: staves?.readMs ?? null,
      key: staves?.perStaff?.[0]?.toKey ?? null,
      ...movedByPage.get(n),
    };
    // A page that was put back moved nothing and is in the key it was
    // printed in, whatever the mover managed before it was put back.
    if (undone) lastMove = { ...lastMove, notes: 0, chords: 0, inked: 0, key: null, undone };
    // The page has just been read, so what it is printed in is known for
    // nothing. The thumb's ladder wants it and would otherwise pay for a
    // render of its own.
    const printed = staves?.perStaff?.[0]?.fromKey ?? null;
    if (printed) {
      if (staffKeyFor !== state.scoreId) {
        staffKeyByPage.clear();
        staffChordsByPage.clear();
        staffInkByPage.clear();
        staffKeyFor = state.scoreId;
      }
      staffKeyByPage.set(n, printed);
      if (n === state.page) staffKey = printed;
    }
    // The draw that knows what moved. Anything the band has to say about this
    // change has been waiting for it.
    drawPending = false;
    showKey();

    if (work !== canvas) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(work, 0, 0, canvas.width, canvas.height);
      work.width = work.height = 0;      // let the big one go now, not later
    }
  }
  page.cleanup();

  return { canvas, cssW: canvas.width / dpr, cssH: canvas.height / dpr };
}

function rasterizeCached(n) {
  // The key the player told it, too: every page drawn in the old answer
  // was drawn with the wrong signature at the front.
  const key = `${n}@${layoutKey()}@${transposeBy}@${printedKey ?? ""}@${asMusic ? "set" : "shot"}@${Math.min(3, window.devicePixelRatio || 1)}`;
  const hit = pageCache.get(key);
  if (hit) return Promise.resolve(hit);
  if (pending.has(key)) return pending.get(key);

  const job = rasterize(n)
    .then((entry) => {
      pageCache.set(key, entry);
      while (pageCache.size > MAX_CACHED_PAGES) {
        pageCache.delete(pageCache.keys().next().value);
      }
      return entry;
    })
    .finally(() => pending.delete(key));

  pending.set(key, job);
  return job;
}

async function showPage(n) {
  if (!state.doc) return;
  const token = ++showToken;

  const entry = await rasterizeCached(n);
  if (token !== showToken) return; // a newer turn already won

  el.scoreCanvas.width = entry.canvas.width;
  el.scoreCanvas.height = entry.canvas.height;
  el.scoreCanvas.style.width = `${entry.cssW}px`;
  el.scoreCanvas.style.height = `${entry.cssH}px`;
  el.scoreCanvas.getContext("2d", { alpha: false }).drawImage(entry.canvas, 0, 0);
  sizeClip(entry);

  // The marks belong to the page, so they arrive with it.
  sizeInk(entry);
  redrawInk();
  renderCues();

  // The next page is what a turn will need; the previous one is what a mistaken
  // turn has to fall back to. Both are worth having ready.
  if (n + 1 <= state.pageCount) rasterizeCached(n + 1).catch(() => {});
  if (n - 1 >= 1) rasterizeCached(n - 1).catch(() => {});
}

// ============================================================
// Changing key by hand
//
// A worship set goes up a tone for the last chorus, and that happens while
// both hands are busy and the Setup panel is three taps away. A thumb held up
// to the camera is the one signal a player can give mid-song without stopping.
//
// It is held to a stricter standard than a page turn, because it costs more
// to get wrong: a page turned by mistake is turned back, while a key changed
// by mistake rewrites every chord on the stand mid-chorus. So it has to be
// held, it has to be let go of before it counts again, and the band across
// the screen says what happened and undoes it on a tap.
// ============================================================

const THUMBS_KEY = "autopage-thumbs";

// A third of the face's rate, not a fifth.
//
// The rate is latency as much as it is sampling. At six readings a second
// the thumb can be up for 167ms before the first one sees it, and up to
// another 167ms passes before the reading that notices the hold has
// finished — so half a second of holding was up to five sixths of a second
// of standing there, which is what "a bit long" was. Ten readings cut both
// ends to 100ms. The face model still has the camera thirty times a second
// and that is the work that must not be disturbed, so the cost is measured
// in thumbs-cost rather than assumed.
const HAND_FPS = 10;

// How often that is taken, and from where, is set with GESTURE_FPS below.

// A third of a second, held.
//
// Short enough not to be a wait and long enough that a hand passing through
// the frame is not a request: a thumb has to be recognised at full
// confidence for the whole of it, and a hand in motion is not. With the rate
// above, the whole gesture is about half a second from raising the thumb to
// the key moving, where it used to be closer to a second.
const THUMB_HOLD_MS = 350;
const THUMB_CONFIDENCE = 0.7;
// A blink in the recogniser is not a hand going away.
//
// The hold was reset by any single frame that did not see a thumb at full
// confidence, and the hand runs at 6fps, so holding for half a second meant
// three consecutive clean reads. A recogniser looking at a hand that is
// moving even slightly does not give three clean reads in a row reliably,
// and the thumb then had to be held for far longer than half a second to
// land — which is exactly how it felt to use. The same lesson as the tilt:
// measure the gap in milliseconds, not in frames.
const THUMB_GAP_MS = 400;

// Up is a tone and down is a semitone, which is lopsided on purpose. Going up
// for the last chorus is a tone almost every time — D to E — so asking for it
// twice would be asking twice for the only thing anybody wants. Coming back
// down is rare, and when it happens it is a smaller correction.
const THUMB_UP = 2;
const THUMB_DOWN = -1;

// Except from E and from B, where up a tone lands in F# and C#: six and seven
// sharps, keys nobody hands a band on a Sunday. Those two are where the scale
// has its own semitone — E to F, B to C — so a thumb follows the scale rather
// than the interval, and the ladder up reads C D E F G A B, all of them keys
// somebody can actually read at speed.
//
// Read off the key *signature*, not the tonic. A chart in E minor carries one
// sharp, which is G major's signature, and up a tone from it is A — three
// sharps, perfectly ordinary. Measured from the tonic instead, E minor looked
// like E major and the thumb "escaped" to F minor: four flats, which is the
// harder key and the opposite of what this rule is for. Reported as
// "조옮김 thumbs up이 흰건반으로 가기로 했었는데 지금 반키씩 올리는데?", from
// a chart where the very first thumb moved a semitone.
//
// So the ladder in a minor key runs Am Bm C#m Dm Em F#m G#m — the relative
// minors of those same white notes, which is the same ladder seen from three
// semitones down.
const SEMITONE_FROM = new Set([4, 11]); // signatures of E and B

/**
 * Which key signature the music is in now, as a pitch class.
 *
 * The stave's own key signature first, because it is printed evidence: a run
 * of accidentals between the clef and the first note, put there by whoever
 * engraved the page. The chords are the fallback, and they are a guess from
 * the first symbol on the page — which is what every score with no chord
 * symbols on it had to make do with, so a thumb on a piano part stepped a
 * tone from an assumed C whatever it was really in.
 */
function keyPitch() {
  return signaturePitch(staffKey ?? keyChord ?? "", transposeBy);
}

/**
 * Read the page's key signature without moving anything.
 *
 * It costs a render at three pixels to the point, which is what the reading
 * needs, so it is done once per page and only for somebody who has switched
 * the thumb on — pressing + and − does not need it, because the step is
 * always a semitone there.
 */
const staffKeyByPage = new Map();
/** What the page names over its staves, and where its bar lines stand. */
const staffChordsByPage = new Map();
/**
 * And which of those readings came off the page's own chord symbols.
 *
 * The printed-key picker is for a page that cannot say what key it is in.
 * A photograph whose first chord reads as an A has said so, as plainly as
 * a page ever says it, and asking anyway reads as not having looked.
 */
const staffInkByPage = new Map();
let staffKeyIsInk = false;
/**
 * And what the picture gave up when it was read, for the report.
 *
 * A page that comes back having moved nothing has failed somewhere
 * between being a picture and being a stave, and there is no way to tell
 * from the outside where. How big it was read, how many staves it gave
 * up as it stands and after cleaning, and how much writing stands above
 * them: that is the whole of it, and it is already worked out.
 */
let lastPicture = null;
let staffKeyFor = null;      // the score those readings belong to
let staffKey = null;         // the current page's, as a key name
let staffKeyRun = null;      // the reading in flight, if there is one
let staffKeyReads = 0;       // how many pages have been read, for a test

/**
 * Later, and only once.
 *
 * The reading is a render of the page at three pixels to the point, which is
 * tens of milliseconds of the one thread the camera also starts on. Asked
 * for from render() it was asked for again on every call that reached it —
 * including the camera's own retry, which calls render() when it fails. The
 * camera stayed on "Starting the camera…" while the main thread read the
 * page over and over.
 *
 * So it waits for a gap, and there is never more than one of it.
 */
function readStaffKeySoon() {
  if (!state.doc || staffKeyRun) return;
  // The ladder wants this; so does the key readout, when the chords have
  // not got an answer and the staves are the only thing that has.
  if (!thumbsOn && keyChord) return;
  // Not while the camera is getting up. An idle callback with a timeout
  // fires whether or not the thread is actually idle, and the thread the
  // camera starts on is this one.
  if (starting) {
    setTimeout(readStaffKeySoon, 1500);
    return;
  }
  if (staffKeyFor === state.scoreId && staffKeyByPage.has(state.page)) return;
  const go = () => readStaffKey().catch(() => {});
  if (typeof requestIdleCallback === "function") requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 1200);
}

async function readStaffKey(n = state.page) {
  if (!state.doc) return null;
  // Queue behind the one in flight rather than answering with the last
  // page's key, which is what a caller asking for this page would get.
  if (staffKeyRun) await staffKeyRun.catch(() => {});
  if (staffKeyFor !== state.scoreId) {
    staffKeyByPage.clear();
    staffChordsByPage.clear();
    staffInkByPage.clear();
    staffKeyFor = state.scoreId;
  }
  if (!staffKeyByPage.has(n)) {
    let done;
    staffKeyRun = new Promise((ok) => { done = ok; });
    let found = null;
    let read2Ink = null;
    staffKeyReads++;
    const work = document.createElement("canvas");
    try {
      const page = await state.doc.getPage(n);
      const vp = page.getViewport({ scale: READ_SCALE });
      work.width = Math.max(1, Math.floor(vp.width));
      work.height = Math.max(1, Math.floor(vp.height));
      const g = work.getContext("2d", { alpha: false, willReadFrequently: true });
      g.fillStyle = "#fff";
      g.fillRect(0, 0, work.width, work.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      const { transposePage, shapesOf, pictureOf, CARRIABLE } = await loadStaffShift();
      const tall = vp.height / READ_SCALE;
      const ops = await page.getOperatorList();
      const shapes = shapesOf(ops, pdfjsLib.OPS, tall);
      const shot = pictureOf(ops, pdfjsLib.OPS, vp.width / READ_SCALE, tall);
      // Nought semitones: everything is found and nothing is moved. It draws
      // the signature it already had, onto a canvas nobody will ever see.
      const read = transposePage(g, READ_SCALE, await page.getTextContent(), tall, 0,
        shapes, null, shot?.fine ?? null);
      // The staves first, then the page's own chord symbols: a signature
      // this could read is the page saying so outright, and a first chord
      // is the page saying so the way a player reads it.
      found = read?.perStaff?.[0]?.fromKey ?? read?.inkKey ?? null;
      // The same reading, kept: what the page names over its own staves
      // and where its bar lines stand, both in the page's units.
      staffChordsByPage.set(n, read?.chords?.length
        ? { chords: read.chords, bars: read.bars ?? [], at: read.scan?.at ?? [] }
        : null);
      read2Ink = read?.inkKey ?? null;
      lastPicture = {
        w: work.width, h: work.height,
        shot: shot ? `${shot.w}\u00d7${shot.h}` : null,
        fine: shot?.fine ?? null,
        dpi: shot?.dpi ?? null,
        perSpace: read?.perSpace ?? null,
        // The one number that decides whether a photograph can be moved at
        // all. Below it the stave's own ink is not carried and only the
        // noteheads are nudged, which is a different thing from the page
        // not being read — and from the outside the two look the same.
        coarse: read?.perSpace != null && read.perSpace < CARRIABLE,
        staves: read?.staves ?? null,
        cleaned: read?.scan?.staves?.length ?? null,
        straightened: read?.scan?.straightened === true,
        unbent: read?.unbent ?? null,
        words: read?.scan?.words?.length ?? null,
        why: read?.why ?? null,
      };
      page.cleanup();
    } catch (err) {
      found = null;
      lastPicture = { w: work.width, h: work.height, threw: String(err?.message ?? err) };
    }
    work.width = work.height = 0;
    staffKeyByPage.set(n, found);
    staffInkByPage.set(n, Boolean(read2Ink) && found === read2Ink);
    staffKeyRun = null;
    done();
  }
  staffKey = staffKeyByPage.get(n);
  staffKeyIsInk = staffInkByPage.get(n) === true;
  // The readout asked before this knew, and will not ask again.
  if (n === state.page) showKey();
  return staffKey;
}

function thumbUpSteps() {
  const pitch = keyPitch();
  return pitch !== null && SEMITONE_FROM.has(pitch) ? 1 : THUMB_UP;
}

let thumbsOn = false;
let recognizer = null;
let thumbWhich = 0;
let thumbSince = 0;
let thumbLatched = false;
let thumbLastSeen = -Infinity; // when a thumb was last read at full confidence
/**
 * When any hand at all was last found, thumb or not.
 *
 * "no hand" answers one question and raises another: a thumb held up for ten
 * seconds and a camera nobody is in front of read exactly the same. The age
 * of the last hand tells them apart — it is the difference between a hand the
 * detector cannot find and a hand it found but did not call a thumb, and that
 * is the difference between moving your hand and giving up on the feature.
 */
let handSeenAt = -Infinity;

/**
 * What the hand is doing, in words, for the diagnostics line.
 *
 * A gesture nobody can watch failing is a gesture nobody can report. The face
 * side has said its numbers out loud from the beginning, and that is how
 * every problem with it was found; this had nothing, and the first thing it
 * produced was "I ticked the box and nothing happens", which is unanswerable.
 */
let handReport = "off";

/**
 * Frames the hand recogniser actually read.
 *
 * Not for the diagnostics line — `handReport` says all a player needs. This
 * exists because `thumbsOn` being true proves only that the box is ticked,
 * and the cost test spent a release measuring a recogniser that was created
 * and then never asked to look at anything, on a score with no chords to
 * move. A count of frames is the one thing that cannot be true while the
 * loop is idle.
 */
let handFrames = 0;

/**
 * The model is 8MB and most people will never ask for this.
 *
 * Fetched when the setting is switched on and not before, the same bargain
 * the face model gets. The service worker keeps it in the cache that is never
 * swept, so it is downloaded once and then belongs to the device.
 */
async function startHands() {
  if (recognizer) return;
  // The camera has to be running before there is anything to watch. Returning
  // quietly here is what made "I ticked the box and nothing happens" into a
  // thing with no explanation anywhere. It says so now, and the camera
  // starting later turns it on, because startGesture asks again.
  if (!landmarker) {
    handReport = "waiting for the camera";
    return;
  }
  handReport = "loading the hand model…";
  const { GestureRecognizer, FilesetResolver } =
    await import("./vendor/mediapipe/vision_bundle.js");
  const fileset = await FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm");
  recognizer = await GestureRecognizer.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: "./vendor/mediapipe/gesture_recognizer.task" },
    runningMode: "VIDEO",
    numHands: 1,
    // Below MediaPipe's own 0.5 defaults, on purpose.
    //
    // Those defaults assume a hand that somebody is holding up to a webcam.
    // This one is on a music stand: the camera is framed for a face at arm's
    // length, and the thumb arrives at the edge of that picture, small and
    // often half out of it. The phone reported "no hand" — not a weak thumb,
    // no hand at all — while a thumb was being held up, which is the palm
    // detector declining to fire rather than the classifier being unsure.
    //
    // Whether a hand is a hand is not the judgement this app needs to be
    // strict about: THUMB_CONFIDENCE still wants 0.7 on the gesture itself,
    // and the third of a second of holding is still the real guard. Finding
    // the hand in the first place is where being generous costs nothing.
    minHandDetectionConfidence: 0.3,
    minHandPresenceConfidence: 0.3,
    minTrackingConfidence: 0.3,
  });
  handReport = "watching";
}

function stopHands() {
  handReport = "off";
  recognizer?.close();
  recognizer = null;
  thumbWhich = 0;
  thumbLatched = false;
}

function onHandFrame() {
  if (!recognizer || el.camPreview.readyState < 2) return;
  // There used to be nothing to move on a score with no chord symbols, so
  // this did not pay to look at one. The notes move now, and a score with no
  // chord symbols is most of the music anybody practises.
  try {
    const result = recognizer.recognizeForVideo(el.camPreview, performance.now());
    handFrames++;
    handSignal(result?.gestures?.[0]?.[0], performance.now());
  } catch (err) {
    // Same reasoning as the face loop: this runs on a timer and would
    // otherwise fail silently several times a second.
    handReport = `hand error: ${err.message}`;
    console.warn("hand frame failed:", err.message);
  }
}

/**
 * Decide on one reading of the hand.
 *
 * Split out so a test can hand it gestures directly. A thumb in front of a
 * headless camera is not a thing that can be arranged, and the part worth
 * testing is the holding and the latching rather than whether Google's model
 * knows a thumb when it sees one.
 */
/**
 * The hand's state, for the end of the diagnostics line.
 *
 * Always, not only once it is switched on. Showing it only while it was on
 * meant an empty space answered two different questions — "you have not
 * turned this on" and "you turned it on and it is broken" — and the second
 * one is the one somebody is looking at the panel to ask. One short line
 * ends that for good; the rest of this readout is four lines of numbers
 * already.
 */
/**
 * Put the gesture's state on the panel when nothing else will.
 *
 * The diagnostics line is written by the frame loop, so while the loop is not
 * running it says whatever it said last — which, when the loop never started,
 * is nothing at all. The one state somebody most needs to read is the one
 * state that had no way of being written.
 */
function showGestureState() {
  if (!el.gestureAsym || gestureTimer) return;
  el.gestureAsym.textContent = gestureLine().trim() + handLine();
}

/** Whether the gesture is running at all, for the diagnostics line. */
function gestureLine() {
  if (gestureTimer) return "";
  // How long it has been starting, not just that it is. "Starting the
  // camera…" looks the same at one second and at forty, and the difference
  // between those two is the whole question of whether anything is wrong.
  if (starting) return `\ngesture  starting the camera… ${Math.round((Date.now() - startedAt) / 1000)}s`;
  if (!gestureWanted) return "\ngesture  not running — tap Allow, or the sides to turn pages";
  // No denominator any more: it keeps trying, so there is nothing to count
  // towards. It used to read "(5/5)" and sit there for ever.
  return `\ngesture  not running — trying again (attempt ${retries})`;
}

function handLine() {
  if (thumbsOn) return `\nhand  ${handReport}${handAge()}`;
  return '\nhand  off — tick "Thumbs up or down to change key" in the score menu';
}

/**
 * How long it has been since the camera found a hand, and how much it has
 * looked. Both are the questions "no hand" cannot answer by itself.
 */
function handAge() {
  if (!handFrames) return " — nothing read yet";
  if (handSeenAt === -Infinity) return `, none yet in ${handFrames} reads`;
  const ago = Math.round((performance.now() - handSeenAt) / 1000);
  return ago < 1 ? `, in frame now (${handFrames} reads)` : `, last seen ${ago}s ago`;
}

function handSignal(gesture, now) {
  if (gesture) handSeenAt = now;
  const seen = gesture ? `${gesture.categoryName} ${gesture.score.toFixed(2)}` : "no hand";

  const name = gesture && gesture.score >= THUMB_CONFIDENCE ? gesture.categoryName : null;
  const want =
    name === "Thumb_Up"
      ? thumbUpSteps()
      : name === "Thumb_Down"
        ? THUMB_DOWN
        : 0;

  if (!want) {
    // A gap this short is the recogniser blinking, not the hand coming down:
    // the hold carries on across it.
    // Not negative: a clock that has gone backwards is not a thumb seen a
    // moment ago, and reading it as one leaves the latch stuck down so the
    // next thumb never counts.
    const since = now - thumbLastSeen;
    if (thumbWhich && since >= 0 && since < THUMB_GAP_MS) {
      handReport = `${seen} — still holding`;
      return 0;
    }
    // The hand has to go away before another one counts. Without this a thumb
    // held up while somebody thinks about it walks the key up a tone every
    // second or so.
    const short = gesture && gesture.score < THUMB_CONFIDENCE;
    handReport = short ? `${seen} — needs ${THUMB_CONFIDENCE}` : seen;
    thumbWhich = 0;
    thumbLatched = false;
    return 0;
  }

  thumbLastSeen = now;
  if (Math.sign(want) !== Math.sign(thumbWhich)) {
    thumbWhich = want;
    thumbSince = now;
    handReport = `${seen} — holding`;
    return 0;
  }
  if (thumbLatched) {
    handReport = `${seen} — counted, put your hand down`;
    return 0;
  }
  // The picture is still settling — auto-exposure moving, the hand model on
  // its first frames — so this is harder to set off too. Held longer, not
  // refused: somebody who means it can still insist.
  const needs = now < settleUntil ? Math.round(THUMB_HOLD_MS * SETTLE_HOLD_X) : THUMB_HOLD_MS;
  if (now - thumbSince < needs) {
    handReport = `${seen} — held ${Math.round(now - thumbSince)}/${needs}ms`;
    return 0;
  }

  thumbLatched = true;
  handReport = `${seen} — ${want > 0 ? "+" : ""}${want}`;
  // Whatever is on the page. A thumb used to be refused on a score with no
  // chord symbols on it, which since the notes started moving is most of the
  // music anybody practises — the hand was seen, counted, and then told
  // there was nothing to move.
  setKeyShift(transposeBy + want);
  return want;
}

/** Turn it on or off, and remember which. */
async function setThumbs(on) {
  thumbsOn = on;
  remember(THUMBS_KEY, on ? "1" : null);
  if (!on) {
    stopHands();
    return;
  }
  try {
    setProgress("Getting the hand model…");
    await startHands();
    // `startHands` returns quietly when the camera is not up yet, and
    // clearing the line here left the player with a ticked box and no word
    // of any kind — the same "I ticked it and nothing happens" this feature
    // has produced twice. It says which it is now. The camera starting later
    // turns it on by itself, so this is a wait, not a failure.
    setProgress(recognizer ? "" : "Thumbs are on — they start when the camera does.");
    // What the page is in, so the first thumb steps to the right place
    // rather than a tone from an assumed C. In a gap, after the camera.
    readStaffKeySoon();
  } catch (err) {
    setProgress(`Could not start hand detection — ${err.message}`, "problem");
    thumbsOn = false;
    if (el.thumbsOn) el.thumbsOn.checked = false;
  }
}

/**
 * Look for chord symbols, once, in the background.
 *
 * Page one only. It decides whether this score has chords worth offering to
 * move at all, and names the key they are in; the rest of the pages are read
 * when they are first drawn in another key, which is work nobody is waiting
 * on. A score with no chords never pays for any of this.
 */
async function scanForChords() {
  if (!state.doc) return;
  try {
    const page = await state.doc.getPage(1);
    const text = await page.getTextContent();
    const found = findChords(text);
    // The capo rides with the chords for painting but never for reading the
    // key: "Capo3 (G)" is not a chord, and this page's entry is the one the
    // painter uses — set here first, so leaving the capo out here left page
    // one's capo untouched while every other page's moved.
    const capo = findCapo(text);
    page.cleanup();
    chordsByPage.set(1, capo ? [...found, capo] : found);
    // Not found[0]. The first chord on a chart is the key often enough that
    // the gamble stood for a year, and then a C-major carol reported F.
    keyChord = keyFromChords(found.map((f) => f.text)) ?? found[0]?.text ?? null;
  } catch (err) {
    console.warn("no chords read:", err.message);
    keyChord = null;
  }
  showKey();
  // And then the rest of the chart, which is where the answer usually is.
  // Not awaited: the key is on screen already and this only ever improves it.
  scanRestForKey(state.scoreId).catch(() => {});
}

/** As many pages as are worth reading for a key. A chart, not a hymn book. */
const KEY_SCAN_PAGES = 24;

/**
 * The key, decided by the whole chart rather than by its first page.
 *
 * A major key and its relative minor own the same seven chords, so nothing in
 * the *set* can tell G from Em. The only evidence is where the chart begins
 * and ends — and the end of page one is not the end of the song. On "Holy
 * Forever", page one stops in the middle of the pre-chorus on Em7, so the one
 * signal that could decide it was pointing at the wrong chord and the chart
 * read as E minor. It is in G, and it ends on G.
 *
 * Reported as "이거 장조인데 g가되야하는데". Quite right, and from the chords
 * on page one alone there was no way to know.
 *
 * Nothing is cached here. The painter fills `chordsByPage` for itself, page
 * by page, as each one is drawn; this only wants the words.
 */
async function scanRestForKey(forScore) {
  const doc = state.doc;
  if (!doc || doc.numPages < 2) return;
  const texts = (chordsByPage.get(1) ?? []).map((c) => c.text);
  const last = Math.min(doc.numPages, KEY_SCAN_PAGES);
  for (let n = 2; n <= last; n++) {
    // The score can be closed or swapped while this is running.
    if (state.doc !== doc || state.scoreId !== forScore) return;
    const page = await doc.getPage(n);
    for (const c of findChords(await page.getTextContent())) texts.push(c.text);
    page.cleanup();
  }
  if (state.doc !== doc || state.scoreId !== forScore) return;

  const next = keyFromChords(texts);
  if (!next || next === keyChord) return;
  noteStart(`key read again over ${last} pages: ${keyChord} -> ${next}`);
  keyChord = next;
  showKey();
  // Only a transposed chart has anything painted that depends on this: the
  // spelling of the moved chords comes from the key they land in.
  if (transposeBy) await showPage(state.page);
}

/** Move the chords, and redraw whatever is on screen. */
async function setKeyShift(next) {
  const was = transposeBy;
  // Round, not clamped. A chord symbol is the same name twelve semitones up,
  // so there is no edge to stop at — and stopping at one meant thumbing up
  // from a chart in Ab walked as far as G and then refused, with the next key
  // up being A and perfectly reachable.
  transposeBy = next % 12;
  if (transposeBy === was) {
    bandIsNews = false;
    return;
  }
  if (state.scoreId) remember(KEY_OF(state.scoreId), transposeBy ? String(transposeBy) : null);
  // Held across the redraw, because the band is written where the page is
  // drawn — that is the only place that knows whether the notes moved, the
  // chords moved, or neither did.
  keyJustMoved = true;
  drawPending = true;
  try {
    /**
     * And the question about the model, before the redraw rather than
     * inside it.
     *
     * A card that goes up in the middle of a render holds the render: the
     * page is blank behind it and stays blank until somebody answers,
     * which is a hang with a button on it. Asked here, the page on screen
     * is the one in the old key and the card is over something.
     *
     * `photographed` is what the renders so far found in the file
     * itself: one picture covering the page and nothing else drawn.
     */
    if (transposeBy && await anyPhotograph()) await mayRead();
    showKey();
    sayCapo();
    await showPage(state.page);
    // A page already drawn in this key comes out of the cache without being
    // drawn again, so nothing up there spoke for it. Say it here instead,
    // from what that draw left behind.
    if (drawPending) {
      drawPending = false;
      showKey();
    }
  } finally {
    keyJustMoved = false;
    drawPending = false;
    bandIsNews = false;
  }
}

/**
 * When the capo cannot follow the chart.
 *
 * The shapes in brackets stay and the fret moves, which works until the fret
 * would be below the nut or somewhere nobody reaches. Then the chart and the
 * guitar disagree and there is nothing on the page to show it — which is the
 * whole fault this was written to stop, so it must not come back a fret
 * further along. Said once, when the key moves, like the key band itself.
 */
function sayCapo() {
  if (!transposeBy) return;
  const mark = (chordsByPage.get(1) ?? []).find((c) => c.capo);
  if (!mark || capoLine(mark.text, transposeBy)) return;
  setProgress(
    `"${mark.text}" cannot follow that key — a capo only goes from the nut ` +
    `to the ${CAPO_MAX}th fret, so the guitar shapes would have to change.`,
    "problem"
  );
  setTimeout(() => setProgress(""), 9000);
}

/**
 * How long the band stays, and why there are two of these.
 *
 * It was six seconds for everything, and it was shown again on every page
 * turn, because the line that writes it runs where the page is drawn — the
 * only place that knows what the move actually managed. So a transposed set
 * carried a box over the music nearly all the time: "키를 바꾸고 바꿨다는
 * notice가 너무 길게나옴 1초정도면 충분함."
 *
 * It now appears when the key moves and not when a page turns, and a move
 * somebody made with their own hand on the control needs only long enough
 * to read: they know what they just did, and the box is over the music.
 *
 * The longer one is for the cases where the band is not a confirmation but
 * news: a move that managed nothing, and a score that comes back still in
 * another key a day after it was put there. A thumb gets the short one like
 * everything else — "엄지로 바꿔도 1초만 나오면 됨" — because a thumb that
 * moved the key is a thumb that was seen, and the control is a tap away.
 */
const BAND_FOR_MS = 1200;
const BAND_NEWS_MS = 4000;
let bandTimer = null;
// Set while a key change is being drawn. The band belongs to the change, not
// to the state of being transposed.
let keyJustMoved = false;
/**
 * And whether the page that decides what it says has been drawn yet.
 *
 * What the band says — notes, chords, both or neither — is worked out where
 * the page is drawn, and the key changes before that happens. So the first
 * look at it was always taken against the *previous* move's result, which on
 * a fresh page is no result at all: "nothing nothing page가 처음에 잠깐 뜨는데
 * 필요없음". The band would say nothing moved, and then a moment later say
 * what had.
 *
 * Nothing is worth saying until the draw has said it.
 */
let drawPending = false;
// And whether what it has to say is news rather than confirmation.
let bandIsNews = false;

/**
 * Say what key the chords are in, for a moment after they move.
 *
 * It used to stay there for as long as the chart was transposed, on the
 * reasoning that somebody reading the melody while the band plays moved
 * chords is the one way this can do harm. In front of a real score for a
 * whole service that reads as clutter, which is its own kind of harm: a
 * warning nobody wants on screen is a warning they will turn the feature off
 * to be rid of.
 *
 * So it appears when the key changes — which is the moment an accidental
 * change needs taking back, and the moment the tap-to-undo is worth having —
 * and then goes. What is permanent is the Key control in the panel.
 */
function showKey() {
  readyCopy = null;
  showSaveMarked();
  showMarksSwap();    // which says what key the copy will come out in
  prepareMarkedSoon();
  if (!el.keyRow) return;
  // Any score, not only a chart with chord symbols on it.
  //
  // The notes move now, so a piano part with no chords in it has as much use
  // for this as a lead sheet does — and whether a page can be read is not
  // something to decide before anybody has asked. The band below says what
  // the move actually managed, which is the honest version of hiding the
  // control on a guess.
  const has = Boolean(state.doc);
  el.keyRow.hidden = !has;
  if (el.thumbsField) el.thumbsField.hidden = !has;
  if (has) {
    /**
     * What key the control is asking for, named — off the staves when
     * the chords cannot say.
     *
     * `keyChord` is read from the chord symbols as *text*, which a
     * photograph has not got. So on a photographed page the control knew
     * the printed key perfectly well while it stood at nought — it says
     * so, off `staffKey` — and the moment anybody pressed + it stopped
     * naming a key at all and showed a bare "+1". Press it twice and you
     * have "+2". The one page Volti could say most about said least.
     *
     * The staves' own reading is a key like any other and moves like
     * one: a page printed in A, asked for a semitone up, is asking for
     * B flat, and saying so is the difference between a control and a
     * counter.
     */
    const name = keyName(keyChord, transposeBy)
      ?? keyName(printedKey ?? staffKey, transposeBy)
      ?? (lastMove.key && transposeBy ? lastMove.key : null);
    const by = `${transposeBy > 0 ? "+" : ""}${transposeBy}`;
    /**
     * And the staves' own answer when the chords have none.
     *
     * The key here was read from the chord symbols, which a photograph
     * has not got, so a photographed score showed a dash until somebody
     * moved it — and then named a key, because moving it is what made it
     * read the page. The first thing anybody learnt about what the page
     * is printed in, they learnt from a page no longer printed in it,
     * and a key read wrongly only showed itself after the move it had
     * already spoilt. The staves are read anyway; this says what they
     * said.
     */
    el.keyNow.textContent = !transposeBy
      ? (keyName(keyChord, 0) ?? printedKey ?? staffKey ?? "—")
      : name ? `${name} (${by})` : by;
    // And the way back to the reading, for a photograph that has not had
    // one. Shown only where it would do something: a page the file says is
    // a picture, and a player who has not already said yes for good.
    const shot = photographed.get(state.page);
    if (el.keyReadRow) {
      el.keyReadRow.hidden = !(shot && remembered(MODEL_SAID) !== "yes");
    }
    // And the other way: read the page and print it again. Offered on any
    // photograph, whatever key it is in, because it is not a way of moving
    // this page — it is a different page.
    if (el.keySetRow) {
      el.keySetRow.hidden = !shot;
      if (el.keySet) {
        el.keySet.textContent = asMusic
          ? "Show the photographs again"
          : musicRead.size
            ? "Set this score as music"
            : "Read this score as music";
      }
    }
    if (el.keySetNote) {
      const got = musicRead.get(state.page);
      // The reading is of the whole score, so the panel speaks for the
      // whole score — how many pages were set, and which were not. A page
      // with no staves on it is a normal thing for a score to have, and a
      // reader should hear about it here rather than by turning to it.
      const read = musicRead.size;
      const missed = musicMissed.length
        ? ` Page${musicMissed.length === 1 ? "" : "s"} `
          + musicMissed.map((m) => m.split(" ")[1]).join(", ")
          + ` could not be read.`
        : "";
      const said = musicWhy
        ? `It could not be read as music — ${musicWhy}.`
        : asMusic && got
          ? `Set from a reading of ${read} page${read === 1 ? "" : "s"}`
            + `${got.setKey ? `, in ${got.setKey}` : ""}. `
            + (got.head ? "The title block is your photograph; the " : "The ")
            + `music below it was read and set again.`
            + (got.lyrics?.length
              ? ` The words are your photograph too, put back under the`
                + ` measures they were sung in.`
              : ` Anything written among the staves is not in it.`)
            + (got.chords
              ? ` Its ${got.chords} chord symbol${got.chords === 1 ? " is" : "s are"},`
                + ` read off the page.`
              : "")
            + (got.chordsLeft
              ? ` ${got.chordsLeft} more ha${got.chordsLeft === 1 ? "s" : "ve"} something`
                + ` on ${got.chordsLeft === 1 ? "it" : "them"} beyond the root — a seventh,`
                + ` a sus4 — which is not read, so ${got.chordsLeft === 1 ? "it is" : "they are"}`
                + ` left off rather than set down wrongly.`
              : "")
            + `${missed}`
        : asMusic
          ? `This page could not be read, so your photograph is what is on`
            + ` screen.${missed}`
        : read
          ? `Read in ${(musicMs / 1000).toFixed(0)} s. Your photographs are on screen.`
          : "";
      el.keySetNote.hidden = !(shot && said);
      el.keySetNote.classList.toggle("warn", Boolean(musicWhy));
      el.keySetNote.textContent = said;
    }
    /**
     * And what actually happened to this page, where it stays on screen.
     *
     * The band after a move says the same thing and is gone in four
     * seconds. That is right for news — somebody has just thumbed the
     * key and is looking at the page — and no use at all to somebody who
     * wants to know, a minute later, whether the reading ran. The
     * difference it reports is a third of the notes moving against
     * nearly all of them, which is not something to be told once in
     * passing.
     */
    if (el.keyReadNote) {
      const moved = transposeBy && lastMove.notes;
      el.keyReadNote.hidden = !(shot && moved);
      el.keyReadNote.textContent = !(shot && moved) ? ""
        : lastMove.readWhy
          ? `The reading could not run — ${lastMove.readWhy}.`
        : lastMove.read
          ? `Read by the model — ${lastMove.read} mark${lastMove.read === 1 ? "" : "s"}`
            + ` found${lastMove.readOn
              ? ` on the ${lastMove.readOn === "webgpu" ? "graphics card" : "processor"}`
              : ""}.`
          : "Moved without a reading — Volti found the notes itself.";
    }
    // The picker, for a page that has no chord symbols to be asked. A page
    // with chords answers from them and there is nothing to choose.
    if (el.keyPrintedField) {
      el.keyPrintedField.hidden = !has || Boolean(keyName(keyChord, 0)) || staffKeyIsInk;
      if (el.keyPrinted) el.keyPrinted.value = printedKey ?? "";
    }
  }
  if (!el.keyBand) return;

  const on = has && transposeBy !== 0 && keyJustMoved && !drawPending;
  // A band already up is kept up and brought up to date. The chords of a
  // score that opens transposed are read after the first page is drawn, so
  // the key it landed in is a second or two behind the band that names it —
  // and a page turn, which also lands here, must not take the band away from
  // the change that put it there.
  const refresh = !on && transposeBy !== 0 && !el.keyBand.hidden;
  if (!on && !refresh) {
    // Back in the printed key: there is nothing left for it to say.
    if (!transposeBy) {
      clearTimeout(bandTimer);
      el.keyBand.hidden = true;
    }
    return;
  }
  // What moved, in the order a reader would notice it.
  const what = lastMove.notes && lastMove.chords ? "Notes and chords"
    : lastMove.notes ? "Notes"
    : lastMove.chords ? "Chords"
    : null;
  const where = keyName(keyChord, transposeBy) ?? lastMove.key;
  /**
   * And a chord symbol this could not rewrite has to be said out loud.
   *
   * On a photograph a chord symbol is ink, and some of it cannot be made
   * out — a B with its own m joined to it, a symbol too faint to read.
   * Those are left exactly as printed, which is right, and silent, which
   * is not: four chords in the new key beside one in the old is read as
   * five chords in the new key, and the team plays the odd one wrong
   * without ever being told there was one.
   */
  const left = lastMove.left ?? 0;
  const but = left ? `  ·  ${left} chord${left > 1 ? "s" : ""} left as printed` : "";
  /**
   * And whether a model read the page, because on a photograph that is the
   * difference between most of the notes moving and a third of them.
   *
   * Silence here is what made a whole morning's work look like no work at
   * all: the page moved the old way, the card had never been offered, and
   * nothing on screen said which of the two had happened. A player cannot
   * be asked to tell 84 moved marks from 282 by eye.
   */
  const shotHere = photographed.get(state.page);
  const read = shotHere
    ? (lastMove.read ? `  ·  read by the model` : `  ·  moved without a reading`)
    : "";
  el.keyBand.textContent = what
    ? `${what}${where ? ` in ${where}` : ""}${read}${but}  ·  tap to undo`
    : `${lastMove.undone ?? "Nothing on this page could be moved"}  ·  tap to undo`;
  // A refresh leaves the clock where it is: the band belongs to the move that
  // put it there, and rewording it is not a new one.
  if (refresh) return;
  clearTimeout(bandTimer);
  el.keyBand.hidden = false;
  bandTimer = setTimeout(() => {
    el.keyBand.hidden = true;
  }, bandIsNews || !what ? BAND_NEWS_MS : BAND_FOR_MS);
}

/**
 * @param bytes  the PDF itself. Not a File: the same call has to serve a score
 *               being picked and one being restored from storage, and only the
 *               first of those has a File behind it.
 * @param name   for error messages.
 * @param startPage  where to land. Coming back to a score should come back to
 *               the page it was left on — a set is not always played from the
 *               top, and neither is a rehearsal.
 */
async function openScore(bytes, name, startPage = 1, id = null) {
  // pdf.js takes ownership of the buffer it is handed and leaves it detached,
  // so what goes to storage has to be a copy taken before it does.
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;

  state.doc = doc;
  // The file as it arrived. pdf.js is handed a copy and leaves that one
  // detached, so these are still here — and moving a page by its own
  // drawing needs the drawing, which only the file has.
  state.bytes = bytes;
  for (const m of moved.values()) m?.doc?.destroy?.();
  moved.clear();
  movedByPage.clear();
  // What straightening did belongs to the score it was done to. Volti
  // reopens the score it was last left on, so a map kept across scores
  // answers for the wrong one: the photograph's four staves were still
  // being reported after an engraved page had been opened over it.
  flattenedPages.clear();
  /**
   * And what the last score said is not what this one says.
   *
   * The key readout and the band are fed by the last reading and the
   * last move, and neither was cleared when a score was opened — so a
   * photograph opened after a page in E flat named E flat, for as long
   * as it took its own staves to be read, which is a second or two of
   * standing there saying something untrue about the page on the screen.
   */
  staffKeyByPage.clear();
  staffChordsByPage.clear();
  staffInkByPage.clear();
  // A reading belongs to the page it was read from, and so does the choice
  // to look at it rather than at the photograph.
  for (const got of musicRead.values()) got.head?.bitmap?.close?.();
  musicRead.clear();
  asMusic = false;
  musicWhy = null;
  musicMissed = [];
  staffKeyFor = null;
  staffKey = null;
  printedKey = id ? remembered(PRINTED_OF(id)) : null;
  lastMove = { notes: 0, chords: 0, left: 0, key: null };
  // Said out loud, or the readout keeps the old score's answer on the
  // screen: clearing what it is fed does not repaint what it shows.
  showKey();
  state.pageCount = doc.numPages;
  state.name = name;
  state.scoreId = id;
  state.page = Math.min(Math.max(startPage, 1), doc.numPages);
  state.measures.clear();

  // A key belongs to a score, not to the app: the next song in the set is a
  // different chart and starts where it was printed.
  chordsByPage = new Map();
  keyChord = null;
  staffKey = null;
  staffKeyByPage.clear();
  staffChordsByPage.clear();
  staffInkByPage.clear();
  staffKeyFor = id;
  readStaffKeySoon();
  transposeBy = Number(remembered(KEY_OF(id))) || 0;
  // A chart that comes back still transposed says so. That is not a
  // confirmation of something just done — it is news, a page at a time after
  // the set has moved on — so it is shown like the other news: for long
  // enough to read, and to take back.
  keyJustMoved = true;
  bandIsNews = true;
  drawPending = true;
  showKey();

  // A click at the last song's tempo over this song's chart is worse than no
  // click, and a jump to the new tempo mid-bar is worse than silence.
  metronome.stop();
  tempoArmed = false;
  metronome.setTempo(Number(remembered(BPM_OF(id))) || DEFAULT_BPM);
  metronome.setBar(Number(remembered(BEATS_OF(id))) || DEFAULT_BEATS);
  // A loop belonging to the song that was open must not be left running over
  // the one being opened: four bars at 60 means a passage, and the passage
  // just changed. Whatever was done is written down rather than discarded.
  if (practice.status().running) {
    metronome.stop();
    writeSession(practice.end());
  }
  let storedPlan = null;
  try {
    storedPlan = JSON.parse(remembered(LOOP_OF(id)) ?? "null");
  } catch {
    storedPlan = null; // a plan that will not parse is a plan to set again
  }
  // The length is not on the panel any more, so one saved earlier is not kept:
  // nobody could change it back.
  practice.reset({ ...storedPlan, bars: practice.DEFAULTS.bars });
  showLoop();
  showTempo();
  pageCache.clear();
  pending.clear();

  // Before the first page is shown, so a turn never lands on the last score's
  // marks — the strokes are the one thing here that must not outlive its PDF.
  await loadMarks(id);
  loadCues(id);
  // Anything that arrived while this score was shut. After loadMarks, so it
  // merges on top of what is stored rather than being overwritten by it.
  await takeParkedMarks(id).catch(() => {});
  // Filed by being opened, which is the only filing anybody will do at a
  // music stand. Not awaited: nothing on screen is waiting for it.
  fileInFolder(id).catch(() => {});
  setInking(false);

  // Not awaited. Nothing on screen waits on the title, and a score that opens
  // a beat later because its first page was being read for a name is a worse
  // app than one whose search box fills in a moment.
  titleSeen = { id: null, printed: null, credits: [], meta: null, why: "", others: [] };
  readTitle(doc, id).catch(() => {});

  el.scoreEmpty.hidden = true;
  el.scoreCanvas.hidden = false;
  if (el.inkCanvas) el.inkCanvas.hidden = false;
  el.nav.hidden = false;
  showChrome(true);

  // A page turner whose screen has gone dark is not a page turner. This is the
  // moment it starts to matter, so this is where it is asked for.
  keepAwake();
  watchWakeLock();
  // And this is the moment the gesture is about to be wanted. If the camera is
  // not already running, starting it here is what pulls the model down — while
  // there is still, presumably, a network.
  gestureWanted = true;
  if (!gestureTimer) beginWatching();

  // After the marks, because they are part of what has to stay on screen; last
  // of all, because everything above is a flag being set and this is a scan of
  // every page, and the controls should not wait behind it; and still before
  // the first page, because a page that resizes once it is already up is worse
  // than one that took a moment longer to arrive.
  pageTrim = trimFor(await measureTrim(doc).catch(() => null));

  await showPage(state.page);
  // The band has been written by now, by the draw that knows what moved.
  if (drawPending) {
    drawPending = false;
    showKey();
  }
  keyJustMoved = false;
  bandIsNews = false;
  render();
  storeThumb(id, doc); // not awaited: a picture for the chooser, not for now
  renderRecent();
  scanForChords(); // not awaited either: it only decides what the panel offers

  for (let n = 1; n <= doc.numPages; n++) {
    state.measures.set(n, await readPage(doc, n));
  }
  // The bar counts are not printed, and nor is the page count any more. They
  // are groundwork for turning on time; "measures: 49, 63" is a number a
  // player has to work out the meaning of and then has no use for, and "2
  // pages" is answered by turning the page. That a score is a scan is said
  // where it changes what somebody can do — the search offers say so when
  // there is no title to be read off the page.
  render();
}

// ============================================================
// Reading the score — from the PDF's drawing commands, not its pixels
//
// An engraved PDF is not a picture of a score, it is the instructions that drew
// one: staff lines are long horizontal strokes, barlines are vertical strokes
// exactly one staff tall. Counting measures is therefore a matter of reading
// the file, not recognising an image — no OMR, and nothing the player has to
// tell us. Scanned scores have none of this and fall back to manual.
// ============================================================

/** Multiply two PDF matrices, `outer` applied after `inner`. */
function matMul(outer, inner) {
  return [
    outer[0] * inner[0] + outer[2] * inner[1],
    outer[1] * inner[0] + outer[3] * inner[1],
    outer[0] * inner[2] + outer[2] * inner[3],
    outer[1] * inner[2] + outer[3] * inner[3],
    outer[0] * inner[4] + outer[2] * inner[5] + outer[4],
    outer[1] * inner[4] + outer[3] * inner[5] + outer[5],
  ];
}

/** Straight segments from a page's operator list, in page space. */
function extractSegments(ops) {
  const segs = [];
  const stack = [];
  let m = [1, 0, 0, 1, 0, 0];
  const at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn === pdfjsLib.OPS.save) stack.push(m.slice());
    else if (fn === pdfjsLib.OPS.restore) m = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === pdfjsLib.OPS.transform) m = matMul(m, ops.argsArray[i]);
    else if (fn === pdfjsLib.OPS.constructPath) {
      const [fns, args] = ops.argsArray[i];
      let a = 0;
      let cur = null;
      for (const op of fns) {
        if (op === pdfjsLib.OPS.rectangle) {
          // Some engravers draw barlines and staff lines as filled rectangles.
          const [x, y, w, h] = args.slice(a, a + 4);
          a += 4;
          segs.push(w > h ? [...at(x, y + h / 2), ...at(x + w, y + h / 2)]
                          : [...at(x + w / 2, y), ...at(x + w / 2, y + h)]);
        } else if (op === pdfjsLib.OPS.moveTo) {
          cur = at(args[a], args[a + 1]);
          a += 2;
        } else if (op === pdfjsLib.OPS.lineTo) {
          const next = at(args[a], args[a + 1]);
          a += 2;
          if (cur) segs.push([...cur, ...next]);
          cur = next;
        } else if (op === pdfjsLib.OPS.curveTo) {
          cur = at(args[a + 4], args[a + 5]);
          a += 6;
        } else if (op === pdfjsLib.OPS.closePath) {
          cur = null;
        }
      }
    }
  }
  return segs;
}

/** Group sorted staff-line positions into staves of five evenly spaced lines. */
function findStaves(ys) {
  const staves = [];
  for (let i = 0; i + 4 < ys.length; ) {
    const gaps = [];
    for (let k = 0; k < 4; k++) gaps.push(ys[i + k + 1] - ys[i + k]);
    const mean = gaps.reduce((a, b) => a + b, 0) / 4;
    if (mean > 0 && gaps.every((g) => Math.abs(g - mean) < mean * 0.2)) {
      staves.push({ top: ys[i], bottom: ys[i + 4], spacing: mean });
      i += 5;
    } else {
      i += 1;
    }
  }
  return staves;
}

/**
 * Measures drawn on one page, counted from the file's own barlines.
 * @returns {number|null} null when the page has no readable staves
 */
async function readPage(doc, n) {
  const page = await doc.getPage(n);
  const segs = extractSegments(await page.getOperatorList());
  page.cleanup();
  if (!segs.length) return null;

  const xs = segs.flatMap((s) => [s[0], s[2]]);
  const width = Math.max(...xs) - Math.min(...xs);

  const horizontal = segs.filter(
    (s) => Math.abs(s[3] - s[1]) < 1 && Math.abs(s[2] - s[0]) > width * 0.3
  );
  const ys = [...new Set(horizontal.map((s) => Math.round(s[1] * 10) / 10))].sort((a, b) => a - b);
  const staves = findStaves(ys);
  if (!staves.length) return null;

  const staffHeight = staves[0].bottom - staves[0].top;
  const verticals = segs.filter((s) => Math.abs(s[2] - s[0]) < 1);

  // Staves of one system share their barlines, so counting per staff counts
  // every barline twice on a piano score. Two staves belong to the same system
  // when a barline actually bridges the gap between them — a geometric guess at
  // the spacing gets this wrong, because the gap varies with what is engraved
  // in it.
  const systems = [{ top: staves[0].top, bottom: staves[0].bottom }];
  for (let i = 1; i < staves.length; i++) {
    const gapTop = staves[i - 1].bottom;
    const gapBottom = staves[i].top;
    const bridged = verticals.some((s) => {
      const lo = Math.min(s[1], s[3]);
      const hi = Math.max(s[1], s[3]);
      return lo <= gapTop + staffHeight * 0.1 && hi >= gapBottom - staffHeight * 0.1;
    });
    if (bridged) systems[systems.length - 1].bottom = staves[i].bottom;
    else systems.push({ top: staves[i].top, bottom: staves[i].bottom });
  }
  // PDF y grows upward, so the system highest on the page has the largest y.
  // Sorting ascending reads the score bottom-up.
  systems.sort((a, b) => b.bottom - a.bottom);

  let total = 0;
  for (const sys of systems) {
    // A system opens with a vertical rule joining its staves. It looks exactly
    // like a barline but closes no measure, so drop anything sitting on the
    // left edge of the staff lines.
    const leftEdge = Math.min(
      ...horizontal
        .filter((h) => h[1] >= sys.top - 1 && h[1] <= sys.bottom + 1)
        .map((h) => Math.min(h[0], h[2]))
    );
    const bars = verticals.filter((s) => {
      const lo = Math.min(s[1], s[3]);
      const hi = Math.max(s[1], s[3]);
      // Exactly one staff tall: shorter is a stem, and anything outside the
      // system belongs to a neighbour.
      return hi - lo > staffHeight * 0.9 && lo >= sys.top - 1 && hi <= sys.bottom + 1;
    });

    // A repeat sign is two strokes a hair apart but only one measure boundary.
    const merged = [];
    for (const x of bars.map((s) => s[0]).sort((a, b) => a - b)) {
      if (x < leftEdge + staffHeight * 0.1) continue;
      if (!merged.length || x - merged[merged.length - 1] > staffHeight * 0.15) merged.push(x);
    }
    total += merged.length;
  }

  return total || null;
}

// ============================================================
// Gesture — winking to turn
//
// A normal blink is symmetric and a wink is not, so the signal is the
// *difference* between the eyes rather than how shut either one is. That is
// what makes it survive the things that break absolute measures: glasses
// reflecting the screen, stage lighting, or someone squinting at a hard
// passage all affect both eyes together and cancel out of a difference.
//
// Right eye forward, left eye back. Back matters at least as much: it is the
// recovery path when a page turns at the wrong moment.
// ============================================================

// How long a wink lasts is personal, and it is not something that can be
// settled from outside someone's face: two rounds of guessing at it both came
// back too slow. Sampling runs fast enough that the required length is a
// setting rather than a constant, and a run of two frames is kept as the floor
// so a single glitched frame can never fire a turn.
const GESTURE_FPS = 30;

/**
 * One frame of vision per tick, with the hand taking every third.
 *
 * It used to have a timer of its own, which meant two MediaPipe graphs
 * reading the same video on the same thread whenever they happened to fire
 * together. Measured, once the cost was measured on a score that actually
 * has chords: the face loop fell from 29 frames a second to between 13 and
 * 17 — it roughly halved the work this app exists to do, and it did so
 * invisibly, because the test that was watching for exactly this ran on a
 * score with no chord symbols and so timed a recogniser that was never asked
 * to look at anything.
 *
 * Taking a face slot instead of adding to it bounds the total at one pass per
 * tick: the face is read 20 times a second rather than 13, the hand 10 times
 * as before, and neither waits on the other. 20 is enough to turn pages and
 * is a number chosen here rather than whatever contention leaves behind.
 */
const HAND_EVERY = Math.max(1, Math.round(GESTURE_FPS / HAND_FPS));
let visionTick = 0;
const GESTURE_COOLDOWN_S = 0.6;
// Bumped so the new default applies: a stored 70ms from when the goal was
// catching quick winks would defeat the point of asking for a deliberate one.
const HOLD_KEY = "autopage.winkHold2";
// Settled by trying it: 70ms caught things nobody meant, half a second was
// tiring to hold mid-piece, and 200ms is where it stops being noticeable. The
// gap gate and the per-direction thresholds are what keep a look down out, so
// duration only has to be longer than an accident.
let gestureHoldMs = 200;

/**
 * How long a tilt has to stay over before it counts, in milliseconds.
 *
 * Its own number, not the wink's. Measured, the two gestures are not telling
 * apart by dwell alone: a two hundred millisecond wink and a tilt flicked over
 * and released without pausing both read as exactly 200ms of held direction.
 * One of those is the gesture and the other is a head moving, so the dwell
 * that makes a tilt deliberate has to be longer than the one that makes a wink
 * deliberate. The setting in the panel says "Wink length" because that is what
 * it is.
 */
const TILT_HOLD_MS = 280;
// Which eye means forward is worked out from the image, but that reasoning has
// been wrong about enough conventions in this project to deserve an override
// that takes one click rather than another round trip.
let swapEyes = false;
let gestureMode = "wink"; // "wink" | "tilt"

// Head pose is measured but gates nothing. Turning the head hides part of one
// eye and the model reports that as closing, which is where the false turns
// come from — but two attempts to correct for it were designed against
// guesses rather than against a real face, and both made things worse. It is
// displayed instead, so the correction can be built from what actually
// happens rather than from what seemed likely.

const holdFrames = () =>
  Math.max(2, Math.round((gestureHoldMs * GESTURE_FPS) / 1000));

// Frames the wink is looked for over, and how many of them have to agree.
//
// Demanding every frame is fine over two of them and impossible over fifteen:
// landmark tracking drops a frame here and there, and at half a second that
// turned into never firing at all. The tolerance has to scale with the window,
// not stay at "one dropped frame".
const VOTE_FRACTION = 0.75;
// Kept for the harness, which still reports them; nothing decides on them any
// more. What a gesture has to clear is a duration, not a number of frames.
const holdWindow = () => holdFrames() + 2;
const requiredVotes = () => Math.max(2, Math.round(holdFrames() * VOTE_FRACTION));
// One eye fully shut against one fully open is 1.0 — but a wink that only half
// closes, which is what glasses and a tired face produce, is about 0.43, and a
// default of 0.45 rejected exactly that. Calibration replaces this with a
// figure measured on the face in front of the camera.
const DEFAULT_ASYM_THRESHOLD = 0.35;
const CALIBRATION_KEY = "autopage.wink";
// Stamped into a saved calibration. Its numbers only mean anything on the scale
// that produced them, and the eyelid-geometry scale is not the blink-score one.
// v3: the sides are decided from coordinates rather than from landmark names,
// so anything measured before this had a chance of being mirrored.
const CALIBRATION_SCALE = "eyelid-v3";
const SWAP_KEY = "autopage.winkSwap";
const MODE_KEY = "autopage.gestureMode";

// The head tilt, for faces the eyelids cannot be read on.
//
// A lens rim sits exactly where the lid contour is and reflections wash out the
// lower lid, so eyelid geometry is at its limit behind glasses — that is not a
// threshold that can be tuned, it is the measurement being obstructed. A tilt
// is geometry of a different kind: the angle of the line between the eyes. No
// lens is in its way, so it reads the same with glasses on or off, and it is
// the one gesture that does.
//
// It carries both directions on its own. Tilting to the player's right turns
// forward, to their left turns back — the eyebrows used to carry forward, and
// they are gone: a brow raise was a second scale to calibrate, a second thing
// to explain, and one that could only ever mean one of the two directions.
//
// Twelve degrees, down from seventeen, and the reason it can come down is a
// change in what the speed test means.
//
// A tilt also has to arrive quickly, because angle alone does not say whether
// it was meant. Nodding to the beat is pitch, and pitch does not change the
// angle between the eyes at all, so it is invisible here. Leaning the head over
// for expression does change it, and reaches the same angles a command does —
// but it drifts in over a second or more where a command arrives in about a
// third of one. Measured against both, inside a 300ms window: an expressive
// lean to 20 degrees over 1.5s moves 3.6 degrees, one to 25 over 2.5s moves
// 2.7, and a deliberate tilt moves 11 to 18.
//
// The mistake was asking that of *every* frame of the gesture. Past the angle
// AND still moving fast, for five frames running, is only satisfiable by
// overshooting — you have to be accelerating through seventeen degrees, so you
// end up at twenty-five, and it is the neck that pays. Reported as "tilt too
// far, head hurts", and it was the rule, not the number.
//
// Arriving quickly is a fact about how the head got here, not about what it is
// doing this instant. So the onset is latched: once the head has moved
// decisively away from level, that counts for the next 0.6s, and the frames
// after it only have to hold the angle. Flick it over and stop — which is what
// the gesture always looked like it was asking for.
const ROLL_THRESHOLD = 0.16; // radians, about 9 degrees from where the head rests
const ROLL_RATE = 0.14; // radians of change within 300ms, about 8 degrees
const ONSET_FRAMES = Math.round(0.6 * 30); // how long an onset stays good for
const ROLL_WINDOW_MS = 300; // the span ROLL_RATE is measured over

let landmarker = null;
let camStream = null;
let gestureTimer = null;

// Starting the camera, and keeping it started.
//
// Declared here with the rest of the gesture's state rather than beside the
// functions that use them: these are read by the diagnostics line and by
// openScore, both of which can run before the bottom of this file has been
// reached, and a let read before its declaration is a crash rather than an
// undefined.
let starting = null; // the attempt in flight, shared by every caller
let gestureWanted = false; // a score is open and nobody refused the camera
// Declared here rather than beside its wiring: `startGesture` reads it, and
// a const used above where it is written is one reload away from a
// temporal-dead-zone throw that only shows up on the unlucky path.
const PICKING_MS = 60000;
let pickingUntil = 0;
// A picker that really opened takes the focus away first. Without this,
// `focus` alone marks the picker finished the moment it opens — measured:
// the camera went down and came back up 150ms later, still behind the
// picker, which is the whole thing this was meant to avoid.
let lostFocusToPicker = false;
const pickingFile = () => Date.now() < pickingUntil;
let retries = 0;
let retryTimer = null;
// Four seconds was chosen for a camera that had failed to start, where the
// next try costs nothing and nobody is watching the clock. It is far too slow
// for the case that actually bites: somebody standing in front of a stand who
// has just come back to the app. Ten seconds of deadline plus four of waiting
// is fourteen before the second ask, and nobody waits fourteen seconds before
// deciding a thing is broken.
// Once the budget and the slack came down, this became the biggest term
// left: a stuck attempt is written off by the clock, and the clock is only
// consulted on a tick. A tick that does nothing is nearly free — it returns
// at once whenever the camera is running — so the interval is set by how
// long somebody should stand in front of a stand, not by thrift.
const RETRY_EVERY_MS = 700;
const RETRY_TIMES = 20;
// Past the quick attempts, one in every this many ticks — about every half
// minute, which is cheap enough to leave running for a whole service.
const SLOW_RETRY_EVERY = 45;
// How far past its deadline an attempt is allowed to run before the clock
// writes it off. Only enough not to race the deadline itself; it used to be
// a whole retry interval, which was a second and a half of nothing.
const STALE_SLACK_MS = 400;
// Everything after the camera answers: attaching it, the listeners, the frame
// loop. It used to run under the camera stage's own deadline, which with the
// permission granted is 1200ms — so the watchdog wrote off starts whose camera
// had already opened in 130ms, and said they had been away. See enter().
const INSTALL_LIMIT_MS = 5000;
let gestureHold = 0;
// The longest a direction has been held since this was last cleared. Kept so
// that "how long does this movement actually read as a gesture?" is a number
// somebody can look at rather than a guess.
let peakHeld = 0;
let gestureDirection = 0;
// The last few frames' verdicts. A quick wink can dip under the threshold for
// a frame on its way up or down, and demanding an unbroken run throws the
// whole gesture away over that one frame.
const recent = [];
let lastGestureAt = -Infinity;
let gestureLatched = false;
let latchedAt = 0;
/**
 * The longest a latch can mean anything.
 *
 * A real one clears within a second of the head coming back to level. Five
 * seconds latched does not mean the player is still leaning; it means the
 * level it is being measured against is wrong.
 */
const LATCH_MAX_MS = 5000;
let calibration = null; // {threshold, separation}
let calibrating = null; // {phase, samples, until}
let staleCalibration = false; // a saved calibration from an older measurement
let lastWinkReport = ""; // kept so the evidence is still there to read later
let prevPoints = null;
let headMotion = 0;
let headYaw = 0;
const yawHistory = [];
let yawSwing = 0;
const rollHistory = []; // {at, roll}, trimmed by time rather than by count

/**
 * The moment the frame being processed happened.
 *
 * Every gate below used to be counted in frames — a 300ms rate window was
 * "the last 9 samples", an onset stayed good for "18 frames". That is only the
 * same thing as time while the camera holds 30fps, and it does not: rendering
 * a page, a warm iPad or another app running turns 30 into 12 without warning,
 * and every threshold silently moves with it. The gesture worked, then
 * suddenly did not, for no reason the player could see.
 */
let frameNow = 0;
let rollRate = 0;
let onsetAge = Infinity; // frames since the head last moved away from level
let onsetSign = 0; // and which way it went

// Shaking the head sweeps the yaw back and forth; a wink does not move the
// head at all. So the two are separable on an axis that has nothing to do with
// how long or how hard the wink is — which is what keeps making the gesture
// shorter from costing anything here.
// Swept against simulated shakes from 0.8 to 2Hz and playing sway up to 0.5Hz:
// 0.12 is the only value that vetoes every shake and no sway. Sway travels
// slowly enough that little of it lands inside a 150ms window; a shake is
// mostly travel.
// Both are in the image-plane proxy, where about 20 degrees of turn reads 0.44.
// Simulated shakes from 0.8 to 2Hz travel 0.21 to 0.37 within a 150ms window;
// playing sway travels 0.03 to 0.06. The gap between those is where this sits.
const MAX_YAW_SWING = 0.12;
const MAX_YAW = 0.45; // turned further than this and the far eye is guesswork
// A 30fps readout cannot be read by eye, so the peaks are held. Without this
// there is no way to tell "the model never sees the eye close" apart from
// "the threshold is wrong", and both have been guessed at for several rounds.
const peaks = { l: 0, r: 0, net: 0, at: 0 };

// A rolling record of the last few seconds, kept so that a turn nobody asked
// for can be looked at afterwards instead of guessed about. Three explanations
// for turning on head movement have been wrong so far, each of them plausible.
const trace = [];
const TRACE_FRAMES = 120; // four seconds at 30fps

function recordFrame(row) {
  trace.push(row);
  if (trace.length > TRACE_FRAMES) trace.shift();
}

/** The frames leading up to a fire, as something that can be pasted back. */
function traceReport(reason) {
  const rows = trace.slice(-9);
  const lines = rows.map(
    (f) =>
      `  ${f.t.toFixed(2)}s  openL${f.l.toFixed(3)} openR${f.r.toFixed(3)} ` +
      `diff${f.d >= 0 ? "+" : ""}${f.d.toFixed(2)} yaw${f.y >= 0 ? "+" : ""}${f.y.toFixed(2)} ` +
      `swing${f.s.toFixed(2)}${f.p ? "" : " TURNED"}`
  );
  return `Turned by ${reason}. The frames before it:\n${lines.join("\n")}`;
}

function notePeaks(left, right, net) {
  const now = nowSeconds();
  if (now - peaks.at > 3) {
    peaks.l = peaks.r = peaks.net = 0;
    peaks.at = now;
  }
  peaks.l = Math.max(peaks.l, left);
  peaks.r = Math.max(peaks.r, right);
  peaks.net = Math.max(peaks.net, Math.abs(net));
}

/**
 * Say whether a calibration is stored, without needing the camera on.
 *
 * The status only appeared once the gesture was switched on, so the only way to
 * check whether a calibration had survived was to start the camera and look —
 * which is a strange thing to have to do to answer "is it saved?".
 */
function showCalibrationState() {
  const target = el.calibStatus;
  if (calibration) {
    target.textContent =
      `Calibrated ${calibration.savedAt ?? "earlier"} · x${(calibration.separation ?? 0).toFixed(1)} separation`;
  } else if (staleCalibration) {
    target.textContent = "Old calibration discarded. Calibrate again.";
  } else {
    target.textContent = "Not calibrated — using defaults.";
  }

  // And on the first screen, next to the button, in four words.
  //
  // A calibration is kept and survives reloads, but that was only visible by
  // opening the settings — so the honest answer to "do I have to do this every
  // time?" was yes as far as anyone could tell. Put beside the button it
  // answers itself.
  // And on the first screen — but only once there is something to say.
  //
  // "Not calibrated yet — optional" was told to somebody who had just
  // arrived and done nothing: an unfinished state, reported before they had
  // any way to know what it was about. It is worth saying to a player who
  // has calibrated, because it answers "do I have to do this every time?".
  // It is worth nothing to a stranger.
  const said = calibration
    ? `Calibrated ${calibration.savedAt ?? "earlier"} — kept on this device`
    : staleCalibration
    ? "Old calibration discarded"
    : "";
  el.startCalibrateState.textContent = said;
  el.startCalibrateState.hidden = !said;

}

/**
 * Bring back the hand setting, without bringing back the model.
 *
 * The box is ticked and the model is fetched when the camera is next running
 * — there is nothing for a hand recogniser to watch before then, and 8MB is
 * not something to spend on a page that may only be opening a PDF.
 */
function loadThumbs() {
  thumbsOn = remembered(THUMBS_KEY) === "1";
  if (el.thumbsOn) el.thumbsOn.checked = thumbsOn;
}

function loadHold() {
  const stored = Number(localStorage.getItem(HOLD_KEY));
  if (stored >= 100 && stored <= 1500) gestureHoldMs = stored;
  el.holdInput.value = String(gestureHoldMs);

  swapEyes = localStorage.getItem(SWAP_KEY) === "1";
  el.swapInput.checked = swapEyes;

  // "brow" is what this used to be stored as, back when raising the eyebrows
  // was forward and the tilt was only back. The tilt carries both directions
  // now, so anyone already on that mode belongs here.
  // The tilt is the default, everywhere. It is the one that works behind
  // glasses, and on a stand at arm's length — which is where this lives — the
  // eyelid measure is at its weakest while the angle between the eyes barely
  // notices the distance. The wink is the choice you make, not the one you are
  // given. ("brow" is what the tilt used to be stored as.)
  const storedMode = localStorage.getItem(MODE_KEY);
  gestureMode = storedMode === "wink" ? "wink" : "tilt";
  el.modeTilt.checked = gestureMode === "tilt";
  el.modeWink.checked = gestureMode === "wink";
  describeGesture();
}

function loadCalibration() {
  try {
    const raw = localStorage.getItem(CALIBRATION_KEY);
    calibration = raw ? JSON.parse(raw) : null;
    // Only one rule decides whether a calibration is usable, and it runs when
    // the calibration is made. Having a second, stricter rule here meant a
    // result could be accepted, shown as saved, and then silently thrown away
    // on the next load — which looked exactly like calibration not persisting.
    // What is checked here is only whether it came from this scale at all.
    if (calibration && calibration.scale !== CALIBRATION_SCALE) {
      calibration = null;
      staleCalibration = true;
      localStorage.removeItem(CALIBRATION_KEY);
    }
    if (calibration?.noiseLevel && calibration?.rightLevel && calibration?.leftLevel) {
      calibration.threshold = thresholdFrom(
        calibration.noiseLevel,
        Math.min(calibration.rightLevel, calibration.leftLevel)
      );
    }
  } catch {
    calibration = null; // private windows and blocked storage are not errors
  }
}

/**
 * Where to put the line between a blink and a wink.
 *
 * Halfway between the two is too high: a quick wink never fully closes the eye,
 * so it lands well short of the level a held one reaches. A third of the way up
 * still clears blink noise several times over — the asymmetry does the
 * rejecting here, not the height of the bar.
 */
function thresholdFrom(noiseLevel, winkLevel) {
  return Math.max(noiseLevel * 1.5, noiseLevel + 0.25 * (winkLevel - noiseLevel), 0.15);
}

const asymThreshold = () => calibration?.threshold ?? DEFAULT_ASYM_THRESHOLD;

/**
 * Start the camera and the face model, once, and all or nothing.
 *
 * Three things went wrong here and each of them looked like "the gesture
 * sometimes does not work when I open it".
 *
 * `landmarker` was assigned before the camera was asked for, so a getUserMedia
 * that failed — another app holding the camera, a permission prompt answered
 * late, any transient — left the model in place with no timer running. Every
 * later attempt then hit `if (landmarker) return` and did nothing at all,
 * reporting success. Closing the app and opening it again cleared the module
 * and it worked, which is exactly the shape of the complaint.
 *
 * There was no guard against two attempts overlapping either. The model takes
 * about a second to build, and anything that asked again inside that second
 * passed the same empty check: two models, two camera streams, two intervals,
 * and only one of each ever stopped again.
 *
 * So nothing becomes the app's state until all of it has worked, a failure
 * puts back what it took, and a second caller waits on the first.
 */
/**
 * And an attempt that never answers is an attempt that has to be abandoned.
 *
 * Every retry path in this file checks `starting` and stands down while one
 * is in flight, which is right — two cameras opening at once was its own
 * bug. But nothing here has a time limit: a dynamic import, a model fetch
 * and getUserMedia can each hang indefinitely, and when one does, `starting`
 * stays set for ever and every retry stands down for ever with it. Leaving
 * the app and coming back does not clear it. Closing the app does, which is
 * exactly the shape of "it does nothing until I close it and open it again".
 *
 * So an attempt is given a minute and then written off. The one it was
 * waiting on may still finish afterwards, which is why it carries a token:
 * a camera that opens for an abandoned attempt is closed again rather than
 * installed behind the back of the one that replaced it.
 */
const START_LIMIT_MS = 90000; // the backstop, not the working limit
// The model stage may be a 13MB download the very first time, so it gets a
// long budget. The camera stage does not: a camera that is going to answer
// answers in a moment, and one that is going to hang hangs for ever. Ten
// seconds, and then the attempt is written off and retried — which is what
// the phone needs, because this is the stage that hangs when the app you
// just left has not let go of the camera yet.
const MODEL_LIMIT_MS = 60000;
const CAM_LIMIT_MS = 10000;
/**
 * And a much shorter one for the moments just after coming back.
 *
 * The system has not finished letting go of the camera yet, so the first ask
 * after a return is the one most likely to sit there — and it is also the one
 * where waiting ten seconds for an answer is worst, because somebody is
 * looking at the screen deciding whether this works. A camera that is going
 * to answer answers in well under a second; one that does not is better asked
 * again than waited on.
 *
 * Only in this window, and only because the permission is already granted by
 * then: a first-ever ask can put a prompt on screen, and two and a half
 * seconds is not long enough to read one.
 */
// Measured on the player's phone, every successful attempt in one log:
// 108ms, 139ms, 266ms, and 0ms twice. Fifteen hundred is five times the
// slowest of those. Waiting longer than that for a camera that is not
// coming is time somebody spends looking at a stand wondering why the app
// is broken.
const CAM_QUICK_MS = 1200;

/**
 * Which budget, decided by the permission rather than by an event.
 *
 * This was keyed off "did we just come back", set in the visibilitychange
 * handler — the one signal this phone has already been shown not to send
 * reliably. When it did not fire, the budget silently stayed at ten seconds,
 * which is exactly the "Starting the camera…" the player is still looking
 * at. Keying recovery off an event that may not arrive is the mistake this
 * bug keeps making in new costumes.
 *
 * The permission is the real question anyway. The only reason to wait ten
 * seconds for a camera is that a prompt might be on screen and somebody has
 * to read it. Once it is granted there is no prompt, and a camera that is
 * going to answer answers in well under a second.
 *
 * Read from a cached value, never awaited: `getUserMedia` has to be the
 * first thing openCamera does, or the user activation that a tap provides is
 * spent before the call that needs it.
 */
let knownPermission = "unknown";

/**
 * And how much longer this camera has asked for.
 *
 * "A camera that is going to answer answers in well under a second" is true
 * of the phones this was written on and not of all of them. On a Samsung
 * Internet build on Android 10 the camera answered in 1.5 to 1.9 seconds
 * every time, so every attempt was cut off at 1200ms and the next one was
 * cut off at 1200ms, for ever: ten attempts in twenty seconds, permission
 * granted, nothing wrong but the clock.
 *
 * A timeout with the permission granted is not a camera that failed. It is a
 * camera that was still working when we stopped waiting — so the next wait
 * is half again as long, up to the long limit, and the device remembers it.
 * A camera that is slow once is slow again, and paying the ladder on every
 * launch is the same bug arriving more slowly.
 *
 * It costs nothing on a camera that answers quickly: a budget is a deadline,
 * not a delay.
 */
const CAM_SLOW_KEY = "autopage-camera-slow";
// Read on first use, not here: `remembered` is declared further down the file
// and this runs while the module is still being evaluated.
let camSlow = null;
const slowSteps = () => (camSlow ??= Math.min(6, Math.max(0, Number(remembered(CAM_SLOW_KEY)) || 0)));

const cameraBudget = () => (knownPermission === "granted"
  ? Math.min(CAM_LIMIT_MS, Math.round(CAM_QUICK_MS * 1.5 ** slowSteps()))
  : CAM_LIMIT_MS);

/**
 * And what to ask the camera for, when a longer wait is not the answer.
 *
 * It was not. The budget climbed all the way to the ten-second limit and
 * `getUserMedia` still never answered: `cam 9114`, `cam 9116`, `cam 9117`,
 * permission granted, nothing refused, nothing to show for any of it. A
 * request that does not answer in ten seconds is not slow. Something about
 * the request itself is not going to be satisfied on this device, and no
 * amount of waiting changes that.
 *
 * So the second ladder: the same camera, asked for less specifically. 720p
 * from the front camera is what the gesture wants — at VGA an eyelid gap on
 * a stand 60cm away is a handful of pixels — but a camera that opens at VGA
 * reads a thumb, and a camera that never opens reads nothing at all. The
 * last rung asks for nothing but a camera.
 *
 * Climbed only once the clock has nothing left to give, so a genuinely slow
 * camera gets its longer wait at full resolution before anything is given
 * up. The rung is remembered with the other one.
 */
const CAM_ASKS = [
  { name: "720p front", video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } },
  { name: "front", video: { facingMode: "user" } },
  { name: "any camera", video: true },
];
/**
 * What the browser says this device has, as of the last failure.
 *
 * Needed because every explanation left for a getUserMedia that answers
 * neither yes nor no turns on a question the app has never asked: is there a
 * camera here that the page can see at all? With the permission granted the
 * labels come through, so one line says whether there are two cameras, one,
 * or none — and "none" is a different bug from "one that will not open".
 */
let camSeen = "";
const lookAtCameras = async () => {
  try {
    const all = await navigator.mediaDevices?.enumerateDevices?.();
    const cams = (all ?? []).filter((d) => d.kind === "videoinput");
    camSeen = cams.length
      ? `cameras ${cams.length}: ${cams.map((c) => c.label || "(unnamed)").join(", ")}`
      : "cameras none — the browser lists no camera on this device";
  } catch (err) {
    camSeen = `cameras ?: ${err?.name ?? "could not be listed"}`;
  }
};

const CAM_ASK_KEY = "autopage-camera-ask";
let camAsk = null;
const askStep = () => (camAsk ??= Math.min(
  CAM_ASKS.length - 1, Math.max(0, Number(remembered(CAM_ASK_KEY)) || 0)));
const cameraWants = () => CAM_ASKS[askStep()];

/**
 * The camera ran out of time while it was still allowed to be working.
 *
 * Time first, then the request. A camera that answers in 1.9s is a camera,
 * and dropping it to VGA because it was slow once would be paying for the
 * wrong thing.
 */
function cameraTimedOut() {
  if (knownPermission !== "granted") return;
  if (cameraBudget() < CAM_LIMIT_MS) {
    camSlow = Math.min(6, slowSteps() + 1);
    remember(CAM_SLOW_KEY, String(camSlow));
    noteStart(`camera asked for longer: budget now ${cameraBudget()}ms`);
    return;
  }
  if (askStep() < CAM_ASKS.length - 1) {
    camAsk = askStep() + 1;
    remember(CAM_ASK_KEY, String(camAsk));
    noteStart(`camera asked for less: now asking for ${cameraWants().name}`);
    return;
  }
  // Nothing left to try, and worth saying so: a log that only ever shows the
  // same failure reads as an app that is not trying anything new.
  noteStart(`camera out of ideas: ${cameraBudget()}ms and ${cameraWants().name} both timed out`);
}

/**
 * There was a guard here that allowed only one outstanding `getUserMedia`,
 * on the reasoning that a written-off attempt leaves its request alive and
 * still claiming the camera, and that piling those up makes the camera
 * busier rather than freer. The reasoning is sound. The guard was not.
 *
 * A request that hangs never answers, so the counter never came back down,
 * so every later attempt was refused with the camera untouched — seventeen
 * of them, in the test that caught it. That is exactly the shape of every
 * other bug in this sequence: one stuck thing, and all recovery politely
 * standing down for it. Written while removing that very pattern.
 *
 * If the pile-up turns out to be real it has to be bounded by the clock,
 * like everything else here, not by a counter that a hang can strand. The
 * token and the late-answer cleanup already stop a straggler installing
 * itself or holding a camera once it does answer.
 */

/**
 * The same promise, with a deadline and a name for where it got stuck.
 *
 * The name is the point. "The camera did not start" is the thing the player
 * can already see; which of the four stages it stopped at is the thing that
 * says what to fix, and it has to come off their phone rather than out of a
 * theory. It goes in the start log, which the Setup panel shows.
 */
function atMost(stage, ms, work) {
  let timer = null;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${stage} did not answer in ${Math.round(ms / 1000)}s`);
      err.name = "TimeoutError";
      err.stage = stage;
      reject(err);
    }, ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
// Coming back from another app is a stronger signal than any timer: it is the
// moment the camera another app was holding gets let go, and the moment
// somebody is standing there waiting for it. An attempt that has been waiting
// longer than this is written off there and then rather than at the limit.
const STALE_START_MS = 5000;
let startToken = 0;
let startedAt = 0;
/**
 * When the stage in flight should have answered by, as a wall clock.
 *
 * The per-stage deadlines are `setTimeout`s, and a `setTimeout` does not run
 * while the app is in the background — which is exactly when the camera is
 * taken away. From the player's log: an attempt began at 19:13:51, got
 * through the model in 214ms, went to another app, and was still in flight
 * twelve seconds later with its ten-second deadline unfired. Nothing wrote
 * it off, so nothing retried, and the app sat there until a tap rescued it.
 *
 * A clock that keeps time while frozen is the only thing that can catch
 * that, and anything that runs afterwards can check it.
 */
let startDeadline = 0;
// Which stage that deadline is for. The watchdog used to report every expiry
// as "while the app was away" whatever had actually run out, which is how a
// 1200ms camera budget timing a slow play() read for rounds as a backgrounding
// bug. A deadline that cannot say what it was timing is a deadline that lies.
let startStage = "";
/**
 * The camera an attempt has in hand but has not installed yet.
 *
 * `openCamera` gives its stream back in `discard()`, which runs in its catch
 * and in its token checks — and none of that runs while the attempt is parked
 * on an `await` that never settles. A `play()` that never answers does exactly
 * that, and it is what this phone does:
 *
 *   13:16:59  gave up on a start that outlived its play deadline by 758ms
 *   13:17:02  gave up on a start that outlived its play deadline by 430ms
 *   13:17:06  gave up on a start that outlived its play deadline by 1092ms
 *   13:17:06  camera on (attempt 5, 151ms = model 1 + cam 149)
 *   13:17:10  no data from the preview: readyState 0, paused true, track live
 *
 * Three attempts written off, three live front cameras nobody was holding,
 * and then a fourth stream given to an element that could never be fed —
 * `track live` and `readyState 0`, for ever, until the app was closed. Which
 * is what closing the app was fixing all along: it reclaimed the leak.
 *
 * Measured, not guessed: tools/play-hangs.mjs on the previous build reports
 * "4 opened, 4 still live".
 *
 * So the stream is registered here the moment it exists, and whoever writes
 * the attempt off stops it — no matter where that attempt is stuck.
 */
let inFlight = null;
// Consecutive attempts whose play() never answered. A camera that opens in
// 3ms and then cannot be played is not a camera problem, and asking the
// device for another one changes nothing — the element is what is broken, and
// nothing in the revive loop ever runs, because the frame loop never starts.
// This is the path that needed the app closed.

/**
 * What the element did, rather than what `play()` claimed.
 *
 * `play()`'s promise is not a witness that can be trusted here. It resolves
 * when playback begins, so on an element that never receives data it simply
 * never settles — not resolved, not rejected, for ever. That is what this
 * phone does, on a brand new element as readily as an old one:
 *
 *   camera FAILED TimeoutError at play after 3311ms (model 309 cam 0 play 3001)
 *   new preview element: play() never answered twice
 *   camera FAILED TimeoutError at play after 3111ms (model 1 cam 107 play 3002)
 *
 * So the question "is the camera on" is asked of the element — does it have a
 * picture — and `play()` is fired and forgotten. And when there is no picture,
 * these are the events that did arrive, which is the measurement that says
 * *where* the attachment stops: no `loadedmetadata` is a stream that never
 * reached the element, `loadedmetadata` without `loadeddata` is an element
 * that got the stream and was never given a frame to decode.
 */
const PREVIEW_EVENTS = [
  "loadstart", "loadedmetadata", "loadeddata", "canplay", "playing",
  "waiting", "stalled", "suspend", "emptied", "error",
];

// The watcher for the preview now installed, so the no-data report can say
// what the element actually did rather than only that it did nothing.
let previewWatch = null;

function watchFresh(video) {
  previewWatch?.stop();
  previewWatch = watchPreview(video);
}

function watchPreview(video) {
  const saw = [];
  const note = (e) => { if (!saw.includes(e.type)) saw.push(e.type); };
  PREVIEW_EVENTS.forEach((t) => video.addEventListener(t, note));
  return {
    stop() { PREVIEW_EVENTS.forEach((t) => video.removeEventListener(t, note)); },
    report() {
      return (
        `saw ${saw.join("+") || "nothing"} rs${video.readyState} ` +
        `ns${video.networkState} ${video.videoWidth}x${video.videoHeight}` +
        `${video.isConnected ? "" : " DETACHED"}`
      );
    },
  };
}


function dropInFlight(why) {
  if (!inFlight) return;
  inFlight.getTracks().forEach((t) => t.stop());
  inFlight = null;
  if (why) noteStart(`gave back a camera an abandoned attempt was holding (${why})`);
}
// When the app last went away. An attempt that began before this one spanned
// a trip to another app — which is the thing that breaks it, and the thing a
// fixed five-second staleness test cannot tell apart from a slow start.
let wentAway = 0;

// Write off the attempt in flight. Whatever it is waiting on may still answer
// later; the token is what makes sure the answer is thrown away instead of
// installed behind the back of whatever started after it.
function abandonStart(why) {
  if (!starting) return false;
  startToken++;
  starting = null;
  startDeadline = 0;
  // Before the token bump is announced: the attempt being written off may be
  // holding a camera and parked where it can never give it back itself.
  dropInFlight(startStage || "unknown stage");
  startStage = "";
  // The player watched "Restarting the camera…" sit on the screen permanently.
  // Every success clears it; a write-off left it up, so the one state that
  // needs the message gone is the one that kept it.
  setProgress("");
  noteStart(`gave up on a start that ${why}`);
  return true;
}

function startGesture() {
  if (gestureTimer) return Promise.resolve(); // running is the only "started"
  if (starting) return starting; // one attempt at a time, shared by all callers

  // Android will not give a camera to a page that is not on screen, and
  // asking anyway buys an attempt that fails — or worse, never answers, and
  // is then in the way of the real attempt when the page does come back.
  // The visibilitychange handler is what starts it.
  if (document.visibilityState !== "visible") {
    const err = new Error("the app is not on screen");
    err.name = "NotVisibleError";
    err.stage = "visible";
    return Promise.reject(err);
  }
  // Opening a score does not need a camera, and the picker may itself be
  // offering the Camera app. Asking now is a fight over a device nobody here
  // wants yet.
  if (pickingFile()) {
    const err = new Error("the file picker is open");
    err.name = "PickingError";
    err.stage = "picking";
    return Promise.reject(err);
  }

  const token = ++startToken;
  startedAt = Date.now();

  /**
   * Eighteen seconds of nothing is indistinguishable from broken.
   *
   * On the player's phone the first attempt after a launch spends that long
   * building the model, and the app said nothing at all while it did — so
   * the reasonable conclusion, every time, was that the update had broken
   * the camera again. It had not. It was working, silently, in the one
   * situation where silence is the whole problem.
   *
   * Only after a few seconds, because saying it on every launch would put a
   * message on screen for half a second before every service.
   */
  const SAY_SLOW_AFTER_MS = 4000;
  const slowTimer = setTimeout(() => {
    if (token !== startToken || gestureTimer) return;
    setCardMessage("Starting the camera… the sides of the score turn pages meanwhile.");
  }, SAY_SLOW_AFTER_MS);
  const gaveUp = new Promise((_, reject) => {
    setTimeout(() => {
      if (token !== startToken) return; // somebody already moved on
      reject(new Error(`the camera did not answer in ${START_LIMIT_MS / 1000}s`));
    }, START_LIMIT_MS);
  });

  starting = Promise.race([openCamera(token), gaveUp]).finally(() => {
    clearTimeout(slowTimer);
    if (token === startToken) starting = null;
  });
  return starting;
}

/**
 * The model, built once for the life of the page.
 *
 * The import, the WASM compile and the 13MB model are identical work every
 * time and they are not cheap on a phone. Measured on the player's Galaxy,
 * from the start log: the first attempt after a launch was still going
 * eighteen seconds later, while every attempt after it in the same page
 * finished in 319-502ms. That gap is this build.
 *
 * And it was being thrown away. `discard()` closed the marker on *any*
 * failure, the camera stage included — so a launch that hit Samsung's
 * "nobody has touched the page yet" refusal paid eighteen seconds for a
 * model and then binned it. The log shows that exact sequence twice.
 *
 * Shared as a promise rather than a value, so that an attempt written off
 * mid-build does not leave a second 13MB build running beside the first on a
 * phone that is already struggling. A retry waits for the build in progress,
 * which is the honest answer: the work is not done yet.
 */
let modelBuild = null;

function faceModel() {
  modelBuild ??= (async () => {
    const began = Date.now();
    let t = began;
    // Imported here rather than at the top: the model and its runtime are
    // 13MB, and someone who never turns this on should never pay for them.
    const { FaceLandmarker, FilesetResolver } =
      await atMost("import", MODEL_LIMIT_MS, import("./vendor/mediapipe/vision_bundle.js"));
    const imported = Date.now() - t;
    t = Date.now();
    const fileset = await atMost("wasm", MODEL_LIMIT_MS,
      FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm"));
    const wasm = Date.now() - t;
    t = Date.now();
    const built = await atMost("model", MODEL_LIMIT_MS, FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "./vendor/mediapipe/face_landmarker.task" },
      outputFaceBlendshapes: true,
      runningMode: "VIDEO",
      numFaces: 1,
    }));
    // Written once, where it happens, rather than copied into every attempt's
    // line — the build is a property of the page, not of the attempt that
    // happened to trigger it, and the attempts after it reuse it.
    noteStart(
      `model built in ${Date.now() - began}ms ` +
      `(import ${imported} wasm ${wasm} create ${Date.now() - t})`
    );
    return built;
  })().catch((err) => {
    modelBuild = null; // a failed build is not a built model
    throw err;
  });
  return modelBuild;
}

async function openCamera(token) {
  let marker = null;
  let stream = null;
  // The stream is this attempt's; the model is the page's and is kept. Giving
  // back a camera costs nothing to re-acquire. Giving back the model costs
  // eighteen seconds.
  const discard = () => {
    stream?.getTracks().forEach((t) => t.stop());
    if (inFlight === stream) inFlight = null;
  };
  const began = Date.now();
  // An attempt beginning is an event. Without it, a log that goes quiet for
  // nine minutes is ambiguous between "nothing ever tried" and "something is
  // still trying", and those need opposite fixes. That ambiguity cost a
  // whole round of this.
  noteStart(`trying (attempt ${attempt}, asking for ${cameraWants().name})`);
  // What this attempt waited for, which is not the same as what the build
  // cost: an attempt that reuses a built model waits nothing for it, and an
  // attempt that arrives mid-build waits for the part that is left.
  const times = { model: 0, camera: 0, play: 0 };
  let playFailed = "";
  let stage = "model";
  let stageBegan = began;
  // Every await in this function runs inside a stage, and the stage's clock
  // covers that await and nothing else. The bug this shape replaces: the
  // camera stage's deadline stayed set after the camera had answered and went
  // on timing play() and the install, so a start that had a live camera in
  // hand was abandoned 1.6s later — and the camera it had opened was stopped
  // and thrown away. Three times in one of the player's logs, on a cold start,
  // all three reported as the app having been in the background.
  const enter = (name, budget) => {
    stage = name;
    startStage = name;
    stageBegan = Date.now();
    startDeadline = stageBegan + budget;
  };
  enter("model", MODEL_LIMIT_MS);
  let gaveUpOnCamera = false;

  /**
   * Asked for first, before anything at all is awaited.
   *
   * "NotAllowedError, permission=granted" is in the player's log three
   * times, always just after a load. It is not a refusal — the permission is
   * granted. It is the browser saying nobody has touched this page yet, and
   * Check for update reloads by itself, so the new page has no gesture to
   * its name.
   *
   * The only thing that answers that is a tap, and a tap counts only while
   * the task it started is still running. Awaiting the model first — even
   * the 151ms it actually takes — spent the gesture before the one call that
   * needed it. This line now runs in the same tick as the tap that led here.
   */
  const wants = cameraWants();
  const ask = navigator.mediaDevices.getUserMedia(wants);
  /**
   * A getUserMedia that answers after we stopped waiting still hands over a
   * live camera that nothing is holding. Left alone it keeps the device busy,
   * so the attempt we gave up on becomes the reason the next one cannot work.
   * Nothing can cancel the request, so the answer gets thrown away.
   *
   * And it is written down, which is the part three rounds of this were
   * missing. "The camera timed out" cannot tell a camera that is slow from
   * one that is never going to answer, and those need opposite fixes — a
   * longer wait, or a different request. What the abandoned request does
   * next says which: it answers eventually, it says no eventually, or
   * nothing is ever heard from it again.
   */
  ask.then(
    (late) => {
      if (!gaveUpOnCamera) return;
      noteStart(`the camera answered ${Date.now() - began}ms in, after we gave up`);
      late.getTracks().forEach((t) => t.stop());
    },
    (err) => {
      if (gaveUpOnCamera) {
        noteStart(`the camera said ${err?.name ?? "no"} ${Date.now() - began}ms in, after we gave up`);
      }
    }
  );

  try {
    marker = await faceModel();
    times.model = Date.now() - stageBegan;

    // 720p, not VGA. On a stand the face is 50-70cm away and small in frame,
    // and at VGA an eyelid gap is a handful of pixels there — which is the
    // measurement running out, not a threshold needing a nudge. Asked for as
    // `ideal` so a camera that cannot manage it still starts. The request is
    // already in flight; this is where we start waiting on it.
    const budget = cameraBudget();
    enter("camera", budget);
    stream = await atMost(stage, budget, ask).catch((err) => {
      gaveUpOnCamera = true;
      // Out of time rather than refused: ask for more of it next go.
      if (err?.name === "TimeoutError") cameraTimedOut();
      throw err;
    });
    times.camera = Date.now() - stageBegan;
    // Registered before the first await that could strand it.
    inFlight = stream;

    // Checked here, before the preview element is touched. That element is
    // shared state like any other — the frame loop reads from it — so an
    // attempt that was written off while it waited must not point it at a
    // stream it is about to stop. Doing that leaves the gesture reading a
    // dead element, which is the bug being fixed wearing a different face.
    // The test caught exactly that.
    if (token !== startToken) return discard();

    el.camPreview.srcObject = stream;
    // Out of the camera stage. Its clock has done its job and must not go on
    // timing what follows.
    enter("install", INSTALL_LIMIT_MS);
    // A play() that a newer load supersedes rejects with AbortError, and
    // that one really is not a failure. Every other rejection was being
    // swallowed with it, and a preview that never started playing is a
    // gesture that never reads a frame — `frames 0`, in the panel, with
    // nothing anywhere saying why.
    /**
     * Fired, and nothing waits on it. Not even with a timeout.
     *
     * `play()` on an element that never attaches neither resolves nor
     * rejects. Awaiting it stranded the attempt past its own token check and
     * its own `discard()`, leaking a live camera every time — which is what
     * closing the app had been fixing for twenty-two rounds.
     *
     * Bounding it with `atMost` fixed the leak and introduced a worse bug:
     * failing the attempt meant the camera was never installed, so the frame
     * loop never started, so *none* of the revive machinery ran — no muted
     * check, no `load()`, no new element. Six rounds of remedies, unreachable.
     * The suite said so in one run: sixteen failures across six tests.
     *
     * The frame loop is what diagnoses a preview, and it needs the camera
     * installed to run at all. So the camera is installed, and a rejection is
     * recorded because a real NotAllowedError from the autoplay rules is a
     * genuine answer worth seeing — but nothing is gated on a promise that
     * may never settle.
     */
    el.camPreview.play().catch((err) => {
      if (err?.name === "AbortError") return; // superseded by a newer load
      playFailed = err?.name || "play failed";
      noteStart(`play() rejected: ${playFailed}`);
    });
  } catch (err) {
    // Which stage, and how long it sat there. Both go in the start log.
    gaveUpOnCamera = true; // whatever failed, nobody is waiting for that camera
    err.stage = err.stage ?? stage;
    err.waited = Date.now() - began;
    // The stage that failed never recorded its own time, so a camera-stage
    // failure read "cam 0" no matter how long it had sat there.
    times[stage in times ? stage : "camera"] = Date.now() - stageBegan;
    err.spent =
      `model ${times.model} cam ${times.camera}` +
      (times.play ? ` play ${times.play}` : "");
    // Put back everything that did work, so the next attempt starts clean
    // rather than finding half of one already in place.
    discard();
    throw err;
  }

  // play() is an await too, so the attempt can be written off during it.
  // Here the element has already been pointed at this stream, so put back
  // whatever is actually running — which may be nothing at all.
  if (token !== startToken) {
    discard();
    el.camPreview.srcObject = camStream;
    return;
  }

  // A track that cannot provide data right now will say so when it can
  // again, and that is worth more than any amount of polling.
  stream.getVideoTracks().forEach((t) => {
    t.addEventListener("unmute", () => {
      if (camStream !== stream) return; // a later camera owns the screen now
      mutedSince = 0;
      noDataSince = 0;
      lastSeenTime = -1;
      lastAdvanceAt = performance.now();
      setCardMessage("");
      noteStart("the camera track un-muted; the other app let go");
      el.camPreview.play().catch(() => {});
    });
  });

  landmarker = marker;
  camStream = stream;
  inFlight = null; // installed: it is the app's camera now, not an orphan
  // From here on, what this element does is on the record.
  watchFresh(el.camPreview);
  lastSeenTime = -1;
  sawData = false; // this camera has shown nothing yet
  lastAdvanceAt = performance.now();
  // Not lastFaceAt: seeding that would make the panel report a face that was
  // never seen, which is the one reading this whole line of work turns on.
  cameraOnAt = performance.now();
  // The hand model has the same warm-up as the face one, and the picture it
  // reads is the same picture. Seeded here as well as from the first face,
  // because a thumb does not need a face to be in frame.
  settleUntil = cameraOnAt + SETTLE_MS;
  if (thumbsOn) startHands().catch((err) => console.warn("hands:", err.message));
  gestureTimer = setInterval(onGestureFrame, Math.round(1000 / GESTURE_FPS));
  // Written here, not in beginWatching: startGesture hands every caller the
  // same in-flight promise, so logging per caller wrote one start down twice.
  // This runs once per camera that actually opened.
  // Where the time went, not just how much of it there was. "Slow" and
  // "stuck" look identical from outside and need opposite fixes.
  noteStart(
    `camera on (attempt ${attempt}, ${Date.now() - began}ms = ` +
    `model ${times.model} + cam ${times.camera}, budget ${cameraBudget()}, ` +
    `perm ${knownPermission}${playFailed ? `, PLAY ${playFailed}` : ""})`
  );
  // Whatever was being said about starting, it has started. Both of them:
  // "Restarting the camera…" is a progress message set by reviveCamera, and
  // the branch that hands over to a full restart returns without clearing
  // it — so it sat on the player's screen permanently while the camera
  // underneath it was perfectly well.
  setCardMessage("");
  setProgress("");
  el.holdField.hidden = false;
  el.swapField.hidden = false;
  el.modeField.hidden = false;
  describeGesture();
}

function stopGesture(why = "asked to") {
  // Every stop, with its reason. The camera going off is the single most
  // important thing that can happen to this feature and it used to leave no
  // trace at all: a log that said "camera on" and a panel that said "camera
  // off", with nothing in between to say who turned it off.
  if (gestureTimer || landmarker || camStream) noteStart(`camera off: ${why}`);
  gestureWanted = false;
  // An attempt in flight does not know the gesture has been turned off, and
  // nothing downstream of it checks: it would open the camera and start the
  // frame loop a minute after you switched it off. Write it off here.
  abandonStart("was still waiting when the gesture was turned off");
  clearInterval(retryTimer);
  retryTimer = null;
  stopHands();
  clearInterval(gestureTimer);
  gestureTimer = null;
  lastSeenTime = -1;
  lastAdvanceAt = 0;
  gestureLatched = false;
  latchedAt = 0;
  gestureHold = 0;
  // Whoever picks it up next gets their own level, not the last player's.
  neutralRoll = null;
  neutralSeenAt = -Infinity;
  awaySince = null;
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  camStream = null;
  el.camPreview.srcObject = null;
  el.camPreview.hidden = true;
  el.holdField.hidden = true;
  el.swapField.hidden = true;
  el.modeField.hidden = true;
  // Not closed: it is the page's, not this run's, and rebuilding it is the
  // eighteen seconds that made this look broken.
  landmarker = null;
}

/**
 * Which way this frame votes: +1 forward, -1 back, 0 nothing.
 *
 * Both tests have to pass — the eyes far apart as a proportion, and far apart
 * outright. Pulled out as a function with no state so it can be checked against
 * real numbers, which is what the frame loop around it cannot be: the headless
 * camera has no face, so nothing downstream of "is there a face" was ever
 * exercised before it shipped.
 */
/**
 * Thresholds, per direction.
 *
 * One number for both eyes assumes the two are equally readable, and they are
 * not: a lens rim, a light on one side, or a face that simply winks harder one
 * way leaves one direction below a shared threshold and dead, while the other
 * works — which is exactly how it was reported. Each direction is measured on
 * its own during calibration and judged on its own here.
 */
function limitsFor(direction) {
  const side = direction > 0 ? "forward" : "back";
  return {
    threshold: calibration?.[side]?.threshold ?? asymThreshold(),
    gate: calibration?.[side]?.gate ?? minAbsDiff(),
  };
}

function minAbsDiff() {
  // Set from the wink that was actually measured, not from a constant. Whether
  // the winking eye reads as fully shut depends on the face, the camera and the
  // glasses, and a gate that assumes it does blocks every wink on a face where
  // it does not.
  return calibration?.minAbsDiff ?? MIN_ABS_DIFF;
}

/** How far the head has to go over, in radians. Measured if it has been. */
function tiltLimit() {
  if (calibration?.mode === "tilt") return calibration.tilt?.limit ?? ROLL_THRESHOLD;
  return ROLL_THRESHOLD;
}

/**
 * Which sign of roll means "tilted to the player's right", and so forward.
 *
 * Unmirrored, the player's right eye falls on the left of the image, and
 * dropping it towards their right shoulder turns the eye line clockwise on
 * screen — which comes out of atan2 negative. That is the default. It is not
 * relied on: calibration watches which way the roll actually went when the
 * player was asked to tilt right, and the Swap sides box is there for the case
 * where neither was right.
 */
const DEFAULT_TILT_SIGN = -1;

function tiltSign() {
  const measured = calibration?.mode === "tilt" ? calibration.tilt?.forwardSign : null;
  return (measured ?? DEFAULT_TILT_SIGN) * (swapEyes ? -1 : 1);
}

/** How fast it has to arrive. Measured if it has been. */
function tiltRate() {
  if (calibration?.mode === "tilt") return calibration.tilt?.rate ?? ROLL_RATE;
  return ROLL_RATE;
}

function tiltDirection(roll) {
  if (Math.abs(roll) <= tiltLimit()) return 0;
  // The onset is remembered rather than demanded of this frame — see the note
  // on ROLL_THRESHOLD. Holding still at the angle is the rest of the gesture,
  // and holding still is not something a neck should have to fight.
  if (onsetAge > ONSET_FRAMES) return 0;
  // A tilt that began to the left is not a tilt to the right, however far the
  // head ends up over.
  if (onsetSign !== Math.sign(roll)) return 0;
  return roll * tiltSign() > 0 ? 1 : -1;
}

function winkDirection(signedAsym, absDiff) {
  const towards = signedAsym > 0 ? 1 : -1;
  const { threshold, gate } = limitsFor(towards);
  if (absDiff <= gate) return 0;
  return Math.abs(signedAsym) > threshold ? towards : 0;
}

function blendshape(shapes, name) {
  return shapes.find((c) => c.categoryName === name)?.score ?? 0;
}

/**
 * Distance in the image plane only.
 *
 * The z coordinate must stay out of this. Rotating a head does not change the
 * distances between points on it, so any measure built from 3D distances is
 * rotation-invariant by construction — the yaw estimate computed that way read
 * exactly 0.00 at every angle, and every gate depending on it had been doing
 * nothing at all. Foreshortening is a projection effect, so it only exists in
 * the projection.
 */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Eyelid geometry, straight off the mesh.
//
// The blendshape route measured a wink at 0.09 of difference on a face whose
// eyes were plainly doing different things — both scores rose together, so the
// model was reporting "an eye is closing" without resolving which. The eyelid
// landmarks do not have that problem: the gap between the lids is a distance,
// and one eye's distance closing while the other's does not is unambiguous.
// The two eyes' lid points. Which of these belongs to the player's right eye is
// deliberately not read off the names: whether a face model's "left" means the
// subject's left or the viewer's left differs between sources, the camera image
// is not mirrored while the preview is, and getting it backwards swaps forward
// and back. It is decided from the coordinates instead — see eyeSignal.
const EYE_A = [386, 374]; // upper lid, lower lid
const EYE_B = [159, 145];

// Midline points, top of the forehead to the bottom of the chin.
const FACE_TOP = 10;
const FACE_BOTTOM = 152;
const BOTH_SHUT = 0.012; // both lid gaps this small: a blink, and no signal
// A ratio between two small numbers is noise. Looking down lowers both lids, so
// both gaps shrink together and a difference that means nothing becomes a large
// ratio — glancing at the keyboard and back was turning pages on it. A wink has
// one eye shut and the other wide, so the gap between them is large in absolute
// terms too, and that is what is required here on top of the ratio.
const MIN_ABS_DIFF = 0.012; // in face heights, used only before calibrating

/** Lid gap and horizontal position for one eye, in the image plane. */
function eyeOf(landmarks, points) {
  const [up, low] = points.map((i) => landmarks[i]);
  if (!up || !low) return null;
  return { gap: dist(up, low), x: (up.x + low.x) / 2 };
}

/**
 * How far apart the two eyes are, as a fraction of how open they are together.
 *
 * The two eyes share a head. They are the same distance from the camera, at the
 * same angle, in the same light — so a ratio between them cancels every one of
 * those, and none of it has to be modelled or tracked.
 *
 * The version before this compared each eye against a learned "open" value for
 * that eye. Learning a reference means the reference can be wrong: it tracked
 * the largest gap seen and decayed over some twenty seconds, so anything that
 * briefly widened the eye pinned it high, and afterwards a perfectly open eye
 * read as closing. Moving the head sideways registered both eyes at 0.56 and
 * 0.78 closed at once, which is the signature of a reference problem rather
 * than an eye problem — a real wink cannot close both.
 *
 * @returns {{asym: number, openL: number, openR: number}|null}
 */
/**
 * Where this player's head rests, tracked while they sit there.
 *
 * Nobody's eyes are level. A stand off to one side, a strap, a habit of
 * leaning in — seven degrees is ordinary, and measured from horizontal that
 * makes one direction seven degrees short and the other seven degrees over.
 * It worked one way and not the other, and it changed whenever they shifted,
 * which is what "it works, then suddenly it doesn't" actually was.
 *
 * So level is wherever the head has been sitting, not where the horizon is. It
 * follows slowly, and only while the head is somewhere a gesture is not: hold
 * a tilt and it stays put, or the gesture would dissolve underneath you.
 */
let neutralRoll = null;
let neutralSeenAt = -Infinity;
let awaySince = null; // since when the head has sat steadily away from level
// Level follows quickly when the head is near it and slowly when it is far.
//
// Far from level is ambiguous by nature: a head held twenty degrees over is
// either a gesture or somebody who has leaned into the stand, and at the
// moment it happens there is nothing to tell them apart. Adopting it slowly
// splits the difference honestly — a gesture lasts under a second and barely
// moves level at all, while a posture is still there ten seconds later and
// gets taken on. It is also what stops straightening up out of a long lean
// from reading as a deliberate tilt the other way.
const NEUTRAL_TAU_MS = 2500; // near level: ordinary drift, followed readily
const NEUTRAL_SLOW_TAU_MS = 6000; // far from it: taken on only if it persists
const NEUTRAL_FORGET_MS = 3000; // a face gone this long is probably a new one

// A posture stays; a gesture goes back.
//
// Level is taken from the very first frame with a face in it, and that frame
// is whatever the camera opened on — somebody leaning over the stand settling
// the iPad, or still looking down sorting the music. Two seconds later they
// are sitting up and that posture is gone, but it is now what every angle is
// measured from, and because it is far from where they actually sit it is the
// slow six-second tau that applies, so it stays wrong for several seconds
// more. Measured: caught leaning 15 degrees left, then sitting up to play, a
// tilt one way turned the page and the other way did nothing. That is the
// complaint — unstable at the start, and sometimes cured by closing it and
// opening it again, because that is another roll of the same dice.
//
// Converging quickly for the first few seconds instead is worse, and the
// original comment above says why: a tilt held during that window gets taken
// on as level and the gesture dissolves underneath the player. Tried it; it
// broke turns that had been working.
//
// What actually separates the two is how long it lasts. A gesture is held for
// well under a second and then released; a posture is still there seconds
// later. So being steadily away from level for longer than any gesture lasts
// is taken as the new level outright, at startup or at any other time.
const NEUTRAL_ADOPT_MS = 1500;

/**
 * The first couple of seconds of a camera are not evidence.
 *
 * "초반에 카메라 인식이 좀 불안정함. 시간이 지나면서 좀 괜찮아지긴 하는데."
 *
 * Two things are wrong at once at the start and both fix themselves. The
 * picture is still settling — auto-exposure and auto-focus move for a second
 * or so after a camera opens, and landmarks found on a dark or soft frame
 * jitter, which is a flick to anything measuring how fast the head moved.
 * And level is taken from the first frame with a face in it, which is
 * whatever the camera opened on: somebody leaning over the stand settling the
 * iPad, or still looking down at the music. `NEUTRAL_ADOPT_MS` takes a wrong
 * posture back, but only once it has been held steadily, and a player who is
 * settling is not holding anything steadily.
 *
 * Converging on level quickly was tried before and made things worse, and the
 * comment above says why: a tilt held while it converges gets taken on as
 * level, and the gesture dissolves underneath the player.
 *
 * But that is only true while a gesture can fire. So the two are separated.
 * For the first couple of seconds after level has been taken from a single
 * frame, the app watches and learns fast and turns nothing: there is no
 * gesture to dissolve, because none can fire yet. By the end of it level is
 * where the head has actually been sitting, which is what every angle after
 * it is measured from.
 */
const SETTLE_MS = 2000;
const NEUTRAL_FAST_TAU_MS = 400;
/**
 * Less sensitive rather than switched off was tried here, and it cannot
 * work. Measured, on the case this is for — the camera catching somebody
 * with their head 25 degrees down in the music, who then sits up to play:
 *
 *   0.4s  head 0°   level -25°
 *   0.8s  head 0°   level -24°   PAGE TURNED
 *   4.2s  head -20° level 0°     PAGE TURNED BACK
 *
 * Sitting up is 25 degrees of movement away from a level that is 25 degrees
 * wrong, arriving with a flick and held still afterwards. A deliberate tilt
 * is 20 degrees of movement away from a level that is right, arriving with a
 * flick and held still afterwards. Inside the window those two are the same
 * measurement, and raising the bar raises it for both: at 16 degrees the
 * sit-up still turned the page, and the real gesture three seconds later
 * turned it back.
 *
 * What tells them apart is time — a posture is still there seconds later —
 * and time is the one thing a window two seconds wide does not have. So
 * inside it the honest answer is to turn nothing, and to say so on the
 * panel.
 *
 * A wink and a thumb are not in this bind at all. Eyelid geometry and a hand
 * shape owe nothing to where this head rests, so the window has nothing to
 * say about them. A thumb gets a longer hold for the jitter of the first
 * frames, which is a different and much smaller problem; a wink, which is
 * already the most deliberate gesture here, gets nothing.
 */
const SETTLE_HOLD_X = 1.6;
let settleUntil = 0;
/** Still working out where this head rests, and so harder to set off. */
const settling = () => frameNow < settleUntil;

/** How far the head is tilted, in radians, from where this head rests. */
function headRoll(landmarks) {
  const a = landmarks[33];
  const b = landmarks[263];
  if (!a || !b) return 0;
  const raw = Math.atan2(b.y - a.y, b.x - a.x);

  // First sight, or a new person: take where they are as level at once. There
  // is no useful halfway state to sit in while it converges.
  if (neutralRoll === null || frameNow - neutralSeenAt > NEUTRAL_FORGET_MS) {
    /**
     * One frame is a guess, so take a couple of seconds over it and turn
     * nothing until it is done — but only when the guess is actually new.
     *
     * A face is lost and found again constantly: a pianist reading the left
     * hand is looking away from the camera for seconds at a time, and three
     * of them is all it takes to come back through here. Starting the window
     * every time would put a two-second hole in the gesture at the exact
     * moment they look up to turn. Coming back to the same posture is the
     * same player in the same chair, and the level already worked out for
     * them still stands.
     */
    const fresh = neutralRoll === null || Math.abs(raw - neutralRoll) > tiltLimit();
    neutralRoll = raw;
    awaySince = null;
    rollHistory.length = 0;
    if (fresh) settleUntil = frameNow + SETTLE_MS;
  }
  const dt = Math.max(0, Math.min(500, frameNow - neutralSeenAt));
  neutralSeenAt = frameNow;

  const roll = raw - neutralRoll;

  // The rate window is 300 milliseconds, not nine frames.
  //
  // Nine frames is 300ms only while the camera holds 30, and it does not: a
  // page being rendered, a warm iPad or another app turns 30 into 12 without
  // warning. At 8fps those nine frames spanned more than a second, so a slow
  // lean looked exactly like a flick and turned the page on its own.
  rollHistory.push({ at: frameNow, roll });
  while (rollHistory.length > 1 && frameNow - rollHistory[0].at > ROLL_WINDOW_MS) {
    rollHistory.shift();
  }
  const delta = roll - rollHistory[0].roll;
  rollRate = Math.abs(delta);

  // Level follows the head only while the head is still. Mid-movement it is a
  // gesture, and level stays where it was or the gesture dissolves underneath.
  // Not while calibrating: that asks the player to hold a tilt for a couple of
  // seconds, and level creeping towards it would make the tilt they performed
  // read as smaller than it was.
  const near = Math.abs(roll) < tiltLimit() * 0.6;
  const still = rollRate < tiltRate() * 0.5;

  if (calibrating) {
    // Asked to hold a tilt: level must not creep towards it.
  } else if (settling()) {
    // Nothing can fire, so nothing can dissolve: follow the head wherever it
    // is, moving or not. This is the auto-exposure jitter and the wrong seed
    // both gone in a few hundred milliseconds instead of a few seconds.
    neutralRoll += roll * (1 - Math.exp(-dt / NEUTRAL_FAST_TAU_MS));
  } else if (still) {
    const tau = near ? NEUTRAL_TAU_MS : NEUTRAL_SLOW_TAU_MS;
    neutralRoll += roll * (1 - Math.exp(-dt / tau));
  }

  // Steadily away for longer than any gesture lasts: that is where this head
  // sits now, whatever it was doing when the camera opened.
  /**
   * And a posture far from level is taken on by the clock, as always — only
   * much sooner while the window is open.
   *
   * This is what separates the two things that look identical in a single
   * frame: a head held 25 degrees over because the camera caught somebody
   * with their head down in the music, and a head held 25 degrees over
   * because they are turning a page. Both are far from level and both are
   * still. What differs is how long they last.
   *
   * While the window is open a gesture has to be held 450ms, so 700ms of
   * holding still is past every gesture there is and is a posture. After the
   * window, level is trustworthy and a lean is allowed to be a lean for
   * longer.
   */
  if (calibrating || settling() || near || !still) awaySince = null;
  else if (awaySince === null) awaySince = frameNow;
  else if (frameNow - awaySince > NEUTRAL_ADOPT_MS) {
    neutralRoll = raw;
    awaySince = null;
  }

  onsetAge += 1;
  // Away from level, not back towards it. Straightening up from a lean is quick
  // too, and it sweeps back down through every angle it came up through — which
  // is how "I looked back and the page had turned" happens. Only movement that
  // deepens a tilt starts one.
  if (rollRate > tiltRate() && delta * roll > 0) {
    onsetAge = 0;
    onsetSign = Math.sign(roll);
  }

  return roll;
}

function eyeSignal(landmarks) {
  const a = eyeOf(landmarks, EYE_A);
  const b = eyeOf(landmarks, EYE_B);
  const top = landmarks[FACE_TOP];
  const bottom = landmarks[FACE_BOTTOM];
  if (!a || !b || !top || !bottom) return null;

  const height = dist(top, bottom);
  if (!(height > 0)) return null;

  // Facing a camera, the player's right side falls on the left of the image —
  // the frame the landmarks come from is not mirrored, whatever the preview
  // does. So the eye further left is theirs on the right, and no naming
  // convention has to be trusted for that.
  const right = a.x < b.x ? a : b;
  const left = right === a ? b : a;

  const sum = left.gap + right.gap;
  // Both eyes shut is a blink, and the ratio of two numbers near zero is noise.
  if (sum / height < BOTH_SHUT) return { asym: 0, absDiff: 0, openL: 0, openR: 0 };

  // Positive when the right eye is the more closed one, which is the direction
  // the panel promises turns the page forward.
  return {
    asym: (left.gap - right.gap) / sum,
    absDiff: Math.abs(left.gap - right.gap) / height,
    openL: left.gap / height,
    openR: right.gap / height,
  };
}

function updateHeadPose(landmarks) {
  const nose = landmarks[1];
  const eyeA = landmarks[33];
  const eyeB = landmarks[263];
  if (!nose || !eyeA || !eyeB) return;

  const interEye = dist(eyeA, eyeB) || 1e-6;
  headYaw = (dist(nose, eyeA) - dist(nose, eyeB)) / interEye;

  yawHistory.push(headYaw);
  while (yawHistory.length > Math.round(GESTURE_FPS * 0.15)) yawHistory.shift();
  yawSwing = Math.max(...yawHistory) - Math.min(...yawHistory);

  const points = [nose, eyeA, eyeB];
  headMotion = prevPoints
    ? points.reduce((sum, p, i) => sum + dist(p, prevPoints[i]), 0) / points.length / interEye
    : 0;
  prevPoints = points.map((p) => ({ x: p.x, y: p.y, z: p.z }));
}

/**
 * A camera that has stopped is the one failure nobody can see.
 *
 * This used to be `if (readyState < 2) return` and nothing else, so a video
 * element that had been paused — which Android does freely after a full
 * screen overlay, a sign-in window or a trip to another app — left the
 * gesture dead with no sign of it anywhere. The score sits there and tilting
 * your head does nothing, which is indistinguishable from the gesture being
 * broken.
 *
 * There are two ways the picture stops and they look nothing alike. The
 * element can be paused, which freezes its clock; or the track can be taken
 * away, which freezes the picture and leaves the clock running. Both are
 * checked, because checking only the first one caught only the first one.
 */
const CAMERA_STALL_MS = 2500;
let faceFrames = 0; // only so the cost of anything else can be measured
/**
 * When a face was last actually found, and how long that may go on.
 *
 * The report this exists for: it works, then it stops, and the only cure is
 * to leave the app and come back. Nothing is logged when it happens and the
 * panel still says "camera on" — because the camera is on. What an app
 * switch does that nothing else does is throw the camera away and take a new
 * one, which points at the picture rather than at the gesture.
 *
 * A camera handed back by this phone after another app has had it can
 * deliver a feed whose clock advances — so the stall watchdog is satisfied —
 * while the picture itself is dead. No face is ever found in it, no gesture
 * ever fires, and nothing is wrong as far as any check here could tell.
 *
 * Thirty seconds without a face is not proof of that. It is, though, long
 * enough that a player standing at a stand has been in view for some of it,
 * and a restart now costs a couple of hundred milliseconds and is invisible.
 * The cheap recovery is worth more than the certainty.
 */
// How long a preview may sit there holding a live track and no picture.
const NO_DATA_MS = 2500;
let noDataSince = 0;
// Since when the track has been muted, or zero. A muted track is waited on,
// never replaced: replacing it is what made this unrecoverable.
let mutedSince = 0;
/**
 * Whether this camera has ever put a picture on the screen.
 *
 * "Going to the home screen and back is fine; going to another app and back
 * is not." The difference is that another app may have taken the camera, and
 * what comes back is an element that never starts at all — as against one
 * that was running and got paused.
 *
 * Those two want opposite treatment and were getting the same. `play()` is
 * the right cheap fix for a preview that was working a moment ago; for one
 * that has never produced a frame it is three wasted goes, at two and a half
 * seconds each, before anything asks for a new camera.
 */
let sawData = false;
// How many cameras in a row have been handed to this element and produced
// nothing. One is bad luck; two says the element is the problem.
let blindRestarts = 0;
// How many times load() has been tried on the current camera, and how long
// it is given to show whether it worked.
let loadTries = 0;
const LOAD_GRACE_MS = 700;

/**
 * A new `<video>`, because a new stream was not enough.
 *
 * From the player's phone: "the preview never produced a picture" fires,
 * a fresh camera is taken, and the replacement is just as blind —
 * attempts three, four, five and six, all `video rs0 t0.0`, inside five
 * seconds. Restarting the stream demonstrably does not help. Closing the
 * app and opening it again does.
 *
 * The thing that differs between those is not the camera and not the
 * stream: it is this element. So once a replacement stream has failed to
 * revive it, the element is replaced too, which is the part of "close it
 * and open it again" that was actually doing the work.
 *
 * Everything reaches the preview through `el.camPreview`, and nothing
 * listens for events on it, so swapping it is a matter of building the same
 * tag and repointing that one reference.
 */
function freshPreview(why) {
  const old = el.camPreview;
  if (!old) return;
  const next = document.createElement("video");
  next.id = old.id;
  next.className = old.className;
  // Both, because the attribute is what the autoplay rules read and the
  // property is what the element plays by.
  next.setAttribute("playsinline", "");
  next.setAttribute("muted", "");
  next.playsInline = true;
  next.muted = true;
  next.hidden = old.hidden;
  try {
    old.pause();
  } catch {
    // Already gone, which is the state we were heading for anyway.
  }
  old.srcObject = null;
  // `replaceWith` on an element with no parent does nothing at all, and
  // would leave `el.camPreview` pointing at something detached — which
  // never decodes, for ever, which is this bug wearing yet another face.
  if (old.parentNode) old.replaceWith(next);
  else (el.watch ?? document.body).appendChild(next);
  el.camPreview = next;
  watchFresh(next);
  // A new element deserves its own go at load(); a new *stream* into the
  // old one does not, which is why this is reset here and not in
  // openCamera. Resetting per camera meant every restart cycle paid for two
  // more attempts at something already shown not to work — 3175ms became
  // 8569ms, which the suite caught.
  loadTries = 0;
  noteStart(`new preview element${next.isConnected ? "" : " (NOT IN THE PAGE)"}: ${why}`);
}
let lastFaceAt = 0;   // a real face, or zero for never
let cameraOnAt = 0;   // when this camera started, so "never" still has a clock
const NO_FACE_RESTART_MS = 30000;
/**
 * Once per camera, and then never again until a face is seen.
 *
 * Nobody is in front of the stand during the sermon, and a camera that
 * restarts every thirty seconds for an hour would fill the start log —
 * twenty-four lines of it — with the same entry and throw away the history
 * that makes the log worth having. It would also be a loop: if a new camera
 * does not fix the picture, asking for another one will not either.
 */
let triedBlindRestart = false;
let lastSeenTime = -1; // the video's own clock, which stops when it does
let lastAdvanceAt = 0;
let reviving = false;
// How many times play() has been tried on this stall without the picture
// moving again. A live track whose clock will not restart is not going to be
// talked round, so after a few goes it is treated as an ended one.
const REVIVE_TRIES = 3;
let reviveTries = 0;

/**
 * Hand the camera back to the one start path, from wherever it was lost.
 *
 * `stopGesture` puts `gestureWanted` back to false, and `beginWatching` sets
 * it true again — in that order, because the retry watchdog reads it.
 */
function restartCamera(why) {
  stopGesture(why);
  beginWatching();
}

async function reviveCamera() {
  // Not while the camera is still being started: the two would be setting
  // srcObject and calling play() over each other.
  if (reviving || !gestureTimer) return;
  reviving = true;
  try {
    const track = camStream?.getVideoTracks?.()[0];
    const ended = !camStream || !track || track.readyState === "ended";

    // Muted is not broken. Whatever else is wrong, taking this stream away
    // loses the `unmute` that is the only thing that can end it.
    if (!ended && track.muted) {
      noteStart("still muted; waiting rather than taking another camera");
      return;
    }

    /**
     * Paused is paused, whatever else is true.
     *
     * `no data from the preview: readyState 0, paused true` — the element
     * was not broken, not blind and not waiting on a camera. It was simply
     * not playing, and `play()` is the whole of the cure.
     *
     * The previous round took `play()` away from exactly this case, on the
     * reasoning that an element which has never shown a picture will not be
     * talked round by it. That reasoning is right about a preview the
     * browser has given up on and wrong about one nobody ever started, and
     * it removed the only remedy the second kind has. Checked before any of
     * that, because it costs nothing and settles most of it.
     */
    if (!ended && el.camPreview.paused) {
      setProgress("Restarting the camera…");
      // Checked, not believed. A play() that resolves while leaving the
      // element paused is what an aborted one does, and this branch sits
      // above the load() remedy — so believing it meant looping here for
      // ever, logging "play() worked" at a preview that was still paused,
      // and never reaching the thing that might have fixed it.
      //
      // Third place in this file to make this mistake: openCamera's
      // discarded AbortError, the play() after load(), and here. The rule
      // that comes out of it: never record what a call returned, only what
      // the state became.
      const failed = await el.camPreview
        .play()
        .then(() => (el.camPreview.paused ? "still paused" : ""))
        .catch((err) => err?.name || "play failed");
      noteStart(`the preview was paused; play() ${failed || "worked"}`);
      lastSeenTime = -1;
      lastAdvanceAt = performance.now();
      noDataSince = 0;
      setProgress("");
      if (!failed) return;
      // It would not play. Fall through and take the element apart.
    }

    /**
     * `load()`, which this app had never once called.
     *
     * A live unmuted track, an element that is playing, and `readyState 0`:
     * a media element that has a perfectly good source and has simply not
     * attached itself to it. `load()` is the documented way to make one go
     * back and select its resource again, and it is the obvious thing to
     * try before concluding the element is beyond help — which is what the
     * last two rounds concluded, in both cases wrongly.
     *
     * Twice, then stop: if re-selecting the source has not worked by then
     * it is not going to, and the element really does need replacing.
     */
    if (!sawData && el.camPreview.readyState === 0 && loadTries < 2) {
      loadTries++;
      /**
       * `load()` leaves the element paused. That is the spec: it aborts,
       * resets readyState to HAVE_NOTHING and sets `paused`. So the play()
       * after it is not a tidy-up, it is the half that makes load() mean
       * anything — and its result was being thrown away with `.catch(() => {})`.
       *
       * The player's log, the round this shipped:
       *
       *     the preview has a source and has not attached to it; load() 1
       *     no data from the preview: readyState 0, paused true, track live
       *
       * load() called, element paused, and the log recording it as if the
       * remedy had been applied. This is the same mistake as the discarded
       * AbortError in openCamera, made again two hundred lines away: a
       * failure swallowed is a round of this spent finding it twice.
       */
      // Written before the attempt, not after it. A load() that never returns
      // would otherwise leave the log with no sign that it had been tried —
      // and "nothing tried" and "something is still trying" need opposite
      // fixes. The outcome follows below, and only when there is bad news.
      noteStart(`the preview has a source and has not attached to it; load() ${loadTries}`);
      let loadFailed = "";
      try {
        el.camPreview.load();
        el.camPreview.srcObject = camStream;
        loadFailed = await el.camPreview
          .play()
          .then(() => (el.camPreview.paused ? "still paused" : ""))
          .catch((err) => err?.name || "play failed");
      } catch (err) {
        loadFailed = err?.name || "load threw";
      }
      if (loadFailed) noteStart(`load() ${loadTries} FAILED: ${loadFailed}`);
      // A load that will not play is a load that has not helped, and waiting
      // the grace to be told so again is a wasted cycle. Spend the second
      // attempt now, and if that is gone, go on down to the swap.
      if (!loadFailed || loadTries < 2) {
        lastSeenTime = -1;
        lastAdvanceAt = performance.now();
        // A short grace, not another full no-data cycle. Whether load() worked
        // shows within a frame or two, and making each attempt wait two and a
        // half seconds added five seconds to every case where it does not help
        // — which the suite caught at once: 3175ms became 13240ms.
        noDataSince = performance.now() - (NO_DATA_MS - LOAD_GRACE_MS);
        return;
      }
      // Out of remedies. Straight on down to the swap in this same pass,
      // rather than waiting a grace to be told the same thing again.
      noDataSince = 0;
    }

    // An element the browser has stopped feeding is not going to be talked
    // round. Only one that was working and merely stopped is.
    const neverStarted = !sawData;

    // A second blind camera in a row is not the camera's fault.
    if (neverStarted && ++blindRestarts >= 2) {
      blindRestarts = 0;
      freshPreview("a new stream did not wake the old element");
    }

    if (ended || neverStarted || reviveTries >= REVIVE_TRIES) {
      /**
       * This used to ask for the camera itself, and that was the bug.
       *
       * It was a second `getUserMedia` with no time limit, no attempt token
       * and nothing anywhere to retry it — sitting in the exact path that
       * runs when you come back from another app, because Android ends the
       * track when the app goes away. When it hung, because the app you had
       * just left had not let the camera go yet, `reviving` stayed true for
       * ever (its `finally` never runs) and every later stall returned at the
       * guard above.
       *
       * And it hid behind `gestureTimer`. The frame loop was still installed,
       * so the loop span on a frozen picture while `startGesture` returned
       * "already running", the retry watchdog stood down, and coming back to
       * the app did nothing — all three of them told that the gesture was
       * running. No camera was ever acquired, so no camera indicator ever
       * appeared; and it came back without a restart when the hung request
       * finally answered, which reads as "sometimes the second trip back
       * works".
       *
       * Asking for a camera is one path now, with one time limit and one
       * retry behind it.
       */
      reviveTries = 0;
      restartCamera(
        ended
          ? "the stream ended"
          : neverStarted
            ? "the preview never produced a picture"
            : "the picture would not restart"
      );
      return;
    }

    // A paused element is the common case and the cheap one: the stream is
    // still live, it just is not playing. No camera is asked for here.
    reviveTries++;
    setProgress("Restarting the camera…");
    await el.camPreview.play().catch(() => {});
    lastSeenTime = -1;
    lastAdvanceAt = performance.now();
    setProgress("");
  } finally {
    reviving = false;
  }
}

function onGestureFrame() {
  if (!landmarker) return;
  const video = el.camPreview;
  const now = performance.now();

  // Whether the picture is moving, which is not the same question as whether
  // the element is ready. A paused video still reports readyState 2 and still
  // hands over its last frame for ever, so asking readiness finds nothing
  // wrong while the gesture quietly reads one frozen face thirty times a
  // second. Its own clock is the thing that stops.
  // But the clock is only half of it, and the other half is the half that
  // happens on a stand. When another app *takes* the camera — a call, a video
  // meeting, the camera app — the track ends, and the element does not care:
  // it stays unpaused at readyState 4 with its own clock still running and its
  // last frame on offer for ever. Measured: a minute after the camera was
  // revoked, 1893 frames of face detection had run on one frozen picture, no
  // stall had been detected and nothing had tried to get the camera back. The
  // score just sits there and tilting your head does nothing.
  //
  // An ended track also cannot recover on its own, so there is nothing to wait
  // 2.5 seconds for.
  const track = camStream?.getVideoTracks?.()[0];
  if (!track || track.readyState === "ended") {
    reviveCamera();
    return;
  }

  if (video.currentTime !== lastSeenTime) {
    lastSeenTime = video.currentTime;
    lastAdvanceAt = now;
    reviveTries = 0; // the picture is moving; whatever that was, it is over
    if (video.readyState >= 2 && video.currentTime > 0) {
      sawData = true;
      blindRestarts = 0; // this element works; start counting again from here
      loadTries = 0;
    }
  }
  if (!lastAdvanceAt) lastAdvanceAt = now;

  if (now - lastAdvanceAt > CAMERA_STALL_MS) {
    reviveCamera();
    return;
  }
  /**
   * An element with no data is not a reason to do nothing for ever.
   *
   * This was a bare `return`, and it is the line the loop was dying on: the
   * camera open, the track live, the panel saying "camera on", and every
   * single frame turning round here before anything was counted, revived or
   * written down. `frames 0`, on the player's phone, three builds running,
   * with an empty log underneath it — because the two watchdogs that would
   * have noticed both sit below this line.
   *
   * A preview that has not produced data a couple of seconds after the
   * camera opened is not going to on its own.
   */
  if (video.readyState < 2) {
    /**
     * A track can be live and still handing over nothing.
     *
     * `MediaStreamTrack.muted` means exactly that: the source cannot
     * provide data at the moment. On Android it is what another app holding
     * the camera looks like from in here — a live track, a playing element,
     * `readyState 0`, and frames that never come.
     *
     * Nothing in this file had ever read that flag, so every round of this
     * treated it as a broken stream and threw it away. That was worse than
     * doing nothing: a muted track un-mutes by itself the moment the camera
     * is free, and tearing it down every two and a half seconds to ask for
     * another one — which is muted too, because the other app still has it
     * — is a loop that cannot end. Attempts eight through fifteen, in the
     * player's log, in eleven seconds.
     *
     * So it is left alone and waited for. The `unmute` event is attached
     * where the stream is taken.
     */
    const t = camStream?.getVideoTracks?.()[0];
    if (t?.muted) {
      if (!mutedSince) {
        mutedSince = now;
        noteStart("the camera track is muted — another app is probably using it");
        setCardMessage("Another app is using the camera. It will come back on its own.");
      }
      noDataSince = 0;
      return;
    }
    if (mutedSince) {
      mutedSince = 0;
      setCardMessage("");
    }

    if (!noDataSince) noDataSince = now;
    else if (now - noDataSince > NO_DATA_MS) {
      noDataSince = 0;
      noteStart(
        `no data from the preview: readyState ${video.readyState}, ` +
        `paused ${video.paused}, track ${t ? (t.muted ? "muted" : t.readyState) : "none"}` +
        // What the element got to, which is the thing that says *where* the
        // attachment stops. No `loadedmetadata` at all is a stream that never
        // reached the element; `loadedmetadata` without `loadeddata` is an
        // element that was handed the stream and never given a frame to
        // decode — two different faults that look identical from `frames 0`.
        `${previewWatch ? ` [${previewWatch.report()}]` : ""}`
      );
      reviveCamera();
    }
    return;
  }
  noDataSince = 0;

  // A live clock and a dead picture look the same to everything above this
  // line. The only thing that can tell them apart is whether a face is ever
  // found, and the only cure is a new camera.
  // Counted from the last face, or from when this camera started if there
  // has never been one — a camera that is blind from its first frame is the
  // case most worth catching.
  const sinceFace = now - Math.max(lastFaceAt, cameraOnAt);
  if (!triedBlindRestart && cameraOnAt && sinceFace > NO_FACE_RESTART_MS) {
    triedBlindRestart = true;
    restartCamera(`no face for ${NO_FACE_RESTART_MS / 1000}s — the picture may be dead`);
    return;
  }

  // Every third tick is the hand's, and it is taken from the face rather than
  // added alongside it. Only when there is something for it to do: a score
  // with no chords to move would cost a face frame for a report nobody is
  // waiting on.
  // Not while calibrating: that counts itself down a frame at a time against
  // GESTURE_FPS, so taking one tick in three would quietly make it half again
  // as long, and it is a thing somebody is sitting still for.
  visionTick++;
  if (thumbsOn && recognizer && !calibrating
      && visionTick % HAND_EVERY === 0) {
    onHandFrame();
    return;
  }

  faceFrames++;
  try {
    gestureFrame();
  } catch (err) {
    // Anything thrown here fires thirty times a second and, without this, does
    // so entirely silently — the gesture simply stops working with no sign of
    // why. Say it on the panel and keep the rest of the app alive.
    console.error("gesture frame failed:", err);
    el.gestureAsym.textContent = `Gesture error: ${err.message}`;
  }
}

function gestureFrame() {
  const result = landmarker.detectForVideo(el.camPreview, performance.now());
  const face = result.faceLandmarks?.[0];
  if (face) {
    lastFaceAt = performance.now();
    triedBlindRestart = false; // a face proves the picture; start again from there
  }
  processFrame(face, result.faceBlendshapes?.[0]?.categories);
}

/**
 * Everything that happens once a face has been found.
 *
 * Split out so a test can drive it with landmarks it makes up. A headless
 * camera has no face in it, so this whole path — the eye measure, the
 * thresholds, the vote counting, the turn itself — used to ship unexercised,
 * and it broke twice in a row with nothing to notice.
 */
/**
 * @param now  When this frame happened, in milliseconds. Defaults to the clock.
 *             Passing it lets the harness replay one physical gesture at any
 *             frame rate, which is the only way to check that the frame rate
 *             does not change what the gesture feels like.
 */
function processFrame(landmarks, shapes, now = performance.now()) {
  frameNow = now;
  if (landmarks) updateHeadPose(landmarks);
  if (!shapes || !landmarks) {
    gestureHold = 0;
    // Hold the calibration clock rather than filling a phase with nothing.
    // Without this it counts down against an empty frame and reports a result
    // built from no samples at all.
    prevPoints = null;
    yawHistory.length = 0;
    yawSwing = 0;
    rollHistory.length = 0;
    rollRate = 0;
    onsetAge = Infinity;
    onsetSign = 0;
    if (calibrating) {
      calibrating.until += 1 / GESTURE_FPS;
      el.gestureAsym.textContent = "Waiting — no face in frame. Move into view.";
    } else {
      el.gestureAsym.textContent = `no face in frame${gestureLine()}${handLine()}`;
    }
    return;
  }

  // Far enough round and the far eye's landmarks are guesswork. Nobody reads a
  // score from there either, so nothing is lost by declining to act on it.
  const poseReliable = Math.abs(headYaw) < MAX_YAW;
  const eyes = landmarks ? eyeSignal(landmarks) : null;
  const left = eyes ? eyes.openL : 0;
  const right = eyes ? eyes.openR : 0;
  const asym = eyes ? eyes.asym : 0;
  const absDiff = eyes ? eyes.absDiff : 0;

  // Kept only to show alongside, so the two measures can be compared on a real
  // face instead of argued about.
  const bsDiff = blendshape(shapes, "eyeBlinkLeft") - blendshape(shapes, "eyeBlinkRight");

  if (calibrating) {
    // In tilt mode the measurement is an angle, and its sign is the whole
    // point — it is what says which way "right" came out on this camera. So the
    // signed roll is what gets recorded, not its size.
    if (gestureMode === "tilt") {
      const roll = headRoll(landmarks);
      // How fast the head moved, as well as how far. Both gates are measured
      // through the same camera at the same angle, so both have to be learned
      // from it — see finishTiltCalibration.
      const phase = phases()[calibrating.index].key;
      (calibrating.rates[phase] ??= []).push(rollRate);
      return sampleCalibration(roll, Math.abs(roll), 1);
    }
    return sampleCalibration(asym, Math.abs(asym), absDiff);
  }

  // Back to judging the raw difference between the eyes.
  //
  // Two attempts to handle head movement on top of this went in and came
  // straight back out: refusing frames while the head moved, and subtracting a
  // slow baseline. The first would have made the gesture unusable, and the
  // second was tuned against simulated signals rather than a real face — it
  // absorbed the wink along with the movement, and the readout below is here
  // because there was no way to see that happening.
  //
  // Movement still needs an answer. It will be a measured one this time.
  const shaking = yawSwing > MAX_YAW_SWING || !poseReliable;
  const sign = (calibration?.forwardSign ?? 1) * (swapEyes ? -1 : 1);
  const signed = asym * sign;

  recordFrame({
    t: nowSeconds() % 1000,
    l: left, r: right, d: asym, y: headYaw, s: yawSwing, p: poseReliable,
  });
  notePeaks(left, right, asym);

  if (gestureMode === "tilt") {
    // The swing veto does not apply here, and applying it made the gesture veto
    // itself. It exists because a wink moves no head at all, so head movement
    // during one can only be something else — reasoning that says nothing about
    // a gesture which *is* head movement. Worse, the yaw proxy is built from
    // nose-to-eye-corner distances, and rolling the head changes those: a tilt
    // arriving at the speed this mode demands registered as a shake and threw
    // away the first four frames of every one. What separates a deliberate tilt
    // from swaying is its own angle and onset, below; nothing else is needed.
    const unstable = !poseReliable;
    const roll = headRoll(landmarks);
    const towards = roll * tiltSign() > 0 ? "forward" : "back";
    const deg = (rad) => `${rad >= 0 ? "+" : ""}${((rad * 180) / Math.PI).toFixed(0)}°`;
    el.gestureAsym.textContent =
      `tilt  roll ${deg(roll)} (${towards})  moving ${((rollRate * 180) / Math.PI).toFixed(0)}°/0.3s` +
      `  held ${Math.round(peakHeld)}/${gestureMode === "tilt" ? TILT_HOLD_MS : gestureHoldMs}ms${unstable ? "  TURNED AWAY" : ""}` +
      // Said rather than left to be guessed at: for the first couple of
      // seconds the numbers move and nothing turns, and silence there reads
      // as the gesture being broken.
      `${settling() ? `  SETTLING ${Math.round(settleUntil - frameNow)}ms — working out level, turning nothing` : ""}\n` +
      `needs  past ${((tiltLimit() * 180) / Math.PI).toFixed(0)}°, flicked there faster than ` +
      `${((tiltRate() * 180) / Math.PI).toFixed(0)}°/0.3s  —  ` +
      `${onsetAge > ONSET_FRAMES ? "no flick yet" : `flicked ${onsetAge}f ago`}` +
      handLine();
    return decide(unstable ? 0 : tiltDirection(roll), unstable);
  }

  el.gestureAsym.textContent =
    `now  openL ${left.toFixed(3)}  openR ${right.toFixed(3)}  diff ${asym >= 0 ? "+" : ""}${asym.toFixed(2)}` +
    `  gap ${absDiff.toFixed(3)}/${limitsFor(signed > 0 ? 1 : -1).gate.toFixed(3)}` +
    `  held ${Math.round(peakHeld)}/${gestureMode === "tilt" ? TILT_HOLD_MS : gestureHoldMs}ms${!poseReliable ? "  TURNED" : shaking ? "  SHAKING" : ""}\n` +
    `peak openL ${peaks.l.toFixed(3)}  openR ${peaks.r.toFixed(3)}  diff ${peaks.net.toFixed(2)} ` +
    `/ ${limitsFor(signed > 0 ? 1 : -1).threshold.toFixed(2)}   yaw ${headYaw.toFixed(2)}/${MAX_YAW}` +
    ` swing ${yawSwing.toFixed(2)}/${MAX_YAW_SWING}` +
    `   blendshape diff ${bsDiff >= 0 ? "+" : ""}${bsDiff.toFixed(2)}` +
    handLine();

  decide(shaking ? 0 : winkDirection(signed, absDiff), shaking);
}

/**
 * Turn the page, or don't, on this frame's verdict.
 *
 * Shared by both gestures. Everything above it is the measurement, which is
 * where the two differ; the voting, the release latch and the cooldown are the
 * same rules whichever way the page was asked for, and having had two copies of
 * them is how one mode kept drifting away from the other.
 */
function decide(direction, shaking) {
  if (shaking) {
    recent.length = 0;
    gestureHold = 0;
    gestureDirection = 0;
    return;
  }

  // Held for two hundred milliseconds, not for six frames.
  //
  // Six frames is 200ms at 30 and half a second at 12, so the dwell that made
  // a gesture deliberate grew and shrank with whatever else the iPad was
  // doing. The window is time now, and the vote inside it is still a fraction
  // rather than a run, because a landmark drops out for a frame and that
  // should not undo the gesture.
  recent.push({ at: frameNow, d: direction });
  const span = (gestureMode === "tilt" ? TILT_HOLD_MS : gestureHoldMs) * 1.6;
  while (recent.length > 2 && frameNow - recent[0].at > span) recent.shift();

  // How long this direction has been going, and how cleanly.
  //
  // Measured from when it started rather than across a fixed buffer, so the
  // frames before the gesture began do not count against it — and a landmark
  // that drops out for a frame costs a vote rather than the whole gesture.
  const agreeing = direction === 0 ? [] : recent.filter((e) => e.d === direction);
  // A frame stands for the interval it ends, so the first agreeing frame is
  // worth one sampling gap of dwell. Without that a gesture of exactly the
  // hold length always measures one frame short of it — which at 30fps is the
  // difference between a 200ms wink working and not.
  const gap = recent.length > 1 ? (frameNow - recent[0].at) / (recent.length - 1) : 0;
  const heldFor = agreeing.length ? frameNow - agreeing[0].at + gap : 0;
  const sinceStart = agreeing.length
    ? recent.filter((e) => e.at >= agreeing[0].at).length
    : 0;
  const votes = agreeing.length;
  const needHeld = gestureMode === "tilt" ? TILT_HOLD_MS : gestureHoldMs;
  // A millisecond of slack, because heldFor is a sum of floating point frame
  // gaps and a gesture of exactly the hold length lands on 199.999999999998.
  const held =
    direction !== 0 && heldFor >= needHeld - 1 && votes / sinceStart >= VOTE_FRACTION;
  if (heldFor > peakHeld) peakHeld = heldFor;
  gestureHold = votes;
  gestureDirection = direction;

  // One turn per wink. A gesture that fires on a hold would otherwise fire
  // again every cooldown for as long as the eye stays shut, and holding a wink
  // a beat too long is the most natural thing in the world — so the eye has to
  // open again before the next one counts.
  if (direction === 0) {
    gestureLatched = false;
    peakHeld = 0;
  }

  /**
   * A latch with nothing left to clear it is a page turner that has stopped.
   *
   * The latch is released by the head reading level again, which is the
   * right rule while the level it is compared against is right. The
   * baseline can drift — the thing that re-adopts it stands down whenever
   * the player is moving, and a player is moving for most of a service — and
   * once it has, every frame reads as a direction, the latch never clears,
   * and no further turn fires.
   *
   * From the outside that is: the camera running, frames arriving, the panel
   * saying "camera on", and not one line in the log. Which is exactly the
   * report — "it works, then it stops, and you have to leave the app and
   * come back" — because leaving the app is the only path that reaches
   * `stopGesture`, and `stopGesture` is the only thing that was clearing
   * this.
   *
   * So the latch gets a clock, like everything else here that could stick.
   * Clearing the baseline rather than guessing a new one: `headRoll` takes
   * the next frame as level when it is null, which is the same thing it does
   * for a new player.
   */
  if (gestureLatched && frameNow - latchedAt > LATCH_MAX_MS) {
    const held = Math.round((frameNow - latchedAt) / 1000);
    gestureLatched = false;
    peakHeld = 0;
    neutralRoll = null;
    awaySince = null;
    noteStart(`unstuck: latched ${held}s with no way back to level; took it again`);
  }

  // Leaning over a chart to write on it is the same movement as a tilt, and a
  // page that turns under the pen takes the stroke with it. Writing is done
  // standing still with both hands anyway, so the hands-free turn waits; the
  // arrows and the keyboard do not.
  if (
    !gestureLatched &&
    held &&
    !inking &&
    // And not while the score is being read. A reading is minutes long,
    // the camera is live the whole time, and a player watching a progress
    // bar is a player whose face is doing all the things a page turner
    // watches for — so the score was read from page one and the reader
    // was left on the last page of the file, where nothing it had read
    // applied. "난 1페이지를 올렸는데 마지막 페이지로 간거야."
    !readingNow &&
    // The window is about level being unknown, and only a tilt is measured
    // from level. A wink is eyelid geometry and a thumb is a hand shape:
    // neither owes anything to where this head rests, so neither waits.
    !(settling() && gestureMode === "tilt") &&
    frameNow - lastGestureAt > GESTURE_COOLDOWN_S * 1000
  ) {
    gestureHold = 0;
    gestureLatched = true;
    latchedAt = frameNow;
    lastGestureAt = frameNow;
    const gesture = gestureMode === "tilt" ? "tilt" : "wink";
    state.turnedBy = gesture;
    // Say what the numbers were, every time, so a wrong turn explains itself
    // without anyone having to catch it happening.
    lastWinkReport = traceReport(`${gesture} ${direction > 0 ? "forward" : "back"}`);
    if (direction > 0) nextPage();
    else prevPage();
  }
}

// --- Calibration ---
//
// Thresholds cannot be constants here. What a wink looks like through one
// person's glasses under their lighting is not what it looks like through
// another's, and the only honest way to know whether this works for someone is
// to measure it on their face and show them the number.

const WINK_PHASES = [
  { key: "noise", seconds: 6, prompt: "Blink normally." },
  { key: "right", seconds: 6, prompt: "Wink your RIGHT eye. Repeat." },
  { key: "left", seconds: 6, prompt: "Wink your LEFT eye. Repeat." },
];
const TILT_PHASES = [
  { key: "noise", seconds: 6, prompt: "Head level. Sway as you would playing." },
  { key: "right", seconds: 6, prompt: "Flick your head RIGHT. Repeat." },
  { key: "left", seconds: 6, prompt: "Flick your head LEFT. Repeat." },
];
const phases = () => (gestureMode === "tilt" ? TILT_PHASES : WINK_PHASES);

/**
 * Say what the app is actually watching for, in the mode it is actually in.
 *
 * Three gestures turn pages, not two, and the head tilt was the one with no
 * description anywhere — it lived in a clause at the end of a checkbox label.
 * A gesture nobody has been told about reads as the app misfiring. The numbers
 * come from the constants above so the text cannot drift away from the code.
 */
function describeGesture() {
  const deg = (rad) => Math.round((rad * 180) / Math.PI);

  el.gestureHelp.textContent =
    gestureMode === "tilt"
      ? `Tilt right ${deg(tiltLimit())}° → forward\nTilt left → back`
      : "Wink right → forward\nWink left → back";

  el.holdLabel.textContent = gestureMode === "tilt" ? "Hold length (ms)" : "Wink length (ms)";
}

function setCardMessage(text) {
  el.gestureStatus.hidden = !text;
  el.gestureStatus.textContent = text || "";
  showWatch();
}

/** The card exists only while it has a prompt, a preview, or a problem. */
function showWatch() {
  el.watch.hidden = el.gestureStatus.hidden && el.camPreview.hidden && el.allowBtn.hidden;
  publishWatchHeight();
}

/**
 * Tell the stylesheet where the camera card ends, so the panel can stop above
 * it.
 *
 * The card floats over everything at the top of the screen and the panel grows
 * upward from the bottom. On an iPad they never meet; on a phone the panel
 * reached up behind the card and the first thing it hid was Open PDF. Nothing
 * in CSS can know the card's height — it depends on the prompt's wording and
 * whether the preview is up — so it is measured.
 */
function publishWatchHeight() {
  const bottom = el.watch.hidden ? 0 : Math.round(el.watch.getBoundingClientRect().bottom);
  document.documentElement.style.setProperty("--watch-bottom", `${bottom}px`);
}

// The card changes height on its own: a longer prompt wraps, the preview
// appears and disappears. Watching it is simpler than finding every caller.
if (typeof ResizeObserver === "function") {
  new ResizeObserver(publishWatchHeight).observe(el.watch);
}
window.addEventListener("resize", publishWatchHeight);

function startCalibration() {
  if (calibrating) {
    // A second press cancels: a calibration that cannot see a face would
    // otherwise wait forever with no way out.
    calibrating = null;
    el.camPreview.hidden = true;
    el.cancelCalibBtn.hidden = true;
    setCardMessage("");
    showWatch();
    el.calibrateBtn.textContent = "Calibrate";
    showCalibrationState();
    return;
  }
  el.calibrateBtn.textContent = "Cancel";
  el.cancelCalibBtn.hidden = false;
  // Out of the way, rather than half-covered. Everything calibration needs —
  // the prompt, your face, and the way out — is in the card at the top, and on
  // a phone the panel underneath it had nowhere to be that the card was not
  // already sitting on.
  showMenu(null);
  calibrating = {
    index: 0,
    samples: { noise: [], right: [], left: [] },
    rates: { noise: [], right: [], left: [] },
    eyePeaks: { right: 0, left: 0 },
    gapPeaks: { right: 0, left: 0 },
    until: 0,
  };
  el.camPreview.hidden = false;
  showWatch();
  nextCalibrationPhase();
}

function nextCalibrationPhase() {
  const phase = phases()[calibrating.index];
  calibrating.until = nowSeconds() + phase.seconds;
  setCardMessage(phase.prompt);
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

/**
 * Mean of the strongest `frac` of samples.
 *
 * A wink might be held for half a second of a six-second phase. Measured
 * against a synthetic hold of a known 0.85: at half a second the 90th
 * percentile reads 0.08, because nine tenths of the window is the pauses
 * between winks. The mean of the top tenth reads 0.75, and stays right as the
 * hold gets longer.
 */
function topMean(values, frac) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => b - a);
  const n = Math.max(3, Math.round(sorted.length * frac));
  const top = sorted.slice(0, Math.min(n, sorted.length));
  return top.reduce((a, b) => a + b, 0) / top.length;
}

function sampleCalibration(asym, closedEye, absDiff) {
  const phase = phases()[calibrating.index];
  calibrating.samples[phase.key].push(asym);
  if (phase.key !== "noise") {
    calibrating.eyePeaks[phase.key] = Math.max(calibrating.eyePeaks[phase.key], closedEye);
    calibrating.gapPeaks[phase.key] = Math.max(calibrating.gapPeaks[phase.key], absDiff);
  }
  const remaining = Math.max(0, calibrating.until - nowSeconds());
  el.gestureAsym.textContent =
    `${phase.prompt}  ${remaining.toFixed(0)}s\n` +
    `live  closed ${closedEye.toFixed(2)}  diff ${asym >= 0 ? "+" : ""}${asym.toFixed(2)}`;
  if (remaining > 0) return;

  calibrating.index += 1;
  if (calibrating.index < phases().length) return nextCalibrationPhase();

  finishCalibration();
}

function finishCalibration() {
  const { noise, right, left } = calibrating.samples;
  const rates = calibrating.rates;
  const eyePeaks = calibrating.eyePeaks;
  const gapPeaks = calibrating.gapPeaks;
  const mode = gestureMode;
  calibrating = null;
  el.camPreview.hidden = true;
  el.cancelCalibBtn.hidden = true;
  el.calibrateBtn.textContent = "Calibrate";
  showWatch();

  // A tilt is an angle, not a pair of eyelids. None of what follows applies to
  // it, so it does not run through any of it.
  if (mode === "tilt") return finishTiltCalibration(noise, right, left, rates);

  // Blinks are symmetric, so their asymmetry is the noise this has to clear.
  const noiseLevel = Math.max(percentile(noise.map(Math.abs), 0.95), 0.03);

  // Which sign belongs to which eye is not assumed. Cameras mirror, front and
  // rear differ, and the model's "left" is the subject's left, not the
  // viewer's — three chances to get it backwards. The calibration just records
  // which way each wink actually moved the difference.
  const rightSigned = topMean(right, 0.1);
  const rightSignedNeg = topMean(right.map((v) => -v), 0.1);
  const leftSigned = topMean(left, 0.1);
  const leftSignedNeg = topMean(left.map((v) => -v), 0.1);

  const rightLevel = Math.max(rightSigned, rightSignedNeg);
  const leftLevel = Math.max(leftSigned, leftSignedNeg);
  const forwardSign = rightSigned >= rightSignedNeg ? 1 : -1;

  const winkLevel = Math.min(rightLevel, leftLevel);
  const separation = winkLevel / noiseLevel;

  const threshold = thresholdFrom(noiseLevel, winkLevel);
  // If the eye never registers as closed, the model is not seeing the gesture
  // and every knob downstream is beside the point. A result like that must not
  // be stored, or the app spends the rest of the session obeying it — which is
  // what a threshold of 0.15 from a wink measured at 0.10 amounted to.
  const closedPeak = Math.max(eyePeaks.right, eyePeaks.left);
  if (closedPeak < 0.35) {
    setCardMessage(
      `Not saved — the wink did not register (${closedPeak.toFixed(2)}, needs 0.6).\n` +
      "More light, or move closer."
    );
    return;
  }

  // Each direction gets the limits its own wink earned. Taking the weaker of
  // the two and applying it to both is what left one eye working and the other
  // dead.
  const limits = (level, gapPeak) => ({
    threshold: thresholdFrom(noiseLevel, level),
    gate: Math.max(0.006, Math.min(0.02, gapPeak * 0.4)),
    level,
    gapPeak,
  });
  const forward = limits(
    forwardSign > 0 ? rightLevel : leftLevel,
    forwardSign > 0 ? gapPeaks.right : gapPeaks.left
  );
  const back = limits(
    forwardSign > 0 ? leftLevel : rightLevel,
    forwardSign > 0 ? gapPeaks.left : gapPeaks.right
  );
  const gapPeak = Math.min(gapPeaks.right, gapPeaks.left);
  const gate = Math.max(0.006, Math.min(0.02, gapPeak * 0.4));

  calibration = {
    scale: CALIBRATION_SCALE,
    mode: "wink",
    threshold, separation, forwardSign, rightLevel, leftLevel, noiseLevel,
    minAbsDiff: gate, gapPeak, forward, back,
    savedAt: new Date().toISOString().slice(0, 10),
  };
  staleCalibration = false;
  try {
    localStorage.setItem(CALIBRATION_KEY, JSON.stringify(calibration));
  } catch {}

  // Three words, then the numbers. The verdict is what someone needs in the
  // two seconds after calibrating; the levels behind it belong in the panel,
  // for the day something is wrong and they have to be asked for.
  const verdict =
    separation >= 2.5 ? "Good." : separation >= 1.5 ? "Will work, expect the odd miss." : "Unreliable — use the tap zones.";

  setCardMessage(`Calibrated. ${verdict}`);
  el.calibStatus.textContent =
    `forward ${forward.level.toFixed(2)}/${forward.threshold.toFixed(2)}  ` +
    `back ${back.level.toFixed(2)}/${back.threshold.toFixed(2)}  x${separation.toFixed(1)}`;
  showCalibrationState();
  setTimeout(() => setCardMessage(""), 12000); // then get off the score
}

/**
 * Turn three phases of head angles into a limit and a direction.
 *
 * Two things come out of this, and the second matters more than the first.
 * The limit is how far over counts, set from the tilt the player actually
 * performed rather than from a constant. The direction is which sign of roll
 * their right-hand tilt produced on this camera — measured, because a mirrored
 * preview, a front camera and a rear one give three chances to get it
 * backwards, and getting it backwards swaps forward and back.
 */
function finishTiltCalibration(noise, right, left, rates) {
  // Swaying at the keyboard is what a tilt has to clear, so the level phase is
  // deliberately not "hold still" — it is "sway as you would playing".
  const noiseLevel = Math.max(percentile(noise.map(Math.abs), 0.95), 0.03);

  const rightPos = topMean(right, 0.1);
  const rightNeg = topMean(right.map((v) => -v), 0.1);
  const leftPos = topMean(left, 0.1);
  const leftNeg = topMean(left.map((v) => -v), 0.1);

  const rightLevel = Math.max(rightPos, rightNeg);
  const leftLevel = Math.max(leftPos, leftNeg);
  const forwardSign = rightPos >= rightNeg ? 1 : -1;
  const level = Math.min(rightLevel, leftLevel);
  const deg = (rad) => ((rad * 180) / Math.PI).toFixed(0);

  // Under about nine degrees the tilt is inside the range a player sways
  // through anyway. No threshold rescues that, and storing it would spend the
  // session turning pages on posture.
  if (level < 0.15) {
    setCardMessage(
      `Not saved — tilt was only ${deg(level)}°, swaying reaches ${deg(noiseLevel)}°.\n` +
        "Tilt further and try again."
    );
    return;
  }

  // A fraction of what was performed, and capped at the default rather than
  // scaled from it. Calibrating with a big demonstrative tilt should not be a
  // way to sentence yourself to big tilts forever — this can lower the bar, and
  // the only thing that raises it is sway that would otherwise trip it.
  //
  // The absolute floor is a sanity guard and nothing more. It used to be 12
  // degrees, which quietly undid the measurement for anyone whose camera sees
  // them at an angle: a low music stand flattens every angle it sees, so the
  // floor was the binding gate rather than the sway it was meant to clear.
  // Sway is measured through the same camera, so `noiseLevel` is the floor that
  // actually means something.
  const limit = Math.min(0.3, Math.max(0.07, noiseLevel * 2, level * 0.4));
  const separation = level / noiseLevel;

  // The same again for how quickly a tilt has to arrive.
  //
  // This was a constant, and a constant is wrong here for exactly the reason
  // the angle was: a camera looking up at a guitarist flattens the roll it
  // sees, so it flattens the rate of change too, and the fixed requirement
  // became the thing blocking the gesture. Leaning is slowed by the same
  // factor, so the ratio between a flick and a lean survives — which is the
  // part that has to.
  const onset = Math.max(topMean(rates?.right ?? [], 0.1), topMean(rates?.left ?? [], 0.1));
  const swayRate = percentile((rates?.noise ?? []).map(Math.abs), 0.95);
  const rate = onset
    ? Math.min(ROLL_RATE, Math.max(0.04, swayRate * 1.5, onset * 0.5))
    : ROLL_RATE;

  calibration = {
    scale: CALIBRATION_SCALE,
    mode: "tilt",
    tilt: { limit, rate, forwardSign, rightLevel, leftLevel, noiseLevel },
    threshold: limit,
    separation,
    savedAt: new Date().toISOString().slice(0, 10),
  };
  staleCalibration = false;
  try {
    localStorage.setItem(CALIBRATION_KEY, JSON.stringify(calibration));
  } catch {}

  const verdict = separation >= 2.5 ? "Good." : "Will work, expect the odd miss.";

  setCardMessage(`Calibrated — ${deg(limit)}° turns the page. ${verdict}`);
  el.calibStatus.textContent =
    `right ${deg(rightLevel)}°  left ${deg(leftLevel)}°  sway ${deg(noiseLevel)}°  ` +
    `→ ${deg(limit)}° at ${deg(rate)}°/0.3s`;
  showCalibrationState();
  setTimeout(() => setCardMessage(""), 12000);
  describeGesture(); // the help text quotes the limit, which just changed
}

// ============================================================
// Keeping the screen on
//
// An iPad dims and locks after a couple of minutes with nothing touching it,
// and a player mid-piece is touching nothing — which is the entire point of the
// app. Without this the screen goes dark somewhere in the second page and every
// other thing here is beside the point.
// ============================================================

let wakeLock = null;

async function keepAwake() {
  if (wakeLock || !("wakeLock" in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    // The system drops the lock on its own — switching apps, low battery. The
    // handle is not reusable after that, so it is cleared and asked for again.
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
      render();
    });
  } catch (err) {
    // Refused rather than absent: a low battery, or the tab not being visible.
    // Nothing to do but say so on the panel.
    console.warn("wake lock refused:", err.message);
  }
  render();
}

// Leaving the app and coming back releases the lock without asking. Coming back
// to a score that is still open should not mean coming back to a screen that
// will go dark in two minutes.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (state.doc) keepAwake();
  // Coming back is when the camera is most likely to have been paused behind
  // our back, and it is also the moment somebody is about to need it.
  if (gestureTimer && el.camPreview.paused) el.camPreview.play().catch(() => {});

  // Leaving the app and coming back is what somebody does when the gesture
  // has not come up — "I went to another app and came back and it still
  // didn't work" — and until now that did nothing at all for a camera that
  // was not running. Two things have to happen, in this order.
  //
  // First: an attempt that began before this visit is waiting on something
  // that is not going to answer, and while it is in flight nothing below
  // will try. Write it off. The camera it was asking for may well have been
  // let go by whatever was holding it, which is the whole reason coming back
  // is a better signal than any timer.
  //
  // Measured against when the app came back rather than against a fixed five
  // seconds: an attempt that spanned the trip is suspect however young it
  // looks, and its deadline stopped counting for the whole of that trip.
  if (gestureWanted && !gestureTimer && starting && wentAway && startedAt < wentAway) {
    abandonStart("was still waiting when the app came back");
  }
  wentAway = 0;

  // Then: start again from scratch, with the retry count reset, because this
  // is a fresh chance rather than a continuation of the failed run.
  if (gestureWanted && !gestureTimer && !starting) {
    retries = 0;
    noteStart("camera retry on coming back");
    beginWatching();
  }
});

const wakeState = () =>
  !("wakeLock" in navigator) ? "unsupported" : wakeLock ? "held" : "off";

/**
 * Ask again, periodically, for as long as a score is open.
 *
 * One request at the moment the score opens is not enough, and a screen that
 * has quietly gone back to dimming is indistinguishable from one that was never
 * held — it was reported as "screen off" on an iPad with a score up. The system
 * takes the lock back on its own (a trip to the home screen, a low battery, a
 * refusal while the document was not yet visible), and the handle does not come
 * back with it. Asking again costs nothing when it is already held.
 */
let wakeTimer = null;

function watchWakeLock() {
  clearInterval(wakeTimer);
  wakeTimer = setInterval(() => {
    if (state.doc && !wakeLock && document.visibilityState === "visible") keepAwake();
  }, 20000);
}

// A touch is the one moment Safari is certain to allow it, so take it.
document.addEventListener(
  "pointerdown",
  () => {
    if (state.doc && !wakeLock) keepAwake();
  },
  { passive: true }
);

// ============================================================
// Store — the score itself, so it does not have to be picked again
//
// Picking a file out of iCloud Drive is the last thing anyone wants to be doing
// on a stand at the start of a piece. The score that was open last time is the
// score to open, on the page it was left on.
// ============================================================

const DB_NAME = "autopage";
const DB_STORE = "scores";
const LAST = "last"; // -> the id of the score to reopen
// A worship set is four to six songs, so a cap of five scores filled up with
// one Sunday and pushed the previous one out. Sets are the unit now, and they
// are what gets pruned: whole Sundays, oldest first.
const MAX_SETS = 4;
const MAX_LOOSE = 6; // scores opened on their own, belonging to no set

/**
 * Where a player's own recordings of a passage live.
 *
 * Keyed by their own id and found by the pin they belong to, because the pin
 * is what identifies the passage — not a name anybody typed. Audio, so not in
 * localStorage, which is a few megabytes shared with the ink, the cues and
 * the calibration.
 */
const TAKES_STORE = "takes";
const DB_VERSION = 2;

/**
 * Version 1 created the score store unconditionally.
 *
 * That is fine exactly once. On the way from 1 to 2 it throws
 * ConstraintError, the upgrade transaction aborts, and the database is left
 * at version 1 — which for somebody with a Sunday's worth of scores in there
 * means the app cannot open its own storage. Every store is checked for
 * before it is made, and nothing existing is touched: an upgrade that can
 * lose a player's scores is not worth any feature.
 */
/**
 * How long the library may take to open before it has not opened.
 *
 * Generous: an upgrade on a phone with a hundred megabytes of scores in it
 * is slow, and giving up on a database that was about to arrive would be the
 * worse failure of the two.
 */
const DB_WAIT_MS = 8000;

/** Why the library last refused to open, for the screen that has to say so. */
let libraryTrouble = "";

/**
 * Open the library — and come back either way.
 *
 * `indexedDB.open()` has a third ending, and it was unhandled. When another
 * tab holds the database open at an older version, the request fires
 * `blocked` and then does nothing at all: no success, no error, for ever. The
 * promise never settles, so every `await` behind it never returns — which is
 * not an error anybody can catch, print, or recover from.
 *
 * What that looks like from the front: the score list is empty, and picking a
 * file does nothing whatsoever. Reported as "갑자기 첫페이지가 열리고
 * 여기에서 open a score안됨", from a browser with two Volti tabs open.
 *
 * DB_VERSION is 2, so any tab still running a release from before the
 * recordings store blocks every newer tab on the device. Eighty tabs is a
 * normal day on that phone.
 *
 * So: `blocked` is an answer, a silence long enough is an answer, and both
 * say what to do about it rather than what went wrong.
 */
function openDb() {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      fn(arg);
    };

    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      // Private browsing, or storage switched off altogether.
      return reject(new Error(`this browser will not open the library — ${err.message}`));
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      if (!db.objectStoreNames.contains(TAKES_STORE)) {
        const takes = db.createObjectStore(TAKES_STORE, { keyPath: "id" });
        // Found by pin, and in the order they were made, which is the only
        // order anybody wants: this week against last week.
        takes.createIndex("pin", ["scoreId", "pinId", "at"]);
        takes.createIndex("score", "scoreId");
      }
    };
    req.onsuccess = () => finish(resolve, req.result);
    req.onerror = () => finish(reject, req.error ?? new Error("the library would not open"));
    req.onblocked = () => finish(reject, new Error(
      "another Volti tab is holding the library open — close the other Volti tabs, then reload this one"
    ));
    // Belt and braces: `blocked` is not fired by every browser, and a request
    // that simply never answers is the same silence from in here.
    setTimeout(() => finish(reject, new Error(
      "the library did not open — close any other Volti tabs, then reload this one"
    )), DB_WAIT_MS);
  });
}

/**
 * @param store  Which store. Defaulted, because every existing caller means
 *               the scores and passing it at forty call sites to add one
 *               feature is how an unrelated one gets broken.
 */
function dbDo(mode, fn, store = DB_STORE) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

/**
 * A score's identity is its contents.
 *
 * Not its filename: the same piece arrives as "score.pdf" from three different
 * places, and two copies of one file should be one entry with one bookmark
 * rather than two that disagree about which page you are on.
 */
async function scoreId(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Everything in the store: score records, set records, the `last` pointer. */
/**
 * Everything in the store — and, when there is nothing, which kind of
 * nothing it is.
 *
 * An empty list and a library that would not open looked identical here, and
 * the second one is not an empty library: it is a hundred megabytes of
 * scores behind a door. `catch { return [] }` turned the one into the other
 * and the screen said "no scores yet" over the top of somebody's whole
 * repertoire.
 */
async function allRecords() {
  try {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const store = db.transaction(DB_STORE, "readonly").objectStore(DB_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    });
    libraryTrouble = "";
    return rows;
  } catch (err) {
    libraryTrouble = err?.message ?? "the library would not open";
    noteStart(`library did not open: ${libraryTrouble}`);
    return [];
  }
}

const byNewest = (x, y) => (y.at ?? 0) - (x.at ?? 0);

/** Every stored score, newest first. */
async function recentScores() {
  return (await allRecords()).filter((r) => r && r.bytes && r.id).sort(byNewest);
}

/**
 * The folders, which are people.
 *
 * A record of its own in the same store as the scores and the sets, holding
 * a name and which scores have been opened under it. Separate from a set
 * because a set is a Sunday's running order and a folder is whose notes
 * these are — and because "remove this Sunday" must never be able to reach a
 * pupil's record.
 */
/**
 * The row of names.
 *
 * Shown once there is a second person to be, and never before: a pupil's own
 * iPad has one person on it, and a chooser with one choice on it is a control
 * that costs a glance and buys nothing.
 *
 * "Everyone" is a real place, not an absence — it is where every score opened
 * before folders existed still lives, and nothing has moved out of it.
 */
/**
 * The row of names in Score: everybody on this iPad.
 *
 * Drawn from the people list, not from the folder records, because there is
 * one list of people now. A folder is made the first time somebody is picked,
 * so a person who only ever receives markings never grows one and the storage
 * stays exactly as it was for them.
 *
 * Shown once there is a second person to be, and never before: a pupil's own
 * iPad has one person on it, and a chooser with one choice costs a glance and
 * buys nothing.
 *
 * "Everyone" is a real place, not an absence — it is where every score opened
 * before any of this still lives, and nothing has moved out of it.
 */
function showFolders() {
  showFolderSetup();
  const row = el.folderRow;
  if (!row) return;
  const list = readPeople();
  row.replaceChildren();
  row.hidden = !list.length;
  if (row.hidden) return;

  const chip = (name, on, go, extra = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `folder-chip${extra}`;
    b.textContent = name;
    b.setAttribute("aria-pressed", String(on));
    b.addEventListener("click", go);
    row.appendChild(b);
    return b;
  };

  chip("Everyone", !folderNow, () => { pickPerson(""); });
  for (const who of list) {
    chip(who.name, Boolean(who.folderId) && who.folderId === folderNow,
      () => { pickPerson(who.name); });
  }
}

/**
 * Names, in Setup, beside the list they are managed in.
 *
 * Nothing is said once a name is picked. "Writing as christina's record. Tap
 * Everyone in Score to come back out." was two sentences of instruction for a
 * state the chips in Score already show - that name is the lit one - and it
 * sat in Setup, which is not where anybody is looking when they want back out.
 */
function showFolderSetup() {
  if (!el.peopleWho) return;
  const list = readPeople();
  const here = list.find((x) => x.folderId && x.folderId === folderNow);
  const said = here
    ? ""
    : list.length
    ? "Pick a name in Score to keep that person's notes separately."
    : "Add the people who share this iPad, or who you send markings to. An address is only needed for sending.";
  el.peopleWho.textContent = said;
  el.peopleWho.hidden = !said;
}

/**
 * Somebody is at the stand.
 *
 * Their folder is made here, on the first pick, rather than when they were
 * added: most people in this list are only ever sent to, and a folder for
 * each of them would be a storage prefix that nothing ever writes under.
 */
async function pickPerson(name) {
  if (!name) return pickFolder("");
  const list = readPeople();
  const at = list.findIndex((x) => x.name === name);
  if (at < 0) return;
  let { folderId } = list[at];
  if (!folderId || !folders.some((f) => f.folderId === folderId)) {
    folderId = await makeFolder(name);
    if (!folderId) return;
    const now = readPeople();
    const mine = now.findIndex((x) => x.name === name);
    if (mine >= 0) {
      now[mine] = { ...now[mine], folderId };
      writePeople(now);
    }
  }
  await pickFolder(folderId);
}

async function allFolders() {
  const records = await allRecords();
  return records
    .filter((r) => r?.folderId && typeof r.name === "string")
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
}

async function loadFolders() {
  folders = await allFolders();
  // Folders made before there was one list of people join it, by name. A
  // device that named three pupils yesterday must not open today with the
  // chooser empty and their records apparently gone — they are not gone, and
  // nothing but this line would say so.
  const list = readPeople();
  let gained = false;
  for (const f of folders) {
    const at = list.findIndex((x) => x.name === f.name);
    if (at < 0) {
      list.push({ name: f.name, mail: "", folderId: f.folderId });
      gained = true;
    } else if (list[at].folderId !== f.folderId) {
      list[at] = { ...list[at], folderId: f.folderId };
      gained = true;
    }
  }
  if (gained) writePeople(list);
  // A folder that was removed while it was the one in hand leaves nobody
  // selected, rather than a prefix pointing at a person who is not there.
  if (folderNow && !folders.some((f) => f.folderId === folderNow)) await pickFolder("");
  return folders;
}

async function makeFolder(name) {
  const said = String(name ?? "").trim();
  if (!said) return null;
  const folderId = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const rec = { folderId, name: said, order: [], at: Date.now() };
  await dbDo("readwrite", (store) => store.put(rec, folderKey(folderId)));
  await loadFolders();
  return folderId;
}

async function renameFolder(folderId, name) {
  const said = String(name ?? "").trim();
  const was = folders.find((f) => f.folderId === folderId);
  if (!was || !said) return;
  await dbDo("readwrite", (store) => store.put({ ...was, name: said }, folderKey(folderId)));
  await loadFolders();
}

/**
 * Remove the folder, not the scores and not what was written in it.
 *
 * The scores are shared — the same Czerny is in three pupils' folders — so
 * deleting them with a folder would take two other people's music with it.
 * The notes stay under their own keys, unreachable but not destroyed, because
 * a mis-tap that silently burns a term of lesson notes is the one failure
 * this app must not have. Making the folder again by the same name does not
 * bring them back; that is honest and it is said on the button.
 */
async function removeFolder(folderId) {
  await dbDo("readwrite", (store) => store.delete(folderKey(folderId)));
  await loadFolders();
  await renderRecent();
}

/** Who is at the stand now. */
async function pickFolder(folderId) {
  const next = folders.some((f) => f.folderId === folderId) ? folderId : "";
  if (next === folderNow) return;
  // The sitting being written belongs to the person who was here a moment
  // ago, and the keys are about to change under it.
  folderNow = next;
  remember(FOLDER_NOW, folderNow);
  // Everything on screen belongs to whoever was selected before. Reloaded
  // from the new scope rather than left showing the last pupil's record —
  // the ink as well as the pins, because the ink is the half somebody
  // notices first.
  if (state.scoreId) {
    loadCues(state.scoreId);
    renderCues();
    await loadMarks(state.scoreId);
    redrawInk();
    render();
  }
  // The piece on the stand is the piece this lesson is about, so picking
  // somebody files it to them. Without this, opening a score and then saying
  // who is playing it leaves their list empty while their notes pile up on
  // it — and the list is the only way back to the piece next week.
  if (state.scoreId) await fileInFolder(state.scoreId);
  showFolders();
  await renderRecent();
}

/** The scores opened under a folder, so its list is its own. */
async function fileInFolder(scoreId) {
  if (!folderNow || !scoreId) return;
  const was = folders.find((f) => f.folderId === folderNow);
  if (!was) return;
  const order = Array.isArray(was.order) ? was.order : [];
  if (order.includes(scoreId)) return;
  const rec = { ...was, order: [...order, scoreId], at: Date.now() };
  await dbDo("readwrite", (store) => store.put(rec, folderKey(folderNow)));
  await loadFolders();
}

const setKey = (setId) => `set:${setId}`;

/**
 * The sets, newest first, each with its scores in the order they were added.
 *
 * A set is a Sunday: the songs that belong together, in the order they are
 * played. The set record holds only the order — the scores themselves stay
 * where they were, so a song in two Sundays is still one entry with one
 * bookmark.
 */
async function allSets() {
  const records = await allRecords();
  const scores = new Map(records.filter((r) => r?.bytes && r.id).map((r) => [r.id, r]));
  return records
    .filter((r) => r?.setId && Array.isArray(r.order))
    .sort(byNewest)
    .map((set) => ({ ...set, scores: set.order.map((id) => scores.get(id)).filter(Boolean) }))
    .filter((set) => set.scores.length);
}

/** Scores that belong to no set — opened one at a time. */
async function looseScores() {
  const sets = await allSets();
  const inASet = new Set(sets.flatMap((s) => s.order));
  return (await recentScores()).filter((r) => !inASet.has(r.id));
}

/**
 * Storing a score is a convenience, never a requirement. A private window, a
 * browser with storage blocked, or a quota a large score does not fit in are
 * all ordinary — the app opens the file it was handed either way, so none of
 * them is allowed to surface as an error.
 */
async function rememberScore(id, bytes, name, page, { pointAt = true, from = null } = {}) {
  try {
    const existing = await dbDo("readonly", (store) => store.get(id));
    await dbDo("readwrite", (store) =>
      store.put(
        {
          id, bytes, name,
          page: existing?.page ?? page,
          thumb: existing?.thumb,
          // Where it came from, so a marked copy can go back beside it. Kept
          // from the first time it was seen: opening the same file off the
          // iPad later should not lose the folder it lives in on Drive.
          from: from ?? existing?.from ?? null,
          at: Date.now(),
        },
        id
      )
    );
    if (pointAt) await dbDo("readwrite", (store) => store.put(id, LAST));
    await prune();
  } catch (err) {
    // Out of room is the likely one, and dropping the oldest is the answer
    // rather than refusing to remember anything ever again.
    console.warn("could not store the score:", err.message);
    await prune(MAX_SETS - 1, MAX_LOOSE - 1).catch(() => {});
  }
}

/**
 * Store a Sunday: several scores that belong together, in order.
 *
 * Named for the day rather than by the player, because that is what makes two
 * of them tell apart at a glance, and because it is what a shared folder of
 * dated subfolders will hand over later.
 */
async function rememberSet(name, ids) {
  if (!ids.length) return null;

  // Opening the same folder again is the same Sunday, not a second one that
  // happens to hold the same songs under the same heading.
  const already = (await allSets()).find(
    (s) => s.order.length === ids.length && s.order.every((id, i) => id === ids[i])
  );
  if (already) {
    const { scores: _members, ...record } = already;
    await dbDo("readwrite", (store) =>
      store.put({ ...record, at: Date.now() }, setKey(already.setId))
    ).catch(() => {});
    return already.setId;
  }

  // Two different sets on one day would otherwise both read "Nov 21", which
  // tells you nothing about which is which.
  const taken = new Set((await allSets()).map((s) => s.name));
  let unique = name;
  for (let n = 2; taken.has(unique); n++) unique = `${name} (${n})`;

  const setId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    await dbDo("readwrite", (store) =>
      store.put({ setId, name: unique, order: ids, at: Date.now() }, setKey(setId))
    );
    await prune();
  } catch (err) {
    console.warn("could not store the set:", err.message);
  }
  return setId;
}

/**
 * Keep the last few Sundays whole, and a few loose scores beside them.
 *
 * Pruning by score count was wrong once sets existed: five is one Sunday, so
 * every new Sunday erased the one before it mid-list, leaving half a set
 * behind. A Sunday goes or stays as a unit.
 */
async function prune(keepSets = MAX_SETS, keepLoose = MAX_LOOSE) {
  const sets = await allSets();
  const staying = sets.slice(0, keepSets);
  // A song can be in two Sundays. Dropping the older Sunday must not take the
  // newer one's copy of it with it — there is one stored score behind both,
  // and deleting it leaves the Sunday that is still on the list missing a
  // song it says it has.
  const stillWanted = new Set(staying.flatMap((s) => s.order));

  for (const set of sets.slice(keepSets)) {
    for (const score of set.scores) {
      if (stillWanted.has(score.id)) continue;
      await dbDo("readwrite", (store) => store.delete(score.id));
      await dropMarks(score.id);
    }
    await dbDo("readwrite", (store) => store.delete(setKey(set.setId)));
  }
  for (const rec of (await looseScores()).slice(keepLoose)) {
    await dbDo("readwrite", (store) => store.delete(rec.id));
    await dropMarks(rec.id);
  }
}

/**
 * Add songs to a Sunday that already exists.
 *
 * Because picking them all at once is not always on offer. Google's picker
 * decides for itself whether it will let somebody select more than one thing
 * at a time, and on a phone it often will not — so the set has to be able to
 * grow instead of being whatever was caught in a single pass.
 */
async function addToSet(setId, ids) {
  const key = setKey(setId);
  try {
    const record = await dbDo("readonly", (store) => store.get(key));
    if (!record?.order) return;
    const order = [...record.order];
    for (const id of ids) if (!order.includes(id)) order.push(id);
    await dbDo("readwrite", (store) => store.put({ ...record, order, at: Date.now() }, key));
  } catch (err) {
    console.warn("could not add to the set:", err.message);
  }
}

/** Forget a whole Sunday, scores and all. */
async function removeSet(setId) {
  const sets = await allSets();
  const set = sets.find((s) => s.setId === setId);
  if (!set) return;
  // Only the songs no other Sunday is holding on to.
  const elsewhere = new Set(sets.filter((s) => s.setId !== setId).flatMap((s) => s.order));
  removed = { set, scores: set.scores, marks: [] };
  for (const score of set.scores) {
    if (elsewhere.has(score.id)) continue;
    await dbDo("readwrite", (store) => store.delete(score.id));
    const stashed = await dropMarks(score.id);
    if (stashed) removed.marks.push(stashed);
  }
  await dbDo("readwrite", (store) => store.delete(setKey(setId)));
  armUndo();
  await renderRecent();
}

/**
 * Draw the chooser, in both places it lives.
 *
 * A filename in a list is not a score anyone recognises — the top of the first
 * page is. Both containers get the same markup from here rather than one being
 * written twice and drifting.
 */
async function renderRecent() {
  let sets = await allSets();
  let loose = await looseScores();

  // Whose list this is. A folder shows the scores opened under it and
  // nothing else — the point of picking a pupil is not to then read past
  // everybody else's pieces to find theirs.
  const mine = folders.find((f) => f.folderId === folderNow);
  // An empty folder shows everything rather than nothing. A filtered list
  // with no way to add to it is a dead end: the only route into a new pupil's
  // folder would be opening the file off the disk again, with the score
  // already sitting in the list behind them.
  if (mine && (mine.order ?? []).length) {
    const has = new Set(mine.order ?? []);
    sets = sets
      .map((set) => ({ ...set, scores: set.scores.filter((r) => has.has(r.id)) }))
      .filter((set) => set.scores.length);
    loose = loose.filter((r) => has.has(r.id));
  }

  const total = sets.reduce((n, s) => n + s.scores.length, 0) + loose.length;

  // A list that is empty because the door would not open must say so. Over
  // everything, because the start screen is where somebody is standing when
  // it happens and there is nothing else on it to read.
  if (!total && libraryTrouble) showError(`Your scores are still here, but ${libraryTrouble}.`);

  for (const box of [el.recent, el.recentPanel]) {
    box.replaceChildren();
    // One score is not a choice — but an undo offer has to be reachable even
    // when removing the second one is what left you with one.
    box.hidden = total < 2 && !removed;
    if (box.hidden) continue;

    for (const set of sets) {
      box.append(groupHeading(set.name, set.scores.length, () => removeSet(set.setId)));
      const row = document.createElement("div");
      row.className = "recent-row";
      for (const rec of set.scores) row.append(recentTile(rec));
      box.append(row);
    }
    if (loose.length) {
      // Only worth a heading when there is a set above it to tell it from.
      if (sets.length) box.append(groupHeading("Other", loose.length));
      const row = document.createElement("div");
      row.className = "recent-row";
      for (const rec of loose) row.append(recentTile(rec));
      box.append(row);
    }
    if (removed) box.append(undoRow());
  }
}

function groupHeading(name, count, onRemove) {
  const head = document.createElement("div");
  head.className = "recent-head";

  const label = document.createElement("span");
  label.textContent = name;
  const n = document.createElement("span");
  n.className = "recent-count";
  n.textContent = count === 1 ? "1 score" : `${count} scores`;
  head.append(label, n);

  if (onRemove) {
    const drop = document.createElement("button");
    drop.type = "button";
    drop.className = "recent-drop";
    drop.textContent = "−";
    drop.title = `Remove ${name} and its scores`;
    drop.setAttribute("aria-label", drop.title);
    drop.addEventListener("click", onRemove);
    head.append(drop);
  }
  return head;
}

/**
 * One entry: a picture to open it by, and a way to forget it.
 *
 * A div rather than one big button, because the remove control is a button and
 * buttons do not nest. The whole tile is still the open target — the remove is
 * a corner of it.
 */
function recentTile(rec) {
  const tile = document.createElement("div");
  tile.className = "recent-item";
  tile.title = rec.name ?? "score";
  tile.dataset.id = rec.id;
  if (rec.id === state.scoreId) tile.setAttribute("aria-current", "true");

  const open = document.createElement("button");
  open.className = "recent-open";
  open.type = "button";
  if (rec.thumb) {
    const img = document.createElement("img");
    img.src = rec.thumb;
    img.alt = "";
    open.append(img);
  } else {
    const blank = document.createElement("span");
    blank.className = "blank";
    open.append(blank);
  }
  const label = document.createElement("span");
  label.className = "recent-name";
  label.textContent = (rec.name ?? "score").replace(/\.pdf$/i, "");
  open.append(label);
  open.addEventListener("click", () => openStored(rec.id));

  const remove = document.createElement("button");
  remove.className = "recent-remove";
  remove.type = "button";
  remove.textContent = "−";
  remove.title = `Remove ${rec.name ?? "this score"} from the list`;
  remove.setAttribute("aria-label", remove.title);
  remove.addEventListener("click", (e) => {
    e.stopPropagation(); // removing it is not opening it
    removeStored(rec.id);
  });

  tile.append(open, remove);
  return tile;
}

function undoRow() {
  const row = document.createElement("div");
  row.className = "recent-undo";
  const text = document.createElement("span");
  text.textContent = `Removed ${removedLabel()}`;
  const undo = document.createElement("button");
  undo.type = "button";
  undo.className = "linkish";
  undo.textContent = "Undo";
  undo.addEventListener("click", undoRemove);
  row.append(text, undo);
  return row;
}

// --- Forgetting one ---
//
// Low stakes: the file itself is still wherever it came from, and this only
// drops the stored copy and the page it was left on. Low enough not to put a
// dialog in front of it on a touch screen — but the page bookmark is worth
// something, and a "−" in the corner of a 72px tile is easy to catch with a
// thumb, so what was removed is held for a few seconds and offered back.
let removed = null;
let undoTimer = null;
const UNDO_FOR_MS = 8000;

async function removeStored(id) {
  try {
    const rec = await dbDo("readonly", (store) => store.get(id));
    if (!rec) return;
    await dbDo("readwrite", (store) => store.delete(id));
    removed = { scores: [rec], marks: [await dropMarks(id)].filter(Boolean) };
    armUndo();
    await renderRecent();
  } catch (err) {
    console.warn("could not remove that score:", err.message);
  }
}

function armUndo() {
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    removed = null;
    renderRecent();
  }, UNDO_FOR_MS);
}

async function undoRemove() {
  if (!removed) return;
  const { set, scores, marks: stashed } = removed;
  removed = null;
  clearTimeout(undoTimer);
  try {
    for (const rec of scores) {
      await dbDo("readwrite", (store) => store.put(rec, rec.id));
    }
    await restoreMarks(stashed);
    // The set record has to come back too, or its songs return as loose ones.
    if (set) {
      const { scores: _members, ...record } = set;
      await dbDo("readwrite", (store) => store.put(record, setKey(set.setId)));
    }
  } catch (err) {
    console.warn("could not put it back:", err.message);
  }
  await renderRecent();
}

/** What the undo line says it will bring back. */
function removedLabel() {
  if (removed?.set) return `${removed.set.name} (${removed.scores.length})`;
  const name = removed?.scores?.[0]?.name ?? "score";
  return name.replace(/\.pdf$/i, "");
}

async function openStored(id) {
  if (id === state.scoreId) return showMenu(null); // already here
  showError("");

  markChosen(id);
  showMenu(null);
  setBusy(true);

  try {
    const rec = await dbDo("readonly", (store) => store.get(id));
    if (!rec?.bytes) return;
    await openScore(rec.bytes, rec.name ?? "score", rec.page ?? 1, id);
    // Which one is newest, and which to reopen next launch. Neither is worth
    // a frame of the player's time.
    dbDo("readwrite", (store) => store.put({ ...rec, at: Date.now() }, id)).catch(() => {});
    dbDo("readwrite", (store) => store.put(id, LAST)).catch(() => {});
  } catch (err) {
    showError(`Could not reopen that score — ${err.message}`);
  } finally {
    setBusy(false);
  }
}

/** Move the blue mark now, rather than when the score has finished loading. */
function markChosen(id) {
  for (const box of [el.recent, el.recentPanel]) {
    for (const tile of box.querySelectorAll(".recent-item")) {
      if (tile.dataset.id === id) tile.setAttribute("aria-current", "true");
      else tile.removeAttribute("aria-current");
    }
  }
}

function setBusy(busy) {
  el.loading.hidden = !busy;
  el.score.classList.toggle("busy", busy);
}

/**
 * A picture of the first page, small enough to keep five of.
 *
 * Taken once per score and stored with it, because rendering five first pages
 * to choose between them would mean parsing five PDFs before the chooser could
 * be drawn — on the screen whose whole job is to be quick.
 */
async function storeThumb(id, doc) {
  try {
    if (!id || (await dbDo("readonly", (store) => store.get(id)))?.thumb) return;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 150 / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    page.cleanup();
    const thumb = canvas.toDataURL("image/jpeg", 0.7);
    const rec = await dbDo("readonly", (store) => store.get(id));
    if (rec) await dbDo("readwrite", (store) => store.put({ ...rec, thumb }, id));
    renderRecent();
  } catch (err) {
    console.warn("no thumbnail:", err.message);
  }
}

let pageWrite = null;
let pendingPage = null;

async function writePage(page) {
  try {
    if (!state.scoreId) return;
    const rec = await dbDo("readonly", (store) => store.get(state.scoreId));
    if (rec) await dbDo("readwrite", (store) => store.put({ ...rec, page }, state.scoreId));
  } catch {}
}

function rememberPage(page) {
  // Turns come in bursts while someone finds their place. One write after the
  // bursts stop is all the next launch needs.
  pendingPage = page;
  clearTimeout(pageWrite);
  pageWrite = setTimeout(async () => {
    // Cleared when the write has actually landed, not when it was started. With
    // the camera running the round trip can take a second or more, and a page
    // still in flight is a page that has not been saved — the flush below has
    // to be able to see it.
    await writePage(page);
    if (pendingPage === page) pendingPage = null;
  }, 400);
}

// Swiping the app away is the normal way to put it down, and it does not wait
// for a debounce. Flush on the way out so the page you stopped on is the page
// you come back to.
/**
 * Going away is as much an event as coming back.
 *
 * Android takes the camera when the app leaves, so a start in flight at that
 * moment is already doomed — and its deadline is about to stop ticking. Left
 * alone it is still "in flight" on the way back in, and every retry path
 * stands down for it. Written off here, the way back is clear whichever
 * event the browser decides to send, which matters because this phone does
 * not always send visibilitychange on the way in.
 */
/**
 * Put the camera down, without giving up on wanting it.
 *
 * `stopGesture` means "the player turned this off" and clears
 * `gestureWanted` accordingly. Going to another app is not that: the score
 * is still open and the camera is still wanted the moment we are back.
 */
function letGoOfCamera(why) {
  const wanted = gestureWanted;
  stopGesture(why);
  gestureWanted = wanted;
  // stopGesture takes the watchdog down with it. Coming back has to find
  // something still trying, because this phone does not reliably announce
  // that we are back.
  if (wanted) watchGesture();
}

/**
 * The app being put away for good, rather than merely hidden.
 *
 * `pagehide` is the one teardown event mobile browsers deliver reliably —
 * visibilitychange is not guaranteed when the app is swapped out or killed,
 * and this phone has already been caught not sending it. A page that goes
 * away still holding the camera leaves the *next* launch asking for a device
 * the previous instance has not let go of, which is exactly the shape of the
 * slow starts in the log: attempt one hangs, and five seconds later a retry
 * walks straight in.
 */
window.addEventListener("pagehide", () => {
  if (gestureWanted) letGoOfCamera("the app was put away");
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  if (!gestureWanted) return;
  /**
   * "Go out and come back and it doesn't work; go out and come back again
   * and it does."
   *
   * That is this handler being too timid, and the second trip doing the
   * tidying the first one skipped. On the first way out the camera is still
   * running, so `gestureTimer` is set and nothing was released: the track
   * died on its own while we were away, and on the way back the frame loop
   * discovered a dead track and asked for a new camera at the one moment
   * Android has not finished letting go of it. That attempt sticks. On the
   * second way out `gestureTimer` is already null and the stuck attempt was
   * written off here — which is exactly why the second return worked.
   *
   * So the first way out now does what the second one did. The camera is
   * going to be taken from us regardless; letting go tidily means every
   * return takes the same clean path, instead of only the ones that happen
   * to follow a failure.
   */
  wentAway = Date.now();
  letGoOfCamera("the app went away");
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && pendingPage !== null) {
    clearTimeout(pageWrite);
    const page = pendingPage;
    pendingPage = null;
    writePage(page);
  }
});

/**
 * The gear, on a screen with no score on it.
 *
 * The dock lives inside the Setup panel, and the panel was unhidden by
 * `openScore` and nowhere else. So a device that could not open a score had
 * no chrome at all: no Setup, no Copy diagnostics, and — the one that
 * matters — no Restore from a backup. Everything that explains the trouble,
 * and the one thing that undoes it, sat behind the thing that was broken.
 *
 * Found with somebody looking at that screen: "탭정리 새로열어 새로고침해도
 * 첫화면그대로", and nothing on it to press or read.
 *
 * The score-only tabs stay away until there is a score — a Write tab over an
 * empty screen is its own small lie — but the gear is always there.
 */
function showChrome(hasScore) {
  if (el.setupPanel) el.setupPanel.hidden = false;
  for (const id of ["scoreTab", "writeTab", "tempoTab"]) {
    if (el[id]) el[id].hidden = !hasScore;
  }
}

async function restoreLastScore() {
  try {
    let pointer = await dbDo("readonly", (store) => store.get(LAST));

    // What "last" used to hold was the record itself. Anyone who has used this
    // before has one, and it is their score — move it to its own id rather
    // than make them find the file again.
    if (pointer && typeof pointer === "object" && pointer.bytes) {
      const id = await scoreId(pointer.bytes);
      await dbDo("readwrite", (store) => store.put({ ...pointer, id, at: Date.now() }, id));
      await dbDo("readwrite", (store) => store.put(id, LAST));
      pointer = id;
    }
    if (typeof pointer !== "string") return false;

    const rec = await dbDo("readonly", (store) => store.get(pointer));
    if (!rec?.bytes) return false;
    await openScore(rec.bytes, rec.name ?? "the last score", rec.page ?? 1, rec.id);
    return true;
  } catch (err) {
    // Not merely logged. "Nothing was open last time" and "the library would
    // not answer" land on the same empty screen, and only one of them is
    // somebody's whole library being unreachable.
    console.warn("could not reopen the last score:", err.message);
    noteStart(`could not reopen the last score: ${err.message}`);
    showError(`Your scores are still here, but ${err.message}.`);
    return false;
  }
}

// ============================================================
// Controller
// ============================================================

function turnTo(n) {
  if (!state.pageCount) return;
  const next = Math.min(Math.max(n, 1), state.pageCount);
  if (next === state.page) return;

  // Every turn says where it came from. The tap zones cover the outer sixth of
  // each side of the score, so a stray click turns a page as silently as a
  // misread wink does, and "it changed and I do not know why" cannot be
  // narrowed down while any path stays anonymous.
  state.turnLog.push({
    from: state.page,
    to: next,
    by: state.turnedBy ?? "tap or key",
    at: new Date().toLocaleTimeString(),
  });
  if (state.turnLog.length > 6) state.turnLog.shift();
  state.turnedBy = null;
  state.page = next;
  rememberPage(next);
  showPage(next);
  render();
}

const nextPage = () => turnTo(state.page + 1);
const prevPage = () => turnTo(state.page - 1);

/**
 * What happened the last few times this was opened.
 *
 * "It does not work when I first open it, and closing it and opening it again
 * fixes it" has cost days of guessing, because by the time anybody looks the
 * evidence is gone — the app has been restarted, which is the one action that
 * destroys it. So it writes down what the camera did on each start and keeps
 * the last few, across restarts. One line read back is worth a week of
 * theories about tilt maths.
 *
 * Kept in localStorage rather than the score store: it must survive the
 * reload that Check for update does, and it must still be there after the
 * restart that hid the problem.
 */
const START_LOG_KEY = "autopage.startLog";
// Six lines was a minute of nothing on a phone that retries every four
// seconds, and the one line that would have explained a report was always the
// one that had just been pushed off the end.
const START_LOG_KEEP = 24;

function noteStart(what) {
  try {
    const when = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const lines = (localStorage.getItem(START_LOG_KEY) ?? "").split("\n").filter(Boolean);
    lines.unshift(`${when} ${BUILD.split(" ")[0]} ${what}`);
    localStorage.setItem(START_LOG_KEY, lines.slice(0, START_LOG_KEEP).join("\n"));
  } catch {
    // Private browsing, or storage turned off. The app still works; this is
    // only the notebook.
  }
  if (el.diag) renderDiag();
}

function startLog() {
  try {
    return localStorage.getItem(START_LOG_KEY) ?? "";
  } catch {
    return "";
  }
}

let diagTimer = null;

function watchDiag(on) {
  clearInterval(diagTimer);
  diagTimer = null;
  if (!on || !el.diag) return;
  // Asked once per opening, not once a second: the answer only changes when a
  // camera is plugged in, and the panel refreshes every second.
  lookAtCameras();
  renderDiag();
  diagTimer = setInterval(renderDiag, 1000);
}

function renderDiag() {
  /**
   * What the gesture is seeing, right now.
   *
   * Three times running, a report has arrived saying the gesture stopped
   * working while this panel said "camera on" — and three times there has
   * been nothing here to say whether a face was in frame, whether the loop
   * was latched, or whether the pen was down. Every one of those produces
   * the identical symptom and needs a different fix, and I have guessed at
   * all three and confirmed none.
   *
   * The live readout exists; it was simply not in the text the player can
   * copy. It is now.
   */
  const faceAge = lastFaceAt
    ? `${Math.round((performance.now() - lastFaceAt) / 1000)}s ago`
    : gestureTimer
      ? `never (${Math.round((performance.now() - cameraOnAt) / 1000)}s)`
      : "never";
  const seeing = (el.gestureAsym?.textContent ?? "").trim().replace(/\s*\n\s*/g, " | ");
  // The element itself. "camera on" only ever meant the model was built and
  // a track was live; whether the <video> is actually playing anything is a
  // different question and turned out to be the one that mattered.
  const v = el.camPreview;
  const tr = camStream?.getVideoTracks?.()[0];
  const vid = v
    ? `video rs${v.readyState} t${v.currentTime.toFixed(1)}${v.paused ? " PAUSED" : ""}` +
      `${v.srcObject ? "" : " NO STREAM"}` +
      `${v.isConnected ? "" : " DETACHED"}` +
      `   track ${tr ? `${tr.readyState}${tr.muted ? " MUTED" : ""}${tr.enabled ? "" : " OFF"}` : "none"}` +
      `${v.srcObject && camStream && v.srcObject !== camStream ? "   STREAM MISMATCH" : ""}`
    : "video missing";

  /**
   * What is true now, and what has piled up.
   *
   * Two kinds of line live in here. One says what the app is doing at this
   * moment — the page, the camera, what the gesture can see — and is worth
   * a glance. The other is a record that grows: every turn, every launch,
   * every update check. Thirty lines of it, under the controls, in a panel
   * somebody opened to change the tempo. "세팅에 히스토리 남는것들 다
   * 숨겨줘."
   *
   * So the record is not on the screen and is still in the report. Copy
   * diagnostics sends the lot, because that record is what three rounds of
   * the camera bug and every diagnosis since has actually been read from —
   * hiding it from the panel must not mean losing it.
   *
   * Built here rather than read back off the panel. The copy used to take
   * `el.diag.innerText`, which skips anything CSS has hidden, so hiding the
   * record on screen would have quietly emptied the report as well.
   */
  const now = [
    `page ${state.page}/${state.pageCount || "?"}   camera ${landmarker ? "on" : "off"}` +
      `   screen ${wakeState()}   build ${BUILD}`,
    vid,
    camSeen ? `${camSeen}   asking for ${cameraWants().name}   budget ${cameraBudget()}ms` : "",
    `gesture ${gestureMode}${gestureTimer ? "" : " NOT RUNNING"}   face ${faceAge}` +
      `   ${gestureLatched ? "LATCHED" : "free"}${inking ? "   PEN DOWN" : ""}` +
      `   frames ${faceFrames}`,
    seeing ? `seeing: ${seeing}` : "",
    // Why the last gesture-driven turn happened, frame by frame. It used to sit
    // in the status line above the controls, where it was the longest thing in
    // the panel by far and the first thing anyone read.
    lastWinkReport,
    shareReport(),
    titleReport(),
    pinReport(),
  ];

  const kept = [
    state.turnLog.length
      ? "turns: " +
        state.turnLog
          .slice(-4)
          .map((t) => `${t.from}\u2192${t.to} ${t.by} ${t.at}`)
          .join("   ")
      : "turns: none yet",
    lastCheck ? `last update check: ${lastCheck}` : "",
    staffTrouble ? `the notes could not be moved on ${staffTrouble}` : "",
    lastMove.read != null
      ? `the model read ${lastMove.read} noteheads on the `
        + `${lastMove.readOn === "webgpu" ? "graphics card" : "processor"}`
        + ` in ${(lastMove.readMs / 1000).toFixed(1)}s`
      : remembered(MODEL_SAID) === "no" ? "the model was declined" : "",
    /**
     * What key this page says it is in, where that came from, and what
     * the last move made of it.
     *
     * A report that cannot say this cannot be used to work out why a
     * page came back in the wrong key — which is the one thing a report
     * from a photographed page is ever sent in about. The reading was
     * going on and the report said nothing of it.
     */
    (() => {
      const text = keyName(keyChord, 0);
      const said = text ? "the chord symbols, as text in the file"
        : staffKeyIsInk ? "the chord symbols in the picture"
        : staffKey ? "the key signature on the stave"
        : printedKey ? "the player, who was asked"
        : null;
      const is = text ?? staffKey ?? printedKey ?? null;
      const move = !transposeBy ? "not moved"
        : lastMove.notes || lastMove.chords
          ? `moved ${transposeBy > 0 ? "+" : ""}${transposeBy} to `
            + `${lastMove.key ?? "?"} by ${lastMove.by ?? "?"}: `
            + `${lastMove.notes} notes, ${lastMove.chords} chords`
            + (lastMove.left ? `, ${lastMove.left} left as printed` : "")
          : `nothing moved by ${lastMove.by ?? "neither engine"}`
            + (lastMove.why ? `: ${lastMove.why}` : "");
      const saw = !lastPicture ? ""
        : lastPicture.threw
          ? `  |  the picture threw: ${lastPicture.threw}`
          : `  |  ${lastPicture.shot
            ? `a picture ${lastPicture.shot} at ${Math.round(lastPicture.dpi)} dpi, `
              + `read at ${lastPicture.w}\u00d7${lastPicture.h}`
              + `${lastPicture.perSpace
                ? `, ${Math.round(lastPicture.perSpace)} picture pixels to a stave space`
                  + (lastPicture.coarse
                    ? " (too coarse to carry the page's own ink: noteheads only)" : "")
                : ""}: `
            : `read at ${lastPicture.w}\u00d7${lastPicture.h}: `}`
            + `${lastPicture.staves ?? "no"} staves`
            + (lastPicture.cleaned != null
              ? `, ${lastPicture.cleaned} once cleaned up` : "")
            + (lastPicture.straightened ? " and levelled" : "")
            + (lastPicture.unbent
              ? ` and flattened (the paper lifted ${Math.round(lastPicture.unbent)}px)` : "")
            + `, ${lastPicture.words ?? 0} words above them`;
      return `key on page ${state.page}: `
        + (is ? `${is}, off ${said}` : "not read, by signature or by chord")
        + `  |  ${move}`
        + saw
        + (el.keyPrintedField && !el.keyPrintedField.hidden
          ? "  |  the printed-key picker is being offered" : "");
    })(),
    ...[...flattenedPages.entries()].sort((a, b) => a[0] - b[0]).map(([page, f]) =>
      `shown on page ${page}: ` + (f.threw ? `threw ${f.threw}`
        : f.changed
          ? `${f.staves} staves, straightened`
          + (f.turned ? ` (turned ${(Math.atan(f.turned) * 180 / Math.PI).toFixed(2)}°)` : "")
          + (f.unbent ? ` and flattened (the paper lifted ${Math.round(f.unbent)}px)` : "")
          : `${f.staves} staves, already straight`)),
    ...[...signsByPage.entries()].sort((a, b) => a[0] - b[0]).map(([page, g]) =>
      `signs on page ${page}: ${g.found} found, ${g.rewritten} rewritten`
      + (g.list.length ? `  ${g.list.join(" ")}` : "")
      + (g.dropped?.length ? `  dropped: ${g.dropped.join(" ")}` : "")),
    startLog() ? `starts (newest first):\n${startLog()}` : "",
  ];

  diagLines = { now, kept };
  // Nowhere to put it. The panel's copy of this is gone and Copy
  // diagnostics builds from `diagLines`, so gathering is all that is left
  // to do here. Kept as one function because the moment it has two the two
  // will come to disagree about what a report contains.
  if (el.diag) el.diag.textContent = now.filter(Boolean).join("\n");
}

/** Everything the panel knows, record included, for Copy diagnostics. */
let diagLines = { now: [], kept: [] };
function diagText() {
  renderDiag();
  return [...diagLines.now, ...diagLines.kept].filter(Boolean).join("\n");
}

function showError(message) {
  el.scoreError.textContent = message;
  el.scoreError.hidden = !message;
}

/**
 * What is happening, while it is happening.
 *
 * Six songs off a church wifi is not instant, and a bar that sweeps without
 * saying anything is indistinguishable from a bar that is stuck.
 */
/**
 * Over whatever is on screen, because there is no one place that is always
 * there: the first screen goes the moment a score is open, and the Setup panel
 * is only up when somebody put it up. A message that lands in whichever one is
 * hidden reads as nothing having happened at all.
 */
function setProgress(message, kind = "busy", action = null) {
  const box = el.toast;
  if (!box) return;
  box.replaceChildren();
  box.hidden = !message;
  box.classList.toggle("is-problem", kind === "problem");
  if (!message) return;

  const said = document.createElement("span");
  said.textContent = message;
  box.append(said);

  if (action) {
    const go = document.createElement("button");
    go.type = "button";
    go.className = "toast-action";
    go.textContent = action.label;
    go.addEventListener("click", (e) => {
      e.stopPropagation(); // the toast dismisses on click; this does not
      setProgress("");
      action.run();
    });
    box.append(go);
  }
}

/**
 * Whether the screen is actually being kept awake, in words.
 *
 * It was in the diagnostics line and nowhere else, which is where things go to
 * not be noticed. A screen that dims in the middle of a piece is the one
 * failure that ends a performance, so it says so where the settings are.
 */
function showScreenState() {
  if (!state.doc || wakeState() === "held") {
    el.screenState.hidden = true;
    return;
  }
  el.screenState.hidden = false;
  el.screenState.textContent =
    wakeState() === "unsupported"
      ? "Screen may dim — turn off Auto-Lock in Settings."
      : "Screen may dim. Tap the score once.";
}

function render() {
  showScreenState();
  // No page counter over the score. The score has its own page numbers, and a
  // second one floating on top of the music is one more thing in the way of
  // the only thing anyone is looking at.
  el.prevBtn.disabled = state.page <= 1;
  el.nextBtn.disabled = state.page >= state.pageCount;
  // Nothing to write on until a score is open.
  if (el.writeTab) el.writeTab.disabled = !state.doc;
  showSaveMarked();
  // Without the message: anything the swap had to say belonged to the tap
  // that caused it, and a render happens for every page turn.
  showMarksSwap();
  showPeople();
  renderDiag();
}

// ============================================================
// Wiring
// ============================================================

/**
 * Open what was picked. Several files at once become a set.
 *
 * Which is how a Sunday arrives: you select the week's songs together, from
 * one folder, and they belong together. It is also the shape a shared Drive
 * folder of dated subfolders will hand over, so the grouping is built before
 * the thing that will fill it.
 */
async function loadFiles(files) {
  const all = [...(files ?? [])];

  /**
   * Markings come in the same door as scores.
   *
   * There used to be a "Receive markings" button for this, and it was
   * reported as simply not understandable — which it is, because receiving
   * is not something this app does. Somebody sends you a file; it arrives
   * in whatever app they sent it with; you open it. The app's job is to
   * know what it has been handed, not to make you say.
   *
   * So the concept is gone rather than renamed. Open takes either.
   */
  // Markings travel as plain text now, because the share sheet will not take
  // application/json. Both are accepted: files already sent as .json are out
  // there in people's inboxes and must keep working.
  const sent = all.filter(
    (f) => f.type === "application/json" || f.type === "text/plain" ||
      /\.(json|txt)$/i.test(f.name)
  );
  for (const f of sent) await receiveText(f);

  /**
   * And the recordings that came with them.
   *
   * Named `take-<id>.<ext>` by the sender, which is how they find the pin
   * they belong to. The markings go first, so a reference is usually already
   * waiting — but either order works, because a file for a take nobody has
   * heard of is kept until its reference turns up.
   */
  const heard = [];
  for (const f of all) {
    if (sent.includes(f)) continue;
    if (!TAKE_FILE.test(f.name ?? "")) continue;
    if (await takeAudio(f)) heard.push(f);
  }
  if (heard.length) {
    setProgress(`${heard.length} recording${heard.length === 1 ? "" : "s"} arrived.`);
    setTimeout(() => setProgress(""), 6000);
  }

  /**
   * And photographs come in the same door too.
   *
   * There used to be a second button for this. On Android the plain one
   * already puts up "Choose an action: Camera, Camera, Files" — the phone was
   * offering the camera whether or not this app had a button for it, and a
   * second route to a choice somebody else is making is a second thing to
   * explain.
   *
   * Which app was chosen is not something a page can see. What came back is,
   * and that is enough: a PDF opens, a picture goes to be straightened.
   */
  const shots = all.filter(
    (f) => !sent.includes(f) && !heard.includes(f) &&
      (/^image\//.test(f.type || "") || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name))
  );

  const picked = all.filter(
    (f) => !sent.includes(f) && !heard.includes(f) && !shots.includes(f) &&
      (!f.type || f.type === "application/pdf" || /\.pdf$/i.test(f.name))
  );

  if (!picked.length && !shots.length) {
    if (all.length && !sent.length && !heard.length) showError(`Not a score: ${all[0].name}`);
    return;
  }

  showError("");
  if (picked.length) {
    await adoptSet(
      picked.map((file) => ({ name: file.name, bytes: () => file.arrayBuffer() })),
      todayName()
    );
  }

  if (shots.length) {
    // Without asking for pictures again: these are the pictures.
    openScan({ pick: false });
    await scanPick(shots);
  }
}

/**
 * Take a pile of scores and make them a set.
 *
 * Everything after "here are some names and some bytes" happens once, here,
 * whatever picked them.
 *
 * Each item carries a `bytes()` rather than its bytes. That was for Drive,
 * which had not downloaded anything yet when it called this and should not
 * download a song nobody can see yet; it is kept because it is the better
 * shape anyway — a set of six is six files' worth of memory otherwise, and
 * the system picker can hand over just as many.
 */
/**
 * @param defer  Leave the grouping to the caller and just return what was
 *               stored, for a caller that cannot know yet whether these songs
 *               are a Sunday.
 */
async function adoptSet(items, setName, { defer = false } = {}) {
  if (!items.length) return null;

  // In the order they are named, which is the order a set is usually numbered.
  const sorted = [...items].sort((x, y) =>
    x.name.localeCompare(y.name, undefined, { numeric: true })
  );

  let setId = null;
  let stored = [];
  try {
    setBusy(true);
    const ids = [];
    for (const item of sorted) {
      if (sorted.length > 1) setProgress(`Opening ${ids.length + 1} of ${sorted.length}…`);
      const bytes = await item.bytes();
      const id = await scoreId(bytes);
      // Only the first one becomes "the score to reopen"; the rest are stored.
      await rememberScore(id, bytes, item.name, 1, {
        pointAt: ids.length === 0,
        from: item.from ?? null,
      });
      ids.push({ id, bytes, name: item.name });
    }
    setProgress("");

    const members = ids.map((x) => x.id);
    stored = members;
    if (!defer && members.length > 1) setId = await rememberSet(setName, members);

    const first = ids[0];
    const rec = await dbDo("readonly", (store) => store.get(first.id)).catch(() => null);
    await openScore(first.bytes, first.name, rec?.page ?? 1, first.id);

    /**
     * The music is up. Stop dimming it.
     *
     * `busy` fades the score to 40% and used to be held until this whole
     * function was done — which includes drawing thumbnails for the other
     * songs and redrawing the recent list, work that happens *behind* a
     * score already on the screen. Measured: the page was readable and at
     * 40% opacity for the better part of two seconds after it had finished
     * rendering.
     *
     * It means "there is nothing to look at yet", not "the app is still
     * doing chores". The `finally` below is left as the catch-all for the
     * paths that never get here.
     */
    setBusy(false);

    // The ones not opened have no picture yet, and the chooser is about to
    // show them. Draw them in the background rather than making anyone wait.
    for (const other of ids.slice(1)) thumbLater(other.id, other.bytes);

    // And draw the list now, rather than relying on a thumbnail landing to do
    // it: a song added to a Sunday it has been in before already has its
    // picture, so nothing would have redrawn and the set would look unchanged.
    //
    // Not when the caller is still deciding what these songs are. Drawing them
    // loose and then again as a Sunday is a visible flicker, and it is the
    // ungrouped half that anything watching would catch first.
    if (!defer) await renderRecent();
  } catch (err) {
    console.error("failed to open score:", err);
    setProgress("");
    showError(`Could not open ${sorted[0].name} — ${err.message}`);
  } finally {
    setBusy(false);
  }
  return defer ? stored : setId;
}

// ============================================================
// Odds and ends that outlived Google Drive
//
// Opening a Sunday out of a shared Drive folder lived here: sign-in, the
// picker, the downloads, and saving a marked copy back. All of it is gone. The
// system file picker already lists Drive and takes several songs at once, so
// the app was carrying an OAuth client, two of Google's scripts, a privacy
// section and some four hundred lines in order to offer a worse version of
// something the device does better.
//
// These four stayed because they were never about Drive. They were only
// sitting in its section.
// ============================================================

const remembered = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remember = (key, value) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* a private window is not a reason to fail */
  }
};

/** What to call a set nobody named: the date, the way this device writes it. */
function todayName() {
  return new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/**
 * A thumbnail for a song that is not the one being opened.
 *
 * Rendering every member of a set before showing the first page is a wait
 * nobody asked for, so the rest get theirs afterwards — and a failure there
 * costs a picture rather than the set.
 */
async function thumbLater(id, bytes) {
  try {
    const doc = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
    await storeThumb(id, doc);
    doc.destroy();
  } catch (err) {
    console.warn("no thumbnail for a set member:", err.message);
  }
}

// ============================================================
// Being ready without a network
//
// A rehearsal room with no signal is a normal place to open a score, so
// "works offline" is a requirement here, not a nicety. Two things have to be
// true for it: the shell has to be in the cache, which the service worker
// precaches on install, and the face model has to be there too — and that one
// is 13MB, fetched separately, and easy to end up without.
//
// It is also the reason the model is not fetched on the landing screen any
// more. Someone opening the link to look at it should not pay 14MB before they
// have seen anything. But deferring a download is only safe if something
// guarantees it still happens before it is needed, so that guarantee is here,
// along with a plain answer to "will this work when I get there".
// ============================================================

const MODEL_FILES = [
  "./vendor/mediapipe/vision_bundle.js",
  "./vendor/mediapipe/face_landmarker.task",
  "./vendor/mediapipe/wasm/vision_wasm_internal.js",
  "./vendor/mediapipe/wasm/vision_wasm_internal.wasm",
];

// The model's own cache, whose name is fixed. The shell cache is bumped on
// every release; the model must survive that, so it does not live there.
const MODEL_CACHE = "autopage-model";

/** Is every piece of the gesture already on this device? */
async function modelCached() {
  if (!("caches" in window)) return false;
  try {
    const hits = await Promise.all(MODEL_FILES.map((f) => caches.match(new URL(f, location.href))));
    return hits.every(Boolean);
  } catch {
    return false;
  }
}

let prefetching = false;

/**
 * Pull the model down and keep it. Safe to call repeatedly — the network is
 * only touched for what is missing.
 */
async function prefetchModel(onProgress) {
  if (prefetching || !("caches" in window)) return;
  prefetching = true;
  try {
    const cache = await caches.open(MODEL_CACHE);
    let done = 0;
    for (const file of MODEL_FILES) {
      const url = new URL(file, location.href);
      if (!(await cache.match(url))) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${file}: ${res.status}`);
        await cache.put(url, res.clone());
      }
      onProgress?.(++done, MODEL_FILES.length);
    }
  } catch (err) {
    console.warn("offline prefetch incomplete:", err.message);
  } finally {
    prefetching = false;
    showOfflineState();
  }
}

async function showOfflineState() {
  const ready = await modelCached();
  showScreenState();
  el.offlineState.textContent = ready
    ? "Ready offline."
    : "Not saved for offline yet.";
  el.offlineBtn.hidden = ready;
}

on("offlineBtn", "click", async () => {
  el.offlineBtn.disabled = true;
  el.offlineBtn.textContent = "Saving…";
  await prefetchModel((done, total) => {
    el.offlineBtn.textContent = `Saving… ${done}/${total}`;
  });
  el.offlineBtn.disabled = false;
  el.offlineBtn.textContent = "Keep offline (13 MB)";
});

// ============================================================
// Getting in — the first sixty seconds
//
// Everything above assumes a score is already open. Nothing was, and the only
// way to change that was a file picker: land on the page, and to find out
// whether any of this works you first go hunting through iCloud Drive for a
// PDF. That is where people leave.
// ============================================================

const SAMPLE = "./fixtures/menuet-in-g.pdf";

async function loadSample() {
  showError("");
  el.sampleBtn.disabled = true;
  el.sampleBtn.textContent = "Loading…";
  setBusy(true);
  try {
    const res = await fetch(SAMPLE);
    if (!res.ok) throw new Error(`${res.status}`);
    const bytes = await res.arrayBuffer();
    const id = await scoreId(bytes);
    await rememberScore(id, bytes, "sample — Menuet in G", 1);
    await openScore(bytes, "sample — Menuet in G", 1, id);
  } catch (err) {
    showError(`Could not load the sample — ${err.message}`);
  } finally {
    setBusy(false);
    el.sampleBtn.disabled = false;
    el.sampleBtn.textContent = "Try it with a sample score";
  }
}

on("sampleBtn", "click", loadSample);
// The toast, dismissed by reading it. Nothing else to it.
on("toast", "click", () => setProgress(""));
on("keyUp", "click", () => setKeyShift(transposeBy + 1));
on("keyDown", "click", () => setKeyShift(transposeBy - 1));
on("keyReset", "click", () => setKeyShift(0));
/**
 * The player saying what the page is printed in.
 *
 * Every page drawn in the old answer is wrong now, so they go; and the
 * page on the screen is drawn again from the new one.
 */
if (el.keyPrinted) {
  for (const k of ["", ...PRINTED_KEYS]) {
    const o = document.createElement("option");
    o.value = k;
    o.textContent = k || "read from the page";
    el.keyPrinted.append(o);
  }
}
on("keyPrinted", "change", async () => {
  printedKey = el.keyPrinted.value || null;
  if (state.scoreId) remember(PRINTED_OF(state.scoreId), printedKey);
  moved.clear();
  movedByPage.clear();
  showKey();
  await showPage(state.page);
  showKey();
});
// A key changed by a hand that was not asking is the one bad outcome here,
// and the band is already the thing on screen saying it happened.
on("keyBand", "click", () => setKeyShift(0));
on("thumbsOn", "change", () => setThumbs(el.thumbsOn.checked));

// --- Markings, to and from somebody with the same score ---
on("marksPdfBtn", "click", saveMarked);
on("sendMarksBtn", "click", () => { sendMarks().catch((err) => showMarksSwap(err.message)); });
on("myName", "input", () => {
  remember(MARKS_FROM, el.myName.value.trim());
});
on("addPersonBtn", "click", () => {
  const why = addPerson(el.personName.value, el.personMail.value);
  // The reason a name was refused, and nothing when there is none. The
  // standing sentence that used to sit here is in docs/copy.md.
  if (el.peopleNote) el.peopleNote.textContent = why || "";
  if (!why) {
    el.personName.value = "";
    el.personMail.value = "";
  }
});
on("dropMarksBtn", "click", () => {
  const who = el.dropMarksBtn?.dataset.who;
  if (!who) return;
  const gone = removeMarksFrom(who);
  showMarksSwap(gone ? `${gone} of ${who}\u2019s markings removed.` : "");
});


// --- Installing ---
//
// Run from a browser tab this is a page someone has to find again. Run from the
// home screen it is the app it is meant to be: full screen, no address bar, and
// the score is what fills the iPad.

const INSTALL_DISMISSED = "autopage.installHidden";

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;

// iPadOS 13 and later report themselves as a Mac, so the platform string alone
// says the wrong thing on exactly the device this app is for. A Mac that
// reports touch points is an iPad.
const isApple = () =>
  /iP(hone|ad|od)/.test(navigator.platform) ||
  (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

let installPrompt = null; // Chrome hands one over; Safari never does

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  showInstallHint();
  showPanelInstall();
});

/**
 * Offer the home screen — but not as the first thing anyone sees.
 *
 * It was on the landing screen from the first moment, competing with Open PDF.
 * Someone who has just scanned a code and does not yet know what this is was
 * being handed homework before they had seen the thing work, and the app runs
 * perfectly well from a tab, so the offer was never urgent enough to earn that
 * spot. From the second visit it is: coming back is the signal.
 *
 * The laptop case is different and shows at once, because there the code is
 * not a nag, it is the route to the device this is actually for.
 */
function showInstallHint() {
  if (isStandalone()) return; // already installed: nothing to offer
  try {
    if (localStorage.getItem(INSTALL_DISMISSED) === "1") return;
  } catch {}

  const canShare = typeof navigator.share === "function";
  // Scanning a code on the screen you are already holding is not a route
  // anywhere. On a laptop it is the shortest path to the iPad.
  const offerQr = !matchMedia("(pointer: coarse)").matches;

  if (installPrompt) {
    el.installText.textContent = "Install it and it opens full screen.";
    el.installBtn.hidden = false;
  } else if (offerQr) {
    el.installText.textContent = "Point your tablet's camera at this:";
  } else {
    // A touch device whose browser offers no install prompt — Safari always,
    // and anything else that does not implement one. The two steps are then the
    // entire mechanism, so they are drawn rather than described: a paragraph
    // about a button is worse than an arrow pointing at it.
    if (visits() < 2) return;
    el.installText.textContent = "Keep it on your home screen:";
    el.installSteps.hidden = false;
    // Safari puts Share in the top bar on an iPad and the bottom bar on a
    // phone, so the arrow has to know which one it is pointing at.
    const phone = Math.min(screen.width, screen.height) < 500;
    el.installArrow.textContent = isApple() && phone ? "↓" : "↑";
  }

  el.shareBtn.hidden = !canShare;
  el.installHint.hidden = false;
  if (offerQr) showQr();
}

/**
 * The same offer, parked in the settings where it can be found on purpose.
 *
 * Once a score is remembered the app opens straight into it, so the card on the
 * first screen stops being seen at all — which is precisely when someone has
 * used it enough to want it installed.
 */
function showPanelInstall() {
  if (isStandalone()) {
    el.panelInstallBtn.hidden = true;
    el.panelInstallHow.hidden = true;
    return;
  }
  el.panelInstallBtn.hidden = false;
}

on("panelInstallBtn", "click", async () => {
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    el.panelInstallBtn.hidden = true;
    return;
  }
  const phone = Math.min(screen.width, screen.height) < 500;
  el.panelInstallHow.textContent = isApple()
    ? `Share button (${phone ? "bottom" : "top"} bar) → Add to Home Screen`
    : "Browser menu → Add to Home Screen";
  el.panelInstallHow.hidden = false;
});

/** How many times this browser has opened the app, this one included. */
const VISITS_KEY = "autopage.visits";

function visits() {
  try {
    return Number(localStorage.getItem(VISITS_KEY)) || 0;
  } catch {
    return 0;
  }
}

function countVisit() {
  try {
    localStorage.setItem(VISITS_KEY, String(Math.min(visits() + 1, 99)));
  } catch {}
}

async function showQr() {
  try {
    // Loaded on demand, like the face model: someone who never sees this hint
    // should not pay for an encoder they will not use.
    const { qrSvg } = await import("./qr.js");
    el.qrBox.innerHTML = qrSvg(location.href, { size: 148 });
    el.qrBox.hidden = false;
  } catch (err) {
    // A URL too long to encode, or a module that did not load. The written
    // instructions above it still stand on their own.
    console.warn("no QR:", err.message);
  }
}

on("installBtn", "click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  el.installHint.hidden = true;
});

on("shareBtn", "click", async () => {
  const url = location.href;
  try {
    await navigator.share({
      title: "Volti",
      text: "Hands-free page turning for PDF sheet music.",
      url,
    });
  } catch {
    // A cancelled share throws too, so this is not an error path — fall back to
    // the clipboard only if sharing is not there at all.
    if (typeof navigator.share !== "function") {
      try {
        await navigator.clipboard.writeText(url);
        el.shareBtn.textContent = "Link copied";
      } catch {}
    }
  }
});

/**
 * One way to get Volti to somebody else: a card with the code on it.
 *
 * The person is either in the room or they are not. In the room, the code is
 * held up and scanned, which a share sheet cannot do at all. Out of it, the
 * same card goes as a picture, so whoever receives it can hold it up to the
 * next person. The plain link is still there, because a code that arrives on
 * your only phone is a code you have nothing to scan with.
 *
 * Drawn on a canvas so that what is on the screen is exactly what is sent.
 */
const TELL_TEXT =
  "Hands-free page turning for PDF sheet music — and transposing, "
  + "pins on the bar, tuner and metronome in the same place.";

/**
 * What the card says Volti is, in four lines.
 *
 * A card with nothing on it but a code asks a stranger to scan first and
 * find out afterwards, which is a lot to ask of someone holding a phone in
 * a rehearsal room. Four lines is what fits above the code without making
 * it too small to read across a music stand.
 */
const TELL_FEATURES = [
  "Turn and transpose without a hand",
  "A link, a voice, a note pinned to the bar",
  "Tuner and metronome",
  "Teacher, student, band — one copy",
];
const appUrl = () => new URL("./", location.href).href;
let tellFile = null;

function drawTellCard(canvas, modules, url) {
  const W = (canvas.width = 1080);
  canvas.height = 1350;
  const c = canvas.getContext("2d");
  const font = (weight, px) =>
    `${weight} ${px}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  const line = (text, y, colour, weight, px) => {
    c.fillStyle = colour;
    c.font = font(weight, px);
    c.fillText(text, W / 2, y, W - 120);
  };
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, canvas.height);
  c.textAlign = "center";
  line("Volti", 152, "#15171c", 700, 96);
  // The four lines say what it is; a line of prose above them said it again
  // in fewer words and was the first thing to go when the four arrived.
  TELL_FEATURES.forEach((text, i) => line(text, 274 + i * 58, "#15171c", 500, 38));

  // Whole pixels per module: a blurred edge is what a camera trips over. The
  // white round it is the quiet zone, and is wider than the four it needs.
  const cell = Math.floor(610 / modules.length);
  const left = Math.round((W - cell * modules.length) / 2);
  const top = 516;
  c.fillStyle = "#000";
  modules.forEach((row, y) => row.forEach((on, x) => {
    if (on) c.fillRect(left + x * cell, top + y * cell, cell, cell);
  }));
  // Where the code went, for a test that reads the card rather than being
  // told the layout twice and going red whenever the card is set again.
  canvas.dataset.qr = JSON.stringify({ left, top, cell });

  line(url.replace(/^https?:\/\//, ""), top + cell * modules.length + 74, "#5d636e", 400, 34);
  line("Scan, then Share → Add to Home Screen", 1262, "#15171c", 600, 42);
}

function sayTell(message) {
  if (!el.tellNote) return;
  el.tellNote.textContent = message;
  el.tellNote.hidden = !message;
}

on("tellBtn", "click", async () => {
  // An old index.html beside this script has the button and not the card.
  if (!el.tellCard?.showModal) {
    window.open("./share.html", "_blank", "noopener");
    return;
  }
  sayTell("");
  tellFile = null;
  el.tellSend.disabled = true;
  el.tellCard.showModal();
  try {
    const { encodeQr } = await import("./qr.js");
    drawTellCard(el.tellCanvas, encodeQr(appUrl()), appUrl());
    // Made now rather than on the tap: Safari only opens the share sheet
    // while the tap still counts, and encoding a picture can outlast it.
    const blob = await new Promise((ok) => el.tellCanvas.toBlob(ok, "image/png"));
    if (!blob) throw new Error("no picture");
    tellFile = new File([blob], "Volti.png", { type: "image/png" });
    el.tellSend.disabled = false;
  } catch (err) {
    console.warn("no card:", err.message);
    sayTell("The code could not be drawn. Send the link instead.");
  }
});

on("tellSend", "click", async () => {
  if (!tellFile) return;
  if (navigator.canShare?.({ files: [tellFile] })) {
    try {
      await navigator.share({ files: [tellFile], title: "Volti", text: `${TELL_TEXT}\n${appUrl()}` });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return; // changing your mind is an answer
    }
  }
  const href = URL.createObjectURL(tellFile);
  const a = document.createElement("a");
  a.href = href;
  a.download = tellFile.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
  sayTell("Saved as Volti.png");
});

on("tellLink", "click", async () => {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "Volti", text: TELL_TEXT, url: appUrl() });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(appUrl());
    sayTell("Link copied");
  } catch {
    sayTell(appUrl());
  }
});

on("tellClose", "click", () => el.tellCard.close());
// The dialog's own box is all content, so a click that lands on the element
// itself landed on the backdrop.
on("tellCard", "click", (e) => {
  if (e.target === el.tellCard) el.tellCard.close();
});

on("installDismiss", "click", () => {
  el.installHint.hidden = true;
  try {
    localStorage.setItem(INSTALL_DISMISSED, "1");
  } catch {}
});

/**
 * While the file picker is up, the camera is nobody's business.
 *
 * Opening a score does not need a camera, and on Android the picker is a
 * system screen that commonly offers the Camera app as one of its sources —
 * so the one moment we have least use for the camera is a moment something
 * else may be taking it. Holding it, or asking for it again every second and
 * a half while the picker is open, is a fight over a device we do not want.
 *
 * Bounded by the clock, not by an event. A picker that is cancelled fires
 * nothing reliable, and a flag that only an event can clear is the wedge
 * this whole file has been spent removing. It expires on its own.
 */
const aboutToPick = () => {
  pickingUntil = Date.now() + PICKING_MS;
  lostFocusToPicker = false;
  if (gestureWanted && (gestureTimer || starting)) letGoOfCamera("the file picker is open");
};

// Both of them. There are two Open PDF buttons — the one on the start screen
// and the one in the score menu — and only the first was wired, which is to
// say the one in the menu, the one actually used to change scores mid-
// rehearsal, kept the camera running right through the picker.
/**
 * Opened from somewhere else — a mail attachment, a file manager.
 *
 * `file_handlers` in the manifest is what puts "Volti" in the list when an
 * attachment is tapped, and this is the half that does something about it.
 * One without the other is a menu entry that opens an empty app, which is
 * how a player ends up believing the file did not work.
 *
 * Desktop Chromium only. This was measured, not assumed: on the phone the
 * attachment was tapped and the app list did not contain Volti. The File
 * Handling API has never shipped on Android, and Safari has no launch queue
 * at all, so on a phone or an iPad this block does nothing and the file is
 * opened the way it always was — with Open, or by sharing into the app.
 *
 * Which is why `takeShared` below exists. Keep both: this one is how a
 * teacher at a desk opens an attachment in one tap, and that one is how a
 * phone does it in two.
 *
 * `loadFiles` already knows a score from a set of markings, so both arrive
 * by the same door as they do from the picker.
 */
if ("launchQueue" in window && "files" in LaunchParams.prototype) {
  window.launchQueue.setConsumer(async (launch) => {
    if (!launch?.files?.length) return;
    try {
      const files = await Promise.all(launch.files.map((handle) => handle.getFile()));
      await loadFiles(files);
    } catch (err) {
      showError(`Could not open what was handed over — ${err.message}`);
    }
  });
}

/**
 * Shared into Volti from another app — which is how a phone does it.
 *
 * On Android an attachment cannot be opened into a web app. It can be
 * *shared* into one: the manifest's `share_target` puts Volti in the share
 * sheet, the sheet POSTs the file, and the service worker parks it in a
 * cache and sends us here to collect it. All of that is between the phone
 * and the worker; there is no server anywhere in it.
 *
 * Collected on every startup rather than only when the address says
 * `?shared=1`, because a query string is the easiest thing in the world to
 * lose — a reload, a restored tab, a manifest whose start_url wins — and a
 * parcel nobody collects is a file the player watched disappear.
 *
 * Each entry is deleted as it is read, before anything is done with it. If
 * the markings turn out to be unreadable the player is told once; leaving
 * the file parked would tell them again at every launch for ever.
 */
/**
 * Markings that arrived as a link rather than a file.
 *
 * The other half of `marksLink`. Everything after `#` never left the
 * sender's phone for any server, so this is the first and only place it is
 * read.
 *
 * Taken off the address before the strokes are merged: a reload that still
 * carried the fragment would merge the same markings a second time, and two
 * copies of a teacher's ink on top of each other is not something one undo
 * takes back off.
 */
async function takeSharedLink() {
  const hash = location.hash.replace(/^#/, "");
  const short = hash.startsWith(`${SHARE_KEY}=`);
  const long = hash.startsWith(`${LINK_KEY}=`);
  if (!short && !long) return false;

  let text = null;
  let why = "";
  try {
    if (long) {
      text = await unsquash(hash.slice(LINK_KEY.length + 1));
    } else {
      // `g=<id>.<form><key>` — the id is the host's, the form and the key
      // are ours, and the host never sees the part after the dot because
      // this whole string lives after the `#`.
      const rest = hash.slice(SHARE_KEY.length + 1);
      const dot = rest.indexOf(".");
      if (dot < 1 || rest.length - dot < 4) throw new Error("that link is incomplete");
      const blob = await fetchAway(rest.slice(0, dot));
      const form = rest.slice(dot + 1, dot + 2);
      const opened = await unlock(blob, rest.slice(dot + 2));
      // Back into the same reader every other route uses, rather than a
      // second path that could come to disagree with it.
      text = await unsquash(form + b64url(opened));
    }
  } catch (err) {
    text = null;
    why = err?.gone
      ? err.message
      : "Those markings could not be read. The link may have been broken across lines in the mail \u2014 ask for it again.";
  }
  try {
    history.replaceState(null, "", location.pathname);
  } catch (err) {
    // Not worth failing an import over.
  }
  if (text === null) {
    const said = why.charAt(0).toUpperCase() + why.slice(1);
    setProgress(said, "problem");
    showMarksSwap(said);
    return true;
  }
  await receiveMarks(new Blob([text], { type: "text/plain" }));
  return true;
}

/**
 * A link tapped while Volti is already open.
 *
 * Found by a test that navigated to the link and watched nothing happen. A
 * URL that differs from the current one only after the `#` is a
 * same-document navigation: the page does not reload, no script runs again,
 * and the startup chain above never fires. So the first set of markings
 * somebody sends you lands and the second does nothing at all — which gets
 * reported as "it worked once", and is unfixable from the sender's end.
 *
 * The score is already open by the time anybody can tap a link in here, so
 * there is nothing to wait for.
 */
window.addEventListener("hashchange", () => {
  takeSharedLink().catch((err) => showMarksSwap(`Could not open that link — ${err.message}`));
});

const SHARED_CACHE = "autopage-shared";
const SHARED_LINK = "/shared-link/";

async function takeShared() {
  if (!("caches" in window)) return;
  let cache;
  try {
    cache = await caches.open(SHARED_CACHE);
  } catch (err) {
    return;
  }
  const keys = await cache.keys();
  if (!keys.length) return;

  // Links first, and only the newest of them. A parcel that is never
  // collected would otherwise pile up one deep per share, and the one
  // somebody means is always the one they just sent.
  const links = keys.filter((k) => new URL(k.url).pathname.includes(SHARED_LINK));
  if (links.length) {
    links.sort((a, b) => (a.url < b.url ? -1 : 1));
    const newest = links.pop();
    for (const stale of links) await cache.delete(stale);
    const said = (await (await cache.match(newest))?.text()) ?? "";
    if (playable(said)) {
      shareWaiting = { url: bareLink(said), second: startOf(said), where: newest.url };
    } else {
      await cache.delete(newest);
      setProgress("That was shared in, but it is not a link this app can open.", "problem");
    }
    showAim();
    // With nothing open there is no music to point at, and the sheet stays
    // down rather than covering the one button that would help. Say so, or a
    // share that worked looks like a share that did nothing.
    if (shareWaiting && !state.doc) {
      setProgress("A recording was shared in. Open a score and tap where it belongs.");
    }
  }

  const files = [];
  for (const key of keys) {
    if (links.includes(key) || key.url === shareWaiting?.where) continue;
    const res = await cache.match(key);
    await cache.delete(key);
    if (!res) continue;
    const blob = await res.blob();
    // The name is the last path segment, which is where the worker put it.
    // It is what tells a set of markings from a score, so a lost name is a
    // PDF that fails to open rather than markings that fail to land.
    let name = "shared";
    try {
      name = decodeURIComponent(key.url.split("/").pop() || "") || "shared";
    } catch (err) {
      // A name that will not decode is still a file.
    }
    files.push(
      new File([blob], name, {
        type: res.headers.get("content-type") || blob.type || "",
      })
    );
  }
  if (!files.length) return;

  // The address said how we got here; it should not survive a reload and
  // claim it a second time.
  try {
    if (new URL(location.href).searchParams.has("shared")) {
      history.replaceState(null, "", location.pathname);
    }
  } catch (err) {
    // Not worth failing an import over.
  }

  try {
    await loadFiles(files);
  } catch (err) {
    showError(`Could not open what was shared — ${err.message}`);
  }
}

// Called from the startup chain below, once the last score is back, and not
// here. Markings are addressed to one score by the hash of its bytes, so
// collecting the parcel before the score is open gets the player told their
// teacher's markings are for a different file. The parcel is not going
// anywhere; the restore is worth waiting for.

on("fileInput", "click", aboutToPick);
on("swapFileInput", "click", aboutToPick);

/**
 * Chose one, or came back having chosen nothing. Either way the picker is
 * gone and the camera is ours to ask for again.
 *
 * Three ways to learn that, because a cancelled picker announces nothing and
 * no single one of these is reliable everywhere — and, behind all of them, a
 * clock, so that a picker whose ending is never announced costs a minute
 * rather than the rest of the service.
 */
const donePicking = () => {
  if (!pickingFile()) return;
  pickingUntil = 0;
  if (gestureWanted && !gestureTimer && !starting) beginWatching();
};
on("fileInput", "change", (e) => { donePicking(); loadFiles(e.target.files); });
window.addEventListener("blur", () => { if (pickingFile()) lostFocusToPicker = true; });
window.addEventListener("focus", () => { if (lostFocusToPicker) donePicking(); });
// Touching the score again is the plainest possible statement that whatever
// was on top of it has gone.
window.addEventListener("pointerdown", donePicking, true);
// The one on the empty screen goes away with the empty screen, and on a tablet
// there is no dragging a file onto anything. Reopening the last score
// automatically would otherwise mean never being able to open a different one.
on("swapFileInput", "change", (e) => { donePicking(); loadFiles(e.target.files); });

on("score", "dragover", (e) => e.preventDefault());
on("score", "drop", (e) => {
  e.preventDefault();
  loadFiles(e.dataTransfer && e.dataTransfer.files);
});

// Named apart from the keyboard on purpose: a stray click on the tap zone and a
// stray keypress look identical in a log that calls both "manual", and telling
// them apart is the whole point of the log.
/** A tap turns; a hold has already done something else. */
const tapTurn = (go) => () => {
  if (pressOpened) {
    pressOpened = false;
    return;
  }
  state.turnedBy = "tap zone";
  go();
};
on("nextBtn", "click", tapTurn(nextPage));
on("prevBtn", "click", tapTurn(prevPage));
/**
 * Start the camera as soon as the app opens.
 *
 * The permission prompt appears the first time and the browser remembers the
 * answer, so every visit after that starts looking without being asked and
 * without anything to switch on. If it is refused or blocked, a button appears
 * to try again rather than the app quietly doing nothing.
 */
/**
 * Keep asking, when it should be running and is not.
 *
 * Every cause of "it did not start this time" found so far has been a
 * transient — a camera another app had not let go of yet, a permission
 * answered late, a model fetch that lost the network for a second. The fix
 * for each was not to make the first attempt infallible but to make the
 * second attempt possible, and then to make it happen without being asked.
 *
 * Not after a refusal. Somebody who said no to the camera must not be asked
 * again every few seconds, so a denial stops this for good and the Allow
 * button is what starts it again.
 */
function watchGesture() {
  clearInterval(retryTimer);
  retryTimer = setInterval(() => {
    if (!gestureWanted || gestureTimer) return;
    // Off screen, or busy choosing a score: see startGesture.
    if (document.visibilityState !== "visible") return;
    if (pickingFile()) return;
    if (starting) {
      // Standing down for an attempt in flight is right, but only while that
      // attempt still has time left. Its deadline is a timer, and timers
      // stop while the app is away, so an attempt that spent a while in the
      // background comes back with most of its budget unspent and every
      // retry path politely waiting on it. The clock says otherwise.
      if (!startDeadline || Date.now() <= startDeadline + STALE_SLACK_MS) return;
      // Naming the stage, and only blaming the background when the start
      // really did span a trip away. The old message said "while the app was
      // away" for every expiry there was, so a camera-stage clock left running
      // over a slow play() read as a backgrounding fault for five rounds.
      const over = Date.now() - startDeadline;
      const away = startedAt && wentAway && startedAt < wentAway;
      abandonStart(
        `outlived its ${startStage || "start"} deadline by ${over}ms` +
        (away ? " while the app was away" : " with the app on screen")
      );
      // And then straight on to a new attempt, in this same tick. Returning
      // here cost a further whole interval before anything was asked of the
      // camera again — measured on the player's phone as part of a six
      // second gap between the app opening and the gesture working.
    }
    // After the quick ones it slows down rather than stopping. Giving up for
    // good meant that twenty seconds of bad luck — a camera another app had
    // not let go of, a model fetch on a dead network — cost the gesture the
    // whole service, with nothing left that would ever try again.
    retries++;
    if (retries > RETRY_TIMES && retries % SLOW_RETRY_EVERY !== 0) return;
    console.warn(`gesture not running; attempt ${retries}`);
    beginWatching();
    showGestureState();
  }, RETRY_EVERY_MS);
}

/**
 * Did the person actually say no?
 *
 * Safari does not offer the Permissions API for the camera everywhere, and a
 * query that cannot answer must not be read as a refusal — the cost of
 * guessing wrong that way is a gesture that never starts again.
 */
async function cameraPermission() {
  try {
    const status = await navigator.permissions?.query({ name: "camera" });
    knownPermission = status?.state ?? "unknown";
    // Asked once, then kept current, so the budget can be decided without an
    // await in front of getUserMedia.
    if (status && !status.__watched) {
      status.__watched = true;
      status.addEventListener?.("change", () => { knownPermission = status.state; });
    }
    return knownPermission;
  } catch {
    return "unknown";
  }
}

// Ask once at startup so the very first attempt already knows.
cameraPermission();

async function cameraDenied() {
  return (await cameraPermission()) === "denied";
}

/**
 * Try again the next time the player touches anything.
 *
 * A launch has no user activation behind it, and neither does the reload that
 * Check for update does, so the camera can be refused for a reason that
 * disappears the moment anybody taps the screen. Players tap constantly —
 * the page arrows, the panel, the score — so this costs nothing and turns
 * "closed it and opened it again" into "carried on playing".
 */
let touchRetryArmed = false;
// A tap is worth a retry, but not thirty of them: turning pages is tapping.
const TAP_RETRY_EVERY_MS = 3000;
let lastTapRetry = 0;
// When a tap last started one. A start that already has a tap behind it has
// nothing to gain from another.
let lastTapStart = 0;

// Someone who said no must not leave a listener behind waiting to ask them
// again. Arming now happens before every attempt, so the refusal path has to
// take it back down.
let disarmTouchRetry = () => {};

function armTouchRetry() {
  if (touchRetryArmed) return;
  touchRetryArmed = true;
  const go = () => {
    const done = () => {
      window.removeEventListener("pointerdown", go, true);
      touchRetryArmed = false;
    };
    if (!gestureWanted || gestureTimer) return done();

    /**
     * A tap is not just "somebody is waiting". It is the one thing in the
     * app that carries user activation, and "NotAllowedError, permission
     * granted" is the browser asking for precisely that.
     *
     * So an attempt already in flight is no reason to stand down: that
     * attempt was started by a timer, it has no activation, and it cannot
     * succeed where this tap can. It used to return here — keeping the arm,
     * but spending the tap — and since a start is in flight most of the
     * time, the retry the card asks for almost never happened.
     *
     * Rate-limited, because the sides of the score are also how pages are
     * turned, and somebody reading music taps a lot.
     */
    const now = Date.now();
    if (now - lastTapRetry < TAP_RETRY_EVERY_MS) return;
    lastTapRetry = now;

    /**
     * Unless this tap would only be taking the last one's work away.
     *
     * The case above is a start that a *timer* made: no activation, and no
     * way for it to succeed. A start that a tap made already has everything
     * this tap could give it, so tearing it down three seconds in buys
     * nothing and costs two things. It throws away a request that might
     * have been about to answer — on the phone in the report, nothing
     * answered inside ten seconds — and it means the request never reaches
     * its own deadline, so the app never learns that the wait ran out and
     * never tries asking for anything different. Somebody who taps every
     * three seconds because nothing is happening was, in effect, holding
     * the recovery down.
     *
     * Left alone until its budget is up, after which it is as stale as any
     * other and a tap is welcome to replace it.
     */
    if (starting && lastTapStart && startedAt >= lastTapStart && now - startedAt < cameraBudget()) {
      noteStart(`the camera is already being asked, with a tap behind it (${now - startedAt}ms in)`);
      return;
    }

    abandonStart("a tap can ask for the camera and a timer cannot");
    done();
    lastTapStart = Date.now();
    noteStart("camera retry on a tap");
    beginWatching();
  };
  window.addEventListener("pointerdown", go, true);
  disarmTouchRetry = () => {
    window.removeEventListener("pointerdown", go, true);
    touchRetryArmed = false;
  };
}

let attempt = 0;

/**
 * Failures already dealt with, so one start is not reported once per caller.
 *
 * `startGesture` hands every caller the same in-flight promise — that is the
 * point of it — so two overlapping calls to `beginWatching` both await the
 * same attempt and both land in the catch below. In the player's log:
 *
 *   camera FAILED TimeoutError at play after 3311ms ... attempt=2
 *   camera FAILED TimeoutError at play after 3311ms ... attempt=2
 *   new preview element: play() never answered twice
 *
 * The same failure twice, to the millisecond. The success path had this fixed
 * long ago, with a comment about it; the failure path never did. It cost more
 * than a duplicate line: the consecutive-play-timeout counter of the day was
 * incremented twice per failure, so "twice" was reached after one real
 * timeout and the element was replaced for no reason — and the Allow button
 * was hidden and shown once per caller, which is the flicker that was
 * reported from the stand.
 */
const reportedFailures = new WeakSet();

async function beginWatching() {
  attempt += 1;
  // Wanting it is what calling this means, and it has to be true before the
  // attempt rather than after it. Set only on success, a first attempt that
  // failed left it false — and the retry watchdog checks it, so the one
  // situation the watchdog exists for was the one it sat out.
  gestureWanted = true;
  el.allowBtn.hidden = true;
  setCardMessage("");
  showWatch();
  // Before the attempt, not after it. Started inside the success path, the
  // watchdog only ever existed once there was nothing left for it to do.
  watchGesture();
  // Armed before the attempt, not only after one has failed. On a fresh load
  // nothing had failed yet, so nothing was listening for the tap that is the
  // only way past "nobody has touched this page".
  armTouchRetry();
  showGestureState();
  try {
    await startGesture();
    retries = 0;
    showCalibrationState();
    showOfflineState();
  } catch (err) {
    // One report per failure, not one per caller. Everything below this line
    // changes state — a counter, the element, what is on screen — so running
    // it twice for one attempt does real damage.
    if (err && typeof err === "object") {
      if (reportedFailures.has(err)) {
        showGestureState();
        render();
        return;
      }
      reportedFailures.add(err);
    }
    // NotAllowedError is two different answers wearing the same name.
    //
    // One is the person saying no, and asking again every few seconds would
    // be worse than not working. The other is Safari refusing because the
    // page asked for the camera without the player having touched anything
    // yet — which is precisely what a launch is, and precisely what Check
    // for update is, because it reloads the page by itself. Treating that as
    // a refusal switched the retries off for good, and the gesture was then
    // dead until the app was closed and opened again. Which is the bug:
    // "sometimes it does nothing at all when I first open it".
    //
    // The permission is the thing that tells them apart. If it is granted
    // and the camera still would not open, nobody refused anything.
    const named = err?.name === "NotAllowedError" || err?.name === "SecurityError";
    const denied = named && (await cameraDenied());
    // There being no camera on this machine at all is as final as being told
    // no, and now that the watchdog does not give up, it needs saying:
    // otherwise a laptop with no webcam would be asked for one every half
    // minute until the tab was closed. Still correctable — plug one in and
    // tap Allow.
    const none = err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError";
    const over = denied || none;
    const permission = await cameraPermission();
    await lookAtCameras();
    noteStart(
      `camera FAILED ${err?.name ?? "?"} at ${err?.stage ?? "?"} ` +
      `after ${err?.waited ?? 0}ms (${err?.spent ?? "?"}) ` +
      `budget=${cameraBudget()} permission=${permission} attempt=${attempt}` +
      `${err?.saw ? ` [${err.saw}]` : ""}`
    );
    if (over) {
      gestureWanted = false;
      disarmTouchRetry();
    }
    /**
     * Only when tapping it could do something.
     *
     * It used to be shown for every failure there is. With an attempt failing
     * every three seconds, `beginWatching` hid it at the top and the catch
     * showed it again at the bottom, over and over: "allow camera 가 자꾸
     * 화면에서 깜박 깜박 나옴". And it was a lie as well as a flicker —
     * tapping Allow does nothing whatever for a preview that will not
     * attach to its source, which is what every one of those failures was.
     *
     * So: only when the permission is actually the thing in the way.
     */
    const askable = over || permission !== "granted" || named;
    el.allowBtn.hidden = !askable;
    setCardMessage(
      over
        ? `No camera — ${err.message}.\nTap the sides of the score to turn pages.`
        : "Starting the camera… tap the screen if the gesture does not come up."
    );
    if (!over) armTouchRetry();
  }
  showGestureState();
  render();
}

on("allowBtn", "click", beginWatching);

on("calibrateBtn", "click", startCalibration);
on("cancelCalibBtn", "click", startCalibration); // a second press cancels

/**
 * Calibrate before there is a score, from the first screen.
 *
 * It belongs there: it is the thing to do once, before playing, and burying it
 * in a settings panel behind a score made it something you only find after the
 * gesture has already let you down. The camera is deferred until a score opens
 * now, so this has to start it first.
 */
on("startCalibrateBtn", "click", async () => {
  if (!gestureTimer) {
    el.startCalibrateBtn.disabled = true;
    el.startCalibrateBtn.textContent = "Starting camera…";
    await beginWatching();
    el.startCalibrateBtn.disabled = false;
    el.startCalibrateBtn.textContent = "Calibrate";
    if (!gestureTimer) return; // beginWatching has already said why
  }
  startCalibration();
});

for (const input of [el.modeTilt, el.modeWink]) {
  input.addEventListener("change", onModeChange);
}

function onModeChange() {
  gestureMode = el.modeWink.checked ? "wink" : "tilt";
  try {
    localStorage.setItem(MODE_KEY, gestureMode);
  } catch {}
  describeGesture();
  // The two are measured on different scales, so a calibration for one says
  // nothing about the other.
  const ready = calibration?.mode === gestureMode;
  el.calibStatus.textContent =
    ready ? "Calibrated for this gesture." : "Not calibrated for this gesture.";
  // That line is in the report now rather than on the screen, and one half of
  // it is worth more than a line in a report: somebody who has just switched
  // to wink with a tilt calibration behind them is about to find out by the
  // page not turning. Said on the card, where the panel leaves room for it,
  // and only when there is something to act on.
  if (!ready) {
    setCardMessage("Not calibrated for this gesture yet — tap Calibrate.");
    setTimeout(() => setCardMessage(""), 8000);
  }
}

on("pinsInput", "change", () => setPins(el.pinsInput.checked));

on("swapInput", "change", () => {
  swapEyes = el.swapInput.checked;
  try {
    localStorage.setItem(SWAP_KEY, swapEyes ? "1" : "0");
  } catch {}
});

on("holdInput", "change", () => {
  gestureHoldMs = Math.min(1500, Math.max(100, Number(el.holdInput.value) || 500));
  el.holdInput.value = String(gestureHoldMs);
  try {
    localStorage.setItem(HOLD_KEY, String(gestureHoldMs));
  } catch {}
});

/**
 * One menu at a time, or none.
 *
 * The three icons in the corner are one control between them: two sheets open
 * together would be the long Setup panel again, only in pieces and covering
 * more of the score. Passing null closes whatever is open.
 */
let openMenu = null;

const MENUS = {
  score: ["scoreTab", "sheetScore"],
  write: ["writeTab", "sheetWrite"],
  tempo: ["tempoTab", "sheetTempo"],
  setup: ["setupToggle", "sheetSetup"],
};

function showMenu(name) {
  openMenu = name;
  el.setupPanel.classList.toggle("collapsed", !name);
  for (const [key, [tab, sheet]] of Object.entries(MENUS)) {
    const on = key === name;
    if (el[sheet]) el[sheet].hidden = !on;
    if (el[tab]) el[tab].setAttribute("aria-expanded", String(on));
  }
  // The pen menu *is* the pen. Opening it picks the pen up and closing it puts
  // the pen down, because a pencil icon that is off while the canvas is still
  // listening is how you get a stroke across the page from a tap meant for the
  // score.
  // Inside the tap that opened the menu: a browser will only open an audio
  // device during a real gesture, and this is the last one before Start.
  if (name === "tempo") metronome.wake();
  // The click carries on behind a closed panel, because that is what a click
  // is for. The tuner does not: it is holding the microphone open, and a
  // microphone left listening behind the music is not something to find out
  // about later. Tapping Listen again is one tap, and it is in the panel you
  // would be in anyway.
  if (name !== "tempo" && tunerOn()) stopTuner();
  // While Setup is open, the diagnostics are being read by someone watching
  // the thing they describe. It used to redraw only when a start was logged,
  // so a camera that went off after the last entry left the panel showing a
  // minute-old snapshot next to a live turn log — one screenshot, two
  // different moments, and no way to tell from the outside.
  watchDiag(name === "setup");
  // Filled when the panel holding it comes up, so the name read off the page
  // is there to be read rather than waiting to be asked for.
  if (name === "score") showFind();
  if (name === "write") {
    if (!inking) setInking(true);
    sayWritingIsKept();
  } else if (inking) {
    setInking(false);
  }
  showTransport();
}

/**
 * Pick up a new version, from inside an app that has no address bar.
 *
 * Installed to the home screen there is no reload button and no way to ask for
 * one — the only route was to force quit the app from the switcher, which is
 * both obscure and the kind of thing people try once and give up on.
 *
 * A plain reload is nearly enough, because the worker fetches from the network
 * first and only falls back to the cache. The part it misses is the worker
 * script itself, which the browser re-checks on its own schedule rather than on
 * demand, so that is asked for explicitly first.
 */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The log, as text, because a screenshot of a scrolling box is a screenshot
 * of part of it.
 *
 * Four rounds of the recurring camera fault were argued from logs that were
 * cut off at the fold, and at least one of those rounds went the wrong way
 * because of what was below it.
 */
on("copyDiagBtn", "click", async () => {
  const text = `${diagText()}\n\nua: ${navigator.userAgent}`;
  // What was copied, so a test can read it without a clipboard.
  if (window.__autopage) window.__autopage.lastDiagnostics = text;
  try {
    await navigator.clipboard.writeText(text);
    el.copyDiagBtn.textContent = "Copied";
  } catch (err) {
    /**
     * No clipboard permission, or no clipboard.
     *
     * It used to select the panel's own copy of the report so a long press
     * could take it. There is no copy on the panel any more, so the report
     * is put on screen as a toast — which can be long-pressed, holds the
     * whole of it, and goes away by itself.
     */
    setProgress(text);
    el.copyDiagBtn.textContent = "Shown — long-press to copy";
    noteStart(`clipboard refused: ${err?.name ?? "?"}`);
  }
  setTimeout(() => { el.copyDiagBtn.textContent = "Copy diagnostics"; }, 2500);
});

/**
 * How long the whole press may take, start to reload.
 *
 * The waits inside used to be independent, and each of them is defensible on
 * its own: fifteen seconds for the check, eight for a worker to appear,
 * twenty for it to install, three for it to take over. Added up that is
 * **forty-six seconds** of a button saying "Updating…", which nobody waits
 * through — and the timer that re-enables the button fired at twenty-five,
 * so in the worst case it announced itself ready while the reload was still
 * coming.
 *
 * One budget, shared. Every step gets what is left of it and no more, and
 * the reload happens whether or not the new worker made it in time: the
 * page comes back either way, and on the old version it can be pressed
 * again.
 */
/**
 * How long to let the *check* take: fetch the worker script, ask the browser
 * to compare it, and see something begin to install.
 */
const UPDATE_BUDGET_MS = 20000;

/**
 * And how long to let an install take, which is a different kind of waiting.
 *
 * This used to come out of the budget above, and that is what made the button
 * need pressing twice. The shell is three megabytes in twenty-six files; at
 * 1.2 seconds a request — a phone on a bad wifi, not a loopback — nineteen of
 * them had arrived when the twenty seconds ran out. The page then reloaded
 * anyway, into the old worker, tearing down the install it had just started.
 * The second press found the work done and looked like the button working.
 *
 * Waiting for three megabytes is not the same question as "has the check come
 * back yet", so it does not share a clock with it.
 */
const INSTALL_BUDGET_MS = 180000;

on("reloadBtn", "click", async () => {
  el.reloadBtn.disabled = true;
  el.reloadBtn.textContent = "Checking…";
  updating = true;
  const until = Date.now() + UPDATE_BUDGET_MS;
  const left = (most) => Math.max(0, Math.min(most, until - Date.now()));
  let nothingNew = false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      // Whoever takes over, we want to be reloading into *them*.
      const tookOver = new Promise((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
      });

      // Ask first, and say the answer.
      //
      // This used to go straight to update() and then reload whatever it
      // found, so a press that correctly found nothing new was indentical, on
      // screen, to a press that failed: the app blinked and came back the
      // same. That is how "press it twice" becomes the way to use the button —
      // and it is also why two releases were spent guessing at what the button
      // was doing wrong, with nothing to go on because the button never said.
      //
      // The fetch inside this is also what pulls sw.js past the browser's HTTP
      // cache, which GitHub Pages fills for ten minutes, and is the whole
      // reason update() can be relied on below.
      const seen = await whichCaches();
      lastCheck = `${clockTime()} ${seen.ours ?? "?"} \u2192 ${seen.theirs ?? "?"}` +
        `${seen.same ? "  same" : seen.poisoned ? "  stale shell" : "  new"}`;
      if (el.diag) renderDiag();

      if (seen.poisoned) {
        // The right worker over the wrong files. update() would find the
        // script on the server identical to the one installed and do
        // nothing, which is what "Already the newest" meant for a device
        // stuck on an older release with no way to ask for a newer one.
        el.reloadBtn.textContent = "Repairing\u2026";
        noteStart(`stale shell: running ${BUILD}, server says ${seen.theirBuild}`);
        await repairCache();
        location.reload();
        return;
      }

      if (seen.same) {
        // Nothing to get, so nothing happens — and it says so rather than
        // reloading, because a reload here is a flicker that looks like a
        // failure and asks to be repeated.
        //
        // Not by returning. A `return` here leaves the whole handler, `finally`
        // and all, so the few lines below that put the button back never ran
        // and it sat there disabled saying "Already the newest" for ever.
        nothingNew = true;
        el.reloadBtn.textContent = "Already the newest";
      } else {
        el.reloadBtn.textContent = "Updating\u2026";

        // Bounded, because it does not always come back. Left unbounded this is
        // how the button ends up disabled and saying "Checking…" for ever, with
        // no update and no way to ask for one again short of quitting the app.
        await Promise.race([reg.update(), pause(left(15000))]);

        // update() resolves when the check is done, and a worker that is only
        // just beginning to install may not have appeared on the registration
        // yet. Reloading in that gap tears the install down, leaves the old
        // worker serving the old cache, and makes the button look like it does
        // nothing — which is exactly what it did: pressing it left a device on
        // the previous version with no sign anything had happened.
        // Eight seconds, not two. The check has to reach the server, compare a
        // script and begin an install, and on a slow connection that is simply
        // slower than two seconds — at which point the button gave up, reloaded
        // into the old worker, and the install it had started finished behind a
        // page that would never run it. Measured: waiting long enough is the
        // whole difference between the press working and doing nothing.
        let pending = reg.installing ?? reg.waiting;
        while (!pending && left(8000) > 0) {
          await pause(100);
          pending = reg.installing ?? reg.waiting;
        }

        if (pending) {
          el.reloadBtn.textContent = "Updating…";
          // On its own clock, and said out loud. A minute of a button reading
          // "Updating…" with nothing moving is a button somebody presses again.
          watchFilling(true);
          await workerReady(pending, INSTALL_BUDGET_MS);
          watchFilling(false);
          // It calls skipWaiting, so it should claim the page within moments —
          // but it has just finished three megabytes, and the moments after that
          // are not the moments left over from a check that began a minute ago.
          el.reloadBtn.textContent = "Updating…";
          await Promise.race([tookOver, pause(10000)]);
        }
      }
    }
  } catch (err) {
    console.warn("could not refresh the worker:", err.message);
    lastCheck = `${clockTime()} failed \u2014 ${err.message}`;
  } finally {
    updating = false;
    watchFilling(false);
  }

  if (nothingNew) {
    // Readable for a few seconds, then back to being a button. No reload: the
    // app is already the version it would reload into.
    setTimeout(() => {
      el.reloadBtn.disabled = false;
      el.reloadBtn.textContent = "Check for update";
    }, 4000);
    return;
  }

  // Long after every legitimate path has finished, in case the reload never
  // takes: the button has to be pressable again rather than sitting there
  // disabled for ever. Not sooner, or it announces itself ready while a
  // reload is still on its way.
  setTimeout(() => {
    el.reloadBtn.disabled = false;
    el.reloadBtn.textContent = "Check for update";
  }, 25000);
  location.reload();
});

/** Wall clock, short, for the line the report shows. */
function clockTime() {
  return new Date().toLocaleTimeString(undefined, { hour12: false });
}

/**
 * How far along the worker says it is, on the button that is waiting for it.
 */
let fillingHeard = null;

function watchFilling(on) {
  if (!on) {
    if (fillingHeard) navigator.serviceWorker?.removeEventListener("message", fillingHeard);
    fillingHeard = null;
    return;
  }
  fillingHeard = (e) => {
    if (typeof e.data !== "string" || !e.data.startsWith("filling:")) return;
    if (el.reloadBtn) el.reloadBtn.textContent = `Updating… ${e.data.slice(8)}`;
  };
  navigator.serviceWorker?.addEventListener("message", fillingHeard);
}

function workerReady(worker, ms) {
  return new Promise((resolve) => {
    const done = () => {
      if (worker.state === "installed" || worker.state === "activated" || worker.state === "redundant") {
        worker.removeEventListener("statechange", done);
        resolve();
      }
    };
    worker.addEventListener("statechange", done);
    setTimeout(resolve, ms);
    done();
  });
}

for (const [name, [tab]] of Object.entries(MENUS)) {
  on(tab, "click", () => showMenu(openMenu === name ? null : name));
}

// Anywhere outside it closes it too.
//
// The header is the deliberate way and it is always on screen now, but a panel
// covering half a score wants an escape that does not require finding a
// particular ten pixels. Not while calibrating: the countdown lives in there,
// and the gesture being measured would dismiss its own instructions.
document.addEventListener("pointerdown", (e) => {
  if (calibrating) return;
  if (el.setupPanel.hidden || !openMenu) return;
  if (el.setupPanel.contains(e.target)) return;
  // Not the pen, though. Every stroke lands outside the menu, and a toolbar
  // that disappears the moment you start writing is not a toolbar.
  if (openMenu === "write") return;
  showMenu(null);
});

// Keyboard and pedal-style remotes both arrive as arrow keys.
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
    state.turnedBy = `key ${e.key === " " ? "space" : e.key}`;
    nextPage();
  }
  if (e.key === "ArrowLeft" || e.key === "PageUp") {
    state.turnedBy = `key ${e.key}`;
    prevPage();
  }
});

// --- Pinning a recording to a place on the score ---------------------------
//
// A long press, because every short one on this page already means something:
// the margins turn, the middle shuts whatever menu is open, and while the pen
// is up the whole page belongs to the pen.
const LONG_PRESS_MS = 600;
const LONG_PRESS_SLOP = 10; // px of drift still counts as holding still
let pressTimer = null;
let pressFrom = null;
/**
 * Whether the press that is ending opened a card.
 *
 * A long press in a turning margin is still a click on that button when the
 * finger comes up, and turning the page underneath a card that was just
 * opened for the page before it is the kind of thing nobody reports clearly:
 * the pin is made, correctly, on a page you are no longer looking at.
 */
let pressOpened = false;

function pageFraction(ev) {
  const r = el.inkCanvas.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height];
}

function endPress() {
  clearTimeout(pressTimer);
  pressTimer = null;
  pressFrom = null;
}

/**
 * The sheet that says a shared recording is waiting for a spot.
 *
 * Only while there is a score to put it on. With nothing open the layer would
 * cover the Open button, which is the one thing that would make it useful.
 */
function showAim() {
  if (!el.aimLayer) return;
  const on = Boolean(shareWaiting) && Boolean(state.doc);
  el.aimLayer.hidden = !on;
  if (!on || !el.aimWhat) return;
  const second = shareWaiting.second;
  el.aimWhat.textContent = second === null || second === undefined
    ? "A recording came in. Tap where it belongs."
    : `A recording came in, at ${clock(second)}. Tap where it belongs.`;
}

/**
 * The parcel has landed, or is not wanted.
 *
 * Deleted from the cache rather than only forgotten here: it is kept across
 * launches on purpose, so forgetting it in this tab would bring it back at
 * the next one.
 */
async function dropShare() {
  const parcel = shareWaiting;
  shareWaiting = null;
  showAim();
  if (!parcel?.where) return;
  try {
    const cache = await caches.open(SHARED_CACHE);
    await cache.delete(parcel.where);
  } catch (err) {
    // Gone from this session either way.
  }
}

if (el.aimLayer) {
  el.aimLayer.addEventListener("click", (ev) => {
    // The instruction is the one part of the sheet that is not a target.
    if (ev.target.closest(".aim-say")) return;
    if (!shareWaiting || !state.doc) return;
    const at = pageFraction(ev);
    if (!at) return;
    const offer = { url: shareWaiting.url, second: shareWaiting.second };
    el.aimLayer.hidden = true;
    openLinkCard(at, offer);
  });
}

on("aimDrop", "click", () => { dropShare(); });

if (el.pageClip) {
  /**
   * Which fingers are down, anywhere on the screen.
   *
   * "악보를 확대만해도 pin이 뜸." A pinch is two pointers, and only the
   * first of them was ever considered: the second `pointerdown` overwrote
   * the timer handle without clearing the timer it replaced, so the first
   * one went on running and opened a card six hundred milliseconds into the
   * zoom. The browser handles a pinch itself and sends the page no
   * `pointermove` while it does, so nothing ever told the press it had
   * stopped being still.
   *
   * Counted on the window rather than on the page, because the second
   * finger does not have to land on the score for the gesture to be a
   * pinch — and in capture, so the count is already right by the time the
   * page's own handler runs.
   */
  const fingers = new Set();
  window.addEventListener("pointerdown", (ev) => {
    fingers.add(ev.pointerId);
    if (fingers.size > 1) endPress();
  }, true);
  const liftFinger = (ev) => fingers.delete(ev.pointerId);
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, liftFinger, true);
  }
  // And a zoom that this never saw the start of — the page scaling or being
  // panned under a finger is not a finger holding still.
  for (const type of ["resize", "scroll"]) {
    window.visualViewport?.addEventListener(type, endPress);
  }

  const startPress = (ev) => {
    // Two fingers is a pinch, never a press.
    if (fingers.size > 1) return;
    if (inking || !state.doc || !el.linkCard.hidden) return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    const at = pageFraction(ev);
    if (!at) return;
    pressOpened = false;
    pressFrom = { x: ev.clientX, y: ev.clientY };
    pressTimer = setTimeout(() => {
      pressTimer = null;
      pressOpened = true;
      openLinkCard(at);
    }, LONG_PRESS_MS);
  };
  // Anything that is not still is a drag, a turn or a scroll, not a press.
  const movedTooFar = (ev) => {
    if (!pressFrom) return;
    if (Math.abs(ev.clientX - pressFrom.x) > LONG_PRESS_SLOP ||
        Math.abs(ev.clientY - pressFrom.y) > LONG_PRESS_SLOP) endPress();
  };

  /**
   * The turning margins take a long press too.
   *
   * They are buttons, 15% of the width each and never less than 64px, and
   * they sit beside the page rather than inside it — so a press in them was
   * never seen by the page at all. On a 412px phone that is 128px, nearly a
   * third of the width, in which holding did nothing and nothing said why.
   * Reported as "어떻게 위치에따라 메모가 안올라올수있지", which is the right
   * question to ask of it: from the outside there is nothing there to explain
   * it, the margins being as blank as the rest of the paper.
   */
  for (const node of [el.pageClip, el.nav]) {
    if (!node) continue;
    node.addEventListener("pointerdown", startPress);
    node.addEventListener("pointermove", movedTooFar);
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
      node.addEventListener(type, endPress);
    }
  }
}

on("linkCancel", "click", closeLinkCard);

// Said while the address is being typed, not after five pins are in.
on("linkUrl", "input", () => showLinkNote(el.linkUrl.value.trim()));

on("linkSwap", "click", () => {
  el.linkUrl.hidden = false;
  showPaste();
  el.linkSwap.hidden = true;
  el.linkWhat.textContent = "Change the recording — every pin on this score moves to it";
  el.linkUrl.focus();
  el.linkUrl.select();
});

on("linkFind", "click", () => {
  // The moment this pin holds, not the top of the video: a card opened on a
  // pin that says "Play from 1:12" and then starts at nothing is the same
  // failure in a politer voice.
  const here = cueEditing?.existing?.url;
  leaveFor(playable(here) ? here : recording);
});

on("memoTabLink", "click", () => {
  memoKind = "link";
  showMemoKind();
  (recording ? el.linkAt : el.linkUrl)?.focus();
});

/**
 * What was copied, read rather than typed.
 *
 * The clipboard is taken as a *share* would be taken, not as an address:
 * copying from a phone often brings the title along with the link, and the
 * first web address in it is the one meant. The same rule the worker uses on
 * what the share sheet hands over, for the same reason.
 */
on("linkPaste", "click", async () => {
  let said = "";
  try {
    said = (await navigator.clipboard.readText()) ?? "";
  } catch (err) {
    // Refused, or dismissed. Not an error: the box is still a box.
    el.linkWhat.textContent =
      "The browser would not hand over what was copied — paste it into the box by hand.";
    return;
  }
  const found = said.match(/https?:\/\/[^\s"'<>]+/);
  if (!found || !takeLink(found[0])) {
    el.linkWhat.textContent =
      "What was copied is not a web address. Copy the link from the recording first.";
    return;
  }
  el.linkWhat.textContent = "";
});

/**
 * Stop the take in hand and file it.
 *
 * Called by the button and by the card closing, so a take is never lost to
 * somebody tapping Cancel — the sentence was still said, the passage was
 * still played.
 *
 * The first take is what brings the pin into existence. A spot tapped and
 * thought better of leaves nothing behind; a spot tapped and played into is
 * a pin, immediately, with no Pin button to remember.
 */
async function keepTake() {
  clearInterval(takeClock);
  takeClock = null;
  const got = await stopTake().catch(() => null);
  showTakeButton();
  if (!got) {
    sayMemo("Nothing came out of the microphone. Is it muted?", "problem");
    coolMic();
    return null;
  }
  if (cueEditing && !cueEditing.existing) {
    const [x, y] = cueEditing.at;
    const cue = { id: cueEditing.id, p: state.page, x, y };
    cues.push(cue);
    cueEditing.existing = cue;
    if (el.linkRemove) el.linkRemove.hidden = false;
    saveCues();
  }
  const take = await addTake({ pinId: cueEditing?.id, ms: got.ms, blob: got.blob });
  saveCues();
  renderCues();
  await loadTakes(cueEditing?.id);
  if (take) {
    takeShown = takeList.find((t) => t.id === take.id) ?? takeShown;
    showTakes();
    // Heard without asking. The second tap to play it back is what makes
    // "again" slow, and the whole design is that again costs nothing.
    playTake(takeShown);
  }
  return take;
}

on("takeBtn", "click", () => {
  if (takeRunning()) {
    keepTake().catch((err) => sayMemo(err.message, "problem"));
    return;
  }
  sayMemo("");
  startTake().then(() => {
    showTakeButton();
    // The label counts up, and the ceiling stops a phone recording the
    // inside of a bag.
    clearInterval(takeClock);
    takeClock = setInterval(() => {
      showTakeButton();
      if (takeElapsed() > TAKE_MAX_MS) keepTake().catch(() => {});
    }, 250);
  }).catch((err) => sayMemo(err.message, "problem"));
});

on("takeKeep", "click", () => {
  if (!takeShown) return;
  const want = !takeShown.star;
  // One keeper per pin: starring a second is choosing it over the first,
  // not collecting them. Anything unstarred ages off the end by itself.
  Promise.all(takeList.map((t) => {
    const star = t.id === takeShown.id ? want : false;
    if (star === Boolean(t.star)) return null;
    t.star = star;
    return putTake(t);
  }).filter(Boolean))
    .then(() => showTakes())
    .catch((err) => sayMemo(err.message, "problem"));
});

on("memoTabType", "click", () => { memoKind = "type"; showMemoKind(); el.memoText?.focus(); });
on("memoTabDraw", "click", () => { memoKind = "draw"; showMemoKind(); });
on("memoTabRec", "click", () => { memoKind = "rec"; showMemoKind(); });
on("memoPen", "click", () => { memoTool = "pen"; showMemoTool(); });
on("memoErase", "click", () => { memoTool = "erase"; showMemoTool(); });

on("memoUndo", "click", () => {
  if (!memoHistory.length) return;
  memoStrokes = memoHistory.pop();
  drawMemo();
});

on("memoClear", "click", () => {
  if (!memoStrokes.length) return;
  pushMemoHistory();
  memoStrokes = [];
  drawMemo();
});

/**
 * Writing on the pad.
 *
 * Pointer events, so a finger, a pencil and a mouse are all the same thing.
 * `touch-action: none` on the canvas is what stops the card scrolling out
 * from under the hand — without it the first stroke is a scroll and the
 * pad looks broken.
 */
function memoDown(ev) {
  if (!el.memoCanvas || memoKind !== "draw") return;
  if (ev.pointerType === "mouse" && ev.button !== 0) return;
  ev.preventDefault();
  try {
    el.memoCanvas.setPointerCapture(ev.pointerId);
  } catch (err) {
    // Capture is a nicety; without it a stroke ends at the pad's edge.
  }
  const at = memoPoint(ev);
  if (memoTool === "erase") {
    pushMemoHistory();
    memoDrawing = { erasing: true, changed: memoEraseAt(at) };
    drawMemo();
    return;
  }
  if (memoStrokes.length >= MEMO_MAX_STROKES) {
    sayMemo("That is as much as one note holds. Undo, or pin another one.");
    return;
  }
  pushMemoHistory();
  const stroke = { c: MEMO_PEN, w: MEMO_WIDTH, p: at };
  memoStrokes.push(stroke);
  memoDrawing = { stroke };
  drawMemo();
}

function memoMove(ev) {
  if (!memoDrawing) return;
  ev.preventDefault();
  const samples = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
  for (const e of samples.length ? samples : [ev]) {
    const [x, y] = memoPoint(e);
    if (memoDrawing.erasing) {
      if (memoEraseAt([x, y])) memoDrawing.changed = true;
      continue;
    }
    const p = memoDrawing.stroke.p;
    // A point that lands where the last one did is the same point.
    if (Math.abs(p[p.length - 2] - x) < 0.002 && Math.abs(p[p.length - 1] - y) < 0.002) continue;
    p.push(x, y);
  }
  drawMemo();
}

function memoUp() {
  if (!memoDrawing) return;
  // A stroke of one point is a dot and worth keeping; a stroke of none is
  // an accident of the pointer and is not.
  if (memoDrawing.stroke && memoDrawing.stroke.p.length < 2) {
    memoStrokes = memoStrokes.filter((st) => st !== memoDrawing.stroke);
  }
  memoDrawing = null;
  drawMemo();
}

on("memoCanvas", "pointerdown", memoDown);
on("memoCanvas", "pointermove", memoMove);
on("memoCanvas", "pointerup", memoUp);
on("memoCanvas", "pointercancel", memoUp);

on("linkSave", "click", () => {
  if (!cueEditing) return;
  const memo = String(el.memoText?.value ?? "").trim();
  const draw = memoStrokes.map((st) => ({ ...st, p: [...st.p] }));

  /**
   * The link, when there is one to think about.
   *
   * It used to be the only half of this card, so an empty address was a
   * refusal. Now a note is reason enough for a pin to exist and the address
   * is optional — but a *wrong* address still has to be refused, or it is
   * pinned as nothing and read later as a pin that stopped working.
   *
   * Considered whichever tab is in front when Pin is pressed, not only while
   * the Link tab is showing: somebody who types an address and then goes
   * back to add a sentence to it has not changed their mind about the
   * address.
   */
  const typed = el.linkUrl.value.trim();
  let url = null;
  if (linkBitsOpen || typed) {
    const base = typed || recording;
    if (base || !memo && !draw.length) {
      if (!playable(base)) {
        el.linkWhat.textContent = "That is not a web address the app can open.";
        return;
      }
      const moved = recording && base !== recording;
      const typedAt = el.linkAt.value.trim();
      const at = typedAt ? seconds(typedAt) : null;
      if (typedAt && at === null) {
        el.linkWhat.textContent = "A time like 1:47 — or 157, which is the same thing.";
        return;
      }
      url = at === null ? base : atSecond(base, at);
      // A different video for the same song: the pins keep their moments
      // and follow it. They were put where they are by somebody listening,
      // and the times are the part worth keeping even when they need
      // nudging after.
      if (moved) {
        for (const cue of cues) {
          const was = startOf(cue.url);
          cue.url = was === null ? base : atSecond(base, was);
        }
      }
      if (!recording || moved) {
        recording = base;
        remember(REC_OF(state.scoreId), base);
      }
    }
  }

  if (!memo && !draw.length && !url) {
    el.linkWhat.textContent = "Write something, or draw something, and it will be pinned here.";
    return;
  }

  const [x, y] = cueEditing.at;
  const cue = cueEditing.existing ?? { id: cueEditing.id, p: state.page, x, y };
  // Added to what is on this bar, not written over it. The pupil's answer and
  // the question it answers are both the record.
  if (memo || draw.length) addEntry(cue, { memo, draw });
  if (url) cue.url = url;
  if (!cueEditing.existing) cues.push(cue);

  saveCues();
  // What was handed in has landed somewhere; the parcel can go.
  if (linkOffer) dropShare();
  closeLinkCard();
  renderCues();
});

on("linkRemove", "click", () => {
  cues = cues.filter((c) => c !== cueEditing.existing);
  saveCues();
  closeLinkCard();
  renderCues();
});

// --- Writing ---

on("saveMarkedBtn", "click", saveMarked);
on("inkDoneBtn", "click", () => setInking(false));
/**
 * Hold a stepper down and it keeps going, faster the longer it is held.
 *
 * Tempo runs from 30 to 240. Getting from one end of that to the other was
 * two hundred taps, which is not a control, and the two places anyone
 * actually wants to go — the other side of a hundred, or a few off where it
 * is — are at opposite ends of what a single tap is good for.
 *
 * The press does the repeating and the click does the single step, so a tap
 * still moves exactly one. A click that follows a repeat is swallowed, or
 * every hold would end one past where it was let go.
 *
 * It gets faster twice over: the gap between steps shortens, and once it is
 * as short as it is going to get the step itself grows to five. Rate alone
 * took five seconds to cross the range, which is still not a control — and
 * five is the size anybody nudging a tempo by hand uses anyway. The last
 * few are tapped in.
 */
const HOLD_START_MS = 450;
const HOLD_SLOW_MS = 160;
const HOLD_FAST_MS = 55;
const HOLD_BIG_AFTER = 8; // steps, after which it moves five at a time

function holdToRepeat(id, step) {
  const btn = el[id];
  if (!btn) return;
  let timer = null;
  let repeated = false;
  let n = 0;

  const tick = () => {
    repeated = true;
    step(n >= HOLD_BIG_AFTER ? 5 : 1);
    n += 1;
    timer = setTimeout(tick, Math.max(HOLD_FAST_MS, HOLD_SLOW_MS - n * 12));
  };

  btn.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    repeated = false;
    n = 0;
    clearTimeout(timer);
    timer = setTimeout(tick, HOLD_START_MS);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    btn.addEventListener(type, () => clearTimeout(timer));
  }
  btn.addEventListener("click", () => {
    if (repeated) {
      repeated = false;
      return;
    }
    step(1);
  });
}

on("tempoPlay", "click", () => metronome.toggle());
on("tempoStop", "click", () => metronome.toggle());
holdToRepeat("bpmUp", (by) => setTempo(metronome.tempo() + by));
holdToRepeat("bpmDown", (by) => setTempo(metronome.tempo() - by));
on("beatsUp", "click", () => setBar(metronome.bar() + 1));
on("beatsDown", "click", () => setBar(metronome.bar() - 1));

// The practice plan. Held-down repeat on the tempos, because 60 to 100 is ten
// presses at the step the + button takes, and single presses on the counts,
// which only ever move by one or two.
const planBy = (patch) => { practice.setPlan(patch); loopPlan(); };
holdToRepeat("loopFromUp", (by) => planBy({ fromBpm: practice.current().fromBpm + by }));
holdToRepeat("loopFromDown", (by) => planBy({ fromBpm: practice.current().fromBpm - by }));
holdToRepeat("loopToUp", (by) => planBy({ toBpm: practice.current().toBpm + by }));
holdToRepeat("loopToDown", (by) => planBy({ toBpm: practice.current().toBpm - by }));
on("loopRepsUp", "click", () => planBy({ repsPerStep: practice.current().repsPerStep + 1 }));
on("loopRepsDown", "click", () => planBy({ repsPerStep: practice.current().repsPerStep - 1 }));
on("loopRepeatUp", "click", () => planBy({ repeats: practice.current().repeats + 1 }));
on("loopRepeatDown", "click", () => planBy({ repeats: practice.current().repeats - 1 }));
on("loopPlay", "click", toggleLoop);
/**
 * The tuner.
 *
 * Twelve readings a second, not thirty. A peg is turned over a second or
 * two and the eye cannot use more than a dozen readings in that time, while
 * the camera is reading faces on the same thread and that is the work this
 * app exists to do. The thing added beside that loop last week halved it,
 * and the lesson was to pick the rate from what the person can use rather
 * than from what the hardware will allow.
 */
const TUNER_FPS = 12;
/** A reading stays up this long after the note dies, so it can be read. */
const TUNER_HOLD_MS = 1200;
let tunerCtx = null;
let tunerFrom = null;
let tunerBuf = null;
let tunerTimer = null;
let tunerSeenAt = 0;
let tunerLast = null;
let tunerReadings = 0; // only so the cost of it can be measured

const tunerOn = () => Boolean(tunerTimer);

async function startTuner() {
  if (tunerTimer) return;
  setProgress("Listening…");
  const stream = await warmMic();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error("this browser has no audio input");
  tunerCtx = new Ctx();
  // Started from a tap, so this is the moment it is allowed to resume.
  if (tunerCtx.state === "suspended") await tunerCtx.resume();
  const node = tunerCtx.createAnalyser();
  node.fftSize = 2048;
  tunerCtx.createMediaStreamSource(stream).connect(node);
  tunerFrom = node;
  tunerBuf = new Float32Array(node.fftSize);
  tunerSeenAt = 0;
  tunerTimer = setInterval(onTunerFrame, Math.round(1000 / TUNER_FPS));
  setProgress("");
  showTuner();
}

function stopTuner() {
  clearInterval(tunerTimer);
  tunerTimer = null;
  tunerFrom = null;
  tunerBuf = null;
  try {
    tunerCtx?.close();
  } catch (err) {
    // Already closed; nothing is owed here.
  }
  tunerCtx = null;
  // The microphone is shared with recording a take. Letting go of it while
  // one is running would end the take, which is somebody's lesson.
  if (!takeRunning()) coolMic();
  showTuner();
}

function onTunerFrame() {
  if (!tunerFrom || !tunerBuf) return;
  tunerFrom.getFloatTimeDomainData(tunerBuf);
  tunerReadings++;
  const got = pitchFrom(tunerBuf, tunerCtx.sampleRate);
  if (got) {
    // Spelled the way the chart in front of you spells it: a guitarist
    // reading a chart in Eb wants Bb, not A#, and the app already worked the
    // key out from the chords printed on the page.
    tunerLast = noteFrom(got.hz, { flats: spelling(keyChord, transposeBy) });
    tunerSeenAt = performance.now();
  } else if (performance.now() - tunerSeenAt > TUNER_HOLD_MS) {
    tunerLast = null;
  }
  showTuner();
}

function showTuner() {
  if (el.tunerBtn) el.tunerBtn.textContent = tunerOn() ? "Stop listening" : "Listen";
  if (!el.tunerBox) return;
  el.tunerBox.hidden = !tunerOn();
  if (!tunerOn()) return;

  const note = tunerLast;
  const right = Boolean(note) && Math.abs(note.cents) <= IN_TUNE_CENTS;
  el.tunerBox.classList.toggle("is-intune", right);
  if (el.tunerNote) el.tunerNote.textContent = note ? `${note.name}${note.octave}` : "—";
  if (el.tunerCents) {
    el.tunerCents.textContent = note
      ? `${note.cents > 0 ? "+" : ""}${note.cents} cents  ·  ${note.hz.toFixed(1)} Hz`
      : "";
  }
  if (el.tunerNeedle) {
    // Half a semitone each way, which is as far as a note can be off before
    // it is a different note and the name has already moved.
    const at = note ? Math.max(-50, Math.min(50, note.cents)) : 0;
    el.tunerNeedle.style.left = `${50 + at}%`;
  }
}

on("tunerBtn", "click", () => {
  if (tunerOn()) {
    stopTuner();
    return;
  }
  startTuner().catch((err) => {
    stopTuner();
    setProgress(`Could not listen — ${err.message}`, "problem");
  });
});

on("tapTempo", "click", () => {
  const got = metronome.tap();
  if (got !== null && state.scoreId) remember(BPM_OF(state.scoreId), String(got));
});

on("penBtn", "click", () => setInkTool("pen"));
on("hiliteBtn", "click", () => setInkTool("hilite"));
on("eraseBtn", "click", () => setInkTool("erase"));
on("undoInkBtn", "click", undoInk);
on("clearInkBtn", "click", clearInkPage);

for (const b of document.querySelectorAll(".ink-swatch")) {
  // The swatch is its own colour, so the button cannot disagree with what it
  // paints. A highlighter's swatch wears the colour it leaves on paper rather
  // than the saturated one it is mixed from — otherwise the pink one looks
  // like a marker pen and surprises you once.
  b.style.color = b.dataset.hi ? onPaper(b.dataset.hi, HILITE_ALPHA) : b.dataset.ink;
  b.addEventListener("click", () => {
    // Picking a colour means you want to draw with it, not rub out in it.
    if (b.dataset.hi) {
      hiliteColour = b.dataset.hi;
      setInkTool("hilite");
      return;
    }
    inkColour = b.dataset.ink;
    setInkTool("pen");
  });
}

if (el.inkCanvas) {
  el.inkCanvas.addEventListener("pointerdown", inkDown);
  el.inkCanvas.addEventListener("pointermove", inkMove);
  el.inkCanvas.addEventListener("pointerup", inkUp);
  el.inkCanvas.addEventListener("pointercancel", inkUp);
  // A stroke that leaves the page is finished, not abandoned half-saved.
  el.inkCanvas.addEventListener("pointerleave", inkUp);
}

// Rasters are sized to the viewport, so a resize invalidates every one of them.
let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    pageCache.clear();
    showPage(state.page);
  }, 150);
});

/**
 * Look for a new release, quietly, a little after the app has opened.
 *
 * The shell is served from one cached snapshot so that a launch is never half
 * of one version and half of another. The price of that is that a new release
 * only arrives when a new worker installs — and left to itself the browser
 * did not install one: four relaunches in a row still ran the old app, which
 * is worse than the mixed versions it replaced, because most people will
 * never press Check for update.
 *
 * So the app asks. The check is a few kilobytes — the worker script, nothing
 * else — and only when it has actually changed is the whole shell refetched.
 * The page already running is left alone; reloading underneath somebody in
 * the middle of a piece would be its own kind of failure. The launch after
 * this one is the new version.
 */
// Two update jobs at once is one too many: the quiet check can take the job
// the button is waiting on, and the button then reloads having waited for
// nothing. Whoever asked out loud wins.
let updating = false;

/**
 * What the last check found, for the report in Setup.
 *
 * Pressed twice and reported twice as not working, with the fixes in between
 * each aimed at a thing the button might have been doing wrong. The button
 * never said what it found, so there was nothing to go on but a guess — and
 * two releases went on two guesses. This is the line that ends that.
 */
let lastCheck = "";

/**
 * What the server's worker calls its cache, and what the running one calls
 * its own. Those two names are the whole of "is there a new version".
 */
async function whichCaches() {
  let theirs = null;
  let theirBuild = null;
  // Past the browser's HTTP cache, or this reads a ten-minute-old script and
  // concludes there is nothing new. That one fetch is also what makes
  // `update()` see the change.
  try {
    const live = await fetch("./sw.js", { cache: "reload" });
    if (live.ok) {
      const text = await live.text();
      theirs = /const CACHE = "([^"]*)"/.exec(text)?.[1] ?? null;
      // Published since the release that put BUILD in sw.js; null before it,
      // and then the name is all there is to go on.
      theirBuild = /const BUILD = "([^"]*)"/.exec(text)?.[1] ?? null;
    }
  } catch (err) {
    theirs = null;
  }

  const ours = await new Promise((resolve) => {
    if (!navigator.serviceWorker?.controller) return resolve(null);
    const heard = (e) => {
      if (typeof e.data !== "string" || !e.data.startsWith("cache:")) return;
      navigator.serviceWorker.removeEventListener("message", heard);
      resolve(e.data.slice(6));
    };
    navigator.serviceWorker.addEventListener("message", heard);
    navigator.serviceWorker.controller.postMessage("which-cache");
    // An older worker has no answer to this, and waiting four seconds for a
    // silence is four seconds of the check not happening.
    setTimeout(() => resolve(null), 1500);
  });

  /**
   * The name is not the release.
   *
   * This compared cache names and nothing else, so a cache called
   * autopage-v199 holding v190's files agreed with the server for ever and
   * the button said "Already the newest" every time it was pressed. What the
   * page is *running* is the BUILD it was loaded with, and that is the thing
   * worth comparing: it is the answer to the question actually being asked.
   *
   * `poisoned` is the case the names agree and the releases do not. There
   * `update()` has nothing to do — the script on the server is the one
   * already installed — so it needs the repair rather than an update.
   *
   * A worker old enough not to answer is itself a reason to update: that is
   * the version whose Check for update refilled its own cache and left
   * itself in charge, so it will never be replaced unless something asks.
   */
  const named = Boolean(ours && theirs && ours === theirs);
  const poisoned = Boolean(named && theirBuild && theirBuild !== BUILD);
  return {
    theirs,
    ours,
    theirBuild,
    poisoned,
    same: named && !poisoned,
  };
}

/**
 * Fill this release's cache again, over the top of whatever is in it.
 *
 * For the one state no update can reach: the worker is the release it says
 * it is, and its cache holds an older one. Nothing is deleted first — every
 * shell entry is overwritten, so there is never a moment with no cache to
 * fall back on, and the worker refuses to store a fill that is not the
 * release it belongs to.
 */
async function repairCache(ms = 90000) {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return false;
  const done = new Promise((resolve) => {
    const heard = (e) => {
      if (typeof e.data !== "string") return;
      if (e.data.startsWith("filling:")) {
        if (el.reloadBtn) el.reloadBtn.textContent = `Repairing… ${e.data.slice(8)}`;
        return;
      }
      if (!e.data.startsWith("refilled:")) return;
      navigator.serviceWorker.removeEventListener("message", heard);
      resolve(e.data.slice(9) === "ok");
    };
    navigator.serviceWorker.addEventListener("message", heard);
    setTimeout(() => resolve(false), ms);
  });
  worker.postMessage("refill");
  return done;
}

async function lookForNewVersion() {
  if (updating) return;
  if (!navigator.onLine || !navigator.serviceWorker?.controller) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;

    const { theirs, ours, same } = await whichCaches();
    if (same) return;
    console.info(`looking for a new version: ${ours ?? "worker did not say"} -> ${theirs ?? "?"}`);
    await reg.update();
  } catch (err) {
    // A check that fails is a check that did not happen. Nothing is broken by
    // it and the button is still there.
    console.warn("could not look for a new version:", err.message);
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    // updateViaCache "none" so the worker script is never answered out of the
    // browser's HTTP cache. GitHub Pages sends ten minutes, and the default
    // let an update check read a ten-minute-old sw.js, find it unchanged, and
    // report that there was nothing new — which is what made Check for update
    // sit on an old version and say it had checked.
    //
    // Calling register() again with a different value updates the existing
    // registration, so devices already carrying the old setting are fixed by
    // loading the app once.
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {});
    // Well after the score, the camera and the model have had the network.
    setTimeout(() => lookForNewVersion(), 8000);
  });
}

metronome.onTempo(showTempo);
showTempo();
countVisit();
renderRecent();
// Before the first score is drawn, so a page never flashes pins that the
// player has turned off.
loadPins();
showPeople();
loadCalibration();
loadHold();
showCalibrationState();
showMenu(null); // nothing but the score, until someone asks for more
render();
// Before the first list is drawn, so a device with folders does not show
// everybody's scores for a frame and then the right ones.
folderNow = remembered(FOLDER_NOW) ?? "";
loadFolders().then(() => {
  showFolders();
  return renderRecent();
}).catch(() => {});

restoreLastScore().then(async (restored) => {
  // Whatever happened above, there is a gear. See showChrome.
  if (!restored) showChrome(false);
  // The camera — and the 13MB behind it — waits for a reason to exist. A score
  // being open is one. Being installed to the home screen is another: nobody
  // installs an app to look at it once, and it is exactly the case where the
  // next launch may have no network. Already having the model is the third,
  // since then it costs nothing.
  if (restored || isStandalone() || (await modelCached())) beginWatching();
  showOfflineState();

  showInstallHint();
  if (!restored && !("wakeLock" in navigator)) {
    showError(
      "This browser cannot keep the screen awake, so it will dim while you " +
        "play. Turn off Auto-Lock in Settings → Display & Brightness."
    );
  }

  // Last, and with the score already open: anything shared into Volti from
  // another app. A PDF replaces what was restored, which is what sharing a
  // PDF means; markings land on the score they were addressed to.
  await takeSharedLink();
  await takeShared();
});
/**
 * Say so, when the page and the script disagree.
 *
 * Carrying on silently with a button missing is better than dying, but it is
 * not good: the thing somebody is reaching for is simply not there, and
 * nothing explains why. One reload fixes it, so say that.
 */
if (missingEls.length) {
  console.warn("this page is older than the app.js beside it; missing:", missingEls.join(", "));
  showError("This page is out of date — reload to finish updating.");
}

loadThumbs();

// The reload boundary, which is the thing a log of timestamps cannot be read
// without. Check for update reloads the page, so "it still does not work
// after an update" is a question about what happened on which side of this
// line — and without it the lines above and below look like one story.
noteStart(`— app started (${navigator.onLine ? "online" : "offline"}) —`);

window.__autopageReady = true;

// Exposed for the headless test harness in tools/.

/* ======================================================================== *
 *  Photographing a paper score
 *
 *  Most of the music a worship team actually plays exists on paper and
 *  nowhere else: a photocopy in a folder, a book on the stand. Telling
 *  somebody to go and get it scanned first is telling them not to use this
 *  app, and the camera that is about to turn their pages is already pointed
 *  at the right thing.
 *
 *  The arithmetic lives in `photo-page.js`, where it can be checked without a
 *  browser. What is here is the part that cannot be: a photograph, four
 *  handles on it, and a thumb.
 *
 *  The one rule this screen is built around is that the corner-finding never
 *  gets the last word. It is right most of the time and wrong in ways that
 *  cannot be predicted from the inside — a white tablecloth, a page edge lost
 *  in its own shadow — so what it produces is where the handles start, and it
 *  says which of the two it did. A guess shown silently as a fact is how
 *  somebody ends up with a PDF of their kitchen table on a Sunday morning.
 * ======================================================================== */

/** The long edge a photograph is worked at. Big enough to sample a 2000-pixel
 *  page from without softening it, small enough that a 12-megapixel picture
 *  does not arrive as eighty megabytes of pixels on a tablet. */
const SCAN_WORK = 2600;

/** Line art on flat white: generous, because JPEG rings around a stave and a
 *  ringing stave is what a fifth ledger line disappears into. The flat paper
 *  either side costs almost nothing, so the quality is spent where it shows. */
const SCAN_QUALITY = 0.88;

/**
 * The long edge under which a straightened page is too coarse to read the
 * music off, as against merely turning it.
 *
 * A page of music is around a hundred stave spaces tall, and ten picture
 * pixels to a stave space is where the reading stops: it is the same ten
 * the transposer already uses to decide whether a photograph's own ink is
 * worth carrying, and below it a stem is not wide enough to measure and a
 * stave line is not thin enough to tell from one. A hundred spaces at ten
 * pixels is a thousand, so a page whose long edge comes out under about
 * that cannot be transposed however well it was photographed.
 *
 * This is worth saying out loud because the usual cause is not the camera.
 * A photograph sent through a chat app arrives a few hundred pixels across,
 * and a page made from it looks perfectly good on screen — the notes are
 * clear to a person and far too coarse to a reader. The hymn that sent us
 * looking came out 500 by 409: six pixels to a stave space, with its stave
 * lines two of those six.
 */
const SCAN_COARSE = 1100;

/** Rows straightened between one repaint and the next. */
const SCAN_BAND = 64;

/** As many pages as this will hold at once. A hymn is two; a whole anthem is
 *  twelve. Forty is past any sitting somebody will actually do in one go, and
 *  it is the point where the kept pages stop fitting in memory comfortably. */
const SCAN_MAX = 40;

/** How far from a handle a thumb may land and still be holding it, in CSS
 *  pixels. A fingertip is about 40 across and covers what it is aiming at. */
const SCAN_GRAB = 34;

let scanQueue = [];     // photographs picked and not yet dealt with
let scanShot = null;    // the one on screen: { data, width, height, pad }
let scanCorners = null; // its four corners, in 0..1 of the photograph
let scanKept = [];      // pages made so far: { bytes, width, height, thumb }
let scanGrabbed = -1;
let scanBusy = false;
let scanAsked = false;

/** Hand the screen back for one frame, so a long straightening can say how
 *  far along it is instead of looking like a crash. */
const paintGap = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));

function setScanHint(text) {
  if (el.scanHint) el.scanHint.textContent = text;
}

function scanSetBusy(busy) {
  for (const id of ["scanKeep", "scanSkip", "scanMake", "scanMusic", "scanInput", "scanClose"]) {
    if (el[id]) el[id].disabled = busy;
  }
  if (el.scanAddWrap) el.scanAddWrap.style.opacity = busy ? "0.5" : "";
}

/**
 * Which half of the card is in use.
 *
 * There are only two states — a photograph being squared up, or the pages so
 * far — and everything that differs between them is here rather than spread
 * through the handlers, because a stray `hidden` is how a card ends up with
 * both "Use this page" and "Make the PDF" on it at once.
 */
function showScan() {
  const onShot = !!scanShot;
  if (el.scanStage) el.scanStage.hidden = !onShot;
  if (el.scanSkip) el.scanSkip.hidden = !onShot;
  if (el.scanKeep) el.scanKeep.hidden = !onShot;
  if (el.scanMake) el.scanMake.hidden = onShot || !scanKept.length;
  if (el.scanMusic) el.scanMusic.hidden = onShot || !scanKept.length;
  if (el.scanNameRow) el.scanNameRow.hidden = onShot || !scanKept.length;
  if (el.scanAddLabel) {
    el.scanAddLabel.textContent = onShot || scanKept.length ? "Add another" : "Add a photo";
  }
  if (el.scanClose && scanAsked) {
    scanAsked = false;
    el.scanClose.textContent = "Cancel";
  }
  showScanPages();
}

function showScanPages() {
  const box = el.scanPages;
  if (!box) return;
  box.replaceChildren();
  box.hidden = !scanKept.length;
  scanKept.forEach((page, i) => {
    const chip = document.createElement("div");
    chip.className = "scan-chip";
    chip.appendChild(page.thumb);

    const num = document.createElement("span");
    num.className = "scan-num";
    num.textContent = String(i + 1);
    chip.appendChild(num);

    const drop = document.createElement("button");
    drop.type = "button";
    drop.className = "scan-drop";
    drop.textContent = "×";
    drop.setAttribute("aria-label", `Remove page ${i + 1}`);
    drop.addEventListener("click", () => {
      if (scanBusy) return;
      scanKept.splice(i, 1);
      showScan();
      if (!scanShot) sayScanReady();
    });
    chip.appendChild(drop);
    box.appendChild(chip);
  });
}

function sayScanReady() {
  showScan();
  if (el.scanWhat) {
    el.scanWhat.textContent = scanKept.length
      ? `${scanKept.length} page${scanKept.length === 1 ? "" : "s"} ready`
      : "Photograph a paper score";
  }
  const small = scanKept.filter((k) => k.coarse);
  setScanHint(small.length
    ? `${small.length === scanKept.length && scanKept.length === 1
      ? `That page came out ${small[0].width} by ${small[0].height}`
      : `${small.length} of those pages came out under ${SCAN_COARSE} across`},`
      + " which will turn and read but is too coarse to transpose."
      + " Fill the frame with the page, and start from the photograph itself"
      + " — one sent through a chat app arrives shrunk."
    : scanKept.length
      ? "Add another photograph, or make the PDF."
      : "One photograph per page. Lay it flat and keep all four corners in frame.");
}

function sayScanFound(found) {
  const left = scanQueue.length;
  const more = left ? ` ${left} more to go.` : "";
  if (el.scanWhat) {
    el.scanWhat.textContent = found.sure
      ? "Found the page — check the corners"
      : "Drag the corners onto the page";
  }
  setScanHint(found.sure
    ? `Drag any corner that is off.${more}`
    : `The page could not be made out: ${found.why}. Put a handle on each corner of the paper.${more}`);
}

/**
 * @param pick  Ask the system for photographs on the way in. False when the
 *              caller already has them — `loadFiles` does, because the
 *              photographs are why it is calling.
 */
function openScan({ pick = true } = {}) {
  if (!el.scanCard) return;
  // The system camera and a live MediaStream do not reliably coexist, and the
  // gesture camera is the one thing on this screen nobody asked to turn off.
  // Hand it back; `letGoOfCamera` re-arms it by itself.
  letGoOfCamera("photographing a score");
  scanQueue = [];
  scanShot = null;
  scanCorners = null;
  scanKept = [];
  scanGrabbed = -1;
  scanAsked = false;
  if (el.scanName) el.scanName.value = "";
  if (el.scanClose) el.scanClose.textContent = "Cancel";
  el.scanCard.hidden = false;
  scanSetBusy(false);
  sayScanReady();
  // Straight to the picker. This runs inside the tap that opened the card, so
  // iPadOS still counts it as the gesture that asked for the camera; a card
  // that opens and then waits to be told to open a picker is one tap of
  // nothing. If it is refused, "Add a photo" is sitting right there.
  if (pick) el.scanInput?.click();
}

function closeScan() {
  if (!el.scanCard) return;
  el.scanCard.hidden = true;
  scanQueue = [];
  scanShot = null;
  scanCorners = null;
  scanKept = [];
  scanGrabbed = -1;
  scanAsked = false;
  if (el.scanClose) el.scanClose.textContent = "Cancel";
  setScanHint("");
}

/**
 * A picked file as pixels, at a size worth working at.
 *
 * Through an `<img>` rather than `createImageBitmap`, because a photograph
 * off an iPad is stored landscape with an EXIF tag saying which way up it
 * really is. An image element is required to honour that tag and report the
 * turned size; `createImageBitmap` is not, and every page would arrive on its
 * side with nothing anywhere saying why.
 */
async function scanRead(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, bad) => {
      img.onload = ok;
      img.onerror = () => bad(new Error("this device cannot read that picture"));
      img.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!(w > 0 && h > 0)) throw new Error("the picture is empty");

    const scale = Math.min(1, SCAN_WORK / Math.max(w, h));
    const dw = Math.max(1, Math.round(w * scale));
    const dh = Math.max(1, Math.round(h * scale));
    const pad = document.createElement("canvas");
    pad.width = dw;
    pad.height = dh;
    const ctx = pad.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, dw, dh);
    return { data: ctx.getImageData(0, 0, dw, dh).data, width: dw, height: dh, pad };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function scanPick(files) {
  const pics = [...(files ?? [])].filter(
    (f) => /^image\//.test(f.type || "") || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name)
  );
  if (!pics.length) {
    setScanHint("Those were not photographs.");
    return;
  }
  for (const f of pics) scanQueue.push(f);
  if (scanShot) {
    showScan();
    setScanHint(`${scanQueue.length} more waiting. Finish this one first.`);
    return;
  }
  setScanHint(pics.length > 1 ? `Reading ${pics.length} photographs…` : "Reading the photograph…");
  await paintGap();
  await scanNext();
}

async function scanNext() {
  scanGrabbed = -1;
  const file = scanQueue.shift();
  if (!file) {
    scanShot = null;
    scanCorners = null;
    sayScanReady();
    return;
  }
  try {
    scanShot = await scanRead(file);
  } catch (err) {
    scanShot = null;
    setScanHint(`Could not read ${file.name} — ${err.message}`);
    if (scanQueue.length) return scanNext();
    sayScanReady();
    return;
  }
  const found = findPage(scanShot.data, scanShot.width, scanShot.height);
  scanCorners = found.corners.map((c) => ({ x: c.x, y: c.y }));
  showScan();
  sayScanFound(found);
  drawScan();
}

/** Size the canvas to the photograph inside whatever room the stage has. */
function scanFit() {
  const stage = el.scanStage, pad = el.scanCanvas;
  if (!stage || !pad || !scanShot) return null;
  const box = stage.getBoundingClientRect();
  const room = Math.min(
    (box.width - 8) / scanShot.width,
    (box.height - 8) / scanShot.height
  );
  if (!(room > 0)) return null;
  const w = Math.max(1, Math.round(scanShot.width * room));
  const h = Math.max(1, Math.round(scanShot.height * room));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  pad.style.width = `${w}px`;
  pad.style.height = `${h}px`;
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (pad.width !== pw || pad.height !== ph) {
    pad.width = pw;
    pad.height = ph;
  }
  return { w, h, dpr };
}

function drawScan() {
  const fit = scanFit();
  if (!fit || !scanShot || !scanCorners) return;
  const pad = el.scanCanvas;
  const ctx = pad.getContext("2d");
  const W = pad.width, H = pad.height;

  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(scanShot.pad, 0, 0, W, H);

  const pts = scanCorners.map((c) => ({ x: c.x * W, y: c.y * H }));

  // Everything outside the page, dimmed. This is what makes a corner in the
  // wrong place obvious at a glance instead of on inspection — the outline
  // alone reads as decoration over a busy photograph.
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 3; i >= 1; i--) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = "rgba(6, 7, 10, 0.58)";
  ctx.fill("evenodd");

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.lineWidth = Math.max(2, 2 * fit.dpr);
  ctx.strokeStyle = "#6b93ff";
  ctx.stroke();

  const r = 11 * fit.dpr;
  for (let i = 0; i < 4; i++) {
    const p = pts[i];
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = i === scanGrabbed ? "#6b93ff" : "rgba(15, 17, 21, 0.72)";
    ctx.fill();
    ctx.lineWidth = Math.max(2, 2 * fit.dpr);
    ctx.strokeStyle = "#fff";
    ctx.stroke();

    // A crosshair reaching out past the handle, because a thumb covers the
    // handle it is holding and the point being placed has to stay visible
    // beside the thumb rather than under it.
    ctx.beginPath();
    ctx.moveTo(p.x - r * 2.1, p.y); ctx.lineTo(p.x - r * 0.45, p.y);
    ctx.moveTo(p.x + r * 0.45, p.y); ctx.lineTo(p.x + r * 2.1, p.y);
    ctx.moveTo(p.x, p.y - r * 2.1); ctx.lineTo(p.x, p.y - r * 0.45);
    ctx.moveTo(p.x, p.y + r * 0.45); ctx.lineTo(p.x, p.y + r * 2.1);
    ctx.lineWidth = Math.max(1, fit.dpr);
    ctx.stroke();
  }
}

function scanPointAt(e) {
  const box = el.scanCanvas?.getBoundingClientRect();
  if (!box || !(box.width > 0 && box.height > 0)) return null;
  return {
    x: (e.clientX - box.left) / box.width,
    y: (e.clientY - box.top) / box.height,
    w: box.width,
    h: box.height,
  };
}

/**
 * Straighten the quadrilateral on screen and keep it as a page.
 */
async function scanKeepPage() {
  if (!scanShot || !scanCorners || scanBusy) return;
  if (scanKept.length >= SCAN_MAX) {
    setScanHint(`That is ${SCAN_MAX} pages, which is as many as this takes in one go.`);
    return;
  }
  if (!convex(scanCorners)) {
    setScanHint("Those corners cross over each other — no page can be pulled out of that.");
    return;
  }
  const shape = pageShape(scanCorners, scanShot.width, scanShot.height);
  if (!shape) {
    setScanHint("Two of the corners are on top of each other, so there is no page between them.");
    return;
  }

  scanBusy = true;
  scanSetBusy(true);
  try {
    const m = pageMap(scanShot.width, scanShot.height, scanCorners, shape.width, shape.height);
    if (!m) throw new Error("those corners do not make a page");

    const pixels = new Uint8ClampedArray(shape.width * shape.height * 4);
    for (let y = 0; y < shape.height; y += SCAN_BAND) {
      const to = Math.min(shape.height, y + SCAN_BAND);
      warpBand(scanShot.data, scanShot.width, scanShot.height, m, shape.width, pixels, y, to);
      setScanHint(`Straightening… ${Math.round((to / shape.height) * 100)}%`);
      await paintGap();
    }
    setScanHint("Evening out the light…");
    await paintGap();
    const even = flatten(pixels, shape.width, shape.height);

    const page = document.createElement("canvas");
    page.width = even.width;
    page.height = even.height;
    page.getContext("2d").putImageData(new ImageData(even.data, even.width, even.height), 0, 0);

    const blob = await new Promise((ok) => page.toBlob(ok, "image/jpeg", SCAN_QUALITY));
    if (!blob) throw new Error("the page could not be encoded");

    scanKept.push({
      bytes: new Uint8Array(await blob.arrayBuffer()),
      width: even.width,
      height: even.height,
      coarse: Math.max(even.width, even.height) < SCAN_COARSE,
      thumb: scanThumb(page),
    });
    await scanNext();
  } catch (err) {
    setScanHint(`That page did not come out — ${err.message}`);
  } finally {
    scanBusy = false;
    scanSetBusy(false);
  }
}

function scanThumb(page) {
  const thumb = document.createElement("canvas");
  const scale = Math.min(1, 140 / Math.max(page.width, page.height));
  thumb.width = Math.max(1, Math.round(page.width * scale));
  thumb.height = Math.max(1, Math.round(page.height * scale));
  thumb.getContext("2d").drawImage(page, 0, 0, thumb.width, thumb.height);
  return thumb;
}

/**
 * Bind the pages into a PDF and open it as a score.
 *
 * It goes in through the same door as a file somebody picked, so from here on
 * nothing in the app knows or cares that these pages were ever photographs.
 */
async function scanMakePdf(alsoMusic = false) {
  if (scanBusy || !scanKept.length) return;
  // Held on to before the panel is cleared, because the reading wants the
  // pixels and the panel is about to let go of them.
  const shots = alsoMusic ? scanKept.slice() : null;
  scanBusy = true;
  scanSetBusy(true);
  let out = null;
  let name = "";
  try {
    setScanHint("Making the PDF…");
    await paintGap();
    const { PDFDocument } = await import("./vendor/pdf-lib.js");
    const doc = await PDFDocument.create();
    for (const page of scanKept) {
      const image = await doc.embedJpg(page.bytes);
      const box = pagePoints(image.width, image.height);
      doc.addPage([box.width, box.height]).drawImage(image, {
        x: 0, y: 0, width: box.width, height: box.height,
      });
    }
    const saved = await doc.save();
    out = saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength);
    const given = (el.scanName?.value || "").trim();
    name = `${given || `Photographed ${todayName()}`}.pdf`;
  } catch (err) {
    setScanHint(`The PDF did not come out — ${err.message}`);
    scanBusy = false;
    scanSetBusy(false);
    return;
  }

  // The card goes before the score arrives, because the score arriving is the
  // answer and it should not open behind this.
  closeScan();
  scanBusy = false;
  scanSetBusy(false);
  showError("");
  try {
    await adoptSet([{ name, bytes: async () => out }], todayName());
  } catch (err) {
    showError(`The pages were made but would not open — ${err.message}`);
    return;
  }
  // And straight on into the reading, off the photographs rather than out
  // of the PDF that was just made of them.
  if (shots) await readWholeScore(shots.length, (tell) => readPhotographs(shots, tell));
}

on("scanInput", "click", aboutToPick);
on("scanInput", "change", (e) => {
  donePicking();
  // Copied out of the input before it is cleared, not after. `files` is a
  // live FileList: clearing the value empties the very list still being held,
  // so the photograph just chosen arrives as no photograph at all and the
  // card says "those were not photographs" about the thing it was handed.
  // The clearing itself has to stay — without it, photographing the same
  // page twice in a row fires no second change event.
  const files = [...(e.target.files || [])];
  e.target.value = "";
  scanPick(files);
});
on("scanSkip", "click", () => { if (!scanBusy) scanNext(); });
on("scanKeep", "click", scanKeepPage);
on("scanMake", "click", () => scanMakePdf(false));
on("scanMusic", "click", () => scanMakePdf(true));
on("scanClose", "click", () => {
  if (scanBusy) return;
  // Six photographed pages are twenty minutes of somebody's evening, and
  // Cancel sits next to them. It asks once.
  if (scanKept.length && !scanAsked) {
    scanAsked = true;
    el.scanClose.textContent = "Really cancel?";
    setScanHint(`${scanKept.length} page${scanKept.length === 1 ? "" : "s"} would be thrown away.`);
    return;
  }
  closeScan();
});

on("scanCanvas", "pointerdown", (e) => {
  if (!scanCorners || !scanShot || scanBusy) return;
  const at = scanPointAt(e);
  if (!at) return;
  let pick = -1, best = SCAN_GRAB;
  for (let i = 0; i < 4; i++) {
    const away = Math.hypot((scanCorners[i].x - at.x) * at.w, (scanCorners[i].y - at.y) * at.h);
    if (away < best) { best = away; pick = i; }
  }
  if (pick < 0) return;
  scanGrabbed = pick;
  el.scanCanvas.setPointerCapture?.(e.pointerId);
  e.preventDefault();
  drawScan();
});

on("scanCanvas", "pointermove", (e) => {
  if (scanGrabbed < 0 || !scanCorners) return;
  const at = scanPointAt(e);
  if (!at) return;
  scanCorners[scanGrabbed] = {
    x: Math.min(1, Math.max(0, at.x)),
    y: Math.min(1, Math.max(0, at.y)),
  };
  e.preventDefault();
  drawScan();
});

for (const type of ["pointerup", "pointercancel"]) {
  on("scanCanvas", type, () => {
    if (scanGrabbed < 0) return;
    scanGrabbed = -1;
    drawScan();
  });
}

window.addEventListener("resize", () => {
  if (el.scanCard && !el.scanCard.hidden && scanShot) drawScan();
});


/* ======================================================================== *
 *  What this score is called
 *
 *  Searching YouTube for a score searched for its file name, and a file name
 *  is whatever the person who sent it happened to type:
 *
 *      Find "01_BTMV_Gmaj_FINAL(2)" on YouTube
 *
 *  which finds nothing, ever, and reads to the person holding the iPad as
 *  YouTube having nothing rather than as the app having asked the wrong
 *  question. What finds a recording is the name the engraver printed at the
 *  top of the first page.
 *
 *  The reading is in `score-title.js`, checked without a browser. What is
 *  here is the asking — once per score, off the text layer this app is
 *  already fetching for chord symbols — and the box, which exists because the
 *  right words are sometimes neither what the page says nor what the file is
 *  called, and only the person holding the score knows which.
 * ======================================================================== */

const SEARCH_OF = (id) => `autopage-search:${id}`;

/** What the last score read came back with. Keyed by score so that a reading
 *  that lands after somebody has moved on is dropped rather than shown. */
let titleSeen = { id: null, printed: null, credits: [], meta: null, why: "", others: [] };

/**
 * Ask the PDF what it calls itself.
 *
 * Both sources, because they fail in different ways: the printed title is
 * missing from anything scanned or photographed, and the one in the file's
 * details is as often the name of a Word document as the name of a piece.
 */
async function readTitle(doc, id) {
  const before = defaultSearch().words;
  let printed = null, credits = [], meta = null, why = "", others = [];

  try {
    const page = await doc.getPage(1);
    // The unrotated box. `getTextContent` hands over coordinates in the page's
    // own space with no viewport applied, so a viewport's height — which is
    // swapped on a rotated page — would put the top of the page in the wrong
    // place and the title outside the band.
    const box = page.view ?? [0, 0, 0, 0];
    const got = titleFrom(await page.getTextContent(), (box[3] ?? 0) - (box[1] ?? 0));
    printed = got.title;
    credits = got.credits;
    why = got.why;
    others = got.others ?? [];
  } catch (err) {
    why = `the first page could not be read — ${err.message}`;
  }

  try {
    meta = fromMetadata((await doc.getMetadata())?.info);
  } catch (err) {
    // A PDF with no details is not a problem, it is most of them.
  }

  // Six songs open in a row and this is the fourth one's answer arriving.
  if (state.scoreId !== id) return;
  titleSeen = { id, printed, credits, meta, why, others };

  // If the panel is already up it is showing the file name, because that is
  // all there was a moment ago. Refreshed only while it still shows that —
  // never over something somebody has typed.
  if (el.findWrap && !el.findWrap.hidden && el.findWords &&
      el.findWords.value.trim() === before) {
    showFind();
  }
}

/**
 * For anything going into the report, which is built as HTML.
 *
 * This was a `const` inside `renderDiag`, so the first function written beside
 * it that reached for `escape` got the deprecated global instead — the one
 * that percent-encodes — and the report came out reading
 * `%22Menuet%20in%20G%22`. At module scope it shadows that global, so there is
 * nothing left to reach by mistake.
 *
 * A declaration rather than a `const`, because the report is drawn once while
 * this module is still being evaluated — and a `const` down here is in its own
 * dead zone at that moment, which takes the whole app down with it.
 */
function escape(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}

/**
 * What the first page handed over, in the report.
 *
 * "meoh" was reported as the title of a Korean score, and from the outside
 * there was no telling whether the app had misread a page it could see or
 * whether that really is what the page said. A scanned page whose font has no
 * character map hands over exactly that sort of thing, and this is the line
 * that says which it was.
 */
function titleReport() {
  if (!state.scoreId || titleSeen.id !== state.scoreId) return "";
  const from = searchSources();
  const lines = (from.others ?? [])
    .map((l) => `${JSON.stringify(l.text)} ${l.size}pt`)
    .join("   ");
  return `title read: ${from.printed ? JSON.stringify(from.printed) : titleSeen.why || "nothing"}` +
    `${lines ? `\n  top of page 1: ${escape(lines)}` : ""}` +
    `${from.credits.length ? `\n  names read: ${escape(JSON.stringify(creditNames(from.credits)))}` : ""}` +
    `${from.meta ? `\n  file details: ${escape(JSON.stringify(from.meta))}` : ""}`;
}

/** Every name this score goes by, from this score. */
function searchSources() {
  const mine = titleSeen.id && titleSeen.id === state.scoreId;
  return {
    printed: mine ? titleSeen.printed : null,
    credits: mine ? titleSeen.credits : [],
    meta: mine ? titleSeen.meta : null,
    others: mine ? titleSeen.others ?? [] : [],
    file: fromFileName(state.name),
  };
}

function defaultSearch() {
  const from = searchSources();
  return pickSearch({
    printed: from.printed,
    names: creditNames(from.credits),
    meta: from.meta,
    file: from.file,
  });
}

/**
 * Keep an answer only when it is not the one that would have been chosen
 * anyway.
 *
 * Stored unconditionally, today's guess outlives tomorrow's better reading of
 * the page: the title arrives from the text layer, gets written down as
 * though a person had chosen it, and the box never improves again.
 */
/**
 * The search box is one element in two places.
 *
 * It belongs in Setup -> Score: a search is about the score, not about a spot
 * on it, and it has to be reachable without making a pin first. But the moment
 * somebody is looking at an empty "Paste the link to the recording" is exactly
 * the moment they want to go and find one, and when it was moved out of the
 * pin card the report was that the link had stopped appearing at all — which
 * is fair, because for the person pasting a link it had.
 *
 * So it is moved rather than copied. Two boxes would mean two ids, two sets of
 * handlers and two values that have to be kept the same; one box that walks
 * over to the card and walks back has none of that.
 *
 * Home is read on the first move rather than written down at module scope: a
 * `const` up here is in its dead zone for every line above it, and that has
 * already taken this app down once. Nothing moves the box before the first
 * call, so the first call still sees where it started.
 */
let findHome = null;

function findGoesIn(slot) {
  if (!el.findWrap) return;
  if (!findHome) {
    findHome = { parent: el.findWrap.parentNode, before: el.findWrap.nextSibling };
  }
  const want = slot ?? findHome.parent;
  if (!want || el.findWrap.parentNode === want) return;
  if (want === findHome.parent) want.insertBefore(el.findWrap, findHome.before);
  else want.appendChild(el.findWrap);
}

function keepSearch() {
  if (!state.scoreId) return;
  const words = (el.findWords?.value ?? "").trim();
  remember(SEARCH_OF(state.scoreId), words && words !== defaultSearch().words ? words : "");
}

/**
 * What has been said on this score, by day.
 *
 * Every entry on every pin, newest day first: "today 선생님 2 · yesterday
 * 지혜 1". It is the answer to the question a lesson starts with, and it is
 * a line rather than a screen because the iPad is being put down on a stand
 * while somebody takes their coat off.
 *
 * Undated entries — pins written before any of this was kept — are counted
 * but not dated, under one heading at the end, because inventing a day for
 * them would be the only wrong thing this line could say.
 */
function showScoreLog() {
  if (!el.scoreLog) return;
  const now = Date.now();
  const byDay = new Map();
  let before = 0;
  for (const cue of cues) {
    for (const e of logOf(cue)) {
      if (!e.at) { before += 1; continue; }
      const day = dates.dayStart(e.at);
      const got = byDay.get(day) ?? new Map();
      const by = (e.by ?? "").trim() || "unsigned";
      got.set(by, (got.get(by) ?? 0) + 1);
      byDay.set(day, got);
    }
  }

  const said = [...byDay.entries()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, 4)
    .map(([day, who]) => {
      const parts = [...who.entries()].map(([by, n]) => `${by} ${n}`);
      return `${dates.spellDay(day, now)} ${parts.join(", ")}`;
    });
  if (before) said.push(`${before} from before this was kept`);

  el.scoreLog.textContent = said.join(" · ");
  el.scoreLog.hidden = !said.length;
}

/**
 * @param blank  Open with an empty box.
 *
 * In Setup the box is about the score, so it opens with the score's name in
 * it: somebody who went looking for a recording of this piece has already
 * said which piece. In the pin card it is about this bar, and the thing
 * being searched for is usually not the title — so it opens empty and the
 * title is one of the two taps underneath, which search as soon as they are
 * pressed. A box that opens full is a box to clear before typing.
 */
/**
 * Whether the search is sitting in a pin card rather than in Setup.
 *
 * The only thing left that turns on: the YouTube key. In the card, finding a
 * recording without leaving is the whole point, because you are choosing a
 * moment of it; in Setup the key was a standing chore above the offers and
 * was asked to go.
 */
let findInCard = false;

function showFind(inCard = false) {
  if (el.findWrap) el.findWrap.hidden = !state.name;
  if (!el.findWords || !state.name) return;
  const stored = state.scoreId ? remembered(SEARCH_OF(state.scoreId)) : null;
  findInCard = inCard;
  // Always empty, everywhere. What used to be in here is the first offer
  // above it now, and putting the same words back in the box would restore
  // the thing this list replaced: one answer in two costumes, the second of
  // them asking to be read and edited first.
  el.findWords.value = "";
  showFindFrom();
  // Results belong to the search that fetched them, and the box has just
  // been refilled. Leaving them up means tapping yesterday's answer to
  // today's question.
  findHits = [];
  showHits();
  sayFind("");
  showKeyRow(false);
}

/**
 * The other names, each one tap away.
 *
 * Only the ones that differ from what is in the box, so that a score whose
 * file is already named after the piece shows nothing at all rather than the
 * same words three times over.
 */
/**
 * The other things this score could be searched for, and there are two.
 *
 * There were six. Every line at the top of the page became an offer — the
 * title, the title with the credit, and then one each for "Music by",
 * "George Frederic Handel," and "Words by", which are the same credit sawn
 * into pieces by the engraver's right margin. Six lines of mostly fragments,
 * under a box that already held the right answer.
 *
 * The box holds the title and whoever is named with it. What is worth
 * offering beside that is exactly two things, and they are the two ways it
 * can be wrong:
 *
 *   the title alone   — when the names narrow the search to nothing
 *   another name      — when the title was read as "meoh" and something
 *                       else on the page is the real one
 *   the file name     — when the page gave nothing worth having
 *
 * Two of those three, whichever apply. Anything equal to what is already in
 * the box is not an alternative to it.
 */
function showFindFrom() {
  const box = el.findFrom;
  if (!box) return;
  box.replaceChildren();

  const from = searchSources();

  const offers = [];
  // Deduped against each other: a page whose second line repeats its title
  // offered "Just the title: Menuet in G" twice over, one answer wearing two
  // labels. Not against the box any more — the box's own words are the first
  // offer now, so measuring the others against them would delete the one
  // that is most likely right.
  const add = (label, words) => {
    const said = String(words ?? "").trim();
    if (!said) return;
    if (offers.some(([, had]) => had.toLowerCase() === said.toLowerCase())) return;
    offers.push([label, said]);
  };

  // What the box used to hold, at the top and unlabelled, because it is the
  // recommendation rather than one of the alternatives. Everything below it
  // is a way of saying "no, a narrower one" or "no, a wider one".
  const stored = state.scoreId ? remembered(SEARCH_OF(state.scoreId)) : null;
  // Both, not one or the other: "Just the title" tapped once is remembered as
  // the answer for this score, and the search with the artist in it was then
  // never offered again.
  add(null, stored);
  // With no artist to add it is the title over again, which has its own label.
  const best = defaultSearch().words;
  if (!stored || best !== from.printed) add(null, best);
  add("Just the title", from.printed);
  add("The file name", from.file);

  // Why there is nothing from the page, when there is nothing from the page.
  // A photographed score has no text in it, and saying so is the difference
  // between a feature that did not work and one that cannot.
  const said = !from.printed && titleSeen.id === state.scoreId && titleSeen.why
    ? titleSeen.why
    : "";

  const useful = offers.slice(0, 3);

  // The box stays, at the bottom, under whatever there is to tap. It is the
  // last resort rather than the first thing asked, and that is a question of
  // order and emptiness rather than of whether it exists: a score whose title
  // did not come out right is exactly the one somebody needs to type for, and
  // hiding the box on the scores that scanned well would leave it missing
  // from most of them.
  if (el.findBox) el.findBox.hidden = false;
  if (el.ytKeyToggle) el.ytKeyToggle.hidden = !findInCard;

  if (!useful.length && !said) {
    box.hidden = true;
    return;
  }

  if (said) {
    const why = document.createElement("p");
    why.className = "field-hint";
    why.textContent = `${said}.`;
    box.appendChild(why);
  }
  useful.forEach(([label, words]) => {
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "linkish find-offer";
    pick.textContent = label ? `${label}: ${words}` : words;
    // Picking one searches for it. Choosing an alternative below and then
    // reaching back up to press Search is two taps for one decision, and the
    // decision was made by the tap that got here.
    pick.addEventListener("click", () => {
      el.findWords.value = words;
      keepSearch();
      // searchYouTube reads the box on its first line, so it has the words
      // before this empties it again. Leaving them in there would put the
      // tapped offer back into the box underneath itself, which is the one
      // thing this list was rearranged to stop.
      searchYouTube();
      el.findWords.value = "";
      showFindFrom();
    });
    box.appendChild(pick);
  });
  box.hidden = false;
}

/**
 * The player's own YouTube key, kept on this device.
 *
 * Their own, from their own Google account, because a key committed to a
 * static site is a key anybody can spend. Sent to googleapis.com and nowhere
 * else.
 */
function ytKey() {
  return (remembered(YT_KEY) ?? "").trim();
}

function showKeyRow(open) {
  if (!el.ytKeyRow || !el.ytKeyToggle) return;
  const has = Boolean(ytKey());
  el.ytKeyRow.hidden = !open;
  el.ytKeyToggle.textContent = open
    ? "Never mind"
    : has
      ? "Change the YouTube key"
      : "Search without leaving — add a YouTube key";
  if (el.ytKeyNote) {
    el.ytKeyNote.hidden = !open;
    if (open) {
      el.ytKeyNote.textContent =
        "A key from your own Google account, at console.cloud.google.com — " +
        "enable YouTube Data API v3 and make an API key. It stays on this " +
        "device and goes to Google and nobody else. Without one, searching " +
        "opens YouTube as before.";
    }
  }
  if (open && el.ytKey) {
    el.ytKey.value = ytKey();
    el.ytKey.focus();
  }
}

function showHits() {
  if (!el.findHits) return;
  el.findHits.replaceChildren();
  el.findHits.hidden = !findHits.length;
  for (const hit of findHits) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "find-hit";
    if (hit.thumb) {
      const img = document.createElement("img");
      img.src = hit.thumb;
      img.alt = "";
      img.loading = "lazy";
      row.appendChild(img);
    }
    const what = document.createElement("span");
    what.className = "find-hit-what";
    const title = document.createElement("span");
    title.className = "find-hit-title";
    title.textContent = hit.title;
    const who = document.createElement("span");
    who.className = "find-hit-who";
    who.textContent = hit.who;
    what.append(title, who);
    row.appendChild(what);
    row.addEventListener("click", () => useHit(hit));
    el.findHits.appendChild(row);
  }
}

function sayFind(said, bad = false) {
  if (!el.findSaid) return;
  el.findSaid.textContent = said;
  el.findSaid.hidden = !said;
  el.findSaid.classList.toggle("is-problem", bad);
}

/**
 * One of the results, chosen.
 *
 * Where it goes depends on where the box is standing. In the pin card it
 * fills the address, because a spot has already been chosen by opening the
 * card there. In Setup there is no spot yet, so it goes through the same
 * sheet a shared recording goes through — "tap where it belongs" — rather
 * than a second way of asking the same question.
 */
function useHit(hit) {
  const url = `https://www.youtube.com/watch?v=${hit.id}`;
  findHits = [];
  showHits();
  sayFind("");
  if (el.findWrap?.closest("#linkCard")) {
    takeLink(url);
    el.linkWhat.textContent = `Pinning ${hit.title}`;
    return;
  }
  shareWaiting = { url, second: null, where: null };
  showMenu(null);
  showAim();
}

async function searchYouTube() {
  const words = (el.findWords?.value ?? "").trim();
  if (!words) {
    el.findWords?.focus();
    return;
  }
  keepSearch();

  const key = ytKey();
  if (!key) {
    leaveFor(`https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`);
    return;
  }

  findHits = [];
  showHits();
  sayFind("Asking YouTube…");
  if (el.findGo) el.findGo.disabled = true;
  try {
    const where = new URL("https://www.googleapis.com/youtube/v3/search");
    where.searchParams.set("part", "snippet");
    where.searchParams.set("type", "video");
    where.searchParams.set("maxResults", "8");
    where.searchParams.set("q", words);
    where.searchParams.set("key", key);
    const res = await fetch(where, { cache: "no-store" });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      // Google's own words, which say whether the key is wrong, the API is
      // off, or the day's allowance is spent — three different things to do
      // about it, and no guess of mine is worth more than the message.
      const why = body?.error?.message ?? `${res.status}`;
      sayFind(`YouTube would not answer: ${why}`, true);
      return;
    }
    findHits = (body?.items ?? [])
      .filter((item) => item?.id?.videoId)
      .map((item) => ({
        id: item.id.videoId,
        title: item.snippet?.title ?? item.id.videoId,
        who: item.snippet?.channelTitle ?? "",
        thumb: item.snippet?.thumbnails?.medium?.url
          ?? item.snippet?.thumbnails?.default?.url ?? "",
      }));
    showHits();
    sayFind(findHits.length ? "" : "Nothing came back for that.");
  } catch (err) {
    // Offline, or the request never arrived. Going there by hand still works
    // when the network comes back, and saying so beats a spinner that stops.
    sayFind(`Could not reach YouTube — ${err.message}`, true);
  } finally {
    if (el.findGo) el.findGo.disabled = false;
  }
}

on("findGo", "click", searchYouTube);
on("ytKeyToggle", "click", () => showKeyRow(el.ytKeyRow?.hidden ?? true));
on("ytKeySave", "click", () => {
  const said = (el.ytKey?.value ?? "").trim();
  remember(YT_KEY, said);
  showKeyRow(false);
  sayFind(said ? "Searching will stay in here now." : "The key is gone; searching opens YouTube.");
});
on("findWords", "input", showFindFrom);
on("findWords", "change", keepSearch);
on("findWords", "keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  searchYouTube();
});


/* ======================================================================== *
 *  A note, read
 *
 *      메모에서 첫 작성이랑 작성후 보는거랑 ui가 다르게
 *      첫작성 이후에는 클릭하면 간단히 메모한것만 뜨면 좋겠음
 *
 *  Writing a note and reading one are different jobs, and they were the same
 *  screen. Tapping a pin to see "left hand too heavy" opened a card with three
 *  tabs, a text box, a drawing pad, a recorder and a URL field, and the four
 *  words somebody wanted were somewhere inside it.
 *
 *  So a pin that already carries a note opens the note. Writing is still one
 *  tap away, on Edit, and that is the right way round: a note is written once
 *  and read at every rehearsal after it.
 * ======================================================================== */

/**
 * The shape of the pad a note was drawn on, width over height.
 *
 * The strokes are fractions of that pad, so showing them in a box of another
 * shape stretches the handwriting. The pad is the full width of a card capped
 * at 380px, less its padding, by 160px tall — which comes to this on every
 * screen wide enough to reach the cap, and that is nearly all of them.
 */
const NOTE_ASPECT = 348 / 160;

let noteShown = null;
let noteLogOpen = false;

/** Where to put the card, given the pin it belongs to. */
function placeNote(pin) {
  const card = el.noteCard;
  if (!card || !pin) return;
  const at = pin.getBoundingClientRect();
  const box = card.getBoundingClientRect();
  const edge = 8;

  let left = at.left + at.width / 2 - box.width / 2;
  left = Math.max(edge, Math.min(left, window.innerWidth - box.width - edge));

  // Below the pin by default, above it when there is no room below — the note
  // must not sit on top of the thing it is about if it can be helped.
  let top = at.bottom + 10;
  if (top + box.height > window.innerHeight - edge) {
    const over = at.top - box.height - 10;
    top = over >= edge ? over : Math.max(edge, window.innerHeight - box.height - edge);
  }

  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
}

/**
 * What was said on this bar before the newest thing.
 *
 * Drawn only when somebody asks for it, because a note card is read at a
 * music stand mid-piece: the thing they tapped the pin for is the newest
 * entry, and everything above it is in the way until it is wanted.
 */
function showNoteLog() {
  if (!el.noteLog || !el.noteEarlier) return;
  const cue = noteShown?.cue;
  const earlier = cue ? logOf(cue).slice(0, -1) : [];
  el.noteLog.hidden = !noteLogOpen || !earlier.length;
  el.noteEarlier.textContent = noteLogOpen
    ? "hide what came before"
    : earlier.length === 1 ? "1 before this" : `${earlier.length} before this`;
  if (el.noteLog.hidden) {
    el.noteLog.replaceChildren();
    return;
  }
  // Newest of the earlier ones first: reading back is how somebody looks for
  // "what did she say last week", and that is the one just above.
  el.noteLog.replaceChildren(
    ...[...earlier].reverse().map((e) => {
      const row = document.createElement("div");
      row.className = "note-log-entry";
      const who = document.createElement("span");
      who.className = "note-log-who";
      const when = dates.spellDay(e.at, Date.now());
      const by = (e.by ?? "").trim();
      who.textContent = by ? `${by} · ${when}` : when;
      row.appendChild(who);
      const said = String(e.memo ?? "").trim();
      if (said) {
        const text = document.createElement("p");
        text.className = "note-log-text";
        text.textContent = said;
        row.appendChild(text);
      }
      if (e.draw?.length) {
        const pad = document.createElement("canvas");
        pad.className = "note-log-draw";
        const wide = 232;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        pad.width = Math.round(wide * dpr);
        pad.height = Math.round((wide / NOTE_ASPECT) * dpr);
        pad.style.height = `${Math.round(wide / NOTE_ASPECT)}px`;
        paintStrokes(pad.getContext("2d"), pad.width, pad.height, e.draw);
        row.appendChild(pad);
      }
      return row;
    })
  );
}

on("noteEarlier", "click", () => {
  noteLogOpen = !noteLogOpen;
  showNoteLog();
  if (noteShown?.pin) placeNote(noteShown.pin);
});

function openNote(cue, pin) {
  const card = el.noteCard;
  if (!card || !cue) return;
  closeLinkCard();
  noteShown = { cue, pin };

  const log = logOf(cue);
  const newest = log[log.length - 1];
  const words = String(cue.memo ?? "").trim();
  if (el.noteText) {
    el.noteText.textContent = words;
    el.noteText.hidden = !words;
  }

  // Said once, above the words, and only when there is something to say: on
  // a pin somebody wrote for themselves this morning, a byline is noise.
  if (el.noteWho) {
    const when = newest?.at ? dates.spellDay(newest.at, Date.now()) : "";
    const by = (newest?.by ?? "").trim();
    const said = by && when ? `${by} · ${when}` : by || when;
    el.noteWho.textContent = said;
    el.noteWho.hidden = !said || (log.length === 1 && !by);
  }

  // The history, shut. One tap, and only when there is one.
  const earlier = log.slice(0, -1);
  noteLogOpen = false;
  if (el.noteEarlier) {
    el.noteEarlier.hidden = !earlier.length;
    el.noteEarlier.textContent = earlier.length === 1
      ? "1 before this"
      : `${earlier.length} before this`;
  }
  if (el.noteLog) {
    el.noteLog.hidden = true;
    el.noteLog.replaceChildren();
  }

  if (el.noteDraw) {
    const strokes = memoHasDraw(cue) ? cue.draw : null;
    el.noteDraw.hidden = !strokes;
    if (strokes) {
      // Measured after unhiding, because a hidden canvas has no width to scale
      // the handwriting against.
      card.hidden = false;
      card.style.visibility = "hidden";
      const wide = el.noteDraw.getBoundingClientRect().width || 232;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      el.noteDraw.width = Math.round(wide * dpr);
      el.noteDraw.height = Math.round((wide / NOTE_ASPECT) * dpr);
      el.noteDraw.style.height = `${Math.round(wide / NOTE_ASPECT)}px`;
      paintStrokes(
        el.noteDraw.getContext("2d"),
        el.noteDraw.width,
        el.noteDraw.height,
        strokes
      );
    }
  }

  if (el.notePlay) {
    const heard = playable(cue.url);
    el.notePlay.hidden = !heard;
    if (heard) {
      const at = startOf(cue.url);
      el.notePlay.textContent = at === null ? "Play the recording" : `Play from ${clock(at)}`;
    }
  }

  // Shown, then placed, then revealed — one layout pass, so nothing is seen
  // in the corner on its way to the pin.
  card.hidden = false;
  card.style.visibility = "hidden";
  placeNote(pin);
  card.style.visibility = "";
}

function closeNote() {
  noteShown = null;
  if (el.noteCard) {
    el.noteCard.hidden = true;
    el.noteCard.style.visibility = "";
  }
}

on("noteClose", "click", closeNote);
on("notePlay", "click", () => {
  if (noteShown) leaveFor(noteShown.cue.url);
});
on("noteEdit", "click", () => {
  const cue = noteShown?.cue;
  closeNote();
  if (cue) openLinkCard([cue.x, cue.y]);
});

// Anywhere else, which is how a thing that sits beside something is dismissed.
// On the way down rather than the way up, so a tap on another pin opens that
// pin's note rather than being spent closing this one.
document.addEventListener("pointerdown", (e) => {
  if (!noteShown || !el.noteCard || el.noteCard.hidden) return;
  if (el.noteCard.contains(e.target)) return;
  closeNote();
}, true);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && noteShown) closeNote();
});

window.addEventListener("resize", () => {
  if (noteShown) placeNote(noteShown.pin);
});

window.__autopage = {
  // Which engine moved the last page, and the reason the other one did not.
  get lastMove() { return { ...lastMove }; },
  // What straightening a photograph did, page by page, so a test can ask.
  flattenedOn: (n) => ({ ...(flattenedPages.get(n) ?? {}) }),
  movedOn: (n) => ({ ...(movedByPage.get(n) ?? {}) }),
  // Which pages the file says are a picture, and what the model made of
  // them: the question about reading a score properly turns on the first.
  get picturePages() { return [...photographed.entries()]; },
  get modelRead() { return [...modelRead.entries()].map(([n, r]) => [n, r?.heads ?? null]); },
  // And the other reading: which pages have been read as music, whether
  // what is on screen is that reading or the photograph it came from, and
  // what went wrong if anything did.
  get musicPages() { return [...musicRead.keys()]; },
  get musicHead() { return musicRead.get(state.page)?.head?.band ?? null; },
  get musicWords() {
    return lastWords.map((r) => ({ say: r.say, size: Math.round(r.size),
      x: Math.round(r.x), y: Math.round(r.y), lean: r.lean, bold: r.bold }));
  },
  get musicLyrics() {
    return (musicRead.get(state.page)?.lyrics ?? []).map((l) => ({
      system: l.system, first: l.first, count: l.count,
      tall: Math.round(l.tall * 100) / 100,
      sung: l.slices.reduce((n, c) => n + (c ? 1 : 0), 0),
    }));
  },
  musicXml(n) { return musicRead.get(n)?.xml ?? ""; },
  musicChords(n) { return musicRead.get(n)?.placed ?? []; },
  musicNames(n) { return staffChordsByPage.get(n)?.chords ?? []; },
  musicSaid(n) { return musicRead.get(n)?.said ?? []; },
  musicKey(n) {
    const got = musicRead.get(n);
    return got ? { volti: got.key, set: got.setKey, fifths: got.fifths, vote: got.vote } : null;
  },
  get reading() { return readingNow; },
  get setAsMusic() { return asMusic; },
  get musicWhy() { return musicWhy; },
  leaveFor,
  openNote, closeNote,
  get noteOpen() { return !!(el.noteCard && !el.noteCard.hidden); },
  pinReport,
  get pinLog() { return [...pinLog]; },
  dragSlop: DRAG_SLOP,
  // How long a hold has to be, and where the one being edited landed. The
  // second is what tells a pin made in the margin from one quietly clamped to
  // the edge of the part that used to listen — both of which open a card.
  get pressMs() { return LONG_PRESS_MS; },
  get cueSpot() { return cueEditing ? [...cueEditing.at] : null; },
  // What the score is called, and what will be searched for.
  readTitle, showFind, showFindFrom, searchSources, defaultSearch, keepSearch,
  get titleSeen() { return { ...titleSeen }; },
  get findWords() { return el.findWords?.value ?? ""; },
  set findWords(v) { if (el.findWords) el.findWords.value = v; },
  get findFrom() { return el.findFrom?.textContent ?? ""; },
  get findHits() { return findHits.map((h) => ({ ...h })); },
  // A pin as a conversation.
  logOf, amending, whoAmI, showScoreLog,
  // Folders, which are people.
  makeFolder, pickFolder, pickPerson, renameFolder, removeFolder, loadFolders, showFolders,
  readPeople, writePeople,
  get folders() { return folders.map((f) => ({ ...f })); },
  get folderNow() { return folderNow; },
  cuesKey: (id) => CUES_OF(id),
  setWhoAmI(name) { remember(MARKS_FROM, name ?? ""); },
  get noteLogOpen() { return noteLogOpen; },
  get findSaid() { return el.findSaid?.textContent ?? ""; },
  searchYouTube, ytKey,
  setYouTubeKey(v) { remember(YT_KEY, v ?? ""); },
  get findOffers() {
    return [...(el.findFrom?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
  },
  get searchStored() { return state.scoreId ? remembered(SEARCH_OF(state.scoreId)) : null; },
  songName,

  // Photographing a score. The arithmetic is checked in plain node; what is
  // exported here is the handling — picking, dragging a handle, keeping a
  // page, binding the PDF — which needs a canvas and a pointer.
  openScan, closeScan, scanPick, scanNext, scanKeepPage, scanMakePdf, drawScan,
  get scanOpen() { return !!(el.scanCard && !el.scanCard.hidden); },
  get scanShot() { return scanShot ? { width: scanShot.width, height: scanShot.height } : null; },
  get scanCorners() { return scanCorners ? scanCorners.map((c) => ({ x: c.x, y: c.y })) : null; },
  set scanCorners(pts) { scanCorners = pts.map((c) => ({ x: c.x, y: c.y })); },
  get scanKept() {
    return scanKept.map((p) => ({
      width: p.width, height: p.height, bytes: p.bytes.length, coarse: !!p.coarse,
    }));
  },
  get scanQueued() { return scanQueue.length; },
  get scanBusy() { return scanBusy; },
  get scanWhat() { return el.scanWhat?.textContent || ""; },
  get scanHint() { return el.scanHint?.textContent || ""; },
  scanMax: SCAN_MAX,
  scanWork: SCAN_WORK,
  scanQuality: SCAN_QUALITY,
  state, readPage, startGesture, stopGesture, winkDirection, eyeSignal,
  get holdFrames() { return holdFrames(); },
  get requiredVotes() { return requiredVotes(); },
  get holdWindow() { return holdWindow(); },
  processFrame,
  setMode(mode) {
    gestureMode = mode === "wink" ? "wink" : "tilt";
    if (el.modeTilt) el.modeTilt.checked = gestureMode === "tilt";
    if (el.modeWink) el.modeWink.checked = gestureMode === "wink";
    describeGesture();
  },
  get missingEls() { return missingEls; },
  // A thumb in front of a headless camera is not a thing that can be
  // arranged, and what is worth testing is the holding and the latching
  // rather than whether Google's model knows a thumb when it sees one.
  handSignal,
  setThumbs,
  get thumbsOn() { return thumbsOn; },
  get thumbUpSteps() { return thumbUpSteps(); },
  get thumbHoldMs() { return THUMB_HOLD_MS; },
  get keyShift() { return transposeBy; },
  setKeyShift,
  get faceFrames() { return faceFrames; },
  get handFrames() { return handFrames; },
  // The one gate the key row and the hand loop share. A score with no chord
  // symbols hides the row and idles the loop, and both are right to; what a
  // test needs is to know which kind of score it is holding.
  get keyChord() { return keyChord; },
  get staffKey() { return staffKey; },
  get staffKeyReads() { return staffKeyReads; },
  readStaffKey,
  render,
  get running() { return Boolean(gestureTimer); },
  get gestureWanted() { return gestureWanted; },
  get touchRetryArmed() { return touchRetryArmed; },
  beginWatching,
  startGesture,
  // A start that is still in flight is the one state a test cannot see from
  // the outside, and it is exactly the one that used to wedge the app.
  get startPending() { return starting !== null; },
  get startAge() { return starting ? Date.now() - startedAt : 0; },
  get retries() { return retries; },
  // How long the camera is being given, and how many times it has asked
  // for longer. A phone whose getUserMedia takes two seconds is not a
  // broken phone, and the only way to tell from outside is this number.
  get camBudget() { return cameraBudget(); },
  get camSlow() { return slowSteps(); },
  get handReport() { return handReport; },
  get mode() { return gestureMode; },
  get peakHeld() { return peakHeld; },
  // One turn per gesture is a latch, and a latch that cannot clear is the
  // gesture silently ending. Visible from here so a test can watch it
  // rather than infer it from whether pages move.
  get latched() { return gestureLatched; },
  get neutralRoll2() { return neutralRoll; },
  // The first couple of seconds, in which level is still being worked out and
  // nothing turns.
  get settling() { return settling(); },
  get settleMs() { return SETTLE_MS; },
  clearPeak() { peakHeld = 0; },
  get ready() { return landmarker !== null; },
  get threshold() { return asymThreshold(); },
  get neutralRoll() { return neutralRoll; },
  get awaySince() { return awaySince; },
  get calibration() { return calibration; },
  get scale() { return CALIBRATION_SCALE; },
  // Writing. A pen on a headless canvas is arrangeable, so these are the parts
  // a mouse cannot reach: what got stored, and what came back.
  get inking() { return inking; },
  setInking,
  // The click: its tempo, whether it is going, and the stored-per-score part
  // that is the whole reason it is in here rather than in its own app.
  get bpm() { return metronome.tempo(); },
  get beats() { return metronome.bar(); },
  get ticking() { return metronome.ticking(); },

  // The recordings pinned to this score, and a way to put one there without
  // holding a finger on the glass for six hundred milliseconds.
  get cues() { return cues; },
  // Recording a take, driven in a test against Chromium's fake microphone.
  // What it cannot say is how an iPad sounds; mic-check.html asked that.
  warmMic, coolMic, startTake, stopTake, takeRunning, takeElapsed, takeType,
  takesPerPin: TAKES_PER_PIN,
  takeMaxMs: TAKE_MAX_MS,
  takeBitrate: TAKE_BITRATE,
  get micLive() {
    return Boolean(micStream && micStream.getAudioTracks().some((t) => t.readyState === "live"));
  },
  // What the microphone was actually opened with, not what it was asked
  // for. A constraint a browser quietly declines to apply is the whole
  // failure this is about: the recording still happens and the dynamics are
  // gone, with nothing anywhere saying so.
  get micSettings() {
    const t = micStream?.getAudioTracks?.()[0];
    return t?.getSettings ? t.getSettings() : null;
  },
  // A note pinned to a spot. Driven in a test by opening the card and
  // drawing on the pad with a pointer, because "it saved something" and
  // "the strokes came back the same shape" are different claims.
  openLinkCard,
  closeLinkCard,
  get memoStrokes() { return memoStrokes; },
  memoHasAny,
  memoHasText,
  memoHasDraw,
  get recording() { return recording; },
  secondsOf: seconds,
  clockOf: clock,
  startAt: atSecond,
  pinCue(x, y, url) {
    if (!playable(url)) return false;
    cues.push({ p: state.page, x, y, url });
    saveCues();
    renderCues();
    return true;
  },
  setTempo,
  setBar,
  storedBpm: (id) => remembered(BPM_OF(id)),
  // The margin that was measured off the page, and a way to put it back —
  // a test has to be able to see the same score both ways.
  get trim() { return pageTrim; },
  async setTrim(t) {
    pageTrim = t;
    pageCache.clear();
    pending.clear();
    await showPage(state.page);
  },
  // Which of the three corner menus is open, and opening one without a tap.
  get openMenu() { return openMenu; },
  showMenu,
  setInkTool,
  get inkTool() { return inkTool; },
  get marks() { return marks; },
  get inkPageCount() { return strokesOn(state.page).length; },
  undoInk,
  clearInkPage,
  saveMarks,
  loadMarks,
  readInkRecord: (id) => dbDo("readonly", (store) => store.get(INK_OF(id))),
  get inkColour() { return inkColour; },
  setInkColour(hex) { inkColour = hex; showInkTool(); },
  // A pen cannot be faked through Playwright's mouse, so palm rejection is
  // tested by telling the app a stylus has been seen and then using touch.
  sawPen() { penSeen = true; },
  get penSeen() { return penSeen; },
  removeStored,
  undoRemove,
  markedCopy,
  saveMarked,
  get copyReady() { return readyCopy?.key === copyKey(); },
  get readyName() { return nameMarked?.(state.name) ?? null; },
  // Everything on this device, in one file. Exposed so a test can take a
  // backup, wipe the device and put it back — which is the only way to find
  // out whether a backup is one.
  readEverything, backupEverything, restoreEverything,
  // The tuner. `tunerReadings` is the one thing that cannot be true while
  // the loop sits idle, the same reason handFrames exists.
  startTuner, stopTuner,
  get tunerOn() { return tunerOn(); },
  get tunerReadings() { return tunerReadings; },
  get tunerNote() { return tunerLast ? { ...tunerLast } : null; },
  get tunerShown() {
    return {
      note: el.tunerNote?.textContent ?? "",
      cents: el.tunerCents?.textContent ?? "",
      inTune: Boolean(el.tunerBox?.classList.contains("is-intune")),
      needle: el.tunerNeedle?.style.left ?? "",
    };
  },
  // Reached only from the revive path; the suite drives it directly so the
  // "put it back in the page" guard is held to account.
  freshPreview,
  // Markings sent between two people with the same score. The share sheet
  // cannot be driven from a test, so the file is built and read here and the
  // handing-over is handOver's own business, tested with the PDF.
  marksFile,
  marksFileName,
  BUILD,
  readMarksFile,
  diagText,
  marksSubject,
  sayCapo,
  keyOf: keyFromChords,
  get chordsByPage() { return chordsByPage; },
  dbDo,
  receiveText,
  whichCaches,
  repairCache,
  openFromMarks,
  haveScore,
  openStored,
  mergeMarks,
  sendMarks,
  marksParcel, takeAudio, addTake,
  saveCues, renderCues, saveMarksSoon, loadMarks,
  removeMarksFrom,
  marksAuthors,
  loadFiles,
  // Share Target, which is the only route an Android phone has: a POST the
  // worker unpacks and this collects. Driving a real share sheet from a test
  // is impossible, so the test POSTs to the action the manifest declares.
  takeShared,
  // Markings as a link, which is the only route that can fill in a recipient
  // the player already registered. The round trip is the thing that has to
  // hold: a link that encodes and will not decode loses somebody's lesson.
  marksLink,
  marksLinkMail,
  marksChat,
  linkToChat,
  marksMailto,
  // The short-link half: lock here, unlock there, and a host in between
  // that holds noise. Driven in a test against a stubbed host, because the
  // round trip is the thing that loses a lesson when it is wrong.
  lock,
  unlock,
  SHARE_KEY,
  shareHost,
  takeSharedLink,
  unsquash,
  LINK_LIMIT,
  marksMail,
  addPerson,
  readPeople,
  writePeople,
  get marks() { return marks; },
  // Takes and the pins they hang off. No recording yet — this is the shape
  // the recordings will arrive into, and the shape is the part that can lose
  // somebody's scores if it is wrong.
  get cues() { return cues; },
  addTake,
  takesFor: (pinId) => takesFor(state.scoreId, pinId),
  dropTake,
  countTakes,
  takesPerPin: TAKES_PER_PIN,
  dbVersion: () => DB_VERSION,
  libraryTrouble: () => libraryTrouble,
  showChrome,
  renderRecent,
  openDb,
  /**
   * The practice loop, driven a beat at a time.
   *
   * A real ramp of 60 to 100 at four goes a step is about fifteen minutes of
   * wall clock. Waiting that out would be a test nobody runs, and sampling it
   * at the end would miss the only thing worth checking — that every tempo in
   * between got exactly the goes it was promised. So the beat is a function
   * here, and the audio scheduler's own timing is tempo.js's business.
   */
  loopPlan: () => practice.current(),
  setLoopPlan: (patch) => { practice.setPlan(patch); loopPlan(); },
  loopStatus: () => practice.status(),
  loopBeat: () => {
    const was = practice.status().bpm;
    const now = practice.beat(metronome.bar());
    if (now !== was) setTempo(now);
    if (!practice.status().running) stopLoop();
  },
  startLoop,
  stopLoop,
  loopSessions: () => (state.scoreId ? readSessions(state.scoreId) : []),
  get ticking() { return metronome.ticking(); },
  handOver,
  lookForNewVersion,
  readScoreBytes: async (id) => (await dbDo("readonly", (store) => store.get(id)))?.bytes,
};
