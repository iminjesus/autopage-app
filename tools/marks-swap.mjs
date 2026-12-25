// A teacher's markings on the pupil's own copy.
//
// Saving hands over a PDF with the writing drawn into it. That is right for
// anybody who does not have this app — it opens anywhere, it prints — and it
// is final: the writing has become part of the page, indistinguishable from
// the printed notes, impossible to erase or to tell from the music.
//
// Between a teacher and a pupil that is the wrong thing to send. What is
// wanted is the other person's markings *as ink*: rubbed out if they are
// wrong, in a colour that says who wrote them, with the pupil's own
// bookmarks, pins and practice history untouched.
//
// So the strokes travel and the paper does not. They are already the right
// shape for it — points in page fractions, a few kilobytes.
//
// The thing that can go wrong quietly: a score is identified here by the
// hash of its bytes, so markings only land correctly on the very same file.
// When they do not, the app has to say so and name the score it wanted.
// "Nothing happened" is the worst possible answer.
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

// --- The teacher writes, and sends ---------------------------------------
const sent = await A(() => {
  const a = window.__autopage;
  a.marks.set(1, [{ c: "#d4303a", w: 0.0032, p: [0.2, 0.3, 0.4, 0.35] }]);
  a.marks.set(3, [{ c: "#d4303a", w: 0.0032, p: [0.5, 0.5, 0.6, 0.55] }]);
  return a.marksFile("Teacher");
});
check(sent.kind === "marks" && sent.volti === 1, `a markings file is made: volti ${sent.volti}`);
check(Boolean(sent.score?.id) && sent.score.pages === 4,
  `carrying which score it is for: ${sent.score.id?.slice(0, 8)}…, ${sent.score.pages} pages`);
check(sent.score.name.length > 0, `and the score's name, for when it does not match: "${sent.score.name}"`);
check(Object.keys(sent.pages).join(",") === "1,3",
  `only the pages that have anything on them: ${Object.keys(sent.pages).join(", ")}`);
check(JSON.stringify(sent).length < 4000,
  `and it is small enough to send: ${JSON.stringify(sent).length} bytes`);

// --- The pupil receives, onto their own work -----------------------------
const landed = await A((file) => {
  const a = window.__autopage;
  // The pupil's own writing, which must survive the import.
  a.marks.set(1, [{ c: "#2f6feb", w: 0.0032, p: [0.1, 0.1, 0.15, 0.12] }]);
  a.marks.set(3, []);
  const got = a.readMarksFile(JSON.stringify(file));
  if (!got.ok) return { why: got.why };
  a.mergeMarks(got);
  return {
    page1: a.marks.get(1).map((st) => ({ c: st.c, s: st.s ?? null })),
    page3: a.marks.get(3).length,
    authors: a.marksAuthors(),
  };
}, sent);

check(landed.page1?.length === 2, `the pupil's own markings are not replaced: ${landed.page1?.length} on page 1`);
check(landed.page1?.[0].s === null && landed.page1?.[1].s === "Teacher",
  "theirs is tagged with who wrote it, the pupil's is not");
check(landed.page3 === 1, "and markings land on pages the pupil had written nothing on");
check(JSON.stringify(landed.authors) === JSON.stringify(["Teacher"]),
  `the page knows whose markings are on it: ${JSON.stringify(landed.authors)}`);

// They are ink, not a picture: one undo takes the whole import back off —
// every page of it. The history used to record the page on screen and
// nothing else, which is correct for every stroke ever drawn by hand (you
// cannot write on two pages at once) and wrong for an import that lands on
// four. This checks the pages nobody was looking at.
const undone = await A(() => {
  const a = window.__autopage;
  document.getElementById("undoInkBtn").click();
  return { page1: a.marks.get(1).length, page3: a.marks.get(3).length };
});
check(undone.page1 === 1 && undone.page3 === 0,
  `one undo takes the whole import back off, including pages off screen: ${JSON.stringify(undone)}`);

