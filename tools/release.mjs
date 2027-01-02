// A shell change that does not bump the cache name never reaches anybody.
//
// The worker serves the app shell from one cached snapshot, so a new release
// only lands when a new worker installs — and a new worker only installs when
// sw.js itself changes. Edit app.js, forget the cache name, and the deploy is
// silent: the files are on the server, every device keeps the old ones, and
// Check for update truthfully reports that there is nothing new.
//
// So this compares the working tree against the branch it will be pushed to.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const base = process.argv[2] ?? "origin/main";
const root = new URL("..", import.meta.url).pathname;
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf-8" }).trim();

// Read off the worker rather than written out again here.
//
// There were two lists, and they drifted: export-pdf.js was added to the
// worker's cache and not to this one, so a change to it would have passed
// this check, shipped without a new cache name, and been served from the old
// snapshot for ever. A second list of the same thing is a second thing to
// forget.
const SHELL = (() => {
  const sw = readFileSync(join(root, "sw.js"), "utf-8");
  const block = /const ASSETS = \[([\s\S]*?)\]/.exec(sw);
  if (!block) throw new Error("sw.js has no ASSETS list to read");
  return [...block[1].matchAll(/"\.\/([^"]*)"/g)]
    .map((m) => m[1])
    .filter(Boolean); // "./" is the page, not a file
})();

const cacheName = (text) => (/const CACHE = "([^"]*)"/.exec(text) ?? [])[1] ?? null;
const buildName = (text) => (/const BUILD = "([^"]*)"/.exec(text) ?? [])[1] ?? null;

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

let changed = [];
try {
  changed = git("diff", "--name-only", base, "--", ...SHELL).split("\n").filter(Boolean);
} catch (err) {
  console.log(`(cannot compare against ${base}: ${err.message.split("\n")[0]})`);
  process.exit(0);
}

const here = cacheName(readFileSync(new URL("../sw.js", import.meta.url), "utf-8"));
let there = null;
try {
  there = cacheName(git("show", `${base}:sw.js`));
} catch {
  there = null;
}

const buildHere = buildName(readFileSync(new URL("../app.js", import.meta.url), "utf-8"));
let buildThere = null;
try {
  buildThere = buildName(git("show", `${base}:app.js`));
} catch {
  buildThere = null;
}

console.log(`shell files changed vs ${base}: ${changed.length ? changed.join(", ") : "none"}`);
console.log(`cache name: ${there} -> ${here}`);
console.log(`build:      ${buildThere} -> ${buildHere}`);

check(Boolean(here), "sw.js names a cache");

// The two have to be the same string, because the worker compares what it
// fetched against its own BUILD before it stores anything, and the page
// compares the server's BUILD against the one it is running. Out of step,
// every install fails and every check reads as a stale shell — so this is
// the one duplication in the shell that has to be checked rather than
// trusted.
const swBuild = buildName(readFileSync(new URL("../sw.js", import.meta.url), "utf-8"));
console.log(`sw build:   ${swBuild}`);
check(swBuild === buildHere,
  `sw.js and app.js name the same build (${swBuild} / ${buildHere})`);
if (changed.length) {
  check(here !== there,
    `the cache name moves with the shell (${there} -> ${here})`);
  // Not cosmetic: it is what the diagnostics line reports, what tells someone
  // on a stand which version they are actually running, and what the upgrade
  // test uses to tell two releases apart. Left alone it reports the last one.
  check(buildHere !== buildThere,
    `and so does the build (${buildThere} -> ${buildHere})`);
} else {
  check(true, "no shell change, so nothing to bump");
}

// ------------------------------------------ the server keeps every file --
//
// GitHub Pages runs Jekyll, and Jekyll leaves out every file whose name
// begins with an underscore. Four of the writer's files are called
// `__init__.py`, so four files the app asks for came back as the "page
// not found" page, were written to disk under their .py names, and broke
// two minutes later inside Python with a complaint about a decimal
// literal in a stylesheet. Nothing in the tests could see it: the test
// server serves what is on disk, and what is on disk was right.
//
// `.nojekyll` at the root turns all of that off. It is one empty file and
// nothing else depends on it, which is exactly the kind of file that gets
// deleted by somebody tidying up, so it is checked here instead of hoped
// for.
/**
 * Every module parses as a module.
 *
 * `node --check` reads a .js file as a script, and a script is allowed
 * things a module is not. A block left where a `try` had been — `{ … }
 * finally { … }` — passed `node --check` without a word and would have
 * broken the app on the first person to open it.
 */
let broken = 0;
for (const f of git("ls-files").split("\n").filter((x) => x.endsWith(".js"))) {
  if (f.startsWith("vendor/")) continue;
  try {
    execFileSync(process.execPath, ["--input-type=module", "--check"],
      { input: readFileSync(join(root, f)), stdio: ["pipe", "pipe", "pipe"] });
  } catch (err) {
    broken++;
    const said = String(err.stderr ?? "").split("\n")
      .find((l) => /Error:/.test(l))?.trim();
    check(false, `${f} parses as a module — ${said ?? "it does not"}`);
  }
}
if (!broken) check(true, "every module of ours parses as one");

const hidden = git("ls-files").split("\n")
  .filter((f) => f && f.split("/").some((part) => part.startsWith("_")));
if (hidden.length) {
  check(existsSync(join(root, ".nojekyll")),
    `.nojekyll is there, or Jekyll drops ${hidden.length} file`
    + `${hidden.length === 1 ? "" : "s"} (${hidden[0]}${hidden.length > 1 ? ", …" : ""})`);
} else {
  check(true, "no file the server would hide");
}

console.log(bad ? `${bad} FAILED` : "this is a release a device can actually receive");
process.exit(bad ? 1 : 0);
