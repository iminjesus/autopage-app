/* Offline cache for the app shell. Bump CACHE to ship an update. */
const CACHE = "autopage-v359";

/**
 * Which release this is, in the words the player reads in Setup.
 *
 * The same string as app.js's BUILD, kept in step by tools/release.mjs. It
 * is here because a cache *name* is not a release: a cache can be called
 * autopage-v199 and hold v190's files, and then every comparison of names
 * agrees for ever. This is the thing that can be compared against what the
 * page is actually running.
 */
const BUILD = "2027-01-02r the set names, written in letters the page has";

// The face model lives in its own cache, and that name never changes.
//
// It is 13MB and it is fetched by the page rather than precached here, so a
// shell update must not throw it away — going from "ready for the rehearsal
// room" back to "needs a network" because a stylesheet changed would be the
// worst possible way to lose it. The activate sweep below leaves this alone.
const MODEL_CACHE = "autopage-model";

// Files another app shared into Volti, waiting for the page to collect them.
//
// Android has no file handlers — see the note in app.js — so an attachment
// arrives through the share sheet instead, as a POST. A POST cannot be
// handed to a page directly, so the body is unpacked here, parked in this
// cache, and the page is sent to read it. The sweep below must leave it
// alone: it is a parcel in transit, and activating an update at the wrong
// moment would drop it on the floor.
const SHARED_CACHE = "autopage-shared";
const SHARED_IN = "./shared-in/";
// A link shared in rather than a file: the same parcel shelf, a different
// shelf mark, so the page can tell them apart by the path alone.
const SHARED_LINK = "./shared-link/";
// Files that are big, never change within a release, and are fetched once.
// The hand tracker's vendored files, and the score reader's weights, which
// are fifty-seven megabytes and live at a path with this release's name in
// it. Once either is here there is nothing to ask the network about, and
// asking costs a revalidation of something that cannot have changed.
const MODEL = /\/vendor\/mediapipe\/|\/model\//;

const ASSETS = [
  "./",
  "./index.html",
  "./share.html",
  "./privacy.html",
  // In the shell, though it is a diagnostic rather than part of the app.
  // Left out, a tap on its link with no network falls through to the
  // navigation fallback and serves index.html instead — you ask whether the
  // device can record and the app simply opens again, saying nothing. Ten
  // kilobytes is cheaper than that.
  "./mic-check.html",
  "./open-check.html",
  // Same reason, and it caught us out the same way: every navigation is
  // treated as the shell, and a navigation this release never cached is
  // answered with index.html. So opening the staff page on a device that
  // has the app simply opened the app again — "오선지 쪽은 하나도 안 변하고
  // 있음" — while the file sat on the server answering 200 to anything
  // without a worker in front of it.
  "./staff.html",
  "./staff-draw.js",
  "./score-read.js",
  "./score-engrave.js",
  "./staff-shift.js",
  "./pdf-edit.js",
  "./vector-shift.js",
  "./scan.js",
  "./chord-read.js",
  "./chords.html",
  "./style.css",
  "./app.js",
  "./qr.js",
  "./transpose.js",
  "./chord-paint.js",
  "./export-pdf.js",
  "./tempo.js",
  "./tuner.js",
  "./backup.js",
  "./practice.js",
  "./dates.js",
  "./marks-wire.js",
  "./photo-page.js",
  "./score-title.js",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./fixtures/menuet-in-g.pdf",
  "./vendor/pdf.js",
  "./vendor/pdf-lib.js",
  "./vendor/pdf.worker.js",
];

/**
 * Fill the new cache from the network, not from the browser's HTTP cache.
 *
 * cache.addAll() fetches with the default cache mode, so on a host that sends
 * a max-age — GitHub Pages sends ten minutes — a brand new worker faithfully
 * fills its brand new cache with the copies the browser already had. The
 * version number changes, the old cache is swept away, and the app on the
 * device is still the old one. Pressing Check for update did exactly nothing
 * and said it had updated.
 *
 * `cache: "reload"` is the same trick respond() uses below, applied where the
 * snapshot is actually taken: go to the network, and refresh the HTTP cache on
 * the way past.
 *
 * All or nothing, like addAll was: a half-filled cache is a mixed version of
 * the app, and a failed install leaves the working old worker in charge, which
 * is the better of the two.
 */