// --- And they can be taken off later, long after undo is gone ------------
const removed = await A((file) => {
  const a = window.__autopage;
  const got = a.readMarksFile(JSON.stringify(file));
  a.mergeMarks(got);
  const before = a.marks.get(1).length;
  const gone = a.removeMarksFrom("Teacher");
  return { before, gone, left: a.marks.get(1).map((st) => st.c), authors: a.marksAuthors() };
}, sent);
check(removed.gone === 2 && removed.left.length === 1 && removed.left[0] === "#2f6feb",
  `a teacher's markings come off in one go, leaving the pupil's: ${removed.gone} removed`);
check(removed.authors.length === 0, "and nobody else's markings are left on the score");

// --- The wrong score has to be said out loud -----------------------------
const wrong = await A((file) => {
  const other = JSON.parse(JSON.stringify(file));
  other.score.id = "not-this-one";
  other.score.name = "Hark the Herald.pdf";
  return window.__autopage.readMarksFile(JSON.stringify(other));
}, sent);
check(wrong.ok === false && /Hark the Herald/.test(wrong.why),
  `markings for another score name it: "${wrong.why}"`);

// --- And so does every other way of being wrong --------------------------
const junk = await A(() => {
  const a = window.__autopage;
  return {
    notJson: a.readMarksFile("this is not json at all").why,
    notMarks: a.readMarksFile(JSON.stringify({ hello: "world" })).why,
    empty: a.readMarksFile(JSON.stringify({ kind: "marks", pages: {} })).why,
    newer: a.readMarksFile(JSON.stringify({ kind: "marks", volti: 99, pages: { 1: [] } })).why,
  };
});
check(Object.values(junk).every((w) => typeof w === "string" && w.length > 10),
  `every kind of bad file gets a sentence, not silence: ${JSON.stringify(junk).slice(0, 150)}`);
check(/newer version/.test(junk.newer), `a file from a future version says so: "${junk.newer}"`);

// --- The panel offers it, and only when there is a score -----------------
await p.click("#scoreTab");
check(!(await A(() => document.getElementById("marksRow").hidden)),
  "the swap is offered while a score is open");
check(await A(() => document.getElementById("marksTheirsRow").hidden),
  "and the remove button is not, with nobody else's markings on the page");

const offered = await A((file) => {
  const a = window.__autopage;
  a.mergeMarks(a.readMarksFile(JSON.stringify(file)));
  return {
    hidden: document.getElementById("marksTheirsRow").hidden,
    label: document.getElementById("dropMarksBtn").textContent,
  };
}, sent);
check(offered.hidden === false && /Teacher/.test(offered.label),
  `and appears, naming them, once their markings are on it: "${offered.label}"`);

// --- A round trip: it survives being written out and read back ----------
const round = await A((file) => {
  const a = window.__autopage;
  const text = new TextDecoder().decode(new TextEncoder().encode(JSON.stringify(file)));
  const got = a.readMarksFile(text);
  return { ok: got.ok, count: got.count, from: got.from };
}, sent);
check(round.ok && round.count === 2 && round.from === "Teacher",
  `and survives the trip through a file: ${round.count} markings from ${round.from}`);

// --- Who it is from, and who it is for ----------------------------------
//
// The file has a "from" and nothing filled it: markings arrived as "their
// markings" because the app never asked whose hand it was. Asked once, in
// Setup, rather than on every send.
await p.click("#setupToggle");
await p.fill("#myName", "  Mrs Kim  ");
const mine = await A(() => window.__autopage.marksFile(
  localStorage.getItem("autopage.marksFrom") ?? ""));
check(mine.from === "Mrs Kim", `what is sent says whose hand it is: "${mine.from}"`);

// A list, so an address is not hunted for every time. On this device only —
// the app has no server and sends this nowhere.
const added = await A(() => {
  const a = window.__autopage;
  return {
    blank: a.addPerson("", "x@y.com"),
    bad: a.addPerson("Nobody", "not an address"),
    ok: a.addPerson("Teacher", "teacher@example.com"),
    noMail: a.addPerson("Mum", ""),
    stored: JSON.parse(localStorage.getItem("autopage.people") ?? "[]"),
  };
});
check(added.blank.length > 5 && added.bad.length > 5,
  `a person needs a name, and a bad address is refused: "${added.bad}"`);
