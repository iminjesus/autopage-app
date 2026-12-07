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
npx wrangler login                        # opens a browser
npx wrangler r2 bucket create volti-marks
npx wrangler deploy
```

The last command prints the URL it is live at, something like

```
https://volti-marks.<your-subdomain>.workers.dev
```

**That URL goes into `SHARE_HOST` in `app.js`.** Until it does, the app keeps
using its old self-contained long link, so nothing breaks in the meantime.

## The thirty days, twice

The worker stamps every object with an expiry and refuses to serve one past
it, so the promise on the privacy page holds whatever else happens. That
only stops it being *served*, though — to stop it being *stored*, add a
lifecycle rule to the bucket (R2 → volti-marks → Settings → Object
lifecycle): delete objects 30 days after upload.

Both, because a sweep that is late should not change what anybody is served,
and a check that is right should not leave the bytes on disk for ever.

## What to watch

- **Size cap** is 512 KB, in `MAX_BYTES`. Markings are about two kilobytes.
  Raise it deliberately when voice memos ship — an open endpoint with a
  generous cap is somebody else's free file host.
- **Allowed origins** are in `ALLOWED`. An `Origin` header is whatever the
  caller claims, so this is tidiness rather than a wall; the size cap and
  Cloudflare's own rate limiting are the real limits.
- **Cost** at this app's size is nothing. R2 charges no egress, which is the
  bill that would otherwise bite when voice memos arrive.
