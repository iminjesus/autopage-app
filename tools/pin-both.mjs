// A pin holding a note *and* a moment of a recording.
//
// This is the case somebody reported, and it had been broken since notes were
// added:
//
//     그런데 아까부터 메모했던거 유투브링크 달았던것이 안열리고 있음
//
// Pinning a note to a pin that already held a recording turned it into a note
// pin. Same colour, same pencil, and a tap opened the card instead of the
// recording — so the recording looked as though it had stopped working. It
// had not: it was two taps away behind a line of small text reading "or pin a
// moment of a recording", which is not a sentence anybody reads as "your
// recording is in here".
//
// Nothing reported it, nothing tested it, and both kinds of pin worked
// perfectly on their own. The combination is the whole of this file.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 820, height: 1100 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, a) => p.evaluate(fn, a);

// Where the app was sent, without leaving the test to the network. `leaveFor`
// is the one door out, so standing in it is enough.
const watchLeaving = () => A(() => {
  window.__left = [];
  const real = window.open;
  window.open = (url) => { window.__left.push(String(url)); return { opener: null, closed: false }; };
  window.__restoreOpen = () => { window.open = real; };
});
const whereItWent = () => A(() => window.__left ?? []);

const VIDEO = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const PDF = "/workspace/autopage-app/fixtures/menuet-in-g.pdf";

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", PDF);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });

const pinIt = async (at, { note = "", url = "", from = "" } = {}) => {
  await A((spot) => window.__autopage.openLinkCard(spot), at);
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  // The tab for each, because a pin opens on what it already holds: one that
  // carries only a link opens on Link, and typing a note into it means
  // asking for the keyboard first.
  if (note) {
    await p.click("#memoTabType");
    await p.fill("#memoText", note);
  }
  if (url) {
    await p.click("#memoTabLink");
    if (await p.isVisible("#linkSwap")) await p.click("#linkSwap");
    await p.fill("#linkUrl", url);
    if (from) await p.fill("#linkAt", from);
  }
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
};

// --- each kind on its own, which always worked -----------------------------

await pinIt([0.2, 0.18], { note: "left hand too heavy" });
await pinIt([0.75, 0.2], { url: VIDEO, from: "0:48" });
{
  const marks = await A(() => [...document.querySelectorAll(".cue")].map((c) => ({
    cls: c.className, text: c.textContent,
  })));
  check(marks.length === 2, `two pins, two marks: ${marks.length}`);
  check(marks.some((m) => m.cls.includes("is-note") && !m.cls.includes("has-rec")),
    "a note on its own is a pencil and nothing else");
  check(marks.some((m) => !m.cls.includes("is-note") && m.text === "▶"),
    "a recording on its own is a play mark");
}
await watchLeaving();
await p.locator(".cue:not(.is-note)").first().click();
await p.waitForTimeout(300);
{
  const went = await whereItWent();
  check(went.length === 1 && went[0].includes("t=48"),
    `a recording pin still goes straight out, at its own moment: ${JSON.stringify(went)}`);
  check(!(await p.isVisible("#linkCard")), "with no card in the way");
}

// --- and now both on one pin -----------------------------------------------

await pinIt([0.45, 0.55], { note: "sing the inner line here", url: VIDEO, from: "1:12" });
{
  const both = await A(() => {
    const c = [...document.querySelectorAll(".cue")].find((x) => x.className.includes("has-rec"));
    return c ? { cls: c.className, text: c.textContent, label: c.getAttribute("aria-label") } : null;
  });
  check(!!both, "a pin holding both is marked as holding both");
  check(both && both.cls.includes("is-note") && both.cls.includes("has-rec"),
    `it is a note pin with a recording badge: "${both?.cls}"`);
  check(both && both.label.includes("note and the recording"),
    `and says so where it can be read out: "${both?.label}"`);
}
{
  // The badge has to actually be drawn, not merely be a class nobody styled.
  const badge = await A(() => {
    const c = [...document.querySelectorAll(".cue")].find((x) => x.className.includes("has-rec"));
    const made = getComputedStyle(c, "::after");
    return { content: made.content, width: made.width, bg: made.backgroundColor };
  });
  check(badge.content && badge.content !== "none", `the badge is drawn: content ${badge.content}`);
  check(parseFloat(badge.width) >= 10, `and is big enough to see: ${badge.width}`);
}

// --- tapping it reaches the recording in one obvious step ------------------

await A(() => { window.__left = []; });
await p.locator(".cue.has-rec").first().click();
await p.waitForTimeout(300);
// The reading card now, not the writing one: a pin that already carries a note
// opens the note. What this block is checking did not change — the note is
// what comes up, the recording is not opened behind it, and the way to the
// recording is in plain sight and says which bar it plays from.
check(await p.isVisible("#noteCard"),
  "tapping it opens the note, because the note cannot be read any other way");