check(added.ok === "" && added.noMail === "",
  "a name alone is enough — not everybody is reached by email");
check(added.stored.map((x) => x.name).join(",") === "Teacher,Mum",
  `and they are kept: ${added.stored.map((x) => x.name).join(", ")}`);

// Adding the same name again replaces rather than duplicates: the second
// entry is a corrected address, not a second person.
const again = await A(() => {
  const a = window.__autopage;
  a.addPerson("Teacher", "newmail@example.com");
  return JSON.parse(localStorage.getItem("autopage.people"));
});
check(again.length === 2 && again.find((x) => x.name === "Teacher").mail === "newmail@example.com",
  `the same name again corrects the address rather than making a second: ${again.length} people`);

// The chips are where the sending happens, and only while a score is open.
await p.click("#scoreTab");
const chips = await A(() => [...document.querySelectorAll("#marksTo .person-send")].map((b) => b.textContent));
check(JSON.stringify(chips) === JSON.stringify(["Teacher", "Mum"]),
  `the people are offered where the markings are: ${JSON.stringify(chips)}`);

// And removing one takes it off both lists.
const afterDrop = await A(() => {
  const a = window.__autopage;
  a.writePeople(a.readPeople().filter((x) => x.name !== "Mum"));
  return {
    setup: document.querySelectorAll("#peopleList .person").length,
    send: [...document.querySelectorAll("#marksTo .person-send")].map((b) => b.textContent),
  };
});
check(afterDrop.setup === 1 && JSON.stringify(afterDrop.send) === JSON.stringify(["Teacher"]),
  `removing somebody takes them off both lists: ${JSON.stringify(afterDrop.send)}`);

// The honest part: the app did not mail anything, and must not look as though
// it did. It used to say so in a line under the list, and that is what this
// checked for. The line went with every other standing explanation (the words
// are in docs/copy.md), so what is left to check is that the box is clear
// rather than carrying a stale reason from the last name that was refused.
const note = await A(() => document.getElementById("peopleNote").textContent);
check(note.trim() === "",
  `and nothing stale is left in its place: "${note.trim()}"`);

// --- The words, which is what the whole thing was failing on ------------
//
// Reported from the stand: "why do I press download to save?" The answer was
// that nothing there was saving. The writing goes to storage as it is drawn;
// the one button that looked like saving made a copy to give away, and the
// word "save" was doing two other unrelated jobs on the same screens.
const words = await A(() => {
  const txt = (id) => document.getElementById(id)?.textContent?.trim() ?? "";
  return {
    pen: txt("saveMarkedBtn"),
    offline: txt("offlineBtn"),
    pdf: txt("marksPdfBtn"),
    send: txt("sendMarksBtn"),
    tell: txt("tellBtn"),
    // Receiving is gone as a concept: markings come through Open, like a
    // score, because being handed a file and being asked which kind of
    // file it is are two different things and only one of them is the
    // player's job.
    noReceive: !document.getElementById("marksFileInput"),
  };
});
check(words.pen === "PDF", `the pen bar's button says what it makes: "${words.pen}"`);
check(!/save/i.test(words.offline), `"save" is not also the word for fetching 13 MB: "${words.offline}"`);
// "Your writing is saved as you go. These make a copy for someone else." sat
// above these buttons and this checked for it. It came from a report — "why do
// I press download to save?" — and it went with every other standing
// explanation; the words are in docs/copy.md. What is still checked, below and
// above, is that no button here uses the word save for something that is not
// saving, which is the half of that answer the app can give without a sentence.
/**
 * What it makes, and nothing about who or where.
 *
 * It has been both. "for anyone" while it was the button for handing a copy
 * to somebody, then "for a folder" when the button that filed was removed
 * and this one took that job — and then neither, because the tail was the
 * part that kept needing to change. "for a folder없애줘."
 *
 * The button makes a PDF of the score with the writing on it. That sentence
 * is true wherever the file ends up, which is why it is the one on the
 * button. What is still held here is the half that was ever a fault: it must
 * not name a person, because it opens a save dialog, and a name on a button
 * that opens a Save dialog is the oldest complaint in this app.
 */
