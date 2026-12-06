// Where Chromium is, worked out rather than written down.
//
// Every tool in here had the path spelled out, down to the build number —
// /opt/pw-browsers/chromium-1194/... — and a new container ships a different
// one. That turns the whole suite red at once, for a reason that has nothing to
// do with the app, on the day you most want to trust it.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["/opt/pw-browsers", "/root/.cache/ms-playwright"];

function find() {
  for (const root of ROOTS) {
    if (!existsSync(root)) continue;
    const builds = readdirSync(root)
      .filter((d) => d.startsWith("chromium-"))
      // Highest build number wins, so a container with two keeps the newer.
      .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    for (const build of builds) {
      for (const rel of ["chrome-linux/chrome", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"]) {
        const path = join(root, build, rel);
        if (existsSync(path)) return path;
      }
    }
  }
  for (const path of ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]) {
    if (existsSync(path)) return path;
  }
  throw new Error("no Chromium found — looked in " + ROOTS.join(", "));
}

export const executablePath = find();

/** The flags a test needs to get past a camera permission prompt. */
export const CAMERA_ARGS = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
];

/**
 * The app, served by whoever is testing it.
 *
 * Every test in here loads http://localhost:8123, and that used to be a
 * separate `python3 -m http.server` somebody had to remember to start. It
 * died between runs all session, and a suite that fails because nothing is
 * listening teaches you nothing about the app. Worse, a stale server serves
 * the *old* app.js, so a fix can appear not to work when it does.
 *
 * So the harness serves it. Importing this module starts a static server on
 * 8123 if nothing is already there, rooted at the repository, and closes it
 * when the test process exits. A server already listening is left alone, so
 * running the suite against something else still works.
 */
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, normalize } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const PORT = 8123;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
  ".task": "application/octet-stream",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

export const serving = await new Promise((done) => {
  const server = createServer((req, res) => {
    // Path only, and never out of the repository: `..` in a URL is a request
    // for somebody else's files.
    let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const path = join(ROOT, normalize(rel));
    if (!path.startsWith(ROOT + "/")) {
      res.writeHead(403).end("no");
      return;
    }
    try {
      const size = statSync(path).size;
      res.writeHead(200, {
        "content-type": TYPES[extname(path)] ?? "application/octet-stream",
        "content-length": size,
        // The service worker is the thing under test in some of these; a
        // cached copy of it would make those tests meaningless.
        "cache-control": "no-store",
      });
      createReadStream(path).pipe(res);
    } catch {
      res.writeHead(404).end("not here");
    }
  });
  server.once("error", (err) => {
    // Already listening: somebody else is serving the app, which is fine.
    if (err.code === "EADDRINUSE") return done("someone else");
    throw err;
  });
  server.listen(PORT, "127.0.0.1", () => {
    // Not holding the process open: the tests decide when they are done.
    server.unref();
    process.once("exit", () => server.close());
    done("ours");
  });
});
