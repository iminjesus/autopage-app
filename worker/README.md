# volti-marks

The one piece of server Volti has. It holds a few kilobytes of **encrypted**
markings for thirty days and hands them back. It cannot read them: the key
is made on the sender's phone and travels in the fragment of the link, after
the `#`, which is never sent to any server.

```
POST /m        <ciphertext>   -> { "id": "a7f3k2p9xy", "days": 30 }
GET  /m/{id}                  -> <ciphertext>, or 404 once it is gone
```

No accounts, no database, no sessions, no record of who.

## Deploying it

From this directory, once:

```sh
npx wrangler login                          # opens a browser
npx wrangler kv namespace create MARKS      # prints an id
# paste that id over PASTE_THE_ID_FROM_WRANGLER_HERE in wrangler.toml
npx wrangler deploy
```

The first `deploy` on a new account also asks you to choose a
`workers.dev` subdomain. That is a name, not a URL — type `iminjesus`, not
`https://iminjesus.workers.dev`. It is chosen once for the whole account and
every worker on it shares it. It does **not** appear in the links people
receive, so its length does not matter.

The last command prints the URL it is live at, something like

```
https://volti-marks.<your-subdomain>.workers.dev
```

**That URL goes into `SHARE_HOST` in `app.js`.** Until it does, the app keeps
using its old self-contained long link, so nothing breaks in the meantime.

## The thirty days

Nothing to configure. Every entry is written with a thirty-day expiry and KV
deletes it itself; after that `get` returns nothing and the app says the
link has expired. The promise on the privacy page is kept by the thing that
holds the bytes, rather than by a sweep somebody has to remember to set up.

This is why KV and not R2. The blobs are two kilobytes, R2 has to be enabled
in the dashboard behind a payment method, and its expiry is a lifecycle rule
you configure separately. If voice memos ever grow into minutes rather than
seconds, R2 becomes the right answer again — it charges nothing for egress.

## What to watch

- **Size cap** is 512 KB, in `MAX_BYTES`. Markings are about two kilobytes.
  Raise it deliberately when voice memos ship — an open endpoint with a
  generous cap is somebody else's free file host.
- **Allowed origins** are in `ALLOWED`. An `Origin` header is whatever the
  caller claims, so this is tidiness rather than a wall; the size cap and
  Cloudflare's own rate limiting are the real limits.
- **Cost** at this app's size is nothing. R2 charges no egress, which is the
  bill that would otherwise bite when voice memos arrive.