check(/^PDF with my writing$/i.test(words.pdf.trim()),
  `the PDF button says what it makes: "${words.pdf}"`);
check(!/\b(anyone|someone|somebody|them|her|him)\b/i.test(words.pdf),
  `and names nobody, because it files: "${words.pdf}"`);
check(words.noReceive, "and there is no Receive button, because receiving is not a thing you do");
check(words.tell.length > 0 && !/Card/.test(words.tell),
  `one way to tell somebody about the app: "${words.tell}"`);

// Nothing anywhere may call an export "save" again.
const stray = await A(() => [...document.querySelectorAll("button, label.btn, a.btn")]
  .map((b) => b.textContent.trim())
  .filter((t) => /^save/i.test(t)));
check(stray.length === 0, `no button starts with "save" any more: ${JSON.stringify(stray)}`);

// Said once, at the moment the doubt happens, and then never again.
//
// The toast is dismissed between the two openings on purpose: it lasts six
// seconds, so without clearing it the first message is still on screen and
// the check reads "it said it again" when nothing said anything. That is the
// test watching its own leftovers, which has happened in here before.
const told = await A(() => {
  const toast = document.getElementById("toast");
  localStorage.removeItem("autopage.penTold");
  document.getElementById("writeTab").click();
  const first = toast.textContent;
  document.getElementById("writeTab").click(); // closes
  toast.click(); // read it, dismiss it
  document.getElementById("writeTab").click(); // opens again
  return { first, again: toast.textContent, flag: localStorage.getItem("autopage.penTold") };
});
check(/saved as you go/.test(told.first), `picking up the pen says it once: "${told.first}"`);
check(told.flag === "yes" && !/saved as you go/.test(told.again),
  "and not again — explaining itself every time is worse than explaining it badly once");

// --- Markings arrive through Open, like everything else -----------------
//
// "Receive markings" was reported as simply not understandable, and it is:
// receiving is not something this app does. Somebody sends you a file, it
// lands in whatever app they sent it with, and you open it. Knowing what it
// has been handed is the app's job, not the player's.
//
// So the real test is that the ordinary Open — the one scores come through
// — takes a markings file and does the right thing with it.
import { writeFileSync } from "node:fs";
const tmp = "/tmp/claude-0/-home-user-metronome-app/0ae8d09b-7fe2-57d4-90b4-7fab83c150d1/scratchpad";
const theirs = await A(() => {
  const a = window.__autopage;
  a.removeMarksFrom("Teacher");
  a.marks.set(1, [{ c: "#2f6feb", w: 0.0032, p: [0.1, 0.1, 0.15, 0.12] }]);
  a.marks.set(2, []);
  return {
    ...a.marksFile("Mrs Kim"),
    pages: { 2: [{ c: "#d4303a", w: 0.004, p: [0.4, 0.4, 0.5, 0.45] }] },
  };
});
writeFileSync(`${tmp}/their-markings.json`, JSON.stringify(theirs));

await p.setInputFiles("#swapFileInput", `${tmp}/their-markings.json`);
await p.waitForFunction(() => (window.__autopage.marks.get(2) ?? []).length > 0, { timeout: 15000 })
  .then(() => check(true, "a markings file opened the ordinary way lands on the score"))
  .catch(() => check(false, "a markings file opened the ordinary way lands on the score"));

check(await A(() => window.__autopage.marks.get(1).length) === 1,
  "without disturbing the score that is already open, or the player's own writing");
check(await A(() => window.__autopage.marksAuthors().includes("Mrs Kim")),
  "and it knows whose they are");

// Said over everything, because Open can be pressed from anywhere and the
// Markings panel may never have been in front of them.
const toast = await A(() => document.getElementById("toast").textContent);
check(/Mrs Kim/.test(toast), `and says so where it can be seen: "${toast}"`);

