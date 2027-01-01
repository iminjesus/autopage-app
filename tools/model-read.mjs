// What a reading from a model has to be, before it is trusted with a page.
//
// The model itself is fifty-seven megabytes and a minute of a processor's
// time, which is not a test — it is fetched from homr's releases the first
// time somebody transposes a photograph, and it is not in this repository.
// What *is* tested is everything around it: the shapes it gives back turned
// into the noteheads and the clefs `transposePage` asks for, and the page
// it is given put through the mover with those, so that a change to either
// side is caught here rather than on a Sunday morning.
import { chromium } from "playwright-core";
import { executablePath, serving } from "./browser.mjs";

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

const b = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const p = await b.newPage({ viewport: { width: 900, height: 1200 } });
p.on("pageerror", (e) => console.log("ERR", e.message));
await p.goto("http://localhost:8123/staff.html?vector=1&boxes=0", { waitUntil: "networkidle" });

// ------------------------------------------- the separate marks of a kind --
{
  const r = await p.evaluate(async () => {
    const sr = await import("/score-read.js");
    const W = 40, H = 30;
    const what = new Uint8Array(W * H);
    const box = (x0, y0, w, h, kind) => {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) what[y * W + x] = kind;
    };
    box(3, 3, 6, 5, sr.HEAD);          // a notehead
    box(20, 10, 6, 5, sr.HEAD);        // another, nowhere near it
    box(34, 25, 1, 1, sr.HEAD);        // a speck: too small to be one
    box(12, 20, 4, 8, sr.CLEF);
    return {
      heads: sr.blobs(what, W, H, sr.HEAD, 8),
      specks: sr.blobs(what, W, H, sr.HEAD, 1).length,
      clefs: sr.blobs(what, W, H, sr.CLEF, 8),
    };
  });
  console.log("-- the marks of one kind, picked apart --");
  check(r.heads.length === 2, `two noteheads, not one and not three: ${r.heads.length}`);
  check(r.specks === 3, `and the speck is there to be had if asked for: ${r.specks}`);
  check(Math.abs(r.heads[0].x - 5.5) < 0.01 && Math.abs(r.heads[0].y - 5) < 0.01,
    `each one's middle is its middle: ${JSON.stringify(r.heads[0])}`);
  check(r.clefs.length === 1 && r.clefs[0].h === 8,
    `and a clef is as tall as it is: ${JSON.stringify(r.clefs[0])}`);
}

// --------------------------------------------- which clef, and where it ends --
{
  const r = await p.evaluate(async () => {
    const sr = await import("/score-read.js");
    const SP = 10, TOP = 100;
    const staff = { top: TOP, bottom: TOP + 4 * SP, space: SP, half: SP / 2,
      x0: 20, x1: 500 };
    const clef = (x, y, w, h) => ({ x, y, w, h, px: w * h });
    // A treble clef is drawn from over the stave to under it, and a
    // photograph of one comes back in pieces.
    const treble = { clefs: [clef(30, TOP - 5, 16, 30), clef(32, TOP + 35, 14, 20)] };
    // A bass clef sits in the stave's top half.
    const bass = { clefs: [clef(30, TOP + 10, 16, 22)] };
    // Nothing at the front at all.
    const none = { clefs: [clef(300, TOP + 20, 16, 22)] };
    return {
      treble: sr.frontsOf(treble, [staff], 1)[0],
      bass: sr.frontsOf(bass, [staff], 1)[0],
      none: sr.frontsOf(none, [staff], 1)[0],
      SP, x0: staff.x0,
    };
  });
  console.log("\n-- which clef stands at the front --");
  check(r.treble?.clef === "treble", `a clef as tall as the stave is a treble: ${r.treble?.clef}`);
  check(r.bass?.clef === "bass", `one in its top half is a bass: ${r.bass?.clef}`);
  check(r.none === null, `and nothing at the front is nothing, not a guess: ${r.none}`);
  check(r.treble && r.treble.keyX > 38 && r.treble.keyX < 48,
    `the key goes just past the clef, not inside it: ${r.treble?.keyX}`);
  check(r.treble && r.treble.musicStartX > r.treble.keyX,
    `and the music after the key: ${r.treble?.musicStartX}`);
}

