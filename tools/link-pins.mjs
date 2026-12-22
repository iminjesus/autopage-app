// The one-tap route, on a score that has been written on.
//
// "my markings for volti로 보내면 다운로드 해야하고 다운로드 한거 열면
// 업로드하라하고. 저번에는 링크열면 바로 됐는데."
//
// Both halves were true. Tapping a name sends a link, and the person at the
// other end opens it in one tap. But the link was switched off the moment a
// score had a pin on it — the wire format carries strokes and nothing else,
// and rather than send notes that would arrive missing, it sent no link at
// all. Which means the one-tap route worked right up until somebody used the
// feature the app is for, and then quietly became the four-step one.
//
// It carries the pins now, as gzipped JSON, and whether it fits is measured
// rather than assumed.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const p = await (await b.newContext({ viewport: { width: 412, height: 915 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
const A = (fn, arg) => p.evaluate(fn, arg);

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${new URL(".", import.meta.url).pathname}../fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, null, { timeout: 25000 });
await p.waitForTimeout(600);

await A(() => window.__autopage.addPerson("Teacher", "teacher@example.com"));
// Whose hand this is. It goes on every note, so the other end can tell the
// teacher's writing from their own — and a pin with no author is a pin that
// arrives saying nothing about who said it.
await A(() => {
  const box = document.getElementById("myName");
  box.value = "Teacher";
  box.dispatchEvent(new Event("input", { bubbles: true }));
});

// A pin with something said on it, which is the thing that turned the link
// off, and a stroke beside it so both kinds are in the same link.
await A(() => window.__autopage.openLinkCard([0.4, 0.4]));
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
await p.click("#memoTabType");
await p.fill("#memoText", "watch the left hand in bar nine");
await p.click("#linkSave");
await p.waitForSelector("#linkCard", { state: "hidden", timeout: 5000 });
await p.waitForTimeout(300);

