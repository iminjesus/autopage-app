// The copy you hand to somebody else.
//
// On screen the ink is an overlay and the moved chords are painted onto a
// raster; neither is in the file. A marked copy has to be an ordinary PDF
// that opens anywhere, so the one thing worth testing is whether what was on
// the screen is now *in the document* — in the right place, at the right size,
// without having cost the page anything it already had.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "autopage-export-"));
const chart = join(dir, "chart.pdf");
execFileSync("python3", [`${here}make-chart-pdf.py`, chart, "--tight"]);
const plain = `${here}../fixtures/menuet-in-g.pdf`;

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("XNNPACK")) errs.push(m.text().slice(0, 140));
});

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const open = async (path) => {
  await p.setInputFiles("#fileInput", path);
  await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 30000 });
  await p.waitForTimeout(900); // the chord scan is deliberately not awaited
};
/** The score menu, which is where the key lives. */
const panel = async () => {
  if (!(await p.locator("#sheetScore").isVisible())) {
    await p.click("#scoreTab");
    await p.waitForTimeout(250);
  }
};
const draw = async (points) => {
  const r = await p.evaluate(() => {
    const q = document.getElementById("inkCanvas").getBoundingClientRect();
    return { x: q.left, y: q.top, w: q.width, h: q.height };
  });
  const at = ([fx, fy]) => [r.x + fx * r.w, r.y + fy * r.h];
  await p.mouse.move(...at(points[0]));
  await p.mouse.down();
  for (const q of points.slice(1)) await p.mouse.move(...at(q), { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(80);
};

/**
 * Read a produced PDF back with pdf.js, the way any other reader would.
 *
 * Checking the bytes we just wrote against the object model we wrote them
 * with would only prove the writer agrees with itself.
 */
const inspect = (b64, page = 1) => p.evaluate(async ([data, n]) => {
  const raw = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  const doc = await window.pdfjsLib.getDocument({ data: raw }).promise;
  const pg = await doc.getPage(n);
  const vp = pg.getViewport({ scale: 1.5 });
  const c = document.createElement("canvas");
  c.width = vp.width; c.height = vp.height;
  const ctx2 = c.getContext("2d");
  ctx2.fillStyle = "#fff"; ctx2.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx2, viewport: vp }).promise;
  const d = ctx2.getImageData(0, 0, c.width, c.height).data;
  let red = 0, blue = 0, dark = 0;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let i = 0, px = 0; i < d.length; i += 4, px++) {
    const r = d[i], g = d[i + 1], bl = d[i + 2];
    if (r > 140 && g < 110 && bl < 110) {
      red++;
      const x = px % c.width, y = (px - x) / c.width;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    } else if (bl > 140 && r < 110) blue++;
    else if (r < 100 && g < 100 && bl < 100) dark++;
  }
  const text = (await pg.getTextContent()).items.map((i) => (i.str ?? "").trim());
  return {
    pages: doc.numPages, red, blue, dark,
    words: text.filter(Boolean),
    box: x1 < 0 ? null : {
      x: +(x0 / c.width).toFixed(3), y: +(y0 / c.height).toFixed(3),
      w: +((x1 - x0) / c.width).toFixed(3), h: +((y1 - y0) / c.height).toFixed(3),
    },
  };
}, [b64, page]);

const exported = () => p.evaluate(async () => {
  const { bytes, name, report } = await window.__autopage.markedCopy();
  let s = "";
  const u = new Uint8Array(bytes);
  for (let i = 0; i < u.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  }
  return { b64: btoa(s), name, report, size: u.length };
});

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });

// --- Nothing to copy, nothing offered --------------------------------------
//
// Save lives on the pen toolbar, beside the tools that made the marks, not
// three taps away in Setup: you have just finished writing on it, and the
// copy is the next thing you want.
await open(plain);
check(await p.locator("#saveMarkedBtn").isHidden(),
  "with the pen away, there is no save button on the screen at all");
await p.evaluate(() => window.__autopage.setInking(true));
await p.waitForTimeout(250);
check(await p.locator("#saveMarkedBtn").isHidden(),
  "and an unmarked score is not offered a copy of itself");
await p.evaluate(() => window.__autopage.setInking(false));

