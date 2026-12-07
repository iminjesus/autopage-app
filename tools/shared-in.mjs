// How a phone opens an attachment somebody mailed it.
//
// Measured on the device, build 2026-12-07b: the markings were emailed, the
// attachment was tapped, and the app list did not contain Volti. The reason
// is not the extension — the same phone reported every type as shareable —
// it is that the File Handling API (`file_handlers` + `launchQueue`) has
// never shipped on Android. No extension makes a web app appear in that
// list, so changing `.txt` to `.volti` would have been another round of
// guessing at a thing that cannot work.
//
// Android's route runs the other way: not "open with", but "share to".
// `share_target` puts Volti in the share sheet, the sheet POSTs the file to
// an address inside the app's scope, and — because there is no server and
// there must not need to be one — the service worker answers that POST
// itself: it unpacks the body, parks the files in a cache, and redirects to
// the app, which collects them.
//
// WHAT THIS TEST CANNOT SEE, and the honest reason:
//
//   Service worker `fetch` does not work in this container. Measured, not
//   assumed: a worker installs, `caches.open` and `cache.put` both answer in
//   a millisecond, and every `fetch` from inside the worker hangs until it is
//   timed out — with and without --no-sandbox, with and without a proxy, on
//   this branch and on the commit before it. So the worker never finishes
//   `install`, and the half that unpacks the POST cannot be driven from here.
//
//   That half works on the phone, where the offline cache it fills is what
//   holds a Sunday service together. But nothing below proves it. The two
//   ends are checked instead: that the manifest asks for the share in the
//   exact shape sw.js reads, and that the app collects what it finds parked.
//   Green here does not mean the share works; it means neither end has
//   drifted from the other.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { readFileSync } from "node:fs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);

console.log("note  the service worker's own POST handling is not exercised here —");
console.log("note  worker fetch hangs in this container. See the header.");

// --- The manifest asks, in the shape the worker reads --------------------
//
// These are two files that have to agree and no running code to notice when
// they do not: rename the field in the manifest and the share sheet still
// offers Volti, the POST still arrives, and `form.getAll` reads an empty
// list. The player taps their teacher's name and nothing whatever happens.
const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf-8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf-8");
const target = manifest.share_target ?? {};

check(target.method === "POST" && target.enctype === "multipart/form-data",
  `the share sheet is asked for a file: ${target.method} ${target.enctype}`);
check(typeof target.action === "string" && !/^(\/|https?:)/.test(target.action),
  `at an address inside the app's own scope: ${target.action}`);

const field = target.params?.files?.[0]?.name;
check(Boolean(field) && sw.includes(`form.getAll("${field}")`),
  `and under a field name the worker actually reads: "${field}"`);

const path = new URL(target.action, "http://x/autopage-app/").pathname;
// Read the worker's own test out of its source rather than restating it
// here: a check that repeats the string it is checking passes whatever
// either file says, which is exactly the drift it exists to catch.
const answers = sw.match(/url\.pathname\.endsWith\("([^"]+)"\)/);
check(Boolean(answers) && path.endsWith(answers[1]),
  `the worker answers the address the manifest gives: ${path} vs ${answers?.[1]}`);

const takes = target.params?.files?.[0]?.accept ?? [];
check(takes.includes(".txt") && takes.includes(".pdf"),
  `markings and scores both: ${takes.join(" ")}`);

// The parcel must survive an update activating at the wrong moment, or a
// file is shared in, the worker updates, and the parcel is swept away
// between the POST and the page.
check(/k !== SHARED_CACHE/.test(sw),
  "and the activate sweep leaves a parcel in transit alone");

// --- The app collects what it finds parked ------------------------------
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

const sent = await A(() => {
  const a = window.__autopage;
  a.marks.set(2, [{ c: "#d4303a", w: 0.0032, p: [0.2, 0.3, 0.4, 0.35] }]);
  const file = a.marksFile("Teacher");
  a.marks.set(2, []);              // the pupil's copy, before anything arrives
  return { text: JSON.stringify(file), score: file.score.id };
});

// Parked exactly as the worker parks it: the name in the last path segment,
// percent-encoded, with the type it was shared under. The name is the only
// thing that tells markings from a score, so its shape is the contract
// between the two halves.
await A(async ({ text }) => {
  const cache = await caches.open("autopage-shared");
  const where = new URL(
    `./shared-in/${Date.now()}-0/${encodeURIComponent("Menuet in G markings.txt")}`,
    location.href
  ).href;
  await cache.put(
    new Request(where),
    new Response(new Blob([text]), { headers: { "content-type": "text/plain" } })
  );
}, sent);

// A fresh navigation, as the worker's redirect makes. The score comes back
// from storage first and the parcel is opened after it — collecting first is
// the failure that tells a pupil their teacher's markings are for another
// file, which is how somebody decides the app is broken.
await p.goto("http://localhost:8123/index.html?shared=1", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.marks?.get(2)?.length > 0, { timeout: 30000 })
  .catch(() => {});

const landed = await A(() => {
  const a = window.__autopage;
  return {
    score: a.state.scoreId,
    page2: (a.marks.get(2) ?? []).map((st) => st.s ?? null),
    authors: a.marksAuthors(),
    said: document.getElementById("progress")?.textContent ?? "",
    search: location.search,
  };
});
check(landed.score === sent.score, "the score it was addressed to is the one that is open");
check(landed.page2.length === 1, `the markings landed: ${landed.page2.length} on page 2`);
check(landed.page2[0] === "Teacher", `tagged with who wrote them: ${landed.page2[0]}`);
check(!/different score|different file|could not/i.test(landed.said),
  `and nobody was told it failed: "${landed.said}"`);
check(!/shared/.test(landed.search), `the address is tidied up after: "${landed.search}"`);

// Collected means gone. A parcel left parked is the same markings arriving
// again at every launch for ever, which is worse than never arriving.
const left = await A(async () => (await (await caches.open("autopage-shared")).keys()).length);
check(left === 0, `the parcel is not collected twice: ${left} left`);

check(errs.length === 0, `no page errors: ${errs.join(" | ") || "none"}`);

console.log(bad ? `\n${bad} failed` : "\nall good");
await b.close();
process.exit(bad ? 1 : 0);