await p.click("#writeTab");
await p.waitForSelector("#penBtn", { state: "visible", timeout: 5000 });
await p.click("#penBtn");
{
  const r = await A(() => {
    const box = document.getElementById("inkCanvas").getBoundingClientRect();
    return { x: box.x, y: box.y, w: box.width, h: box.height };
  });
  await p.mouse.move(r.x + r.w * 0.3, r.y + r.h * 0.6);
  await p.mouse.down();
  await p.mouse.move(r.x + r.w * 0.6, r.y + r.h * 0.65, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(250);
}
await A(() => window.__autopage.showMenu(null));
await p.waitForTimeout(200);

// --- The link is made, and it is not refused for having pins in it --------
// marksLink returns the whole address; the markings are everything after
// "#m=", which never leaves the sender's phone.
const payloadOf = (link) => {
  const hash = new URL(link).hash.replace(/^#/, "");
  return hash.startsWith("m=") ? hash.slice(2) : null;
};
const made = await A(async () => {
  const a = window.__autopage;
  const file = a.marksFile("Teacher");
  const link = await a.marksLink(file);
  const href = a.marksMailto({ name: "Teacher", mail: "teacher@example.com" }, "jayden", link);
  const hash = new URL(link).hash.replace(/^#/, "");
  const payload = hash.startsWith("m=") ? hash.slice(2) : "";
  return { pins: file.cues.length, href: href.length, limit: a.LINK_LIMIT, head: payload.slice(0, 1) };
});
check(made.pins === 1, `the score has a pin with a note on it: ${made.pins}`);
check(made.head === "z" || made.head === "p",
  `the link carries it as JSON rather than the strokes-only form: "${made.head}"`);
check(made.href <= made.limit,
  `and still fits in a mail link: ${made.href} of ${made.limit}`);

// --- What comes out the other end -----------------------------------------
//
// The whole reason the link used to be refused: markings arriving with the
// notes missing would be worse than a file somebody has to tap twice.
const back = await A(async () => {
  const a = window.__autopage;
  const link = await a.marksLink(a.marksFile("Teacher"));
  const hash = new URL(link).hash.replace(/^#/, "");
  const text = await a.unsquash(hash.slice(2));
  const got = JSON.parse(text);
  const pages = Object.values(got.pages ?? {});
  return {
    cues: got.cues?.length ?? 0,
    said: got.cues?.[0]?.log?.[0]?.memo ?? "",
    by: got.cues?.[0]?.log?.[0]?.by ?? "",
    strokes: pages.reduce((n, s) => n + s.length, 0),
    from: got.from,
  };
});
check(back.cues === 1, `the pin comes out the other end: ${back.cues}`);
check(back.said === "watch the left hand in bar nine",
  `with what was said on it: "${back.said}"`);
check(back.by === "Teacher", `and who said it: "${back.by}"`);
check(back.strokes > 0, `and the ink is in there too: ${back.strokes} strokes`);

// --- And the send really takes that route ---------------------------------
//
// Read off the app's own record rather than by catching the navigation:
// location.href cannot be redefined, and a test that reaches for the thing
// it cannot have ends up asserting something else. The log line is written
// on the branch that was taken, which is the fact in question.
await A(() => localStorage.setItem("autopage.startLog", ""));
await A(() => window.__autopage.sendMarks({ name: "Teacher", mail: "teacher@example.com" }));
await p.waitForTimeout(600);
const log = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/mailed to a known address/.test(log),
  `tapping the name goes by link: ${JSON.stringify((log.split("\n").find((l) => /markings/.test(l)) ?? "").slice(0, 100))}`);
check(!/sending the file|markings downloaded/.test(log),
  "and does not fall back to the file somebody has to download and upload");

// --- To a chat, not only to mail -----------------------------------------
//
// "혹시 카톡으로도 보낼수 있을까". A mailto can only be mail, and mail is not
// where a teacher and a pupil talk. The share sheet is the one list with all
// of them on it, and what goes into it is the link — a link in a chat is
// tapped once, while a file in a chat is downloaded, found in Files, shared
// again and handed to Volti.
const chat = await A(async () => {
  const share = navigator.share;
  let got = null;
  navigator.share = async (d) => { got = d; };
  try {
    localStorage.setItem("autopage.startLog", "");
    await window.__autopage.sendMarks({ name: "Teacher", mail: "teacher@example.com" });
    return { text: got?.text ?? "", title: got?.title ?? "", log: localStorage.getItem("autopage.startLog") ?? "" };
  } finally {
    navigator.share = share;
  }
});
check(chat.text.includes("#m="), "tapping a name offers the link to the share sheet");
check(chat.text.split("\n").length === 2,
  `as one line and the link, not a wall of explanation: ${JSON.stringify(chat.text.split("\n")[0])}`);
check(/markings on "menuet-in-g"/.test(chat.text), "saying what it is");
// The piece, who it is for, the day — the same words in the same order as
// the file a send would make, so a mail picked out of the same sheet gets a
// subject line that sorts the way the folder would.
check(/^menuet-in-g Teacher \d{4}-\d{2}-\d{2}$/.test(chat.title),
  `with the piece, the person and the day as its title: "${chat.title}"`);
check(/shared as a link/.test(chat.log), `and it is written down as a link: ${JSON.stringify(chat.log.slice(0, 80))}`);

// A browser with no share sheet still has mail, which is every desktop.
const noSheet = await A(async () => {
  const share = navigator.share;
  delete navigator.share;
  try {
    localStorage.setItem("autopage.startLog", "");
    await window.__autopage.sendMarks({ name: "Teacher", mail: "teacher@example.com" });
    return localStorage.getItem("autopage.startLog") ?? "";
  } finally {
    if (share) navigator.share = share;
  }
});
check(/mailed to a known address/.test(noSheet),
  `without a sheet it still goes by mail: ${JSON.stringify(noSheet.slice(0, 80))}`);

// Changing your mind in the sheet is an answer, not a failure to work around
// with a mail window opening over the top of it.
const gaveUp = await A(async () => {
  const share = navigator.share;
  navigator.share = async () => { throw Object.assign(new Error("no"), { name: "AbortError" }); };
  try {
    localStorage.setItem("autopage.startLog", "");
    await window.__autopage.sendMarks({ name: "Teacher", mail: "teacher@example.com" });
    return localStorage.getItem("autopage.startLog") ?? "";
  } finally {
    navigator.share = share;
  }
});
check(!/mailed to a known address|markings downloaded/.test(gaveUp),
  `cancelling the sheet sends nothing else: ${JSON.stringify(gaveUp.slice(0, 80))}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "a score with notes on it still goes in one tap");
process.exit(bad || errs.length ? 1 : 0);