// ------------------------------- a reading from elsewhere moves the page --
//
// The marks `transposePage` is given stand in for the model's: they are in
// the page's own points, they are not Volti's own reading, and what must
// happen is that the notes under them move and nothing else does.
{
  const r = await p.evaluate(async () => {
    const d = await import("/staff-draw.js");
    const sh = await import("/staff-shift.js");
    const SP = 16, TOP = SP * 7, W = Math.round(SP * 60), H = Math.round(SP * 20);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    // Paper, not white. The reading that the model's marks are fed into
    // is the one a photograph gets, and a page with no grain on it at
    // all is read as an engraving and never reaches it.
    const grain = g.getImageData(0, 0, W, H);
    for (let k = 0; k < W * H; k++) {
      const v = 228 + Math.round(Math.sin(k * 12.9898) * 6 + 6);
      grain.data[k * 4] = grain.data[k * 4 + 1] = grain.data[k * 4 + 2] = v;
    }
    g.putImageData(grain, 0, 0);
    const weight = Math.max(1, Math.round(SP * 0.1));
    for (let k = 0; k < 5; k++) {
      g.fillStyle = "#000";
      g.fillRect(SP * 2, TOP + k * SP - (weight >> 1), W - SP * 4, weight);
    }
    const notes = [];
    for (let k = 0; k < 6; k++) {
      const cx = SP * (12 + k * 6), cy = TOP + SP * (1 + (k % 3) * 0.5);
      d.drawHead(g, cx, cy, SP);
      const foot = d.stemFoot(cx, cy, SP, true);
      d.drawStem(g, foot.x, foot.y, cy - SP * 3.2, SP);
      notes.push({ x: cx, y: cy });
    }
    // And softened, the way a lens softens a page. Every mark on a
    // photograph has a grey edge and almost none on an export does, and
    // that is the measure Volti uses to decide which reading a page
    // gets. A page drawn here in hard black is an export however much
    // grain is on its paper.
    {
      const src = g.getImageData(0, 0, W, H);
      const out = g.createImageData(W, H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let sum = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
              sum += src.data[(ny * W + nx) * 4]; n++;
            }
          }
          const k = (y * W + x) * 4;
          out.data[k] = out.data[k + 1] = out.data[k + 2] = Math.round(sum / n);
          out.data[k + 3] = 255;
        }
      }
      g.putImageData(out, 0, 0);
    }

    // Counted rather than read back. Volti's own reading of a soft page
    // is the thing the model is here to replace, so a test that asks it
    // whether the notes moved is asking the wrong witness: on this page
    // it finds two of the six notes it drew itself.
    const ink = (cx, cy) => {
      const r = Math.round(SP * 0.55);
      const d2 = g.getImageData(Math.round(cx - r), Math.round(cy - r), r * 2, r * 2).data;
      let n = 0;
      for (let k = 0; k < d2.length; k += 4) if (d2[k] < 140) n++;
      return n;
    };
    const was = notes.map((q) => [ink(q.x, q.y), ink(q.x, q.y - SP / 2)]);
    const r = sh.transposePage(g, 1, { items: [] }, H, 1, null, "C", null, {
      carry: true, marks: notes,
      fronts: [{ clef: "treble", keyX: SP * 7, keyW: 0, musicStartX: SP * 8 }],
    });
    const now = notes.map((q) =>
      [ink(q.x + (r.perStaff?.[0]?.push ?? 0), q.y),
        ink(q.x + (r.perStaff?.[0]?.push ?? 0), q.y - SP / 2)]);
    return { SP, was, now, why: r.why ?? null, staves: r.staves, signs: r.signs, perStaff: r.perStaff,
      carried: (r.perStaff ?? []).map((s) => s.carried ?? 0),
      push: (r.perStaff ?? []).map((s) => Math.round(s.push ?? 0)) };
  });
  console.log("\n-- a page moved by somebody else's reading --");
  check(r.staves === 1, `the stave is found: ${r.staves}${r.why ? ` (${r.why})` : ""}`);
  check(r.carried[0] >= 5, `and the marks it was handed are followed: ${r.carried[0]}`);
  const gone = r.was.map(([at], i) => r.now[i][0] < at * 0.6);
  const come = r.was.map(([, up], i) => r.now[i][1] > up * 1.2);
  check(gone.every(Boolean),
    `each note has left the place it was: ${JSON.stringify(r.was.map(([a], i) => `${a}->${r.now[i][0]}`))}`);
  check(come.every(Boolean),
    `and arrived a step higher: ${JSON.stringify(r.was.map(([, a], i) => `${a}->${r.now[i][1]}`))}`);
  check(r.signs >= 1, `and the new key is written in: ${r.signs}`);
}

