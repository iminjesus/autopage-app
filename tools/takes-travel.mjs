// A recording goes beside the markings, not inside them.
//
//     음성녹음도 유투브링크처럼 다른 곳이랑 연결하는 방식이 가능할까 …
//     실어 보낼때 녹음 위치는 보내되 음성파일은 따로 보내는게 좋겠는데
//
// Right, and for the reason given: a take is a few hundred kilobytes of
// audio, and packed into the markings file it *is* the markings file — two
// kilobytes of real information wearing a megabyte, and a share sheet that
// refuses the lot because of the half nobody asked about.
//
// So the file carries what a take is — which pin, when, how long, who — and
// the audio travels as its own file. Which means the two halves can arrive
// separately, or one without the other, and most of this file is about that
// being survivable rather than silent.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 820, height: 1100 },
  permissions: ["camera", "microphone"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);
const FIXTURES = new URL("../fixtures/", import.meta.url).pathname;

/** Wait for a pin's takes to be written, by asking until they are. */
const untilTakes = async (pinId, want = 1, tries = 40) => {
  for (let i = 0; i < tries; i++) {
    const n = await A(async (id) => {
      const a = window.__autopage;
      return (await a.takesFor(id)).length;
    }, pinId);
    if (n >= want) return n;
    await p.waitForTimeout(100);
  }
  return 0;
};

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${FIXTURES}menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });

// A pin with a note and a recording on it. The take is put in through the
// app's own store rather than through a microphone, because what is being
// checked is the journey, not the recorder.
const made = await A(async () => {
  const a = window.__autopage;
  a.setWhoAmI("선생님");
  a.openLinkCard([0.35, 0.3]);
  document.getElementById("memoText").value = "Left hand too heavy";
  document.getElementById("linkSave").click();
  await new Promise((r) => setTimeout(r, 300));
  const pin = a.cues[a.cues.length - 1];
  const take = await a.addTake({
    pinId: pin.id, ms: 8200, bpm: 72,
    blob: new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], { type: "audio/webm" }),
    note: "like this",
  });
  return { pin: pin.id, take: take.id };
});
check(Boolean(made.take), "a pin with a recording on it");

// --- what goes out --------------------------------------------------------

const parcel = await A(async () => {
  const got = await window.__autopage.marksParcel("선생님");
  return {
    text: JSON.stringify(got.file),
    names: got.audio.map((f) => f.name),
    types: got.audio.map((f) => f.type),
    sizes: got.audio.map((f) => f.size),
  };
});
{
  const file = JSON.parse(parcel.text);
  const pin = file.cues.find((c) => c.id === made.pin);
  check(pin?.takes?.length === 1, `the take travels as a reference: ${pin?.takes?.length}`);
  check(pin.takes[0].id === made.take, "with its own id, which is what the audio is named after");
  check(pin.takes[0].ms === 8200 && pin.takes[0].by === "선생님",
    `how long it runs and who made it: ${pin.takes[0].ms}ms from ${pin.takes[0].by}`);
  check(!parcel.text.includes("blob") && parcel.text.length < 4000,
    `and no audio in the markings at all — ${parcel.text.length} bytes`);

  check(parcel.names.length === 1, `the sound goes as its own file: ${parcel.names.length}`);
  check(parcel.names[0] === `take-${made.take}.webm`,
    `named after the take, because a file name is the only part that survives the trip: ${parcel.names[0]}`);
  check(parcel.sizes[0] === 8, `carrying the bytes: ${parcel.sizes[0]}`);
}

// --- the other end, markings first ---------------------------------------

/**
 * The other end: no pins, and no recordings either.
 *
 * The takes are cleared through the store directly, because the app has no
 * reason to offer "forget every recording" and a test that leaves them
 * behind is testing a device that already has what is being sent to it —
 * which is how the first run of this file said a reference had arrived with
 * its sound, when what it had found was the sender's own copy.
 */
const wipe = () => A(async () => {
  const a = window.__autopage;
  a.cues.length = 0;
  a.saveCues();
  a.renderCues();
  const db = await new Promise((res) => {
    const r = indexedDB.open("autopage");
    r.onsuccess = () => res(r.result);
  });
  await new Promise((res) => {
    const tx = db.transaction("takes", "readwrite");
    tx.objectStore("takes").clear();
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
});

await wipe();
await A(() => { window.__autopage.setWhoAmI("지혜"); });

{
  const got = await A((text) => {
    const a = window.__autopage;
    const read = a.readMarksFile(text);
    if (!read.ok) return { why: read.why };
    a.mergeMarks(read);
    return { pins: a.cues.length };
  }, parcel.text);
  check(!got.why, `the file is accepted: ${got.why ?? "ok"}`);

  // Polled here rather than in waitForFunction, because the thing to wait
  // for is in IndexedDB and the predicate would have to be async — and an
  // async predicate returns a Promise, which is an object, which is truthy,
  // so waitForFunction passes on the first tick having checked nothing.
  await untilTakes(made.pin);
  const takes = await A(async (id) => {
    const a = window.__autopage;
    const all = await a.takesFor(id);
    return all.map((t) => ({ id: t.id, ms: t.ms, by: t.by, sound: Boolean(t.blob) }));
  }, made.pin);
  check(takes.length === 1, `the recording is on the pin: ${takes.length}`);
  check(takes[0].id === made.take && takes[0].ms === 8200,
    "with its length, so the strip can say 0:08 before anything is tapped");
  check(takes[0].by === "선생님", `and who made it: ${takes[0].by}`);
  check(takes[0].sound === false,
    "and no sound yet, which is the honest state — the audio is its own file");
}

// --- then the sound -------------------------------------------------------

{
  const landed = await A(async ({ name, take }) => {
    const a = window.__autopage;
    const file = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], name,
      { type: "audio/webm" });
    const ok = await a.takeAudio(file);
    const all = await a.takesFor(a.cues[0].id);
    const mine = all.find((t) => t.id === take);
    return { ok, sound: Boolean(mine?.blob), ms: mine?.ms, by: mine?.by };
  }, { name: parcel.names[0], take: made.take });
  check(landed.ok, "the audio file knows which take it is, by its name");
  check(landed.sound, "and fills it in");
  check(landed.ms === 8200 && landed.by === "선생님",
    `without losing what came in the markings: ${landed.ms}ms from ${landed.by}`);
}

// --- and in the other order ----------------------------------------------
//
// The two halves travel separately, so either can be first. A file for a
// take nobody has heard of is kept rather than dropped, because the markings
// may be in the next message.

await wipe();
{
  const kept = await A(async () => {
    const a = window.__autopage;
    const file = new File([new Uint8Array([9, 9])], "take-orphan123.webm",
      { type: "audio/webm" });
    const ok = await a.takeAudio(file);
    return { ok };
  });
  check(kept.ok, "a sound that arrives before its markings is kept, not dropped");
}

// --- a file that is not a take -------------------------------------------

{
  const no = await A(async () => {
    const a = window.__autopage;
    return a.takeAudio(new File([new Uint8Array([1])], "holiday snap.jpg",
      { type: "image/jpeg" }));
  });
  check(no === false, "and anything not named like a take is left alone");
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
