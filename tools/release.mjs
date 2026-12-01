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
import { readFileSync } from "node:fs";

const base = process.argv[2] ?? "origin/main";
const root = new URL("..", import.meta.url).pathname;
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf-8" }).trim();

const SHELL = [
  "index.html", "app.js", "style.css", "qr.js", "transpose.js", "chord-paint.js",
  "share.html", "privacy.html", "manifest.json",
];

const cacheName = (text) => (/const CACHE = "([^"]*)"/.exec(text) ?? [])[1] ?? null;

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

console.log(`shell files changed vs ${base}: ${changed.length ? changed.join(", ") : "none"}`);
console.log(`cache name: ${there} -> ${here}`);

check(Boolean(here), "sw.js names a cache");
if (changed.length) {
  check(here !== there,
    `the cache name moves with the shell (${there} -> ${here})`);
} else {
  check(true, "no shell change, so nothing to bump");
}

console.log(bad ? `${bad} FAILED` : "this is a release a device can actually receive");
process.exit(bad ? 1 : 0);
