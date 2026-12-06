// Where a player's own recordings will live, and the upgrade that makes room.
//
// No recording yet. This is the shape the takes arrive into, built first and
// on its own, because one part of it can lose somebody's Sunday: the database
// goes from version 1 to version 2, and version 1 created its store
// unconditionally. That line is fine exactly once. On the way to 2 it throws
// ConstraintError, the upgrade transaction aborts, and the database stays at
// version 1 — which for a player with a set loaded means the app cannot open
// its own storage, at the stand, with no way back.
//
// The idea the shape is for: the pin's position on the score is the identity
// of the passage. No name to type and none to get wrong. Takes made at bar 33
// in November and at bar 33 in December hang off the same pin and play one
// after the other — improvement heard in place. Which means a pin has to stay
// the same pin when it is dragged off the notes, and that is why it now has
// an id of its own rather than being known by where it is.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);

// --- A version 1 database, with a score in it ---------------------------
//
// Made exactly as the old app made it, before the page has run, so the
// upgrade below is the real one and not a fresh database wearing its name.
// app.js is kept out of this first load on purpose. Letting it run would
// open the database at version 2 before the seed, and a deleteDatabase is
// blocked while anything holds a connection — so the seed would be writing
// into the very thing it is supposed to be creating from scratch.
await p.route("**/app.js", (route) => route.abort());
await p.goto("http://localhost:8123/index.html", { waitUntil: "domcontentloaded" });
const seeded = await A(() => new Promise((done, fail) => {
  indexedDB.deleteDatabase("autopage").onsuccess = () => {
    const req = indexedDB.open("autopage", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("scores");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("scores", "readwrite");
      const st = tx.objectStore("scores");
      st.put({ name: "Old Song.pdf", bytes: new Uint8Array([1, 2, 3, 4]) }, "deadbeef");
      st.put("deadbeef", "last");
      tx.oncomplete = () => { db.close(); done(true); };
      tx.onerror = () => fail(tx.error);
    };
    req.onerror = () => fail(req.error);
  };
}));
check(seeded === true, "a version 1 database with a score in it");

// Now let the app open it, which is the upgrade.
await p.unroute("**/app.js");
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.waitForFunction(() => Boolean(window.__autopage), { timeout: 20000 });

const after = await A(() => new Promise((done) => {
  const req = indexedDB.open("autopage");
  req.onsuccess = () => {
    const db = req.result;
    const tx = db.transaction("scores", "readonly");
    const got = tx.objectStore("scores").get("deadbeef");
    got.onsuccess = () => done({
      version: db.version,
      stores: [...db.objectStoreNames].sort(),
      score: got.result?.name ?? null,
      bytes: got.result?.bytes?.length ?? 0,
    });
  };
}));

check(after.version === 2, `the database is upgraded: version ${after.version}`);
check(JSON.stringify(after.stores) === JSON.stringify(["scores", "takes"]),
  `with both stores: ${after.stores.join(", ")}`);
// The one that matters.
check(after.score === "Old Song.pdf" && after.bytes === 4,
  `and the score that was already in it is untouched: ${after.score}, ${after.bytes} bytes`);
check(errs.length === 0, `and nothing threw on the way: ${errs.join(" | ") || "clean"}`);

// --- Pins have an identity of their own ---------------------------------
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// A pin written the old way, with no id, as every pin on every device is.
await A(() => {
  const id = window.__autopage.state.scoreId;
  localStorage.setItem(`autopage-cues:${id}`,
    JSON.stringify([{ p: 1, x: 0.5, y: 0.5, url: "https://example.com/a.mp3?t=67" }]));
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });

const gained = await A(() => window.__autopage.cues[0]);
check(Boolean(gained?.id), `a pin made before ids were a thing gets one: ${gained?.id}`);

// And it has to stick. An id handed out fresh on every load is no id at all,
// and every take made yesterday would belong to nobody today.
const stored = await A(() => {
  const id = window.__autopage.state.scoreId;
  return JSON.parse(localStorage.getItem(`autopage-cues:${id}`))[0].id;
});
check(stored === gained.id, "written down rather than invented again each time");

await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });
check(await A(() => window.__autopage.cues[0].id) === gained.id,
  "and it is the same pin the next time the score is opened");

