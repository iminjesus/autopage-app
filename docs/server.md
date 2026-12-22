# Whether Volti should have a server

Written 2026-12-08, undecided. This is the paper for the decision, not the
decision.

## What forced the question

Markings travel between a teacher and a pupil. With no server there are
exactly two ways to carry them, and each is bad at the opposite end:

| | The sender | The recipient |
|---|---|---|
| **Link** (tap a name) | Address filled in, but **ten lines of characters** in the body | **One tap** and it opens |
| | *(carries pins and their notes since `2026-12-22c`; it used to send no link at all once a score had one)* | |
| **File** (My markings, for Volti) | A clean email | **Four steps**: download, open Files, share, pick Volti |

Both were built and both were reported as bad, in that order. They are not
implementation failures. A browser can address a mail or attach to it, never
both, and markings are about two kilobytes of real information — no encoding
puts two kilobytes into twenty characters. The only way to a short link is
for something to hold the bytes and hand back a number.

It also decides a second thing. Voice notes on a bar are a few hundred
kilobytes. As a link: impossible. As an attachment: the four steps above,
every time. **Recording is not worth building until this is settled.**

## What the server would have to do

Almost nothing, which is the good news.

```
POST /m      <bytes>        -> { id }        8 characters
GET  /m/{id}                -> <bytes>
                               gone after N days
```

Two routes. No accounts, no database schema, no sessions. 2 KB today,
a few MB if voice notes ever ship.

## The part that decides whether this is acceptable

**Encrypt in the browser; the key never reaches the server.**

WebCrypto does AES-GCM in about fifteen lines. The key is generated on the
sender's phone and put in the URL *fragment* — the part after `#`, which by
the oldest rule in HTTP is never sent to any server. So:

```
https://iminjesus.github.io/autopage-app/#g=a7f3k2p9.hT8fQ2_xLm4Vn0pRcW9dYe
                                             ^id       ^key, never transmitted
```

About 75 characters. One line in an email. The host stores a blob it cannot
read and has no way to read, and holds no name, no email address and no
account.

This matters more than it sounds, because of what the privacy page already
promises (below). Without encryption the answer to "what do you keep about
my child's lesson?" becomes "the lesson". With it, the honest answer is "a
few kilobytes of noise, for thirty days".

## The options

Figures are from memory and free tiers move — **check each before
committing**. Ranked by how well they fit a static, no-build, one-person app.

### A. Cloudflare Workers + R2 — recommended

**Chosen, then narrowed to KV.** R2 refused to be created without the
dashboard switch and a payment method behind it, and the refusal was a
useful question: two kilobytes is not object-storage-shaped. KV expires an
entry by itself, so the thirty days stopped being a lifecycle rule somebody
has to remember and became a line of code. R2 comes back the day a voice
memo is minutes rather than seconds, because its egress is free.


- Two routes of JavaScript, no server to patch, no container.
- Free tier is generous for this: Workers' daily request allowance is far
  beyond a handful of music teachers; R2 charges nothing for egress, which
  is the bill that bites when audio arrives.
- `volti.<name>.workers.dev` works with no domain at all. A domain later
  shortens the link and costs roughly the price of a coffee a year.
- Cost at this app's size: realistically zero, for a long time.
- Risk: a vendor account that must not lapse, and one API token to keep out
  of the repository — the same discipline the licence key already needs.

### B. A managed backend (Firebase, Supabase)

- More than is needed. Both give a database and auth this app does not want.
- Supabase's free tier pauses a project after a stretch of inactivity, which
  for an app used on Sundays is a trap.
- Firebase's storage has moved behind billing for new projects; verify.
- Worth it only if accounts are coming anyway. They are not, yet.

### C. A small VPS

- Five dollars a month, forever, and it is yours.
- Also yours: the patching, the certificate, the backup, and the 2am outage.
- Choose this only if something else already runs there.

### D. Deno Deploy, Val Town, Netlify or Vercel functions

- All workable. Storage is the question each time — most need a KV add-on,
  and audio-sized blobs get expensive on egress faster than R2.

### E. Stay with no server

- Keep both routes and make each one honest about its cost. That is roughly
  where the app is now.
- A QR code does **not** rescue this: `qr.js` here does versions 1–10, which
  tops out near two hundred bytes. Even a full-size QR holds under three
  kilobytes and would be unscannable off a phone screen. QR becomes useful
  *after* a short link exists, not instead of one.
- Cost: the table at the top, permanently, and no voice notes worth sending.

## What it costs beyond money

These are the real reasons to hesitate, and none of them is the bill.

- **The privacy page has to be rewritten.** It currently says the app has no
  accounts and signs in to nothing, that nothing is collected, that it is
  served as static files, and — in as many words — that *there is nothing
  held about a child either*. Music pupils are often children. Encrypted or
  not, something would be held. That page is a promise and it would have to
  change before the feature ships, not after.
- **A secret to keep.** One API token, never in the repository. The project
  already holds this line for the licence signing key.
- **A retention decision.** Thirty days is a guess. Somebody has to pick a
  number and the page has to state it.
- **Something that can break on a Sunday.** Which is survivable only because
  of the rule already written down: *offline must hold for the service;
  rehearsal features may need the network.* Sharing markings is a rehearsal
  feature. The service does not touch it.
- **The app stops being only static files**, which is currently why it is
  cheap, fast and impossible to take down.

## What would change in the app

Small, and reversible.

- `marksLink` becomes async: encrypt, upload, build the short link.
- **If the upload fails, fall back to today's long link.** Offline keeps
  working, nobody is stranded, and the feature degrades instead of dying.
- `takeSharedLink` learns the `#g=` form: fetch, decrypt, hand to the same
  reader every other route uses.
- `Send as a file` stays. It is the only route that works with no network at
  all, and the only one a desktop teacher can open in one tap.

## What is actually being decided

1. Is a vendor account acceptable at all, or must this stay pure static?
2. Is "encrypted bytes the host cannot read, deleted after N days"
   acceptable to write on the privacy page — and what is N?
3. Are voice notes wanted? If yes, this is a prerequisite, not an extra.

Nothing should be built until 1 and 2 are answered, because the privacy page
is the part that cannot be quietly changed later.
