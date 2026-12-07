// A link short enough to put in an email, and a host that cannot read it.
//
// The self-contained link carries the markings in itself and runs to about
// 2,700 characters — ten lines of base64 filling the screen of whoever
// opens the mail. Reported twice as looking terrible, with a screenshot,
// and it is. Two kilobytes of handwriting cannot be written in twenty
// characters by anybody, so the only way out is for something to hold the
// bytes and hand back a number.
//
// That something must not be able to read a child's lesson. So the bytes
// are locked here with a key this device invents, and the key travels in
// the fragment of the link — the part after `#`, which by the oldest rule
// in HTTP is never sent to any server.
//
// Three things would each be a quiet disaster, and each is checked below:
//
//   1. the lock does not actually lock, and the host holds the lesson in
//      the clear while the privacy page says otherwise;
//   2. the key reaches the host — in the URL, a header, the body, anywhere
//      — which is the same thing with extra steps;
//   3. the round trip does not round-trip, and a teacher's markings arrive
//      as nothing at all.
//
// The real worker cannot be reached from this container, so the host here
// is a stub on another port that behaves the way `worker/src/index.js`
// does. That is a real limitation and it is stated rather than papered
// over: this proves the client's half and the shape of the exchange, not
// Cloudflare.
import { chromium } from "playwright-core";
import { executablePath, CAMERA_ARGS } from "./browser.mjs";
import { createServer } from "node:http";

// --- a host that behaves like worker/src/index.js -----------------------
const held = new Map();
const seen = [];
let refuse = false;

const HOST_PORT = 8124;
const stub = createServer(async (req, res) => {
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
  };
  if (req.method === "OPTIONS") return res.writeHead(204, cors).end();

  if (req.method === "POST" && req.url === "/m") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    seen.push({ url: req.url, headers: { ...req.headers }, body });
    if (refuse) return res.writeHead(503, cors).end("no");
    // The same alphabet the worker uses — no l, o, 0 or 1. The first
    // version of this stub minted `t0abcdefgh`, which the worker's own GET
    // route does not match, so the test 404ed on a link it had just made
    // and blamed the app.
    const id = `tt${"abcdefghijkmnpqrstuvwxyz"[held.size % 24]}qrstuvwx`.slice(0, 10);
    held.set(id, body);
    res.writeHead(200, { "content-type": "application/json", ...cors });
    return res.end(JSON.stringify({ id, days: 30 }));
  }

  const got = /^\/m\/([a-z2-9]{4,24})$/.exec(req.url ?? "");
  if (req.method === "GET" && got) {
    seen.push({ url: req.url, headers: { ...req.headers }, body: Buffer.alloc(0) });
    const blob = held.get(got[1]);
    if (!blob) {
      res.writeHead(404, { "content-type": "application/json", ...cors });
      return res.end(JSON.stringify({ error: "gone" }));
    }
    res.writeHead(200, { "content-type": "application/octet-stream", ...cors });
    return res.end(blob);
  }
  res.writeHead(404, cors).end("no");
});
await new Promise((done) => stub.listen(HOST_PORT, "127.0.0.1", done));
stub.unref();

const b = await chromium.launch({ executablePath, args: CAMERA_ARGS });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ["camera"] });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const A = (fn, arg) => p.evaluate(fn, arg);

console.log("note  the host here is a stub on :8124 shaped like worker/src/index.js —");
console.log("note  this container cannot reach Cloudflare. Client half only.");

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });

// --- A checkout never writes to the real store --------------------------
//
// The deployed address is compiled in, and the suite calls marksLink dozens
// of times. Without this rule every run would put real entries in the real
// namespace, where they would sit for thirty days, and so would an
// afternoon's work on a laptop. Checked before anything sets an override,
// because an override is how this very test reaches its stub.
const fromCheckout = await A(() => ({
  host: window.__autopage.shareHost(),
  where: location.hostname,
}));
check(fromCheckout.host === "",
  `served from ${fromCheckout.where}, the real store is not used: "${fromCheckout.host}"`);

await A((host) => localStorage.setItem("autopage.shareHost", host), `http://localhost:${HOST_PORT}`);
await p.reload({ waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });

// A lesson's worth of real ink: noisy coordinates straight out of a pointer
// event, which is what makes the self-contained link enormous.
const made = await A(() => {
  const a = window.__autopage;
  let seed = 4321;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  a.marks.clear();
  for (const page of [1, 2, 3, 4]) {
    const strokes = [];
    for (let s = 0; s < 10; s++) {
      let x = rnd(), y = rnd();
      const pts = [];
      for (let k = 0; k < 30; k++) { x += (rnd() - 0.5) * 0.01; y += (rnd() - 0.5) * 0.01; pts.push(x, y); }
      strokes.push({ c: "#d4303a", w: 0.0032, p: pts });
    }
    a.marks.set(page, strokes);
  }
  return { file: a.marksFile("Teacher"), name: a.state.name };
});