// ------------------------------------------ asked once, and over something --
//
// Seventy megabytes is not fetched without asking, the asking happens over a
// page that is still on screen rather than in the middle of a render, and a
// "not now" is not a question asked again on the next thumb.
{
  const q = await b.newPage();
  q.on("pageerror", (e) => console.log("ERR", e.message));
  await q.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await q.evaluate(() => localStorage.clear());
  await q.reload({ waitUntil: "networkidle" });
  await q.waitForFunction(() => window.__autopageReady, { timeout: 20000 });

  const open = async (file) => {
    await q.setInputFiles("#fileInput", `${process.cwd()}/fixtures/${file}`);
    await q.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
    // Until the first page has been through the renderer nothing knows
    // whether this score is a photograph, and the question about reading
    // it turns on exactly that. `lastMove` is an object from the start,
    // so waiting on it waits for nothing.
    await q.waitForFunction(() => window.__autopage.picturePages.length > 0,
      { timeout: 30000 });
    await q.waitForTimeout(800);
  };
  const card = q.locator("#readCard");

  await open("scanned-nocturne.pdf");
  const beforeAsking = await card.isVisible();
  await q.evaluate(() => { window.__autopage.setKeyShift(2); });
  await q.waitForTimeout(600);
  const asked = await card.isVisible();
  const drawn = await q.evaluate(() =>
    !!document.getElementById("scoreCanvas")?.width);
  await q.click("#readNo");
  await q.waitForFunction(() => window.__autopage.lastMove.notes > 0, { timeout: 30000 });
  await q.evaluate(() => { window.__autopage.setKeyShift(4); });
  await q.waitForTimeout(600);
  const again = await card.isVisible();
  const kept = await q.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith("autopage-model")));

  await open("lead-sheet-in-g.pdf");
  await q.evaluate(() => { window.__autopage.setKeyShift(2); });
  await q.waitForTimeout(600);
  const engraved = await card.isVisible();
  await q.close();

  console.log("\n-- asked once, over a page that is still there --");
  check(!beforeAsking, `nothing is asked of a photograph nobody has moved: ${beforeAsking}`);
  check(asked, `and asked of one somebody has: ${asked}`);
  check(drawn, `with the old key still on screen behind it: ${drawn}`);
  check(!again, `"not now" is not asked again on the next thumb: ${again}`);
  check(kept.length === 1 && kept[0].startsWith("autopage-model-not:"),
    `and it is remembered for this score, not for every score: ${JSON.stringify(kept)}`);
  check(!engraved, `an engraved chart is never asked at all: ${engraved}`);
}