// A markings file for a different score must say so there too, rather than
// looking like a score that failed to open.
writeFileSync(`${tmp}/wrong-markings.json`, JSON.stringify({
  ...theirs, score: { ...theirs.score, id: "somebody-elses", name: "Hark the Herald.pdf" },
}));
await p.setInputFiles("#swapFileInput", `${tmp}/wrong-markings.json`);
await p.waitForFunction(
  () => /Hark the Herald/.test(document.getElementById("toast").textContent),
  null, { timeout: 15000 })
  .then(() => check(true, "and markings for another score say which, over everything"))
  .catch(() => check(false, "and markings for another score say which, over everything"));

// --- Tapping a name must not open a Save dialog -------------------------
//
// Reported: "send my marking 하면 저장하는 화면이 나와". Quite right, and
// nothing was being sent. handOver tried showSaveFilePicker first, which is
// the right order for a marked PDF — usually wanted in a folder — and the
// wrong one for markings, which are wanted by a *person*, and a save picker
// cannot reach one.
await A(() => {
  const w = window;
  w.__picker = 0; w.__shared = null; w.__downloaded = null;
  w.showSaveFilePicker = async () => { w.__picker++; throw Object.assign(new Error("no"), { name: "AbortError" }); };
  w.__realShare = navigator.share;
  navigator.share = async (data) => {
    w.__shared = {
      files: (data.files ?? []).map((f) => f.name),
      type: (data.files ?? [])[0]?.type,
      text: data.text,
      // The link travels as `url`, beside the sentence rather than inside
      // it, so a chat app is handed a URL instead of a paragraph with five
      // hundred characters of base64 in the middle of it.
      url: data.url,
    };
  };
  // Answers the way a real browser does — by type, not yes to everything.
  // Saying yes to everything is how a test passes while the phone it is
  // standing in for refuses the file and opens a download.
  const SHAREABLE = new Set(["text/plain", "application/pdf", "text/csv", "image/png"]);
  navigator.canShare = (d) => (d?.files ?? []).every((f) => SHAREABLE.has(f.type));
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download) { w.__downloaded = this.download; return; }
    return click.call(this);
  };
});

await p.click("#scoreTab");
await A(() => { window.__autopage.marks.set(1, [{ c: "#d4303a", w: 0.0032, p: [0.2, 0.3, 0.4, 0.35] }]); });
await p.locator("#marksTo .person-send").first().click();
await p.waitForFunction(
  () => /markings (mailed|shared|downloaded)/.test(localStorage.getItem("autopage.startLog") ?? ""),
  null, { timeout: 15000 }).catch(() => {});

const lastLog = () => A(() =>
  (localStorage.getItem("autopage.startLog") ?? "").split("\n").find((l) => /markings /.test(l)) ?? "");

const went = await A(() => ({ picker: window.__picker, shared: window.__shared, downloaded: window.__downloaded }));
check(went.picker === 0, `no Save dialog: the picker was asked ${went.picker} times`);

// --- An address we know, and markings that fit: no file at all ----------
//
// This check used to assert that the share sheet got a .txt, and it was
// right to at the time. Then: "이메일을 저장해놨는데 선생님을 클릭했을때
// 다시 메일주소를 써야되는게 너무 귀찮아" — and that was not a bug, it was
// the only thing a browser can do with an attachment. The sheet has no
// recipient field; `mailto:` has one and cannot attach. So for a registered
// address the markings go *inside the link* instead, and there is nothing to
// attach, nothing to paste, and nothing to download. marks-link.mjs checks
// the link itself; this checks that tapping a name takes that route.
// For one day this went through the share sheet so the link could reach a
// chat, and that cost the address: a sheet has no recipient field, so
// picking Gmail out of it left the To line empty and the stored address had
// to be typed — "이메일주소가 지정된대로 안들어가고 내가 다시 입력해야". A
// name is an address again, and the chat has its own road below.
check(!went.shared && !went.downloaded,
  `nothing is handed over, because there is no file: shared ${JSON.stringify(went.shared)}, downloaded ${JSON.stringify(went.downloaded)}`);