// --- It is short, which is the whole point ------------------------------
const link = await A((file) => window.__autopage.marksLink(file), made.file);
check(/#g=/.test(link), `the link uses the host: ${link.slice(link.indexOf("#"), link.indexOf("#") + 18)}…`);
check(link.length < 120, `and fits on one line: ${link.length} characters`);

const mail = await A(({ l }) => window.__autopage.marksMailto(
  { name: "Teacher Kim", mail: "teacher.kim@example.com" }, "jayden", l), { l: link });
check(mail.length < 600, `the whole addressed email is now ${mail.length} characters, not six thousand`);

// --- The host holds noise ----------------------------------------------
const put = seen.filter((r) => r.url === "/m");
check(put.length === 1, `one thing was handed over: ${put.length}`);

const stored = put[0]?.body ?? Buffer.alloc(0);
check(stored.length > 100, `and it is the markings' worth of bytes: ${stored.length}`);
// The score's name is in the packed payload in plain UTF-8. If the lock
// works it cannot be anywhere in what the host received.
check(!stored.includes(Buffer.from(made.name ?? "menuet", "utf-8")),
  "the score's name is not findable in what the host holds");
check(!stored.includes(Buffer.from("Teacher", "utf-8")),
  "nor is the name of whoever wrote the markings");
// Packed markings start with the wire version byte; ciphertext should not
// look like the thing it encrypts.
check(stored[0] !== 2 || stored[1] !== 1,
  `and it does not begin like packed markings: ${stored[0]} ${stored[1]}`);

// --- The key never leaves this device -----------------------------------
const key = link.slice(link.indexOf(".") > 0 ? link.lastIndexOf(".") + 2 : 0);
check(key.length > 15, `the key is in the link's fragment: ${key.length} characters`);
const anywhere = seen.map((r) =>
  `${r.url} ${JSON.stringify(r.headers)} ${r.body.toString("latin1")}`).join("\u0000");
check(!anywhere.includes(key), "and it reached the host in no request: not in a URL, a header or a body");
// Only where a "#" would mean something: ciphertext is random bytes and
// contains one about as often as it contains any other byte.
const addressed = seen.map((r) => `${r.url} ${JSON.stringify(r.headers)}`).join("\u0000");
check(!addressed.includes("#"), "no request carried anything from after a #");

// --- And it comes back --------------------------------------------------
//
// Away first, then to the link: going straight there would change only the
// fragment, which reloads nothing. The pupil's own copy is empty to start
// with, as it would be.
await A(() => { window.__autopage.marks.clear(); });
await p.goto("http://localhost:8123/privacy.html", { waitUntil: "load" });
await p.goto(link, { waitUntil: "networkidle" });
await p.waitForFunction(() => (window.__autopage?.marks?.get(1) ?? []).length > 0, { timeout: 30000 })
  .catch(() => {});

const landed = await A(() => ({
  pages: [1, 2, 3, 4].map((n) => (window.__autopage.marks.get(n) ?? []).length),
  authors: window.__autopage.marksAuthors(),
  hash: location.hash,
  said: document.getElementById("toast")?.textContent ?? "",
}));
check(landed.pages.join(",") === "10,10,10,10", `every page arrives: ${landed.pages.join(", ")}`);
check(landed.authors.join() === "Teacher", `in the teacher's name: ${JSON.stringify(landed.authors)}`);
check(landed.hash === "", `and the link is taken off the address: "${landed.hash}"`);
check(!/could not|no longer/i.test(landed.said), `nobody is told it failed: "${landed.said}"`);

// --- A link whose thirty days are up ------------------------------------
//
// It must say so. "Nothing happened" would send a pupil to their teacher
// saying the app is broken, when the answer is simply to send it again.
held.clear();
await p.goto("http://localhost:8123/privacy.html", { waitUntil: "load" });
await p.goto(link, { waitUntil: "networkidle" });
await p.waitForFunction(
  () => /no longer|could not/i.test(document.getElementById("toast")?.textContent ?? ""),
  { timeout: 20000 }).catch(() => {});
const expired = await A(() => document.getElementById("toast")?.textContent ?? "");
check(/no longer there/i.test(expired) && /30 days/.test(expired),
  `an expired link says so, and says how long one lasts: "${expired}"`);

// --- The host is down ---------------------------------------------------
//
// An outage must cost an ugly email, not a lost lesson. The self-contained
// link needs nothing from anybody, so that is what gets built.
refuse = true;
await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", "/workspace/autopage-app/fixtures/menuet-in-g.pdf");
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, { timeout: 20000 });
const fallback = await A(async () => {
  const a = window.__autopage;
  // Emptied *and written down* before anything else. The successful round
  // trip above merged forty strokes, and merging saves — so without this
  // the reload below restores them and the count depends on whether the
  // save had landed yet. It passed alone and failed in the suite, which is
  // the signature of a test timing itself rather than measuring anything.
  a.marks.clear();
  await a.saveMarks();
  a.marks.set(2, [{ c: "#d4303a", w: 0.0032, p: [0.2, 0.3, 0.4, 0.35] }]);
  return a.marksLink(a.marksFile("Teacher"));
});
check(/#m=/.test(fallback), "a host that refuses falls back to the self-contained link");
check(!/#g=/.test(fallback), "and does not hand out a link to something that was never stored");

// Which must still work, or the fallback is a decoration.
await p.goto("http://localhost:8123/privacy.html", { waitUntil: "load" });
await p.goto(fallback, { waitUntil: "networkidle" });
await p.waitForFunction(() => (window.__autopage?.marks?.get(2) ?? []).length > 0, { timeout: 30000 })
  .catch(() => {});
const landedBack = await A(() => ({
  page2: (window.__autopage.marks.get(2) ?? []).length,
  authors: window.__autopage.marksAuthors(),
}));
check(landedBack.page2 === 1 && landedBack.authors.join() === "Teacher",
  `and the fallback link still lands its markings: ${landedBack.page2} on page 2, from ${JSON.stringify(landedBack.authors)}`);

check(errs.length === 0, `no page errors: ${errs.join(" | ") || "none"}`);

console.log(bad ? `\n${bad} failed` : "\nall good");
await b.close();
stub.close();
process.exit(bad ? 1 : 0);