// --- The handwriting goes in -----------------------------------------------
const before = await p.evaluate(() => window.__autopage.state.name);
await p.evaluate(() => window.__autopage.setInking(true));
await draw([[0.2, 0.25], [0.5, 0.3], [0.8, 0.26]]);
await p.evaluate(() => window.__autopage.setInkColour("#1f6feb"));
await draw([[0.3, 0.6], [0.6, 0.62]]);
await p.waitForTimeout(250);
check(await p.locator("#saveMarkedBtn").isVisible(),
  "a marked one is, right there on the toolbar");
await p.evaluate(() => window.__autopage.setInking(false));
check(await p.locator("#saveMarkedBtn").isHidden(),
  "and it goes away with the toolbar when the pen is put down");

const storedBefore = await p.evaluate(async () => {
  const bytes = await window.__autopage.readScoreBytes(window.__autopage.state.scoreId);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
});

const marked = await exported();
// The piece, then the day: a folder of these sorts by song and then by week
// without anybody naming anything.
check(/^menuet-in-g \d{4}-\d{2}-\d{2} marked\.pdf$/.test(marked.name),
  `named beside the original, and dated: ${marked.name}`);

// The name travels through a share sheet into another app, so it stays to
// characters every filesystem and content provider handles.
const awkward = await p.evaluate(async () => {
  const { markedName } = await import("./export-pdf.js");
  return {
    brackets: markedName("Hark, the Herald! (2024 ver).pdf"),
    slashes: markedName("10/40 Window: Prayer.pdf"),
    korean: markedName("주 은혜임을.pdf"),
    empty: markedName("???.pdf"),
  };
});
console.log("      names:", JSON.stringify(awkward));
check(Object.values(awkward).every((n) => /^[\p{L}\p{N} _-]+ marked\.pdf$/u.test(n)),
  `awkward names come out plain: ${Object.values(awkward).join(" | ")}`);
check(awkward.korean.startsWith("주 은혜임을"), "and a Korean title is left alone");
check(marked.report.strokes === 2, `both strokes were written in (${marked.report.strokes})`);

const was = await inspect(
  await p.evaluate(async () => {
    const rec = await window.__autopage.readScoreBytes(window.__autopage.state.scoreId);
    let s = ""; const u = new Uint8Array(rec);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  })
);
const now = await inspect(marked.b64);

check(was.red === 0 && now.red > 300, `the red stroke is in the file (${was.red} -> ${now.red} px)`);
check(was.blue === 0 && now.blue > 150, `and the blue one (${was.blue} -> ${now.blue} px)`);
check(
  now.box && Math.abs(now.box.x - 0.2) < 0.02 && Math.abs(now.box.y - 0.25) < 0.02 &&
  Math.abs(now.box.w - 0.6) < 0.03,
  `where it was drawn, not somewhere else: ${JSON.stringify(now.box)}`
);
check(now.pages === was.pages, `every page is still there (${now.pages})`);
check(now.words.length === was.words.length,
  `and the music is untouched: ${was.words.length} -> ${now.words.length} text items`);
check(Math.abs(now.dark - was.dark) < was.dark * 0.02,
  `the printed page is as dark as it was (${was.dark} -> ${now.dark})`);

// Page two had nothing drawn on it, so nothing should have happened to it.
const two = await inspect(marked.b64, 2);
check(two.red === 0 && two.blue === 0, "a page with no marks comes through clean");

// --- The original is not touched -------------------------------------------
const storedAfter = await p.evaluate(async () => {
  const bytes = await window.__autopage.readScoreBytes(window.__autopage.state.scoreId);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
});
check(storedAfter === storedBefore,
  `the stored score is byte-for-byte what it was (${storedBefore.slice(0, 12)})`);
const again = await p.evaluate(() => window.__autopage.inkPageCount);
check(again === 2, `the strokes are still editable after exporting (${again} on this page)`);

// --- A transposed chart carries its chords ---------------------------------
await open(chart);
await panel();
await p.click("#keyUp");
await p.click("#keyUp");
await p.waitForTimeout(900);
await p.evaluate(() => window.__autopage.setInking(true));
await p.waitForTimeout(250);
check(await p.locator("#saveMarkedBtn").isVisible(),
  "a transposed chart is worth a copy even with nothing written on it");
await p.evaluate(() => window.__autopage.setInking(false));

const keyed = await exported();
check(keyed.report.chords > 0, `chords were rewritten into it (${keyed.report.chords})`);

