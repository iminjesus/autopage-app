// The offer with the artist in it outlives a tap on the one without.
//
// "Just the title" was remembered as the answer for the score, and stood in
// for the recommendation from then on, so the artist never came back.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const p = await (await b.newContext({ permissions: ["camera"] })).newPage();
await p.goto("http://localhost:8123/", { waitUntil: "load" });
await p.waitForFunction(() => window.__autopage);
let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const offers = await p.evaluate(async () => {
  const app = window.__autopage;
  app.state.scoreId = "s1";
  app.state.name = "HF_G.pdf";
  const run = (str, size, top) => ({ str, width: str.length * size / 2, transform: [size, 0, 0, size, 40, 792 - top] });
  await app.readTitle({
    getPage: async () => ({ view: [0, 0, 612, 792],
      getTextContent: async () => ({ items: [run("Holy Forever", 24, 50), run("Chris Tomlin", 10, 70)] }) }),
    getMetadata: async () => ({ info: {} }),
  }, "s1");
  const read = () => {
    app.showFindFrom();
    return [...document.querySelectorAll("#findFrom button")].map((x) => x.textContent);
  };
  const fresh = read();
  localStorage.setItem("autopage-search:s1", "Holy Forever");
  return { fresh, after: read() };
});
check(offers.fresh[0] === "Holy Forever Chris Tomlin", `the artist is in the first offer: ${JSON.stringify(offers.fresh)}`);
check(offers.after.includes("Holy Forever Chris Tomlin"), `and still offered after the title alone was tapped: ${JSON.stringify(offers.after)}`);
await b.close();
process.exit(bad ? 1 : 0);