// ------------------------- asked of a score that opens already in another key --
//
// Volti remembers the key a score was last left in, so a score somebody
// has been working on opens already moved. Every draw then goes down the
// transposing path, which is not the path that looks in the file — so
// nothing ever recorded that the score is a photograph, the question was
// never asked, and the page moved the old way in silence. From a phone
// that looks exactly like a morning's work having changed nothing.
{
  const open = async (file, shift) => {
    await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
    await p.evaluate(() => localStorage.clear());
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
    await p.setInputFiles("#fileInput", `${process.cwd()}/${file}`);
    await p.waitForFunction(() => window.__autopage.picturePages.length > 0,
      { timeout: 30000 });
    await p.waitForTimeout(800);
    // Left in another key, the way a player leaves a score they have been
    // working on, and then opened again from nothing.
    await p.evaluate((s) => { window.__autopage.setKeyShift(s); }, shift);
    await p.click("#readNo", { timeout: 5000 }).catch(() => {});
    await p.waitForFunction(() => window.__autopage.lastMove.notes > 0,
      { timeout: 60000 });
    const id = await p.evaluate(() => window.__autopage.state.scoreId);
    await p.evaluate(() => localStorage.removeItem(Object.keys(localStorage)
      .find((k) => k.startsWith("autopage-model-not:")) ?? "x"));
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
    await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 30000 });
    await p.waitForTimeout(1200);
    return id;
  };

  await open("fixtures/scanned-nocturne.pdf", 2);
  const opened = await p.evaluate(() => ({
    key: window.__autopage.keyShift ?? null,
    pictures: window.__autopage.picturePages,
  }));
  console.log(`\n-- asked of a score that opens already in another key --`);
  check(opened.key !== 0, `the score comes back in the key it was left in: ${opened.key}`);
  // The point of the fix: this score has only ever been drawn transposed,
  // so the path that used to be the only one looking in the file never
  // ran. It is known to be a photograph all the same.
  check(opened.pictures.some(([, shot]) => shot),
    `and it is known to be a photograph without ever being drawn in its own`
    + ` key: ${JSON.stringify(opened.pictures)}`);
  await p.evaluate(() => { window.__autopage.setKeyShift(4); });
  const asked = await p.waitForSelector("#readCard:visible", { timeout: 20000 })
    .then(() => true, () => false);
  check(asked, `the question is still asked, off the file rather than off a draw: ${asked}`);
  if (asked) await p.click("#readNo");
  await p.waitForFunction(() => window.__autopage.lastMove.notes > 0, { timeout: 60000 });
  const after = await p.evaluate(() => ({
    said: (document.getElementById("keyBand")?.textContent ?? ""),
    note: (document.getElementById("keyReadNote")?.textContent ?? ""),
    noteUp: !document.getElementById("keyReadNote")?.hidden,
    back: !document.getElementById("keyReadRow")?.hidden,
  }));
  check(after.said.includes("without a reading"),
    `and the page says which way it moved: ${JSON.stringify(after.said.trim())}`);
  check(after.noteUp && after.note.includes("without a reading"),
    `where it stays on screen, not only in the band that fades:`
    + ` ${JSON.stringify(after.note.trim())}`);
  check(after.back, `with a way back to the reading: ${after.back}`);
  // On a phone that row used to run off the side of the panel and the
  // button came out as "rea  prop", which is not a thing anybody can find.
  await p.setViewportSize({ width: 412, height: 915 });
  await p.click("#scoreTab").catch(() => {});
  await p.waitForTimeout(500);
  const fits = await p.evaluate(() => {
    const el = document.getElementById("keyRead");
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const panel = el.closest(".panel-body") ?? document.body;
    const q = panel.getBoundingClientRect();
    return { inside: b.right <= q.right + 1 && b.left >= q.left - 1,
      cut: el.scrollWidth > el.clientWidth + 1, text: el.textContent.trim() };
  });
  check(fits && fits.inside && !fits.cut,
    `and the whole of it is on the screen of a phone: ${JSON.stringify(fits)}`);
  // The band goes, by design. The line does not.
  await p.waitForTimeout(5000);
  const later = await p.evaluate(() => ({
    band: !document.getElementById("keyBand")?.hidden,
    note: !document.getElementById("keyReadNote")?.hidden,
  }));
  check(!later.band && later.note,
    `and it is still there when the band has gone: band ${later.band}, line ${later.note}`);
}

// ------------------- the way back is there before anybody touches the key --
//
// Opening a score draws the panel first and the page after it, so when
// the key row is written nothing yet knows whether the file is a
// photograph. The button was therefore hidden on exactly the score it
// exists for, and stayed hidden until something else redrew the row.
// Changing the key does that — which is why every test here had seen it
// and the person it was built for never had. This one opens a
// photograph and touches nothing.
{
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
  await p.setInputFiles("#fileInput", `${process.cwd()}/fixtures/scanned-nocturne.pdf`);
  await p.waitForFunction(() => window.__autopage.picturePages.length > 0, { timeout: 60000 });
  await p.waitForTimeout(600);
  await p.setViewportSize({ width: 412, height: 915 });
  await p.click("#scoreTab").catch(() => {});
  await p.waitForTimeout(600);
  const seen = await p.evaluate(() => {
    const el = document.getElementById("keyRead");
    const b = el?.getBoundingClientRect();
    return {
      // The readout names the key the page is printed in when nothing
      // has been moved, so it is the shift that says so, not the name.
      shift: window.__autopage.keyShift ?? 0,
      key: document.getElementById("keyNow")?.textContent ?? null,
      up: !document.getElementById("keyReadRow")?.hidden,
      onScreen: !!b && b.width > 0 && b.bottom > 0 && b.top < window.innerHeight,
      text: el?.textContent?.trim() ?? null,
    };
  });

  console.log(`\n-- the way back is there before anybody touches the key --`);
  check(!seen.shift,
    `nothing has been moved yet: the page is still in ${JSON.stringify(seen.key)}`);
  check(seen.up, `and the way to a proper reading is already offered: ${seen.up}`);
  check(seen.onScreen && seen.text === "Read this page properly",
    `where it can be read and reached: ${JSON.stringify(seen)}`);
}

