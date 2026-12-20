// Choosing a recording without leaving the app.
//
//     search YouTube, 여러개 유투브 중 하나 선택, 화면 확대, 가로로 돌리기,
//     share화살표 선택. 링크 카피 여기까지 가는길이 너무 멀어
//
// Seven moves to choose between five results. The list can be read here
// instead, and then choosing one is the whole thing.
//
// The request goes to googleapis.com with the player's own key. That key is
// never in the repository and never in a test — the API is stood in for here,
// in the page, so what is checked is this app's half: that the question asked
// is the right one, that what comes back becomes rows, that a row chosen goes
// where it should, and that every way the API can say no is said out loud
// rather than swallowed.
//
// What this cannot see: whether googleapis.com answers a real key. The one
// thing measured about the live service is that it allows the browser to ask
// at all — `access-control-allow-origin: https://iminjesus.github.io` came
// back for the app's own origin, which is why this route exists.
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

const FIXTURES = new URL("../fixtures/", import.meta.url).pathname;

/** Stand in for googleapis.com, and remember what was asked. */
const answers = async (reply, status = 200) => {
  await p.route("https://www.googleapis.com/**", async (route) => {
    await A((u) => { window.__asked = u; }, route.request().url());
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(reply),
    });
  });
};

const RESULTS = {
  items: [
    {
      id: { videoId: "aaa111" },
      snippet: {
        title: "Schumann — The Happy Farmer",
        channelTitle: "A Pianist",
        thumbnails: { medium: { url: "https://i.ytimg.com/vi/aaa111/mq.jpg" } },
      },
    },
    {
      id: { kind: "youtube#channel" },            // not a video; dropped
      snippet: { title: "A Channel", channelTitle: "Somebody" },
    },
    {
      id: { videoId: "bbb222" },
      snippet: { title: "The Happy Farmer, op. 68", channelTitle: "Another" },
    },
  ],
};

// The thumbnails are real YouTube addresses on purpose — that is what the API
// hands over — but nothing here needs the picture, and a test that reaches the
// internet is a test that is red on the day the internet is.
const DOT = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
await p.route("https://i.ytimg.com/**", (route) =>
  route.fulfill({ status: 200, contentType: "image/gif", body: DOT }));

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${FIXTURES}menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 25000 });

// In Setup the search is a short list of one-tap offers. The box is the
// fallback underneath them and is not shown while there is something to tap,
// so waiting for it here would be waiting for the thing that means no offers
// were found.
const openFind = async () => {
  const already = await A(() => !document.getElementById("sheetScore").hidden);
  if (!already) await p.click("#scoreTab");
  await p.waitForSelector("#findFrom .find-offer", { state: "visible", timeout: 5000 });
};

// --- with no key, nothing changes ----------------------------------------
//
// The old way has to keep working, because a key is a chore and most people
// will never do it. "Search YouTube" still leaves for YouTube.
await openFind();
check((await A(() => window.__autopage.ytKey())) === "",
  "a fresh device has no key");
check(!(await p.isVisible("#findHits")), "with no results list in the way");
check(await p.isVisible("#findBox"),
  "the box is there, at the bottom, for when none of the offers is right");
check((await p.inputValue("#findWords")) === "",
  "and empty, what used to fill it being the first offer above it now");
{
  const order = await A(() => {
    const f = document.getElementById("findFrom").getBoundingClientRect();
    const x = document.getElementById("findBox").getBoundingClientRect();
    return { offers: Math.round(f.top), box: Math.round(x.top) };
  });
  check(order.offers < order.box,
    `under the offers rather than over them (offers ${order.offers}, box ${order.box})`);
}
check(!(await p.isVisible("#ytKeyToggle")),
  "with no standing chore in front of somebody who only wanted to tap the title");

// The key is a chore, and it belongs with the box: both are for the search
// the offers could not make. That is the pin card, and anywhere with nothing
// to offer.
{
  await A(() => window.__autopage.openLinkCard([0.5, 0.5]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#memoTabLink");
  await p.waitForSelector("#findBox", { state: "visible", timeout: 5000 });
  check(await p.isVisible("#ytKeyToggle"), "where the box is, the key is offered");
  check(/add a YouTube key/i.test(await p.textContent("#ytKeyToggle")),
    `said as what it buys: "${await p.textContent("#ytKeyToggle")}"`);
  await A(() => window.__autopage.closeLinkCard());
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 5000 });
}
await openFind();

// --- with a key, the list is read here ------------------------------------
await answers(RESULTS);
await A(() => window.__autopage.setYouTubeKey("test-key-not-a-real-one"));
// Tapping an offer is the whole search: it was the decision, and reaching
// back up to a button afterwards was the second tap this list exists to
// remove.
const offered = (await p.locator("#findFrom .find-offer").first().textContent()).trim();
await p.locator("#findFrom .find-offer").first().click();
await p.waitForSelector(".find-hit", { timeout: 10000 });

{
  const asked = await A(() => window.__asked ?? "");
  const u = new URL(asked);
  check(u.pathname === "/youtube/v3/search", `it asks YouTube to search: ${u.pathname}`);
  check(u.searchParams.get("q") === offered,
    `for the offer that was tapped: "${u.searchParams.get("q")}"`);
  check(u.searchParams.get("type") === "video",
    "for videos, not channels and playlists that cannot be pinned");
  check(u.searchParams.get("key") === "test-key-not-a-real-one",
    "with the key that is on this device");
}

