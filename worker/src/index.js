/**
 * Volti's one piece of server.
 *
 * It holds a few kilobytes for a month and hands them back. That is all it
 * does, and the reason it can do so little is that the markings are
 * encrypted before they leave the phone: the key is generated there and
 * travels in the fragment of the link, after the `#`, which by the oldest
 * rule in HTTP is never sent to any server. So this worker stores a blob it
 * cannot read, belonging to nobody it can name.
 *
 *   POST /m        <ciphertext>   -> { id }
 *   GET  /m/{id}                  -> <ciphertext>, or 404
 *
 * No accounts, no database, no sessions, no logs of who. The app falls back
 * to its old long self-contained link whenever this is unreachable, so an
 * outage here is an ugly email rather than a lost lesson.
 */

const KEEP_DAYS = 30;
const KEEP_MS = KEEP_DAYS * 24 * 60 * 60 * 1000;

// 512 KB. Markings are two kilobytes; this leaves room for a long lesson and
// still refuses to be anybody's free file host. Raise it deliberately when
// voice memos ship, not by accident.
const MAX_BYTES = 512 * 1024;

// An id is 10 characters from a 32-letter alphabet: fifty bits, which is not
// a thing anybody enumerates. It does not have to be a secret — the
// ciphertext is useless without the key, which never arrives here — but
// guessable ids would still let somebody count other people's lessons.
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // no l, o, 0, 1
const ID_LEN = 10;

function newId() {
  const bytes = new Uint8Array(ID_LEN);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/**
 * Which pages may talk to this.
 *
 * Not a security boundary — an Origin header is whatever the caller says it
 * is — but it keeps the endpoint out of other people's web pages, and the
 * browsers that matter here enforce it. The real limits are the size cap
 * above and Cloudflare's own rate limiting.
 */
const ALLOWED = [
  "https://iminjesus.github.io",
  "http://localhost:8123", // the test harness
];

function cors(origin) {
  const ok = ALLOWED.includes(origin) ? origin : ALLOWED[0];
  return {
    "access-control-allow-origin": ok,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

const json = (body, status, origin) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...cors(origin) },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin") ?? "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(origin) });
    }

    // --- Put a set of markings down ------------------------------------
    if (request.method === "POST" && url.pathname === "/m") {
      const declared = Number(request.headers.get("content-length") ?? 0);
      if (declared > MAX_BYTES) {
        return json({ error: "too big" }, 413, origin);
      }
      const body = new Uint8Array(await request.arrayBuffer());
      // Checked again after reading: content-length is the caller's claim.
      if (!body.length) return json({ error: "empty" }, 400, origin);
      if (body.length > MAX_BYTES) return json({ error: "too big" }, 413, origin);

      const id = newId();
      const expires = Date.now() + KEEP_MS;
      await env.MARKS.put(id, body, {
        httpMetadata: { contentType: "application/octet-stream" },
        // Read back on GET, so the promise on the privacy page holds even if
        // the bucket's own lifecycle sweep is late. The sweep reclaims the
        // space; this decides what anybody is served.
        customMetadata: { expires: String(expires) },
      });
      return json({ id, days: KEEP_DAYS }, 200, origin);
    }

    // --- Pick it back up ------------------------------------------------
    const got = /^\/m\/([a-z2-9]{4,24})$/.exec(url.pathname);
    if (request.method === "GET" && got) {
      const object = await env.MARKS.get(got[1]);
      if (!object) return json({ error: "gone" }, 404, origin);

      const expires = Number(object.customMetadata?.expires ?? 0);
      if (expires && Date.now() > expires) {
        // Say it is gone and make it so, rather than waiting for the sweep.
        await env.MARKS.delete(got[1]);
        return json({ error: "gone" }, 404, origin);
      }

      return new Response(object.body, {
        headers: {
          "content-type": "application/octet-stream",
          // A set of markings at an id never changes, so it may be held for
          // as long as it exists. The browser asking twice is a wasted trip.
          "cache-control": `public, max-age=3600, immutable`,
          ...cors(origin),
        },
      });
    }

    return json({ error: "no" }, 404, origin);
  },
};