const chartWas = await inspect(
  await p.evaluate(async () => {
    const bytes = await window.__autopage.readScoreBytes(window.__autopage.state.scoreId);
    let s = ""; const u = new Uint8Array(bytes);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  })
);
const chartNow = await inspect(keyed.b64);
const added = [...chartNow.words];
for (const w of chartWas.words) {
  const at = added.indexOf(w);
  if (at >= 0) added.splice(at, 1);
}
console.log(`      written in: ${added.join(" ")}`);

// Ab up a tone is Bb, and everything in the chart moves with it.
const wanted = ["Bb", "Eb", "Bb/D", "Eb/G", "Cm7", "Bb/F", "F7"];
const missing = wanted.filter((w) => !added.includes(w));
check(missing.length === 0,
  `the new key is written into the file${missing.length ? `, missing ${missing.join(", ")}` : `: ${wanted.join(" ")}`}`);

// The check that would have caught the patches coming out solid black.
//
// The line is at 60% rather than something tight because this fixture is
// nearly empty — 3171 dark pixels in total — so twelve chord symbols reset in
// Helvetica Bold legitimately move it by about a quarter. Twelve filled black
// rectangles the size of a chord move it by roughly six hundred percent, so
// the two are nowhere near each other and the gap is where the line goes.
const grew = (chartNow.dark - chartWas.dark) / chartWas.dark;
check(grew < 0.6,
  `the old chords are covered by paper, not by ink (${chartWas.dark} -> ${chartNow.dark}, +${(grew * 100).toFixed(0)}%)`);

// And the honest part: the printed chords are covered, not deleted. pdf-lib
// cannot rewrite a page's existing content stream, so the old symbols are
// still in the text layer underneath the patches. It looks right and prints
// right; searching the file still finds the key it was printed in.
check(chartNow.words.includes("Ab"),
  "the printed chords are covered rather than removed, so the text layer still has them");

// --- A file other programs will open ---------------------------------------
//
// This is where a real bug got out. The copy was checked by parsing it with
// pdf.js — the same tolerant reader the app itself uses — so it passed while
// being unopenable anywhere else. pdf-lib writes object streams and an /XRef
// stream by default, which is PDF 1.5 and up: no `xref` table, no `trailer`,
// and plenty of ordinary viewers call that corrupted or damaged. One did,
// on the phone this was reported from.
//
// So the bytes are inspected directly, and handed to a parser that is not
// the app's.
const onDisk = join(dir, "marked.pdf");
writeFileSync(onDisk, Buffer.from(marked.b64, "base64"));
const raw = Buffer.from(marked.b64, "base64");

check(raw.subarray(0, 5).toString() === "%PDF-", "the copy starts with a PDF header");
check(raw.includes(Buffer.from("\nxref")) && raw.includes(Buffer.from("trailer")),
  "and has a plain cross-reference table and a trailer, which every reader understands");
check(!raw.includes(Buffer.from("/ObjStm")),
  "and no object streams, which the older ones do not");
check(raw.subarray(-20).includes(Buffer.from("%%EOF")), "and ends where it says it ends");

// poppler, which is not pdf.js and is stricter about all of this.
let poppler = "";
try {
  poppler = execFileSync("pdfinfo", [onDisk], { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] });
} catch (err) {
  poppler = `FAILED: ${err.message}`;
}
check(/^Title:/m.test(poppler) && !poppler.startsWith("FAILED"),
  `a reader that is not the app's opens it: ${(poppler.match(/Pages:.*/) ?? ["no Pages line"])[0].trim()}`);
check(/Pages:\s*4/.test(poppler), `with all four pages (${(poppler.match(/Pages:.*/) ?? [""])[0].trim()})`);

const words = (() => {
  try {
    return execFileSync("pdftotext", [onDisk, "-"], { encoding: "utf-8" });
  } catch {
    return "";
  }
})();
check(words.includes("Menuet in G"), "and the music's own text is still readable in it");

// --- Saving goes to the device, and nowhere else ---------------------------
//
// Drive is gone from the app entirely, and "gone" has to mean no request to
// Google at all — not a sign-in window appearing on a stand mid-rehearsal
// because something was left wired up. This check outlived the feature it was
// written against, which is the point of it: it is now what keeps the removal
// honest.
await open(plain);
await p.evaluate(() => window.__autopage.setInking(true));
await draw([[0.25, 0.3], [0.6, 0.34]]);
await p.evaluate(() => window.__autopage.setInking(false));

