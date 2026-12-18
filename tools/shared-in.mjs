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

// --- A link shared in, which is the other thing a share sheet hands over --
//
// Getting a YouTube address into a pin meant leaving the app, choosing
// something, opening the share sheet, copying the address, coming back and
// pasting it. The share sheet can hand it straight over, and then the only
// thing left to say is where on the music it belongs.
//
// The worker's own `fetch` cannot be driven here, but `linkShared` is a plain
// function of a FormData, so it is lifted out of sw.js and run — the real
// code, not a restatement of it.
{
  const src = sw.match(/function linkShared\(form\) \{[\s\S]*?\n\}/);
  check(Boolean(src), "the worker has a function that finds the link in a share");
  const linkShared = src ? new Function(`${src[0]}; return linkShared;`)() : () => "";

  const share = (fields) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return linkShared(form);
  };

  // What YouTube on Android actually sends: the title, then the address, in
  // `text`. Chromium puts the address there too when a target declares no
  // `url` field, so this is the shape that has to work whatever else does.
  check(share({ text: "Bach Minuet in G\nhttps://youtu.be/abc123?t=123" })
          === "https://youtu.be/abc123?t=123",
    "an address inside the shared text is found");
  check(share({ url: "https://youtu.be/abc123", text: "Bach Minuet in G" })
          === "https://youtu.be/abc123",
    "the url field is preferred when the sending app fills it");
  check(share({ title: "Minuet", text: "no link here" }) === "",
    "and a share with no address in it yields nothing");

  for (const field of ["url", "text", "title"]) {
    check(Object.keys(target.params ?? {}).includes(field),
      `the manifest asks the sheet for "${field}", which the worker reads`);
  }

  // Two files, two spellings of the same shelf mark, and nothing running to
  // notice when one of them changes.
  const parks = sw.match(/const SHARED_LINK = "([^"]+)"/);
  const collects = readFileSync(new URL("../app.js", import.meta.url), "utf-8")
    .match(/const SHARED_LINK = "([^"]+)"/);
  check(Boolean(parks) && Boolean(collects) &&
        parks[1].replace(/^\.\//, "/") === collects[1],
    `the worker parks a link where the app looks for one: ${parks?.[1]} vs ${collects?.[1]}`);
}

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

// --- and a link shared in waits for a spot on the music -------------------

{
  // Parked exactly as the worker parks it: the address as text, under the
  // link shelf mark.
  await A(async () => {
    const cache = await caches.open("autopage-shared");
    await cache.put(
      new Request(new URL(`./shared-link/${Date.now()}`, location.href).href),
      new Response("https://www.youtube.com/watch?v=abc123&t=123",
        { headers: { "content-type": "text/plain" } })
    );
  });

  await p.goto("http://localhost:8123/index.html?shared=1", { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopage?.state?.doc, { timeout: 30000 }).catch(() => {});
  await p.waitForSelector("#aimLayer", { state: "visible", timeout: 10000 }).catch(() => {});

  check(await p.isVisible("#aimLayer"), "a shared recording puts up the sheet that asks where it goes");
  const said = (await p.textContent("#aimWhat")) ?? "";
  check(said.includes("2:03"),
    `saying the moment the sending app put in the address: "${said}"`);

  // The sheet has to be above the turn columns and the pins, or a tap on the
  // margin turns the page instead of placing the recording. This app has lost
  // three releases to two layers disagreeing about which is on top.
  const onTop = await A(() => {
    const r = document.getElementById("aimLayer").getBoundingClientRect();
    const hits = [
      [r.left + 20, r.top + r.height * 0.6],
      [r.right - 20, r.top + r.height * 0.6],
      [r.left + r.width / 2, r.top + r.height * 0.6],
    ];
    return hits.map((at) => document.elementFromPoint(at[0], at[1])?.id || "(none)");
  });
  check(onTop.every((id) => id === "aimLayer"),
    `and it is what a tap lands on, margins included: ${onTop.join(", ")}`);

  // Tap a spot, below the instruction.
  const box = await p.locator("#aimLayer").boundingBox();
  await p.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.62);
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 8000 });

  check(await p.isVisible("#linkUrl"), "tapping opens the pin card with the link half already open");
  check((await p.inputValue("#linkUrl")) === "https://www.youtube.com/watch?v=abc123",
    `the address is in it, without the moment: "${await p.inputValue("#linkUrl")}"`);
  check((await p.inputValue("#linkAt")) === "2:03",
    `and the moment is in the box it can be corrected in: "${await p.inputValue("#linkAt")}"`);
  check(!(await p.isVisible("#aimLayer")), "the sheet is out of the way while the card is up");

  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });

  const pinned = await A(() => {
    const a = window.__autopage;
    const cue = a.cues[a.cues.length - 1];
    return { url: cue?.url ?? "", recording: a.recording, cues: a.cues.length };
  });
  check(pinned.url === "https://www.youtube.com/watch?v=abc123&t=123",
    `the pin points at the moment: "${pinned.url}"`);
  check(pinned.recording === "https://www.youtube.com/watch?v=abc123",
    `and the score's recording is the video itself, not one bar of it: "${pinned.recording}"`);
  check(!(await p.isVisible("#aimLayer")), "the sheet is gone once the recording has landed");

  const over = await A(async () =>
    (await (await caches.open("autopage-shared")).keys()).length);
  check(over === 0, `and the parcel with it: ${over} left`);
}