// Dragged off the notes, it must still be the same pin — otherwise the
// feature added so a pin could be moved would orphan everything on it.
const pin = p.locator(".cue").first();
const box = await pin.boundingBox();
await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await p.mouse.down();
for (let i = 1; i <= 6; i++) await p.mouse.move(box.x + box.width / 2 - i * 15, box.y + box.height / 2 - i * 8);
await p.mouse.up();
const moved = await A(() => window.__autopage.cues[0]);
check(moved.id === gained.id && moved.x < 0.5,
  `moving a pin does not make it a different pin: ${moved.id} at x ${moved.x.toFixed(3)}`);

// --- Takes hang off the pin ---------------------------------------------
const kept = await A(async (pinId) => {
  const a = window.__autopage;
  await a.addTake({ pinId, at: Date.UTC(2026, 10, 24), bpm: 60 });
  await a.addTake({ pinId, at: Date.UTC(2026, 11, 1), bpm: 68 });
  await a.addTake({ pinId, at: Date.UTC(2026, 11, 6), bpm: 84 });
  const all = await a.takesFor(pinId);
  return all.map((t) => ({ at: t.at, bpm: t.bpm }));
}, gained.id);
check(kept.length === 3, `takes are kept against the pin: ${kept.length}`);
check(kept.map((t) => t.bpm).join(",") === "60,68,84",
  `oldest first, which is the order improvement reads in: ${kept.map((t) => t.bpm).join(" -> ")}`);
check(await A(() => window.__autopage.cues[0].takes) === 3,
  "and the pin knows how many it has, without a database read to draw the page");

// They belong to this pin, not to the score at large: a second pin has none.
const other = await A(async () => {
  const a = window.__autopage;
  a.cues.push({ id: "pin-two", p: 1, x: 0.2, y: 0.2, url: "https://example.com/b.mp3" });
  return (await a.takesFor("pin-two")).length;
});
check(other === 0, "a different pin has its own, which is what makes position the identity");

// --- Survives the score being closed and opened -------------------------
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });
const back = await A(async () => {
  const a = window.__autopage;
  return (await a.takesFor(a.cues[0].id)).map((t) => t.bpm);
});
check(back.join(",") === "60,68,84", `and come back with the score: ${back.join(" -> ")}`);

// --- The cap, and what it must never throw away -------------------------
const capped = await A(async (pinId) => {
  const a = window.__autopage;
  const first = (await a.takesFor(pinId))[0];
  first.star = true;
  await a.addTake({ pinId, at: first.at, bpm: first.bpm }); // replaced below
  await a.dropTake((await a.takesFor(pinId)).pop().id);
  // Star the oldest, then bury it under far more than the cap.
  const all = await a.takesFor(pinId);
  all[0].star = true;
  await new Promise((done) => { const r = indexedDB.open("autopage"); r.onsuccess = () => {
    const tx = r.result.transaction("takes", "readwrite");
    tx.objectStore("takes").put(all[0]);
    tx.oncomplete = done;
  }; });
  for (let i = 0; i < a.takesPerPin + 6; i++) {
    await a.addTake({ pinId, at: Date.UTC(2027, 0, 1) + i * 1000, bpm: 90 + i });
  }
  const left = await a.takesFor(pinId);
  return { count: left.length, starred: left.filter((t) => t.star).length, oldest: left[0].bpm };
}, gained.id);
check(capped.count <= (await A(() => window.__autopage.takesPerPin)) + 1,
  `a pin does not grow without limit: ${capped.count} takes`);
check(capped.starred === 1 && capped.oldest === 60,
  `and a starred take is never the one thrown away: oldest kept is ${capped.oldest} BPM`);

// --- A pin with no link, only takes, still belongs on the page ----------
//
// The loader used to require a playable address, which would have deleted
// every pin that holds only the player's own playing — the whole point of
// this.
await A(() => {
  const id = window.__autopage.state.scoreId;
  const cues = JSON.parse(localStorage.getItem(`autopage-cues:${id}`));
  localStorage.setItem(`autopage-cues:${id}`, JSON.stringify(
    [{ id: "mine", p: 1, x: 0.3, y: 0.7, takes: 2 }, ...cues]));
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });
check(await A(() => window.__autopage.cues.some((c) => c.id === "mine")),
  "a pin holding only the player's own takes survives being loaded");
check(await A(() => !("url" in window.__autopage.cues.find((c) => c.id === "mine"))),
  "with no address, because it never had one");

console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad || errs.length ? 1 : 0);
