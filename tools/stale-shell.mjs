// A cache with the right name and the wrong files in it.
//
// "merge했는데 check for update에서 계속 newest래 그리고 전체적으로
// 옛날버전으로 돌아갔어" — and then, from the same device, the markings file
// would not open and titles were not being read, because those are simply
// what the older release did not have.
//
// Two faults that only together brick a device, which is why nothing caught
// either of them:
//
//   - the shell is served cache-first and never revalidated (that is the
//     point of it), from `caches.match()`, which searches EVERY cache in
//     creation order. One cache the activate sweep failed to remove is
//     enough to serve an older release for ever.
//   - Check for update compared cache *names*. A cache called autopage-v199
//     holding v190's files agrees with the server for ever, so the button
//     said "Already the newest" every time and there was no way out at all.
//
// So: the shell is served from this release's cache alone, install refuses a
// fill that is not the release it belongs to, and the check compares the
// build the page is RUNNING against the one the server publishes — with a
// repair for the state no update can reach.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const buildOf = (t) => (/const BUILD = "([^"]*)"/.exec(t) ?? [])[1] ?? null;
const cacheOf = (t) => (/const CACHE = "([^"]*)"/.exec(t) ?? [])[1] ?? null;

const HERE = buildOf(readFileSync(join(ROOT, "app.js"), "utf-8"));
const CACHE = cacheOf(readFileSync(join(ROOT, "sw.js"), "utf-8"));
const SW_BUILD = buildOf(readFileSync(join(ROOT, "sw.js"), "utf-8"));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

check(SW_BUILD === HERE,
  `sw.js and app.js name the same build: ${SW_BUILD === HERE ? HERE : `${SW_BUILD} / ${HERE}`}`);

// What the server is publishing right now. null means "as it is in the tree".
const serve = { build: null, swBuild: null, cache: null };