// --- waving one off -------------------------------------------------------

{
  await A(async () => {
    const cache = await caches.open("autopage-shared");
    await cache.put(
      new Request(new URL(`./shared-link/${Date.now()}`, location.href).href),
      new Response("https://example.com/a-recording.mp3",
        { headers: { "content-type": "text/plain" } })
    );
  });
  await p.goto("http://localhost:8123/index.html?shared=1", { waitUntil: "networkidle" });
  await p.waitForSelector("#aimLayer", { state: "visible", timeout: 20000 });
  check(!(await p.textContent("#aimWhat")).includes(":"),
    `a share with no moment in it does not invent one: "${await p.textContent("#aimWhat")}"`);

  await p.click("#aimDrop");
  await p.waitForSelector("#aimLayer", { state: "hidden", timeout: 5000 });
  const left2 = await A(async () =>
    (await (await caches.open("autopage-shared")).keys()).length);
  check(left2 === 0, `"Not now" throws the parcel away rather than leaving it to come back: ${left2} left`);

  // And it stays gone across a launch, which is the whole reason it is in a
  // cache rather than in a variable.
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopage?.state, { timeout: 20000 });
  await p.waitForTimeout(600);
  check(!(await p.isVisible("#aimLayer")), "and it does not come back at the next launch");
}

// --- and the short way that needs no install ------------------------------
//
// A share target only exists for the app once it has been installed to the
// home screen, and Android re-registers one about once a day. In a browser
// tab there is no share sheet at all, so the copied link still has to be
// carried — and pasting on a phone is a long press, a wait, and a small grey
// menu that lands under the thumb. One button instead.
{
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"],
    { origin: "http://localhost:8123" });
  await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopage?.state?.doc, { timeout: 30000 });

  await A(() => window.__autopage.openLinkCard([0.4, 0.4]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#memoTabLink");
  // This score already has a recording from the share above, so the address
  // box is behind "Change the recording" — which is the route somebody takes
  // when they are replacing a link, and so exactly the person holding one on
  // the clipboard. It un-hides the box without going through showLinkBits,
  // and written inline the button was simply not there.
  await p.waitForSelector("#linkSwap", { state: "visible", timeout: 5000 });
  check(!(await p.isVisible("#linkUrl")),
    "a score that already has a recording keeps its address box folded away");
  await p.click("#linkSwap");
  await p.waitForSelector("#linkUrl", { state: "visible", timeout: 5000 });
  check(await p.isVisible("#linkPaste"),
    "and changing it offers to paste what was copied");

  // What a phone's clipboard really holds after "copy link" from a video app:
  // the title, and then the address.
  await A(() => navigator.clipboard.writeText(
    "Schumann - The Happy Farmer\nhttps://youtu.be/xyz789?t=95"));
  // Waiting for the value to *change*, not to be non-empty: the box already
  // holds the recording this score has, so "non-empty" was true before the
  // button was ever pressed and the assertion raced the clipboard.
  const before = await p.inputValue("#linkUrl");
  await p.click("#linkPaste");
  await p.waitForFunction((was) => document.getElementById("linkUrl").value !== was,
    before, { timeout: 5000 }).catch(() => {});
  check((await p.inputValue("#linkUrl")) === "https://youtu.be/xyz789",
    `one tap puts the address in, title and all left behind: "${await p.inputValue("#linkUrl")}"`);
  check((await p.inputValue("#linkAt")) === "1:35",
    `and the moment in its own box: "${await p.inputValue("#linkAt")}"`);

  // Something that is not a link is said so, rather than pinned as nothing.
  await A(() => navigator.clipboard.writeText("left hand too heavy here"));
  await p.click("#linkPaste");
  await p.waitForTimeout(250);
  check(/not a web address/i.test(await p.textContent("#linkWhat")),
    `what was copied is not always a link: "${await p.textContent("#linkWhat")}"`);
  check((await p.inputValue("#linkUrl")) === "https://youtu.be/xyz789",
    "and the address already in the box is not wiped by the attempt");

  await A(() => window.__autopage.closeLinkCard());
}

check(errs.length === 0, `no page errors: ${errs.join(" | ") || "none"}`);

console.log(bad ? `\n${bad} failed` : "\nall good");
await b.close();
process.exit(bad ? 1 : 0);
