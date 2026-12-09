// One tap to a teacher whose address is already known.
//
// The complaint, verbatim: "이메일을 저장해놨는데 선생님을 클릭했을때 다시
// 메일주소를 써야되는게 너무 귀찮아". It was right, and it was not a bug —
// it was the only thing the code could do. A browser can carry a file or it
// can address a mail, never both: the Web Share sheet has no recipient
// field, and `mailto:` cannot attach. So the address was put on the
// clipboard and pasted in by hand, every single time.
//
// The way out is to stop sending a file. Markings are a few hundred points;
// gzipped and base64'd they fit in the fragment of a URL, and a URL goes in
// the body of a mail that already knows who it is for.
//
// What has to hold, and what breaks silently if it does not:
//   1. the round trip — a link that encodes and will not decode loses a
//      lesson, and nothing on either end would say so;
//   2. the recipient really is filled in, or the complaint is unfixed;
//   3. the link fits, because a URL truncated between here and the inbox
//      arrives as markings that are *partly* there;
//   4. the fragment is where the markings live, because a query string
//      would post a pupil's lesson to GitHub's logs;
//   5. opening it twice does not merge the same ink twice.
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

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// --- A lesson's worth of ink, not two tidy strokes -----------------------
//
// The limit is the only thing standing between a pupil and markings that
// arrive half-there, so the test has to push on it with something the size
// of a real lesson rather than something the size of a fixture.
const made = await A(() => {
  const a = window.__autopage;
  const stroke = (page, i) => {
    const pts = [];
    for (let t = 0; t < 24; t++) {
      pts.push(0.1 + ((i * 7 + t * 3) % 80) / 100, 0.1 + ((i * 11 + t * 5) % 80) / 100);
    }
    return { c: "#d4303a", w: 0.0032, p: pts };
  };
  for (const page of [1, 2, 3, 4]) {
    a.marks.set(page, Array.from({ length: 10 }, (_, i) => stroke(page, i)));
  }
  const file = a.marksFile("Teacher");
  return { file, json: JSON.stringify(file).length };
});
check(made.json > 6000, `a lesson's worth of markings, bigger than a URL holds raw: ${made.json} bytes of JSON`);

// --- The link ------------------------------------------------------------
const link = await A((file) => window.__autopage.marksLink(file), made.file);
const parsed = new URL(link);
check(parsed.hash.startsWith("#m="), `the markings travel in the fragment: ${parsed.hash.slice(0, 6)}…`);
check(parsed.search === "", "and nowhere else — a query string would reach the server's logs");
check(link.length < made.json,
  `compressed to fit: ${link.length} chars of link for ${made.json} bytes of markings`);

// --- Addressed, which is the whole complaint ----------------------------
const sent = await A(({ link: l }) => {
  const a = window.__autopage;
  const to = { name: "Teacher Kim", mail: "teacher.kim@example.com" };
  const href = a.marksMailto(to, "jayden", l);
  return { href, limit: a.LINK_LIMIT };
}, { link });

check(sent.href.startsWith("mailto:teacher.kim%40example.com?"),
  "the mail is addressed to the person who was registered, with nothing left to type");
check(sent.href.length <= sent.limit,
  `and it fits in a URL: ${sent.href.length} of ${sent.limit} allowed`);
check(decodeURIComponent(sent.href).includes(link),
  "with the markings' link in the body");
check(!/attach/i.test(decodeURIComponent(sent.href)),
  "and nothing anywhere telling anybody to attach a file");