check((await whereItWent()).length === 0, "and does not leave for the recording behind the note");
{
  check(await p.isVisible("#notePlay"), "the way to the recording is on it without hunting");
  const says = await p.textContent("#notePlay");
  check(says === "Play from 1:12",
    `named by the bar it plays from, not by the app's plumbing: "${says}"`);
  const looks = await A(() => {
    const el = document.getElementById("notePlay");
    const made = getComputedStyle(el);
    return { display: made.display, bg: made.backgroundColor, w: el.getBoundingClientRect().width };
  });
  check(looks.bg !== "rgba(0, 0, 0, 0)", `and is a button rather than a line of text: ${looks.bg}`);
  check(looks.w > 200, `across the card: ${looks.w.toFixed(0)}px`);
}
await p.click("#notePlay");
await p.waitForTimeout(300);
{
  const went = await whereItWent();
  check(went.length === 1, `one tap on it leaves for the recording: ${JSON.stringify(went)}`);
  check(went[0] && went[0].includes("t=72"),
    `at the moment this pin holds, not the top of the video: ${went[0]}`);
}
await A(() => window.__autopage.closeNote());

// --- a note added to a recording does not take the recording away ----------

{
  // The report, exactly: a pin that had a recording, and then a note.
  await pinIt([0.6, 0.78], { url: VIDEO, from: "2:05" });
  await pinIt([0.6, 0.78], { note: "watch the pedal" });
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 30000 });
  await p.waitForFunction(() => document.querySelectorAll(".cue").length >= 3, { timeout: 10000 });

  const still = await A(() => {
    const c = [...document.querySelectorAll(".cue")]
      .find((x) => (x.getAttribute("aria-label") ?? "").includes("watch the pedal"));
    return c ? c.className : null;
  });
  check(still && still.includes("has-rec"),
    `adding a note to a recording pin leaves the recording on it: "${still}"`);

  await watchLeaving();
  await A(() => {
    const c = [...document.querySelectorAll(".cue")]
      .find((x) => (x.getAttribute("aria-label") ?? "").includes("watch the pedal"));
    c.click();
  });
  await p.waitForSelector("#noteCard", { state: "visible", timeout: 5000 });
  check((await p.textContent("#notePlay")) === "Play from 2:05",
    `and the card offers it at the right moment: "${await p.textContent("#notePlay")}"`);
  await A(() => window.__autopage.closeNote());
}

// --- the one door out ------------------------------------------------------

{
  const refused = await A(() => window.__autopage.leaveFor("not a url at all"));
  check(refused === false, "nothing that is not a link is followed anywhere");
}
{
  // An ordinary browser that refuses a window refused on purpose.
  const stuck = await A(() => {
    window.open = () => null;
    return window.__autopage.leaveFor("http://localhost:8123/privacy.html");
  });
  check(stuck === false,
    "a browser that refuses a window is not argued with");
  check(p.url().endsWith("/index.html"), `and the page stays where it is: ${p.url()}`);
}

// --- the case that cost a release -------------------------------------------

// Installed on an iOS home screen, Safari does not report failure. It hands
// back a window object that is perfectly truthy, not closed, and has nowhere
// to be — so code that trusts the return value takes it for success and the
// fallback it was all built for never runs. That is what was shipped in
// 2026-12-14c and reported still broken from the device it was written for.
//
// So the test is not "does a falsy return fall through". It is: installed,
// `window.open` must not be consulted at all.
{
  const went = await A(() => {
    const asked = [];
    window.open = (u) => {
      asked.push(String(u));
      // Exactly what an installed iOS app hands back: nothing wrong with it.
      return { closed: false, window: null, opener: null, close() {} };
    };
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    const ok = window.__autopage.leaveFor("http://localhost:8123/privacy.html");
    return { ok, asked };
  });
  check(went.ok === true, "installed, a link is still followed");
  check(went.asked.length === 0,
    `and window.open is never asked, because its answer cannot be trusted there: ${JSON.stringify(went.asked)}`);
  await p.waitForURL("**/privacy.html", { timeout: 8000 });
  check(p.url().endsWith("/privacy.html"),
    `it goes there, which is what reaches Safari from an installed app: ${p.url()}`);
}

// --- and the page that measures it on the real device -----------------------

{
  await p.goto("http://localhost:8123/open-check.html", { waitUntil: "networkidle" });
  const said = await A(() => document.getElementById("says")?.textContent ?? "");
  check(said.includes("navigator.standalone:"), `the check reads the decisive flag: ${JSON.stringify(said.split("\n")[0])}`);
  check(said.includes("home screen:"), "and says whether this is the installed app");

  await p.click("#tryOpen");
  await p.waitForTimeout(900);
  const got = await A(() => document.getElementById("opened")?.textContent ?? "");
  check(got.includes("returned:"), `it reports what the call gave back: ${JSON.stringify(got.split("\n")[1] ?? "")}`);
  check(got.includes("is a real window:") || got.includes("nothing to look at"),
    "and whether that was a real window or a useless one");
  const report = await A(() => document.getElementById("report")?.textContent ?? "");
  check(report.includes("ua:"), "the report carries the user agent, so the device is named");
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
