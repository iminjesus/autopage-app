// The blue disc on top of the chorus.
//
// A cue pin marks where a recording gets to, so where it has to sit is where
// the music is. From the stand, on a dense page: a play button over the
// middle of the chorus, covering the notes somebody is trying to read.
//
// Two answers, and they are different answers. Move it — the pin belongs
// near that bar, just not on it. Or put them away altogether, for somebody
// who does not want discs on their music at all.
//
// The one thing that must not happen either way is a recording opening
// because its pin was dragged off the notes: a tab opening mid-service is
// the feature fighting the player.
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

// A pin in the middle of the page, which is where the complaint came from.
await A(() => {
  const id = window.__autopage.state.scoreId;
  localStorage.setItem(`autopage-cues:${id}`,
    JSON.stringify([{ p: 1, x: 0.5, y: 0.5, url: "https://example.com/take.mp3" }]));
});
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });

const pin = p.locator(".cue").first();
check(await pin.count() === 1, "a pinned recording shows on the page");

// --- Dragging it off the notes ------------------------------------------
const box = await pin.boundingBox();
const layer = await p.locator("#cueLayer").boundingBox();
let opened = 0;
p.on("popup", () => { opened++; });
await A(() => {
  // A tab opening is the failure this guards; count it rather than let it.
  window.__opened = 0;
  const real = window.open;
  window.open = (...a) => { window.__opened++; return real.call(window, ...a); };
});

await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await p.mouse.down();
// Past the slop, in steps, as a finger moves.
for (let i = 1; i <= 6; i++) {
  await p.mouse.move(box.x + box.width / 2 - i * 14, box.y + box.height / 2 - i * 9);
}
await p.mouse.up();

const after = await A(() => {
  const id = window.__autopage.state.scoreId;
  return { saved: JSON.parse(localStorage.getItem(`autopage-cues:${id}`))[0], opened: window.__opened };
});
check(after.saved.x < 0.5 && after.saved.y < 0.5,
  `it moves where it is dragged: x ${after.saved.x.toFixed(3)}, y ${after.saved.y.toFixed(3)}`);
check(after.opened === 0 && opened === 0,
  `and dragging does not open the recording: ${after.opened} window(s)`);

// Stored as a fraction of the page, like everything else pinned here, so it
// stays put when the score is laid out at another size. Pixels would be
// thrown away by the first rotation.
check(after.saved.x > 0 && after.saved.x < 1 && after.saved.y > 0 && after.saved.y < 1,
  "as a fraction of the page rather than in pixels");

// And it is still there after a reload: a pin that goes back where it was
// has not been moved.
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });
const kept = await A(() => {
  const id = window.__autopage.state.scoreId;
  return JSON.parse(localStorage.getItem(`autopage-cues:${id}`))[0];
});
check(Math.abs(kept.x - after.saved.x) < 0.001, "and stays moved when the score is opened again");

// --- A tap still plays it ------------------------------------------------
await A(() => { window.__opened = 0; const r = window.open; window.open = (...a) => { window.__opened++; }; });
await p.locator(".cue").first().click();
check(await A(() => window.__opened) === 1, "a tap still opens the recording");

// --- Putting them away ---------------------------------------------------
await p.click("#setupToggle");
await p.uncheck("#pinsInput");
check(await A(() => document.getElementById("cueLayer").hidden),
  "turning the pins off takes them off the score");
// There was a line here saying the recordings are still saved and how to get
// them back, and this checked that it showed. It was removed with every other
// standing explanation, on the view that the switch explains itself; the words
// are in docs/copy.md. Nothing is left to assert, so nothing is asserted —
// rather than a weaker check standing in for the one that is gone.

// Per device, not per score: turning them off once per song is the same
// complaint again.
await p.reload({ waitUntil: "networkidle" });
await p.waitForFunction(() => window.__autopage?.state?.pageCount === 4, { timeout: 25000 });
check(await A(() => document.getElementById("cueLayer").hidden),
  "and they stay off across a reload");
check(!(await A(() => document.getElementById("pinsInput").checked)),
  "with the switch showing it");

// The recording itself is untouched — hidden is not deleted.
check((await A(() => {
  const id = window.__autopage.state.scoreId;
  return JSON.parse(localStorage.getItem(`autopage-cues:${id}`) ?? "[]").length;
})) === 1, "the recording is still saved, only hidden");

await p.click("#setupToggle");
await p.check("#pinsInput");
check(!(await A(() => document.getElementById("cueLayer").hidden)), "and come back when asked");

console.log("ERRORS:", errs.length ? errs.join(" | ") : "none");
if (bad) console.log(`${bad} FAILED`);
await b.close();
process.exit(bad || errs.length ? 1 : 0);