// The sheet only opens when the copy is already burned — that is the whole
// point of preparing it in advance — so wait for it, the way a player who
// finishes drawing and then reaches for the button does.
await p.waitForFunction(() => window.__autopage.copyReady, { timeout: 30000 });

const saved = await p.evaluate(async () => {
  const realFetch = window.fetch;
  const google = [];
  window.fetch = async (url, opts) => {
    const href = String(url);
    if (/googleapis\.com|accounts\.google\.com/.test(href)) google.push(href);
    return realFetch(url, opts);
  };

  // The share sheet is what an iPad offers; stand in for it so the test can
  // see what would have been handed over. The save dialog is taken away for
  // this one, because Chromium has it and an iPad does not — the route under
  // test here is the one an iPad takes.
  const picker = window.showSaveFilePicker;
  delete window.showSaveFilePicker;
  const shared = [];
  const canShare = navigator.canShare;
  const share = navigator.share;
  navigator.canShare = () => true;
  navigator.share = async (data) => {
    shared.push({ name: data.files?.[0]?.name, type: data.files?.[0]?.type, size: data.files?.[0]?.size });
  };

  try {
    await window.__autopage.saveMarked();
  } finally {
    window.fetch = realFetch;
    navigator.canShare = canShare;
    navigator.share = share;
    if (picker) window.showSaveFilePicker = picker;
  }
  return { google, shared, said: document.getElementById("toast")?.textContent ?? "" };
});

check(saved.google.length === 0,
  `saving asks Google for nothing${saved.google.length ? `: ${saved.google[0]}` : ""}`);
check(saved.shared.length === 1 &&
  /^menuet-in-g \d{4}-\d{2}-\d{2} marked\.pdf$/.test(saved.shared[0].name),
  `and hands over the copy: ${JSON.stringify(saved.shared)}`);
check(saved.shared[0]?.type === "application/pdf" && saved.shared[0]?.size > 1000,
  `as a real PDF (${saved.shared[0]?.size} bytes)`);
check(/Sent|Saved|Saving/.test(saved.said), `and says so: "${saved.said}"`);