// ------------------------------------ the weights are actually reachable --
//
// This is the check that was missing, and its absence cost a morning.
// Every test and every probe was pointed at a copy of the weights on
// disk, so the one fetch the app actually makes was never made by
// anything but a phone — and it failed, because a GitHub release asset
// is served without an `Access-Control-Allow-Origin` header and a
// browser cannot read it. The error a browser gives for that is "Failed
// to fetch", four words with no subject in them.
//
// So: the address the app will ask for, asked for the way the app asks.
// Not the bytes — fifty-seven megabytes through a test is a minute of
// nothing — but the head of it, from the page, through whatever the
// service worker does to it.
{
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  const r = await p.evaluate(async () => {
    const sr = await import("./score-read.js");
    const url = sr.FROM.weights;
    const out = { url, sameOrigin: new URL(url).origin === location.origin };
    try {
      const got = await fetch(url, { mode: "same-origin", headers: { Range: "bytes=0-15" } });
      out.status = got.status;
      const buf = new Uint8Array(await got.arrayBuffer());
      out.bytes = buf.length;
      // An ONNX file is a protobuf whose first field is the ir_version,
      // so it starts with field 1, varint: 0x08.
      out.onnx = buf[0] === 0x08;
    } catch (err) {
      out.threw = String(err?.message ?? err);
    }
    return out;
  });

  console.log(`\n-- the weights are where the app will look for them --`);
  check(r.sameOrigin,
    `asked of this app and not of somebody else's release page: ${r.url}`);
  check(!r.threw && (r.status === 200 || r.status === 206),
    `and the fetch the app makes succeeds: ${r.threw ?? r.status}`);
  check(r.onnx, `on something that is a model: first byte ${r.bytes ? "0x08" : "none"}`);
}

// ------------------------------ and says so when the reading cannot run --
//
// Fifty-seven megabytes have to be fetched the first time. On a church
// hall's guest network, on a phone with no signal, in a tab with no room
// left, that fetch does not happen — and this used to go into the
// diagnostics report and nowhere else, on the grounds that nobody could
// do anything about it. Everything that goes wrong here is a download
// that did not happen, and the first thing a person needs in order to do
// something about it is to be told.
//
// The reading used to fail here on its own, because the runtime came from
// a CDN this browser cannot reach. It no longer does: both the runtime and
// the weights are served by the app. So the failure has to be arranged —
// the weights are pointed somewhere that is not there, which is what a
// half-finished download or a hall with a locked-down network amounts to.
{
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopageReady, { timeout: 20000 });
  await p.evaluate(async () => {
    const sr = await import("./score-read.js");
    sr.FROM.weights = new URL("./model/not-here.onnx", location.href).href;
  });
  // Said yes once, for good, the way somebody would have on a better
  // connection.
  await p.evaluate(() => localStorage.setItem("autopage-model", "yes"));
  await p.setInputFiles("#fileInput", `${process.cwd()}/fixtures/scanned-nocturne.pdf`);
  await p.waitForFunction(() => window.__autopage.picturePages.length > 0, { timeout: 30000 });
  await p.waitForTimeout(800);
  await p.evaluate(() => { window.__autopage.setKeyShift(2); });
  await p.waitForFunction(() => window.__autopage.lastMove.notes > 0, { timeout: 120000 });
  const r = await p.evaluate(() => ({
    up: !document.getElementById("keyReadNote")?.hidden,
    said: document.getElementById("keyReadNote")?.textContent ?? "",
    card: !document.getElementById("readCard")?.hidden,
    moved: window.__autopage.lastMove.notes,
  }));

  console.log(`\n-- and says so when the reading cannot run --`);
  check(!r.card, `the card is not left standing over the page: ${r.card}`);
  check(r.moved > 0, `the page is moved the old way rather than not at all: ${r.moved}`);
  check(r.up && /could not run/.test(r.said),
    `and is told why it was not read: ${JSON.stringify(r.said.trim())}`);
}