check(/markings mailed to a known address/.test(await lastLog()),
  `the mail is addressed instead: ${JSON.stringify((await lastLog()).slice(0, 110))}`);

// --- And a way to send with nothing to read in it -----------------------
//
// The share-sheet button was hidden as soon as anybody was registered, on
// the grounds that the names did the same job. They do not. A name sends an
// email, and an email can only carry the markings as a long line of
// characters in its body — `mailto:` takes plain text and cannot attach —
// which was reported twice as looking terrible, with a screenshot. The
// route with no link in it is the share sheet, where a chat with the person
// is one tap, and for a while there was no way to reach it at all.
check(await p.locator("#sendMarksBtn").isVisible(),
  "the sheet is still reachable once people are registered");
await A(() => { window.__shared = null; window.__downloaded = null; });
await p.click("#sendMarksBtn");
await p.waitForFunction(() => window.__shared || window.__downloaded, null, { timeout: 15000 }).catch(() => {});
const plain = await A(() => window.__shared);
// A link, not a file. There is nobody to address here, so nothing is lost by
// the sheet — and what goes into it decides what the other end does: a link
// in a chat is tapped, while a file is downloaded, found in Files, shared
// again and handed to Volti.
check(!(plain?.files?.length),
  `and hands the sheet no file to download: ${JSON.stringify(plain?.files)}`);
check(/#m=/.test(plain?.url ?? ""),
  `but the link, as a link: ${JSON.stringify((plain?.url ?? "").slice(0, 44))}`);
check(Boolean(plain) && !/#m=/.test(plain.text ?? ""),
  `with nothing to read in the message: "${plain?.text}"`);

// --- Too much ink for a URL: the file route is still underneath ---------
//
// Markings that arrive *partly* there are worse than markings that arrive as
// an attachment, so past the limit the old route takes over. Grown until the
// real decision flips rather than guessed at with a magic number, because a
// number here would go stale the moment the limit or the compression moves.
const grew = await A(async () => {
  const a = window.__autopage;
  const to = { name: "grow", mail: "t@example.com" };
  const stroke = (i) => ({
    c: "#d4303a", w: 0.0032,
    p: Array.from({ length: 48 }, (_, k) => 0.05 + ((i * 7 + k * 13) % 90) / 100),
  });
  let n = 0;
  for (let round = 0; round < 60; round++) {
    for (const page of [1, 2, 3, 4]) {
      a.marks.set(page, (a.marks.get(page) ?? []).concat(
        Array.from({ length: 40 }, (_, i) => stroke(n + i))
      ));
    }
    n += 40;
    const href = a.marksMailto(to, "jayden", await a.marksLink(a.marksFile("Teacher")));
    if (href.length > a.LINK_LIMIT) return { n, href: href.length, limit: a.LINK_LIMIT };
  }
  return { n, href: -1, limit: a.LINK_LIMIT };
});
check(grew.href > 0,
  `enough ink that no URL will hold it: ${grew.n} strokes a page, ${grew.href} > ${grew.limit} chars`);

await A(() => { window.__shared = null; window.__downloaded = null; localStorage.removeItem("autopage.startLog"); });
await p.locator("#marksTo .person-send").first().click();
await p.waitForFunction(() => window.__shared || window.__downloaded, null, { timeout: 20000 }).catch(() => {});

const big = await A(() => ({ shared: window.__shared, downloaded: window.__downloaded }));
// Plain text, because the Web Share file allowlist does not include
// application/json: canShare answers false, the sheet never opens, and the
// player gets a download and no way to send it. Reported from a phone as
// "send someone 누르면 왜 파일 다운로드가 나오는거야".
check(big.shared?.files?.[0]?.endsWith(".txt"),
  `the share sheet gets the markings as something it will take: ${JSON.stringify(big.shared?.files)}`);
check(big.shared?.type === "text/plain" || !("type" in (big.shared ?? {})),
  "with a type the sheet accepts");
check(/Open it in Volti/.test(big.shared?.text ?? ""),
  `and tells whoever receives it what to do: "${big.shared?.text}"`);