{
  const hits = await A(() => window.__autopage.findHits);
  check(hits.length === 2, `the videos become rows: ${hits.length}`);
  check(hits.every((h) => h.id && h.id !== "undefined"),
    `each one knows which video it is: ${hits.map((h) => h.id).join(", ")}`);
  check(!hits.some((h) => h.title === "A Channel"),
    "and what is not a video is left out rather than pinned as a broken link");
  const shown = await p.locator(".find-hit").count();
  check(shown === 2, `and they are on screen: ${shown}`);
  check((await p.locator(".find-hit-title").first().textContent()).includes("Happy Farmer"),
    "titled by what the video is called");
  check((await p.locator(".find-hit-who").first().textContent()) === "A Pianist",
    "and by who put it up, which is how two of the same piece are told apart");
}

// --- choosing one, from Setup --------------------------------------------
//
// There is no spot yet, so it goes through the sheet a shared recording goes
// through rather than a second way of asking the same question.
{
  await p.locator(".find-hit").first().click();
  await p.waitForSelector("#aimLayer", { state: "visible", timeout: 8000 });
  check(await p.isVisible("#aimLayer"),
    "choosing one in Setup asks where on the music it belongs");
  check(!(await p.isVisible("#findHits")),
    "and the list is put away, so yesterday's answer cannot be tapped again");

  const box = await p.locator("#aimLayer").boundingBox();
  await p.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.62);
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 8000 });
  check((await p.inputValue("#linkUrl")) === "https://www.youtube.com/watch?v=aaa111",
    `and the chosen video is in the box: "${await p.inputValue("#linkUrl")}"`);
  await p.click("#linkSave");
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 8000 });
  check((await A(() => window.__autopage.recording)) === "https://www.youtube.com/watch?v=aaa111",
    "pinned, with nothing typed and nothing copied");
}

// --- choosing one from inside the pin card -------------------------------
//
// There the spot is already chosen, so it fills the address instead of asking
// again.
{
  await A(() => window.__autopage.openLinkCard([0.7, 0.7]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#memoTabLink");
  await p.waitForSelector("#findBox", { state: "visible", timeout: 5000 });
  await p.click("#linkSwap");
  await p.fill("#findWords", "happy farmer");
  await p.click("#findGo");
  await p.waitForSelector(".find-hit", { timeout: 10000 });
  await p.locator(".find-hit").nth(1).click();
  await p.waitForFunction(
    () => document.getElementById("linkUrl").value.includes("bbb222"), { timeout: 5000 });
  check((await p.inputValue("#linkUrl")) === "https://www.youtube.com/watch?v=bbb222",
    `in the card it fills the address rather than asking where again: "${await p.inputValue("#linkUrl")}"`);
  check(!(await p.isVisible("#aimLayer")), "and does not put the sheet up over its own card");
  await A(() => window.__autopage.closeLinkCard());
}

// --- every way it can go wrong is said out loud ---------------------------
{
  // In the pin card, because that is where the box lives: these are about
  // what a failed search says, and a search has to be typed to be failed.
  await A(() => window.__autopage.openLinkCard([0.4, 0.4]));
  await p.waitForSelector("#linkCard", { state: "visible", timeout: 5000 });
  await p.click("#memoTabLink");
  await p.waitForSelector("#findBox", { state: "visible", timeout: 5000 });
  await answers({ error: { message: "API key not valid. Please pass a valid API key." } }, 400);
  await p.fill("#findWords", "anything");
  await p.click("#findGo");
  await p.waitForFunction(() => /would not answer/.test(window.__autopage.findSaid),
    { timeout: 10000 }).catch(() => {});
  check(/API key not valid/.test(await A(() => window.__autopage.findSaid)),
    `Google's own words, not mine: "${await A(() => window.__autopage.findSaid)}"`);
  check((await A(() => window.__autopage.findHits)).length === 0,
    "and no stale rows left behind a failed search");
  check(!(await p.isDisabled("#findGo")), "the button comes back, so it can be tried again");

  await answers({ items: [] });
  await p.click("#findGo");
  await p.waitForFunction(() => /Nothing came back/.test(window.__autopage.findSaid),
    { timeout: 10000 }).catch(() => {});
  check(/Nothing came back/.test(await A(() => window.__autopage.findSaid)),
    `an empty answer is not a silent one: "${await A(() => window.__autopage.findSaid)}"`);

  // The network gone, which is the Sunday case.
  await p.route("https://www.googleapis.com/**", (route) => route.abort("failed"));
  await p.click("#findGo");
  await p.waitForFunction(() => /Could not reach/.test(window.__autopage.findSaid),
    { timeout: 10000 }).catch(() => {});
  check(/Could not reach/.test(await A(() => window.__autopage.findSaid)),
    `and neither is a dead network: "${await A(() => window.__autopage.findSaid)}"`);
  check(!(await p.isDisabled("#findGo")), "with the button still usable afterwards");
  await A(() => window.__autopage.closeLinkCard());
  await p.waitForSelector("#linkCard", { state: "hidden", timeout: 5000 });
}

// --- the key is the player's, and stays on the device ---------------------
{
  check((await A(() => window.__autopage.ytKey())) === "test-key-not-a-real-one",
    "the key is kept for next time");
  const stored = await A(() => Object.keys(localStorage).filter((k) => /yt-key/.test(k)));
  check(stored.length === 1, `in this device's own storage and nowhere else: ${stored.join(", ")}`);
  const marks = await A(() => JSON.stringify(window.__autopage.marksFile("Teacher")));
  check(!marks.includes("test-key-not-a-real-one"),
    "and it does not travel in the markings somebody sends their teacher");
}

check(errs.length === 0, `nothing threw: ${errs.join(" | ") || "clean"}`);

await b.close();
console.log(bad ? `\nFAIL ${bad}` : "\nall good");
process.exit(bad ? 1 : 0);
