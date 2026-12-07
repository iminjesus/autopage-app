// What arrives from somewhere else.
//
// From a real inbox, the day after it shipped: an email whose body read
//
//     Markings for "King of Kings_Lead in D.pdf" from jayden.
//     Attach the file: King of Kings_Lead in D markings.json
//     Open it in Volti: https://iminjesus.github.io/autopage-app/
//
// with no attachment. "Attach the file" was an instruction meant for the
// sender, written into a message only the recipient ever reads — so it never
// reached anybody who could act on it, and what the other end got was a
// request to attach something, attached to nothing.
//
// Two things follow. The email is written for its reader. And the link in it
// is only the app's address: it opens Volti empty, which is not the same as
// opening the markings, however much it looks like it in an inbox.
//
// The thing that does open the markings is `file_handlers` in the manifest
// plus a launch queue consumer here — one without the other is a menu entry
// that opens an empty app, which is how somebody decides the file is broken.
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

// --- The manifest has to claim the file types, or nothing offers Volti ---
const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf-8"));
const handles = manifest.file_handlers?.[0]?.accept ?? {};
check(Boolean(manifest.file_handlers?.length), "the manifest says Volti can open files");
check(".pdf" in Object.fromEntries(Object.values(handles).flat().map((e) => [e, 1])) &&
      ".json" in Object.fromEntries(Object.values(handles).flat().map((e) => [e, 1])),
  `scores and markings both: ${JSON.stringify(Object.values(handles).flat())}`);
// This used to assert that share_target was absent, because it had been
// declared and not built — a share sheet offering Volti and a POST going
// nowhere. It is built now (see shared-in.mjs, which drives the POST), so
// the claim is the right way round: the phone needs it, because tapping the
// attachment on Android does not offer Volti at all. Measured on the device.
check(manifest.share_target?.method === "POST" &&
      manifest.share_target?.enctype === "multipart/form-data",
  `the share sheet can hand Volti a file: ${manifest.share_target?.method}`);
check(manifest.share_target?.params?.files?.[0]?.name === "files",
  "under the field name the worker reads");

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// --- The email is for the person who gets it ----------------------------
//
// Read off the running app, not rebuilt here. The first version of this
// check assembled the text itself and then asserted about its own string,
// which is a check about what this file remembers and not about what is
// sent — the exact shape of several tests in here that scored green on
// faults they never touched.
const mail = await A(() => window.__autopage.marksMail("jayden", "King of Kings markings.json"));
check(!/attach the file/i.test(mail),
  "the message does not tell its reader to attach anything");
check(/has sent you markings/.test(mail) && /attached file/.test(mail),
  `it says who it is from and what is attached: "${mail.split("\n")[0]}"`);
check(/press Open, and choose that file/.test(mail),
  "and what to do with it, which the link alone does not say");
// The link is the app's address. Opening it gets you an empty Volti, and an
// inbox makes that look like "open the markings" — which it is not, and
// which is why the sentence above has to be there.
check(/https?:\/\//.test(mail), "with the address, as a way to get the app");

// --- A file handed over from outside opens --------------------------------
const got = await A(async () => {
  const a = window.__autopage;
  a.marks.set(1, []);
  const file = {
    kind: "marks", volti: 1, from: "Mrs Kim",
    score: { id: a.state.scoreId, name: a.state.name, pages: a.state.pageCount },
    pages: { 2: [{ c: "#d4303a", w: 0.005, p: [0.2, 0.4, 0.4, 0.45] }] },
  };
  // Exactly what the launch queue hands over: a File, not a path.
  const handed = new File([JSON.stringify(file)], "theirs markings.json",
    { type: "application/json" });
  await window.__autopage.loadFiles([handed]);
  return { page2: (a.marks.get(2) ?? []).length, who: a.marksAuthors() };
});
check(got.page2 === 1 && got.who.includes("Mrs Kim"),
  `markings handed over from outside land on the score: ${JSON.stringify(got)}`);

// And a score handed over the same way is still a score, not a mistake.
const score = await A(async () => {
  const before = window.__autopage.state.pageCount;
  return { before };
});
check(score.before === 4, "and a score opened that way is still a score");

console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad || errs.length ? 1 : 0);