// --- The same copy, days later, is not the same file name ----------------
//
// The copy is burned in advance and cached against
// `scoreId|transposeBy|marksVersion` — what its *contents* depend on. The
// day is deliberately not in that key: nothing about the PDF changes at
// midnight. But the name has the day in it, and the name was cached with the
// bytes, so once a tab had been open across a night every save went out
// under the day the copy was first burned — and, being the same name,
// overwrote the file already there, so the folder looked untouched:
// "최근에 저장했음에도 날짜가 처음 다운로드 받은 날짜로 나옴". A phone with
// eighty tabs open never reloads anything, so this is the ordinary case, not
// an edge of one.
const later = await p.evaluate(async () => {
  const real = Date.now;
  const then = real.call(Date);
  const THREE_DAYS = 3 * 86400000;
  Date.now = () => then + THREE_DAYS;
  const picker = window.showSaveFilePicker;
  delete window.showSaveFilePicker;
  const canShare = navigator.canShare;
  const share = navigator.share;
  const shared = [];
  navigator.canShare = () => true;
  navigator.share = async (data) => {
    shared.push({ name: data.files?.[0]?.name, size: data.files?.[0]?.size });
  };
  // The premise: the burned copy is still the right one. If the key had
  // moved, this would be measuring a fresh burn and saying nothing about the
  // cache at all.
  const wasReady = window.__autopage.copyReady;
  try {
    await window.__autopage.saveMarked();
  } finally {
    Date.now = real;
    navigator.canShare = canShare;
    navigator.share = share;
    if (picker) window.showSaveFilePicker = picker;
  }
  const d = new Date(then + THREE_DAYS);
  const two = (n) => String(n).padStart(2, "0");
  return {
    wasReady,
    shared,
    want: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`,
  };
});
check(later.wasReady, "the burned copy is still good three days on");
// The sheet is only reached from the cached branch: a re-burn spends the tap
// and hands over with canPrompt false, which never asks for a sheet. So one
// share is also the proof that nothing was burned again.
check(later.shared.length === 1,
  `and is handed over without being burned again: ${JSON.stringify(later.shared)}`);
check(later.shared[0]?.name === `menuet-in-g ${later.want} marked.pdf`,
  `under today's date, not the day it was burned: "${later.shared[0]?.name}" wanted ${later.want}`);
check(later.shared[0]?.size === saved.shared[0]?.size,
  `and it is the same file: ${later.shared[0]?.size} of ${saved.shared[0]?.size} bytes`);
check(!/[Dd]ownload/.test(saved.said),
  `in the player's words, not the browser's: "${saved.said}"`);

// When the sheet refuses, the message has to say so — otherwise the player
// is looking at their browser's download prompt with no idea why, and the
// one fact that would fix it is buried in a log.
const explained = await p.evaluate(async () => {
  const canShare = navigator.canShare;
  const share = navigator.share;
  const picker = window.showSaveFilePicker;
  delete window.showSaveFilePicker;
  navigator.canShare = () => true;
  navigator.share = async () => {
    throw Object.assign(new Error("no"), { name: "NotAllowedError" });
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {};
  try {
    await window.__autopage.saveMarked();
    return document.getElementById("toast").textContent;
  } finally {
    navigator.canShare = canShare;
    navigator.share = share;
    if (picker) window.showSaveFilePicker = picker;
    HTMLAnchorElement.prototype.click = click;
  }
});
check(/Saving/.test(explained) && /NotAllowedError/.test(explained),
  `and a refused sheet explains itself on screen: ${JSON.stringify(explained)}`);

// --- A device with both a sheet and a save dialog -------------------------
//
// The case nothing covered, because the two tests above each take one of
// them away. A save picker used to mean a desktop, where there is no sheet,
// so which went first never showed. Android browsers have the picker now and
// it started showing, twice, in opposite directions:
//
//   "pdf copy를 했으면 pdf를 보내야하는데 저장이 나오고" — the PDF button
//   opened a Save dialog when it was the button for handing a copy to
//   somebody. So: the sheet first.
//
//   "a file for a folder버튼 아예없애고 pdf with my writing 버튼 누르면
//   선택하는 폴더에 저장하게해줘" — and then the button that filed was
//   removed, which makes this one the filing button. So: where first.
//
// Neither was a change of mind about the order. The order belongs to what
// the button is for, and what this button is for changed when the other one
// went away. It says "for a folder" now, and a folder is a place.
const bothOffered = await p.evaluate(async () => {
  const canShare = navigator.canShare;
  const share = navigator.share;
  const picker = window.showSaveFilePicker;
  let saved = null;
  const shared = [];
  // Both present, which is the whole point of this one.
  window.showSaveFilePicker = async (opts) => {
    saved = opts?.suggestedName ?? "";
    return { createWritable: async () => ({ write: async () => {}, close: async () => {} }) };
  };
  navigator.canShare = () => true;
  navigator.share = async (data) => { shared.push(data.files?.[0]?.name); };
  try {
    await window.__autopage.saveMarked();
    return { saved, shared };
  } finally {
    navigator.canShare = canShare;
    navigator.share = share;
    if (picker) window.showSaveFilePicker = picker;
    else delete window.showSaveFilePicker;
  }
});
check(/ marked\.pdf$/.test(String(bothOffered.saved)),
  `with both on offer the copy asks where to go: ${JSON.stringify(bothOffered.saved)}`);
check(!bothOffered.shared.length,
  `and the share sheet is not opened over it: ${JSON.stringify(bothOffered.shared)}`);

// Cancelling the share sheet is an answer, not a failure to work around.
const cancelled = await p.evaluate(async () => {
  const canShare = navigator.canShare;
  const share = navigator.share;
  let downloaded = false;
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { downloaded = true; };
  navigator.canShare = () => true;
  navigator.share = async () => { throw Object.assign(new Error("no"), { name: "AbortError" }); };
  try {
    const out = await window.__autopage.handOver(new Uint8Array([1, 2, 3]), "x.pdf");
    return { how: out.how, downloaded };
  } finally {
    navigator.canShare = canShare;
    navigator.share = share;
    HTMLAnchorElement.prototype.click = click;
  }
});
check(cancelled.how === "cancelled" && !cancelled.downloaded,
  `cancelling the share sheet does not then force a download (${JSON.stringify(cancelled)})`);

// --- Saving means choosing where ------------------------------------------
//
// "Download file" is not saving a file: it lands somewhere the player did not
// pick and has to be gone looking for. Where the browser has a real save
// dialog that is what should open, and on an iPad the share sheet is where
// Save to Files lives. Both may only be opened while the browser still
// counts the tap as happening, which is why the copy is burned in advance.
const picker = await p.evaluate(async () => {
  const seen = {};
  window.showSaveFilePicker = async (opts) => {
    seen.suggested = opts?.suggestedName;
    seen.accept = JSON.stringify(opts?.types?.[0]?.accept ?? {});
    return {
      createWritable: async () => ({
        write: async (b) => { seen.bytes = b?.byteLength ?? b?.length ?? 0; },
        close: async () => { seen.closed = true; },
      }),
    };
  };
  try {
    const out = await window.__autopage.handOver(new Uint8Array([1, 2, 3, 4]), "Song (marked).pdf");
    return { how: out.how, ...seen };
  } finally {
    delete window.showSaveFilePicker;
  }
});
check(picker.how === "saved", `a real save dialog is used when there is one (${picker.how})`);
check(picker.suggested === "Song (marked).pdf", `with the name filled in (${picker.suggested})`);
check(picker.accept.includes("application/pdf"), `and the PDF type (${picker.accept})`);
check(picker.bytes === 4 && picker.closed, "and the file is actually written and closed");

// Cancelling the dialog is an answer.
const abandoned = await p.evaluate(async () => {
  window.showSaveFilePicker = async () => {
    throw Object.assign(new Error("no"), { name: "AbortError" });
  };
  let downloaded = false;
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { downloaded = true; };
  try {
    const out = await window.__autopage.handOver(new Uint8Array([1]), "x.pdf");
    return { how: out.how, downloaded };
  } finally {
    delete window.showSaveFilePicker;
    HTMLAnchorElement.prototype.click = click;
  }
});
check(abandoned.how === "cancelled" && !abandoned.downloaded,
  `closing the save dialog does not then download it anyway (${JSON.stringify(abandoned)})`);

// A share sheet refused for want of a live tap must not become a download.
const refusedShare = await p.evaluate(async () => {
  const canShare = navigator.canShare;
  const share = navigator.share;
  let downloaded = false;
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { downloaded = true; };
  navigator.canShare = () => true;
  navigator.share = async () => {
    throw Object.assign(new Error("not allowed"), { name: "NotAllowedError" });
  };
  try {
    const out = await window.__autopage.handOver(new Uint8Array([1]), "x.pdf");
    return { ...out, downloaded };
  } finally {
    navigator.canShare = canShare;
    navigator.share = share;
    HTMLAnchorElement.prototype.click = click;
  }
});
// A sheet that will not open must not cost the file. It happened twice in a
// row on a real phone with the copy already burned, so the activation rule
// is not the whole story and the reason has to be recorded rather than
// assumed.
check(refusedShare.how === "downloaded" && /NotAllowedError/.test(refusedShare.why ?? ""),
  `a sheet that will not open falls back to a file, and says why (${JSON.stringify(refusedShare)})`);

// --- A press must never end with nothing ----------------------------------
//
// Measured on a real score: the copy was 637KB and burning it outlasted the
// tap, so the share sheet was refused and the player got a message instead
// of a file. A folder to choose is better than a download, but a download is
// very much better than nothing — so when the tap has already been spent,
// the copy goes straight to the device rather than asking for a sheet that
// cannot open.
const spent = await p.evaluate(async () => {
  const picker = window.showSaveFilePicker;
  const canShare = navigator.canShare;
  const share = navigator.share;
  let asked = 0;
  let downloaded = false;
  window.showSaveFilePicker = async () => { asked++; throw new Error("should not be asked"); };
  navigator.canShare = () => { asked++; return true; };
  navigator.share = async () => { asked++; throw new Error("should not be asked"); };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { downloaded = true; };
  try {
    const out = await window.__autopage.handOver(new Uint8Array([1, 2, 3]), "x.pdf", { canPrompt: false });
    return { how: out.how, asked, downloaded };
  } finally {
    if (picker) window.showSaveFilePicker = picker;
    navigator.canShare = canShare;
    navigator.share = share;
    HTMLAnchorElement.prototype.click = click;
  }
});
check(spent.how === "downloaded" && spent.asked === 0,
  `with the tap spent, no sheet is asked for (${JSON.stringify(spent)})`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "what was on the screen is in the file, and the original is untouched");
process.exit(bad || errs.length ? 1 : 0);