/**
 * One file, fetched past the HTTP cache, with room for the connection to be
 * bad at it.
 *
 * Install is all or nothing by design — half a release is the mixed version
 * this whole arrangement exists to prevent — but that makes a single dropped
 * request cost the entire update, silently, and leave the device on the old
 * version with nothing to show for it. A rehearsal room's wifi drops
 * requests, and the shell is a dozen files including a 1.4MB worker. So it
 * asks again before giving up.
 */
/**
 * A URL the edge has never seen, so it cannot hand back a stale copy of it.
 *
 * `cache: "reload"` gets past the browser's own HTTP cache but not past the
 * CDN in front of GitHub Pages, which keeps its own ten minutes. A worker
 * installing inside the ten minutes after a push could therefore fill a
 * brand new cache with the files from before it — the right name over the
 * wrong release, which is the state nothing downstream can detect.
 *
 * Stored under the clean URL: the query string is for the fetch alone.
 */
const past = (url) => `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(CACHE)}`;

async function fetchFresh(url, tries = 3) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(new Request(past(url), { cache: "reload" }));
      if (res.ok) return res;
      // A 404 is an answer, and it will be the same answer next time.
      if (res.status >= 400 && res.status < 500) throw new Error(`${url} -> ${res.status}`);
      last = new Error(`${url} -> ${res.status}`);
    } catch (err) {
      if (/-> 4\d\d$/.test(err.message)) throw err;
      last = err;
    }
    await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
  throw last ?? new Error(`${url} failed`);
}

/** Tell whatever pages are open how an install is getting on. Uncontrolled
 *  ones too: the page that pressed the button is still the old worker's. */
function tell(what) {
  self.clients
    .matchAll({ includeUncontrolled: true })
    .then((all) => { for (const client of all) client.postMessage(what); })
    .catch(() => { /* nobody to tell */ });
}

async function fillCache() {
  // Everything is fetched before anything is stored, so the cache goes from
  // one whole release to the next and is never a mixture of the two.
  //
  // Together, not one after another. Twenty-six files in a row pay twenty-six
  // round trips before a byte of the last one arrives, and on a phone that is
  // most of the wait — measured at 1.2s a request, nineteen of them had been
  // served when the page gave up on the whole update. The browser caps how
  // many go at once by itself, so this is not twenty-six connections.
  let done = 0;
  tell(`filling:0/${ASSETS.length}`);
  const fresh = await Promise.all(
    ASSETS.map(async (url) => {
      const res = await fetchFresh(url);
      tell(`filling:${++done}/${ASSETS.length}`);
      return [url, res];
    })
  );
  /**
   * And it has to be this release that arrived.
   *
   * A fill that is *wrong* is worse than a fill that *fails*: a failed
   * install leaves the working old worker in charge, while a wrong one takes
   * over under the right name and nothing afterwards can tell. So the one
   * cheap check that distinguishes them is made here, before anything is
   * stored, and a mismatch throws.
   */
  const shell = fresh.find(([url]) => url === "./app.js");
  if (shell) {
    const text = await shell[1].clone().text();
    if (!text.includes(BUILD)) {
      throw new Error(`app.js is not ${BUILD} — the copy served was stale`);
    }
  }

  const c = await caches.open(CACHE);
  await Promise.all(fresh.map(([url, res]) => c.put(url, res)));
}

self.addEventListener("install", (e) => {
  e.waitUntil(fillCache().then(() => self.skipWaiting()));
});

/**
 * Which release this worker is serving.
 *
 * The page asks on launch so it can tell, from a few kilobytes, whether what
 * is published is a different release — without refetching a shell that is
 * almost always the one it already has.
 */
