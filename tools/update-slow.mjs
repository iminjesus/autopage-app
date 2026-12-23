// One press, on a connection that is not a loopback.
//
//     merge하고 계속해서 2번 check for update를 눌러야 update반영되고 있음
//
// `update-button.mjs` presses once and the new version arrives, and it has
// always passed — over localhost, where a request costs nothing. A phone on
// a church wifi is not localhost. The shell is three megabytes in twenty-six
// files, the worker fetched them one after another, and the handler gave the
// whole operation twenty seconds; past that it reloaded anyway, into the old
// worker, tearing down the install it had just started. The second press
// found the work already done and looked like the button finally working.
//
// So this is the same test with latency on every request, which is the only
// thing the real case has that the old one did not.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".pdf": "application/pdf", ".png": "image/png",
  ".svg": "image/svg+xml", ".wasm": "application/wasm", ".task": "application/octet-stream",
};

/** What a request costs before a byte of it comes back. */
const LAG_MS = 1200;

let patchBuild = null;
let lag = 0;
let served = 0;

const server = createServer(async (req, res) => {
  const path = join(ROOT, normalize(decodeURI(req.url.split("?")[0])));
  if (lag) await new Promise((r) => setTimeout(r, lag));
  served++;
  try {
    let body = await readFile(path.endsWith("/") ? join(path, "index.html") : path);
    if (patchBuild && path.endsWith("app.js")) {
      body = Buffer.from(
        body.toString().replace(/const BUILD = "[^"]*";/, `const BUILD = "${patchBuild}";`)
      );
    }
    // The worker carries the build string too, and refuses to store a fill
    // that is not the release it belongs to. A test that publishes a new
    // app.js under an old sw.js is publishing a release that cannot exist —
    // tools/release.mjs refuses it — so both move together here.
    if (patchBuild && path.endsWith("sw.js")) {
      body = Buffer.from(
        body
          .toString()
          .replace(/const BUILD = "[^"]*";/, `const BUILD = "${patchBuild}";`)
          .replace(/const CACHE = "[^"]*";/, `const CACHE = "autopage-slowtest";`)
      );
    }
    res.writeHead(200, {
      "content-type": TYPES[extname(path)] ?? "application/octet-stream",
      "cache-control": "max-age=600",
      etag: `"${Buffer.byteLength(body)}-${patchBuild ?? "base"}"`,
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
await new Promise((r) => server.listen(8134, r));

const b = await chromium.launch({ executablePath });
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage();

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

// Loaded and installed at full speed; the latency starts afterwards, because
// what is being measured is the update, not the first run.
await p.goto("http://localhost:8134/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${ROOT}fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
await p.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 20000 });

const buildOf = () => p.evaluate(
  () => (document.getElementById("diag").textContent.match(/build (\S+)/) || [])[1]);
const before = await buildOf();
console.log(`     running build ${before}`);

// Ship a new version, and make the connection cost what a connection costs.
patchBuild = "slow-build-2";
lag = LAG_MS;
served = 0;

await p.evaluate(() => window.__autopage.showMenu("setup"));
check(await p.locator("#reloadBtn").isVisible(), "the update button is there to press");

const pressed = Date.now();
await Promise.all([
  p.waitForNavigation({ waitUntil: "load", timeout: 180000 }),
  p.click("#reloadBtn"),
]);
const took = Date.now() - pressed;
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 60000 });

const after = await buildOf();
console.log(`     ${served} requests served at ${LAG_MS}ms each, press took ${(took / 1000).toFixed(1)}s`);
check(after === "slow-build-2",
  `ONE press is enough on a slow connection: build is ${after} (was ${before})`);

const state = await p.evaluate(
  () => ({ page: window.__autopage.state.page, pages: window.__autopage.state.pageCount }));
check(state.pages === 4, `and the score survived it: ${JSON.stringify(state)}`);

await b.close();
server.close();
console.log(bad ? `\n${bad} FAILED` : "\none press is enough");
process.exit(bad ? 1 : 0);