// --------------------------------- the mark is cut out, not hunted down --
//
// A photographed stem is a grey hair where the head it holds is black.
// Finding a mark by its ink means choosing a shade that counts as ink,
// and there is no shade that takes the stem without taking the paper.
// Set it at the head and every note comes away from its stem; set it at
// the stem and the flood walks off across the page.
//
// A model does not have a shade. It says what each pixel is, so the
// stem comes with the head because it is part of the same mark, however
// pale it was photographed. This is that difference, on one page, with
// and without a reading — the same notes, the same mover, and the only
// thing changed is whether the mover is told what it is looking at.
{
  const r = await p.evaluate(async () => {
    const sh = await import("/staff-shift.js");
    const SP = 20, TOP = SP * 6, W = Math.round(SP * 30), H = Math.round(SP * 16);
    const make = () => {
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.fillStyle = "#e9e9e9"; g.fillRect(0, 0, W, H);
      const weight = 2;
      const lines = [];
      for (let k = 0; k < 5; k++) {
        const y = TOP + k * SP;
        g.fillStyle = "#333";
        g.fillRect(SP * 2, y - 1, W - SP * 4, weight);
        lines.push({ y, x0: SP * 2, x1: W - SP * 2, weight });
      }
      return { c, g, lines, weight };
    };
    const notes = [];
    for (let k = 0; k < 4; k++) notes.push({ x: SP * (7 + k * 5), y: TOP + SP * 2 });
    const stemTop = TOP - SP * 1.5;
    const draw = (g) => {
      for (const n of notes) {
        // A black head...
        g.fillStyle = "#111";
        g.beginPath();
        g.ellipse(n.x, n.y, SP * 0.62, SP * 0.45, -0.3, 0, Math.PI * 2);
        g.fill();
        // ...on a stem the camera barely caught.
        g.fillStyle = "#c0c0c0";
        g.fillRect(n.x + SP * 0.5, stemTop, 2, n.y - stemTop);
      }
    };
    // What a model would say about it: head and stem are one mark, and
    // the stave is the stave.
    const by = 1;
    const what = new Uint8Array(W * H);
    for (const n of notes) {
      for (let y = Math.round(n.y - SP * 0.5); y <= Math.round(n.y + SP * 0.5); y++) {
        for (let x = Math.round(n.x - SP * 0.7); x <= Math.round(n.x + SP * 0.7); x++) {
          if (y >= 0 && y < H && x >= 0 && x < W) what[y * W + x] = 2;
        }
      }
      for (let y = Math.round(stemTop); y < n.y; y++) {
        for (let x = Math.round(n.x + SP * 0.5); x < Math.round(n.x + SP * 0.5) + 2; x++) {
          if (y >= 0 && y < H && x >= 0 && x < W) what[y * W + x] = 1;
        }
      }
    }
    const lines5 = [];
    for (let k = 0; k < 5; k++) {
      const y = TOP + k * SP;
      for (let x = SP * 2; x < W - SP * 2; x++) {
        for (let d = -1; d <= 1; d++) if (!what[(y + d) * W + x]) what[(y + d) * W + x] = 4;
      }
      lines5.push(y);
    }

    // How much ink stands in the stem's own column, above the stave,
    // after the move. The stem has to arrive with its head; if it is
    // left behind this is the old page's ink and not the new page's.
    const stemInk = (g, n, shift) => {
      const x = Math.round(n.x + SP * 0.5) - 1;
      const y0 = Math.round(stemTop + shift);
      const d = g.getImageData(x, y0, 4, Math.round(SP * 1.2)).data;
      let ink = 0;
      for (let k = 0; k < d.length; k += 4) if (d[k] < 215) ink++;
      return ink;
    };
    const run = (mask) => {
      const { c, g, lines, weight } = make();
      draw(g);
      const staff = { top: TOP, bottom: TOP + 4 * SP, half: SP / 2, space: SP,
        x0: SP * 2, x1: W - SP * 2, lines, weight };
      const was = notes.map((n) => stemInk(g, n, 0));
      const did = sh.carryStaff(g, 1, staff, notes.map((n) => ({ x: n.x, y: n.y })), 1,
        mask ? { mask: { what, w: W, h: H, by } } : {});
      const now = notes.map((n) => stemInk(g, n, -SP / 2));
      return { found: did?.found ?? 0, was, now };
    };
    return { blind: run(false), told: run(true) };
  });

  console.log(`\n-- the mark is cut out by the reading, not hunted for --`);
  const share = (q) => q.now.map((v, i) => Math.round((v / q.was[i]) * 100));
  const blind = share(r.blind), told = share(r.told);
  check(r.told.found === 4, `every note the reading names is carried: ${r.told.found} of 4`);
  check(told.every((k) => k >= 85),
    `and each arrives with the stem it was photographed with: `
    + `${JSON.stringify(told.map((k) => `${k}%`))}`);
  check(blind.some((k) => k < told[0] * 0.8),
    `where hunting by shade leaves it behind: ${JSON.stringify(blind.map((k) => `${k}%`))}`);
}

console.log(failed ? `\n${failed} failed` : "\nthe page moves by the reading it is given");
await b.close();
serving?.close?.();
process.exit(failed ? 1 : 0);