self.addEventListener("message", (e) => {
  if (e.data === "which-cache") e.source?.postMessage(`cache:${CACHE}`);
  /**
   * Fill it again, over the top, without being replaced.
   *
   * The way out of a cache with the right name and the wrong files. The
   * worker itself is the release it claims to be — the script on the server
   * is the one already installed — so `update()` finds nothing to do and
   * there is otherwise no road back. Every shell entry is overwritten, so
   * there is no moment with no cache, and the verify above means a repair
   * that would store the wrong files fails instead.
   */
  if (e.data === "refill") {
    e.waitUntil(
      fillCache().then(
        () => tell("refilled:ok"),
        (err) => tell(`refilled:${err?.message ?? "failed"}`)
      )
    );
  }
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE && k !== MODEL_CACHE && k !== SHARED_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Latest when there is a network, instant when there is not — and, the case
 * that actually bites, instant when there is a network that goes nowhere.
 *
 * "Offline" is not a state a device reports honestly. A rehearsal room with a
 * wifi that no longer routes, or a captive portal waiting for a login nobody is
 * going to give it, leaves fetch() hanging rather than failing, and a plain
 * network-first worker sits there with a blank screen while someone is trying
 * to start playing. So the network gets a short head start and then loses to
 * whatever is already on the device.
 *
 * The head start only applies when there is something to fall back to. With no
 * cached copy there is nothing to be gained by giving up early — that is the
 * first download of the 13MB model, and it is allowed to take as long as it
 * takes.
 */
const NETWORK_GRACE_MS = 2500;

// One verdict for the whole page load, not one per file.
//
// Paying the grace period on every request meant a dead wifi cost two and a
// half seconds times a dozen files — ten seconds of blank screen with someone
// waiting to start playing, which is not meaningfully better than not working.
// The first request to time out has already established what the network is;
// the rest of the load takes its word for it and comes straight off the disk.
// A request that does come back clears the verdict at once, so a network that
// recovers is picked up on the next thing fetched rather than after a wait.
const DEAD_FOR_MS = 10000;
let deadUntil = 0;

// The app shell is a snapshot, and a snapshot is all-or-nothing.
//
// Every file used to be resolved on its own — network first, cache if the
// network was slow — so one page load could take index.html from one release
// and app.js from the next. That is not a slightly older app, it is an app
// that does not exist: a new script against a page without the elements it
// expects, or a new page laid out by the previous stylesheet, which put the
// score off the bottom of the screen and read, to the person holding it, as
// the page turns having stopped working.
//
// Install has already fetched one coherent release past the HTTP cache, so
// the shell is served from that cache and nothing else. New versions arrive
// the way they are supposed to — a new worker, a new cache, one reload — not
// by racing file by file.
const SHELL = new Set(ASSETS.map((u) => new URL(u, self.location.href).href));

function isShell(request) {
  if (request.mode === "navigate") return true;
  return SHELL.has(new URL(request.url).href);
}

async function respond(request) {
  if (isShell(request)) {
    /**
     * This release's cache, and no other.
     *
     * `caches.match()` searches every cache there is, in the order they were
     * created — so the oldest one answers first. The shell is served
     * cache-first and never revalidated, which is the whole point of it, so
     * one cache the activate sweep failed to remove is enough to serve an
     * older release for ever, under a worker reporting the newest name.
     *
     * Reported as "전체적으로 옛날버전으로 돌아갔어", with Check for update
     * saying "Already the newest" every time, because by cache *name* it
     * was. Scoped, an old cache is inert rather than authoritative, and the
     * sweep is a tidy-up rather than the only thing holding the app
     * together.
     */
    const mine = await caches.open(CACHE);
    const hit =
      (await mine.match(request)) ??
      (request.mode === "navigate" ? await mine.match("./index.html") : null);
    // Only if this release never cached it: then there is nothing coherent to
    // be had and the network is the best answer available.
    return hit ?? fetch(request);
  }

  const cached = await caches.match(request);

  // The model's files are 13MB and their paths never change within a release.
  // Once they are here there is nothing to ask the network about.
  if (cached && MODEL.test(request.url)) return cached;

  // `cache: "no-cache"` revalidates instead of trusting the browser's own HTTP
  // cache. Without it "network first" is a lie on any host that sends a
  // max-age — GitHub Pages sends ten minutes — because the fetch is answered
  // from that cache and the worker faithfully stores the stale copy. It is
  // what made Check for update do nothing for ten minutes after a push. A
  // revalidation is a 304 and costs almost nothing.
  const network = fetch(request, { cache: "no-cache" }).then((res) => {
    if (res && res.ok) {
      deadUntil = 0;
      const copy = res.clone();
      const target = MODEL.test(request.url) ? MODEL_CACHE : CACHE;
      caches.open(target).then((c) => c.put(request, copy)).catch(() => {});
    }
    return res;
  });

  if (!cached) {
    return network.catch(() =>
      request.mode === "navigate" ? caches.match("./index.html") : Response.error()
    );
  }

  // Already known to be going nowhere: serve from the disk now and let the
  // refetch settle whenever it settles.
  if (Date.now() < deadUntil) {
    network.catch(() => {});
    return cached;
  }

  return Promise.race([
    network.catch(() => cached),
    wait(NETWORK_GRACE_MS).then(() => {
      deadUntil = Date.now() + DEAD_FOR_MS;
      return cached;
    }),
  ]);
}

/**
 * Only this app's own files.
 *
 * The worker used to answer every GET the page made, which was harmless while
 * the page only ever asked for its own files. It stopped being harmless the
 * moment it could talk to Google: a signed-in Drive download is a 200 with
 * `ok` true, so it would have been copied into the shell cache — somebody
 * else's private score sitting in a cache that outlives the sign-in, and a
 * cache that grows by a megabyte per song.
 *
 * Drive is gone from the app now, so that particular leak cannot happen. The
 * restriction stays: a cache keyed on "whatever the page fetched" is a
 * standing invitation to the next version of that bug, and this app has no
 * business storing anybody else's bytes.
 */
/**
 * Something was shared into Volti.
 *
 * The share sheet sends a multipart POST to the manifest's `share_target`
 * action. There is no server to receive it and there does not need to be:
 * the body is read here, the files are parked in SHARED_CACHE, and the
 * answer is a redirect to the app, which collects them on startup.
 *
 * The parking happens before the redirect is returned, so the page cannot
 * arrive and find an empty cache — the order is the whole mechanism.
 *
 * A body that will not parse is not an error worth showing. The app opens
 * empty, exactly as it does from the home screen.
 */
/**
 * The web address inside what another app shared.
 *
 * The share sheet hands a link over in whichever field the sending app felt
 * like using. YouTube on Android sends `text` holding the URL and sometimes a
 * title with it; the spec has a `url` field and Chromium appends the address
 * to `text` when a target does not declare one. So all three are looked at,
 * and the first thing in them that is a web address wins. Nothing here parses
 * YouTube in particular: a link to a recording is a link.
 */
function linkShared(form) {
  for (const field of ["url", "text", "title"]) {
    const said = form.get(field);
    if (typeof said !== "string") continue;
    const found = said.match(/https?:\/\/[^\s"'<>]+/);
    if (found) return found[0];
  }
  return "";
}

async function takeShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll("files").filter((f) => f && f.name && f.size);
    const link = linkShared(form);
    if (link) {
      // Parked rather than put in the address, because the address is the
      // easiest thing in the world to lose — a reload, a restored tab, a
      // manifest whose start_url wins — and this is the whole parcel.
      const cache = await caches.open(SHARED_CACHE);
      await cache.put(
        new Request(new URL(`${SHARED_LINK}${Date.now()}`, self.location).href),
        new Response(link, { headers: { "content-type": "text/plain" } })
      );
    }
    if (files.length) {
      const cache = await caches.open(SHARED_CACHE);
      const at = Date.now();
      for (const [i, file] of files.entries()) {
        // The name travels in the URL because that is the only part of a
        // cached entry the page is guaranteed to get back, and the name is
        // how the app tells markings from a score.
        const where = new URL(
          `${SHARED_IN}${at}-${i}/${encodeURIComponent(file.name)}`,
          self.location
        ).href;
        await cache.put(
          new Request(where),
          new Response(file, {
            headers: { "content-type": file.type || "application/octet-stream" },
          })
        );
      }
    }
  } catch (err) {
    // Nothing to hand over.
  }
  return Response.redirect(new URL("./index.html?shared=1", self.location).href, 303);
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (e.request.method === "POST" && url.pathname.endsWith("/shared")) {
    e.respondWith(takeShare(e.request));
    return;
  }
  if (e.request.method !== "GET") return;
  e.respondWith(respond(e.request));
});
