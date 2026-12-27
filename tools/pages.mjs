// Every page this site serves has to be in the worker's list.
//
// The worker treats every navigation as the shell, and a navigation it has
// no copy of is answered with index.html. That is right for a deep link into
// the app and wrong for a page of its own: the page does not 404, it does not
// error, the app simply opens instead. The file sits on the server answering
// 200 to anything without a worker in front of it, which is why it looks like
// the page was never deployed.
//
// It has now happened twice — mic-check.html, then staff.html, reported as
// "오선지 쪽은 하나도 안 변하고 있음" — so it is a rule rather than a memory.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sw = readFileSync(join(root, "sw.js"), "utf8");
const listed = new Set(
  (sw.match(/const ASSETS = \[[\s\S]*?\n\];/)?.[0] ?? "")
    .match(/"\.\/[^"]*"/g)?.map((s) => s.slice(3, -1)) ?? []);

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

check(listed.size > 10, `the worker's list was found and read: ${listed.size} files`);

for (const file of readdirSync(root).filter((f) => f.endsWith(".html")).sort()) {
  check(listed.has(file),
    `${file} is in the worker's list, so opening it opens it`);
}

// And what each page imports, and what those import, all the way down.
//
// A module's own imports count as much as the page's. staff-shift.js grew an
// import of scan.js and nothing here noticed, because the check stopped at
// the page: a shell with a hole in it, offline, on a Sunday.
const importsOf = (text) =>
  [...text.matchAll(/from\s+"\.\/([^"]+)"/g)].map((m) => m[1]).filter((d) => !d.startsWith("vendor/"));

for (const file of readdirSync(root).filter((f) => f.endsWith(".html"))) {
  const seen = new Set();
  const walk = (from, deps) => {
    for (const dep of deps) {
      check(listed.has(dep), `${file} needs ${dep} (via ${from}), and ${dep} is in the list`);
      if (seen.has(dep)) continue;
      seen.add(dep);
      walk(dep, importsOf(readFileSync(join(root, dep), "utf8")));
    }
  };
  walk(file, importsOf(readFileSync(join(root, file), "utf8")));
}

console.log(bad ? `\n${bad} failed` : "\nevery page can be opened");
process.exit(bad ? 1 : 0);
