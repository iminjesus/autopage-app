// "Tell someone about Volti" shows a code, and the card with it can be sent.
//
// The share sheet itself cannot be opened here, so navigator.share is stood in
// for and what it was handed is checked. A phone always has a sheet, which is
// how the code went missing: it was only the fallback for not having one.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { encodeQr } from "../qr.js";

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const URL_ = "http://localhost:8123/";

async function open(viewport, sheet) {
  const ctx = await b.newContext({ viewport, permissions: ["camera"], acceptDownloads: true });
  const p = await ctx.newPage();
  p.errs = [];
  p.on("pageerror", (e) => p.errs.push(e.message));
  await p.addInitScript((sheet) => {
    window.__shared = [];
    const set = (k, value) => Object.defineProperty(navigator, k, { value, configurable: true });
    set("canShare", sheet ? () => true : undefined);
    set("share", sheet ? async (d) => {
      window.__shared.push({ url: d.url, text: d.text, files: (d.files ?? []).map((f) => [f.name, f.type, f.size]) });
      if (window.__cancel) throw new DOMException("no", "AbortError");
    } : undefined);
  }, sheet);
  await p.goto(URL_, { waitUntil: "load" });
  await p.waitForFunction(() => window.__autopage);
  // The panel's own opening is tested elsewhere; this is about the button.
  await p.evaluate(() => document.getElementById("tellBtn").click());
  await p.waitForFunction(() => !document.getElementById("tellSend").disabled);
  return p;
}

for (const [name, viewport] of [
  ["phone", { width: 390, height: 844 }],
  ["small phone", { width: 320, height: 568 }],
  ["phone on its side", { width: 844, height: 390 }],
  ["tablet", { width: 820, height: 1180 }],
]) {
  const p = await open(viewport, true);
  const s = await p.evaluate(() => {
    const r = document.getElementById("tellCanvas").getBoundingClientRect();
    return { open: document.getElementById("tellCard").open, w: r.width, h: r.height,
      inside: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
      shared: window.__shared.length };
  });
  check(s.open && s.inside && s.shared === 0, `${name}: the card is up, whole, before anything is sent`);
  check(Math.abs(s.w / s.h - 0.8) < 0.01, `${name}: and not squashed (${Math.round(s.w)}x${Math.round(s.h)})`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/tell-${name.replace(/ /g, "-")}.png` });
  await p.context().close();
}

const p = await open({ width: 390, height: 844 }, true);
const want = encodeQr(URL_);
const same = await p.evaluate((want) => {
  const c = document.getElementById("tellCanvas");
  // The card says where it put the code. Repeating the layout here meant
  // this went red every time the card was set again, which is a test of
  // the test.
  const { left, top, cell } = JSON.parse(c.dataset.qr);
  const g = c.getContext("2d");
  return want.length * cell > 300 && want.every((row, y) => row.every((v, x) =>
    (g.getImageData(left + x * cell + (cell >> 1), top + y * cell + (cell >> 1), 1, 1).data[0] < 128) === !!v));
}, want);
check(same, "every module on the card is the encoder's, and big enough to scan");

await p.click("#tellSend");
await p.click("#tellLink");
const [card, link] = await p.evaluate(() => window.__shared);
check(card?.files[0]?.[1] === "image/png" && card.files[0][2] > 5000 && card.text.includes(URL_),
  `the card goes as a picture, with the address: ${JSON.stringify(card)}`);
check(link?.url === URL_ && !link.files.length, `the link goes as a link: ${link?.url}`);
await p.evaluate(() => { window.__cancel = true; });
await p.click("#tellSend");
check(await p.isHidden("#tellNote"), "cancelling the sheet does nothing else");
await p.click("#tellClose");
check(!(await p.evaluate(() => document.getElementById("tellCard").open)), "and it closes");
check(!p.errs.length, `no page errors ${p.errs.join("; ")}`);

const d = await open({ width: 1280, height: 800 }, false);
const [dl] = await Promise.all([d.waitForEvent("download"), d.click("#tellSend")]);
check(dl.suggestedFilename() === "Volti.png", "with no share sheet the card is saved instead");
await d.click("#tellLink");
await d.waitForFunction(() => /Link copied|http/.test(document.getElementById("tellNote").textContent));
check(true, "and the link is copied, or shown");

await b.close();
console.log(bad ? `${bad} FAILED` : "the code is one tap away, and can be passed on");
process.exit(bad ? 1 : 0);