// Why it could not be a link is written down, or the next report of "it
// used to open my mail app" has nothing to go on.
// The whole log, not the newest line: the reason is written before the
// handing-over it caused, so it is the *second* entry down.
const bigLog = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/too big for a link/.test(bigLog),
  `and says why the link was not used: ${JSON.stringify((bigLog.split("\n").find((l) => /too big/.test(l)) ?? bigLog.split("\n")[0] ?? "").slice(0, 110))}`);

// --- And with no share sheet, a file must actually appear ---------------
//
// handOver returns "downloaded" as an instruction to the caller, and this
// caller never carried it out: on a browser with no sheet, tapping a name
// said the markings were saved and produced no file whatsoever.
await A(() => {
  window.__shared = null; window.__downloaded = null;
  navigator.canShare = () => false;
});
await p.locator("#marksTo .person-send").first().click();
await p.waitForFunction(() => window.__downloaded, null, { timeout: 20000 }).catch(() => {});
check(/ \d{4}-\d{2}-\d{2} markings\.txt$/.test(String(await A(() => window.__downloaded))),
  `with no sheet the file still lands: ${await A(() => window.__downloaded)}`);

// And why it fell back is written down, because from outside a download
// looks the same whether the sheet was refused, cancelled or never there.
const why = await A(() => localStorage.getItem("autopage.startLog") ?? "");
check(/markings downloaded/.test(why),
  `the fallback says what happened: ${JSON.stringify((why.split("\n").find((l) => /markings downloaded/.test(l)) ?? "").slice(0, 110))}`);

// …and the one thing a browser cannot do — attach a file to a mailto — is
// offered as the step it can do, with everything else already filled in.
const mail = await A(() => {
  const btn = [...document.querySelectorAll("#toast button")].find((b) => /Email/.test(b.textContent));
  if (!btn) return null;
  let href = null;
  const was = Object.getOwnPropertyDescriptor(window.location, "href");
  btn.click();
  href = window.__mailto ?? null;
  return { label: btn.textContent, href, was: Boolean(was) };
});
check(/Email Teacher/.test(mail?.label ?? ""),
  `and an email to them is one more tap: "${mail?.label}"`);

// --- A folder and a chat, on one device, told apart ---------------------
//
// The configuration every other check here takes half of away: a browser
// with BOTH a save dialog and a share sheet. With only one of them present
// the order inside handOver never shows, and both buttons behave the same
// whichever way round it is — which is what was reported: "a file a folder
// 를 클릭하면 send a link to a chat이랑 똑같이 나오되 txt를 보내는건데".
//
// The one that names a place asks *where* first and the one that names a
// chat asks *who* first. The place button is the PDF now — the markings
// file is gone — so what is held here is the chat half of that pair, on a
// device that offers both roads.
await A(() => {
  const w = window;
  w.__picked = null; w.__shared = null; w.__downloaded = null; w.__picker = 0;
  w.showSaveFilePicker = async (opts) => {
    w.__picker++;
    w.__picked = opts?.suggestedName ?? "";
    return {
      createWritable: async () => ({ write: async () => {}, close: async () => {} }),
    };
  };
  const SHAREABLE = new Set(["text/plain", "application/pdf", "text/csv", "image/png"]);
  navigator.canShare = (d) => (d?.files ?? []).every((f) => SHAREABLE.has(f.type));
});

// The PDF is the one that files now, and export-pdf.mjs holds that. What
// is left to tell apart here is the chat road, which must still ask who
// rather than where even on a device that offers both.
await A(() => { window.__picker = 0; window.__picked = null; window.__shared = null; });
await p.click("#sendMarksBtn");
await p.waitForFunction(() => window.__shared, null, { timeout: 20000 }).catch(() => {});
const chatted = await A(() => ({ picker: window.__picker, shared: window.__shared }));
check(Boolean(chatted.shared?.url),
  `"Send a link to a chat" opens the share sheet with the link: ${JSON.stringify(chatted.shared?.url?.slice(0, 40))}`);
check(chatted.picker === 0,
  `and never the save dialog: the picker was asked ${chatted.picker} times`);

console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad || errs.length ? 1 : 0);
