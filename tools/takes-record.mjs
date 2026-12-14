// Recording a passage, and then recording it again.
//
// What gets recorded here is an instrument, not a voice:
//
//   "여기서 보통 녹음하는건 악기소리가 될것 같애 대부분 30초 이내 부분연습
//    하면서 그 부분을 어떻게 연주하는지 주고 받는 형식"
//
// Which decides nearly everything below. The microphone is opened with all
// three of a browser's helpful processes turned OFF, because they are tuned
// for speech and ruinous for music — and automatic gain in particular
// flattens exactly the dynamics a teacher is recording in order to point
// at. A constraint a browser quietly declines to apply would leave the
// recording happening and the dynamics gone, with nothing saying so, so the
// settings are read back off the track rather than assumed.
//
// The other half is that retakes must cost nothing. There is no "discard?",
// no bin: the button says Again, six live on a pin, the seventh pushes the
// oldest unstarred one off, and a take worth keeping gets a star and then
// nothing can reach it. The thing that would be worst is a take that is
// there until the score is next opened — so this reloads the page.
//
// What this cannot say: how an iPad sounds. `mic-check.html` asked that
// device directly first, and it answered audio/mp4, 67 KB for 3 seconds,
// and the camera still live afterwards.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({
  executablePath,
  args: [...CAMERA_ARGS, "--use-fake-device-for-media-stream"],
});
const ctx = await b.newContext({
  viewport: { width: 412, height: 915 },
  permissions: ["camera", "microphone"],
});
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);

const PDF = "/workspace/autopage-app/fixtures/menuet-in-g.pdf";
const openScore = async () => {
  await p.setInputFiles("#fileInput", PDF);
  await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
};
const chips = () => A(() => [...document.querySelectorAll(".take-chip")].map((n) => n.textContent.trim()));
const record = async (ms) => {
  await p.click("#takeBtn");
  await p.waitForTimeout(ms);
  await p.click("#takeBtn");
  await p.waitForFunction(() => !window.__autopage.takeRunning(), { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(500);
};

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await openScore();

// --- The tab, and the microphone that belongs to it ---------------------
await A(() => window.__autopage.openLinkCard([0.45, 0.4]));
await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
check(await A(() => window.__autopage.micLive) === false,
  "a card opened to type a sentence does not ask for the microphone");

await p.click("#memoTabRec");
await p.waitForFunction(() => window.__autopage.micLive, { timeout: 10000 }).catch(() => {});
check(await A(() => window.__autopage.micLive), "choosing Record opens it, and holds it open");

// --- Opened for an instrument, not a voice -------------------------------
const heard = await A(() => window.__autopage.micSettings ?? {});
check(heard.autoGainControl === false,
  `automatic gain is off, or the dynamics being demonstrated are flattened away: agc ${heard.autoGainControl}`);
check(heard.noiseSuppression === false,
  `noise suppression is off, or a quiet passage is heard as noise: ns ${heard.noiseSuppression}`);
check(heard.echoCancellation === false,
  `echo cancellation is off, or it eats into a sustained note: ec ${heard.echoCancellation}`);

// --- One tap, and it is running -----------------------------------------
check((await p.textContent("#takeBtnLabel")).trim() === "Record",
  "the button says Record while there is nothing to be again");
await p.click("#takeBtn");
await p.waitForTimeout(1200);
const mid = (await p.textContent("#takeBtnLabel")).trim();
check(/^Stop/.test(mid) && /0:0[12]/.test(mid), `and counts while it runs: "${mid}"`);
await p.click("#takeBtn");
await p.waitForTimeout(700);

check((await p.textContent("#takeBtnLabel")).trim() === "Again",
  "then it says Again, which is the whole feature: it asks nothing");

const first = await chips();
check(first.length === 1 && /0:0\d/.test(first[0]), `and the take is on the strip: ${JSON.stringify(first)}`);

// The pin exists already. No Pin button was pressed and there is none to
// press: playing into a spot is what makes it a pin.
const made = await A(() => ({ pins: window.__autopage.cues.length, takes: window.__autopage.cues[0]?.takes ?? 0 }));
check(made.pins === 1 && made.takes === 1,
  `playing into a spot is what makes it a pin: ${made.pins} pin, ${made.takes} take`);
check(await p.isHidden("#linkSave"), "with no Pin button left to do nothing");

// --- Again, and again ----------------------------------------------------
for (const ms of [900, 900, 900, 900, 900]) await record(ms);
const six = await chips();
check(six.length === 6, `six live on a pin: ${six.length}`);

await record(900);
const seven = await chips();
check(seven.length === 6,
  `and the seventh pushes the oldest off rather than asking: still ${seven.length}`);

// --- The one worth keeping ----------------------------------------------
await p.click(".take-chip");                       // the oldest
await p.waitForTimeout(150);
await p.click("#takeKeep");
await p.waitForTimeout(400);
const kept = await chips();
check(kept.filter((c) => c.startsWith("★")).length === 1 && kept[0].startsWith("★"),
  `a star marks the keeper: ${JSON.stringify(kept)}`);

// Six more, and the starred one is still there. This is the promise the
// whole design rests on: you never delete a take, you stop caring about it.
for (let i = 0; i < 6; i++) await record(800);
const after = await chips();
check(after.filter((c) => c.startsWith("★")).length === 1,
  `six more takes do not reach it: ${JSON.stringify(after)}`);
check(after.length === 7, `six spare, plus the one being kept: ${after.length}`);

// --- And they come back --------------------------------------------------
const before = await A(async () => {
  const a = window.__autopage;
  const all = await a.takesFor(a.cues[0].id);
  return { n: all.length, bytes: all.map((t) => t.blob?.size ?? 0), star: all.filter((t) => t.star).length };
});
check(before.bytes.every((n) => n > 1000), `every take is real audio: ${JSON.stringify(before.bytes)}`);

await A(() => window.__autopage.closeLinkCard());
await p.waitForTimeout(300);
check(await A(() => window.__autopage.micLive) === false,
  "closing the card puts the microphone down");

await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 30000 }).catch(() => {});
await p.waitForTimeout(500);

const back = await A(async () => {
  const a = window.__autopage;
  const pin = a.cues[0];
  if (!pin) return { pins: 0 };
  const all = await a.takesFor(pin.id);
  return { pins: a.cues.length, takes: pin.takes ?? 0, n: all.length,
           bytes: all.map((t) => t.blob?.size ?? 0), star: all.filter((t) => t.star).length };
});
check(back.pins === 1, `the pin survives the score being opened again: ${back.pins}`);
check(back.n === before.n && back.star === 1,
  `with its takes and the one being kept: ${back.n} of ${before.n}, ${back.star} starred`);
check(JSON.stringify(back.bytes) === JSON.stringify(before.bytes),
  "byte for byte, which is the difference between a recording and a promise of one");

// --- Tapping the pin plays it -------------------------------------------
await A(() => { window.open = () => { window.__wentOut = (window.__wentOut ?? 0) + 1; }; });
await p.click("#cueLayer .cue");
await p.waitForTimeout(400);
check(await p.isVisible("#linkCard") && (await A(() => window.__wentOut ?? 0)) === 0,
  "tapping a recorded pin opens it here, not a browser tab");
check(await p.isVisible("#takeBox"),
  "and opens on the recordings, because that is what this pin is");

check(errs.length === 0, `no page errors: ${errs.join(" | ") || "none"}`);

console.log(bad ? `\n${bad} failed` : "\nall good");
await b.close();
process.exit(bad ? 1 : 0);