// --- The other end -------------------------------------------------------
//
// A real navigation to the link, with the score restored from storage as it
// would be on the recipient's phone. The pupil's own writing goes on first:
// an import that replaces it instead of merging is the failure that costs
// somebody their own practice notes.
await A(() => { window.__autopage.marks.clear(); });
// Away first, then to the link. Navigating straight there from the same page
// changes only the fragment, which is a same-document navigation: nothing
// reloads and the startup chain never runs. That is not a quirk of the test
// — it is what happens on a phone when Volti is already open, and watching
// this check fail is how the hashchange listener in app.js came to exist.
await p.goto("http://localhost:8123/privacy.html", { waitUntil: "load" });
await p.goto(link, { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.marks?.get(1)?.length > 0, { timeout: 30000 })
  .catch(() => {});

const landed = await A(() => {
  const a = window.__autopage;
  const pages = [1, 2, 3, 4].map((n) => (a.marks.get(n) ?? []).length);
  return {
    pages,
    authors: a.marksAuthors(),
    tagged: (a.marks.get(1) ?? []).every((st) => st.s === "Teacher"),
    hash: location.hash,
    said: document.getElementById("toast")?.textContent ?? "",
  };
});
check(landed.pages.join(",") === "10,10,10,10",
  `every page of the lesson arrives: ${landed.pages.join(", ")}`);
check(landed.tagged && landed.authors.join() === "Teacher",
  `in the teacher's name: ${JSON.stringify(landed.authors)}`);
check(!/could not be read|different/i.test(landed.said),
  `and nobody is told it failed: "${landed.said}"`);

// Off the address, or a reload merges the same ink a second time — and two
// copies of a teacher's markings on top of each other is not something one
// undo takes back off.
check(landed.hash === "", `the link is taken off the address once used: "${landed.hash}"`);

// Written down before the page is thrown away.
//
// Merging schedules a save 500 ms later; reloading inside that window
// persists nothing, and what comes back is an empty score rather than a
// doubled one. This check is about the link not applying itself twice, not
// about the debounce, and leaving the debounce to chance is what made it
// pass alone and fail under load.
await A(() => window.__autopage.saveMarks());

await p.reload({ waitUntil: "networkidle" });
// And the score has to be back before its markings can be looked for. This
// used to wait for `ready !== undefined`, which is about the camera and
// says nothing whatever about whether the score was restored.
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 30000 })
  .catch(() => {});
await p.waitForFunction(
  () => [1, 2, 3, 4].every((n) => (window.__autopage.marks.get(n) ?? []).length > 0),
  { timeout: 15000 }).catch(() => {});
const after = await A(() => [1, 2, 3, 4].map((n) => (window.__autopage.marks.get(n) ?? []).length));
check(after.join(",") === "10,10,10,10",
  `and a reload does not merge them again: ${after.join(", ")}`);

// --- A second link, with Volti already open -----------------------------
//
// The same-document case the listener is for. The markings are different
// ones, on a page that had none, so "nothing happened" cannot pass by
// looking like success.
const second = await A(async () => {
  const a = window.__autopage;
  const was = a.marksFile("Teacher");
  // A fresh set, on page 2 only, from somebody else.
  a.marks.clear();
  a.marks.set(2, [{ c: "#2f6feb", w: 0.0032, p: [0.6, 0.6, 0.7, 0.65] }]);
  const file = a.marksFile("Mentor");
  a.marks.clear();
  for (const [page, strokes] of was.pages ? Object.entries(was.pages) : []) {
    a.marks.set(Number(page), strokes);
  }
  return a.marksLink(file);
});
await p.evaluate((l) => { location.hash = new URL(l).hash.slice(1); }, second);
await p.waitForFunction(
  () => (window.__autopage.marks.get(2) ?? []).some((st) => st.s === "Mentor"),
  { timeout: 15000 }
).catch(() => {});
const twice = await A(() => ({
  authors: window.__autopage.marksAuthors(),
  hash: location.hash,
}));
check(twice.authors.includes("Mentor"),
  `a link tapped with Volti already open still lands: ${JSON.stringify(twice.authors)}`);
check(twice.hash === "", `and is taken off the address too: "${twice.hash}"`);

// --- A link that was broken in the mail ---------------------------------
//
// The likeliest real failure by a mile: a mail client wrapping a long URL
// across two lines. It must say so, not merge nothing in silence.
const broken = await A(async () => {
  try {
    await window.__autopage.unsquash("zBROKEN-NOT-BASE64-gzip");
    return "decoded";
  } catch (err) {
    return "refused";
  }
});
check(broken === "refused", `a mangled link is refused rather than half-read: ${broken}`);

check(errs.length === 0, `no page errors: ${errs.join(" | ") || "none"}`);

console.log(bad ? `\n${bad} failed` : "\nall good");
await b.close();
process.exit(bad ? 1 : 0);
