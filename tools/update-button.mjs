// Can a home-screen app pick up a new version without being force quit?
//
// Installed to the home screen there is no address bar, so no reload button and
// no way to ask for one. The only route was the app switcher, which is obscure
// enough that in practice a new version simply never arrives.
//
// This serves the app from a directory it can edit between loads, so the
// "update" is a real one: change a file on the server, press the button, and
// see whether the running app is now the new one.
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

let patchBuild = null; // when set, app.js is served with this build string
const server = createServer(async (req, res) => {
  const path = join(ROOT, normalize(decodeURI(req.url.split("?")[0])));
  try {
    let body = await readFile(path.endsWith("/") ? join(path, "index.html") : path);
    // A release moves the worker's cache name too. It has to: the shell is
    // served from one cached snapshot, so a new worker is what delivers a new
    // version, and a new worker is what a changed sw.js makes. Patching only
    // the build string describes a deploy that cannot reach anybody — which
    // tools/release.mjs now refuses to let out of the door.
    // The worker carries the build string too, and refuses to store a fill
    // that is not the release it belongs to. A test that publishes a new
    // app.js under an old sw.js is publishing a release that cannot exist —
    // tools/release.mjs refuses it — so both move together here.
    if (patchBuild && path.endsWith("sw.js")) {
      body = Buffer.from(
        body
          .toString()
          .replace(/const BUILD = "[^"]*";/, `const BUILD = "${patchBuild}";`)
          .replace(/const CACHE = "[^"]*";/, `const CACHE = "autopage-${patchBuild.replace(/\W+/g, "-")}";`)
      );
    }
    if (patchBuild && path.endsWith("app.js")) {
      body = Buffer.from(
        body.toString().replace(/const BUILD = "[^"]*";/, `const BUILD = "${patchBuild}";`)
      );
    }
    // Like GitHub Pages: ten minutes of browser caching. Without this the
    // test served everything fresh and never saw the bug it exists for —
    // the worker fetches through the HTTP cache like anything else, so
    // "network first" can still be answered by a ten-minute-old copy.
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
await new Promise((r) => server.listen(8132, r));

const b = await chromium.launch({ executablePath });
// No address bar and no reload affordance of its own, the way the home screen
// runs it.
const ctx = await b.newContext({ viewport: { width: 834, height: 1194 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage();

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

await p.goto("http://localhost:8132/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${ROOT}fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
// The report rather than the panel: the panel does not carry it any more.
const buildOf = () => p.evaluate(() => (window.__autopage.diagText().match(/build (\S+)/) || [])[1]);
const before = await buildOf();
console.log(`     running build ${before}`);

await p.evaluate(() => window.__autopage.showMenu("setup"));
check(await p.locator("#reloadBtn").isVisible(), "the update button is there to press");

// --- pressed when there is nothing to get --------------------------------

// It used to reload regardless, so a press that correctly found nothing was
// identical on screen to a press that failed: the app blinked and came back
// the same. That is how "press it twice" becomes the way to use the button.
await p.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 20000 });
{
  const was = await p.evaluate(() => {
    window.__reloaded = false;
    window.addEventListener("beforeunload", () => { window.__reloaded = true; });
    return window.__autopage.state.pageCount;
  });
  await p.click("#reloadBtn");
  await p.waitForFunction(
    () => /newest|Check for update/.test(document.getElementById("reloadBtn").textContent),
    { timeout: 30000 });
  const said = await p.textContent("#reloadBtn");
  check(/newest/i.test(said), `with nothing new, the button says so: "${said}"`);
  check(!(await p.evaluate(() => window.__reloaded)),
    "and does not reload, because the app is already the version it would reload into");
  check((await p.evaluate(() => window.__autopage.state.pageCount)) === was,
    "so the score is not disturbed either");
  // The report rather than the panel: what a check found is a record, and
  // the records are off the screen now and still in Copy diagnostics.
  const report = await p.evaluate(() => window.__autopage.diagText());
  check(/last update check:.*same/.test(report),
    `and the report says what it found: "${(report.match(/last update check: [^\n]*/) || [])[0]}"`);
  await p.waitForFunction(
    () => document.getElementById("reloadBtn").textContent === "Check for update" &&
          !document.getElementById("reloadBtn").disabled,
    { timeout: 15000 });
  check(true, "and it goes back to being a button");
}

// --- and now ship one ------------------------------------------------------

patchBuild = "test-build-2";

// Measured, not merely waited for.
//
// This used to wait thirty seconds and crash when the press took longer,
// which it could: the handler's waits were independent and added up to
// forty-six seconds in the worst case. A timeout is a terrible way to be
// told that — it reads as "the update button is broken" when the truth is
// "the update button is slow", and the two want opposite fixes.
//
// So the wait is generous and the *budget* is the assertion.
const pressed = Date.now();
await Promise.all([
  p.waitForNavigation({ waitUntil: "load", timeout: 60000 }),
  p.click("#reloadBtn"),
]);
const took = Date.now() - pressed;
check(took < 25000,
  `the press reloads within the budget it promises: ${(took / 1000).toFixed(1)}s`);
await p.waitForFunction(() => window.__autopage.state.pageCount > 0, { timeout: 20000 });
const after = await buildOf();
check(after === "test-build-2", `after pressing it, the running build is ${after} (was ${before})`);

// And the score it was on is still there — an update must not cost the session.
const state = await p.evaluate(() => ({ page: window.__autopage.state.page, pages: window.__autopage.state.pageCount }));
check(state.pages === 4, `the score survived the update: ${JSON.stringify(state)}`);

await b.close();
server.close();
console.log(bad ? `${bad} FAILED` : "a new version arrives without force quitting");
process.exit(bad ? 1 : 0);
