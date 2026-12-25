// The library that never opens and never fails.
//
// "갑자기 첫페이지가 열리고 여기에서 open a score안됨" — the start screen with
// an empty list, and picking a file did nothing whatsoever. Both at once,
// from a browser with two Volti tabs open.
//
// `indexedDB.open()` has three endings and only two were handled. When
// another tab holds the database open at an older version, the request fires
// `blocked` and then does nothing: no success, no error, ever. The promise
// never settles, so every await behind it never returns — which is not an
// error anything can catch, log or recover from. The score list awaited it
// and stayed empty; opening a file awaited it and stopped.
//
// DB_VERSION is 2, so one tab still running a release from before the
// recordings store blocks every newer tab on the device.
//
// The contract under test is the one that was missing rather than wrong:
// openDb always comes back, and what it says is what to do.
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
await p.waitForFunction(() => Boolean(window.__autopage), null, { timeout: 20000 });

// --- The screen with no score on it still has a gear ---------------------
//
// The dock lives inside the Setup panel, and the panel was unhidden by
// openScore and nowhere else. So a device that could not open a score had no
// chrome at all: no Setup and no Copy diagnostics. Everything that explains
// the trouble sat behind the thing that was broken.
//
// "탭정리 새로열어 새로고침해도 첫화면그대로", with nothing on the screen to
// press or to read.
await p.waitForTimeout(600);
const start = await A(() => ({
  score: Boolean(window.__autopage.state.scoreId),
  gear: Boolean(document.getElementById("setupToggle")?.offsetParent),
  open: Boolean(document.getElementById("fileInput")),
  write: document.getElementById("writeTab")?.hidden ?? null,
}));
check(!start.score, `the premise: no score is open: ${JSON.stringify(start.score)}`);
check(start.gear, "and the gear is on the screen anyway");
// The way back from an emptied library is a backup file, and it goes in
// through Open a score like everything else — no button, and Open is on the
// first screen, so it does not need the gear either.
check(start.open, "so a backup can still be opened with an empty library");
check(start.write === true, "while the Write tab waits for something to write on");

// A request that fires `blocked` and then goes quiet, which is what a second
// tab on an older release does to this one.
const blocked = await A(async () => {
  const real = indexedDB.open.bind(indexedDB);
  indexedDB.open = () => {
    const req = {};
    setTimeout(() => req.onblocked?.({}), 10);
    return req;
  };
  const began = Date.now();
  try {
    await window.__autopage.openDb();
    return { settled: true, how: "opened", ms: Date.now() - began };
  } catch (err) {
    return { settled: true, how: "refused", why: err.message, ms: Date.now() - began };
  } finally {
    indexedDB.open = real;
  }
});
check(blocked.how === "refused",
  `a blocked open comes back instead of hanging: ${JSON.stringify(blocked.how)}`);
check(/another volti tab/i.test(blocked.why ?? ""),
  `and says which tab is in the way: ${JSON.stringify(blocked.why)}`);
check(blocked.ms < 2000, `without waiting out the whole budget first: ${blocked.ms}ms`);

// And a request that says nothing at all, because `blocked` is not fired by
// every browser and the silence is identical from in here.
const silent = await A(async () => {
  const real = indexedDB.open.bind(indexedDB);
  indexedDB.open = () => ({});
  const began = Date.now();
  try {
    await window.__autopage.openDb();
    return { how: "opened", ms: Date.now() - began };
  } catch (err) {
    return { how: "refused", why: err.message, ms: Date.now() - began };
  } finally {
    indexedDB.open = real;
  }
});
check(silent.how === "refused",
  `a request that never answers is answered anyway: ${JSON.stringify(silent.how)}`);
check(/close any other volti tabs/i.test(silent.why ?? ""),
  `and says what to do about it: ${JSON.stringify(silent.why)}`);
check(silent.ms < 20000, `within a bounded wait: ${silent.ms}ms`);

// --- And the screen must not call it an empty library --------------------
//
// `catch { return [] }` made a library that would not open look exactly like
// one with nothing in it, so the start screen said nothing was there over
// the top of somebody's whole repertoire.
const said = await A(async () => {
  const real = indexedDB.open.bind(indexedDB);
  indexedDB.open = () => {
    const req = {};
    setTimeout(() => req.onblocked?.({}), 10);
    return req;
  };
  try {
    await window.__autopage.renderRecent();
  } catch (err) {
    /* the screen is what is under test, not this */
  } finally {
    indexedDB.open = real;
  }
  return {
    trouble: window.__autopage.libraryTrouble(),
    onScreen: document.getElementById("scoreError")?.textContent ?? "",
  };
});
check(/another volti tab/i.test(said.trouble ?? ""),
  `the reason is kept: ${JSON.stringify(said.trouble)}`);
check(/still here/.test(said.onScreen) && /another volti tab/i.test(said.onScreen),
  `and said where somebody is standing: ${JSON.stringify(said.onScreen)}`);

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "the library opens, or says why not");
process.exit(bad || errs.length ? 1 : 0);