const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".pdf": "application/pdf", ".png": "image/png",
  ".svg": "image/svg+xml", ".wasm": "application/wasm", ".task": "application/octet-stream",
};
const server = createServer(async (req, res) => {
  const path = join(ROOT, normalize(decodeURI(req.url.split("?")[0])));
  try {
    let body = await readFile(path.endsWith("/") ? join(path, "index.html") : path);
    if (path.endsWith("app.js") && serve.build) {
      body = Buffer.from(body.toString()
        .replace(/const BUILD = "[^"]*";/, `const BUILD = "${serve.build}";`));
    }
    if (path.endsWith("sw.js")) {
      let text = body.toString();
      if (serve.swBuild) text = text.replace(/const BUILD = "[^"]*";/, `const BUILD = "${serve.swBuild}";`);
      if (serve.cache) text = text.replace(/const CACHE = "[^"]*";/, `const CACHE = "${serve.cache}";`);
      body = Buffer.from(text);
    }
    res.writeHead(200, {
      "content-type": TYPES[extname(path)] ?? "application/octet-stream",
      "cache-control": "max-age=3",
      etag: `"${createHash("sha1").update(body).digest("hex").slice(0, 16)}"`,
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
await new Promise((r) => server.listen(8134, r));
const SITE = "http://localhost:8134/index.html";

const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
const A = (fn, arg) => p.evaluate(fn, arg);
const running = () => A(() => window.__autopage.BUILD ?? null);
const controlled = () =>
  p.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 30000 });

await p.goto(SITE, { waitUntil: "networkidle" });
await controlled();
await p.waitForTimeout(500);
check(await running() === HERE, `the device starts on this release: ${await running()}`);

// --- An older cache must not be able to answer for the shell -------------
//
// The shell is cache-first and never revalidated, so whichever cache answers
// IS the app. `caches.match()` answers from any of them. Here a shell file is
// taken out of this release's cache and a doctored copy put in an older one:
// unscoped, the worker serves the doctored copy and the app is quietly a
// different app.
const fromOld = await A(async (name) => {
  const mine = await caches.open(name);
  await mine.delete("./tempo.js");
  const old = await caches.open("autopage-v1-pretend");
  await old.put("./tempo.js", new Response("/* THE OLD RELEASE */",
    { headers: { "content-type": "text/javascript" } }));
  const got = await (await fetch("./tempo.js")).text();
  await caches.delete("autopage-v1-pretend");
  return got.slice(0, 40);
}, CACHE);
check(!/THE OLD RELEASE/.test(fromOld),
  `an older cache cannot answer for the shell: ${JSON.stringify(fromOld)}`);

// --- A fill that is not this release must fail, not be stored ------------
//
// The stale-edge case. `cache: "reload"` gets past the browser's HTTP cache
// but not past the CDN, which keeps its own ten minutes — so a worker can
// install inside that window and fill a brand new cache with the files from
// before the push. A fill that is WRONG is worse than one that FAILS: a
// failed install leaves the working old worker in charge, while a wrong one
// takes over under the right name and nothing afterwards can tell.
//
// Served here as a new cache name over an old app.js, which is exactly what
// a stale edge looks like from inside the worker.
serve.cache = "autopage-vstale";
serve.swBuild = "9999-99-99x never published";
const stale = await p.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  await reg.update().catch(() => {});
  // Long enough for an install to run and fail.
  for (let i = 0; i < 60; i++) {
    if (reg.waiting || reg.active?.state === "redundant") break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const keys = await caches.keys();
  return { keys, waiting: Boolean(reg.waiting) };
});
check(!stale.keys.includes("autopage-vstale"),
  `a stale fill is refused rather than stored: ${JSON.stringify(stale.keys)}`);
check(stale.keys.includes(CACHE), "and this release's cache is still there");
await p.reload({ waitUntil: "networkidle" });
await controlled();
check(await running() === HERE,
  `so the device stays on the release that works: ${await running()}`);

// --- The right name over the wrong release, and the way out --------------
//
// The reported state, built the way it actually happens: the server and the
// worker are the same release, and the cache holds an older app.js. By cache
// name everything agrees, so `update()` has nothing to do — the script up
// there is the one already installed — and a check that compares names says
// "Already the newest" for ever.
//
// Only the BUILD string is changed in the cached copy. An older release is
// older in a hundred ways and none of them is the point: what is under test
// is whether a device can tell that what it is running is not what is
// published, and get out of it.
const STALE = "2026-01-01a a release left behind in the cache";
serve.cache = null;
serve.build = null;
serve.swBuild = null;
await A(async ({ name, stale }) => {
  const c = await caches.open(name);
  const text = await (await c.match("./app.js")).text();
  await c.put("./app.js", new Response(
    text.replace(/const BUILD = "[^"]*";/, `const BUILD = "${stale}";`),
    { headers: { "content-type": "text/javascript" } }
  ));
}, { name: CACHE, stale: STALE });

await p.reload({ waitUntil: "networkidle" });
await controlled();
await p.waitForTimeout(500);
// The premise. Everything below is about a device running something other
// than what is published, so if the poisoning had not taken this would be
// testing a healthy device and passing for the wrong reason.
check(await running() === STALE,
  `the device is running the older release out of its cache: ${await running()}`);

const seen = await A(() => window.__autopage.whichCaches());
check(seen.ours === CACHE && seen.theirs === CACHE,
  `the cache names agree, as they did on the phone: ${seen.ours} / ${seen.theirs}`);
check(seen.same === false && seen.poisoned === true,
  `and it is still not the newest: ${JSON.stringify({ same: seen.same, poisoned: seen.poisoned })}`);

// The button a player presses, not the repair underneath it.
await p.click("#setupToggle").catch(() => {});
await p.waitForTimeout(200);
const back = p.waitForNavigation({ timeout: 180000 }).catch(() => null);
await p.evaluate(() => document.getElementById("reloadBtn").click());
await back;
await controlled();
await p.waitForTimeout(800);
check(await running() === HERE,
  `and Check for update puts it back on the published release: ${await running()}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
server.close();
console.log(bad ? `${bad} FAILED` : "a cache with the right name cannot hold the wrong release");
process.exit(bad || errs.length ? 1 : 0);
