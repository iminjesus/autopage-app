# Decisions

Why the obvious approaches were not taken. Each of these was considered and
rejected for a specific reason, not overlooked.

## Reading the PDF, but not optical music recognition

These are not the same thing, and conflating them cost this project a design
iteration. OMR exists because a *scanned* score is pixels: the structure was
thrown away and has to be inferred back. A PDF exported from notation software
never lost it — staff lines, barlines and glyphs are still discrete drawing
operations with coordinates. Reading those is parsing, and it is exact.

Counting measures per page needs about eighty lines and no model. That is what
the app does, and it is why there is no setup step.

Full OMR remains rejected for scanned scores:

- Accuracy varies with engraving quality, and handwritten scores are poor.
- Errors need a correction UI, which is where most of the effort in such a
  project ends up going.
- OMR cannot run in the browser, so it forces a preprocessing service into the
  architecture and breaks the offline PWA model.
- An OMR error is not a one-time setup annoyance. A misrecognized measure
  becomes a spot that misaligns **every single time** that passage is played.

A scanned score therefore gets manual turning, and says so. Extending the
vector reader from barlines to noteheads is the path to knowing what each page
*sounds* like — which would let the audio matcher work on a score it has never
heard, with no run-through at all.

## Not general score following

Real-time audio-to-score alignment (online DTW, or an HMM) gives continuous
position. It is the right tool if you want to highlight the current measure.
For turning pages it is overkill: the app needs one binary decision per page.

It also fails in a specific way that matters. Online DTW searches a local band
around the current estimate, so it handles wrong notes and rubato well but
cannot follow a jump — especially a jump *backwards*, which is what happens
constantly while practicing. Recovering from that needs global re-localization,
which is a project of its own.

Restricting scope to performance sidesteps this entirely: performances run
start to finish, in order, at a stable tempo.

## Not staff or barline detection

Detecting staff systems by horizontal pixel projection, and barlines by
vertical runs within a system, is quite tractable on printed scores. It was the
plan while the goal was still "highlight the current measure."

Once the goal narrowed to "turn at the last measure," it became unnecessary.
The trigger is an audio event; the app never needs to know where anything is on
the page. The renderer just draws.

## Not metronome dead reckoning alone

Counting measures from tempo and time signature is nearly free, and it is used
here — but only to open a detection window, never to trigger a turn. Alone it
drifts: a player who breathes, holds a fermata, or eases into a phrase will be
seconds off by the end of a page. Seconds are fine for arming a window; they
are not fine for deciding when to turn.

## Not gesture as the primary control

A face gesture is a perfectly good pedal replacement on its own, and it is the
lower-risk build. It is the complement rather than the primary because the goal
is to not think about page turns at all. Gestures still require a deliberate
act at a musically inconvenient moment.

It stays always-live, bidirectional, and doubles as a resync — so the automatic
path can afford to be conservative.

## Not a rehearsal pass

The first working version asked the player to run the score once and tap at each
page end, which gave the matcher its templates. It worked, and it was wrong: a
per-score setup ritual is a pedal with extra steps, and the whole point was to
remove the pedal.

Reading the measures out of the PDF replaced it. The template capture survives,
but it now happens silently on every turn instead of being something to do.

## Not a clock standing behind the matcher

The schedule used to turn the page when its window closed with no match, so a
missed detection would not strand the player. That is the wrong trade. A clock
knows how much time has passed while someone played; it has no idea *what* they
played. Under it, practising a different piece with the score open advances the
pages, and so does a room that merely sounds busy — both were reproduced.

Now a page whose ending the reader understood turns only when that ending is
heard. Missing a turn costs one tap. Turning on the wrong music costs the
performance, and quietly teaches the player that the thing cannot be trusted.

Pages the reader could not parse keep the old behaviour, because for those
there is nothing to match against and time is the only signal there is.

## Not a tempo setting

There was a tempo field, and a tap-tempo button beside it. Both are gone.

Once the matcher drove the turns, the tempo only positioned the listening
window — and a test settled it: with the field left at 120 while the recording
played at 144, every turn still landed on the music. A control that can be 20%
wrong without changing the outcome is not a control, it is a chore.

The bar length is now measured instead. A page heard out from one turn to the
next spans its own length, so dividing by its measure count gives the tempo,
and the first page supplies it for the rest.

## Not a Bluetooth pedal

That is the thing being replaced. Pedal-style remotes send arrow keys, so the
app supports them anyway — it costs one keydown listener.

## The iPad is the target, so its constraints are the design

Everything here is a browser app, which makes "where does it run" feel like a
detail. It is not. On a stand, mid-piece, the player touches nothing — and that
is precisely the state an iPad interprets as "nobody is here", dims, and locks.
A page turner whose screen has gone dark is not a page turner, so the screen
wake lock is not a polish item; it is the first requirement, ahead of any
gesture. It is also not fire-and-forget: the system releases the lock on every
trip away from the app and hands back a dead handle, so it has to be asked for
again on return, and the panel reports whether it is actually held rather than
whether it was requested.

The rest follows from the same picture. The score is stored and reopened where
it was left, because picking a file out of iCloud Drive at the start of a piece
is the exact thing this app exists to avoid — and because that closes the loop,
a way to open a *different* score had to be added in the same change, since the
picker lived on an empty screen that would now never be seen. The tap zones stop
short of the home indicator, where a swipe leaves the app. And the tilt becomes
the default gesture on a touch device: at arm's length on a stand, an eyelid gap
is a handful of pixels and the angle between the eyes is almost unchanged.

## The landing screen was where people were being lost

A file picker was the only thing on it. To find out whether any of this works
you first had to go looking through iCloud Drive for a PDF, and a trip like that
is one most people do not come back from — the app was asking for commitment
before it had shown anything. So a four-page minuet ships with it and "Try it
with a sample score" is the first button: from a cold link to a working score
with a camera watching your face is now one tap.

The other half is that a browser tab is not the app. Run from the home screen it
is full screen, the score fills the iPad, and it is somewhere you can find
again. Safari has no install prompt to hook — `beforeinstallprompt` is Chrome's,
and on iOS nothing ever appears — so anyone who does not already know the Share
menu trick simply never installs. Writing the two steps out is the entire fix,
and it is the kind of thing that only looks unnecessary to someone who already
knows it.

A QR code carries the third case: the link arrives on a laptop and the iPad is
the device it is for. The encoder is vendored rather than fetched, like pdf.js
and for the same reason, and it is checked by decoding its own output rather
than by comparing pictures — two well-regarded reference encoders disagree with
each other on the same input and both are right, because the padding is free.
Comparing against one of them anyway did find three real bugs first: a generator
polynomial built in reverse, format bits laid down mirrored, and a penalty rule
that missed every pattern touching the edge of the symbol, which had the mask
chosen almost at random.

## Deferring the model was only safe once something guaranteed it arrived

A cold visit downloaded 14.11MB, of which 13.3 was the face model and its
runtime, because the camera started at boot. That is what the link cost to hand
to somebody — a blank screen and 14MB before they had seen anything, which is
the opposite of easy to distribute.

The obvious fix is to defer it, and the obvious fix is wrong on its own: a
rehearsal room with no signal is a normal place to open a score, and an app that
downloads its gesture lazily is an app whose gesture is missing exactly when it
matters. So the deferral only shipped alongside the guarantee. The model is
fetched the moment there is a reason to believe it will be wanted — a score
opened, or the app launched from the home screen, since nobody installs
something to look at it once — and the panel states which of the two conditions
holds rather than leaving it to be found out on a stand. Landing costs 0.50MB;
opening a score costs the rest.

The related discovery was that "offline" is not the hard case. A device with no
network fails fast and the cache answers. A wifi that is connected and going
nowhere leaves `fetch` hanging, and a network-first worker waits on it — twelve
files at two and a half seconds each, ten seconds of blank screen with someone
waiting to play. The network now loses to the disk after a grace period, and the
first timeout settles the verdict for the whole load rather than each file
re-learning it: 10.2s to 2.7s. None of this was visible from reading the code,
which is why `tools/offline.mjs` serves the app from a server it can tell to
stop answering — mocking it in the browser would have intercepted the requests
before the service worker ever saw them, which is the thing under test.

## A panel anchored to the bottom can push its own handle off the top

The settings panel grows upward from the bottom corner and had no ceiling. Fill
it the way a session fills it — the gesture description, the controls, the
twelve-line frame-by-frame dump of why the last page turned, the diagnostics —
and it grows past the top of the screen, taking its header with it. The header
is the only deliberate way to close it. Reported from an iPad as the panel
covering half the score with nothing to tap.

So it stops at the viewport and the body scrolls inside it, with the header
pinned. And below the viewport, at 72% of it, because filling the screen makes
"tap outside to close" an escape with nowhere to land — on a phone it reached
632px of 664. This is a score reader; the settings are what gives way. Tapping
outside closes it too, except while calibrating, where the countdown lives in
the panel and the gesture being measured would dismiss its own instructions.

Two things came out of fixing it. The screen wake lock was reported as `off` on
an iPad with a score open: one request when the score opens is not enough,
because the system takes the lock back on its own and does not give the handle
back. It is now re-requested on a touch, on returning to the app, and on a timer
while a score is open — and whether it is actually held is stated in words in
the panel rather than only in the diagnostics line, which is where things go to
not be noticed.

And the saved page number was being cleared as soon as the write was *started*
rather than when it landed. With the camera running that round trip can take
over a second, so swiping the app away right after a turn lost it. The flush on
the way out can now see a write still in flight.

## Tests should not know the build number of the browser

Every tool had the Chromium path written out down to `chromium-1194`. A new
container ships a different build and the entire suite goes red at once, for a
reason that has nothing to do with the app, on the day you most want to trust
it. `tools/browser.mjs` works it out instead, and the optional QR decoder is now
skipped with a note rather than failing when it is not installed.

Worth knowing about Playwright: `waitForFunction` with an async predicate
resolves on the Promise object, which is truthy, rather than awaiting it. A test
that polled IndexedDB that way reported a write as finished while the database
still said otherwise, and the failure landed three steps later where it looked
like a restore bug. Polling from the test process, where `evaluate` does await,
is the version that tells the truth.

## Fewer words on the screen than in the head

The interface had grown into an explanation of itself. The panel opened with a
five-line paragraph about what a tilt is and why it works, the calibration
result printed four thresholds and a sentence of interpretation, and the longest
thing in there was a twelve-line frame-by-frame dump of why the last page turned
— sitting above the controls, where it was the first thing anyone read.

All of that was true and most of it was written while debugging something. The
reasoning belongs here, in the repository; the screen gets the conclusion. The
tilt is now `Right 12° → forward · Left 12° → back · Flick it. A slow lean does
not count.` Calibration says `Calibrated. Good.` and puts its numbers in the
panel for the day they are needed. The frame dump moved down with the
diagnostics.

Two things moved rather than shrank. **Calibrate is on the first screen**, next
to Open PDF: it is the thing to do once before playing, and behind a settings
panel behind a score it was something you found only after the gesture had
already let you down. And beside it, in four words, whether one is already
saved — it always persisted, but that was visible only by opening the settings,
so the honest answer to "do I have to do this every time?" was yes as far as
anyone could tell.

Closed over a score, the panel is a gear and nothing else. A word floating on
the music is one more thing between the player and the only thing they are
looking at.

## A scan cannot install anything, so the card does the explaining

The wish was: scan a code, get an icon on the home screen, say nothing. On iOS
that does not exist. No web page can add itself to the home screen — there is no
API, `beforeinstallprompt` is Chrome's and Safari does not implement it, and a
QR code only ever opens a URL. The two taps are Apple's, and the only honest
options are to live with them or pay for the App Store.

So the work went into never having to say them. `share.html` is a card: the code
large, and beside it the two steps as a numbered picture with the actual Share
glyph, on a light background because a QR on a dark screen scans worse and this
is the one page meant for paper. It reads its own address from where it is
served, so there is no URL to keep in step by hand.

Inside the app the same offer moved off the arrival screen. It had been sitting
there from the first moment, competing with Open PDF — homework handed to
someone who does not yet know what this is, for a benefit (full screen, data
that Safari will not clear) they have no reason to want yet. It now waits for
the second visit, because coming back is the signal, and it lives permanently in
the Setup panel as well, since a returning player opens straight into their
score and never sees the first screen again.

The steps are drawn rather than described, and for any touch browser without an
install prompt rather than iOS alone: a paragraph about a button is worse than
an arrow pointing at it, and the arrow knows that Safari puts Share in the top
bar on an iPad and the bottom bar on a phone.

## A checkbox cannot say which one is the default

"Head tilt instead of wink", ticked, was the tilt — and it read as though the
wink were the normal state and the tilt an override you had switched on. An
unticked box always looks like the default, and the grammar said so too.

It is two named choices now, both visible, one of them lit: **Head tilt** (any
glasses) and **Wink** (no glasses). Nothing is phrased as instead-of anything.

The default is the tilt everywhere, not only on touch devices. The old rule gave
laptops the wink on the reasoning that a close-up face reads well either way,
which is true and beside the point: the app lives on a stand, the person setting
it up on a laptop is setting it up for that stand, and the tilt is the one that
survives glasses. The wink is a choice someone makes, not one they are handed.

## A phone showed three things an iPad never would

Reported from Android, from one screenshot: the panel's right-hand half off the
screen, type at roughly twice its size, "Open PDF" not reading as a button, and
the calibration instruction nowhere to be seen behind the camera preview.

The type was **Chrome's text inflation**. It enlarges text inside anything it
judges to be the main content of a page, independently of the CSS, and boxes
sized in pixels do not grow with it — so the panel's contents spilled out of a
320px card and the right-hand half went off screen. `text-size-adjust: 100%`
turns it off. The score is the content here and the panel is chrome; neither
wants a browser's opinion about reading size.

**"Open PDF" was right**, and adding a rim did not fix it: reported again,
unchanged. `#262b36` on the panel's `#171a21` is a contrast ratio of 1.23 — a
button on a desktop display indoors, nothing at all on a phone in daylight — and
a one-pixel rim at twelve per cent white does not rescue that. Opening a score
is the reason the panel gets opened most times, so it is the accent blue there
that it already was on the first screen, and the rest sit on a fill with a real
step in it.

The check that was supposed to catch this asked whether a button had *a*
background, and passed on the broken styling. It measures the contrast ratio
against the panel behind it now, and was confirmed to fail on the old colours
before the new ones went in — a check that has never been seen to fail is not
yet a check.

**The preview came before the prompt in the markup**, which on an iPad left
both visible and on a phone pushed the instruction for the step being measured
off the bottom of the card. The prompt is first now, and the preview is capped
at a quarter of the screen: you need to see your face once to know you are in
frame, and to read the prompt for the whole six seconds.

`tools/phone-fit.mjs` checks the consequences at three widths — nothing wider
than the screen, no sideways scroll, every button with a fill or a rim, and the
prompt on screen whenever the preview is. It cannot reproduce text inflation,
which is a browser heuristic rather than anything the page does.

## The camera card and the panel both wanted the same corner

The card floats at the top of the screen, because that is where the lens is.
The panel grows upward from the bottom corner. On an iPad they never meet. On a
phone the panel's top reached up behind the card — 73px of overlap at 412 wide,
117px at 360 — and the card is the higher layer, so the first thing it hid was
Open PDF, the button the panel is most often opened for.

Nothing in CSS can know how tall that card is: it depends on how the prompt
wraps and whether the preview is showing. So the app measures it and publishes
the lower edge as `--watch-bottom`, and the panel's ceiling is the smallest of
its three limits — the viewport, that edge, and 72%. A ResizeObserver keeps it
current, which is less work than finding every place the card changes size.

Checked by asking the question the report asked: does the card cover anything in
the panel. The check was put against the old layout first and reported `117px
over, hiding Open PDF` — the same thing the screenshot showed.

**That was not enough, and it was the wrong shape of fix.** Reported again, from
a phone with a browser's own bars taking a third of the screen, which is less
room than any measurement here had assumed. Arithmetic that has to come out
right on every device's chrome will eventually not, so the collision is gone
instead of being budgeted for: during calibration the panel folds to its gear
and the card carries the prompt, the preview and Cancel. That is the whole
interaction, in one place, at the top where the lens is — there is nothing left
underneath to cover. The card also sits 32px higher now, which was 44px of
allowance for a standalone iOS status bar that the safe-area inset already
handles.

## Five scores, chosen by looking at them

The store held exactly one score, under the key `last`. It holds five now,
each keyed by a **hash of its contents** rather than its filename — the same
piece arrives as `score.pdf` from three different places, and two copies of one
file should be one entry with one bookmark rather than two that disagree about
which page you are on. Anyone who already had the single-score shape has it
migrated on first load; making them find the file again would be a poor trade
for a tidier schema.

They are chosen by their own first page. A filename in a list is not a score
anyone recognises. The picture is taken once, when the score is opened, and
stored beside it — rendering five first pages at the moment the chooser is
drawn would mean parsing five PDFs on the screen whose whole job is to be quick.

The chooser appears in two places and hides itself when there is only one score,
because one score is not a choice. Two places because a remembered score opens
straight into itself, so the first screen stops being seen — the same reason
Add to Home Screen ended up in the panel as well.

Two tests had to change, and only one of them because the schema did. The other
claimed to check that "a different score can still be opened from the panel"
while handing it the same file back and asserting it landed on page 1. That
assertion stopped being true the day each score kept its own bookmark, which is
how it was noticed — it had never been testing what it said.

## Answer the tap before doing the work

Tapping a thumbnail did nothing for 2.3 seconds on a tablet-speed CPU, and then
everything at once. Reading a stored PDF back, parsing it and laying out its
first page is genuinely that slow — but none of the *visible* response needed
to wait for it. The blue mark moving, the panel shutting and a sign that
something is happening cost nothing, and all three were queued behind the
loading. Two bookkeeping writes — which entry is newest, which to reopen next
launch — were in front of it as well, which is the wrong end entirely; they run
after now, and dropped the open itself to 1.5s.

What remains is a second and a half of work that cannot be wished away, so it
is shown: a bar sweeping across the top of the score and the old page dimmed
underneath. Dimmed rather than cleared, because the page you were on is better
company for a second than an empty screen, and it makes it obvious which part
is stale.

The test checks the three instant parts **in the same tick as the click**,
asserting the score has *not* loaded yet in that same snapshot. Checking them
after the await would pass whether or not any of this were true.

## Removing one, without a dialog in the way

A **−** in the corner of each thumbnail. No confirmation: the file itself is
still wherever it came from, so all this drops is the stored copy and the page
it was left on — not enough to put a modal in front of, on a screen someone is
using one-handed on a stand.

Not nothing either, though. The page bookmark is worth something, and a small
circle in the corner of a 72px tile is easy to catch with a thumb. So what was
removed is held for eight seconds and offered back on a line under the tiles,
which is cheaper for everyone than being asked "are you sure?" every time it is
deliberate.

Two details that are easy to get wrong and are tested: the **−** must not also
open the score it is removing (it is inside the tile, and the tile is the open
target, so the click has to stop there), and removing down to one score must
not hide the chooser before the undo has been seen.

The tile became a div with two buttons in it, because buttons do not nest.

## "Network first" was not, on the host this is actually served from

Check for update stopped working, and the worker was not at fault in the way it
looked. It fetches, and `fetch` goes through the browser's own HTTP cache like
any other request — so on a host that sends a `max-age`, and GitHub Pages sends
ten minutes, the network leg is answered from that cache and the worker
faithfully stores the stale copy it was handed. Network-first against a cache
that answers for the network is just cache-first with extra steps.

`cache: "no-cache"` on the fetch revalidates instead of trusting it. A
revalidation is a 304 and costs nothing worth counting. The model's files are
the exception and skip the network entirely once they are stored: 13MB, and
their paths do not change within a release.

The test server now sends `max-age=600` and an ETag, like the real host. It did
not before, which is exactly why a test called "a new version arrives without
force quitting" had been passing for a week while the thing it describes was
broken in production. It was put against the unfixed worker first and failed.

`registration.update()` also resolves when the check has been *made*, not when
a new worker is ready, so the reload could happen with the old one still in
charge — the press would appear to do nothing and a second press would work.
It now waits for the installing worker to settle, with a bound, because often
there is no new worker at all.

## A Sunday is one thing, and pruning by score count cut it in half

Five remembered scores sounded like plenty until the real unit turned up. A
worship set is four to six songs, so **one Sunday filled the list** and the
next one pushed the previous one out a song at a time — leaving three quarters
of last week sitting above this week, which is worse than keeping neither.

So the store keeps **sets**: a date, and the order of the songs in it. The set
record holds only the order; the scores stay where they are, keyed by content
hash as before. That is what makes a song played two Sundays running one entry
with one bookmark rather than two copies that disagree, and it is why a set can
be dropped or restored without touching a score another set still points at.

Pruning follows the unit. Four Sundays are kept whole, oldest dropped entirely,
with six loose scores — ones opened on their own — beside them. A half-set is
never a state the list can be in.

Sets are made by **selecting several files at once**, which is how a Sunday
already arrives: from one folder, numbered. They are sorted by name rather than
by the order the file picker hands them over, because `03` after `01` is
information the player put there. Only the first opens; the rest are stored and
get their pictures in the background, so picking six songs is as quick as
picking one. Two sets made on the same day get `(2)` after the name — a heading
that reads the same as the one above it is not a heading.

The name is a date because that is what a shared Drive folder of dated
subfolders will hand over later. The grouping is being built before the thing
that fills it, deliberately: the hard part of Drive integration is not fetching
the files, it is having somewhere coherent to put them.

Two of the new tests had to be taught to wait for the right thing rather than
for a moment. A set's heading appears only once the last song is stored, and
the songs that were not opened get their pictures later still — both were
first written as a sleep, both passed, and both failed the moment the sleep was
replaced by the condition it was standing in for.

## Drive, with the smallest scope that could possibly work

The week's songs are already in a shared Drive folder in most churches, so the
folder is the set and the only job is getting it onto the iPad. The question
was what to ask Google for.

**`drive.file`, and nothing else.** It covers the files somebody hands over in
the picker, which is exactly what this app has any business reading. It is
*non-sensitive*: no Google review, no annual security assessment, no waiting
weeks before a church can use it. `drive.readonly` would make "pick the folder,
get the songs" trivial and is restricted — it would put a security assessment
between this and every church that wants it, to read files the player could
have selected by hand.

**No backend.** The token is obtained in the browser and held in memory. There
is no server to deploy, nothing to keep running, and a token that is gone on
reload is a token that cannot leak from a device left on a music stand. The
client ID and API key ship in `app.js` because that is what they are for;
what protects them is the authorised-origin list and a referrer restriction,
not secrecy. There is no client secret, and a browser-only client must not
have one.

Whether **picking a folder** hands over what is inside it is not something
`drive.file`'s documentation answers either way, and everyone who has tried
reports that it does not. It is offered anyway: the cost of being wrong is one
refused listing and a sentence telling the player to go into the folder and
select the songs, and the cost of being right is a Sunday in one tap. A picked
folder names the set whether or not it will list itself, so even the refusal
leaves something useful behind.

The scores are **downloaded once and then belong to the device** — the same
store as a score opened off the iPad. A service is the worst possible time to
discover that the songs live in the cloud.

## The worker was answering for Google too

The service worker took every GET the page made. That was harmless while the
page only ever asked for its own files, and stopped being harmless the moment
it could talk to Drive: a signed-in download is a 200 with `ok` true, so it
would have been copied into the shell cache — somebody else's private score
sitting in a cache that outlives the sign-in, and a cache growing by a megabyte
a song. It now answers for its own origin only. Sign-in scripts and API calls
want the network every time and want nothing remembered, which is precisely
what being left alone gives them.

The sign-in itself cannot be tested here — it needs a real account in a real
browser. So Google's two scripts are served as stubs and the Drive REST calls
are answered by the test, which leaves everything on this side real: the
scripts are genuinely loaded on demand, and the picker's answer genuinely goes
through folder listing, download, hashing, the store and the chooser. What that
buys is the part that is invisible when it is wrong — that a Sunday from Drive
lands as a *set*, named after its folder, and that **nothing is asked of Google
until somebody asks for Drive**, which is the offline promise in one assertion.

## One missing button took the whole app with it

The page stopped turning. Nothing in the gesture had changed and every gesture
test passed, which was the clue: the gesture code was never reached. The
bindings ran as `el.thing.addEventListener(...)` straight down the file, so an
element the page did not have threw at the top level and took the module with
it — `window.__autopage` was never defined, and the screen sat there with no
error on it.

What produces a page without an element is not exotic. GitHub Pages sends a
ten-minute `max-age` and there is no build step here to fingerprint filenames
with, so **a browser tab opened just after a deploy can hold the old
index.html and the new app.js together**. Adding two buttons was enough.

Bindings go through a helper that skips what is not there, so a button the page
does not have costs you that button. The app also now says `This page is out of
date — reload to finish updating.` rather than carrying on with something
silently absent — the thing somebody is reaching for is missing either way, and
one reload fixes it.

The regression test builds the stale page by **deleting elements from the real
index.html**, not by checking out an old commit, so it keeps testing the live
file as it grows. It was put against the unfixed code first, where the app did
not boot at all.

A second thing the calendar found: the Drive test named its fake folder
"Nov 23" and the day rolled over to the 23rd. A folder called "Nov 23" is
exactly what a church would have, and it is also what the app calls a set it
had to name itself — so for one day a year the test would have been checking
that it had found the wrong group. The fixtures are named for feasts now.

## Level is where your head rests, not where the horizon is

"It works, then suddenly it doesn't" was reported three times, fixed twice by
loosening a constant, and was never the constant. Calibrating made it work,
which was the whole clue: calibration is the one thing that measures the
player instead of assuming them.

Nobody's eyes are level. A stand off to one side, a strap, a habit of leaning
in — seven degrees is ordinary. Measured from the horizon, a seven degree
resting lean makes one direction seven degrees short and the other seven
degrees over. Before: **12 degrees needed one way and 20 the other**. The
player shifts in their chair and it changes again, with nothing on screen to
explain why. That is the bug, and it had nothing to do with how far anybody
had to tilt.

So level follows the head. It is taken from the first frame a face appears in,
then tracked while the head is still — never mid-movement, or the gesture would
dissolve underneath it. It follows at two speeds, because far from level is
genuinely ambiguous: a head twenty degrees over is either a gesture or somebody
who has leaned into the stand, and nothing at that moment separates them. Near
level it follows in about two and a half seconds; further out it takes six, so
a gesture lasting under a second barely moves it while a posture still there
ten seconds later gets adopted. That second rate is also what stops
straightening up out of a long lean from reading as a deliberate tilt.

Now: **10 degrees, the same in every posture**, and a page turns at every frame
rate from 8fps to 30.

## Frames are not time

Every gate was counted in frames. The rate window was "the last nine samples",
an onset stayed good for "eighteen frames", a gesture had to be held for "six
of the last eight". All of that is only the same as time while the camera holds
30fps, and it does not — rendering a page, a warm iPad, anything else running.
At 8fps those nine frames spanned more than a second, so **a slow lean looked
exactly like a flick and turned the page on its own**. A false turn is the
failure that ends a performance.

`processFrame` takes the moment it is for. Everything is milliseconds now: the
300ms rate window, the 600ms onset, the hold, the cooldown. The harness passes
the timestamp too, which is what makes "the same physical gesture at 8, 12, 15,
20, 24 and 30fps" a test that can be written at all.

Two things only showed up once it was: the first agreeing frame is worth one
sampling gap of dwell, or a gesture of exactly the hold length always measures
one frame short of it. And a tilt needs its own hold. Measured, a 200ms wink
and a tilt flicked over and released without pausing both read as **exactly
200ms** of held direction — one is the gesture and the other is a head moving,
so they cannot share a number. The setting in the panel says "Wink length"
because that is what it is; a tilt holds for 280ms.

The gate came down from 12 degrees to 9 while it was open, but only as far as
the false-turn battery allowed: bobbing with the beat, bobbing hard, a double
take, looking down at the hands, turning to the congregation, settling into the
stand, straightening up out of a lean. The hard bobbing is what sets the floor,
and it is in the suite to be failed if the gate ever goes lower.

Two tests had been measuring their own leftovers rather than the app. The
replay clock restarted at zero on every call, which parked the turn cooldown in
the future and quietly stopped the next replay turning anything — that is why
the first run of the frame-rate sweep said 30fps worked and nothing else did,
which is a convincing wrong answer. And the offline test fed the app
twenty-eight frames inside a single tight loop, which is no time at all once
anything is measured in time.

## A message in a hidden element is not a message

"I pressed Select and nothing happened." The picker had opened, the real
shared folders were listed, a folder was chosen — and then silence.

Nothing had gone silently wrong. Drive had said what happened, into
`#scoreError` on the first screen, which stops existing the moment a score is
open. The Drive button that had just been pressed was the one in the Setup
panel, which is only reachable *because* a score is open. The one path that
can produce the message was the one path where it could not be read.

Writing it into the panel as well was not the fix either, and the test caught
that within the minute: the panel is collapsed most of the time, so the second
place vanishes under different circumstances than the first. Two surfaces that
each disappear sometimes is not redundancy.

There is one surface now, fixed on top of everything, visible with a score open
or not and with the panel open or not. Progress goes there, problems go there
in a different colour, and a tap dismisses it.

The lesson generalises past Drive: anything that can be triggered from the
panel can be triggered while the first screen does not exist, so nothing that
answers a panel action may answer onto the first screen.

## drive.file gives you the folder and nothing in it

The gamble is settled. Selecting a dated folder in the picker was tried against
a real church's shared drive — the folders listed correctly, "Nov 29" was
chosen, and the listing came back refused. Google hands over the folder itself
and not one file inside it. The documentation still does not say so anywhere.

So folders are **enterable but not selectable**. Leaving the choice there would
only let somebody pick the obvious thing and receive an apology, and picking
the folder *is* the obvious thing — it is how their Sunday is organised. The
picker's title says what to do instead.

The folder's name is not given up, though. That name is the whole point of a
set: these churches name the folder for the Sunday it belongs to, often a date
still in the future, which is better than anything the app could invent. The
songs carry their parent's id, so one request asks what that parent is called.
Drive may refuse that too — it granted the files, not their parent — and then
the day names the set and nothing is lost but a nicer label.

One request, not a listing. The difference matters: a listing is the thing that
is refused, a name is the thing that usually is not.

## The annoying part is the hunt, not the tapping

One tap on a folder would need `drive.readonly`, which is restricted: Google
review plus a third-party security assessment, renewed yearly. That is a real
bill and several weeks for a feature that saves five taps, so the answer for
now is to make the five taps cheap rather than to buy them away.

Selecting five songs is not what makes it tedious every week — finding the
folder is. So the request that asks what the Sunday's folder is called also
asks what it sits inside, and that is where next week's folder will appear.
The picker opens there from then on.

It is checked before it is used, not trusted. A folder that has been moved,
renamed away or unshared would otherwise open the picker on an empty view with
nothing to explain it; instead it is forgotten and the picker opens where it
always did. One cheap request to avoid a confusing dead end is a good trade,
and it is the same request shape that already works.

If the church would rather merge the Sunday into one PDF, that path needs no
permission at all and never did — the app has always treated a multi-page PDF
as what it is.

## A folder is a direction, not an answer

Making folders unselectable was the wrong half of the fix. It removed the dead
end and put nothing in its place: on a phone, **a tap on an unselectable folder
does nothing at all**. The picker only walks into one on a double tap, which
nobody discovers and nobody should have to. A choice that does nothing is worse
than a dead end, because a dead end at least says so.

Folders are selectable again, and choosing one now means *go in there*: the
picker reopens inside it and the songs are picked from the second view. Which
is what the request was — go into the folder and select — implemented by the
only party able to do it.

The thing `drive.file` refuses is **listing** a folder's contents. Showing them
to the player in Google's own picker is not listing, and never needed
permission in the first place. So the folder-listing attempt is gone entirely
rather than kept as a fallback, and a test asserts the app never asks Drive to
list anything at all. Several folders chosen at once is not a direction, and
says so.

## The set grows, because the picker will not always give up more than one

Google's picker decides for itself whether multi-select is on offer, and on a
phone it often is not. `MULTISELECT_ENABLED` is set and the documentation says
that is all there is to it; the device says otherwise, and there is nothing
published about the combination. Rather than keep guessing at the picker, the
set was made able to grow.

After each pick the toast says what the Sunday has so far and offers **Add
more**, which reopens the picker in the same folder and adds to the same set.
If multi-select does work, that is one pick and one glance at the count. If it
does not, it is a pick per song and the result is identical. Nothing depends on
knowing which.

One song does not become a Sunday. The first attempt made a set out of every
single pick so that there would be something to add to, and the list filled
with Sundays nobody meant — the count is carried forward instead, and the set
is made once there are two songs to make it out of.

Two bugs fell out of building it, both older than the feature:

**Pruning an old Sunday deleted songs a newer one was still using.** A song
played two weeks running is one stored score behind both sets, and dropping
the older set deleted it out from under the newer one, which was left saying it
had a song that was no longer there. Pruning and removal now keep anything a
surviving Sunday still points at.

**The chooser did not redraw when a set changed.** It had been relying on a
thumbnail landing to trigger the redraw, which works only for songs that are
new — add a song that has been in a set before and nothing redraws, so the set
looks unchanged. It is drawn explicitly now, once, after the grouping is
decided rather than before and after, which also removes a flicker where the
songs appeared loose and then regrouped.

## The picker will not multi-select while a folder could be in the selection

Inside the folder, only one song could be chosen. `MULTISELECT_ENABLED` was
set, the documentation says that is all there is to it, and nothing published
covers the combination — so the remaining suspect was the thing that had just
been turned back on: folders being selectable. A selection that might contain a
folder and three files is not something the picker seems willing to offer.

So selectability depends on what the picker is being opened *for*. Looking for
the Sunday's folder: folders selectable, one tap, in you go. Already inside it:
folders not selectable, and the view exists to choose songs. The title says
which it is.

The cost is that a folder one level deeper cannot be tapped, because inside a
folder nothing that is a folder is selectable any more. Cancelling out of a
folder having taken nothing is the signal for that, and it offers **Browse
folders** — the same place, opened the other way. It costs a tap for the nested
case and nothing at all for the flat one, which is the one these churches have.

If this turns out not to be the cause, nothing is lost: the set grows by
picking one at a time either way.

## The picker will not multi-select on a phone, so it reopens instead

Every switch the API offers has now been tried, on a real phone, one at a time:

- `MULTISELECT_ENABLED` set — which the documentation says is all there is.
- Folders kept out of the selection, in case a selection that might hold a
  folder and three files was the objection.
- `enableFeature` before `addView`, matching Google's own sample, in case the
  builder cared about order after all.
- List view instead of the grid of thumbnails, since a row per item is the
  shape every multi-select on a phone takes. The view changed; the behaviour
  did not.

Tapping a second song still moves the selection to it. Long-press is not a
picker gesture either — on a phone the browser takes it and offers to download
the thumbnail. There is nothing left on this side of the widget.

So the picker is reopened after every song, in the same folder, and **closing
it is what says you are finished**. Two taps a song, and the player keeps
tapping songs, which is the thing they were trying to do. The title carries the
count and the instruction, because the title is the only line of ours on screen
while the picker is up.

A song tapped twice is still one song. The set is built in filename order at
the end, not in the order they were tapped, so there is nothing to undo if they
are collected out of order.

The stopping condition is a close rather than a Done button, which is not ideal
— but the ✕ is already there, and the alternative was a tap per song to ask for
the next one. **Add more** stays for coming back to a Sunday later.

## A paused video still says it is ready

The gesture stopped working again, right after the Drive flow had been
exercised. Nothing in the gesture had changed and every gesture test passed,
which by now is a familiar shape: the gesture code was fine and was not being
reached with anything new.

The loop began `if (!landmarker || camPreview.readyState < 2) return` and
nothing else. Android pauses media freely — after a full screen overlay, a
sign-in window, a trip to another app — and the Drive flow now involves all
three. A paused element is exactly what you come back to.

The trap is that **a paused video still reports `readyState` 2**. It has a
frame; it just will not get another one. So the readiness check found nothing
wrong while the gesture read one frozen face thirty times a second. No error,
no message, no turns. The screen looks identical to a gesture that has broken.

What stops when the picture stops is the video's own clock. `currentTime` not
having moved for two and a half seconds is the signal, and from there the two
real cases are told apart and handled: a paused element is played again, and a
track that has ended — another app took the camera — is asked for afresh. If
neither works, it says "The camera stopped" with a Restart, which is at least
a thing somebody can act on.

This was the fourth report of "it suddenly stopped working", and the third
distinct cause. The first two were measured and fixed; this one hid behind an
attribute that reports readiness for a video that is going nowhere.

The test produces both cases against Chromium's fake camera — pause the
element, and stop the track — and then checks that a tilt still turns the page
afterwards, because a camera that comes back without driving the gesture is the
same failure wearing a different face.

## Publishing cost nothing in the end, and the research said it would

Three things were expected to stand between this and a church being able to
use it. None of them did.

`github.io` is indeed rejected as an authorized domain — it is a public suffix
and nobody can prove they own it — but **`iminjesus.github.io` is accepted**.
The forum reports that pointed at buying a custom domain were about verifying
`github.io` itself, which is not the same question. No domain was needed.

`drive.file` being non-sensitive meant no scope review, as the scope was chosen
for in the first place. And no Search Console verification was asked for at
all, so the plan to drop a verification file into the user-pages repo was never
needed.

The honest lesson is about the research rather than the result. Two searches
came back with developer forums and blog posts and no official page, and the
summary of them said to buy a domain. What settled it was pressing the button,
which cost one minute and was available the whole time. A thing that can be
tried directly should be tried before it is read about — and when it is read
about, "the sources disagree and the official docs are silent" has to stay
attached to the answer rather than being rounded off to the louder side.

What remains true from all of it: do not upload a logo. That is brand
verification, a separate review measured in weeks, and nothing here needs it.

## The chords move and the staff does not, and the screen says which

**Overturned.** The notes move now — see *The notes move, and they are moved
rather than typeset* at the end of this file. What follows is why it was not
done for a long time, which is still the reason it is done the way it is.

Chord symbols are text in the PDF: a string and a position, which can be read,
covered and rewritten. Notation is not. What is there is "draw this shape
here", with no pitch attached — recovering one means reconstructing the staff
origin, the line spacing, the clef, the key signature and every accidental
still in force, which is optical music recognition. Putting it back means
re-stemming, re-beaming, moving accidentals, respacing the bar around them,
redrawing ties and slurs, adding and removing ledger lines. That is a
typesetter, not a feature.

And it would not be worth having even if it worked most of the time. A staff
that is 95% transposed is worse than one nobody touched, because somebody
sings it. The better route exists anyway: SongSelect gives you the chart in
whatever key you ask for at download time, which is the right place to solve
it.

So the chords move, and the warning is part of the feature rather than an
apology for it. A band across the foot of the score reads *Chords in Bb —
staff still in Ab* for exactly as long as that is true. Somebody reading the
melody while the band plays the transposed chords is the one way this can do
harm, and a screen that never stops saying so is the only defence.

It was built outside the app first. A standalone page read a real chart, drew
boxes where it thought the chords were, and showed them transposed — so the
question "is this possible on their actual files" was answered against their
actual files before a line of the app changed, at a time when the app was in
use on a Sunday. Two things came back from that which no amount of reasoning
would have: that it works, and that a patch taking its colour from one pixel
paints itself black on a tightly set hymn sheet.

The overlay runs inside the page cache, before a page is stored. The app
already draws the pages either side of the one showing, so a turn is a blit;
doing the work on the way to the screen instead would have spent the thing the
app is for. Measured at 25ms against 41ms for the printed key.

## A thumb costs more to get wrong than a tilt

The last chorus goes up a tone, and it happens with both hands busy and the
Setup panel three taps away. A thumb held up to the camera is the one signal a
player can give mid-song, and the vendored MediaPipe bundle already has the
recogniser in it — only the 8MB model had to be added, and only for people who
ask for it.

Up is a tone and down is a semitone, which is lopsided on purpose. The last
chorus goes up a tone almost every time — D to E — so making that two thumbs
would be asking twice for the only thing anybody wants. Coming back down is
rare, and when it happens it is a smaller correction.

It is held to a stricter standard than a page turn, because the two failures
are not comparable. A page turned by mistake is turned back. A key changed by
mistake rewrites every chord on the stand, mid-chorus, in front of the
congregation. So: held for six hundred milliseconds, ignored below a
confidence of 0.7, and **latched** — the hand has to go away before another
counts, or a thumb held up while somebody thinks walks the key up a tone
every second or so.

And the band that says what happened is also the undo. It was already on
screen saying which half moved; making it tappable costs nothing and turns the
one bad outcome into one tap.

**The cost to the page turn is the thing that had to be measured.** The face
model is already reading the camera thirty times a second and that is the work
this app exists to do; a second vision model could quietly halve it, and the
symptom would be the gesture going vague — the complaint this app has already
answered three times. So the hand is read six times a second rather than
thirty, and not at all on a score with no chord symbols to move. Measured:
29.3fps for the face alone, 22.3fps with the hand running. The test fails if
it drops below 20 or loses more than a third.

That 22 is survivable only because of the earlier work: every gate is in
milliseconds now, so 22fps and 30fps are the same gesture. Had this been built
before that, a hand on the camera would have made the page turner worse in
exactly the way that was hardest to diagnose.

One real bug fell out of it. `startGesture` awaited `camPreview.play()`, and a
play() superseded by a newer load rejects with AbortError — which abandoned
the rest of the function and left the camera half started, with no timer
watching it and nothing on screen to say so. A superseded play is not a
failure. The watchdog also now keeps out of startup rather than racing it for
the same video element.

## "I ticked the box and nothing happens"

Which is unanswerable, and was my fault twice over.

The first fault was a guard that gave up quietly. `startHands` began with
`if (recognizer || !landmarker) return` — so switching the setting on before
the camera was running did nothing at all, reported success, and left a ticked
box watching nothing. It recovers when the camera starts, because startGesture
asks again, but nothing anywhere said which state it was in.

The second was the real one: **no readout**. The face side has printed its
numbers into the panel from the beginning — the angle, the rate, how far
through the hold it is — and every problem the gesture ever had was found by
reading that line. The hand had nothing, so the only report available was that
it did not work, which could mean the model never loaded, the hand is out of
frame, the thumb is read at 0.6 when 0.7 is wanted, or the score has no chords
to move. Four different problems wearing the same face.

It says so now, on the same line: `hand  Thumb_Up 0.62 — needs 0.7`, or
`held 320/600ms`, or `counted, put your hand down`, or `no chords on this
score to move`, or `waiting for the camera`. Only when the setting is on, so
nobody reads a line about something they never asked for.

The lesson is the one the Drive messages already taught and I did not carry
over: a feature whose failure is invisible has no bug reports, only
complaints. The readout is not a debugging aid to be added when something goes
wrong — it is the thing that makes going wrong reportable, and it belongs in
the first version.

## A warning nobody wants on screen is a warning they turn the feature off for

The band said *Chords in Bb — staff still in Ab* for as long as the chart was
transposed, and the reasoning behind that still holds: somebody reading the
melody while the band plays moved chords is the one way this can do harm.

In front of a real score for a whole service it reads as clutter. That is not
a cosmetic complaint. A permanent warning competes with the music for the only
screen the player has, and the way people get rid of it is to stop using the
thing that put it there — which loses the warning *and* the feature.

So the band appears when the key moves and goes after a few seconds. That is
the moment it is worth having: an accidental thumb needs taking back right
then, and the tap-to-undo is on the band. What is permanent instead is in the
panel, where it costs nothing: the Key control says which key the chords are
in, and a line under it says the printed staff does not change. The thumbs
setting says it too, because that is the control somebody switches on without
reading anything else.

The safety did not get deleted; it moved to where it is read rather than
endured.

## A thumb follows the scale, not the interval

Up a tone is right from almost anywhere, and wrong from exactly two places.
From E it lands in F#, six sharps; from B in C#, seven. Nobody hands a band
either of those on a Sunday, and E to F and B to C are where the scale has
its own semitone anyway — so the thumb goes up a semitone from those two and
a tone from everywhere else, and the ladder up from C reads C D E F G A B.

Switchable, because somebody might genuinely want Gb, but on by default
because wanting it is rare and being dumped in it by accident is not.

Two things had to give way for it. The hold latch compared the *size* of the
step rather than its direction, so a tone and a semitone looked like two
different gestures to it — it compares the sign now. And `setKeyShift`
clamped the shift to eleven semitones, which meant thumbing up from a chart in
Ab walked as far as G and then refused, with A sitting right there. A chord
symbol is the same name twelve semitones up, so there is no edge to stop at:
it wraps.

Both were found by a test that walked the ladder and printed what it got
— `C D E F G G G` — which is the kind of wrong answer that a pass/fail
assertion alone would have reported as simply false.

## "Sometimes it does nothing when I open it, and reopening fixes it"

Reopening fixing it was the clue. Nothing about reopening touches the camera;
what it clears is the module. So the app was getting into a state no later
attempt could get out of, and three faults in `startGesture` put it there.

**The model was built before the camera was asked for.** `landmarker` was
assigned, then `getUserMedia` was called — so a camera that refused, for any
of the ordinary reasons another application or a late permission produces,
threw with the model already in place. Every attempt after that hit
`if (landmarker) return` and returned **reporting success**, which hid the
only state worth reporting. Nothing becomes the app's state now until all of
it has worked, and a failure puts back what it took.

**Two attempts could overlap.** The model takes about a second to build, and
anything that asked again inside that second passed the same empty check: two
models, two streams, two intervals, and only one of each ever stopped. The
attempt in flight is shared now, so three callers open one camera.

**Nothing retried.** Every cause found so far has been a transient, and the
answer to a transient is not an infallible first attempt but a second one
that happens without being asked. It retries every four seconds, five times.
Not after a refusal: somebody who said no must not be asked again every four
seconds, so `NotAllowedError` stops it and the Allow button is what starts it
again.

Two of those fixes did not work when first written, and in the same way: the
retry timer was started inside the success path, so it only existed once there
was nothing left for it to do, and the panel's gesture line was written by the
frame loop, so the one state somebody most needs to read — the loop never
started — was the one state that had no way of being written. Both now happen
before the attempt rather than after it.

The test opens the app against a camera that refuses the first time, and
checks that nobody has to do anything about it.

## Offline is for the service, not for the practice room

Stated by the person this is built for, after a week of design decisions that
had quietly assumed otherwise: the network is normally there. Rehearsal
happens at home or in a hall with wifi, and a feature that wants the network
during rehearsal is fine. What must survive without it is the Sunday — the
score on the stand, the page turning, the handwriting, the click.

This splits the app in two, and the split is worth naming because several
good ideas were refused for the wrong half of it:

**Must work offline** — the shell, the stored scores and their pages, the
marks, the key, the tempo, the gesture models. All of it is already cached
and tested by `tools/offline.mjs`, and none of it should ever acquire a
network dependency. A page that will not turn because the building's wifi is
down is not a page turner.

**May need the network** — anything used while preparing: opening a score
from Drive, checking for an update, and the recordings pinned to a score,
which are links out to YouTube and were never going to work in a basement.

What this changes going forward: "it needs the network" stops being an
objection to a rehearsal feature on its own. The embedded player that was
refused for marking a recording — listen inside the app, tap once to pin the
moment, instead of copying a timestamped link in from YouTube — is back on
the table on those grounds. It is still refused on the others: videos whose
owners disable embedding simply will not play, YouTube's terms do not allow
hiding the player to use it as an audio source, and it would put a
third-party script on a page that currently loads none. Those are the
reasons to weigh if it is ever picked up, and the offline one is not among
them.

What it does not change: the 13MB of gesture models are still downloaded
ahead of time and cached, because the camera is a Sunday feature. So is the
sample score. So is every byte of the shell.

## The head cannot say "stop the click", and three measurements say so

Nodding to start the metronome and shaking to stop it was built, measured
three times on the head it was for, and taken out. The numbers are kept here
because the conclusion is not obvious and the next person to have the idea
deserves them.

Each run is a six-second phase of ordinary playing, then the gesture. The
ratio is the gesture against the ninetieth percentile of playing; it has to
clear 1.8 to be worth storing.

| measure | nod | playing | shake | playing |
|---|---|---|---|---|
| nose off the eye line | 0.16 | 0.14 | 0.76 | 0.39 |
| how far the eyes travel | 0.13 | 0.14 | 0.69 | 0.21 |
| three at once, after fixing the baseline | 0.29 | 0.23 | 0.46 | 0.54 |

The first measure is the textbook pitch proxy, and it fails because nodding
only foreshortens it — a cosine, a few per cent at twenty degrees.

The second fails for a better reason. A nod does not pivot at the neck; it
pivots at the base of the skull, about three centimetres below the eyes. So
twenty degrees of it moves them a centimetre, while leaning the body moves
them further. Measuring how far the eyes travel measures the sway, with the
nod somewhere underneath.

The third run measured three candidates at once and the shake failed too, at
0.46 against 0.54 of playing, where the same shake on the same head had read
3.3x a few minutes earlier. That was a bug — a rest value started from one
frame and allowed to move only while the head was already near it never
recovered from a bad first frame — and it is fixed. But it is also the point:
a quantity this sensitive to how the measurement starts is not a quantity to
hang a gesture on.

What stands against it, under all of that:

- A musician keeps time with their head constantly, so the thing a deliberate
  gesture has to be told apart from is the same gesture, smaller. Every guard
  that makes that safe — two of them, out of stillness, then stop — makes the
  gesture slower and more deliberate than reaching for a button.
- The click is a rehearsal tool. Rehearsal is where both hands are nearest to
  the screen. The case for hands-free was weakest exactly where the feature
  was hardest.
- The stop button in the corner already does the job in one tap, and it
  cannot fire on its own.

The page turn's own gestures are unaffected and stay: a tilt or a wink is a
movement nobody makes by accident while reading, which is the whole
difference.

## The same bug a third time: what "only closing it fixes it" was hiding

> "After the update it didn't recognise the camera. Going to another app and
> back didn't recognise it either. Closing it and opening it again works.
> This happened last time too — it isn't getting better, it's unstable."

Twice before, this symptom has been traced and declared fixed. It came back
because both of those fixes were right about the cause they found and neither
of them was the last one. Worse, the second fix *built* the third fault.

Read the entry above this one. Its fix 2 made the attempt in flight shared, so
three callers open one camera — correct, and necessary. Its fix 3 added a
watchdog that retries every four seconds. Put together, they left this:

```js
if (!gestureWanted || gestureTimer || starting) return;
if (retries >= RETRY_TIMES) return;
```

Every retry path in the file stands down while an attempt is in flight. That
is the right rule and there were three of them: the watchdog, the touch retry,
and the handler for coming back to the app. **Nothing gave the attempt a time
limit.** A dynamic import, a 3.7MB model fetch and `getUserMedia` can each
hang indefinitely — a camera another app is holding does not refuse, it simply
never answers — and when one of them did, `starting` stayed set for ever and
all three retry paths stood down for ever with it.

That is the shape of the complaint, exactly. Not "it failed": it *hung*, and a
hang is indistinguishable from a failure on screen while being the opposite in
code, because the thing that is meant to recover from a failure is waiting
politely for the hang. Only a reload clears `starting`. Only closing the app
reloads.

Three more things were wrong once that was looked at properly:

- **The watchdog gave up for good.** Five attempts, four seconds apart. Twenty
  seconds of bad luck — a camera another app had not let go of yet, a model
  fetch on the church wifi — and nothing in the page would ever try again for
  the rest of the service. It now keeps trying, slowly, about every half
  minute, for as long as a score is open. The panel used to read
  `trying again (5/5)` and sit there; there is no denominator any more,
  because it no longer counts towards anything.
- **Coming back from another app did nothing.** The handler resumed a camera
  that was already running and never started one that was not — so the user's
  own remedy, the obvious one, was the one path with no code behind it.
- **A tap disarmed itself before bailing.** `armTouchRetry` removed its
  listener, *then* returned because `starting` was set. So the one tap the
  card asks for ("tap the screen if the gesture does not come up") was spent
  doing nothing, and no later tap would do anything either.

The fix is a time limit of sixty seconds — long enough never to cut short a
genuine slow start on a bad connection — plus the thing that matters more:
coming back to the app, or tapping the screen, writes off an attempt older
than five seconds on the spot. A person switching away and back *is* the
signal. It is the moment the camera another app was holding gets let go, and
the moment somebody is standing in front of a music stand waiting.

An abandoned attempt may still answer later, so each one carries a token.
A camera that opens for an attempt nobody is waiting on is closed again rather
than installed behind the back of the one that replaced it — otherwise the
cure is two cameras running and a frame loop reading the wrong one.

Two smaller things fell out of it. Turning the gesture off while an attempt
was in flight left nothing to stop that attempt, so the camera would come on a
minute after it was switched off; `stopGesture` writes it off now. And since
the watchdog no longer gives up, a machine with no camera at all would be
asked for one every half minute until the tab closed, so `NotFoundError` now
ends it the way a refusal does — final, but still correctable with Allow.

`tools/camera-hang.mjs` is the test, and it is in two halves because the two
faults are different. A camera that *refuses* repeatedly, past the first five
attempts, and then comes free: it has to start on its own, with no tap and no
reload. And a camera that *never answers*: the app has to stop waiting for it
when somebody comes back to the app. Both halves fail on the previous code,
which is the only reason to believe them.

The lesson worth keeping is not about cameras. Each of these three rounds
found a real cause, fixed it, and wrote a test that passed. What none of them
asked is the question that would have ended it two rounds earlier: *given that
only a reload fixes this, which piece of state does a reload clear?* The
symptom named the shape of the answer every time.

## The fourth time: the same defect, in the path that recovers

The third round shipped, and the phone said no.

> "After the update it still doesn't recognise the camera. Going to another app
> and coming back doesn't work. Then going away and coming back again, it
> works. I never closed it. When it works a camera indicator shows top-right
> for about a second. When it doesn't, no camera indicator at all."

Two details in that paid for the whole investigation.

**No camera indicator when it fails.** Android shows one whenever a page holds
the camera. No indicator means nothing ever acquired it — so the attempt was
not being refused, it was stopping before it ever asked.

**It recovered without closing the app.** The third round's fix was working:
something did eventually write the stuck attempt off. So the remaining fault
was not in the cold-start path that had just been fixed. It was somewhere that
path could not see.

It was `reviveCamera`. Android ends the camera track when the app goes away, so
on the way back the frame loop saw an ended track and called it — and it asked
for a camera *itself*:

```js
camStream = await navigator.mediaDevices.getUserMedia({ … });
```

A second `getUserMedia`, in a second place, with no time limit, no attempt
token, and nothing anywhere that would retry it. Exactly the defect that had
just been fixed thirty lines up, in the one path that runs when you come back
from another app. When it hung — because the app you had just left had not let
go of the camera yet — `reviving` stayed true for ever, because its `finally`
never runs, and the guard at the top turned every later stall into a no-op.

And it hid, which is why three rounds missed it. `gestureTimer` was still
installed. The frame loop was still spinning, on a frozen picture, thirty times
a second. So `startGesture` returned "already running", the retry watchdog
stood down, and the come-back-to-the-app handler stood down — all three read
the same live timer and all three concluded the gesture was fine. The app was
not failing to start the camera. It believed it already had.

That accounts for every word of the report: no indicator because nothing was
acquired; no recovery from switching apps because the live timer vetoed all
three recovery paths; and recovery on some later trip because the hung request
finally answered and installed itself.

Asking for a camera is one path now. An ended stream hands over to
`stopGesture` plus `beginWatching` — the audited path, with the attempt token,
the time limit and the watchdog behind it — and `reviveCamera` keeps only the
cheap case it was really for: an element that is merely paused, where the
stream is still live and nothing needs to be asked of the device. After three
goes at a picture that will not restart, that is an ended stream too.

Three more things came out of it:

- **A budget per stage, not one for the attempt.** Sixty seconds for the whole
  thing was wrong in both directions. The model stage may genuinely be a 13MB
  download the first time; the camera stage never legitimately takes ten
  seconds — it answers at once or it hangs for ever. They have separate limits
  now, which is why the phone recovers in ten seconds rather than sixty.
- **A given-up request still holds the camera.** Nothing can cancel
  `getUserMedia`. When one answers after the deadline it hands over a live
  camera that nobody is holding, and that camera is then why the *next*
  attempt cannot have one. One hang became a run of them. The answer is thrown
  away now, explicitly.
- **Nothing is asked of a camera while the app is off screen.** Android will
  not give one to a page that is not visible, and the attempt it refuses — or
  worse, never answers — is in the way of the real attempt when the page
  comes back.

The start log now names the stage and the time: `camera FAILED TimeoutError at
camera after 10002ms`. That is the point. Three rounds of this were spent
reasoning about which await was hanging from a symptom; the fourth was spent
reading the code because the log could not say. It can say now.

The lesson is sharper than last time, and it is not about cameras. The third
round's entry asks the right question — given that only a reload fixes this,
which state does a reload clear? — and got the right answer for the path it
was looking at. What it did not ask is whether anything *else* in the file did
the same dangerous thing. One audited path and one unaudited copy of it is not
a fixed bug; it is a fixed bug and a loaded one. The grep that would have
found this is `getUserMedia`, and it returns two hits.


## The log could not answer the question, which is its own bug

The fourth fix shipped, the phone said no again, and the screenshot that came
back settled nothing. That is worth an entry on its own, because the reason it
settled nothing was not bad luck.

What the log did prove was real and new: `camera on (attempt 3, 501ms)`. The
import, the wasm, the 13MB model and `getUserMedia` all finished in half a
second, so nothing was hanging and the model cache had survived the update —
and three entries in the same second showed the new recovery path doing its
job: gave up on a stale start, retried on coming back, camera on.

What it could not say was why, a minute later, the panel read `camera off`.
That means `landmarker === null`, which means `stopGesture` ran, and
`stopGesture` had exactly one caller which logged first — and no such line was
there. Meanwhile the turn log, which lives in memory and dies on reload,
showed turns from after that point, so the page had not reloaded. Something
switched the camera off and left no trace.

Three faults in the instrument, all of them mine:

- **A stop was not an event.** Starts were logged, failures were logged,
  write-offs were logged. The camera going *off* — the single most important
  thing that can happen to this feature — was logged only when it happened to
  pass through one particular function. `stopGesture` takes a reason now and
  always writes it.
- **The panel was not one moment.** `renderDiag` ran only when a start was
  logged, so a camera that went off after the last entry left the panel
  showing a minute-old `camera off` next to a live turn log. One screenshot,
  two moments, and nothing on it to say so. It redraws every second while
  Setup is open.
- **Six lines, and a phone that retries every four seconds.** Under a minute
  of history, and the line that would have explained the report was always
  the one just pushed off the end. Twenty-four now.

And two things that are not faults so much as an unexamined assumption: that a
log is read by its author. It is not — it is photographed by someone standing
in a rehearsal room, and a photograph of a scrolling box is a photograph of
part of it. At least three of these four rounds were argued from logs cut off
at the fold. There is a **Copy diagnostics** button now, and every page load
writes `— app started —`, because a column of timestamps spanning an update
cannot be read without knowing which side of the reload each line is on.

No fix is claimed here. The previous four entries each claimed one, and the
first three were wrong in the same way: confident from a symptom about which
line of code was at fault. The difference this time is that the next report
will arrive as text, with the reload marked, the stops named and a minute of
history either side — and that is worth more than a fifth guess.

## Eighteen seconds, and the model that was built and thrown away

> **Corrected by the next log.** The model was never the slow part: with the
> build timed, it came in at `model built in 151ms (import 25 wasm 2 create
> 124)`. The eighteen seconds were spent in the camera stage, not here, and
> the entry below reads that gap as a slow build on the strength of a retry
> that happened to be fast. Keeping the model is still right — throwing away
> a built model on a camera-stage failure was real — but it is not what made
> the camera fail to start. The entry after this one has the measurement.

The log arrived as text, and it answered in one reading. Oldest first, the
same shape three times:

```
18:48:14  — app started (online) —
            ... eighteen seconds of nothing ...
18:48:32  gave up on a start that was still waiting when the app came back
18:48:32  camera retry on coming back
18:48:33  camera on (attempt 1, 319ms)
```

The first attempt after a launch was still going eighteen seconds later.
Every attempt after it, in the same page, finished in 319–502ms. Three times
out of three. That gap is the import, the WASM compile and the 13MB model,
and on a Galaxy running Samsung Internet — while the first page of a score is
also being rendered — it is genuinely that slow. Nothing was hanging. The
player switching to another app and back was *rescuing* it: the write-off
retried, found the expensive work warm, and the camera came up in a third of
a second.

So three rounds of this were spent hunting a hang that, this time, was not
one. The instrument said so immediately once it could.

And inside that, the real defect, which the log catches twice:

```
camera FAILED NotAllowedError at camera after 428ms permission=granted
```

`NotAllowedError` with the permission *granted* is the browser refusing
because nobody has touched the page yet — a launch, or a Check for update,
which reloads by itself. It is a camera-stage failure, and `discard()` closed
the marker on any failure at all. **The app spent eighteen seconds building a
model and then binned it because the camera stage was refused.** Then it
built it again.

The model is the page's, not the attempt's. It is built once and kept — not
closed on a failed attempt, not closed by `stopGesture`. It is shared as a
promise rather than a value, so an attempt written off mid-build does not
leave a second 13MB build running beside the first on a phone that is already
struggling; a retry waits for the build in progress, which is the honest
answer, because the work is not done yet.

Two things about measuring, both of which the first cut got wrong and the
tests caught:

- **Timings that only exist on the first build are not timings.** Reusing a
  built model reported `import 0 wasm 0 model 0`, because the numbers were
  filled in inside the build and every later attempt skipped it. The build
  writes its own line once, where it happens, and each attempt reports only
  what *it* waited for — which is a different and more useful quantity.
- **The stage that fails never records its own time.** A camera stage that
  sat there for ten seconds was written down as `cam 0`, losing the single
  number that says whether it was slow or stuck. There is a test for that
  number now, not just for the stage name.

Last, the thing that turned a slow start into four rounds of bug reports:
eighteen seconds of silence is indistinguishable from broken. The app said
nothing at all while it worked. After four seconds it now says "Starting the
camera… the sides of the score turn pages meanwhile." Every one of these
rounds opened with "still doesn't work", and at least one of them was a
camera that was about to start.

## The tap that was always being thrown away

The build timings landed and took my previous answer apart in one line:

```
19:00:42  — app started (online) —
19:00:42  model built in 151ms (import 25 wasm 2 create 124)
```

A hundred and fifty-one milliseconds. The entry above this one reads an
eighteen-second gap as a slow model build, on the strength of a retry that
happened to be fast, and it was wrong. The model was never the problem. That
is the third wrong answer in this sequence, and all three had the same cause:
a number inferred from a symptom rather than measured.

What is actually in the log, three separate times, always within a second or
two of a page load:

```
camera FAILED NotAllowedError at camera after 1217ms permission=granted
```

`NotAllowedError` **with the permission granted** is not a refusal. It is the
browser saying nobody has touched this page yet. And Check for update reloads
the page by itself, so the new page has no user gesture to its name — which
is why this failure belongs to updating specifically, and why "닫고 다시 열면
된다" worked: opening the app by hand is a gesture.

The app already had the answer to this and was wasting it. Two ways.

**The tap was spent before the call that needed it.** `openCamera` awaited the
model and *then* asked for the camera. Even 151ms of awaits puts that request
outside the tick the tap started. `getUserMedia` is now the first thing in
`openCamera`, before anything is awaited, so an attempt that began in a tap
asks from inside it. The model build is awaited afterwards, while the camera
request is already in flight.

**And the tap handler stood down whenever a start was in flight** — which is
nearly always, because attempts last seconds and the watchdog keeps them
coming. `armTouchRetry` returned on `if (starting) return`, keeping itself
armed but spending the tap on nothing. That is exactly backwards: an attempt
in flight was started by a *timer* and carries no activation, so it cannot
succeed where the tap can. A tap now stands that attempt down and asks again
from inside the gesture, rate-limited to one every three seconds because the
sides of the score are also how pages are turned.

It was also armed only after a failure had been logged, so on a fresh load —
the exact case — nothing was listening for the first tap at all. It is armed
before the attempt now.

One more thing, for the next time: an attempt *beginning* is now a log line.
A log that goes quiet for nine minutes is ambiguous between "nothing ever
tried" and "something is still trying", those need opposite fixes, and that
ambiguity cost a full round on its own.

## A deadline is a timer, and timers stop when the app does

The tap fix worked, and the log that proved it also contained the next fault
in full. This is the moment the player captured as "it isn't working", read
oldest first:

```
19:13:51  — app started (online) —
19:13:51  trying (attempt 1)
19:13:51  model built in 214ms (import 20 wasm 4 create 190)
            ... nothing at all ...
19:14:03  gave up on a start that a tap can ask for the camera and a timer cannot
19:14:03  camera retry on a tap
19:14:03  camera on (attempt 3, 197ms = model 1 + cam 194)
```

The attempt got through the model in 214ms, asked for the camera, and sat
there for twelve seconds **with a ten-second deadline that never fired**.

It could not fire. Deadlines here are `setTimeout`s, and a `setTimeout` does
not run while the app is in the background — which is exactly where the phone
was, because going to another app is the thing that provokes this. So the
attempt stayed in flight, and every retry path in the file stands down for an
attempt in flight. The watchdog stood down. Coming back stood down.

And note what is *not* in that log: there is no `camera retry on coming
back`. **This phone did not send a visibilitychange on the way in.** The one
thing that rescued it was a tap, and only because a tap had been taught, that
same morning, to stand a doomed attempt down. An hour earlier it would have
sat there until the app was closed.

Two things follow, and the second is the more important.

**A budget measured by a timer is not a budget.** Anything that has to hold
while the app is frozen has to be a wall clock, because the clock keeps time
and the timer does not. The in-flight start now carries a `startDeadline` as
an absolute time, and the retry watchdog — which is running again by the time
anyone looks — compares it against `Date.now()` rather than standing down
unconditionally. One tick of slack, so it never races the real deadline.

**Going away is an event, not just coming back.** Android takes the camera
when the app leaves, so a start in flight at that moment is already doomed and
its deadline is about to stop counting. It is written off on the way out now.
That matters precisely because the way back cannot be relied on: the fix must
not depend on which event this browser decides to send, and on this one the
answer turned out to be "sometimes none".

That is the fifth round, and the shape of the mistake has been the same every
time, including in the fixes: *this recovery path covers it* — while some
other path, or some other condition, quietly did not. The audit that keeps
finding things is not "where is the bug", it is "what else assumed this".
Four assumptions have failed so far: that an attempt always finishes, that
`getUserMedia` lives in one place, that a tap is spare, and now that a timer
runs.

`tools/camera-frozen.mjs` holds it: `setTimeout` stops delivering the way it
does in the background, the attempt hangs past its deadline, and recovery has
to happen with **no tap and no visibility event** — the clock alone.

## One trip away, not two

> "Go out once and come back and it doesn't work. So go out and come back
> again, and it does."

A symptom that names its own cause, once you ask what the second trip does
that the first did not.

On the first way out the camera is still running, so `gestureTimer` is set —
and the hide handler only tidied up `if (gestureWanted && !gestureTimer)`.
It did nothing. The track then died on its own while the app was away.

On the first way back, `gestureTimer` was *still* set, so both recovery
branches in the return handler skipped: each of them requires `!gestureTimer`.
Recovery fell to the frame loop noticing a dead track, which calls
`restartCamera`, which asks for a camera at the one moment Android has not
finished letting go of the old one. That attempt sticks.

On the second way out, `gestureTimer` is null by then and a start is pending,
so the hide handler finally fired and wrote it off. On the second way back the
state was clean, the camera was free, and it worked.

So the second trip was performing the tidy-up the first one skipped. The fix
is to make the first way out do it: `letGoOfCamera` puts the camera down
deliberately — the system is going to take it regardless — while keeping
`gestureWanted` true, because leaving an app is not turning the feature off,
and restarting the watchdog, because `stopGesture` takes it down and this
phone does not reliably announce the way back in.

Every return now takes the same path, instead of only the ones that happen to
follow a failure.

One detail worth keeping: the "is this attempt stale" test used to be a fixed
five seconds, which cannot tell a slow start from one that spanned a trip to
another app. It is measured against when the app went away now. An attempt
that was in flight across the boundary is suspect however young it looks,
because its deadline stopped counting for the whole of that trip.

That is the sixth round. Every one of them has been the same shape: a
recovery path that was correct for the state it was written against and
silently inapplicable in a neighbouring one. `!gestureTimer` was the guard
this time — right for "the camera failed to start", wrong for "the camera is
running but is about to be taken away". The question that keeps paying is not
"is this branch correct" but "which states does this branch quietly decline
to handle".

## Keyed off the one event this phone does not send

The short camera budget shipped and the player reported no change, with one
new detail: "when it doesn't work it says Starting the camera."

That message appears after four seconds of a pending start. With a 2.5s
budget it should not be reachable — so the 2.5s budget was never in force.

It was gated on `cameBack`, set in the `visibilitychange` → visible handler.
Two rounds earlier the logs had already shown this phone sometimes not
sending that event on the way in; that is why the tap was the only thing
that rescued it. I then hung the new fix off exactly that signal. When it did
not fire, `cameBack` stayed zero and the budget silently stayed at ten
seconds, which is the four-second message the player is looking at.

That is the recurring mistake of this whole sequence, now committed twice in
a row knowingly: **recovery that depends on an event arriving.** Every durable
fix here has been the opposite — the clock, the permission, the attempt token
— things that can be read whenever anyone happens to look.

So the budget asks the real question. The only reason to wait ten seconds for
a camera is that a prompt might be on screen and somebody has to read it.
Once the permission is granted there is no prompt, and a camera that will
answer answers in well under a second. The state is cached and read
synchronously, because `getUserMedia` must stay the first thing `openCamera`
does or a tap's activation is spent before the call that needs it.

### And a wedge written while removing wedges

The same change added a guard allowing one outstanding `getUserMedia` at a
time, reasoning that a written-off attempt leaves its request alive and still
claiming the camera, and that asking every 1.5s could pile those up. The
reasoning is sound. The guard was not: a request that hangs never answers, so
the counter never came back down, and every later attempt was refused without
touching the camera — seventeen of them in `camera-lost`.

One stuck thing, and all recovery standing down for it. The exact pattern
this file has spent a week removing, written by hand into the commit that was
removing it. The suite caught it in a single run, which is the whole argument
for the suite.

If the pile-up is real it has to be bounded by the clock like everything else,
not by a counter a hang can strand. Removed.

### Two tests that were measuring the old slowness

Worth recording because a passing test that measures the wrong thing is worse
than no test. `gesture-start` asserted the gesture was still stopped three
seconds after a refusal — true only because retries were four seconds apart,
so keeping it would have meant keeping the delay. `camera-frozen` froze
timers of five seconds or more, written when the camera stage had ten; once
the stage dropped to 2.5s the freeze no longer covered the thing it exists to
freeze, and the test quietly stopped testing anything. Both now track what
they are actually about.

## The picker and the camera, out of each other's way

> "When you do Open PDF, there's no need to connect the camera, is there?"

No — and on Android it is worse than merely pointless. The file picker is a
system screen that commonly offers the Camera app as one of its sources, so
the one moment the app has least use for the camera is a moment something
else may be taking it. The app was holding the camera right through the
picker and, with the retry interval now at 1.5s, asking for it again every
second and a half while the picker was open. Fighting over a device nobody
here wanted yet, at exactly the moment most likely to leave a request stuck.

Opening the picker now puts the camera down and stops asking. Three things
can say the picker has gone — a file arriving, the window losing focus and
getting it back, or a touch on the score — and behind all three a clock, so
that a picker whose ending is never announced costs a minute rather than the
rest of the service. That last part is the standing lesson of this whole
sequence: never a flag that only an event can clear.

### Two mistakes in the test, which cost more than the change

Worth writing down, because both produced confident wrong conclusions about
the app.

**The test answered its own picker.** Playwright needs a `filechooser`
handler, and the obvious one — `setFiles([])` — fires a `change` the instant
the picker opens. So the app was being told "they chose nothing, carry on"
immediately, put the camera straight back, and the test reported that
standing the camera down did not work. I believed it for two rounds and
changed the app on the strength of it, before taking a stack trace that named
`donePicking` called from the `change` handler and settled it in a minute.
The chooser is left unanswered now unless the test means to answer it.

**And then it re-chose the same file.** Picking the file already in the input
is not a change and fires no event; the phase was testing the browser's
deduplication rather than the app. It picks a different score now.

The change I made while mistaken — requiring a `blur` before treating `focus`
as the picker closing — is kept, because it is right on its own terms: a
focus with no blur before it is the picker *opening*. But it was not the
cause of anything, and the two rounds spent reasoning toward it produced less
than one stack trace did. When a test and the code disagree, the cheapest
next move is to ask the program what happened, not to decide which of them is
wrong.

## "Camera" in the Open PDF chooser, and the button I did not wire

A screenshot settled what the previous entry had guessed at. Tapping Open
PDF brings up Android's "Choose an action" sheet offering **Camera**,
**Camera (Camcorder)** and **Files** — and that sheet, not the app's own
camera handling, was what the player meant by "there's no need to connect
the camera when you open a PDF". I had read it as being about the app's
camera and built a whole change on that reading. The change was worth making
anyway, but it was not the question being asked.

Two things came out of the screenshot.

**The accept list.** It was `accept="application/pdf,.pdf"`. Android builds
the chooser's intent from that list, and a bare extension token beside a MIME
type can widen it to `*/*` — which is exactly what a Camera app advertises
itself for. It is now `application/pdf` alone on both inputs, which is also
simply more correct, since the extension was redundant.

This one is unverified and has to be said so. Nothing in the suite can reach
an Android chooser; headless Chromium does not have one. Some Samsung
Internet versions show that action sheet for *any* file input whatever the
accept says, in which case this changes nothing and the sheet is not
something a page can control.

**And the button I did not wire.** There are two Open PDF controls — the
start screen and the score menu — and the previous commit wired the
stand-down to `fileInput` only. The one in the screenshot is
`swapFileInput`: the one actually used to change scores mid-rehearsal. On
the path the player uses, the camera kept running right through the picker
and kept being asked for every 1.5 seconds, which is the whole thing that
commit claimed to fix.

Two controls that do the same job are two places to forget, and I forgot the
one that mattered. The test now drives both, which is the only reason the
next pair will not go the same way.

## The Google Drive button comes out

The Camera entry in Android's chooser turned out not to be removable — the
player checked, it is still there, and the accept attribute does not drive
it on this browser. So `.pdf` went back into `accept`: narrowing it bought
nothing, and the extension token is worth keeping, because some Android file
providers register PDFs with an odd MIME type and the extension is what
keeps those selectable. A change with no upside and a small downside should
not stay.

The useful thing came out of looking at that sheet, and the player saw it
first: **the system picker already lists Google Drive among its sources, and
it can take several files at once.** So the app's own Google Drive button
was offering a worse version of something the system does better, next door
to the button that does it well — and taking up the space on the start
screen where the scores live.

Both buttons are gone, the start screen one and the one in the score menu.

What is behind them stays, for now: the Drive picker, the folder walk, the
set grouping, and the "Add more" and "Browse folders" cards that continue a
part-finished set. None of it is reachable from the screen any more. That is
deliberate rather than overlooked — deleting it is a much larger change than
was asked for, and the upload path may still be wanted for saving marked
copies. It costs nothing while it sits there: the Google scripts were only
ever fetched by `warmGoogle` on those buttons' `pointerdown`, so with the
buttons gone nothing asks Google for anything at all.

`drive-set.mjs` now drives the flow through the test hook instead of through
a button that no longer exists. Deleting the test would have been the easy
move and would have left the largest untested surface in the app untested.
A few hundred lines with no way in is a loose end either way, and it is
recorded here so that it is a decision rather than a thing nobody noticed.

## Six seconds is a failure, even when it ends in success

The log the player sent had five launches and five successes. Three came up
in 361ms, 397ms and 550ms. Two looked like this:

```
22:16:24  — app started —   →  model built in 281ms
            ... five seconds of nothing ...
22:16:29  gave up on a start that outlived its deadline while the app was away
22:16:30  camera on (attempt 3, 110ms)
```

Nothing in that is broken, and "why is this so unstable, it's the most
important thing" is still the correct response to it. Six seconds of a dead
camera in front of a music stand is the same experience as a camera that
never starts. Every round of this has ended with some version of "it
recovers eventually", and eventually is what has been getting reported as
broken the whole time.

So this round has no new fault in it. The six seconds was entirely my own
constants, and taking them apart:

| | was | now |
|---|---|---|
| camera budget, which could not tick | 2500ms | 1200ms |
| slack before the clock writes it off | 1500ms | 400ms |
| then a *further* whole interval before re-asking | 1500ms | none |
| the interval itself, which bounds when the clock is consulted | 1500ms | 700ms |

The third line was pure waste: the watchdog wrote the stuck attempt off and
then returned, so nothing asked the camera again until the next tick. The
fourth became the biggest remaining term once the others came down — a tick
that does nothing returns immediately when the camera is running, so its
interval should be set by how long somebody stands in front of a stand, not
by thrift.

The budget is the one worth justifying: every successful attempt in that log
took 108ms, 139ms, 266ms, or no measurable time at all. 1200ms is four times
the slowest of them, and anything past that is not a camera being slow, it
is a camera that is not coming.

And one change aimed at the cause rather than the clock: the camera is now
released on `pagehide`, not only on `visibilitychange`. `pagehide` is the one
teardown event mobile browsers deliver reliably, and this phone has already
been caught not sending the other. A page that goes away still holding the
camera leaves the *next* launch asking for a device the previous instance
has not let go of — which is precisely the shape of those slow starts:
attempt one hangs, and seconds later a retry walks straight in.

`tools/camera-soon.mjs` asserts a wall clock rather than an outcome: a
launch whose first ask hangs has to be running inside three seconds. It is
2199ms now, and it could not have been done at all before — 2500 that cannot
tick, plus 1500, plus 1500, is over five before anything is asked twice.

### Two tests that had quietly stopped testing anything

Both of the same kind, and worth naming because a green test that checks
nothing is worse than no test.

`camera-soon`'s freeze was keyed on the number of asks so far, but a
deadline is created *after* its ask — so the freeze had already lifted by
the time the thing it was meant to freeze existed, and the run measured the
ordinary timeout path instead of the clock. It is keyed on a flag now.

`camera-frozen` pinned its precondition to a fixed wait sitting between the
deadline and the clock that catches it. Every time either constant moved the
wait needed re-tuning, and twice it did not get it. The fixed wait is gone:
what proves the freeze mattered is the log line, because only the clock
writes that one. A test whose correctness depends on constants it does not
mention will be wrong again the next time one of them changes.

## It works, then it stops, and only leaving the app fixes it

The timing work landed — the slow launches went from six seconds to about
two, and `camera off: the app was put away` in the log says `pagehide` is
firing. The next report was a different and worse fault:

> "It works fine, but once it starts failing you have to go out and come back
> in. That's too dangerous."

Dangerous is right. It happens mid-service, with both hands on an
instrument, and the remedy is to pick the iPad up and switch apps.

The detail that matters is what is **not** in the log: nothing at all when it
happens, and the panel still says `camera on`. So the camera is running and
the frames are arriving. What stops is further up.

### The latch, which I could not make stick

One turn per lean is enforced by latching when a turn fires and unlatching
when the head reads level again. If the baseline drifted, every frame would
read as a direction, the latch would never clear, and no further turn would
fire — camera on, nothing logged, and only `stopGesture` clearing it, which
only an app switch reaches. It fits the report exactly.

It also does not happen. Any movement that dips back under the threshold
releases the latch, and a head that holds still has the baseline adopt it and
release it too. I wrote the test to produce it and could not: the first
attempt wobbled too gently and the baseline simply caught up, and the second,
with a swing big enough to never count as still, cleared it the ordinary way
on the downswing.

So the five-second clock on the latch stays as a guard, and is described as
one. `latch-stuck.mjs` records in its own text that the unstick never fires —
a test that quietly asserts nothing is how two others in this file ended up
green and useless, and a note saying "this does not reproduce" is worth more
than deleting the file.

### The picture, which is where an app switch actually helps

What an app switch does that nothing else does is throw the camera away and
take a new one. That points at the picture.

This phone can hand back a feed whose clock advances — so the stall watchdog,
which asks exactly that, is satisfied — while the picture itself is dead. No
face is ever found in it, no gesture ever fires, and every check in the file
reports health. Thirty seconds without a face while the camera is running now
triggers one restart, with its reason in the log.

Once per camera, and not again until a face is seen. Nobody is in front of
the stand during the sermon, and a camera that restarted every thirty seconds
for an hour would fill the twenty-four line log with one repeated entry and
throw away the history that makes it worth keeping — and it would be a loop,
since if a new camera does not fix the picture another will not either.

This is a recovery for a cause reasoned to and not proven, and it is built so
that it says which. If the line `no face for 30s — the picture may be dead`
appears the next time it fails, that was it and it healed itself. If it never
appears, the cause is somewhere else and the log has ruled this one out.

## Three guesses, none confirmed, and the reading that was missing

"It works, then it stops, and only leaving the app fixes it" has now had
three explanations from me and no evidence for any of them.

- **The latch sticking.** Fits the report exactly. Could not be reproduced:
  any movement that dips under the threshold clears it, and a head that holds
  still has the baseline adopt and clear it. Two constructed attempts failed.
- **The pen left down.** `!inking` does block a turn — but an app switch does
  not clear `inking`, and an app switch is what fixes it. Ruled out by the
  report itself.
- **A baseline taken while the head was down at the phone.** Plausible right
  after Check for update, which is exactly when it was reported. But
  `NEUTRAL_ADOPT_MS` is 1500ms, so a still head corrects it in a second and a
  half.

Three in a row is not bad luck, it is a missing instrument. All five
candidate causes produce the identical screen — camera on, no turns, nothing
logged — and the one reading that separates them was on screen the whole time
and not in the text the player can copy.

The copied diagnostics now carry it:

```
gesture tilt   face never (12s)   LATCHED   PEN DOWN   frames 340
seeing: no face in frame | hand off
```

and each field answers a different one of them. `face` old or never says the
picture is dead, and the blind restart should already have fired. `LATCHED`
says the latch does stick and my test was wrong. `PEN DOWN` says `inking` is
stuck. A recent face with `seeing: tilt 2° / 9° needed` says it can see
perfectly well and the threshold is wrong. `seeing: Gesture error:` says
MediaPipe is throwing every frame.

One correction worth keeping. The first cut seeded `lastFaceAt` at camera
start so the thirty-second restart clock had something to count from — which
made the panel report a face that had never been seen, in the one field this
entire round exists to read. The restart clock counts from the camera start
separately now, and "never" says never. An instrument that lies in the
situation it was built for is worse than no instrument.

## frames 0

The reading that ended six rounds of guessing, one line into the panel that
had just been taught to show it:

```
page 2/3   camera on
gesture tilt   face never (15s)   free   frames 0
seeing: gesture starting the camera… 0s
```

**`frames 0`.** The camera was open, the track was live, the panel said
"camera on", and the frame loop had never once reached the line that reads a
frame. Nothing above it could see anything wrong, because nothing was wrong
with the camera.

The preview is `hidden`, and `hidden` is `display: none`, and a video that is
not rendered is a video Chromium on Android is entitled to stop decoding. The
gesture reads its frames straight out of that element. That is the whole
report, every part of it: works for a while, stops, nothing logged, the panel
healthy throughout, and only leaving the app and coming back fixes it —
because that rebuilds the element.

Six rounds were spent on the camera because the camera was the thing with
moving parts. It was never the camera.

The same log also closed the previous round's open question. `camera off: no
face for 30s — the picture may be dead` fired, exactly as designed, and the
replacement camera was equally blind — which is what a dead *element* rather
than a dead camera looks like, and was the clue that the fault was on this
side of the stream all along.

Two attempts at the fix, both wrong in ways the test caught at once:

- A plain `display: block` on `.cam[hidden]` lost to `[hidden] { display:
  none !important }` at the top of the stylesheet, added long ago so `.nav`
  and `.watch` could not out-rank the UA default. The first version changed
  nothing whatsoever.
- With that fixed it still measured 0×0, because the video lives inside the
  camera card and a child of a `display: none` ancestor has no box however it
  is styled. The card had to stay rendered too.

Both are two pixels in a corner at an opacity that cannot be seen but is not
zero, zero being another invitation to optimise the thing away.
`publishWatchHeight` already publishes 0 for a card carrying the attribute,
so nothing moves.

Also fixed, from the same screenshot: "Restarting the camera…" staying up for
ever. `reviveCamera` sets it, and the branch that hands over to a full
restart returns without clearing it, so it sat on the player's screen while
the camera underneath was perfectly well.

Headless Chromium will not reproduce Android's decision to stop decoding, so
`preview-decodes.mjs` does not pretend to. It holds the property that was
silently lost and would be silently lost again by anyone tidying that CSS:
hidden to the app, rendered to the browser, with frames arriving.

The lesson is the one this file keeps relearning, in its sharpest form yet.
Six rounds of reasoning about which await was hanging, and the answer came
from one number that nothing had ever displayed. Before theorising about why
a thing is not working, check whether it is running at all — and if there is
no way to see that it is running, that is the bug to fix first.

## The bare return

```
page 1/3   camera on
gesture tilt   face never (20s)   free   frames 0
seeing: gesture starting the camera… 0s     ← stale, written before it started
```

Three builds running, the same reading, and an empty log underneath it. The
answer is one line in the frame loop:

```js
if (video.readyState < 2) return;
```

A bare `return`, in a loop that runs thirty times a second. When the preview
holds a live track and produces no picture, every pass turns round there —
before the frame counter, before the stall watchdog, before the blind
restart. All three of those sit below that line. Hence `frames 0` with
nothing logged while the panel said "camera on", and hence the player's
description: close it and reopen and it works, do it again and it does not,
over and over. Whether the element comes up with data is a coin flip on this
phone, and when it lost, nothing here was ever going to notice.

It also explains why six rounds of camera work changed nothing. The camera
was fine every time. "camera on" only ever meant the model was built and a
track was live; whether the `<video>` was playing anything was a different
question, and nobody was asking it.

Two faults, the same shape:

- **`if (readyState < 2) return;`** — a guard with no clock, which is the
  thing this file has spent a fortnight removing from every other path. Two
  and a half seconds of a live track and no picture is now noticed, written
  down, and handed to the revive path.
- **`await play().catch(() => {})`** — `AbortError` from a superseded load
  really is harmless, and every other rejection was being discarded with it.
  A preview that never started playing is a gesture that never reads a
  frame. Anything else now lands on the `camera on` line as `PLAY <name>`.

And the panel carries `video rs0 t0.0 PAUSED`, which is the reading that
would have ended this in round one.

The general lesson, stated as plainly as it can be: **every `return` in a
loop is a place a fault can live for ever.** The retry watchdog, the stall
watchdog and the blind restart were all built carefully and all placed below
the line that was actually firing. Before adding another recovery, check
which of the existing ones the broken state can even reach.

## Home screen fine, another app not

A sharper report than any so far, and it named the distinction itself:

> "This time going to the home screen and back is fine, but going to another
> app and back doesn't work."

Going to the home screen, nothing takes the camera, and the preview that
comes back starts normally. Going to another app, something may have had the
camera, and what comes back is an element that **never starts at all** — as
against one that was running and got paused.

Those two want opposite treatment and were getting the same one.
`reviveCamera` calls `play()` and gives it three goes, two and a half seconds
apart, before anything asks for a new camera. For a preview that was working
a moment ago that is exactly right and costs nothing. For one that has never
shown a single frame it is ten seconds of coaxing something that was never
going to answer, followed at last by the new camera it needed from the start.

So the two are told apart by whether this camera has ever put a picture on
the screen. If it has not, `play()` is skipped and a new camera is taken
immediately: 2618ms, against the ten-second path.

Worth recording that the test nearly fooled me the same way the picker test
did. Its first run reported a triumphant 282ms — because it healed the fake
dead element the instant the app noticed, so the recovery never ran and the
log line it was supposed to find was correctly absent. A test that heals the
fault before the code reacts measures nothing. It now stays dead until the
app has given up on it, which is also closer to the real case: the shadow is
on the element, so it survives the app taking a new stream, exactly as a
preview that will not start does.

## When a new camera is not enough, a new element

The previous round's detection worked, and the log showed the cure failing:

```
09:02:23  camera on (attempt 3, 96ms)
09:02:25  camera off: the preview never produced a picture
09:02:25  trying (attempt 4)
09:02:26  camera retry on a tap → trying (attempt 5)
09:02:28  trying (attempt 6)
```

and still `video rs0 t0.0`, `frames 0`. Four cameras in five seconds, every
one of them blind. Taking a new stream was never going to help, and the app
kept doing it.

What does help is closing the app and opening it again. The difference
between a restart and a reload is not the camera and not the stream: it is
the `<video>` element, which a reload rebuilds and a restart hands another
stream to. So once a replacement stream has failed to wake it, the element
is rebuilt too — same tag, same attributes, still hidden, `el.camPreview`
repointed. That is the part of "close it and open it again" that was doing
the work.

Everything reaches the preview through that one reference and nothing
listens for events on it, which is the only reason this is a small change.

3175ms from a preview that is blind on its first frame to frames flowing,
against picking the phone up.

### The test misled me twice, the same way

Its first version poisoned a *working* camera. That sends the app down a
different and much slower path — `sawData` is already true, so it spends
three `play()` attempts before concluding anything — and the test reported
failure for a case that was not the player's. The phone's element is blind
from its first frame. Poisoning before the camera ever opens reproduces the
real shape, and that is where 3.2s came from.

That is the second time in three rounds that a test has been wrong about the
*shape* of the fault rather than the fault itself, and both times it
accused working code. A reproduction that does not match the report measures
something real and irrelevant.

## paused true

One word in the log ended it:

```
no data from the preview: readyState 0, paused true
```

The element was not broken, not blind, and not waiting on a camera. It was
**paused**. `play()` is the whole of the cure.

And the previous round had just taken `play()` away from exactly this case.
"Replace, don't coax" reasoned that an element which has never shown a
picture will not be talked round by `play()` — true of a preview the browser
has given up on, false of one that nobody ever started, and it removed the
only remedy the second kind has. The log shows what that cost: attempts four
through eleven in nine seconds, two new streams, two new elements, and not
once simply pressing play.

A paused preview is played now, before any conclusion is drawn about it,
because it costs nothing and settles most of this.

### Why it hid for a fortnight

The other half, and the reason every log looked clean:

```js
.catch((err) => (err?.name === "AbortError" ? "" : err?.name || "play failed"))
```

`AbortError` means a newer load superseded this play, which is usually
harmless, so it was discarded. But if the element is **still paused**
afterwards then nothing superseded anything and it simply is not playing. So
every `camera on` line in every log the player sent reported success, while
the element behind it had never started. The state is cheaper to read than
to reason about: it is read now, and the line carries `PLAY still paused`
when it happens.

That is the whole fortnight in one pattern. Every round added a recovery for
a state that was inferred, while the one fact that would have named it — is
the element actually playing — was both unlogged and actively reported as
fine.

### And a caution about the round before

"Replace, don't coax" was built on a plausible generalisation and shipped
with a passing test, and it made this case worse. The test passed because it
poisoned the element in a way that also made `play()` useless, so removing
`play()` cost nothing in the test and everything on the phone. A test built
from the same wrong model as the fix will agree with it.

## muted

Round nine, and the one fact nobody had looked at. `grep track.muted` over
the whole of app.js returned nothing.

```
no data from the preview: readyState 0, paused false
new preview element: a new stream did not wake the old element
camera off: the preview never produced a picture
...attempts 8 through 15, eleven seconds, two new elements...
```

A fresh element, a fresh stream, `play()` working, `readyState 0`. The
element was fine. The camera was fine. The **track was muted**.

`MediaStreamTrack.muted` means the source cannot provide data at the moment.
On Android it is what another app holding the camera looks like from inside
the page: live track, playing element, no frames, and nothing wrong anywhere
a check was being made.

And the teardown loop was not merely failing to help — it was preventing the
cure. A muted track un-mutes by itself the moment the camera is released.
Throwing it away every two and a half seconds to ask for another, which is
muted too because the other app still has it, is a loop with no exit. Eight
cameras in eleven seconds, chasing a state that only needed waiting.

A muted track is waited on now, never replaced, with `unmute` bringing it
straight back, and the score says "Another app is using the camera. It will
come back on its own" rather than nothing. One camera taken and still one
six seconds later, against eight in eleven.

### What the previous three rounds were worth

Each found a real defect — a silent `return` in the frame loop, a paused
element reported as a successful start, an element a new stream could not
wake. None of them was this fault, and two of them, replacing the stream and
replacing the element, actively made this one unrecoverable.

What they did do was corner it. `frames 0` ruled out the camera. `paused
true` ruled out the element being broken. `paused false` with a live track
and a fresh element ruled out everything except the track itself. Three
rounds of instrumentation, each eliminating a layer, which is the only
reason the ninth had one place left to look.

The lesson, and it is the same one in a harder form than before: **check the
state the platform exposes before inferring one of your own.** Nine rounds
of reasoning about hangs, deadlines, baselines, elements and streams, and
the platform had a boolean the whole time that says "this track cannot give
you frames right now".

## A source it will not attach to

Round ten, and the state with nothing ambiguous left in it:

```
no data from the preview: readyState 0, paused false, track live
```

Live track, not muted. Element playing, not paused. Fresh element, fresh
stream. `readyState 0` is HAVE_NOTHING: a media element holding a perfectly
good source that has never gone and attached to it.

`load()` is the documented way to make one select its resource again, and
`grep` found no call to it anywhere in this app. The two rounds before
concluded instead that the element was beyond help and replaced it — both
wrong, both expensive. It is tried first now, twice at most, with the stream
re-set and played after it.

A smaller thing found while looking, and entirely mine: `replaceWith` on an
element with no parent does nothing at all. If the old preview had already
been removed, `el.camPreview` would have ended up pointing at a detached
`<video>`, which never decodes, permanently — this same bug produced by the
fix for it. The swap appends when there is no parent, and the panel shows
`DETACHED` and `STREAM MISMATCH` so neither can hide again.

### The suite caught the cost, twice

Adding `load()` made the two paths where it does *not* help five seconds
slower: 3175ms became 13240ms, 2618ms became 7689ms. Those are the real
cases — another app holding the camera, and an element that is genuinely
dead — so this was a regression in exactly the situations the player hits.

Twice over, the cause was pacing rather than the remedy. Each attempt was
waiting a full two-and-a-half-second no-data cycle to learn whether it had
worked, when a `load()` that attaches shows within a frame or two: a 700ms
grace instead. And `loadTries` was being reset on every camera, so each
restart paid for two more attempts at something already shown not to work;
it resets per *element* now, because a new stream into the same element is
not a new reason to think `load()` will help. 13240 → 8569 → 7082.

Still slower than the 3175ms before `load()` existed. That is the honest
price of trying a remedy that might fix the player's actual fault before
giving up on the element, and it is worth paying.

## The app was killing its own cameras, and blaming the background

Twenty-two rounds. The thing that ended it was a line the app wrote about
itself, which I had read a dozen times without reading it:

```
12:36:38  — app started (online) —
12:36:38  trying (attempt 1)
12:36:39  model built in 264ms
12:36:41  gave up on a start that outlived its deadline while the app was away
12:36:41  trying (attempt 3)
12:36:43  gave up on a start that outlived its deadline while the app was away
12:36:43  trying (attempt 4)
12:36:45  gave up on a start that outlived its deadline while the app was away
12:36:45  trying (attempt 5)
12:36:45  camera on (attempt 5, 131ms = model 0 + cam 129, budget 1200, perm granted)
```

The app had just been opened. It was on screen, with somebody standing there
watching it. It was never away. And the camera was opening in **131
milliseconds**, every time.

`startDeadline` was a *per-stage* clock, and nothing cleared it when the stage
ended. With the permission granted the camera stage's budget is 1200ms — so
after the camera answered in 129ms, that same 1200ms deadline went on timing
`play()`, the track listeners and the frame-loop install. A slow `play()` is
this phone's actual fault. So the watchdog fired *exactly when the camera had
succeeded*: it bumped the token, the attempt dutifully discarded the live
stream it was holding, and neither a success nor a failure was written down.
The start simply vanished.

The fault fed itself. The worse `play()` got, the more certainly the app
destroyed the working camera underneath it — and the only way out was to close
the app, which is what the player kept having to do, and kept telling me.

### The message was the bug

Every expiry was logged as `while the app was away`, unconditionally, because
when that line was written the only expiry anyone had seen was a frozen
background timer. It was never true again afterwards. Five rounds went into
`visibilitychange`, `pagehide` and wall-clock deadlines — real work, and the
right work for the fault that message described. It just wasn't this fault.

A deadline that cannot say what it was timing is a deadline that lies. Each
await now runs inside a stage with its own clock — `camera` 1200ms, `play`
3000ms, `install` 5000ms — and the write-off names the stage, says how far
past it went, and only blames the background when `startedAt < wentAway`.

### Three places, one mistake

Writing the test for this turned up the same error twice more, in the revive
path. The paused branch read:

```js
const failed = await play().then(() => "").catch(...)
if (!failed) return;
```

A `play()` that resolves while leaving the element paused — which is what an
aborted one does, and what this phone does — was recorded as "worked", and the
branch returned. For ever. That branch sits *above* the `load()` remedy, so
last round's fix was unreachable in the likeliest path: `load-paused.mjs` on
the previous build reports `load() is actually called: 0`. The round whose
whole point was calling `load()` shipped a build that, in this state, never
called it once.

And the `play()` after `load()` itself threw its result away with
`.catch(() => {})` — the third instance. `load()` is specified to leave the
element paused, so that play is not a tidy-up; it is the half that makes
`load()` mean anything.

So, as a rule, and this one has now cost four rounds: **never record what a
call returned, only what the state became.**

### What the tests were worth

`slow-play.mjs`, written first, passed on the broken build — twice. The first
version measured the wrong budget (a cold start gets 10000ms, not the 1200ms
in the player's log, so a slow play fitted comfortably). The second version
reproduced the fault *exactly* — four write-offs, all claiming the background
— and still scored green, because it asserted that a camera eventually came on
rather than that a working one was not thrown away. It watched the bug happen
and said ok.

That is the fifth test in this project to measure nothing. The pattern in all
five: asserting that the good outcome eventually arrived, when the bug is that
the app discards good outcomes and retries. Assert on the waste, not on the
eventual success.

Fixing it also exposed `camera-hang`'s write-off check as dead: the log keeps
24 lines, and the six-second wait before the assertion pushed the write-off
out of the window. It had only ever passed because the broken build generated
a write-off every two seconds, so one was always among the newest few. The bug
was holding the test up.

## The leak: every abandoned attempt kept its camera

Last round made the log honest, and the honest log said this:

```
13:16:54  — app started (online) —
13:16:55  model built in 290ms
13:16:59  gave up on a start that outlived its play deadline by 758ms with the app on screen
13:17:02  gave up on a start that outlived its play deadline by 430ms with the app on screen
13:17:06  gave up on a start that outlived its play deadline by 1092ms with the app on screen
13:17:06  camera on (attempt 5, 151ms = model 1 + cam 149, budget 1200)
13:17:09  the preview has a source and has not attached to it; load() 1
13:17:09  load() 1 FAILED: AbortError
13:17:10  no data from the preview: readyState 0, paused true, track live
```

`play()` is not slow. **It never returns at all** — three attempts written off
past a three-second deadline, each having opened its camera in about 150ms.

And an attempt parked on `await play()` has not reached its token check, its
catch, or the `discard()` that gives the camera back. So each of those
write-offs left **a live front camera that nobody was holding**. By the fourth
attempt the device had three orphans and nothing left to feed a fifth with:
`track live`, `readyState 0`, for ever.

Measured rather than reasoned about. `tools/play-hangs.mjs` on the previous
build: **"4 opened, 4 still live"**, and 5 live by the end of the run.

**And that is what closing the app had been fixing for twenty-two rounds.**
Not a stuck flag, not a frozen timer, not a backgrounding event — closing the
app reclaimed the leaked cameras, which is the one thing none of the in-app
remedies could do. The player said it every single round: 닫았다 열면 됨. It
was the most informative sentence in the whole bug and I kept reading it as a
symptom instead of as the answer.

### Three changes

`play()` is bounded by `atMost` like every other await, and a `TimeoutError`
from it is rethrown rather than recorded — a play that never answers is a
failure of the attempt, not a detail of it. That alone takes the leak from
four to zero, because the attempt now reaches its own catch.

Belt and braces, because the next never-settling await will not announce
itself either: the stream is registered in `inFlight` the moment it exists,
and `abandonStart` stops it. No await anywhere can strand a camera again.

And a `play()` that times out twice running replaces the element. A camera
that opens in 3ms and then cannot be played is not a camera fault, and asking
the device for another one changes nothing — but the frame loop never starts,
so none of the revive machinery built over the last five rounds ever runs. In
the suite this is the difference between opening twelve cameras and opening
three.

### The lesson, which is not a new one

Round twenty-two's rule was "never record what a call returned, only what the
state became". This round's is its twin: **every await is a place an attempt
can be stranded, and an attempt stranded mid-flight still owns a device.**
`atMost` existed and was used on the model and camera stages. `play()` was
the one await that never got one, because it was thought of as a formality
rather than as I/O.

Ownership cannot live only in a local variable of an async function that may
never resume.

## Do not await play() at all, and the blinking button

Three faults this round, one of them visible from the music stand.

### The blinking Allow button

> allow camera 가 자꾸 화면에서 깜박 깜박 나옴

`beginWatching` hides the Allow Camera button at the top of every attempt and
the failure path showed it again at the bottom — for every failure there is.
With an attempt failing every three seconds, that is a strobe next to the
score. It was also a lie: tapping Allow does nothing whatever for a preview
that will not attach to its source, and the permission was granted on every
line of the log. It now appears only when the permission is actually the thing
in the way.

### One failure, reported once per caller

```
camera FAILED TimeoutError at play after 3311ms ... attempt=2
camera FAILED TimeoutError at play after 3311ms ... attempt=2
new preview element: play() never answered twice
```

The same failure twice, to the millisecond. `startGesture` hands every caller
the same in-flight promise — that is its whole purpose — so two overlapping
`beginWatching` calls both land in the catch and both run everything in it.
The success path had this fixed long ago, with a comment about it. The failure
path never did, and the catch mutates state: a counter was incremented twice,
so "never answered twice" was reached after *one* real timeout and the element
was thrown away for nothing; and the Allow button was hidden and shown once
per caller.

### play() is not a witness, and must not be awaited

Last round bounded `play()` with `atMost` to stop attempts being stranded and
leaking cameras. That fixed the leak and caused something worse. Failing the
attempt meant the camera was never **installed** — so the frame loop never
started, so **none** of the revive machinery ran. No muted check, no `load()`,
no new element. Six rounds of remedies, unreachable.

The suite said so in one run: **sixteen failures across six tests**, and said
exactly which ones — `wont-attach` reporting `load() is actually called: 0`,
`muted-track` taking eight cameras instead of waiting for an unmuting one.
That is the clearest return this project's tests have given, and it came from
tests written in earlier rounds for faults that are long fixed.

So `play()` is fired and nothing is gated on it, not even with a timeout. A
rejection is still recorded, because a real `NotAllowedError` from the
autoplay rules is a genuine answer. But the question "is there a picture" is
asked of the element, by the frame loop, over time — which is the only thing
that can answer it, and the only thing that keeps asking.

The leak stays fixed by the `inFlight` registry rather than by the bound.

### What the next log will settle

The no-data line now carries what the element actually did:

```
no data from the preview: readyState 0, paused true, track live
  [saw loadstart+loadedmetadata rs0 ns2 1280x720]
```

No `loadedmetadata` at all means the stream never reached the element.
`loadedmetadata` without `loadeddata` means the element was handed the stream
and never given a frame to decode — which would point at the preview being
2×2 at `opacity: 0.01` behind `z-index: -1`, and at Samsung Internet declining
to decode into something it considers invisible. Those are two different
faults that look identical from `frames 0`, and five rounds have gone into
guessing between them instead of measuring.

### The harness serves the app now

`tools/browser.mjs` starts the static server itself on import. It used to be a
separate process somebody had to remember to start; it died between runs all
session, and a suite that fails because nothing is listening teaches nothing
about the app. Worse, a stale server serves the *old* `app.js`, so a fix can
appear not to work when it does.

## Google Drive is gone

The Drive button went two rounds ago, for a good reason: the system file
picker already lists Drive among its sources and takes several songs at once,
so a second button beside Open PDF offered a worse version of something the
device does better, in the space on the start screen where the scores are.

The code behind it stayed, unreachable, and that is its own kind of cost. 515
lines, an OAuth client and API key, two of Google's scripts fetched at
runtime, a privacy section promising things about `drive.file`, and a test
suite exercising a flow no button opens. `noAccess` and `pickSaveFolder` were
reachable from nothing but the test hook — the save-a-marked-copy-to-Drive
path had already been orphaned, and the tests were the only thing keeping it
alive.

Gone: sign-in, the picker, the folder walk, the downloads, the uploads, the
refusal handling, `drive-set.mjs`, and the Drive blocks of `export-pdf.mjs`.

### Four things stayed

`remembered`, `remember`, `todayName` and `thumbLater` were only *sitting* in
the Drive section — the first two are used by the cue and recording code, and
a careless cut would have taken them. The removal script asserted each one was
inside the chunk and that `handOver`, `storeThumb` and `setProgress` were not,
because a 17,000-character delete is not something to eyeball.

The lazy `bytes()` in `adoptSet` stayed too. It was for Drive, which had not
downloaded anything when it called in; it is the better shape regardless,
since a set of six is otherwise six files' worth of memory at once.

### The toast was called driveToast

It is the app's only toast and has been for a long time — `setProgress` writes
every message through it, which is why the Allow-button round touched it. A
name that says Drive on the one element every progress message goes through is
a trap for whoever reads this next. Renamed in the markup, the stylesheet, the
app and seven tests.

### The privacy page said things that are no longer true

It had a section on `drive.file`, what the token does, and where to withdraw
access. A privacy policy that overstates what an app reaches is still wrong,
so it now says there is no sign-in and nothing is contacted but the host —
keeping only a line telling anyone who granted the old version access where to
take it back.

### What the suite said

The one check worth naming is in `export-pdf.mjs`: *saving goes to the device,
and nowhere else* — written when Drive existed, asserting no request to Google
at all. It outlived the feature it was written against and is now what keeps
this removal honest. Its comment says so.

Two failures are pre-existing and unrelated, identical on the commit before
this one: `ink` ("full opacity when nothing is rendering") and `upgrade` ("the
score is on the screen after the update"). `qr-check` still needs numpy.

## The practice loop

The first feature in here that is not about surviving a Sunday. It is for the
other six days: the app has been a performance tool, opened once a week, and
a practice tool is opened every day.

Two chores, both done by hand today, both of which break the practice while
they are being done. Counting twenty goes at bars 33–40 is attention that was
meant to be on the passage. Worse is the tempo ramp — slowly until clean, then
a little faster — because it means stopping to change a number every forty
seconds for an hour, and every stop is where the hands forget what they had
just begun to learn.

So a plan is set once (how many bars, from what tempo to what, how many goes
per step) and nothing is touched again until it ends.

### Where it was put, and what it was kept away from

`practice.js` is new and has no DOM and no audio. It counts beats the
metronome tells it about and decides what the tempo should be. That is so the
arithmetic can be tested without a browser, and so a mistake in it cannot
reach the score, the camera or the page turning — which, after twenty-four
rounds on the camera, is the only way to add a feature to this app.

`tempo.js` gained one thing: a second callback slot, `onEachBeat`. A separate
slot from `onTempo` deliberately, because that one is taken by the panel and
this module hands out single slots rather than keeping a list — sharing it
would have meant whichever registered second silently replaced the other.
Its `pump` loop also now checks `playing` in the condition rather than only
before, since a listener is allowed to stop the clock and one does.

The panel went inside the existing tempo sheet rather than behind a fifth tab:
it is the click with a plan attached, the same audio device and the same
tempo, and a new tab would have meant touching the dock.

### Three bugs, found three different ways

**The arithmetic test found the first.** A plan that reaches its target tempo
clears `running` from inside `beat()` — and `end()` asked "is it running"
before deciding whether there was a session worth keeping. So the completed
session, the only one anybody would want, was thrown away. Keyed on
`startedAt` now.

**Reading the code found the second.** The transport's own Stop silenced the
click and left the loop running: counting nothing, because no beats were
arriving, with the panel still offering to stop it and the session never
written. One press, from the most obvious button on the panel, into a state
nothing could get out of. The guard went in `showTempo`, which every transport
change already passes through.

**A screenshot found the third, which the fix for the second caused.**
`startLoop` set the tempo before starting the click, so the new guard saw
"running, not ticking" and killed the loop in the tick it began. The panel
read `Go 1` for ever. No arithmetic test could have seen it — it is an
interaction between two callbacks and a transport — and it took one look at
the running panel.

The same screenshot showed the live readout sitting below the fold on a phone,
under a plan that is set once and scrolled past. The one line read mid-passage
was the one line you had to scroll for. It is under the big BPM number now.

### What it is for, beyond the practising

Each session is written down: which passage, how many goes, what tempo it
actually reached. A plan can be set again in ten seconds; a year of sessions
cannot be got back. That record is the only thing in this app that is worth
more the longer it is kept — and it is the honest basis for ever charging for
any of this, which features on their own are not.

### Not in this one

The loop counts and turns back to the page the passage started on. It does not
yet let you draw a bracket round bars 33–40 on the score, because positions in
this app are pinned by hand rather than known, and marking a range touches the
score surface. The engine first.

### The suite was hiding a crash

Checking that the practice loop broke nothing meant running everything and
comparing — and the comparison turned up a flaw in how the suite has been
read all along. "All green" was a grep over the output for `FAIL`, and **a
grep cannot see a test that dies before it prints one**. `update-button` has
been crashing on a navigation timeout through several runs reported here as
clean: its traceback says `TimeoutError` and never says `FAIL`.

`tools/run-all.sh` judges by exit code now. Every test already ends with
`process.exit(bad ? 1 : 0)`, and a crash exits non-zero by itself, so the
information was always there and was being thrown away by the reader.

The honest baseline, on the commit before the practice loop: **49 passed, 4
failed** — `ink`, `qr-check` (numpy), `update-button`, `upgrade`. With the
practice loop: **50 passed, the same 4 failed**. The extra pass is the new
test; nothing moved.

A suite that reports a crash as a pass is worse than no suite, because it is
believed.

## The play button on top of the chorus

A photograph from the stand: a blue disc with a play triangle, sitting in the
middle of the page, over the notes of the chorus.

It is a cue pin, and it is where it is for a good reason — it marks the place
in the score that a recording gets to, so on a dense page that place is on top
of the music. The feature is right and its position is unavoidable. What was
missing was any way to do something about it.

Two answers, because they are different wants. **Move it**: the pin belongs
near that bar, just not on it, so now it drags. **Put them away**: somebody
who does not want discs on their music does not want them on any of it, so
there is a switch, kept per device rather than per score — turning them off
once per song is the same complaint over again.

### The things a drag has to not do

Open the recording. A drag that ends on the pin fires a click as well, and a
tab opening mid-service is the feature fighting the player. The pin marks
itself as dragged and the click handler stands down once.

Scroll the score. `touch-action: none`, or the page slides out from under the
finger that is moving the pin.

Lose the position. Cues are stored as a fraction of the page, not in pixels,
so they survive the score being laid out at another size — dragging in pixels
would have thrown that away at the first rotation.

Move when it was tapped. Four pixels of slop, because a finger on a 34px disc
travels a pixel or two on its way to a tap, and a pin that slides whenever it
is played would be worse than one that is in the way.

### And hidden is not deleted

The switch hides the pins and says so in the panel. Without that line, a
player who turned them off months ago finds a score with a recording on it,
no way to play it, and nothing anywhere explaining why.

### The bug underneath

The first run of the new test could not find `window.__autopage` at all —
app.js was throwing during module evaluation, so there was no score, no
camera and no page turning. `pinsShown` was being initialised near the top of
the file from `remembered`, which is a `const` arrow four thousand lines
below: a temporal dead zone.

It was fine where `remembered` used to live. Removing Google Drive moved it,
and nothing complained, because nothing had needed it that early before. The
reading now happens in the startup sequence, where everything it needs
exists.

A reminder that the order of a 7,000-line module is load-bearing, and that a
`const` arrow is not a function declaration however much it looks like one.

51 passed, 4 failed — `ink`, `qr-check`, `update-button`, `upgrade`, the same
four as the commit before, with the same messages.

## A passage has a name, so "best so far" can mean something

The practice log was keyed on the score, and that did not make it coarse so
much as untrue. Loop an easy run at 132, then start the hard passage at 60,
and the panel went on saying **"Best so far: 132 BPM"** — a number belonging
to different music, offered as this passage's result.

A session said "four bars" and not *which* four. One text field fixes the
record and the display together, and it doubles as the selector: type a name
used before and that passage's history comes back, with no list to manage.
The names already used are offered back, so one passage is not typed three
slightly different ways and counted as three.

Sessions written before the name existed group under "Unnamed passage" —
kept, and not quietly folded into whatever is being worked on now.

### `reset()` was skipping every rule the setter enforces

Found while adding the name: `reset()` assigned the stored plan straight into
`plan`, so a plan read back from storage never went through `setPlan`. A name
came back with the spaces still round it, and a hand-edited `bars: 999` would
have been taken at its word. It goes through the setter now, like anything
typed.

### A hint hidden behind a button

`.field-hint` carries `margin-top: -6px` to tuck it against the field it
explains. After a full-width button that pulls it up under the button's own
rounded edge, and "4 bars, 60 to 100 BPM…" was half-covered by the blue of
Start. A screenshot found it; `.btn-block + .field-hint` gets normal spacing.

### This is already superseded, and that is fine

The better idea came from the stand while this was on hold: **the pin's
position on the score is the passage's identity**. A pin at bar 33 is that
passage, with no typing at all, and recordings made there stack on it — so
progress is compared in place. The app already pins things to a point on a
page and already has a "near this pin" test.

So the typing becomes optional rather than required. What survives is the
part that mattered: the log is grouped by passage instead of by score, and
the number on the panel is about the thing being practised. The grouping key
moves from a name to a pin.

51 passed, 4 failed — `ink`, `qr-check`, `update-button`, `upgrade`, as
before.

## Somewhere for a player's own recordings to go

The idea came from the stand, and it is better than the name field it
replaces: **the pin's position on the score is the identity of the passage**.
A pin at bar 33 *is* that passage. Nothing to type and nothing to get wrong,
and takes made there in November and in December hang off the same pin and
play one after the other — improvement heard in place, with the tempo of each
take already known from the practice loop.

This is the shape they arrive into. No recording yet: the shape is the part
that can lose somebody's Sunday, so it was built and tested on its own.

### A pin needs an identity that is not its position

A pin was known by where it was, which was enough while it carried only a
link. It stops being enough the moment recordings hang off it: dragging a pin
off the notes would make it a different pin, and the feature added last round
so a pin could be got out of the way would orphan everything on it.

So the position is what a pin is *for*, and an id is what it *is*. Pins made
before ids get one when they are loaded, and it is written down — an id
invented fresh on every load is no id at all.

The loader also used to require a playable address, which would have deleted
every pin that holds only the player's own playing. A pin earns its place by
carrying *something*: a link, or takes.

### The upgrade that could have cost a Sunday

Version 1 created its object store unconditionally. That is fine exactly once.
On the way to version 2 it throws `ConstraintError`, the upgrade transaction
aborts, and the database is left at version 1 — for somebody with a set
loaded, an app that cannot open its own storage, at the stand.

Proven rather than asserted: with the guard removed, the test reports

```
FAIL the database is upgraded: version 1
FAIL with both stores: scores
FAIL ... An object store with the specified name already exists.
```

The test seeds a real version 1 database with a score in it, lets the app
open it, and checks the score is still there afterwards. It keeps `app.js`
out of that first load, because a `deleteDatabase` is blocked while anything
holds a connection, so the seed would otherwise be writing into the thing it
is supposed to be creating.

### A cap, and the one thing it must not throw away

Audio is the first big thing this app will hold. Twelve takes per pin, and
**a starred take is never the one thrown away** — the first clean run-through
of a hard passage is worth more than the twenty after it.

### The suite caught a regression in itself

`offline` broke, and the app was fine: the test opened the database with
`indexedDB.open("autopage", 1)`. Naming a version means asking to *become*
it, so pinning 1 threw `VersionError` the moment the store went to 2 — and
it surfaced as **"the turn is written to storage before anything else
happens"** failing, which reads as page turns not being saved and had nothing
to do with turns.

The comment directly above that line says not to hardcode the layout because
it has already changed once. The version on the next line was the same
mistake. An observer asks for whatever is there.

52 passed, 4 failed — `ink`, `qr-check`, `update-button`, `upgrade`.

## Sending the markings instead of the paper

Save hands over a PDF with the writing drawn into it. That is right for
anybody who does not have this app — it opens anywhere, it prints, nothing
can go wrong with it — and it is **final**. The writing has become part of
the page: indistinguishable from the printed notes, impossible to erase, and
impossible to turn off to see the score clean.

Between a teacher and a pupil that is the wrong thing to send. What is wanted
is the other person's markings *on your own copy*: live ink, in a colour that
says who wrote it, that can be rubbed out — with your own bookmarks, pins,
tempo and practice history untouched.

So the strokes travel and the paper does not. They were already the right
shape for it: points in page fractions, no pixels. Two markings across two
pages of the test fixture came to **253 bytes**.

### The file says which score it is for

A score is identified here by the hash of its bytes, so the same piece from
three sources is one entry. That is right, and it means markings only land
correctly on the very same file — so the id travels with them, and the name
does too, because the app has to be able to say

> Those markings are for Hark the Herald.pdf, not this score.

"Nothing happened" is the worst possible answer, and the usual cause is
simply having the wrong score open. Every other way of being wrong — not
JSON, not markings, empty, made by a newer version — gets its own sentence.

The shape is what a server would need to route this later, so the same object
can be posted instead of saved without changing anything.

### Theirs is added to yours, and comes off in one piece

Imported strokes carry who wrote them. That is what lets the two hands be
told apart on the page, and what lets a set of markings be taken off again in
one go — without it, accepting a teacher's corrections would be a decision
undoable only stroke by stroke with an eraser, and only until the next
reload.

### `pushInkHistory` was recording one page

The comment said one undo would take the whole import back off. It would not.
`pushInkHistory` recorded the page on screen and nothing else — which is
exactly right for every stroke ever drawn by hand, because you cannot write
on two pages at once, and wrong for an import that lands on four. One undo
took one page back and left the rest, with nothing on screen saying so.

The test found it by the leftovers: two markings sent, three removed. An
action is now one entry however many pages it touches, and the test checks
the pages nobody was looking at.

53 passed, 4 failed — `ink`, `qr-check`, `update-button`, `upgrade`.

## Who it is from, and who it is for

The markings file had a `from` and nothing ever filled it, so everything
arrived as "their markings". The app had never asked whose hand it was.
Asked once now, in Setup, rather than on every send.

And a list of people, kept on this device and sent nowhere, so an address
does not have to be found again every time.

### What the panel admits

> Tapping a name copies their address and opens the share sheet — the app
> cannot send mail itself.

A browser cannot send mail, and this app has no server. The honest shapes
were: a list plus the system share sheet, with the address on the clipboard
and one paste left to do; or a link in a `mailto:` body, which works until
the markings are more than a page's worth and the body length gives out; or
a server, which is the same infrastructure as sync and backup and is a
decision about the product rather than about this feature.

The first, then — with the limit written on the panel. A button that looks
like it sends and does not is worse than one that says what it leaves to you.

The address is copied **before** the sheet opens, not after: the sheet takes
the tap with it, and a clipboard write afterwards would be racing a dialog
for the one gesture the browser allows. If the clipboard refuses, the
address is spelled out so it can be typed.

### Two things the screenshots fixed

The people chips were under **Receive**, where they read as something to do
with receiving. They send, so they belong under Send.

And adding a name that was already there moved it to the end of the list.
The second entry is a corrected address, not a second person, and nobody
fixing a typo asked for their teacher to move to the bottom. Replaced where
they stand.

54 passed, 3 failed — `ink`, `qr-check`, `upgrade`. `update-button` passed
this run after several where it crashed on a navigation timeout; nothing was
done to it, so it is timing-dependent rather than fixed, and worth a look.

## "Why do I press download to save?"

From the stand, and it is the best bug report in this file, because the
answer is that **nothing there was saving**.

The writing goes to storage as it is drawn. There is nothing to press. But
the pen bar had a button marked `save`, so of course you press it — and what
it does is build a PDF copy to give away, which the browser then hands to the
device, which on a machine with no share sheet is a download. Every step is
reasonable and the whole is nonsense.

Worse, counting them up: **`save` meant three unrelated things** on the same
screens, and none of them was "keep my work".

| was | does | now |
|---|---|---|
| `save` (pen bar) | makes a PDF copy to give away | `PDF` |
| `Save for offline (13 MB)` | fetches the model | `Keep offline (13 MB)` |
| `Save` (link card) | pins a moment of a recording | `Pin` |

The last one really did save something, which is exactly why it had to go
too: after a screen where "save" meant export and "save" meant fetch 13MB,
the word had stopped carrying any meaning at all.

### Who the copy is for is the only question

The Markings block now answers it in one line and then offers two things,
told apart by the person at the other end rather than by file format:

```
Your writing is saved as you go. These make a copy for someone else.
  [ Anyone — PDF ]                  printed into the page, opens anywhere
  [ Someone with Volti — markings ] ink on their copy, they can rub it out
```

### Said once, where the doubt happens

Picking the pen up for the first time says *"Your writing is saved as you go
— there is nothing to press."* Once. An app that explains itself every time
is worse than one that explained itself badly the first time.

### And one way to tell somebody about it

"Share link" in the install hint and "Card to share" in Setup were the same
wish in different words in different places. One button now; the card is
what a browser with no share sheet gets, rather than a separate idea to go
and find.

### The rule is a test now

> no button starts with "save"

Written as an assertion, because this is a thing that creeps back. Naming is
not decoration here: the one-word label is the entire explanation most
players will ever read.

54 passed, 3 failed — `ink`, `qr-check`, `upgrade`.

## A name is the button, and "Receive" was never a thing

Two reports, one after the other, and the second is the sharper of the two:

> 아직도 receive marking 이런건 뭔지 도무지 이해가 안됨

It is not understandable, and renaming it would not have helped, because
**receiving is not something this app does**. Somebody sends you a file. It
arrives in whatever they sent it with. You open it. Being handed a file and
being asked what kind of file it is are two different things, and only one of
them is the player's job.

So the concept is gone, not relabelled. `Open` takes either — a PDF is a
score, a markings file lands on the score already open — and the app works
out which. The result is said over everything, because Open is pressed from
anywhere and the Markings panel may never have been in front of them:

> 1 marking from 김선생님 added. Undo takes them back off.

### And sending is one tap, with a person's name on it

> 필기되어 있는 상태에서 등록된 선생님한테 보내는버튼만 누르면 되게

The names were pills under a button that did the same job, so they read as
decoration on it rather than as the thing to press. They are the thing to
press. Write, tap 김선생님, done — no file format to choose first, which is
not a decision to put in front of somebody at a music stand.

The general send button now shows only until there is somebody to send to:
before that the feature would be invisible, after it it is a second way to do
what the names already do.

### What this is for, which is worth writing down

The goal behind all of it, in the player's words: a teacher and a pupil
looking at one file, and the convenience of that being the reason neither
leaves.

Being honest about where this gets: **exchanging files is not looking at one
file.** Two copies that drift. One shared thing between two devices is a
server, and this is a stepping stone to it rather than the destination.

And sharing alone is not lock-in. Markings can be redrawn; any PDF app can
pass a marked-up page over a messaging app. What cannot be redrawn is what
accumulates — a year of lesson markings across forty pieces, and the pupil's
practice history coming back the other way. A teacher who can open a lesson
already knowing *you practised bars 33–40 nine times and got to 68 BPM* has
something no sheet-music app offers, and that is both the lock-in and the
honest basis for charging.

Which also says who to build for: the teacher brings twenty pupils, the
pupils use what the teacher uses. Everything built so far is one player's
screen.

The right next step is therefore not more of this, but finding out whether
the loop is real: give the file exchange to one teacher and a few pupils for
a few weeks. If they never bother, a server would not have saved it. If they
do it constantly and complain about the friction, the size of that complaint
is the size of the thing worth building.

54 passed, 3 failed — `ink`, `qr-check`, `upgrade`.

## Send was opening a Save dialog, and sometimes saving nothing

> send my marking 하면 저장하는 화면이 나와

Quite right, and worse than it looked: nothing was being sent.

`handOver` tried `showSaveFilePicker` first. That is the right order for a
marked PDF, which is usually wanted in a folder. It is the wrong order for a
set of markings, which is wanted **by a person** — and a save picker cannot
reach one. So tapping a teacher's name offered to put a file somewhere on
your own disk and called it sending.

It takes a `prefer` now. Markings go for the sheet; the PDF keeps the
picker.

### And with no sheet, no file at all

`handOver` returns `"downloaded"` as an *instruction to the caller* —
`saveMarked` reads it and calls `downloadTo`. `sendMarks` never did. On any
browser without a share sheet, tapping a name reported that the markings had
been saved and produced nothing whatever.

Three assertions, all three failing on the shipped build:

```
FAIL no Save dialog: the picker was asked 1 times
FAIL the share sheet gets the markings: undefined
FAIL with no sheet the file still lands: null
```

### What a browser cannot do, said plainly

It cannot attach a file to a `mailto:`. So when there is no sheet the file
is downloaded and the toast offers **Email 김선생님**, which opens the mail
app with everything a `mailto:` *can* carry already filled in — who it is
to, what it is, which file to attach, and where to open it:

```
Markings for "King Of Kings.pdf" from Jayden.

Attach the file: King Of Kings markings.json

Open it in Volti: https://iminjesus.github.io/
```

One step left to do by hand, and it is named rather than left to be guessed
at. The sheet route on a phone has no such step: the file is attached by the
operating system and the address is on the clipboard.

The shared file also carries a line for whoever opens it — *"Markings for X
from Y. Open it in Volti."* — because a `.json` arriving in a chat is
otherwise an unexplained attachment.

54 passed, 3 failed — `ink`, `qr-check`, `upgrade`.

## Mending the escape hatch, before handing this to anybody

Two tests have been red for a while, and they are the two that guard the
update path — which is the mechanism by which any *other* mistake gets
fixed. A bad release with a broken update path is a bad release that cannot
be taken back. So they come first, before distributing to anyone.

### The press could take forty-six seconds

`update-button` was not flaky. The handler's waits were independent, and
each is defensible alone: fifteen seconds for the check, eight for a worker
to appear, twenty for it to install, three for it to take over. Added up,
**forty-six seconds** of a button reading "Updating…", which nobody waits
through — and the timer that re-enables the button fires at twenty-five, so
in the worst case it declared itself ready while the reload was still on its
way.

One budget of twenty seconds now, shared: each step gets what is left of it.
The reload happens whether or not the new worker arrived in time, because
the page comes back either way and can be asked again.

The test measures instead of waiting. A timeout crash reads as "the update
button is broken" when the truth was "the update button is slow", and those
want opposite fixes:

```
ok   the press reloads within the budget it promises: 4.6s
```

### The other one was asserting against a feature

`upgrade` measured `#scoreCanvas` and required it to fit the screen. The
window is fitted to the **ink**, not the paper, so the paper is deliberately
larger than the window and `#pageClip` hides the overhang. Measured on a
plain load, nothing to do with upgrading: the canvas hangs 59px below an
iPad in portrait and 104px in landscape, and the clip fits in both.

I read that measurement as a serious layout bug on the player's main device
and said so before checking which box the player actually sees. It was the
test that was wrong, and it had been wrong since the margin trim landed.

It measures the clip now, with the checks that make it mean something: on
screen, not collapsed, and with paper behind it at least as large as the
hole — a stale stylesheet after an update being the real way this breaks.

55 passed, 2 failed — `ink`, and `qr-check` which wants numpy.

## The score sat dimmed after it was readable

`busy` fades the score to 40% while there is nothing to look at yet, which
is right. `adoptSet` held it until the whole function returned — and that
includes drawing thumbnails for the other songs in the set and redrawing the
recent list, work which happens *behind* a score that is already on the
screen.

So the music was finished, readable, and faded. Opening two songs at once:

| | from readable to full opacity |
|---|---|
| before | 955ms |
| after | 389ms |

A Sunday is six songs, and the thumbnails are per song, so the gap it was
holding open grows with the set.

`busy` means "there is nothing to look at yet", not "the app is still doing
chores". It ends when the page is drawn; the chores carry on behind it.

### The test was sampling, which is why it only ever said "dim"

It read the opacity at one instant and required 1. So it failed whenever
that instant landed inside the fade, and the failure — *"and at full opacity
when nothing is rendering"* — reported that the score was dim without
reporting the thing that was actually wrong, which was **for how long**.

It waits, with a bound, and prints the time:

```
ok   the score comes up to full opacity (28ms after it was readable)
```

Third time in two days that the fix was to measure instead of to sample or
to crash: `update-button` timed out where it should have timed the press,
`upgrade` asserted a box was on screen that is meant to hang off it, and
this one caught the fade in the act and called it a state.

56 passed, 1 failed — `qr-check`, which wants numpy and is the container's
problem rather than the app's.

## What a stranger sees

Before handing this to friends, the first screen was looked at the way
somebody meeting it would, which had not been done.

**It never said which gesture.** "Turn pages with a gesture. No pedal." —
nod? wink? wave? The one real unknown on the screen, and a line removes it.
It names the gesture actually chosen, so somebody who switched to winking is
not told to tilt.

**Calibrate stood beside Open PDF at the same size**, which makes it read as
required setup — so it is what a stranger presses, with no score open and
nothing to calibrate against. It is a quiet link underneath now.

**And "Not calibrated yet — optional" was shown to somebody who had just
arrived.** An unfinished state, reported before they could know what it was
about. It is worth saying to a player who *has* calibrated, because it
answers "do I have to do this every time?"; it is worth nothing to a
stranger, so they do not get it.

The screen is one button and three quiet links now.

### The refused-camera path needed nothing

Also looked at, because some friends will land there — by blocking the
prompt, ignoring it, or having no camera:

> No camera — Requested device not found. Tap the sides of the score to turn
> pages. [Allow camera]

The score opens, the app says how to use it anyway, and offers the way back.
Nothing to do.

## A film, and footage for it

`docs/promo.md` is a sixty-second script. `tools/promo.mjs` records the
screen half of it — 29 seconds: the first screen, a score, three pages
turning with nothing visible causing them, the practice loop climbing 60 to
84, a teacher's markings landing beside the player's own.

Recorded by a script on purpose. The panel moves every few days, and footage
re-recorded by hand after each change is footage that quietly goes out of
date and starts advertising a version nobody has.

The turns in it come from a keypress, which leaves nothing on screen — no
ripple, no cursor, no control lighting up. The real turn needs a face and the
film supplies one; these frames are what is cut *under* that shot.

What the film must not claim is "never touch your tablet again". The camera
is asked for, can be refused, and on a bad day is lost and found again. The
honest claim is narrower and still worth sixty seconds: **both hands stay on
the instrument.**

56 passed, 1 failed — `qr-check`, which wants numpy.

## An email that told its reader to attach something

From a real inbox, the day after it shipped:

```
Markings for "King of Kings_Lead in D.pdf" from jayden.

Attach the file: King of Kings_Lead in D markings.json

Open it in Volti: https://iminjesus.github.io/autopage-app/
```

No attachment.

"Attach the file" was an instruction for the **sender**, written into a
message only the **recipient** ever reads. It never reached anybody who
could act on it, so nothing was attached — and what arrived at the other end
was a request to attach something, attached to nothing.

The body is written for its reader now. The sender is told in the app, by
the toast the mailto button sits on: *it is in your downloads: attach it
before you send.*

The text also moved out into `marksMail()` so a test can read the words that
are actually sent. The first version of that test assembled the message
itself and asserted about its own string — a check about what the test
remembered rather than about the app, which is the seventh time that shape
has appeared in here.

### And the link is not "open in Volti"

> Open it in Volti: https://iminjesus.github.io/autopage-app/

That is the app's address. Tapping it opens Volti **empty**. In an inbox it
reads exactly like "open the markings", which it is not — so the message now
says what to actually do: *open Volti, press Open, and choose that file.*

### What does make Volti appear on an attachment

`file_handlers` in the manifest, plus a launch queue consumer that does
something when the launch arrives. One without the other is a menu entry
that opens an empty app, which is how somebody decides the file is broken.

Installed to the home screen, on Chromium and Android. Safari has no launch
queue, so on an iPad the file is opened the way it always was. Nothing is
lost there and nothing depends on it.

`share_target` — Volti appearing in the share sheet — was declared in the
same pass and then taken back out. It needs the worker to handle a POST, and
that is not built. **A feature claimed in a manifest and not implemented is
worse than one that is absent**: the share sheet would offer it and the
share would go nowhere. There is a test that the manifest claims nothing
that has not been built.

59 passed, 1 failed — `qr-check`, which wants numpy.

## The share sheet was refusing the file

> 첨부는 붙지도 않고 send someone 누르면 왜 파일 다운로드가 나오는거야

Because the sheet never opened. Tapping a name tries to share and falls back
to saving when it cannot — and it could not, every time, so the player got a
download and no way to send it.

**Web Share takes an allowlist of file types, and `application/json` is not
on it.** `canShare` answers false, the sheet is never offered, and the
fallback runs. The markings go as `.txt` now: identical contents, a label
that travels. A second gift comes with it — mail providers are suspicious of
unusual attachments and will strip a `.json`.

### Said rather than guessed

This could not be reproduced here: headless Linux Chromium has no Web Share
API at all, so the cause above is a reasoned guess and not a measurement.
Guesses have cost whole rounds of this before, so the app says it out loud
now, in the start log where Copy diagnostics will carry it:

```
markings downloaded (no sheet) — share:function canShare:function txt:false
```

Refused, cancelled, or never there; and whether plain text is refused too.
One line, from the device it actually happens on.

### The test was saying yes to everything

Its fake `canShare` returned true for any file. So the suite was green while
the phone it stood in for refused the file and opened a download — a stub
agreeable enough to hide the bug it existed to catch.

It answers by type now, the way a browser does. Put `application/json` back
and two checks fail; verified before shipping.

59 passed, 1 failed — `qr-check`, which wants numpy.

## Ask the phone, and stop claiming to send mail

Two things from the stand, and the second one is about damage I did.

### The address cannot be filled in, and the panel should say so

Tapping a teacher's name does not send them anything. A browser cannot put a
recipient on an email that has a file attached: the share sheet attaches the
file and leaves the To box empty, `mailto:` fills the To box and cannot
attach. One of the two is always by hand.

"Send my markings to [김선생님]" reads as though it goes to them. It is said
plainly under the names now — *opens the share sheet with their address
copied; the app cannot address an email itself.* A label that overpromises is
how somebody sends an empty message and does not find out for a day, which
is exactly what happened.

### Fixing the sending may have broken the receiving

`.json` was refused by the share sheet, so the markings now travel as
`.txt` — and `.txt` is a type every app claims and that Gmail is happy to
unfold as a preview rather than hand to anything. Which means "Open in
Volti" is *less* likely to appear than before. Fixing one end at the expense
of the other, without noticing.

The honest position is that nobody here knows which types this phone will
share: headless Linux Chromium has no Web Share API at all, so every answer
from this machine is a guess, and guesses have cost whole rounds already.

So the device is asked, in the panel, where Copy diagnostics will carry it:

```
share: txt✓ json✗ csv✓ pdf✓ bin✗ volti✓
```

The last of those is the interesting one — a `.volti` extension carrying
`text/plain`. If a phone will share it, that is both shareable and
distinctive enough that no mail client will swallow it as a text preview,
which is the combination the exchange actually needs. One reading settles
it; another round of reasoning from here would not.

59 passed, 1 failed — `qr-check`, which wants numpy.

## 2026-12-08 — the address, the attachment, and which one has to go

Two readings came back from the phone, and between them they closed the
question the last round left open.

### The share sheet was never the problem

```
share: txt✓ json✓ csv✓ pdf✓ bin✓ volti✓
```

Everything ✓, `json` included — so "the sheet refuses `application/json`"
was wrong, and that was not why tapping a name opened a download. The same
log also carried `markings shared`, so the sheet does open now. Why it did
not before is unknown and stays unknown: the build that failed had no line
recording a reason, and inventing one would be the fourth guess in a row.
What changed is that the next failure will say which it was.

A phone that answers ✓ to `application/octet-stream` is not a strict phone,
so these readings say little about anybody else's device. They were enough
for the one question asked.

### Tapping the attachment does not offer Volti, and no extension fixes that

Measured: the markings were mailed, the attachment was tapped, and the app
list did not contain Volti. The cause is not the extension — the File
Handling API (`file_handlers` + `launchQueue`) has never shipped on Android,
and Safari has no launch queue at all. It is desktop Chromium only.

So `.txt` → `.volti` would have been another round spent on a mechanism that
cannot work on the device it was for. The manifest comment claiming "Chromium
and Android" was simply wrong, and had been wrong since it was written; it is
now the measurement instead.

Android's route runs the other way — not *open with*, but *share to*. A
`share_target` POST, answered by the service worker itself, parked in a
cache, collected by the page. No server, which is the standing constraint.

### The thing actually complained about: typing the address every time

> 이메일을 저장해놨는데 선생님을 클릭했을때 다시 메일주소를 써야되는게 너무 귀찮아

Right, and it was not a bug. A browser carries a file or it addresses a
mail, never both: the share sheet has no recipient field, `mailto:` cannot
attach. The address was going to the clipboard to be pasted in by hand, every
single time, and the registered address bought nothing.

So stop sending a file. A lesson's worth of markings — 17kB of JSON, 40
strokes over four pages — gzips and base64s down to **1643 characters**,
which fits in a URL, which fits in the body of a mail that already knows who
it is for. One tap, nothing to attach, nothing to type.

Three things fall out of it:

- The recipient taps a **link**, which is the one thing an Android phone will
  reliably open in an installed web app.
- Everything after `#` is never sent to any server, so a pupil's lesson
  reaches their teacher without passing through GitHub.
- Past `LINK_LIMIT` (6000 characters of mail) the file route is still there,
  because markings that arrive *partly* there are worse than markings that
  arrive as an attachment.

### A link tapped while the app is already open did nothing

Found by the test, not by reasoning. A URL differing from the current one
only after the `#` is a same-document navigation: nothing reloads, no script
runs again, the startup chain never fires. The first set of markings somebody
sent you would land and the second would do nothing at all — reported as "it
worked once", and unfixable from the sender's end. A `hashchange` listener.

The same mistake was in the test itself, which navigated straight to the link
from the app and watched nothing happen. It was right to.

### The suite has never once run the service worker

Worth writing down because it was believed otherwise. In this container a
worker installs, `caches.open` and `cache.put` answer in a millisecond, and
**every `fetch` from inside the worker hangs** — with and without
`--no-sandbox`, with and without a proxy, on this branch and on the commit
before it. So `install` never completes and there is no active worker, which
is true of every run of this suite that has ever been called green.

It works on the phone; the 13MB model sitting in a cache through a Sunday is
the proof. But `shared-in.mjs` cannot drive the POST half, and it says so in
its own output rather than quietly passing:

```
note  the service worker's own POST handling is not exercised here —
note  worker fetch hangs in this container. See the header.
```

What it checks instead is the seam: that the manifest asks for the share
under the exact field name and address sw.js reads — two files with no
running code to notice when they drift — and that the app collects what it
finds parked. Green means neither end has moved, not that the share works.

## 2026-12-08b — the number I reported was not true

> 그런데 링크가 저렇게 길게 밖에 안돼? 그냥짧게 써줘

The round before this one shipped markings inside a link and reported that a
lesson's worth came to **1,643 characters**. That number was measured on a
test fixture whose coordinates ran in a regular pattern, and gzip ate the
pattern rather than the data. Real handwriting does not do that:

```
strokes  points     JSON     link    fits in a 6000-character mail?
     40    1200    47943    28911    no — five times over
    160    4800   190575   112687    no
```

So the link route would almost never have fired, every send would have fallen
back to a file, and the address would have gone back to being typed by hand —
which was the entire complaint the round was answering. The feature was
shipped broken on the strength of a measurement I took from the wrong thing
and then quoted as though it were about ink.

The lesson is not "measure", which was already written down here several
times. It is narrower: **a fixture is not a measurement.** Synthetic data
chosen to be easy to write is usually also easy to compress, easy to parse
and easy to get right, and a number taken from it describes the fixture.

### Where the characters were going

`inkPoint` divides a pointer event by a bounding box, so a point is stored as
`0.4523809523809524` — eighteen characters, of which the last fourteen
describe a distance smaller than an atom on any screen ever made. Thirty-
seven bytes a point, before any of it is a stroke.

`marks-wire.js` quantises a page into 4096 steps — about a quarter of a pixel
on a tablet — and stores each point as its difference from the one before.
Differences that small fit in one byte. **2.33 bytes a point.**

```
strokes  points    JSON   packed    link   fits?
     40    1200   47943     2792    2711   yes
     80    2400   95139     5355    5202   yes
    160    4800  190575    10477   10152   no — falls back to a file
```

A typical lesson goes by link now. A score covered edge to edge still goes as
a file, and that is the right way round: markings that arrive *partly* there
are worse than markings that arrive as an attachment.

Three details that would each have lost somebody's handwriting quietly, and
are each a test:

- Deltas are zigzag-coded. Read as unsigned, a stroke drawn right to left
  flies off the page — and about half of all handwriting has a leftward
  segment in it.
- Coordinates are not clamped to the page. A line dragged past the margin has
  coordinates outside 0..1 because `inkPoint` does not clamp, and clamping
  them here would drag the end of the line back onto the paper.
- A truncated link must throw. The likeliest real failure is a mail client
  wrapping a long URL across two lines; all 149 possible truncations are
  tried, and none of them returns a partial lesson as though it were whole.

The encoder has no DOM in it and is tested in plain node — 33 checks, no
browser — because an encoder is exactly the kind of code that is wrong in one
corner, and the corner is a teacher's handwriting.

### Short *text* over a long link is not possible here

> 그냥보기가 안좋자나 쓰는거라도 짧게 써도 그 링크로 들어가게만하면 되자나

Fair, and no. A short label over a long address is `<a href="…">Open
markings</a>`, which needs an HTML message, and `mailto:` carries plain text
only (RFC 6068). There is no field for it and no mail app will invent one.

A genuinely short address — `volti.app/a7f3` — needs something to hold the
bytes and hand back an id, which is a server. A URL shortener is not a way
around that: shortening means handing the whole address, markings included,
to a third party, so a pupil's lesson would pass through a company that has
no reason to be in it and may not exist next year.

What is left is layout. The letter now reads top to bottom — what it is, what
will happen to it — and the address sits last, alone, with nothing after it.

## 2026-12-08c — the link is short enough and still looks terrible

A screenshot of the compose window: forty lines of base64, filling the
screen, with the sentence about what it is scrolled off the top.

Two things in it. The body still had text *after* the link, which only the
previous build produces — so that mail was written before the update landed,
and what it shows is the 28,911-character version. And it does not matter,
because the packed one is 2,711 characters and that is still ten lines of
gibberish in somebody's inbox.

### Why there is no short link to be had

The markings are about two kilobytes of actual information. No encoding puts
two kilobytes into twenty characters; that is not an implementation
shortcoming to work harder at, it is the size of the thing. `volti.app/a7f3`
requires something to hold the bytes and hand back the number, which is a
server. A URL shortener does not avoid that — shortening means handing the
whole address, markings and all, to a company with no reason to be in a
piano lesson and no obligation to still exist next year.

Nor can the address hide behind a short label. That is `<a href="…">Open
markings</a>`, which needs an HTML message, and `mailto:` carries plain text
only. There is no field for it and no mail app will invent one.

### What was actually missing

The share sheet. Tapping a name sends an email because an email can be
addressed; the share sheet cannot be addressed, but it does not need to be —
Android puts recent conversations along the top of it, so a chat with the
person is one tap, with no address to type and no link in the message at all.

And it had been made unreachable. `marksRow` was hidden as soon as anybody
was registered, on the reasoning that the names already did that job. They
do not do that job: they do the *email* job, with its long line of
characters, and once you had added your teacher there was no way left to
send them a file. Written here because the reasoning sounded right at the
time — a second button for a thing the names already do — and the thing the
names already do was not the same thing.

So both, with the cost of each said where the tap is:

- a name — addressed, and a long line in the body;
- *Send as a file* — nothing to read, and you pick the person in the sheet.

### The thing to be careful of next

Two routes is a worse panel than one route. It is justified here only
because neither route can do what the other does, and the difference is one
a player can feel. If a short link ever becomes possible — which means a
server, which means a decision about where a pupil's lesson is allowed to
sit — the file route should go back to being the quiet fallback it was.

## 2026-12-08d — a server, and the smallest one that answers the question

Decided: Cloudflare, thirty days, short voice memos after this. The account
question answered itself — there is already one, used for other things.

### What it is

Eighty lines in `worker/`. `POST /m` takes bytes and gives back a ten-
character id; `GET /m/{id}` gives them back for thirty days. No accounts, no
database, no sessions, no record of who. That is the whole server.

```
link   2,711 characters  ->     69
mail   ~3,050            ->    411
```

One line in an email, which is what was asked for three rounds ago and was
not possible without this.

### The part that made it acceptable

The bytes are locked on the phone with a key the phone invents, and the key
travels in the fragment of the link — after the `#`, which no server ever
receives. The host keeps a few kilobytes of noise belonging to nobody it can
name.

This is not a claim, it is a check. `short-link.mjs` runs a stub host and
then searches **what the host actually received** for the score's name, for
the name of whoever wrote the markings, for the key, and for anything at all
from after a `#`. An encryption step that quietly does nothing would pass a
test that only asserted the round trip works; this one would not.

### Nothing may depend on it

`SHARE_HOST` empty, no signal, or a host answering 503 — all three produce
the old self-contained link, and the test drives all three and then opens
the fallback link to prove it still lands. A server added to an app that has
to survive a Sunday is only safe as an improvement on something that already
works without it.

### The privacy page went first, because it said it would

It read: *if this ever changes — in particular if the app gains a server —
this page will say so and the date above will change before the change
ships.* So:

- **"It has no server of its own"** is gone. It was true and is not.
- A section on what travels, what is locked, thirty days, and the two ways
  to send nothing at all.
- **Children**, rewritten. "The app collects nothing from anybody, of any
  age, so there is nothing held about a child either" cannot be said now.
  What can: nobody is asked for a name, an age or an account; the one thing
  that leaves a device is locked pen strokes attached to no name; and a
  parent who wants nothing uploaded can use *Send as a file*.

A promise about a privacy page is worth exactly as much as what happens the
first time it costs something.

### Two tests that were measuring nothing

Both found by accident, which is the only way this kind is ever found.

`getElementById("progress")` — there is no such element. Messages go to
`#toast`. So every check of the shape "and nobody was told it failed" was
asserting about an empty string and could not have failed. Two tests.

And `short-link` passed alone and failed in the suite. The successful round
trip merges markings, merging saves them, and the last section's expected
count depended on whether that save had landed yet. A test timing itself
rather than measuring anything. It now empties storage explicitly and has
run green twice in a row.

### Noted while counting what the app has become

> 하다보니 완전히 레슨용이 돼버렸어 ㅎㅎ … 기능이 많아졌어

Twenty-seven buttons and seven switches, in five groups: playing,
transposing, practising, lessons, housekeeping. Three findings worth
keeping:

- The weight is not the features. 80% of the 2.8 MB shell is pdf.js and
  pdf-lib; `app.js` is 12%. And 59 of 68 controls start hidden, so a music
  stand still shows a score and nothing else.
- **The `takes` store is dead.** Storage, a per-pin cap and a pruning pass,
  and nothing in the app calls `addTake` — only tests do. Short voice memos
  fill it; deciding against them means deleting it.
- Once the short link is proven on a phone, **three ways to hand markings
  over collapse to two.** `Send as a file` exists because the link was ugly;
  at 69 characters it is not. It should move behind the others as the
  no-network fallback, not disappear — that is the Sunday rule again.

### The same day: R2 refused, and was the wrong choice anyway

`wrangler r2 bucket create` answered *"Please enable R2 through the
Cloudflare Dashboard"* — a switch to flip and a payment method behind it,
inside the free tier.

Worth recording because the obstacle improved the design. Two kilobytes is
not object-storage-shaped. KV expires an entry by itself, so the thirty days
stopped being a lifecycle rule somebody has to remember to configure and
became `expirationTtl` — and the promise on the privacy page is now kept by
the thing that actually holds the bytes. The hand-written expiry check and
its belt-and-braces comment went with the bucket they were written for.

R2 is the right answer again the day a voice memo is minutes rather than
seconds, because its egress is free. Written down in both places so nobody
rediscovers it.

### And a rule that had to come with the address

With a real host compiled into `SHARE_HOST`, the suite would have written
real entries into the real namespace on every run — dozens a time, each
sitting there for thirty days — and so would an afternoon's work on a
laptop. `shareHost()` returns nothing when the page is served from
localhost. The deployed address belongs to the deployed app.

It is a test of its own, taken before the test sets its own override, since
an override is how that test reaches its stub.

The worker itself is still unexercised: this container cannot reach
Cloudflare at all, so the client half is proved against a stub and the rest
waits for a phone.

## 2026-12-08e — the release that did nothing, and why

A phone screenshot: the email still carried a thousand characters of
base64, on the build whose whole point was that it would not.

The app was right. `main` had `SHARE_HOST = ""`, and an unconfigured host
means the self-contained link — the same path a dead worker or a phone with
no signal takes, and the one thing that makes a server safe to add at all.
It did exactly what it was built to do.

The mistake was mine and it was procedural. I opened a pull request and
then kept pushing to the branch — the KV switch, the namespace id, the
address itself — while telling the user to merge. They merged the snapshot
that existed when they looked, which predated all three. Three commits
stayed on the branch and the release shipped with the feature switched off.

**A pull request is a thing somebody acts on, not a workspace.** Once it is
open and the person has been asked to merge it, more commits on that branch
are a race against them.

### And it would have gone out twice

Both `main` and the branch said `2026-12-08d` / `autopage-v145`. Merging
the three missing commits would have changed the files on the server and
reached no device at all, because the worker only installs a new shell when
`sw.js` itself changes. `tools/release.mjs` exists for exactly this and
caught it:

```
the cache name moves  (autopage-v145 -> autopage-v146)
and so does the build (2026-12-08d -> 2026-12-08e the link is live)
```

Worth noticing that the second mistake was invisible from the first. The
feature was off, and the fix for the feature being off would itself have
been undeliverable.

## 2026-12-09a — a note on the spot

> 메모를 추가할수 있도록 해줘 추가할때 type도 가능하고 손이나 펜으로 쓸수 있게도
> … 역시 위치기반

Typed or written, pinned to a place on the page, because in a lesson both
happen: "left hand too heavy" is a sentence and a fingering is a shape, and
asking somebody to turn one into the other is asking them not to bother.

The card leads with the note now and the YouTube address is one line down.
That is the right way round for a music stand — the thing worth pinning to
a bar is usually something a teacher just said — and it is the second time
this session that demoting a feature has been the whole fix.

The writing is kept as strokes, not as a picture: points as fractions of
the pad, exactly as the markings on the score are fractions of the page, so
a note written on a phone is the same shape on an iPad. It is also a
hundredth of the size, which matters because all of it lives in
localStorage beside the pins.

### What would have gone silently

Pins are filtered on load by what they carry:

```js
.filter((c) => ... (playable(c.url) || (c.takes ?? 0) > 0))
```

A pin holding nothing but a note satisfies neither. Reverting the one-line
fix and running the test says it plainly:

```
FAIL  both notes survive the score being opened again: 0 of 2
FAIL  and the written one point for point: 0 of 32
```

Every note written would have been there until the score was next opened
and then gone, with no error and nothing to see. Which is why that test
reloads the page instead of trusting what is in memory — a note that is in
`cues` is not a note that will come back.

### Four tests that were measuring the clock

Three turned up while this was built and one the day before, and they are
one fault wearing four hats: **waiting for a proxy instead of for the
thing.**

- `getElementById("progress")` — no such element. Messages go to `#toast`,
  so every "and nobody was told it failed" asserted about an empty string.
- `short-link` reloaded before the 500 ms ink save had landed, so its count
  depended on whether the write won a race.
- `marks-link` waited for `ready !== undefined`, which is about the
  *camera*, and then looked for markings. It passed only because the
  restore was usually quick; a few milliseconds of extra startup in this
  round turned it red. It had also been reloading inside the same 500 ms
  window.
- `upgrade` pressed ArrowRight and slept 700 ms. Under a loaded machine the
  turn takes longer, and the check read the page it started on — "2 -> 2"
  in a suite that passes the same test alone.

None of these can fail for the reason they claim, and all four can fail for
a reason that has nothing to do with the app. **A test that waits on a
clock is a test that will one day be red on a busy afternoon and nobody
will know whether it means anything.** Each now waits for the state it is
actually about, bounded, so a thing that never happens still fails.

### And two suites must not run at once

Half an hour of red in this round was mine: a second `run-all.sh` started
while the first was going, and they fought over port 8123 and 8133.
`film`, `panel-reach`, `phone-fit`, `quiet-screen`, `recent-scores`,
`tempo`, `export-pdf`, `key-change`, `margin` and `upgrade` all went red
together, which is not a shape any real regression has. `EADDRINUSE` said
so in the output and I read past it twice.

### The cache name that did not move

Staging caught it before the gate did: `sw.js` was not in the list of
changed files. The bump to `autopage-v146` had been written when `main` was
still on v145 — and by the time this branch was finished, v146 was what
`main` already carried, because the release before it had taken that name.

```
FAIL the cache name moves with the shell (autopage-v146 -> autopage-v146)
```

The files would have gone to the server and no device would ever have
fetched them, because a worker only installs a new shell when `sw.js`
itself changes. Twice in two days. The lesson is not "remember to bump" —
`tools/release.mjs` exists precisely because nobody remembers — it is that
the gate has to be run **after** the last fetch of `main`, not when the
branch was started.
## 2026-12-08f — which of the three is in hand

> 현재 형광펜인지 그냥 펜인지 지우개가 선택됐는지 구분이 안됨

The chosen tool was marked with a 16% white tint on a near-black bar. The
logic was all there — the class, `aria-pressed`, the colour row swapping —
and none of it was visible. The same mistake the colour swatches once had,
written down a few pages up as *a faint ring was all you could see of it,
which read as an empty circle rather than as a colour*. Made twice, in the
same toolbar, by me.

The eraser is the worst of the three and the reason the report came. The
pen and the highlighter at least swap the row of colours underneath, so
something moves. Choosing the eraser deliberately changes nothing else —
the row stays as it was so that putting the eraser down does not also
change what the pen is — which leaves the button as the only thing that can
say so. A 16% tint was the only thing saying it.

Now a filled white pill with the icon flipped dark, which the icons do for
free because they are drawn in `currentColor`.

### Checked as contrast, not as a colour

The test reads the computed backgrounds and asserts the chosen one differs
from the other two by more than half the range. A colour is a thing a later
redesign is allowed to change; *you can see which one is selected* is not.
Reverting the one line put it back to `gap 0.16` and turned all three red,
which is the only reason to believe the check works at all.

It also asserts exactly one button carries the mark, and exactly one says
so to a screen reader — the failure where two look chosen is quieter than
the failure where none does.

### A cache name that moved while the build string stood still

Merging main back in needed a new cache name, and I bumped the cache alone.
That left two commits on this branch carrying the same `BUILD` with
different cache names, and `upgrade.mjs` — which finds the previous release
by walking `sw.js` for the last different cache name — could no longer tell
them apart:

```
FAIL cannot tell the two versions apart
```

It is right to refuse. The build string is what a player reads out of the
Setup panel when something is wrong, and two releases wearing the same one
make that report worthless. **They move together or not at all**, which is
what `release.mjs` has always said and what this is the other half of: the
gate checks that both move against `main`, and nothing checked that they
stayed in step *within* a branch. Now one more thing does.

## 2026-12-09c — paper under the pen

> 메모 배경이 검은색이라 검은색 펜을 쓰면 아무것도 안보여

A screenshot from the phone: the note pad came up the same dark grey as the
card, with a black pen on it and nothing to see.

The cause is that **the paper and the ink were different kinds of thing.**
The paper was a CSS background; the ink is painted into the canvas. A
browser's own dark mode rewrites a background colour and does not touch
what a canvas has drawn — so the paper went dark, the ink stayed dark, and
that is the one combination that leaves nothing on screen.

This was written down in this file already, for the colour swatches: *a
browser that forces dark anyway rewrites `background-color` and leaves
`background-image` alone.* Same trap, same toolbar, a third time.

The paper is painted into the canvas now, by `drawMemo`, in the same pass
as the strokes. A browser that recolours one recolours the other, and
whatever it decides to do they keep their contrast. The CSS keeps a white
`background-image` and `color-scheme: light` for the instant before the
first paint, but nothing depends on it any more.

### Not reproduced, and fixed anyway

Chromium with `--force-dark-mode --enable-features=WebContentsForceDark`
keeps the pad white. Samsung Internet's dark mode is more aggressive and
there is no way to run it here — the same hole as Safari and the
microphone.

So the fix was chosen to be the one that does not depend on knowing which
browser it is, and the test reads **the canvas's own pixels** rather than
the stylesheet, since the stylesheet is exactly what was being overruled:

```
ok   the pad is paper: 98% of it is light
ok   with the stroke on it: 872 dark pixels
ok   and they are far enough apart to see: 23 to 255
```

Reverting the fill puts it back to `0% of it is light` and `0 to 23`, which
is the screenshot.

If the phone still shows it dark after this, Samsung Internet is inverting
canvas content as well, and the answer is a different one — ink that is not
near-black. Worth saying rather than assuming it is over.

## 2026-12-09d — play it again

The iPad answered first, which is the only reason any of this was built:

```
MediaRecorder true · types audio/mp4 · mic "iPad Microphone"
take 67,210 bytes / 3,037ms
with camera: before camera=live mic=live / after camera=live mic=live
```

Both survived. That was the question — iOS has one audio session and the
known failure is the video track dying the moment the microphone starts,
and this app has spent twenty-five rounds on the camera alone. It did not
die. `audio/mp4` and nothing else, which the type list already allowed for.

### What is being recorded changed the design

> 여기서 보통 녹음하는건 악기소리가 될것 같애 대부분 30초 이내 부분연습 하면서
> 그 부분을 어떻게 연주하는지 주고 받는 형식

An instrument, not a voice. The microphone had been opened with echo
cancellation, noise suppression and automatic gain all on — the right
settings for speech and ruinous for music. Noise suppression hears a quiet
passage and a reverb tail as noise and removes them. Echo cancellation eats
into a sustained note.

And automatic gain flattens the dynamics, which is the joke: the thing a
teacher records is *"the left hand is too heavy here"*, and gain control
removes precisely the difference being demonstrated. All three off.

A browser may decline a constraint silently, and then the recording still
happens and the dynamics are simply gone. So the test reads the settings
back **off the track** rather than asserting about what was asked for.

The bitrate moved the other way for the same reason. 32 kbps was the plan
while this was imagined as speech; for an instrument it is a telephone.
128 kbps, and thirty seconds, which at the iPad's own 22 KB a second is
about the limit that fits through the store's door.

### Retakes cost nothing, which is the whole feature

No "discard?", no bin, no decision. The button says **Again** once there is
something to be again. Six live on a pin and the seventh pushes the oldest
unstarred one off; a take worth keeping gets a star and then nothing can
reach it. Six more takes were recorded in the test afterwards to prove it.

Two things are not UI choices but this app's own scar tissue: the
microphone is held open while the tab is (a second take starts instantly
rather than after a permission flicker), and the camera goes down while it
is open.

And the first take is what makes the pin. There is no Pin button on that
tab — playing into a spot is what pins it, and a button that does nothing
is worse than no button.

### Still unmeasured

Whether Safari honours `audioBitsPerSecond` at all. The iPad chose about
177 kbps when left alone; if it ignores the hint, thirty seconds is 665 KB
and the store's 512 KB limit has to move before any of this can be sent.
That number comes from the device or not at all.

And `home screen: false` — the report was taken in Safari, not in the
installed app, which is how it is actually used. iOS has had different
microphone rules for the two.

### And a page nobody could reach

> 같은 페이지를 홈 화면 앱에서 한 번만 더 해주시면 완전히 닫힙니다
> — 이거 어떻게하는거야?

Fair. There was no way to do it. An installed web app on an iPad has no
address bar, so a page of this app can only be reached from inside it, and
`mic-check.html` had no link anywhere. I asked for a measurement and had
not built the road to it.

A plain `<a>` in Setup, because a same-scope navigation stays inside the
installed app. `window.open` would hand it to Safari — a different browser,
with different permissions, answering a different question, which is the
exact difference the measurement is about.

It also had to go into the shell cache. Left out, a tap with no network
falls through the worker's navigation fallback and serves `index.html`: you
ask whether the device can record and the app simply opens again, saying
nothing. Ten kilobytes is cheaper than that.

## 2026-12-14a — photographing the page

> 악보 사진 찍으면 pdf로 바꿔주는것도 삽입해줘 페이지를 잘인식할수 있도록

Most of the music this is for exists on paper and nowhere else: a photocopy
in a folder, a book on the stand. "Get it scanned first" is the sentence
that ends somebody's interest in the app, and the camera that is about to
turn their pages is already pointed at the right thing.

### The handles came first, and that was the whole design

Finding the page automatically is the part of this that cannot be trusted.
It is right most of the time and wrong in ways that cannot be predicted from
the inside — a white tablecloth reads as paper, a page edge lost in its own
shadow does not. An automatic guess with no way to correct it is worse than
no guess at all, so the order was: four handles a thumb can move, a quad
outline, everything outside it dimmed; and only then something to put the
handles roughly in place.

Which is also why the card says which of the two it did. "Found the page —
check the corners" and "Drag the corners onto the page" are different
sentences, and a guess shown silently as a fact is how somebody ends up with
a PDF of their kitchen table on a Sunday morning.

### Shape is not enough to know paper from a wall

The first test of a candidate was its shape: big enough, convex, and the
bright pixels actually filling the quadrilateral they imply. The third of
those catches an L of bright tablecloth, which a size test alone passes —
it measures 0.85 solid against a page's 1.01.

Then the browser test fed it a photograph of a grey wall and it said
"Found the page". Split a gradient at its own average and the brighter half
is large, solid, convex, and has four perfectly respectable corners. It
passes every test of shape there is.

What paper has that a gradient has not is an **edge**. Sixty samples across
the four sides, each comparing just inside with just outside:

    page on a dark table    0.885
    page on a white table   0.142
    a bare wall             0.008

Samples that fall outside the picture are not counted rather than clamped,
because clamping compares the paper with itself and reports no step — which
would refuse the easiest case there is, a page photographed so that it fills
the frame.

### A mean is not the colour of the paper

Evening out the light started as: blur the page heavily to estimate the room
lighting, then ask each pixel how much darker than that it is. It worked on
a shadowed page and erased a pencil marking completely.

Of course it did. Ask a *mean* what the paper is like under the middle of a
thick pencil circle and it answers "pencil"; the division then finds the
marking no darker than its surroundings and whitens it out. A lesson note,
gone, with nothing anywhere saying so.

A sliding-window **maximum** cannot be dragged down by ink: as long as the
window reaches past the stroke to paper either side, it answers "paper". The
reach is a fortieth of the long edge — about fifty pixels on a page this
size, so it looks across any stroke up to a hundred wide, which is wider than
any notehead, beam, chord symbol or pencilled circle on a page of music.

And it stops short of black and white on purpose. A hard threshold is
smaller, cleaner, and throws away the exact thing worth photographing
somebody's own music for. Three markings on one page now come out at 0, 105
and 186 — the firm one firm, the fingernail-faint one still there.

### A fixture at the wrong scale is a fixture that lies

The pencil test that caught the mean was itself wrong twice over. First it
asserted "stays grey" against a number picked out of the air; what actually
has to hold is that the curve does not clip — a darker marking comes out
darker than a fainter one, and all of them darker than paper.

Second, it put a grey band across a fifth of the page. On a real page that is
not pencil, it is a grey rectangle, and no local paper estimate can see
across it. The fixture was failing the code for a thing the code is right to
do. *A fixture is not a measurement* — again.

### What the browser test caught that nothing else would have

Three photographs in, every assertion green, and the picker path was still
broken:

    const files = e.target.files;
    e.target.value = "";
    scanPick(files);

`files` is a **live** FileList. Clearing the input empties the very list
still being held, so the photograph just chosen arrives as no photograph at
all and the card says "those were not photographs" about the thing it was
handed. Every test up to that point had called `scanPick` directly and so
never touched the input.

The clearing has to stay — without it, photographing the same page twice in
a row fires no second change event. So the list is copied out first.

### Two smaller things, both from measuring

`findPage` was reading its threshold off the dark population. Otsu scores
every empty grey level between the two populations identically, and there are
a great many of them on black ink on white paper, so taking the first is
taking the darkest edge of the gap: `>= cut` then calls the table paper and
the search finds the whole frame. The middle of the plateau is the only
answer that is not an accident of scanning order.

And the photograph is read through an `<img>` rather than
`createImageBitmap`, because a photograph off an iPad is stored landscape
with a tag saying which way up it really is. An image element is required to
honour that tag; `createImageBitmap` is not, and every page would have
arrived on its side.

### Straightening happens in bands

Three million bilinear samples is most of a second on a tablet, and a second
in which the screen does not repaint is a second in which the app looks
broken. Sixty-four rows between repaints, with a percentage, and the map
solved once outside the loop rather than a hundred times inside it. A test
asserts the banded page is byte-for-byte the same page as one straightened in
a single pass — a seam across a photographed score is not something the app
would ever report.

### Still unmeasured

All of it on a device. Every number above comes from Chromium in a container
drawing its own fixtures. What a real iPad photograph of real sheet music on
a real stand does to the corner-finding is the only measurement that counts,
and it has not been taken.

Pages cannot be reordered, only removed and re-photographed. Photographs
arrive in the order they are picked, which is the order they were taken, so
this has not bitten yet.

## 2026-12-14b — the name on the page

> 악보를 유투브에서 자동검색되게할때 파일 이름이 아닌 첫페이지 악보 제목을
> 인식해서 검색할수 있게해주고 파일 이름, 인식된악보제목과 혹시라도 다른
> 이름을 검색하고 싶을수도 있으니까 편집도 가능하게해줘

The button said:

    Find "01_BTMV_Gmaj_FINAL(2)" on YouTube

A file name is whatever the person who sent it happened to type, and a search
for it returns nothing — which reads, to somebody holding an iPad, as YouTube
having nothing rather than as the app having asked the wrong question. That is
the worst kind of failure this app can have: one that looks like somebody
else's.

What finds a recording is the name an engraver put at the top of the first
page, in the largest type on it, because that is the one place a piece is
reliably called by its name. The app was already pulling the text layer off
every page to find chord symbols, so the title costs one more pass over text
that is being fetched anyway.

### Three names, and the person picks

All three were asked for and all three are there: what the page says, what the
file is called, and whatever somebody types. The box opens with the best of
them and the others sit under it, one tap each. A fourth appeared on its own —
the credit line under the title — because "Menuet in G" and "Menuet in G
J. S. Bach" are different searches and for anything with more than one
recording the second is the useful one.

Only names that *differ* are offered. A score whose file is already called
after the piece shows nothing at all, because a row of the same words three
times over is worse than an empty line. Case does not count as differing:
"menuet in g" and "Menuet in G" are one search.

And a typed answer is kept only when it is not the answer that would have been
chosen anyway. Stored unconditionally, today's guess outlives tomorrow's
better reading: the title arrives, gets written down as though a person had
chosen it, and the box never improves again.

### What the fixtures could not have told me

Fifty-seven assertions against text runs made up on purpose, all green, and
then the first real engraved score produced this:

    the title is read off the first page: "                3                        3"

The notes are text. A PDF has no idea that a crotchet is not a letter — the
staves, clefs, rests and note heads are all set in a music font with no
mapping back to Unicode, so they arrive as runs of NUL and other control
codes. On the fixture this was first read against they are set at **35.9pt**
against the title's 31.3pt, and they sit well inside the top of the page. So
"the largest type at the top" was the time signature, and the search box
filled with "3 3".

Nothing invented could have shown me that. A made-up fixture is made up by
somebody who already believes the thing being tested, and I believed text was
words.

Three rules now, all cheap: a run that is nothing but unmapped glyphs is
dropped before it can lend its size to a line it shares a baseline with; those
characters are stripped from any line that survives, leaving the bare time
signature to be caught as the digits it is; and a line that is more than a
third glyphs is refused outright, because stripping one and trusting the
letter left behind is a worse answer than none.

### Two tests that were measuring the clock again

`pageCount === 4` was already true before the second score was asked for —
three of these fixtures have four pages — so the wait returned at once and
six assertions that read as being about the nocturne were still about the
menuet. On the score id changing, now.

And the obvious test for "a file name that is the title in another case" is
the fixture copied under its own title. It cannot be done, and finding out
why was worth the detour: **a score is identified by the hash of its bytes**,
so the copy is not a second score. The same PDF saved twice under two names is
one score in this app, under whichever name arrived first. That is the right
behaviour and it was not obvious from the outside.

### Where it meets the photographs

A score made from photographs has no text in it at all, so there is no printed
title and there never will be. The box falls back to the file name — which, for
a photographed score, is the name the person typed when they made it, and
therefore rather a good one — and says, on screen, *this score is a picture of
a page, with no text in it*. A feature that cannot work here should say so
rather than look broken.

### Still unmeasured

No OCR. A scanned or photographed score's title is not read and nothing here
pretends to; reading it would mean shipping a recogniser, and the offline
budget for a Sunday service is not the place to spend several megabytes on a
convenience.

And every engraved score seen so far was made by LilyPond. Finale, Sibelius
and MuseScore each lay their title pages out their own way and each have their
own idea of what a font is; the rule — largest type at the top, notes
discarded — should hold, but it has been checked against one engraver.

## 2026-12-14c — the pin opens it again

> 그런데 아까부터 메모했던거 유투브링크 달았던것이 안열리고 있음

A pin holding a note *and* a moment of a recording stopped opening the
recording. Mine, and it arrived with notes themselves — `79cb1be`:

```js
if (noted || !playable(cue.url)) { openLinkCard([cue.x, cue.y]); return; }
window.open(cue.url, "_blank", "noopener");
```

`noted ||` wins, so adding a note to a pin that already held a recording turned
it into a note pin. Same colour, same pencil, and a tap opened the card. The
recording was still stored, still correct, and two taps away behind a line of
small text reading *or pin a moment of a recording* — which is not a sentence
anybody reads as "your recording is in here".

Both kinds of pin worked perfectly on their own, which is exactly why nothing
caught it: twenty-odd assertions about notes, forty-two about recordings, and
not one about a pin carrying both. The combination was the whole bug.

### What a tap should do, when there are two things under it

It cannot do both, so it does the one that cannot be done any other way: the
card, where the note is. That is what it already did — the fault was never the
destination, it was that nothing said so and the recording looked gone.

So two things changed instead. The pin now carries a small play badge when it
holds both, because the mark is all there is to go on before anything is
tapped. And `Open the recording, to find the moment` — a sentence about the
app's own plumbing, set as a quiet line of text — became a full-width button
reading **Play from 1:12**, named by the bar it actually plays from. It also
*plays from that bar* now: it was opening the score's video from the top,
which is the same failure in a politer voice.

### One door out, and it has to work from the home screen

While in here: `window.open(url, "_blank", "noopener")` was in four places and
cannot be trusted in an installed app. A home-screen web app on iOS has no tab
to open a tab in, so the call comes back having done nothing at all — which is
indistinguishable, to somebody holding an iPad, from a pin that is broken. We
had just asked this user to install it to the home screen to run the
microphone check, so it is entirely possible that is part of what they are
seeing.

`leaveFor` is the one door now: open a window, and if that gave nothing, go
there instead, which is what reaches Safari from inside an installed app. The
fallback only runs when the open really failed, so nothing changes anywhere it
already worked and the worst it can do is go somewhere instead of nowhere.

`noopener` had to go, and the opener is cleared by hand instead: *with* it the
call returns null by specification, so there was no way to tell a window that
had been blocked from one that had opened. The security property is kept; the
ability to notice failure is gained.

### Testing the door

Chromium will not let anything redefine `location.href`, so the fallback is
checked by letting it really go — `window.open` stubbed to return null, as an
installed iOS app answers, and then the test follows the app to the page it
lands on. It is the last thing in the file, because the page it lands on is not
the app.

Reverted, `tools/pin-both.mjs` reports the bug in the words of the report: *a
pin holding both is marked as holding both — FAIL*.

### Still unmeasured

Whether the iOS half of this was ever actually biting. The combined-pin bug is
reproduced, fixed and pinned down; the `window.open` change is a fix for a
thing that is true of iOS and may or may not be what was happening here. The
build string from the Setup panel would settle it, and I asked for it rather
than deciding for myself.

## 2026-12-14d — a tap is not a drag

> 왜 잘되던게 안되는거야

Because I added a feature and did not try it with a finger.

Pins used to be tapped and that was all. `09e4d84` let them be dragged out of
the way, and the line between a tap and a drag was set at four pixels, on this
reasoning, written into the file:

> a finger on a 34px disc moves a pixel or two on the way to a tap

It does not. Measured afterwards, on a phone:

    drift  3px  ->  the card opens
    drift  4px  ->  nothing happens at all
    drift  8px  ->  nothing happens at all

Past four pixels the tap counted as a drag and the click behind it was thrown
away. A thumb on a 34-pixel target clears four pixels without trying, so
tapping a pin did nothing — notes and recordings alike, because both go through
that one click.

### Why sixty assertions could not see it

Every test of pins used a mouse, and a mouse drifts nothing. `cue`, `cue-pins`,
`pin-notes`, `pin-both` — all of them desktop viewports and `mouse.click`. The
app is used on a phone and a tablet, and the one input it is actually driven by
had never been pointed at a pin.

`tools/pin-thumb.mjs` is that file now, and the numbers it checks are the ones
that came off a phone rather than the ones that sounded about right.

### Three rounds of guessing before one question

This took three releases, and the first two did not fix it.

- **12-14c.** A pin holding a note *and* a recording did stop opening the
  recording — reproduced, real, fixed. Not what was being reported.
- **12-14c again.** `window.open` returning a truthy useless window inside an
  installed iOS app. True of iOS, and irrelevant: the testing is on an Android
  phone, where `navigator.standalone` is undefined and that branch never runs.
- **12-14d.** Asked what actually happens. *Nothing at all*, on the installed
  app, on Android. Reproduced with a touch sequence in one try.

The question that found it took one message and should have been the first
thing I sent. Both earlier fixes were reproductions of *a* bug rather than of
*theirs*, and I shipped each as though it were theirs. A reproduction that
nobody reported is a hypothesis wearing a reproduction's clothes.

### What changed

Three things, and the third is the one that matters most.

**A finger gets room.** `DRAG_SLOP` is no longer one number: mouse 4, pen 8,
touch 12 — about what the platform itself allows a tap.

**A drag is judged on where the pointer finished**, not on the furthest it
strayed. A thumb rolls off a small target and back onto it inside one tap;
counting that as a drag loses the tap by a slower route. If it came back, the
pin goes back where it was and the tap stands.

**A tap no longer waits for a `click`.** This caught the last case. A browser
decides for itself whether a touch that travelled was a tap, and past its own
threshold it synthesises no click at all — so a thumb that strayed eighteen
pixels and came back was put neatly back on the page and then did nothing,
which is the original complaint in a quieter voice. The action runs from
`pointerup` now, and `click` is left for the keyboard.

One flag, `acted`, says this pointer has been dealt with. Removing the old
`dragged` flag in favour of it cost a regression immediately — `cue-pins` went
red with *dragging does not open the recording: 1 window(s)*, because a mouse
drag is followed by a synthesised click and nothing was swallowing it any more.
It is the same flag's other job, and the test that found it is six weeks older
than the bug.

### Still unmeasured

Twelve pixels is the platform's own number, not this app's. Whether a 34-pixel
disc wants more than that, on a real thumb on a real stand, is a thing only the
stand can say.

## 2026-12-14e — what the phone says

> 아직도 안됨 12 14d인데 안됨
> 위치옮기는것도 안되고 메모또는 링크를 볼쉬가 없음

The second line is the one that ended it. If dragging does not work either,
then nothing is reaching the pin at all, and no amount of reasoning about taps,
drags, clicks or `window.open` was ever going to find it.

So the app was made to say what was on top of each pin, which is one call:

```
pins on page 1: 5
  1 ✎ at  21,376  top: BUTTON#prevBtn.nav-btn   COVERED
  2 ✎ at  50,422  top: BUTTON#prevBtn.nav-btn   COVERED
  3 ✎ at 206,469  top: BUTTON.cue.is-note
  4 ✎ at 362,516  top: BUTTON#nextBtn.nav-btn   COVERED
  5 ✎ at 391,562  top: BUTTON#nextBtn.nav-btn   COVERED
```

The page-turn columns. `.nav` is `z-index: 1` against a pin layer of `auto`,
and each column is 15% of the width with a **64px floor** — so on a 412px phone
they cover 31% of the music, top to bottom. Every pin in either margin was
behind them: not tappable, not draggable, and a tap turned the page.

A pin on sheet music goes at the start or the end of a system. That is where
those columns are.

`.cue-layer` is `z-index: 2` now. The layer stays deaf and only the 34px discs
take a touch, so the columns keep the whole of both margins apart from the few
pixels somebody deliberately put a pin on — the column is a large fallback, the
pin is a small thing aimed at on purpose.

### Four releases, and three of them were mine guessing

| | what it fixed | was it the report? |
|---|---|---|
| 12-14c | a pin with a note *and* a recording not opening the recording | real, not theirs |
| 12-14c | `window.open` returning a truthy useless window in an installed iOS app | iOS-only; the phone is Android |
| 12-14d | a tap counting as a drag past four pixels | real, not theirs |
| **12-14e** | the turn columns covering every pin in a margin | **yes** |

Three real bugs, fixed, tested, shipped — and none of them the thing in front
of the person reporting it. Every one was a bug I had reproduced by theory on a
desktop and then released as though it were theirs.

The pattern is plain in hindsight. Each round I found *a* reproduction and
stopped looking, because a reproduction feels like an answer. It is not: it is
a hypothesis that has learned to pass a test. What finally worked was asking
what happens and then making the device answer — and the second question, the
one about dragging, was worth more than all three fixes.

Every pin test put its pins between 0.25 and 0.75 of the width. Not one had ever
put a pin in a margin, which is where pins go.

### What is in the Setup report now

Per pin: where it is, how big it is, and what `elementFromPoint` says is in
front of it, with `COVERED` spelled out when that is not the pin. Then the last
six pointer events a pin saw — `down touch`, `pointerup away 7px slop 12`,
`acted`, `click (already acted)`, and `capture failed: …` if it ever does.

It cost about forty lines. Three releases cost more than that.

### Still unmeasured

Whether anything else on this app is behind something it should be in front of.
The report answers that for pins, on demand, and for nothing else.

## 2026-12-15a — pins out of the way

> 메모랑 리코드 아이콘들이 너무 크고 악보를 덮어 버려 안보이게 하는걸
> 체크할수 있다고 해도 아이콘 있을때도 좀 효과적이었으면 좋겠네

There is a switch to hide the pins, and that was the answer to this before. It
is not one: a pin you have turned off tells you nothing. The thing worth having
is a pin you can leave on.

At 34px and 92% opaque they sat on the bar they were about. A screenshot of
five of them on a page of the fixture makes it plain — one covers a complete
bar of beamed quavers, and nothing of the music under it survives.

Now 26px at 62%, with the shadow almost gone. The staff runs through the pin
and the beam under it is readable. The glyph stays solid, so the disc is
see-through while the mark on top of it is not: you can tell a note from a
recording without the pin claiming the music.

### The part that must not have happened

**The disc shrank; what a thumb aims at did not.**

`.cue::before` reaches nine pixels past the edge in every direction, so what
answers a finger is 44px across where it used to be 34. Bigger than before, and
invisible.

That separation is the whole rule. Four releases went on pins that did not
answer a tap, and the last of those was a 34px disc hidden behind a page-turn
column. Making the mark quieter must not go anywhere near making it harder to
hit, and "smaller" is exactly the change that does that by accident. So the
test measures both: the disc is at most 28px, the reach is at least 40, and a
thumb landing sixteen pixels off-centre — well outside a 26px disc — still
opens the pin.

### And it comes back under a finger

`:active`, `:hover` and `.is-dragging` all go solid. A pin being carried has to
be visible from under the fingertip covering it, which is the one moment it
cannot be seen at all.

## 2026-12-15b — a note, read

> 메모에서 첫 작성이랑 작성후 보는거랑 ui가 다르게
> 첫작성 이후에는 클릭하면 간단히 메모한것만 뜨면 좋겠음

Writing a note and reading one are different jobs and they were the same
screen. Tapping a pin to see "left hand too heavy" opened the card that writes
one: three tabs, a text box, a drawing pad, a recorder and a URL field, with
the four words somebody wanted somewhere inside it.

A note is written once and read at every rehearsal after it. The common case
had the louder screen.

So a pin that already carries a note opens the note — the words, or the
handwriting on its own white paper, and a **Play from 1:12** when the pin holds
a recording too. Edit is one tap from there, which is the right way round.

Making a pin for the first time still opens the writing card, because there is
nothing to read yet. That is the half of the request that is easy to lose.

### Beside the pin, not in the middle

Somebody reading a note at a music stand is looking at the bar it is about. A
card in the centre of the screen makes them look away and then find their place
again, so this one sits under the pin, goes above it when there is no room
below, and is clamped to the screen either way.

It is dismissed by a tap anywhere else, and on the way *down* rather than the
way up — so a tap on another pin opens that pin's note instead of being spent
closing this one.

### Painting the same strokes twice

`drawMemo` painted the module's own strokes into the module's own canvas. The
reading card needs the same strokes at a different size, so the painting came
out as `paintStrokes(ctx, w, h, strokes)` and both call it. The strokes are
fractions of the pad they were drawn on, so they scale by themselves — what
does not scale is the shape of that pad, and a note shown in a box of another
shape is handwriting that has been stretched. `NOTE_ASPECT` is that shape, and
the test measures it.

### Three tests went red, and the care was in how they were fixed

`pin-notes`, `pin-thumb` and `pin-both` all asserted that tapping a note pin
opens `#linkCard`. That is exactly the behaviour being changed, so red was the
correct answer.

The temptation there is to make the failures go away. What each of those
assertions was *for* survived untouched, and only the element it looks at
moved:

- *tapping a note opens it here, not a browser tab* — still that, on the
  reading card;
- *a thumb that drifts 6px still opens the pin* — the measurement is whether
  the tap landed; which card it opens was never the point;
- *the way to the recording is on it without hunting*, *named by the bar it
  plays from* — both still hold, on `#notePlay`.

Not one of them was loosened. Bending a test until it passes and pointing a
test at the thing that moved are different acts, and only the second one is
allowed.

### Not done

A pin holding voice takes but no note still opens the writing card, on its
Record tab. Takes have a player, a strip and a keep button, and putting a
second one in the reading card is a bigger piece of work than this was.

## 2026-12-15c — one way in

> 어차피 open pdf하면 카메라가 연결 프로그램으로 나오기 때문에
> open/make pdf 버튼 하나로 카메라를 선택하면 pdf만들기로 연결되게 하는게 낫지 않을까

With a screenshot of Android's own sheet over the app: **Choose an action —
Camera, Camera (Camcorder), Files.** The phone was offering the camera from
*Open PDF* whether this app had a button for it or not, and the second button,
*Photograph a paper score*, was a second route to a choice somebody else was
already making.

A page cannot see which app the chooser used. It does not need to: **what came
back says everything.** A PDF opens as a score; a picture goes to be
straightened. One input, `accept` with `image/*` on it, and the triage in
`loadFiles` beside the one that already separates markings from scores.

So: one button, *Open a score*, and a line under it saying what it takes. Both
*Photograph a paper score* buttons are gone.

It holds up away from Android, which is the part worth checking before
deleting a button. An iOS input that accepts images offers Photo Library, Take
Photo and Choose File; a desktop one has no camera but takes an image file the
same way. Nowhere is left without a route.

### A mixed handful

Pick a PDF and a photograph together and both happen: the PDF is adopted, then
the straightening card opens over it with the photograph queued. It is a daft
thing to do and it does something sensible, which is as much as that case
deserves.

### The tests found a better place to stand

`photo-scan` and `score-title-live` both opened the straightening card by
tapping a button that no longer exists. Pointing them at the one input was not
a workaround — it is where a person now stands, so every run of those files now
also checks the routing: a photograph through Open reaches the straightening,
a PDF through the same input opens as a score with no card in the way.

### Still unmeasured

Whether Android's sheet still offers the camera now that `accept` says
`image/*` as well. It did when the accept list was PDFs and JSON only, which
is how this started — the sheet was offering a camera for a file type it could
not produce. Adding images should make that offer honest rather than take it
away, but that is reasoning, not a measurement, and the device is the only
thing that can settle it.

## 2026-12-15d — no standing explanations

> 모든 설명 삭제. 일단 설명은 저장해놓고
> 설명이 없어도 다 직관적으로알수 있을것 같아

Fourteen lines of standing prose came out of the app. Every one of them is in
`docs/copy.md` with where it sat and what it was for, so any of it goes back by
putting the markup where the entry says.

What is a standing explanation and what is not: a live message reports
something that just happened — an error, a percentage, *Found the page — check
the corners* — and a label names a control. Those stayed. What went is the
prose that explained a control nobody had pressed yet.

The two device-check links kept their links and lost their sentences, and
`#peopleNote` kept its element: it still carries the reason a name was refused,
and only its standing fallback went.

Nothing in `privacy.html`, `mic-check.html` or `open-check.html` was touched.
Those pages are explanation; that is what they are for.

### Four tests were checking for the words

`cue-pins`, `key-change` and `marks-swap` (twice) asserted that these lines
were on screen. Each assertion was **deleted rather than weakened**, with a
comment saying what used to be there and where the words went. A check that
stands in for the one that is gone is worse than no check, because it reads
like coverage.

One of them had something left worth asserting: `#peopleNote` is still there,
so it is now checked to be *empty* rather than carrying a stale reason from the
last name that was refused.

### And `practice-loop` caught the half I had not done

    FAIL and the page and the script still agree:
      ["tempoNote","lede","keyNote","thumbsNote","marksSaved",
       "marksPdfNote","marksToNote","pinsNote"]

The words had gone from the markup and the ids were still in `app.js` — eight
of them, along with the guarded lines that wrote to them. That assertion exists
to catch an id renamed in one place and not the other, and it was right: the
page and the script did not agree.

I had left `if (el.lede) { … }` in place on purpose, thinking it made the line
easy to put back. It made the registry lie instead. The ids and the code are
gone now, `missingEls` is `[]` again, and `docs/copy.md` says that restoring
one of those eight means the markup, the id, and for the first-screen line the
code that wrote it.

### What this costs, said once

Three of the removed lines were written because of something somebody reported:

- *Your writing is saved as you go* came from "why do I press download to
  save?";
- *the app cannot send mail itself* was there so that tapping a name and
  finding nothing sent did not read as a failure;
- *Recordings are still saved* was there so that turning pins off did not read
  as losing them.

Those three were not teaching anybody how to use a control. They were stopping
a wrong conclusion. The request was clear and they have gone with the rest;
this is written down so that if one of those three questions comes back, the
answer to it is one line away rather than a rediscovery.

## 2026-12-15e — one press

> merge하고 계속해서 2번 check for update를 눌러야 update반영되고 있음

Two things, and together they made a press do nothing.

**The worker fetched the shell one file at a time.** Twenty-six of them, in a
`for` loop with an `await` in it, so twenty-six round trips of latency before a
byte of the last one arrived.

**And the whole update had one twenty-second budget**, which the install had to
share with the check that preceded it. The shell is three megabytes.

Past the budget the handler reloaded anyway — into the old worker, tearing
down the install it had just started. The second press found the work already
done and looked like the button finally working.

### Reproduced before it was fixed

`update-button.mjs` presses once and the new version arrives, and it had always
passed. Over localhost, where a request costs nothing. A phone on a church wifi
is not localhost, and that is the whole of the difference.

`tools/update-slow.mjs` is the same test with latency on every request —
1.2 seconds, which is a bad wifi rather than a loopback:

    19 of 31 requests served, 20.2s, build unchanged
    FAIL ONE press is enough on a slow connection

After:

    31 of 31 served, 15.8s, build changed
    ok   ONE press is enough on a slow connection

**Faster and complete**, because the parallel fetch turned twenty-six round
trips into roughly one. At 2.5 seconds a request — a connection far worse than
anything this is for — one press still works, in 29 seconds. The old code
would have given up at twenty whatever the connection did, which is what makes
this a fix rather than headroom.

### An install is not a check

They had one clock and they are not the same question. "Has the comparison
come back yet" is seconds. "Have three megabytes arrived" is however long three
megabytes takes. `INSTALL_BUDGET_MS` is three minutes and is spent only once
something is actually installing.

### And it says how far along it is

A button reading *Updating…* for a minute with nothing moving is a button
somebody presses again — the same complaint wearing a different coat. The
worker posts `filling:14/26` as each file lands and the button shows it.

`tell()` posts to uncontrolled clients too, which matters here: the page that
pressed the button still belongs to the *old* worker, so the installing one has
no claim on it at all.

### Still unmeasured

Bandwidth. The test server adds latency and then serves instantly, so three
megabytes cost nothing to transfer in it. A real phone pays for both, and the
parallel fetch helps only the first. What the second costs is a thing only a
device on a real connection can say.

## 2026-12-15f — the button says what it found

> 이번에도 두번눌러야 업데이트 됐음

The release before this one fixed a real thing — the shell fetched one file at
a time against a twenty-second budget shared with the check — and it was not
this. That is twice in a row on the same button, and four times earlier on
pins: find *a* reproduction, fix it, ship it, and it is not theirs.

So this release does not fix the button. It makes it talk.

### Why there was nothing to go on

Pressed, the button said `Checking…`, then `Updating…`, then reloaded —
**whatever it had found**. A press that correctly found nothing new and a press
that failed looked identical: the app blinked and came back the same. There was
no way, from the outside, to tell those two apart, and no way from in here
either. Both of my fixes were guesses because a guess was all the button left
room for.

Now a press ends in one of three states and stays there long enough to read:

    Already the newest        nothing to get — and no reload
    Updating… 14/26           and then the new version
    (the reason it failed)

And the report in Setup carries a line:

    last update check: 08:57:45 autopage-v161 → autopage-v161  same

Running version on the left, published version on the right. That one line
separates every remaining explanation:

- **`same`** — the server has nothing newer. GitHub Pages takes a minute or so
  to publish after a merge, so a press straight after merging truthfully finds
  nothing, and the second press a minute later finds it. That is not this app.
- **`new` and still no update** — that is this app, and the line says how far
  it got.

### No reload when there is nothing to get

A reload that changes nothing is a flicker that looks like a failure, and a
failure asks to be repeated. The app is already the version it would reload
into.

### A `return` inside a `try`

The first cut of this returned early on "nothing new", which leaves the whole
handler — `finally` and all — so the lines below that put the button back never
ran and it sat disabled saying *Already the newest* for ever. `update-button`
caught it immediately, because the assertion was written as "and it goes back
to being a button" rather than "it says the right thing".

### Still unmeasured

Which of the two explanations is the real one. That is the point: it is not
guessable from here, and now it does not have to be.

## 2026-12-17a — the search where the score is, and what the page said

> 제목을 잘 스캔해서 링크를 추천하는지 확인해줘 지금 안되고 있음

Checked, and the scan was fine: `Menuet in G` off the first page, in the box,
with the composer line offered beside it. What was not fine was **reaching it**.

The box lived inside the pin card, behind a line of small text reading *or pin
a moment of a recording*. So seeing it meant making a pin first — and since
`2026-12-15b` a pin carrying a note opens the reading card, where the box is
not present at all. I had moved it further away two releases earlier without
noticing.

A search for a recording is about the score, not about a spot on it. It is in
Setup → Score now, with the key, the markings and the page count: two taps from
the music, nothing to make first. The pin card keeps the half that really is
about a spot — *Play from 1:12*, when a recording is pinned there.

### And then a photograph from the iPad

> 지금처럼 제목이 두개여서 못잡은건지, meoh는 어디서 작은건지,
> 그리고 2페이지에서도 잘잡는건지 잘모르겠어

A Korean score — 즐거운 농부 / The Happy Farmer — with **meoh** in the box.

Two titles is not the problem: the rule is the largest type at the top, so the
Korean wins and the English becomes the credit. And page two is never read, by
design: a title is printed on page one.

What the screenshot settles is where "meoh" came from. Under the box sat *From
the file name* and **no** *From the page* — so the page's answer was already in
the box. No "picture of a page" sentence either, so there was a text layer. The
file is `Scan 10 May 2019 at 1.34 PM`: a scan with text in it is a scan
somebody added text to, and a subsetted font with no character map hands over
glyph codes that read as Latin letters. The glyph filter here catches control
codes and private-use points; it cannot catch a glyph that maps to a real `m`.

### So the device says what the page handed over

    title read: "Menuet in G"
      top of page 1: "Menuet in G" 31.3pt   "oPage test fixture — …" 22.1pt

That line answers "where did meoh come from" from the device rather than from
me. It is the same move that ended four releases of guessing at pins.

### And the other lines are one tap away

One answer is not enough when the biggest type on a page is a scanner's idea of
Korean. *Also on the page: The Happy Farmer* sits under the box now, so a
garbled first choice is a tap rather than a retype.

### Two of my own, caught by the tests

The report came out reading `%22Menuet%20in%20G%22`. `escape` was a `const`
**inside** `renderDiag`, so the first function written beside it that reached
for one got the deprecated global that percent-encodes.

Hoisting it to module scope then took the whole app down: the report is drawn
once while the module is still evaluating, and a `const` at line 10161 is in
its own dead zone when line 7309 runs. It is a function declaration now.

A third: the offers loop was written with `\u2019` where the file holds `’`, so
the replacement silently did nothing and the feature simply was not there. The
patch had no assertion on that one. Every other replacement in that batch did.

### Still unmeasured

Whether "meoh" really is the Korean title's glyphs. The reasoning fits every
part of the screenshot, and the report now settles it from the device instead.

## 2026-12-17b — a title is not cut at a word

> 제목을 끊어 읽다가 지금은아예안됨 끊어 읽는건 다 안좋아
> happy farmer가 happy따로 farmer따로 읽으면 무슨 의미가 있어

Mine, and the reasoning behind it was wrong rather than the code.

A great many scores set the title at the left and the composer at the right of
the *same* line, so a baseline was split wherever the type size changed by more
than six per cent. That rule is inside a scanner's own noise. An OCR text layer
measures each word off its own ink, so no two words of one title agree:

    "The Happy" 26.4pt   "Farmer" 24.1pt   ->  title: "The Happy"

24.1 ÷ 26.4 is 0.913, and the rule split at 0.94. A title cut at a word is not
a title, and it had been doing it to every scanned score in the library.

### The gap was always the real difference

What separates a title from a composer is that they sit at opposite ends of the
page. What separates two words of a title is one space. Size was never the
thing; it only happened to correlate.

`BLOCK_GAP` is 2.5em — ten times a word space, a fraction of a page. The size
test stays for the case where there is no gap to go on, at `BLOCK_SIZE` 0.6: a
composer is set at half the title, a scanner's disagreement about one word is
three per cent, and 0.6 is nowhere near either.

It also catches a case the old rule never could: a composer set in the title's
own size at the other end of the line.

### And then it was being rejoined anyway

With the blocks split correctly, `titleFrom` put them back together. The join
that handles a wrapped title looks at size and vertical distance — and two
blocks on one baseline are zero apart vertically, which reads as "the next line
down". `"Gavotte Gossec"`.

A wrapped title is on the next line *down*. Same height is the other end of the
same line, and the split a moment earlier meant it.

### Reverted, it says the complaint back

    FAIL words that disagree about their size are still one title: "The Happy"
    FAIL a composer set in the title's own size is still not part of it: "Gavotte Gossec"

### On "지금은 아예 안됨"

Not diagnosed, and possibly not a fault: the release before this moved the
search box out of the pin card and into Setup → Score. Somebody looking where
it used to be would find nothing at all. Said plainly rather than fixed,
because there is nothing yet to fix.

### Still unmeasured

Whether a composer at the same size as the title is picked up as the credit —
it is not, because the credit rule wants something *smaller*. It shows up under
"Also on the page" instead, which is one tap, so this is noted rather than
changed.

## 2026-12-17c — the search above the list

> 링크 찾기 전혀 안됨 잘못스캔하는것도 아니고아예 아무것도 안뜸

Nothing at all. Not a wrong title — no box.

The release before this one had just moved the search out of the pin card and
into Setup → Score, and the note at the end of that entry said so: *somebody
looking where it used to be would find nothing at all*. That was a guess, and
it was wrong, which is the useful part. The box was not in the old place and
it was not in the new place either.

### What the probe missed

A probe at their screen size opened the panel and found the box at y=793,
holding `"Menuet in G"`. It worked. The probe had one score in it.

Their device has a library. `.panel-body` is `overflow-y: auto`, and `#findWrap`
sat *after* `#recentPanel`, so every score in the recent list pushed it down:

    one score, empty recent list       box 793..834    panel shows 724..1125   ON SCREEN
    8 scores in the list               box 793..834    panel shows 724..1125   ON SCREEN
    12 scores in the list              box 1956..1997  panel shows 319..1125   *** OFF SCREEN ***

Their first screenshot showed nine scores in two dated groups. At twelve the
box is eight hundred and thirty pixels below the bottom of what the panel
shows. A panel that scrolls is no help to somebody who has no reason to think
there is anything down there.

### The fix

`#findWrap` moved above `#recentPanel`. The list is the thing that grows, so
nothing that has to be found belongs underneath it.

    empty list           box 793..834   ON SCREEN
    8 scores             box 388..429   ON SCREEN
    12 scores            box 793..834   ON SCREEN
    24 scores            box 388..429   ON SCREEN
    40 scores            box 388..429   ON SCREEN

The test in `score-title-live.mjs` injects 8, 12, 24 and 40 chip-shaped
children into `#recentPanel` and asserts the box stays inside the visible rect
of `.panel-body`. Reverted to the old placement it says the complaint back:

    FAIL with  8 other scores in the panel, the search is still on screen (box at 1410, panel shows to 1031)
    FAIL with 12 other scores in the panel, the search is still on screen (box at 1930, panel shows to 1031)
    FAIL with 24 other scores in the panel, the search is still on screen (box at 3490, panel shows to 1031)
    FAIL with 40 other scores in the panel, the search is still on screen (box at 5570, panel shows to 1031)

### A probe with one score in it is not the app

Every panel measurement so far has been taken on an app with nothing in it,
because that is what a fresh browser profile gives you. A library is not a
detail of the data — for anything below a list, it *is* the layout. Measure
panels with a full library, or the measurement is of a screen nobody has.

### Still below the list

`#keyRow` and `#thumbsField` are both still under `#recentPanel` and have
exactly this exposure. Neither has been reported, so neither is moved; the
test above covers only the search box. Worth remembering as the same bug
waiting for its own report.

## 2026-12-17d — the search comes to the card that asks for a link

> 아까까지는 링크가 떴는데 지금 링크가 안나옴

With a screenshot of the pin card, link half open: *Paste the link to the
recording*, then *Start at — 1:47*, then Cancel and Pin. Nothing between the
link field and the buttons.

That gap is exactly where the search box used to be. `2026-12-17a` took it out
of this card and put it in Setup → Score, and the reasoning still holds — a
search is about the score, not about a spot on it, and it has to be reachable
without making a pin first. What the reasoning missed is that somebody looking
at an empty *Paste the link to the recording* is, at that moment, a person who
wants to go and find a link. Moving the box to the right place took it away
from the one moment it is needed.

### The release before this one fixed something else

`2026-12-17c` measured a real fault — the box was 830 pixels below the bottom
of a scrolling panel once the library had a dozen scores in it — and shipped a
test that holds it on screen. That measurement stands. It was not their fault.
They were looking in the pin card the whole time, which is where they had seen
it before, and no amount of fixing Setup was going to put it there.

Three releases on pins, two on the update button, and now this: **a measured
fault is still only a candidate until the person says the symptom is gone.**
The screenshot is what ended it, again.

### One box, two places

Two boxes would mean two ids, two sets of handlers, and two values that have to
be kept in step — and the value is the point of the box. So the one element
moves: `findGoesIn(el.findSlot)` when the link half opens, `findGoesIn(null)`
when the card closes. `findSlot` is an empty div sitting where the box used to
be, under the link field and above Cancel/Pin.

Home is read on the first move rather than written down at module scope. A
`const` up at line ten thousand is in its dead zone for every line above it,
and that has already taken this app down once (`2026-12-17a`). Nothing moves
the box before the first call, so the first call still sees where it started.

### The test that said the opposite

    check(!(await p.isVisible("#findBox")), "the pin card no longer carries the search");

That line was written two releases ago and it passed every run since. It was
asserting the complaint. Changing it is not bending a test to go green — the
decision it encoded is the one being reversed — but it is worth writing down
that a green suite said this was right for two releases, because a test only
ever defends the decision that was made when it was written.

What replaces it checks the round trip, which is the part that could go wrong
quietly: the box is in the card when the link half is open, between the link
field and the buttons, and back in Setup when the card closes. Without the
move:

    FAIL unfolding the link half brings the search with it
    FAIL and it is in the card, not somewhere off behind it: it is in Setup
    FAIL between the link field and the buttons (link 562, search 0, buttons 666)
    FAIL and a pin that already holds a link opens with the search beside it

## 2026-12-17e — share a recording straight in

> paste link to the recording 까지 가는데 까지 너무 거쳐야할게 많아. 만약에
> 핸드폰에서 한다면 유투브로 들어가서 하나를 고르고 가로로 돌려서 share를
> 들어갔다가 거기서 카피하고 가야되는데

Counted, that is: leave the app, find the recording, open the share sheet,
copy, come back, find the pin card, unfold the link half, paste. Eight moves
to carry one address across.

The share sheet can carry it instead. `share_target` already put Volti in it
for files — that is how a phone opens an attachment at all, since Android has
no file handlers — and a link travels the same way.

### Most of it was already built

The manifest had a share target; the worker already answered the POST and
parked what it found. It just threw away everything that was not a file. Three
small things, then:

- the manifest asks for `url` as well as `title` and `text`;
- the worker pulls the first web address out of whichever of those the sending
  app filled, and parks it on the same shelf under `./shared-link/`;
- the app collects it and asks the one question that is left.

YouTube on Android sends the address in `text`, with the title above it, and
Chromium appends it to `text` anyway for a target that declares no `url`. So
all three fields are read and the first address wins. Nothing here knows what
YouTube is: a link to a recording is a link.

### The moment comes free

Tick "start at" when sharing from YouTube and the address carries `?t=123`.
`startOf` already reads that, so the pin opens with **Start at 2:03** filled
in. The address itself is stripped of it before it becomes the score's
recording — the video is the score's, the moment is the pin's — which is what
`bareLink` is for. Left in, the whole score would point at one bar of one.

### A sheet over everything, not a mode on the page

The question left is *where on the music*. The page already has four things
that want a tap: the margins turn, the middle shuts menus, the pen takes the
whole page while it is up, and the pins are their own layer. Three releases in
a row were lost to two of those disagreeing about which was on top.

So the asking is a sheet above all of them. Nothing underneath has an opinion,
and the test checks it by tapping the margins:

    ok   and it is what a tap lands on, margins included: aimLayer, aimLayer, aimLayer

With the collection disabled, the same line reads:

    FAIL and it is what a tap lands on, margins included: prevBtn, (none), prevBtn

which is the page turning instead — exactly the bug that would have shipped.

### The parcel stays parked

Files are deleted from the cache as they are read, and the comment there says
why: a parcel nobody collects is the same markings arriving at every launch for
ever. A link is kept instead, until it is pinned or waved off. The share being
made is from a phone, and the score is quite often not open yet; arriving,
opening the score and finding the parcel gone is worse than the paste it
saved. "Not now" deletes it, and that is tested across a launch.

### What this test cannot see, still

The worker's own `fetch` does not work in this container — measured, and the
reason is in the header of `shared-in.mjs`. So the POST half still cannot be
driven. `linkShared` is a plain function of a FormData, though, so it is
lifted out of `sw.js` and run against the shapes a share sheet really sends.
That is the real function, not a restatement of it. The two ends are checked
for drift as before, and now the shelf mark is checked too: the worker's
`./shared-link/` against the app's `/shared-link/`.

## 2026-12-17f — one tap pastes the link

> volti목록 안보임

Volti is not in YouTube's share list. The release before this one put it
there, and the deployment went out — `7164398`, published — so the code is
live and the sheet still does not offer it.

### Because a share target is a property of an installed app

Two things were wrong with the last entry's confidence.

The screenshot from the report before it shows `iminjesus.github.io` in an
address bar, with a tab count of 63. That is Chrome, not the home-screen app.
**A browser tab has no share target at all**, so there was never going to be
anything in that list.

And even installed, Android registers a web app's share intents when it builds
the WebAPK, and re-checks the manifest on its own schedule — about once a day.
A manifest changed this afternoon is not in this afternoon's share sheet. That
is not a fault to fix; it is a cost to know about, and it makes the share route
useless for the first day and useless forever in a tab.

### So the short way, for the case the share route cannot reach

A button under the address box that reads what was copied. It does not save
the trip to YouTube — nothing can — but it removes the long press, the wait
and the small grey menu that lands under a thumb, and it works in a tab with
nothing installed.

What is on a phone's clipboard after copying from a video app is often the
title *and* the address, so the clipboard is read the way a share is read:
the first web address in it wins, by the same rule in the same shape. And the
moment goes into the Start at box, by `takeLink`, which is the same split the
share route makes before the card is ever opened.

Hidden where `navigator.clipboard.readText` does not exist, rather than
offered and then apologised for. Firefox has never shipped it outside an
extension.

### The button was missing on the route that needs it most

`showLinkBits` is not the only thing that un-hides the address box. On a score
that already has a recording the box is folded behind **Change the recording**,
whose handler sets `el.linkUrl.hidden = false` directly. Written inline, the
paste button was not there on that route — the route somebody takes when they
are *replacing* a link, which is exactly the person holding one on the
clipboard.

It is `showPaste()` now, called from both. Reverted to inline:

    FAIL and changing it offers to paste what was copied

### A red test that was the test's fault

The first run failed on the paste not landing:

    FAIL one tap puts the address in, title and all left behind: "https://www.youtube.com/watch?v=abc123"

The box already held this score's recording, so the test's
`waitForFunction(value.length > 0)` was true before the button was pressed and
the assertion raced `readText`. Waiting for the value to *change* fixed it.
Worth writing down because the shape of it — a wait that is already satisfied
— reads exactly like a broken feature, and the fix was in the test, not the
app. Checking which before changing either is the whole discipline.

## 2026-12-17g — the list is read here

> search YouTube, 여러개 유투브 중 하나 선택, 화면 확대, 가로로 돌리기,
> share화살표 선택. 링크 카피 여기까지 가는길이 너무 멀어

Seven moves to choose between five results. The last two releases both
shortened the *return* trip — the share sheet, then the paste button — and
neither touched the part being complained about, which is the walk over there
and back through somebody else's app.

The list can be read here instead. Then choosing one is the whole thing.

### Measured before built

    access-control-allow-origin: https://iminjesus.github.io

The YouTube Data API answers a browser directly, for this app's own origin.
That is the single fact the feature rests on, and it was checked against the
live service before a line was written rather than remembered from somewhere.

### The key is the player's own

A static site on GitHub Pages has nowhere to hide a key — the whole app is
three files anybody can read — so a key of mine would be a key anybody can
spend. It is theirs, from their own Google account, kept in this device's
storage, sent to googleapis.com and nowhere else. The test checks it does not
travel in the markings somebody sends their teacher.

That is a one-time chore and most people will never do it, so **nothing
changes without one**: "Search YouTube" still opens YouTube, exactly as
before. The offer is a line of small text that says what it buys rather than
what it is.

### Where a chosen result goes, and why it is not a new question

Chosen from Setup there is no spot yet, so it goes through the sheet a
*shared* recording goes through — "A recording came in. Tap where it belongs."
Chosen from inside the pin card the spot was settled by opening the card
there, so it fills the address instead.

One question, asked once, in the one place it was already being asked. The
alternative was a second "where does this go" flow that would have drifted
from the first one by the following week.

### Three ways to say no, and all of them out loud

A wrong key, an API that is switched off and a day's allowance that is spent
are three different things to do about it, and Google's own message says
which. So the message is shown rather than replaced with a guess of mine:

    ok   Google's own words, not mine: "YouTube would not answer: API key not valid. Please pass a valid API key."
    ok   an empty answer is not a silent one: "Nothing came back for that."
    ok   and neither is a dead network: "Could not reach YouTube — Failed to fetch"

and the button comes back enabled in all three, which is the part a `finally`
is for.

### Three dead zones in one sitting

`YT_KEY`, `ytKey` and `findHits` were all written beside the code that uses
them, at the bottom of a ten-thousand-line module, and all three are read by
`showFind` two hundred lines above. That is the `escape` bug for the fourth
time. The constant moved up with the other stored-key names, the list up with
the other module state, and `ytKey` became a function declaration.

Writing state next to its use is the right instinct in a file with modules in
it. This file has one scope, so the rule here is the opposite: **state goes
up, behaviour goes where it reads best.**

### What the test cannot see

Whether a real key gets a real answer. googleapis.com is stood in for, in the
page, so what is checked is this app's half — the question asked, the rows
made, where a chosen row goes, and each refusal said out loud. The one thing
measured against the live service is the CORS header above.

## 2026-12-17h — a pin is a conversation, not a note

> 몇시간 연습은 별로 의미 없음. 선생님이 악보에 메모하고 학생과 선생님이 서로
> 피드백하고 날짜별로 그게 쌓여가고 폴더정리까지 해야 진짜 의미임.

The release before this counted minutes practised. It was built, green, and
pointed at the wrong thing. It is on a branch and not in a pull request.

### What was actually missing

A pin held `{ id, p, x, y, memo, draw, url }`. **No date, no author, and
writing replaced what was there.** So every answer overwrote the question.
There was nothing for anything to accumulate in.

### The shape

    cue.log = [{ at, by, memo?, draw? }, ...]   oldest first

and `cue.memo` / `cue.draw` stay exactly where they were, mirroring the newest
entry. Every reader of a pin — `renderCues`, `memoHasAny`, `openNote`, the
export, the sharing — keeps working untouched.

That is a duplicated source of truth and it is the right call here. Pins have
already cost this app three releases to z-index and hit-testing bugs; a
rewrite of every reader to find the thing that draws a blue disc is a worse
risk than one mirror written in one function. `setLog` is that function, and
it is the only place either side is assigned.

### Answering must not open with the other person's words

This is the part that would have been a silent disaster. The card prefilled
itself from `existing.memo`. With a log, a pupil tapping the teacher's pin
would get the teacher's sentence already in the box — and saving would file it
as the pupil's own entry.

So `amending(cue)`: mine, and today → still writing it, open with the words.
Anyone else's, or any other day → this is an answer, open blank.

The same rule stops a typo fixed thirty seconds later from filing a second
entry, which would make the record read as a conversation with yourself.

    ok   answering opens on a blank box, not on the teacher's words: ""
    ok   carrying on opens with the words in it: "Much better. Now the pedal."
    ok   still three entries, not four: 3

### Who, without asking anybody who they are

`MARKS_FROM` already exists — the name used when sending markings. Entries are
signed with it. No new setting, no new screen, **no new tap**: the one thing
asked for over and over is that nothing costs a tap it has not earned.

### Reading it costs one tap, and only if wanted

The card opens on the newest entry, exactly as it did, with one line above it
saying who and when. Underneath, `2 before this` — shut. A card that opens as
a list is a card nobody reads at a music stand mid-piece.

The earlier ones are newest-first, because reading back is somebody looking
for *what did she say last week*, and that is the one just above.

### The summary is a line, not a screen

In Setup → Score, with no tap at all:

    today 선생님 1 · yesterday 지혜 1 · 13 Dec 선생님 1

That is the question a lesson starts with, answered in the time it takes to
put the iPad down. A summary behind a tap is a summary nobody reads.

### Old pins

Everything already on a device has a memo and no log. `logOf` reads it as one
entry dated 0, which `spellDay` says as *before this was kept* — never as a
Thursday in 1970. It is counted in the summary under its own heading and
never given a day it did not have. And `amending` is false for it: an entry
whose author is unknown is not mine to overwrite.

### Still to come

Folders by student, which is what was asked for alongside this and is the next
release. And the entries do not travel yet — markings carry strokes between a
teacher and a pupil, not pin logs, so today the conversation is real but
local. That is the piece that makes it worth paying for, and it is next after
folders.

## 2026-12-17i — a folder is a person, and it is the scope

> 폴더정리까지 해야 진짜 의미임

Filing, it sounded like. It is not.

A teacher's iPad has one copy of the Czerny and three pupils who play out of
it. The pins are keyed on the score, so **all three write on the same pins**:
지혜's question and 민준's answer land on the same bar of the same score, and
the record that was the whole point of the release before this becomes a
muddle nobody can untangle afterwards.

So a folder is not a tidy-up. It is the scope of the conversation, and it
belongs in the storage key:

    no folder   autopage-cues:<scoreId>
    a folder    autopage-cues:<folderId>:<scoreId>

Which means every device that exists today — no folders, no prefix — keeps
reading exactly what it already has, and a pupil's own iPad never needs a
folder at all. Reverted to one key for everybody, the suite says what would
have shipped:

    FAIL 지혜's score opens with her own record, which is empty: ["from before folders existed"]
    FAIL 민준 cannot see 지혜's notes: ["지혜: 왼손 너무 세"]
    FAIL and coming back to 지혜 brings hers back untouched: ["민준: 페달"]

### What is scoped, and what is not

The pins, and the recording the pins point into — a pin that says *play from
1:12* is meaningless against somebody else's video. Not the search words: what
a piece is called is not personal.

### Not a set

Sets already exist and group scores. A set is a Sunday's running order: a
score can be in two of them and the set holds only the order. A folder owns
notes. Making a folder a kind of set would mean *remove this Sunday* could
reach a pupil's record, which is not a thing to leave lying around.

### Two dead ends, one found by a test and one by thinking about it

**Picking somebody while a score is open left their list empty.** Their notes
piled up on a piece that never appeared in their folder — and the list is the
only way back to it next week. So picking a folder files the score that is
open. The piece on the stand is the piece the lesson is about.

**A filtered list with nothing in it has no way out.** With a folder picked
and no scores filed, the only route in would be opening the file off the disk
again — with the score already sitting in the list behind them. An empty
folder shows everything instead.

### Removing a folder takes nothing with it

The scores are shared: the same Czerny is in three pupils' folders, so
deleting them with a folder would take two other people's music. And the
notes stay under their own keys, unreachable but not destroyed, because a
mis-tap that silently burns a term of lesson notes is the one failure this app
must not have. The button says there is no way back to the folder, which is
true, rather than implying the notes are gone, which is not.

### A test that passed for the wrong reason

    check(await p.isHidden("#folderRow"), "with nobody named, there is no chooser");

`#folderRow` lives inside the Score panel, which is shut most of the time —
so that was true whatever the row thought, and it was the file's most
important early assertion. It asks the element now, not the CSS. A green
assertion that cannot fail is worse than a missing one: the missing one does
not tell you it is fine.

## 2026-12-18a — the folder feature had no door

Shipped yesterday, unreachable by hand.

`showFolders` hides the whole row when there are no folders — right, because
a pupil's own iPad has one person on it and should never see a chooser. But
the row carried the only `+ name` button. **With no folders there was no way
to make the first one.**

### The test went round the back of the building

    const jihye = await A(() => window.__autopage.makeFolder("지혜"));

Every assertion in `folders.mjs` was true, and the feature could not be
started by a person. Calling the function that makes a folder tests the
folder; it does not test that anybody can get to it.

This is the second one in two days. The other was an assertion that could not
fail because the panel it looked in was shut. Same family: **a test that
reaches past the way somebody uses the thing is testing something else.**
Where a feature begins with a tap, the test taps.

So this one presses the button:

    p.once("dialog", (d) => d.accept("지혜"));
    await p.click("#folderAdd");

and with the button hidden again it times out rather than passing.

### The door is in Setup

Not a permanent chip in the chooser, which would put a control on every
single-person device for the one day in its life it might be used. Naming the
people who share a tablet is set once and then forgotten, which is what that
panel is for. The chooser still carries `+ name` for the second and third
person, because by then it is on screen anyway and that is the nearer tap.

### Three of the same mistake in one week

> jayden2라는 이름으로 바꿨다고 해도 이전의 기록들은 계속 보임

Not a fault — renaming yourself must not rewrite what somebody else wrote.
But the box you type into must open blank, and the two are one tap apart, so
the question was fair and the answer had to be measured rather than asserted.

Every assertion about it reached `openLinkCard` directly. It goes through the
pin, the reading card and the Add button now.

That is the third this week, and they are all one mistake:

| | what it skipped |
|---|---|
| `#folderRow` hidden inside a shut panel | asked the CSS, not the element |
| `makeFolder()` called from the test | skipped the button that makes one |
| `waitForFunction(folders.length === 1)` | waited for the array, checked the screen |

The last one passed alone and failed in the full suite, which is the only
reason it was caught at all.

**Wait for the thing you are about to check, and reach it the way a thumb
reaches it.** Everything else is a test of something adjacent to the feature.

## 2026-12-18b — the record travels

The pin log was real and local. A teacher wrote on a bar and the pupil never
saw it, which made the two releases before this a diary rather than a
conversation.

Markings already travel. The pins go in the same file, through the same share
sheet, and merge the same way the strokes do — added to what is there, never
replacing it.

### What travels, and what does not

The pins and their entries. **Not** the voice takes, which are megabytes and
live in their own store. **Not** the folder, because which pupil's record this
came out of is a fact about who is holding the iPad, not about the music — and
a file that carried it would file a teacher's notes into whichever pupil the
receiving device happened to have selected.

### An entry is `at` plus `by`

An amendment keeps its `at`, so the same entry exists in two states on two
devices and a collision is not two notes. The one edited last wins, which
needs `ed` — set only when an entry is amended, because a first writing is
already dated.

Without that the older copy wins, and somebody's correction disappears when
they reopen last week's mail:

    FAIL the edited wording survives an older copy arriving: "Left hand too heavy"

Without the dedupe at all, tapping the same attachment twice is two
conversations:

    FAIL and still two entries, not four: 3

### Two people marking the same bar

Matching by id is right once a pin has travelled: both devices call it the
same thing and a reply lands on the question. Before anything has travelled
the ids differ, and the teacher's note would arrive as a second pin on top of
the pupil's.

That is not untidy, it is unreachable. `cueNear` is what decides which pin a
long press opens, so the second pin inside that radius **cannot be tapped at
all**. So an arriving pin with no id match looks for one within `CUE_NEAR` on
the same page and joins it. The app's own idea of "the same spot" is the one
used, rather than a new number invented here.

### In the order it happened

The merged log sorts by time, not by whose device it is on. The teacher wrote
before the pupil did, so the teacher's line is first on both devices. A record
that reorders itself around who is reading it is not a record of anything.

My own test asserted "mine first" and was wrong. So was its first premise —
that the same bar means the same pin on two devices.

### The link carries ink only, and says so

`marks-wire.js` is a hand-built binary format that knows about strokes. A
pin's conversation packed into it would not come out the other end. Rather
than extend an encoder whose corners are somebody's lesson, a send with pins
on it takes the file route, exactly as too much ink already does. Silence
would have been the bug: markings arriving with the notes missing, and nothing
anywhere saying why.

### "Nothing written on this score yet"

Said to a teacher who had typed three notes and drawn nothing, because
"no strokes" and "nothing here" were the same sentence before this. They are
not any more.

## 2026-12-18c — one list of people

There were nearly two, in the same panel:

    Send my markings to      christina · caleb
    Sharing this iPad        (folders)

Both lists of names, both in Setup. The first person to see them put a name
in one and expected it in the other — reported as *caleb 추가함* on a device
where caleb was now a mail recipient and not a folder, which is not a thing
anybody meant to express.

A teacher's pupils are both. So there is one list.

### No switch, because a switch is the same question asked twice

The obvious shape was a person with a tick for "keeps notes here". That is a
control somebody has to understand and then set, on a panel whose whole job
is to be set once and forgotten.

Instead both uses are implied by what is already true:

- **a person with an address** can be sent to;
- **a person picked in Score** is whose record is being written.

Most people are one or the other and never find out there was a choice.

### A folder is made on the first pick

Not when the person is added. Most names on a pupil's list are their teacher
— somebody who is only ever sent to — and a folder for each of them would be
a storage prefix nothing ever writes under. `pickPerson` makes it the first
time somebody is actually at the stand, and the person carries the id from
then on.

### Yesterday's folders join the list

Folders were their own records for two releases. A teacher who named three
pupils yesterday must not open today with the chooser empty and their records
apparently gone. `loadFolders` matches them into the list by name, keeping
their id, so what was written under them is still theirs. Removed:

    FAIL removing the person in hand leaves nobody selected
    FAIL their folder goes with them — one list, one removal

### One removal

The × on a person takes their folder with them. The scores stay — they are
shared — and so does what was written, unreachable but not destroyed.

### Two messages were about to share one element

`#peopleNote` carries the reason a name was refused. The standing line about
what the list is for was written into the same element, so each wiped the
other depending on which ran last. It has its own line now.

That is the quiet kind: nothing throws, nothing is red, and a refusal simply
does not appear on the one occasion somebody needed to read it.

## 2026-12-18d — removing somebody could put them back

> 3번 caleb고르고 메모 everyone으로 돌아오면 메모남아있음

The scoping was sound — but every test of it drove the chooser from code, and
the fourth time that is the same mistake there is no excuse left. So the
chooser is tapped now:

    ok   tapping the chip picks them
    ok   and their record opens empty: []
    ok   what is written there is theirs
    ok   tapping Everyone comes back out
    ok   and caleb's note does not come with it: ["everyone's own note"]

It passes. The likely reading of the report is the last line: what is under
Everyone afterwards is **Everyone's own earlier note**, which from the outside
is indistinguishable from a leak unless the text is read rather than counted.
That is why the assertion says so in as many words.

### But the tapping found something else

Removing a person failed about one run in three. The handler fired
`removeFolder` without waiting and emptied the people list synchronously —
and `removeFolder` reloads the folders, which is where a folder with nobody
in the list is matched back in by name. So a removal could see the person
gone, the record not yet deleted, and **put them back**.

One in three is the worst rate there is: often enough to happen to somebody,
rare enough to be called a glitch and never reported.

### And then I made the test flaky in a new way

With the list emptied first and the folder removed after, the test's wait —
on the people list — was satisfied while the half being checked was still in
flight. Same failure, opposite cause, and it looked identical from the
outside.

Four this week, all one mistake:

| | what it skipped |
|---|---|
| `#folderRow` hidden inside a shut panel | asked the CSS, not the element |
| `makeFolder()` called from the test | skipped the button that makes one |
| waited on `folders.length`, checked the screen | waited for something near it |
| waited on the people list, checked the folder | waited for the half that finishes first |

**Wait for the thing you are about to check.** Not for something that
happens near it, not for something that happens before it.

## 2026-12-18e — the pen belongs to the person too

> 펜으로 메모한건 사람에 관계없이 계속 남음

It did. `2026-12-17i` scoped the pins and the recording, and said so in a
section headed *what is scoped, and what is not* — which listed the search
words as the thing deliberately left out and **never mentioned the ink at
all**. Not a decision made and lost; a decision never made.

And the ink is the half somebody notices first. A teacher circling a bar in
red is the commonest thing that happens to a score in a lesson. Scoping the
pins and leaving the ink was half a feature wearing the other half's name.

    FAIL and no ink of anybody else's on their copy: ["#111111"]
    FAIL nor does caleb's red: ["#111111","#d4303a"]

`INK_OF` takes the folder prefix now, exactly as `CUES_OF` does, and a device
that has never named anybody reads the key it always read.

### Switching person redraws

`pickFolder` reloaded the pins and left the ink on screen. Two scopes, one
page, and the stale half is the visible one — the pins are small blue discs
and the ink is a red circle across the stave.

### The folder state moved to the top of the file

`INK_OF` is two hundred lines from the top and `inFolder` was at eighteen
hundred. It is only called at runtime, so nothing was broken — but this is
the fifth dead-zone-shaped thing this week, and the rule written down after
the third one says state goes up. It went up.

### What is still not scoped, on purpose

The search words for a piece. What a score is *called* is not personal, and
two pupils searching for the same Menuet should not each have to retype it.
Written here because the last time this list was incomplete, the gap was the
whole bug.

## 2026-12-18f — two offers, and room to write

> 여기에 리스트가 너무 많이 나오지말고 제목과 작곡가 및 연주자 모두 포함하는걸
> default로, 없으면 제목만 나오게 옵션은두개면 충분

Six lines sat under the search box:

    From the page: Joy to the World
    With the credit: Joy to the World Music by
    Also on the page: MBC Carols 2024 arrangement
    Also on the page: George Frederic Handel,
    Also on the page: Words by
    Search without leaving — add a YouTube key

Three of those are one credit sawn into pieces by the engraver's right
margin. The page says who wrote it over three right-aligned lines, and every
line became an offer.

### The box holds the title and whoever is named with it

`Joy to the World George Frederic Handel`, which is the search somebody would
type. The title alone finds a thousand carols.

`creditNames` strips the label off each credit line — "Music by", "arr." —
drops what is left if it is nothing, and keeps the rest. Capped at 70
characters, because a query carrying four arrangers' names finds nothing.

### A line has to read as people

Any line at the top used to qualify, which put *oPage test fixture —
generated by tools/make_fixture* into a search. A name line is mostly words
that do not begin with a lower-case letter; a sentence is mostly words that
do. Hangul and the other uncased scripts pass by construction, which is the
point — capitalisation is a Latin habit and a composer is not always English.

Also out: anything with a path, an address or a four-digit year in it, and
anything ending in "arrangement" or "edition". A credit naming people does
not end in those words.

And a name identical to the title is not a credit: a page whose second line
repeats its title gave `Menuet in G Menuet in G`, which finds nothing and
reads as the app stuttering.

### Two offers, deduplicated against each other

The ways the box can be wrong are: the names narrowed it to nothing, the
title came out as nonsense, or the page gave nothing worth having. One line
each, two at most.

They are checked against each other as well as against the box — *Just the
title: Menuet in G* beside *Also on the page: Menuet in G* is one answer
wearing two labels.

### Picking one searches for it

> 밑에서 선택하고 위에서 한번더 search하는건 비효율적

Right. Choosing below and reaching back up to press Search is two taps for
one decision, and the decision was made by the tap that got here.

### Room to write

> 타이핑하는 또는 writing하는 박스가 너무작음

88 pixels is three lines, which is a box that says *a few words* to whoever
opens it — and a teacher writing a sentence about the left hand watches it
scroll out of sight while typing. It is 200 now (140 on a phone held
sideways), the pad is 240, and the three tabs dropped from 40 to 32: choosing
which kind of note this is happens once and takes a second.

The card is capped at the viewport and scrolls inside itself, because the way
this goes wrong is that Pin ends up below the bottom edge where no amount of
writing gets it back. Measured on a phone, a tablet and a phone on its side.

### I cut three functions out of the file doing this

`showHits`, `sayFind` and `useHit` sat between `showFindFrom` and
`searchYouTube`, and a replacement that spanned from one to the other took
them with it. Then the same again for `ytKey` and `showKeyRow`. The app threw
at startup and `window.__autopage` came back half-built.

Replacing a span between two landmarks assumes nothing lives between them.
Three things did. The syntax check passed both times — a file missing a
function is still a valid file, and only running it says otherwise.

## 2026-12-18g — four things, one row

> 메모랑 잉크랑 음성녹음, 링크까지 에디트 하는걸 한자리에 넣어서 일괄성을
> 살리고 싶어

Four things can be left on a spot: a sentence, a shape, a few seconds of
playing, and a recording to listen to. Three of them were a row of tabs. The
fourth was behind a line of small text reading *or pin a moment of a
recording*.

So three were a choice and the fourth was a secret — and the card said, by
its shape, that pinning a link was a different kind of act from the others.
It is not. **Link** is the fourth tab.

Two were offered — {memo, ink} and {voice, link} — if four would not fit. They
fit: 84 pixels each on a 412px phone, one row at every size measured.

### What the shape was hiding

`linkBitsOpen` was a flag with its own control. It is `memoKind === "link"`
now, which is the same thing every other panel already was, and one less
piece of state that could disagree with what is on screen.

### An address typed on one tab survives finishing on another

The save read the link only while the link half was showing. With a fold that
was almost true — the fold stayed open. With tabs it is plainly false:
somebody types an address, goes back to Type to add a sentence, presses Pin,
and the address was never read.

    saved: { url: 'https://www.youtube.com/watch?v=zzz', memo: 'and a sentence' }

Going back to add a sentence is not changing your mind about the address.

### A pin opens on what it holds

A pin carrying only a link opens on Link, the way one carrying only a drawing
opens on Write. It used to open on Type with the link folded away below.

### Seven test files reached for the control that moved

Every one of them clicked `#linkToggle`, four of them behind
`if (await p.isVisible(...))` — a guard for a control that came and went.
The tab is always there, so the guards went with the thing they guarded.
A guarded click is a click that silently does nothing on the day the
selector stops matching.

### And three of them were wrong in a way the guard had been hiding

Not just the selector. With a fold, "open the link half" was safe to call
twice — the fold stayed open. With a tab it is not: pressing the tab again
redraws the panel, which puts *Change the recording* back in front of the
address box and undoes what the caller just did. One helper now checks
whether the panel is showing before it presses anything.

Two more were order, not repetition: a test pressed *Change the recording*
and then picked the tab, which redrew over it. And `pinIt` typed a note into
a card that had opened on Link, because the pin it was editing held only a
link — which is the new behaviour working, landing on a test that assumed
every card opens on the keyboard.

Four failures, one cause: **a fold forgives being opened twice and a tab does
not.** The guards had been absorbing that difference for two releases.

## 2026-12-18h — the recording travels beside the markings, not inside them

> 음성녹음도 유투브링크처럼 다른 곳이랑 연결하는 방식이 가능할까 … 실어
> 보낼때 녹음 위치는 보내되 음성파일은 따로 보내는게 좋겠는데

Right, and for the reason given. A take is a few hundred kilobytes of audio.
Packed into the markings file it *is* the markings file — two kilobytes of
real information wearing a megabyte, and a share sheet that refuses the lot
because of the half nobody asked about.

So the file carries what a take **is** — which pin, when, how long, who — and
the audio travels as its own file in the same share, named `take-<id>.<ext>`
because a file name is the only part of a shared file that survives the trip
intact.

    ok   the take travels as a reference: 1
    ok   and no audio in the markings at all — 365 bytes
    ok   the sound goes as its own file: 1

### Either half can be first, and either can be missing

A reference with no sound is drawn as what it is — *0:08 · no sound yet* —
rather than left out. Left out, it is a recording the sender believes they
sent. Tapping it says who made it and that the file did not come.

A sound whose reference has not arrived is kept, not dropped: the markings
may be in the next message.

And when the share sheet will not carry the megabytes, the markings go alone
and say so, rather than arriving as names with no sound and no explanation.

### One correction

The limit is thirty seconds, not a minute, and it was never a technical
ceiling: 22 KB a second measured on an iPad, six takes to a pin, so three
minutes would have been twenty-four megabytes on one pin. That arithmetic is
about *storage*, and it has not changed. What has changed is the arithmetic
about *sending*, which is where the ceiling was really felt.

Takes are signed now, like notes are. A recording that arrives unattributed
is a voice on a bar with no name on it, and on a pin two people have both
played into that is the only thing worth knowing about it.

### Two hours on a bug that was not there

`takesFor` returned nothing for a take that had just been written. I worked
it through: a raw index query found it, the app's own call did not, nothing
threw, and the error path swallows into an empty list. I concluded `dbDo`
resolved on the request rather than the transaction commit, wrote the fix and
the paragraph explaining it.

It was my test. The debug surface already exposed
`takesFor: (pinId) => takesFor(state.scoreId, pinId)` — one argument — and I
added a second `takesFor` key above it, which a later duplicate key in an
object literal silently overrides. So `takesFor(scoreId, pinId)` ran as
`takesFor(scoreId, scoreId)` and correctly found nothing.

The `dbDo` change is reverted. Resolving a write on the request rather than
the commit may still be worth changing one day, but the evidence for it was
my own mis-call, and altering how every write in the app settles on a hunch,
in the same release as a feature, is how the next bug gets made.

**A duplicate key in an object literal is silent, and the later one wins.**
That is the third thing this week that was quiet rather than wrong: two
messages sharing one element, a guarded click that stopped matching, and now
this.

## 2026-12-18i — the link first, the search last and blank

> youtube링크를 줄때 링크 먼저, 서치박스는 마지막에 없으면 blank상태로
> 서치하도록

Measured before changing anything, because half of it was already true: the
Link tab reads address → paste → moment → search → Pin. The search was
already last.

Two things were not.

### "Start at" was above the thing it was the start of

On a score that already has a recording the address box is folded behind
*Change the recording* — and `#linkAt` sat above that button. So the card
read *Start at 1:47* first and what it was the start of second.

The link is the subject; the time is a detail of it. `#linkSwap` and
`#linkFind` moved above `#linkAt`. On a score with no recording yet nothing
moves at all, because those two are hidden there.

### The box opened full

In Setup the box is about the score, so it opens with the score's name in
it: somebody who went looking for a recording of this piece has already said
which piece.

In the pin card it is about *this bar*, and what is being searched for is
usually not the title. It opens empty now, with the title one of the two taps
underneath — and those search as soon as they are pressed, so nothing is lost
by starting blank.

    ok   the box in the card opens empty, not full of a name to clear first: ""
    ok   with the title one tap underneath: ["Just the title: Menuet in G", "The file name: 01 BTMV Gmaj FINAL(2)"]
    ok   the box in Setup is about the score, so it still opens with it: "Menuet in G"

**A box that opens full is a box to clear before typing.** That is one more
action than typing into an empty one, and it is paid every single time by
everybody who wanted to search for something else.

### Order, asserted rather than described

The test reads the positions off the card rather than trusting the markup:
the address above the search, the moment between them, the search just above
Pin. Markup order and screen order are the same thing right up until
something is hidden, and in this card three of the controls usually are.

## 2026-12-18j — the key is on the screen

> 잠깐 키바꾸는거가 안보이는데?

Measured, at a phone's width, with the key row unhidden:

     0 scores → key  582.. 624   panel shows 440..846   ON SCREEN
     8 scores → key 1429..1471   panel shows 241..846   *** OFF SCREEN ***
    12 scores → key 1949..1991   panel shows 241..846   *** OFF SCREEN ***

Off the bottom from **eight** scores — 583 pixels past what the panel shows,
where the search box took twelve to get there.

### This was written down two releases before it happened

`2026-12-17c` moved the search box above the list for exactly this reason,
and that entry ends:

> `#keyRow` and `#thumbsField` are both still under `#recentPanel` and have
> exactly this exposure. Neither has been reported, so neither is moved.

That was the wrong call. The reasoning — do not move what nobody has
complained about — is right for a *guess* about what somebody might want. It
is wrong for a measurement that has already been taken. The cost of moving
two elements was a line of markup; the cost of not moving them was somebody
losing the key control for a day and a half.

**A fault you have measured is a fault, whether or not anybody has reported
it yet.** Report-driven is the right way to find them and the wrong way to
decide which to fix.

### Reading order

The panel now reads: who is at the stand → what has been said on this score →
the key → the search → the other scores. Everything about the score in front
of you comes before the list of the ones that are not.

The key is above the search because it is reached while playing, where the
search is occasional.

### Three comments had come unstuck from their elements

Moving blocks around over several releases left the "Finding a recording"
comment sitting above the folder row, describing an element thirty lines
further down. They travel with what they describe now. A comment that has
drifted is worse than none: it is a confident description of the wrong thing.

## 2026-12-19 — the hand loop was never measured

"여기서 thums up안 먹는데?", then "코드만 있는 악보도 안되고 있음", then
"체크되어 있음". A thumb that did nothing on two kinds of score with the
setting already on.

The pipeline turned out to be wired correctly: ticking the box loads the
model, arms the loop, and frames travel from the camera to the decision —
checked end to end in a real browser, including the path everybody takes on
every day after the first, where the box is remembered as checked and so
fires no `change` event and the camera opening is the only thing that can
start it.

What was wrong was underneath. The hand recogniser had a timer of its own,
so two MediaPipe graphs read the same video on the same thread whenever they
fired together, and the face loop — the work this app exists to do — fell
from 29 frames a second to between 13 and 17.

### The measurement that was watching for exactly this had been empty

`thumbs-cost.mjs` existed to catch this. Its comment said the right thing:
"a second vision model on the same video could quietly halve it". It then
loaded `menuet-in-g.pdf`, which has no chord symbols — and the hand loop
returns at its own `!firstChord` guard before the recogniser is ever asked
to look. It measured, truthfully and for three releases, the cost of a
recogniser that was created and never used. It reported almost nothing.

The comment beside `HAND_FPS` said "the cost is measured in thumbs-cost
rather than assumed". It was assumed. The sentence was the kind that stops
anybody checking.

**A test that sets something up and never makes it work measures the setup.**
The fix was to run it on a score that has chords, and to count the frames the
recogniser actually read — `thumbsOn` says only that the box is ticked, and
`watching` says only that a timer was armed. A count of frames is the one
thing that cannot be true while the loop sits idle.

### One pass per tick

The hand now takes every third face slot instead of adding a pass alongside
it. Total vision work is bounded at one frame per tick; the face is read
about 17 times a second rather than 13, the hand 8 to 10 as before, and
neither waits on the other.

The test asserts the ratio, not the rate. The hand rate over the face rate is
one half when the hand takes a slot and 0.60 to 0.75 when it has its own
timer — and a ratio reads the same on a busy machine and an idle one, where
the same build measured twice on this one came back 23 points apart.

### What is still owed

Interleaving got the face loop to about 17 frames a second, not the 20 the
arithmetic promises: a hand pass costs roughly twice a face pass, so it
overruns its share of the tick. The page turn counts its hold in *frames*
against a hard-coded 30, so at 17 a tilt held for 300ms needs 530ms of
standing still. Counting that hold in time rather than in frames is the real
fix and is left for its own release, because it is the core of the page turn
and this one was chasing a thumb.

Recorded here rather than left in a terminal, by the rule two entries up: a
fault you have measured is a fault whether or not anybody has reported it.

### The ticked box that said nothing

`setThumbs` cleared the progress line on success, and `startHands` returns
quietly when the camera is not up yet. Between them, ticking the box before
opening the camera gave a ticked box and no word of any kind — the third
outing for "I ticked it and nothing happens". It now says the thumbs are on
and start when the camera does, which is true and is a wait rather than a
failure.

### The fifth and sixth of these

Every thumb assertion in the suite hands readings to `handSignal` directly,
which is right for testing the holding and the latching — a thumb cannot be
held up to a headless camera. But it meant nothing had ever gone the way a
player goes, and that is now two faults found in that gap. Added to the table
of tests that reach past the way somebody uses the thing:

| what the test did | what nobody was testing |
| --- | --- |
| handed readings to `handSignal` | the camera ever reaching it |
| set the thumb loop up on a chordless score | the loop doing any work at all |

A load-time fault nearly went out with it: the new derived constant read
`GESTURE_FPS` from 600 lines above where it is declared, which throws in the
temporal dead zone on the first line of the file. `node --check` passes
that — it is a syntax check — and only opening the page shows it. Third time
this week that `node --check` has said yes to a file that cannot load.

## 2026-12-19b — "no hand" was the answer, and it was not enough

"한번됐었는데 그 이후로 안됨", with a full diagnostic dump. The decisive line:

```
hand  no hand
```

The loop was running on the phone and reaching the decision every frame, so
the release above had done its job. Two hypotheses died on that one line:

- **the latch is stuck.** It is not: the `"no hand"` path is the path that
  sets `thumbWhich = 0; thumbLatched = false`, so the latch clears on every
  frame with no hand in it. Worked-once-then-never is the classic signature
  of a latch that cannot clear, and this time it was not one.
- **the key hit a limit.** `setKeyShift` wraps mod 12 and deliberately has no
  edge to stop at.

And `"no hand"` is specific: a hand found but not called a thumb reports
`None 0.90`, and a weak thumb reports `Thumb_Up 0.42 — needs 0.7`. Plain "no
hand" means zero hands detected. The recogniser was looking and finding
nothing where a thumb was being held.

### The reading that could not be taken

What the line could not say was *how long* it had been finding nothing. A
thumb held up for ten seconds and a camera nobody is sitting in front of read
exactly the same, so the one number that separates "move your hand" from
"this feature is broken" was the one number missing. It now reports the age
of the last hand and how many frames it has read.

**A readout that cannot distinguish the two explanations for itself is half a
readout.** This one was built, two releases ago, precisely so that "I ticked
it and nothing happens" would be answerable — and it answered it down to the
last question and then stopped.

### Framed for a face, not for a hand

The camera is positioned for a face at arm's length on a music stand. A thumb
raised at chest height, where a thumb naturally goes, is not in that picture
at all — and nothing anywhere said it had to be. The setting now says where
to hold it, under the box and only once the box is ticked: that sentence is an
answer to a feature doing nothing, not another paragraph in front of somebody
deciding whether to switch it on.

MediaPipe's 0.5 detection defaults assume a hand held up to a webcam, so they
are loosened to 0.3 here. Being generous about *finding* a hand costs nothing:
the gesture itself still needs 0.7 and still has to be held for a third of a
second, and those are the guards that stop a hand passing through the frame
from rewriting every chord on the stand.

### If it is still blind

The phone is SamsungBrowser 31, and `baseOptions` names no delegate, so
MediaPipe takes the GPU where it can. A GPU path that serves the face graph
and silently returns nothing for the gesture graph would look exactly like
this. If the next reading still says `none yet in N reads` with a thumb well
inside the frame, `delegate: "CPU"` for the hand is the next thing to try —
written down here so the next person does not have to re-derive it from a
dump.

## 2026-12-19c — the key was never being found

"이걸왜원키를 F로알고있지? 샵이나 플랫을 가지고 키 찾을수있나?" — about a
Joy to the World printed in C, reported as F.

The app was not finding the key. It was taking `found[0].text` — the first
chord symbol in the PDF's **text stream** — and calling it the key. Two
separate faults sat on top of each other:

- `findChords` never sorted. The chord nearest the top of the content stream
  is not the chord nearest the top of the page, and on this carol the
  generator wrote an F from further down before it wrote the printed first C.
- Even the right first chord is a guess. `spelling()` said so in as many
  words: "the first chord of a worship chart is the key often enough to be
  worth more than asking." Songs open on IV and on vi constantly.

### The key signature cannot be read, and does not need to be

The question was the right one — sharps and flats *are* the key — but a key
signature is drawn as glyphs in a music font, and a music font in a PDF
arrives in the text layer as private-use codepoints with no ToUnicode map.
The title scan hit the same wall months ago.

The chords carry the same information, because they are what the accidentals
are **for**. This carol prints C F G Am7 Dm: every chord of C major, and not
F major, where that G would have to be a Gm. So all twenty-four keys are
scored on how much of the chart each explains, and the best explanation wins.

A chord from outside the scale scores nothing rather than scoring against the
key — real charts borrow, and one bar should not rule a key out. A root in
the scale with the wrong quality still scores something, because a key that
gets the root right is closer than one that does not. Sus chords and bare
fifths name no third and are made to vote for neither.

### The tie that fed both sides of itself

A major key and its relative minor own the same seven chords, so nothing in
the set can tell C from Am; only where the chart starts and ends can.

The first attempt weighted the first and last chords more heavily and did not
work, for a reason worth keeping: in "Am F C G Am" that made the Am heavier
in C major and in A minor **alike**, since both own it outright. The evidence
meant to break the tie was being fed to both sides equally, and the tie
stood.

It is credited to the candidate instead — does the chart begin and end on
*this* key's own tonic — which is a question the two answer differently.

**Evidence that both hypotheses explain equally well is not evidence.** It has
to be asked in a form they disagree about.

### `firstChord` is now `keyChord`

Seventeen uses, renamed. It had stopped being the first chord, and by the rule
written down two days ago — a drifted comment is worse than none, being a
confident description of the wrong thing — a drifted *name* is worse still,
because every reader meets it before they meet the comment.

## 2026-12-20 — the box was the first offer, wearing a text field

"현재 박스에 채워져있는거가 제일먼저 / 링크에 title 파일네임이 그다음에 /
search without leaving 필요없고 / 모든게 없으면 맨밑에 서치박스"

The search had three parts stacked in the wrong order: a text box holding the
app's own recommendation, a line of one-tap alternatives under it, and under
*those* a standing offer to go and make a YouTube API key.

The box was never a question. It was the first answer, put in a field that
asks to be read and edited before anything will happen — and the alternatives
beneath it were offered as corrections to a thing that had not yet been
proposed. So the recommendation becomes the first row of the same list,
unlabelled because it is the recommendation rather than one of the
alternatives, and everything under it is a way of saying "no, narrower" or
"no, wider".

### What the box is for now

It stays, at the bottom, under whatever there is to tap — and it is empty.

The first attempt hid it whenever there were offers, reading "모든게 없으면
맨밑에 서치박스" as a condition on the box existing. "맨밑에 서치박스는?" came
back, and the plainer reading is the right one: the offers first, and under
them the box, for when none of them is what you wanted.

Hiding it was wrong on its own terms anyway. A score whose title did not come
out right is exactly the score somebody needs to type for — and that is also
the only score the hiding rule would have shown the box on. Every score that
scanned well, which is most of them, would have lost the ability to search for
anything else.

What was actually wrong was never that the box existed. It was that the box
was *pre-filled* with the app's own recommendation, which made it an answer
dressed as a question, and sat *above* the alternatives, which made them
corrections to something not yet proposed. Empty and underneath, it is a
question again.

**A control whose value you already chose is not an input.** It is output with
a cursor in it. Emptying it was the fix; removing it was overshooting.

### The key went with the box

The API key is what makes results appear in the panel instead of in YouTube.
Above the offers it was a chore standing in front of somebody who only wanted
to tap the title — and the thing it improves is the search the offers could
not make. So it keeps the box company and appears exactly where the box does.

Nothing breaks without it: a tap opens YouTube, as it always did. That is why
this could move at all, and it is worth being explicit that the door was
*moved* rather than removed — the folder feature shipped with no door at all
two weeks ago and that lesson is two entries up.

### The middle dots

The offers were run together on one wrapping line with " · " between them. On
a phone that puts the separator at the end of a line and the next offer at the
start of the one below, where it reads as a stray mark rather than as a
choice — which is exactly how it looked in the report. They are a column now,
and tall enough to hit without aiming, being the main way into a search rather
than a footnote under one.

### Sixteen tests were testing the box

`#findBox` was standing in for "the search is on screen" in six places, and
for "a search can be typed" in four more. The first six now ask about
`#findWrap`, which is the thing that is actually shown and hidden; the other
four moved into the pin card, which is where a typed search now happens.

Six more asked what the box *opened with* — "and it is what the box opens
with", "tapping one puts it in the box" — which was the whole of the old
design stated six times over. They ask for the first offer now. That these
were the assertions that broke is a fair sign the change was the real one:
what the player is shown first is the thing that moved.

That is the same lesson again, from the other side: these tests were not
reaching *past* the way somebody uses the thing, they were pinned to the way
somebody used to. A test that names the element rather than the intent has to
be rewritten every time the intent finds a better element — which is a cost
worth paying for, not a reason to leave the element where it was.

### A test that raced the thing it was measuring

`hand-real` went red once in a suite run and passed every time it was run on
its own, which is the shape of a thing worth not calling flaky. Tracing its
timeouts found a real race, and one I had written: the test unticks the
thumbs box to check the hint goes away, and unticking *closes the
recogniser*. Re-ticking is therefore a second 8MB download — and the test
then waited on `thumbsOn`, which `setThumbs` assigns before it asks for the
model at all. The eight seconds of cost measurement that follow could be
eight seconds of a hand loop that had not started.

It waits for `watching` and for a frame now. The same download has been timed
at 1.0s and at 20.2s on this container within the hour, so the waits that are
genuinely network-bound are given two minutes rather than one.

**A wait on the flag that starts the work is not a wait for the work.**
`thumbsOn` means somebody asked; `handReport === "watching"` means it is
happening.

## 2026-12-20b — two things that said more than they needed to

"Hold the thumb up beside your face까지만 넣어도 충분" and "send as s file밑에
설명등 싹 삭제. 그게맨마지막줄에 오도록".

The thumbs note was three sentences: where to hold the thumb, why (the
camera's framing), and that a hand passing through is not a request. Only the
first is an instruction. The second explains a mechanism to somebody who can
simply be told where to put their hand, and the third describes a guard that
works whether or not it is read — the hold is enforced in code, so saying it
only warns people about a thing that cannot happen to them.

Under **Send as a file** were two sentences on why a file has no link in it
and an email can only carry markings as a long line of characters. That is
the reasoning *behind* having two buttons, written out underneath one of
them. It belongs in this file, where it already is.

**The reason a thing is built that way is not instructions for using it.**
Both notes were explaining a decision to the person living with the result.

The button is last in Setup now, and the only thing under it is the line that
says what just happened — which is empty until something has.

## 2026-12-20c — a third of the page could not take a hold

"2페이지 왼쪽부근에서 홀드 해도 메모가 안올라옴 어떻게 위치에따라 메모가
안올라올수있지"

The second half of that is the right question to ask of it. From the outside
there is nothing in the left margin to explain it: the paper is as blank there
as anywhere else, and a feature that works in one patch of identical-looking
page and not in another has no honest story to tell.

The margins that turn pages are `<button>`s — 15% of the width each and never
less than 64px — and they sit *beside* `#pageClip` rather than inside it. The
long press was listening on `#pageClip`. A press in a margin was therefore
never seen by it at all, and nothing anywhere said so.

On the phone this was reported from, 412px wide, that is 64px a side: **128
pixels, nearly a third of the width, in which holding did nothing.** The
middle worked, which is why it took this long to notice — and why it was
reported as being about page two, which had nothing to do with it.

### Both halves of the fix

A long press in a margin is still a click on that button when the finger comes
up, so the page would have turned out from under the card that had just
opened. That failure is quieter than the first one: the pin is made, on the
right spot, on a page you are no longer looking at. The click is suppressed
when the press has already opened something.

### The assertion that would have caught a half-fix

`press-margins.mjs` checks the card opens at 0.02 and 0.98 of the width, that
the page does not turn, and — the one that matters — that the pin lands at
x=0.04 rather than clamped to the edge of the part that used to listen. A
margin press quietly snapped to 0.15 would satisfy every other check in the
file while putting the pin in the wrong place.

**A region that is invisible is a region nobody will think to mention.** The
report could only say "near the left of page 2", because that is all there was
to see; the explanation was a button with no face on it, sitting where the
paper looked like paper.

### It had been written down in a test for two months

`cue.mjs` asserted the opposite of this fix, under a comment that said why:

> The page-turn zones are full-height columns down both edges, so a press
> there belongs to them and a pin cannot be put in the outer sixth of the
> width. **Worth knowing rather than discovering:** a label hard against the
> left margin has to be pinned a little inboard of itself.

It was discovered. The test was not asserting that the behaviour was right —
it was pinning down a limitation so that it would not change by accident, and
it did that job perfectly while the limitation sat there.

Two months ago the key row was found to be off-screen from eight scores up,
having been *measured and recorded two releases earlier*, and the rule written
then was that a fault you have measured is a fault whether or not anybody has
reported it. This is the same rule with a sharper edge on it: the fault was
not merely measured, it was **encoded in a passing test**, which is the most
authoritative-looking place in the repository to leave something broken.

A test that records a limitation should name it as one. "Does not ask for a
recording" reads like a decision; "cannot be put in the outer sixth of the
width" is the same sentence admitting it is a defect, and it was sitting in
the comment directly above.

## 2026-12-20d — the loop panel explained itself to itself

"passage필요없음 start the loop버튼 밑에는 아무말도 쓰지마"

Under **Start the loop** sat this:

> 4 bars, 60 to 100 BPM in steps of 4: 44 goes. Kept with this score.

Every number in it is one of the four rows directly above it. The only thing
it added was the multiplication, and nobody has come to this panel to be told
how many goes 44 is before they have played a note. It was the plan, read
back, in a form that has to be checked rather than seen.

Under *that* was the history of other passages, and above everything a
**Passage** field to name what was being worked on. The name existed to label
that history — without it a record said "four bars" and not *which* four. With
the history gone the name labels nothing, and asking somebody to type one
before any sound comes out is a form to fill in on the way to practising.

### The record is not the display

The sessions are still written. The comment above the storage makes the case
and it still holds: a plan is set again in ten seconds, and what tempo a
passage was got to over a year cannot be got back.

**Taking a display away is not the same decision as throwing the data away**,
and conflating them is how a feature removal quietly becomes a data loss.
`loopSessions` still reads them, the test still checks a finished loop and an
abandoned one are both recorded, and a session written back when passages had
names still reads back with its name on it.

What went with the display: `showLoopLog`, `passageOf`, `UNNAMED`, `dayOf`,
the datalist of names used before, and the `loopName` handler. Leaving them
would be a history nothing can show and a selector for a field that is not
there.

## 2026-12-20e — a remark about the file, under a button about a person

"2 pages no stave등 send as a file이후에 쓰지말라고" — the second time of
asking. `2026-12-20b` took the explanation out from under **Send as a file**
and moved the feedback line above it, and left the status line sitting after
all of it:

> 2 pages. No staves found — this looks like a scan.

Both halves had stopped earning their place.

The page count is answered by turning the page. And "this looks like a scan"
is a fact about the file, parked under a button about sending markings to a
person — the one place in the panel where it changes nothing. Where it *does*
change what somebody can do, it is already said: the search offers explain
that there is no title to be read when the page is a picture of a page.

**A fact is not information where it cannot be acted on.** The same sentence
is worth printing next to the search, which it affects, and worth nothing
under the send button, which it does not.

### What this was not

`#setupStatus` is not the diagnostics block. That is `#diag`, built
separately, and it is untouched — it is the thing that has solved four faults
this week by being pasted into a message, and removing it to satisfy "nothing
after the button" would have been reading the instruction past what it says.
Worth checking rather than assuming: the two look alike in a screenshot, and
one of them is the only instrument this app has.

### The labels had been carrying nothing

"pdf copy for anyone은 뭐고 send as a file은 뭐야" — asked the same day the
explanation under the second one was removed, which is the fair test of
whether it was explaining anything useful. It was: just not there.

The paragraph said the true thing in the wrong place. Two sentences of
file-format reasoning under one of the buttons is a footnote nobody reads
standing at a stand; the distinction belongs in the labels, because the labels
are what somebody is comparing when they decide.

| was | is |
| --- | --- |
| PDF copy, for anyone | **PDF with my writing, for anyone** |
| Send as a file | **My markings, for Volti** |

They read as a pair now, and the one word that separates them — who can open
it — sits in the same place in each. "Send as a file" described the *mechanism*
and named nothing a person chooses between: both of them are a file.

What each actually is, which is now derivable from four words instead of two
sentences: the PDF is the score with the pen strokes drawn into it and the
chords transposed, flat, openable by anyone, and impossible to reply to. The
markings file is the strokes, the typed notes, the pin conversations and the
recording links on their own — a couple of kilobytes, meaningless outside
Volti, landing on the other person's own copy of the score, and answerable.

**A label that names the mechanism is not a label.** "File" is true of both;
"for anyone" and "for Volti" is the choice being made.

## 2026-12-20f — the save dialog was standing in front of the share sheet

"pdf copy를 했으면 pdf를 보내야하는데 저장이 나오고 아무것도 작동을 안함"

Tapping **PDF with my writing, for anyone** opened a Save-to-Drive dialog and
never offered to hand the file to anybody.

`handOver` tried `showSaveFilePicker` first and the share sheet only if there
was no picker. That order was written when a save picker meant a desktop —
where there is usually no Web Share at all, so which went first never showed.
Android browsers have the picker now, and the order started to show.

A sheet can save: Files and Drive are in every share sheet on a phone. A save
dialog cannot send. **Where a device offers both, the one that can do both
goes first.**

### The test had arranged for the bug to be impossible

Two tests covered this call, and each of them takes one of the two routes
away:

```js
const picker = window.showSaveFilePicker;
delete window.showSaveFilePicker;   // "the route an iPad takes"
```

With the picker deleted the sheet is reached and the assertion passes. With
the picker present — which is every Android browser now, and was the thing
being reported — it never gets there. Neither test was wrong about what it
checked; between them they left the only configuration that matters on real
devices untested, which is the configuration where *both* exist.

**Two tests that each remove one of the two things cannot see which one
wins.** The new assertion offers both and checks the sheet takes it.

### And the button it was pressed on said nothing

`saveMarked` is bound to the pen bar's PDF button and to Setup's. It put
"Saving…" on `el.saveMarkedBtn` whichever had been pressed — so pressing the
one in Setup looked like pressing nothing at all, which is half of "아무것도
작동을 안함". It uses the button from the event now, and puts that button's own
label back afterwards rather than the pen bar's.

## 2026-12-22 — the tuner comes back

"tuner 메트로놈 옆에 추가".

`tempo.js` has said what this is since the day it arrived: *"Ported from the
metronome app, minus everything that is not the click: no voice, **no tuner**,
no speed trainer."* The click earned its place by an argument that applies
word for word to the tuner — the tempo belongs to the song on the screen, and
a separate app cannot know which song that is.

### It names the note the way the chart spells it

The thing a separate tuner cannot do. A guitarist reading a chart the app has
transposed into Eb wants **Bb**, not A#, and the app already worked the key
out from the chords printed on the page. `noteFrom(hz, { flats })` takes the
same `spelling()` the chord painter uses, so the tuner and the chart never
disagree about what the note is called.

### The octave error, which is how a tuner is confidently wrong

Plain autocorrelation picks the *loudest* repetition, and on a plucked string
the loudest repetition is often twice the period — so the tuner says the
octave above and says it firmly. The method here normalises by the energy in
the same window and then takes the **first** peak that comes close to the
best rather than the best one, which is McLeod's answer: the first strong
repetition is the period and the rest are its multiples. Tested with a G3
whose fundamental is the quietest part of its own note.

### A ceiling that is too low does not reject, it lies

The first ceiling was 1300Hz, chosen as "above anything anybody tunes". A
2kHz tone then read **1000Hz** — because with the true period below the
shortest lag being examined, the first repetition still in range is the
doubled one. A range that stops below what somebody plays does not say "out
of range", it answers an octave down. The ceiling is 2100Hz, and the test
asserts an A6 reads as A6 rather than asserting that something above the
range is refused.

### What it costs the page turn

Measured, by the same counter the hand loop is measured with, because the
last thing added beside the face loop halved it: **30.2 fps against 30.3.**
One reading is 1.5ms and there are twelve a second — a rate picked from what
an eye can use while turning a peg, not from what the hardware would allow.

### The microphone is let go of

The click carries on behind a closed panel, because that is what a click is
for. The tuner stops: it is holding the microphone open, and a microphone
left listening behind the music is not a thing to find out about later.
Stopping also checks whether a take is recording first — the two share the
mic, and ending somebody's lesson to tidy up would be a poor trade.

## 2026-12-22b — everything on this device, in one file

"백업부터".

The markings are the only part of this app that cannot be got back. A score
can be opened again, a tempo set again in ten seconds, a key worked out from
the chords — but a year of a teacher writing on a pupil's music, and the
pupil writing back, exists nowhere else. It lives in a browser's storage, in
a tab, on a phone, and **browsers clear site data when they are short of room
without asking first.**

### "이걸 메일로 보내는데도 백업이 필요해?"

A fair question, and the answer is in `marksFile`'s own comment: *"never the
voice takes, which are megabytes… and never which folder it came from"*. What
gets emailed is **one score, to one person**: its ink and its pins with their
threads. It carries no recordings, no folders, no people, no per-score key or
tempo or search, no practice, and no record of which scores there were.

Forty scores would be forty emails and would still carry none of those. And
the failure mode is not a missing feature — it is that nobody emails
themselves every score every week.

### What is in it, and the one thing that is not

Everything: every key in localStorage, every record in every object store,
the PDFs included. Not the YouTube key — it is a credential, the file is
going to be emailed or parked in a shared folder, and a key that can be spent
is not markings.

**The packer is written against the kinds of value, not the shapes of the
records.** One that knows a score has `bytes` and a take has a blob is one
that silently drops the next field anybody adds — and the day that is
discovered is the day the backup is needed. It walks whatever it is given:
strings (the `scores` store keys a bare string under `last`), numbers, nulls,
dates, ArrayBuffers, typed arrays, Blobs, and objects and arrays of those.

Base64 is done in 32k chunks. `String.fromCharCode(...wholePdf)` is a stack
overflow on every engine, and it is one that happens only to the people with
something worth keeping.

### Restore fills gaps and never overwrites

The device in front of somebody is the one with their afternoon's work on it.
A restore that replaces everything to be thorough has destroyed the thing it
was run to protect. On an empty device — the case this exists for — there is
nothing to leave alone and all of it lands; the message says how many went
back and how many were already there. Running the same file twice puts
nothing back and says so.

A file that is not a backup throws rather than half-reading. **A restore that
half works is worse than one that refuses**, because the half it did is now
mixed in with what was there.

### The test that is the only one that counts

`backup-live.mjs` makes a device with a person, a pen stroke, a pin with
something said on it and a moved key; takes the backup through the button,
catching the file on its way out of the share sheet; **clears localStorage
and every object store**; reloads; restores; and asks for each of them back
by name. Everything else about backups — that bytes survive base64, that a
blob is still a blob — is arithmetic and is in `backup.mjs`.

## 2026-12-22c — the one-tap route switched itself off when the app became useful

"my markings for volti로 보내면 다운로드 해야하고 다운로드 한거 열면
업로드하라하고. 저번에는 링크열면 바로 됐는데… 전체적인 흐름이 너무 헷갈려.
아무도 이해못하는 흐름임."

Both halves of that were true at once, which is what made it incoherent from
the outside.

There are two ways markings travel, and `docs/server.md` has had the table
since the day they were built:

| | the sender | the recipient |
|---|---|---|
| **Link** (tap a name) | address filled in, a long body | **one tap** and it opens |
| **File** | a clean email | **four steps**: download, open Files, share, pick Volti |

Tapping a name sends the link. But one condition stood in front of it:

```js
const carries = file.cues?.length ?? 0;
if (to?.mail && !carries) {        // ← any pin at all, and no link is sent
```

The reason was honest — the wire format knows strokes and nothing else, so a
pin's conversation packed into it would not come out the other end, and
markings arriving with the notes missing are worse than a file somebody has
to tap twice.

**But the fix for "it cannot carry this" was to stop sending, rather than to
carry it another way.** Gzipped JSON was already in the file, as the fallback
for when the wire packer throws, and the receiving side already reads it:
`unsquash` has understood `p`, `z` and `b` all along.

So the one-tap route worked right up until somebody wrote a note on a bar —
the feature this whole app is for — and then quietly became the four-step
one. Measured on a real score: with a pin and a stroke the link is **499
characters** against a limit of 6000. It was never close to not fitting.

**Giving up in advance is not the same as not fitting.** The length check at
the call site was always there, and always said so when it fired. Nothing
needed deciding in advance.

### What is still four steps, and why

A file sent to somebody in a browser tab. Volti appears in a phone's share
sheet only when it has been added to the Home Screen — a share target belongs
to an installed app, which is a rule of the platform and not a choice here.
In a tab the only way in is the file picker, which is what "open it and it
asks me to upload" is.

That is the route for a person with no email address stored, and for markings
too big for a link. It is not the route for the ordinary case any more.

### Files name themselves

"학생별로 폴더가 있고… 대표 파일이름으로 곡과 날짜는 자동으로 부여되도록
해줘… 이름도 넣어줘."

```
menuet-in-g caleb 2026-12-22 markings.txt
menuet-in-g 2026-12-22 marked.pdf
volti backup jayden 2026-12-22.txt
```

The piece, who it is for, then the day. A folder groups by song and then
reads as a list of weeks, and nothing has to be typed — which is the only
reason a per-student folder works as an archive at all. A habit that needs a
file renamed every time is a habit that lasts a fortnight.

**Local day, not UTC.** `toISOString().slice(0, 10)` files a Tuesday evening
lesson as Wednesday east of Greenwich after dark, which is exactly where and
when lessons happen. The backup name had that bug from the day it was
written; it is the same `stamp()` now.

Who it is *for*, not who it is from: in a teacher's folder the sender is the
same person every time and says nothing, while the pupil's name is the one
thing that tells two files apart on their way through Downloads. The backup
takes the owner's name instead, because two teachers' backups in one shared
folder are otherwise the same file name on the same day.

**An absent name asks for nothing, not for a default.** `plainName` falls
back to "score" for an empty string, so the first go produced
`menuet-in-g score 2026-12-22 markings.txt` for a send addressed to
nobody — a file for a person called score. The fallback is a parameter now
and the person-shaped callers pass "".

### Does this make the backup unnecessary?

"그럼 백업이 필요없을것 같은데" — largely, and the instinct is right. A dated
file in the right folder after every lesson is a better archive than a
monthly button, because it is a habit attached to something somebody already
does. A backup nobody remembers to take is not one.

Two things it does not cover, written down so the choice is made with them
in view rather than against them:

- **the voice takes.** The markings file leaves them out on purpose and says
  so: "never the voice takes, which are megabytes". What accumulates in the
  folder is ink and the pin conversations.
- **the cost of coming back.** A folder of two hundred files is restored by
  re-adding every PDF and opening every file, one at a time. The backup goes
  back in one go.

So they are not substitutes: the folder is the record and the backup is the
quick way back. The backup button stays, and stops being the headline.

## 2026-12-22d — the link goes to a chat

"혹시 카톡으로도 보낼수 있을까."

Yes, and it should have been the first road rather than a second one.

A `mailto:` can only be mail. Mail is not where a teacher and a pupil talk —
here it is KakaoTalk, elsewhere it is something else, and a share sheet is
the one list that has all of them on it with the people messaged this morning
in the first row. The app already shared text that way for "Tell someone
about Volti"; the markings link had simply never been offered to it.

**The link, not the file.** This is the whole difference, and it is the
difference the reports have been circling for two days:

| in a chat | what the other end does |
|---|---|
| a **file** | download it, find it in Files, share it again, pick Volti |
| a **link** | tap it |

The same markings either way. Only the road is different, and one of the
roads is four steps long for somebody who did not ask to learn about Files.

So tapping a name offers the link to the share sheet first, and falls back to
the pre-addressed mail when there is no sheet, which is every desktop.
Cancelling the sheet sends nothing else: changing your mind is an answer, not
a failure to be worked around by opening a mail window over the top of it.

### Said the way a chat is said

The mail version explains what the markings do when they land, because a mail
is read once with time to spare. A chat message is read in a queue of other
chat messages, and six lines of explanation above a link is a wall somebody
scrolls past. One sentence and the link on its own line, so the app makes it
tappable:

```
Teacher — markings on "menuet-in-g"
https://…#m=…
```

And the piece, not the file: `"menuet-in-g.pdf"` in a message to a pupil is
the sender's filing system leaking into somebody else's chat. The mail said
that too, and now neither does.

## 2026-12-22e — a name is an address again

"지금은 Christina caleb선택하면 연결앱을 지메일로 선택하고 이메일주소가
지정된대로 안들어가고 내가 다시 입력해야 링크가 보내짐."

That is a regression, and it is mine. Yesterday's release sent the link
through the share sheet so it could reach a chat. **`navigator.share` has no
recipient field and never will** — so picking Gmail out of that sheet gives
an empty To line, and the address that was stored specifically so it would
not have to be typed has to be typed.

The comment two screens up had already said this, in the voice of the person
who reported it the first time:

> It used to be copied to the clipboard so it could be pasted into the share
> sheet's recipient field by hand, every time, which was reported as exactly
> as annoying as it sounds.

**I read that comment, quoted it in a pull request, and then did the thing it
was warning about.** Writing down why something is the way it is does not
protect it; the note has to be reachable from the change, and this one was
attached to the code I replaced rather than to the decision I was making.

### Three roads, by what is known

| what is known | how it goes | what the other end does |
|---|---|---|
| a name **with** an address | mail, addressed | tap the link |
| a name with **no** address, or no name | the share sheet — chat, mail, anything | tap the link |
| markings too big for a URL | a file | download, Files, share, Volti |

Nothing is lost by using the sheet where there is no address, because there
was no address to fill in. And the chat still gets a link rather than a file,
which is the part worth keeping from yesterday.

### What the chat was actually choking on

"kakaotalk, what's app이 연결프로그램으로 뜨긴하는데 동일한방식으로
작동안하고 텍스트를 보내고 업로드 다운로드 하는 이상한 방식으로 작동함."

The link was being handed over inside `text`, as a sentence with five hundred
characters of base64 in the middle of it. What a chat app does with that is
its own business: one makes it tappable, one wraps it, one decides it is a
document. It goes as `url` now, beside a `text` that is one plain sentence,
and a URL is a thing every one of them already knows how to handle.

**A link buried in a paragraph is not a link.** It is text that happens to
contain one, and every app downstream gets to decide what that means.

## 2026-12-22f — "8 markings added", over an empty screen

"카톡으로 보냈을때 링크를 열면 이렇게 나오고 마킹한 페이지가 열리지 않음",
with a screenshot of the empty screen under a message saying eight markings
had been added.

Both sentences were true at once, which is the worst possible pair.

A chat opens links in a browser of its own, with its own storage and no
scores in it. On the way through:

- `readMarksFile` refuses a mismatched score **only when there is one open**.
  With nothing open the file went straight through.
- `mergeMarks` put the strokes in the in-memory map and called
  `saveMarksSoon`.
- `saveMarks` begins `if (!id) return`.

So the markings were announced and dropped in the same breath. **A guard
written as "unless they disagree" says nothing at all when one side is
missing.**

### They wait now

Parked under the id of the score they belong to, and applied the moment that
score is opened — after `loadMarks`, so they merge on top of what is stored
rather than being overwritten by it, and taken off the shelf as they land so
a second open does not double them. One per score, newest wins: a teacher who
sends twice before the pupil opens anything meant the second one. Eight on
the shelf at most, because a parcel shelf with no end to it is a quota
failure waiting for the one person this is for.

`readMarksFile` now carries the score out as well as checking it on the way
in. Without that a set of markings arriving early has nothing to be filed
under and nothing to be named by, and the only thing left to say is "that
score".

### What this does not fix

Markings parked in a chat's browser are parked in a dead end: adding the PDF
there puts it in that browser too, and the real Volti never sees either. The
fix for that is to open the link in the ordinary browser — which is what
WhatsApp already does, and is why "왓츠앱 됨".

### Two wrong turns in the test, both worth keeping

**Clearing storage under a running app is a race the app wins.** The first
version emptied localStorage and every object store in the page and then
navigated. The ink's save timer, the page number and the thumbnail all write
the record straight back, so the "empty" device was not empty — the test was
measuring its own setup. A second browser context has no such problem, and is
the truer shape anyway: a chat's browser *is* a different browser.

**The assertion that found it was the one about the premise.** "No score is
open on this device" is not what the test is about, and checking it is what
turned "the message is wrong" into "the premise never held". Without it the
next hour would have gone into the message.

## 2026-12-22g — a file, for a folder

"이제 저장을 로컬이든 클라우드든 할수 있게해줘."

This was mine to put back. Sending by name goes by mail and sending to a chat
goes as a link, and **neither leaves anything to keep.** The day before, the
button that made a file had been turned into the one that sends a link — so
"학생별로 폴더가 있고", the plan this whole week of naming work was for, had
no file to put in the folder.

There are three destinations and they are different in kind:

| where it goes | what travels |
|---|---|
| **a person** | mail, addressed |
| **a chat** | a link, tapped once |
| **a folder** — Drive, the phone, anywhere | a file |

So three buttons, each saying where it goes rather than what it is made of.
"My markings, for Volti" described the contents and left the destination to
be guessed; "Send a link to a chat" and "A file, for a folder" do not.

**A control named after its contents cannot be chosen between.** Both of
these are markings and both are for Volti; the question anybody actually has
is where the thing is going.

### Local or cloud is the sheet's business, not ours

On a phone the save goes to the share sheet, which has Drive and Files in it
already — there is nothing to build for "cloud" that the platform does not do
better, and a folder picker of our own would be a worse copy of one that
exists. On a desktop it is the save dialog, which is the same question asked
the way desktops ask it.

The one thing worth getting right here was `prefer`, and it is now `"save"`
for this route and `"share"` for the others: the same two words that decide,
on a desktop, between a dialog that chooses a folder and a sheet that chooses
a person.

### Not "Save", and a test said so

The first label was *Save the markings as a file*, and `marks-swap` refused
it on the spot:

> Nothing anywhere may call an export "save" again.

The ban came from a report — *"why do I press download to save?"* — and the
reasoning holds exactly as well today: nothing on this screen saves the
player's work, because the writing goes to storage as it is drawn. Every
button here makes a **copy** for somewhere else, and calling one of them Save
tells somebody their work was at risk until they pressed it.

So: **A file, for a folder**, which names the destination the way its two
neighbours do.

**This is the first time this week a standing rule caught me instead of a
person.** Two days ago a comment warned about exactly the regression I then
shipped, and the difference was that this one was an assertion rather than a
sentence. A rule nothing executes is a rule that depends on whoever is
reading.

### The order belongs to the button, not to the file

`handOver` had one order for every caller, and that order has now been
reported wrong twice, in opposite directions:

> "send my markings 하면 저장하는 화면이 나와" — a teacher's name opened a
> Save dialog. So: the sheet first.

> "pdf copy를 했으면 pdf를 보내야하는데 저장이 나오고" — the same, for the PDF
> meant for anyone. So: the sheet first, for everybody.

> "a file a folder 를 클릭하면 send a link to a chat이랑 똑같이 나오되" — and
> there it is from the other side. With the sheet first for everybody, the
> button that says *folder* opened the sheet, and two buttons that do the
> same thing are one button and a lie.

There was never a right order, because the order is not a property of the
file. **A button that names a person asks who first; a button that names a
place asks where first.** Each keeps the other as a fallback — a phone with
no dialog and a desktop with no sheet both exist — with one exception: the
person route never falls back to the save dialog, because that fallback *is*
the first complaint.

### Each test took away half of the device

Three checks covered this and all three passed while it was broken. Every one
of them mocked a save dialog and no sheet, or a sheet and no dialog — so the
order inside `handOver` was unobservable, and either order satisfied all
three. The real phone has both.

`export-pdf` had already learned this once and said so in a comment: *"the
case nothing covers, because the two tests above each take one of them
away."* The comment was right and the lesson did not travel; the markings
tests were written the same way afterwards. So `marks-swap` and `link-pins`
now offer **both**, and assert which one was chosen — which is the only
question the player was asking.

### The name and the `accept` list have to be one decision

The markings file became `.txt` so that the share sheet would take it —
`application/json` is not on the Web Share type allowlist. Both Open inputs
went on asking for `.json`. So the app wrote a file with one hand and, with
the other, told the phone's picker not to show it: *"open a score에서 아까
저장한 txt파일 불러오면 … 안열림."*

No behaviour test could have caught it. `setInputFiles` walks straight past
`accept` — the attribute is a gate for the person at the phone and for nobody
else. What the test asserts now is the **agreement**: it asks the app for the
name it writes, takes the extension off the end of it, and checks that both
inputs list that. Rename the extension again and the check follows.

Underneath it was one fact kept in two places. `marksFileName()` is now the
one place, and its comment says why the extension is what it is, next to the
code that depends on it.

### A refusal that names what it wants, while holding it

"Those markings are for Joy to the World, not this score" was true and
useless: Joy to the World was in the library, two taps away, and the app knew
its id. The same went for "Markings for that score are waiting. Open that
score and they will be on it."

Both now check whether the score is actually here, and if it is, **open it**.
Parked first, then opened — because opening is already where parked markings
are applied, so the link from a chat, the file from a folder and this all
come in by one road rather than three.

The guard is *"we have it"*, not *"it names something"*. Markings for a score
this device has never seen still say which score, because there a sentence is
the only honest answer.

### Cache what is expensive, not what is merely next to it

The burned PDF is cached because burning it costs the tap that opens the
share sheet. Its *name* was cached because it happened to be returned
alongside, and the name costs nothing to make.

That is the whole fault. The cache key is `scoreId|transposeBy|marksVersion`
— correct for the bytes, and correct in leaving the day out, because nothing
about the PDF changes at midnight. The name has the day in it, so it was the
one field in the cache the key did not cover. On a phone with eighty tabs
open, nothing is ever reloaded, so Thursday's save went out under Monday's
name and overwrote Monday's file.

**A cached value must be covered by the key, or not cached.** Everything
cheap stays out: `marksFileName()` and the backup name are made at the moment
of sending and were never affected.

The test fakes the clock three days forward rather than waiting for a
calendar, and checks two things at once — the new date in the name, and that
the sheet was reached at all, which only the cached branch does. A re-burn
spends the tap and hands over with `canPrompt: false`, so "one share" is also
the proof that nothing was burned again.

### A name is not a release

Three separate mechanisms in here were built on the assumption that
`autopage-v199` *means* v199: the activate sweep, the shell's cache-first
read, and Check for update's comparison. None of them ever asked what was
actually in the cache. So the one state where the name was right and the
contents were not — a stale fill, or an old cache the sweep missed — was
invisible to all three at once, and the device had no way out: the button
compared names, found them equal, and said "Already the newest" for ever.

What a page is **running** is a fact it holds; what a cache is **called** is a
label. The check now compares the first against what the server publishes,
and the worker refuses to store a fill whose `app.js` is not its own release.
`BUILD` is duplicated in `sw.js` for that, and `tools/release.mjs` keeps the
two in step, because the duplication is the mechanism rather than an
oversight.

### A wrong fill is worse than a failed one

A failed install leaves the working old worker in charge: the player keeps
the release they had. A wrong install takes over under the right name, and
from that moment nothing downstream can tell. So where the two are the
choice, install throws.

That asymmetry is also why the verify goes before the `put`, not after: there
is no "repair it afterwards" in a system whose only means of noticing is the
thing that was just corrupted.

### Two tests were publishing a release that cannot exist

`update-button` and `update-slow` both broke the moment install started
verifying, and they were right to: they patched `app.js`'s BUILD and
`sw.js`'s CACHE and left `sw.js`'s BUILD alone. `tools/release.mjs` refuses
exactly that combination. The tests were simulating a deploy that could never
be published — which is the same class of fault as the rest of this release,
one layer up.

### A promise that never settles is not an error

`indexedDB.open()` has a third ending. `blocked` fires, and then nothing
happens — for ever. There is no rejection to catch, nothing to log, nothing
to show. Every `await` behind it simply does not return, and the screen shows
whatever it was showing: an empty list, a button that does nothing.

That is the worst shape a failure can take, because every tool for finding
failures assumes one happened. There was no error in the console, no entry in
the start log, and no message on screen — the app was not failing, it was
waiting.

So the rule that came out of it: **anything the app waits on must be made to
come back.** Not "handle the error" — bound the wait. `openDb` now answers in
every case, and the answer says what to do rather than what went wrong.

### The explanation lived behind the breakage

The dock is inside the Setup panel, and the panel was unhidden by `openScore`
and nowhere else. So a device that could not open a score had no Setup, no
Copy diagnostics and no Restore from a backup.

Everything that would explain the trouble, and the one control that would
undo it, were reachable only by doing the thing that was broken. An hour of
this went on guesses because the one screen with facts on it could not be
reached from the one screen the player was looking at.

**What the app says about itself has to be reachable from its worst state**,
not from its best one.

### Three diagnoses, two wrong

The cache, then a stale CDN, then a reload. All three were plausible, none
was it, and each cost a round trip to a person holding a phone. What settled
it in one message was the diagnostics dump: build, last update check, the
page's own text, the start log.

The lesson is not "think harder". It is that for a fault on a device I cannot
see, **the first move is to ask for the dump**, and the second is to make
sure the dump can be reached — which is why the gear is on the start screen
in this same release.

### A chord that will not parse is not merely uncounted

`Gno3` failed the chord pattern, and the first thing that noticed was the key
being wrong. The worse consequence was quieter: `findChords` drops it, so the
painter never covers it and the exporter never moves it. Transpose that chart
and the band is handed a page where everything moved except one chord, which
is still in the old key with nothing to show which.

So the pattern is a correctness surface, not a convenience. It is also run
over every text run on the page, so it cannot simply be loosened — "Bear",
"Fine", "Add" are all a letter and some letters. It was widened by a short,
explicit list, and the check now holds both halves: the chords that must move,
and twenty lyric words that must not become chords.

### Nothing in the set can tell a key from its relative minor

G major and E minor own the same seven chords. Weighting them, scoring them,
counting them — none of it can separate the two, and the code had always said
so. The only evidence is where the chart begins and ends.

Two things were wrong with how that evidence was gathered. The "end" was the
end of page one, which on a lead sheet is the middle of a phrase. And the
beginning was being read without the one rule that makes it informative:
**a chart that does not open on a minor chord is in a major key.**

That rule came from the player, not from the code: *"첫코드가 마이너가
아닌이상 장조라고 보면돼"*. Neither half is sufficient alone — with the rule
and page one, "Holy Forever" answers C, because it opens on its IV. With both,
it answers G.

### The signature, not the tonic

E minor carries one sharp. The rule that keeps the thumb on readable keys —
avoid landing in six sharps — has to be asked of the *signature*, and it was
being asked of the tonic, where E minor looks like E major. So the thumb
"escaped" from one sharp into four flats.

`spelling()` already knew this: it adds three semitones for a minor chord to
reach the relative major. The ladder had its own copy of that reasoning and
the copy had forgotten the three. One `signaturePitch()` now, used by both.

## 2026-12-24b — the code comes back

*"tell someone about Volti누르면 qr코드 나오게해줘 예전에 만들었던 것처럼. 그
qr코드있는 걸 서로공유할수 있도록"*

Merging "Card to share" into "Tell someone about Volti" left the card as the
fallback for a browser with no share sheet. Every phone has one, so on the
device people hold up, the code was unreachable.

The card opens first now, in the app rather than a new tab: `share.html` has no
way back when Volti is running from the home screen. It is sent as a picture,
so the person who gets it can show it to the next one. The link stays as a
second button, because a phone cannot scan its own screen.

### The artist, back in the search

*"제목과 아티스트 함께 인식해서 유투브 안내하는게 죽었어 제목만인식하네"*

The names were taken from the five biggest lines on the page. On a chord chart
those are chords and "VERSE 1", and the writers are set smallest of all. When
they were reached, five of them on one line ran past the length a name may be
and all five were dropped. "작사/작곡" went the same way, for having a slash.

Position decides now: a heading ends at the first chord or section name, and a
line after that has to call itself a credit. A long list gives its first two
people. And tapping "Just the title" once no longer hides the search with the
artist in it.

### "Hold the thumb up beside your face" is gone

*"설명필요없음 중복됨"*. The box above it already says what the thumb does.

The "Markings" heading over "Send my markings to" went for the same reason.

### No Bars in the practice loop

*"practice loop에 bars 없애줘 위에서 선택하면됨"*. "Beats per bar" is above it, and
two rows about bars on one sheet was one too many. A go is four bars, always: a
length saved with a song earlier is dropped, because nothing could change it.

### Repeat

*"repeat 횟수 추가해줘 이 리핏은 한loop이 반복되는 횟수야"*. "Goes per step" repeats
the bars at one tempo. "Repeat" repeats the whole loop, "From" to "Up to",
starting again from the bottom. It is 1 unless changed.

### The one shot a screen recording cannot take

A recording of Volti shows pages turning, which is what a PDF reader does.
What it cannot show is the only thing the app is for: that the hands never
leave the keys. That needs a player in the frame.

So `tools/film-figure.mjs` records the app behaving exactly as it behaves,
draws a player behind it, and composites the two — seen from just over the
music stand, the one angle where the head, the hands and the screen are all
in one frame. The screen in the drawing is a plain upright rectangle for
that reason: a tablet at an angle would need the recording warped to match.

Drawn rather than filmed on purpose. An illustration is visibly an
illustration, so nobody is being shown a person who does not exist. A
synthetic actor in a film shown to a congregation is a thing that has to be
explained afterwards.

### Two recordings, and the hour spent on the half second between them

The drawn head has to lean at the moment the page goes over. Four things had
to be got right, and three of them were wrong first:

- **A clock does not place a recording.** Playwright starts recording when
  the context is made, which is some unknown time before the page has
  loaded, and the two halves had leads of 1.39s and 0.61s. Measuring them
  and trimming was better than nothing and still not frame-accurate.
- **`-ss` before `-i` snaps to a keyframe.** These recordings have few, so a
  0.61s trim landed somewhere else entirely. The trim belongs in the filter
  graph, where it is exact.
- **A screenshot can be taken before the frame is drawn.** The scene paints
  from a `requestAnimationFrame`, so photographing it the moment the page
  loads catches the opening pose. Every frame has to wait for the draw it
  asked for.
- **So the drawing is not recorded at all.** It is rendered a frame at a
  time, each one asked for by name — `?at=2.7333` — and assembled at 30fps.
  A frame asked for by name cannot drift.

What places the app's half is the app's own picture: the turns are found by
scene detection and the run whose spacing matches is the run of turns.
Chained from each detection to the next real one, not extrapolated from a
candidate — extrapolating let each step drift inside the tolerance until the
loading flicker matched three turns in a row.

### I could not see a thirteen-degree tilt, and said it was not there

Three rounds of the above were spent on a fault that was not there. The head
was leaning the whole time; what was wrong was that I was reading a 1920×1080
frame scaled down to look at, where thirteen degrees of head is a few pixels.
Cropped to the head it is unmistakable.

The fix is not to look harder. It is that the sync is now checked by
measurement — scene changes in the screen half against scene changes in the
player half — and those agree to within a frame:

    page turns at   2.40  5.50  8.57
    head leans at   2.43  5.53  8.63  11.73

An eye is not an instrument. Anything this film claims is something that can
be printed as two columns of numbers.

### A capo mark is half of a chart, and half was moving

`Capo3 (G)` is not decoration. It is the second half of the page: the staff
in B♭, and G shapes at the third fret, both sounding B♭. Transposing one half
and not the other produced a page that said two keys at once and showed
nothing wrong — the same quiet kind of fault as the rest of this week.

The rule came from the person who asked for it: *"가로 안에 있는건 옮길
필요가 없긴한데"*. Quite right, and it is why the fix is the capo number
rather than the shapes. A guitarist does not relearn a chord shape to change
key; they move the capo.

Only the digits are rewritten. The rest of the line is kept exactly as it was
printed, because rewriting the whole line would mean deciding how it ought to
be spelt, and it is already spelt the way its engraver spelt it.

### Three loops, one rule

The screen, the preview and the exported PDF each walk the page's marks in
their own loop, in three files. A capo number right on the screen and wrong
in the PDF handed to the band is worse than none of them being touched: the
mistake would travel, on paper, with nobody looking at a screen.

So what a mark becomes is one function — `movedText()` — and the three loops
call it. The live check burns a real export and reads the capo back out of
it, because agreeing in the source is not the same as agreeing on the page.

### A test that burned nothing, and blamed the code

The export check failed first time: no moved capo in the PDF. The code was
right; the check had called `burnIntoPdf` without `pdfDoc`, and without a
text layer it burns nothing at all and says so to nobody.

A check that does nothing and a feature that does nothing look identical from
the outside. So it now asserts how many marks were rewritten as well as what
they say — the same lesson as the premise assertions elsewhere in here,
arriving from the other direction.

### A file in a folder has to explain itself — or not be there

"A file, for a folder" put the markings in the folder — JSON, a few kilobytes
of coordinates, meaningless to anybody who opens it and useful only when fed
back through one particular door of one particular app. Three releases went
into *where* it was saved and what it was *called*, and none of that touched
the thing that was actually wrong: nothing about the file said what it was.

A mail does say. It has a subject that reads in a list, a sentence, and a
link at the bottom. So the file is the mail, saved rather than sent, with the
subject line taken from the same function the mail uses — an inbox and a
folder now say the same thing about the same lesson.

The markings ride inside the link exactly as they do in the mail, so nothing
new had to be invented to carry them. What changed is only which of the two
things already being made gets written to disk.

### And the obvious thing to do with it has to work

Saving a readable note instead of the markings would be a poor trade if the
note could then only be used by tapping the link inside it. Somebody who
hands that file to Open is doing the obvious thing, and the obvious thing
has to land the markings on the score — not answer "that file has 420
characters in it, but they are not markings".

So Open reads a Volti link out of a text file as readily as it reads a
markings file or a backup. Three kinds of thing can now be handed to one
door, which is the point: the app's job is to know what it has been given.

### Two buttons, and the one that was explainable

"A file, for a folder" was asked about in three releases running. Where it
saved to, what it was called, and finally what was inside it — each time the
answer was better and each time it was still a button nobody could describe.

The button next to it had never been asked about once. It makes a PDF: a
thing with the music on it that opens anywhere, means something to somebody
who has never heard of this app, and prints.

So the answer was not a fourth attempt at explaining the markings file. It
was that a folder of lessons wants the PDF, and the other button should not
exist. Removing it took more code out than the three releases had put in.

The PDF button's order flipped with it — it asks where now, not who. That is
not a reversal of "pdf copy를 했으면 pdf를 보내야하는데 저장이 나오고". The
order belongs to what a button is **for**, and what this one is for changed
when the button beside it went away.

### The part of a label that keeps changing is the part to delete

"PDF with my writing" had a tail, and the tail was wrong twice. It said *for
anyone* while a second button did the filing, and *for a folder* once that
button was removed and this one inherited the job. Both were accurate when
written and neither survived the next change.

What they described was where the file goes. What the button does is make a
PDF of the score with the writing on it — which is true wherever the file
ends up, and did not change either time.

So the rule that came out of it: when a label has to be revised every time
something near it moves, the revisions are not the problem. **The clause
being revised is describing something that is not the button's job.**

The check moved the same way. It used to assert the tail, which meant it had
to be edited at every one of those turns. It now asserts the two things that
were ever load-bearing: that the button says what it makes, and that it names
no person — because it opens a save dialog, and a name on a button that opens
a Save dialog is the oldest complaint in here.

### Hiding something on screen must not hide it from the report

The records came off the Setup panel and stayed in Copy diagnostics. That
nearly went wrong in a way that would not have shown: the copy was taken from
the panel itself, as `el.diag.innerText`, and `innerText` skips anything CSS
has hidden. Hiding the record would have quietly emptied the report as well,
and the emptiness only shows up on the day somebody needs it.

So the panel and the report are built from one function, and what each gets
is decided there rather than by a stylesheet. The tests that read the record
were moved to the report for the same reason: what they are about is that a
camera failure is written down and survives a restart, not that it appears in
a particular box.

### A button removed is a test that stopped asking

`backup-live` broke the moment the backup buttons went, because it clicked
them. The useful part is what the break revealed: without fixing it, nothing
would have checked that a backup can still be made or restored at all, and
the suite would have gone on passing.

So it was pointed at what is left — the backup made by the one function that
can make one, restored by handing the file to Open a score, which is now the
whole of that road. A road with no check on it is a road that is about to
stop working.

### Every line in that block had earned its place, and the block was still wrong

The report under the Setup controls grew one line at a time, and each line
went in because it was once the thing nobody could answer: which stage the
camera stopped at, whether the video element was playing, what the page
handed over as its title. Every one of them is in this file somewhere as the
end of a long argument.

None of that is a reason for them to be on the screen. A player opening
Setup to change the tempo met a dozen lines of instrumentation, and "each of
these earned its place" is an argument about how they got there, not about
whether they belong.

They are in Copy diagnostics, which is where they were always being read
from — the panel was only ever where they happened to be printed.

### A thing you can delete safely is a thing you built right yesterday

Deleting the block was a one-line change because the day before, the report
had been moved out of the DOM and into a function. That was done for a
different reason — `innerText` skips what CSS hides, so hiding the records
would have emptied the report — and it is what made deleting the whole block
cost nothing today.

The tests followed the same line. Six of them read the panel; they now read
the report, which is what they were ever about. One of the six was missed on
the first pass and the suite caught it, which is the arrangement working.

### Hidden is not deleted, and the difference is the day it breaks

The two readouts under Calibrate went the same way the records above them
went the day before: out of sight, still written. `hidden` on the element,
every `textContent` assignment left alone, and Copy diagnostics unaffected
because it was already built from the readings rather than scraped off the
panel.

There was one line in there that is not instrumentation. "Not calibrated
for this gesture." is told to somebody who has just switched to Wink with a
tilt calibration behind them, and the next thing that happens is a page that
does not turn. Hiding it would have been a silent regression dressed up as
tidying, so it moved to the card, where the panel leaves room for it, and it
is only said when it is true.

The test that filled the panel had to move with it. `panel-reach` pasted a
twelve-line turn report into `#calibStatus` to make the panel long; with
that element hidden it would have measured a panel nothing had grown, and
passed. A test that fakes its input survives the input being taken away —
which is the whole problem. It fills the panel with the rows a gesture
player really has instead.

### Where to say a thing is part of saying it

"Writing as christina's record. Tap Everyone in Score to come back out." was
two sentences of instruction, in Setup, about a control in Score. Somebody
who wants back out is looking at the chips, where their name is the lit one;
somebody in Setup is doing something else entirely. The state is already
drawn where the action is, and the sentence was only ever in the way.

### A change of key moves every note by the same number of steps

The chords above a chart are text and move by arithmetic. The notes under
them are not: a notehead is a glyph whose pitch is its height on the stave,
and the stem, beam, slur and ledger lines beside it are paths with nothing in
the file to say which notehead they belong to. On one real chart, 20,145
drawing operations on a page, 415 of them glyphs. Moving a notehead leaves
its stem behind.

What makes it tractable is a fact about keys rather than about PDFs. B flat
major to G major is two steps down for the first note and two steps down for
the last one — B♭→G, A→F♯, G→E, F→D, E♭→C — because transposing renames the
letters and does nothing else. So there is no per-note arithmetic on the page
at all: lift the music off the five lines, put the lines back where they
were, and drop the music two steps lower. The stems, beams, slurs and dots
come along precisely because nothing ever told them what they were attached
to.

The step count is therefore taken from the two key names and never from the
semitones. C down one is B, one step down, not C flat and no steps.

### A test fixture that came with its own answer

The reader was checked against `fixtures/menuet-in-g.ly`, the LilyPond source
the PDF was engraved from: "d'' g' a' b' c''" is D5 G4 A4 B4 C5. That is a
ground truth nothing in the reader has ever seen, and it caught what a
plausible-looking output never would — a clef read wrongly puts every note
out by a sixth and still looks like music.

The second check is the chart's own chord symbols. On the worship chart, 12
of 12 piano chord columns spell the printed symbol exactly. The page was
carrying the answer key all along.

### The hole a rubbed-out line leaves is only a hole if you cannot see past it

Lifting the music off the stave means rubbing out five rows of pixels and
keeping the ink that has ink above and below it — that is a stem crossing the
line rather than the line itself. The rule is right and it did not work: a
line found at one pixel is rubbed out over five, to take its soft edges with
it, and the sweep was looking a fixed two pixels either way. Two pixels never
got out of the five being rubbed out, so every stem failed the test and the
page came back with its stems in dashes.

The distance has three jobs at once: clear the rubbing, reach the body of a
notehead the line runs through, and stop short of the next note up or down,
or a ledger line with a chord stacked round it looks like ink too and is
kept. Two fifths of a space sits between all three.

### Whose glyph is it

A treble stave asked "is this note within seven spaces of me?" says yes to
the bass stave's high notes in a piano brace. It then transposes them twice —
once as its own and once as the bass stave's — and draws them a ladder of six
ledger lines down from its own bottom line. The question has to be "is this
nearer to me than to anybody else?", which is a different question and the
only one with one answer.

### Pinning is two halves, and a word is not a mark

Everything that is not a notehead stays where it is: the rests, the lyrics,
the chord symbols, the bar numbers. Lifting them out before the move and
putting them back after it is only half of it — left in the band they are
drawn a second time, a step lower, and the page comes back with a ghost of
its own words under them. They have to be taken out of the copy as well.

And the guard round each one has to be the size of the thing it guards. A
lyric is set at ten point and an augmentation dot is set at the size of the
stave, twenty — so sizing every guard by its own font punched holes six
spaces tall through the middle of the music. The rule that separates them is
not the font but the length: a word has more than one character in it.

### The raised fourth of B flat is the raised fourth of G

The caveat list on the prototype page said, in so many words, that an E
natural in B flat becomes a C natural in G and no longer needs its sign. That
is what you get by moving the letters and leaving the sign where it is, and it
is a semitone wrong. E natural is the raised fourth of B flat; the raised
fourth of G is C **sharp**.

So the sign beside a note is not moved, it is worked out again: keep the
pitch, take the letter the move gives it, and see what is left over. Then
compare that with what the new key signature already says, and write the sign
only if the two differ — which is how an accidental disappears when the new
key happens to contain it.

A note with nothing beside it is never touched, and that is not a shortcut:
transposing maps a scale degree to a scale degree, so a note the old
signature spelt is a note the new one spells.

### A notehead is an oblique ellipse and its stem stands at its widest point

Finding which side a note's stem is on by walking out from the notehead and
stopping at the first gap finds the ellipse, not the stem. A quarter of a
space above the widest point there is paper between the two, so the walk
stops short and the note is reported as having no stem at all. On one chart
that was 138 notes out of 143 — and the first version of the test, which only
counted how many stems were turned, called that zero and passed.

Counting ink in a box beside the note instead of following an edge takes it
to four out of 143.

### A stem ends on a stave line about half the time

A beam is ink spreading sideways at the end of a stem. So is a stave line,
and a stem is a whole number of half-spaces long, so its end lands on one
about half the time — which made 118 of 143 plain quarter notes look beamed
and left their stems alone.

A beam is half a space thick and a line is a fraction of one, so the
narrowest of three readings a couple of pixels apart separates them: through
a beam all three are wide, through a line only the one that crosses it is.

### Only turn a stem that was following the rule

Of the eleven notes a page that cross the middle line, two can have their
stems turned. The rest are in beamed groups — and a beam is drawn from where
its stems end, so turning one means redrawing the beam, which means knowing
what the group is, which is a rhythm.

The other refusal is subtler. A stem that was already pointing against the
rule is pointing that way for a reason, usually a second voice sharing the
stave. Turning it would take a side in an argument nobody asked about. So
the test is not "should this stem point the other way" but "was this stem
following the rule, and does the rule now say something else".

Both counts are reported, because "turned 2" on its own reads like a failure
and "turned 2, left 9 on their beams" reads like what it is.

### A dot belongs to its note

Everything that is not a notehead was pinned: lifted out before the move and
put back after it, so the rests and the lyrics and the chord symbols stay
where they are. A dotted half note then arrived with its dot a space and a
half above it, which does not look like a mistake — it looks like a different
note.

A dot is not furniture. Nor is an accidental. The line is not what a mark is
but what it is attached to, and attachment is a position: a dot is small, it
sits a little to the right of a notehead, and it is at that note's own
height. Engravers do not even agree on what it is made of — LilyPond sets it
in the music font and Sibelius in a second font of its own — so the test has
to be where it is.

### A page left out of the worker's list does not fail, it opens the app

The worker treats every navigation as the shell, and a navigation it has no
copy of is answered with `index.html`. That is right for a deep link into the
app and wrong for a page of its own: there is no 404 and no error, the app
simply opens instead. From the outside it looks exactly like the page having
never been deployed — which is what it looked like, while `curl` got the file
with a 200 because nothing without a worker in front of it is affected.

It has now happened twice. The first time, `mic-check.html`: you ask whether
the device can record and the app opens, saying nothing. The second time,
`staff.html`, after two pull requests had been merged: *"오선지 쪽은 하나도
안 변하고 있음."*

So it is a rule now rather than a memory. `tools/pages.mjs` checks that every
`.html` at the root is in the list, and that everything each page imports is
too — a page that opens and then cannot load its own module is the same
failure one step later.

The live version of that test was written and thrown away. It installed the
worker and asked a browser what it got, which is the claim that actually
matters, and the worker would not finish installing against the test server —
so it reported the pages opening correctly with no worker in charge, which is
to say it reported nothing at all. A test that cannot reach the state it is
about is worse than no test, because the row of `ok` reads the same.

### A report under a thousand pixels of score is a report nobody reads

The staff page put its verdict in a box below the canvas, and a page of music
on a phone is a thousand pixels tall. So a chart that opened, read nothing
and said exactly why came back as "아무 반응이 없음" — with another chart on
the same phone working, which is the part that made it a puzzle rather than a
bug report.

Three things, none of them about the transposing. The box goes above the
score. The call is wrapped, so a page that throws says so rather than looking
identical to a page that did nothing. And the button disables itself and says
"working…", because this reads a few million pixels twice and on a phone that
is seconds, not milliseconds — a button that does nothing for three seconds
is a button that does nothing.

### Five rows of ink in a row are not a stave

A volta bracket, a long hairpin and the rule under a title are each a row of
ink most of the way across a page. One of them a space above a stave was
swept into it: the grid was then built on the bracket, every note read a step
out, and the fifth real line left over to start a group of its own that was
thrown away for being too short. The stave comes back wrong, or does not come
back at all.

What separates them is that the five lines of a stave are drawn as one thing:
the same length, from the same place, the same distance apart. Both other
tests are whole PDFs, so this one is a painted bitmap — five even lines, a
bracket half way across, a rule four spaces up — because the fastest way to
check that something is not mistaken for a stave is to draw the thing it
might be mistaken for.

### The shape most people read was the shape never tested

Both fixtures were piano scores: two staves to a system, braced, no words.
The charts a worship team actually opens are lead sheets — one stave, chords
over it, two verses under it, volta brackets, boxed section marks, and a
tempo mark whose note is set in the same font as the music. None of that had
been through any of this code.

`fixtures/lead-sheet-in-g.ly` is that shape, and it passes, which is why the
fault above is still a guess rather than a fix. Writing it was worth it
anyway: the next thing that breaks on a lead sheet now breaks in a test.

### Some scores have no music font at all

A chart from SongSelect opened the staff page and did nothing, while another
chart on the same phone worked. It is built in a browser by jsPDF: the words
and the chord symbols are text, and the stave, the clef, the key signature
and every notehead are drawn. Every reader here looked for glyphs, found
none, and reported that the notes were not glyphs.

They are still exactly where they are. A shape has a size and a place, and
that is all a notehead has ever needed to be read: an ellipse about a space
tall and half again as wide, sitting on a step of a stave. So the page is
walked a second way, through its drawing operations, keeping the transform
stack.

The things at the head of a stave give themselves away the same way. A treble
clef is seven spaces tall and hangs below the bottom line; a bass clef is
half that and sits in the top half; nothing else up there is that big. A time
signature is two marks at the same x, one above the other, and an accidental
is alone where it stands - which is what separates a key signature from the
4/4 beside it without knowing what either looks like.

And the difference ends there. From the list of notes onwards it is the same
code, because the move was always pixels and never glyphs.

### A stem is a rest's height, and a rest is not a stem's width

On a drawn stave the only marks that stay put are the rests, and the first
rule for finding them - narrow, one to three spaces tall, inside the stave -
is a description of a stem. Pinning the stems left every beam hanging off a
stub with its noteheads a space below. A stem is a tenth of a space across
and a rest is most of one, so width is the whole of it.

An accidental is the same height and nearly the same width as a rest, and
there the shape gives nothing away at all: what separates them is the
company. An accidental has a notehead immediately to its right at its own
height, and a rest has the bar to itself.

### A guard that catches half a word

Whether a mark stays put was decided by its baseline being inside the band.
So a band edge that fell through the second verse took the top half of every
word a step down and left the bottom half where it was, and the line read as
having been printed twice, badly. The test has to be whether the band reaches
the mark at all, with the guard clamped to the band afterwards.

The rule after a held syllable went the other way: it is stroked rather than
filled, so it was not in the list of shapes at all, and it walked off a step
while its word stayed. Both halves of "what moves" have to be looked for in
the same place.

### A fixture for the fault, when the score that found it is not ours

The chart that found all of this belongs to its publisher. So
`tools/make-drawn-score.py` writes one of the same shape - rectangles for a
stave, a blob for a clef, a small one for a sharp, two stacked for a time
signature, and an ellipse of four bezier curves for each notehead - at
degrees the generator chose. The test reads them back and compares.

It is the only test here whose answer was decided before the PDF existed,
which is a stronger thing than it sounds: every other one checks that the
reader agrees with a score, and this one checks that it agrees with an
intention.

### A right answer that looks like a broken button

A chart in G changed its key signature and left every note where it was. On
another chart the same button worked. Reported as a fault, investigated as a
fault, and it was neither: a semitone down from G is G flat, and G flat major
is spelt with the same letters as G major - G♭ A♭ B♭ C♭ D♭ E♭ F. Every note
keeps its place on the stave and only the signature changes. A semitone up
from B flat is B, and that does it too, which is why the same button behaved
differently on the two charts.

Five of the seven letters do this going down a semitone. It is not an edge
case, and it is not wrong, and there is nothing to fix in it.

What there was to fix is that the page said nothing. A result that is
indistinguishable from a failure has to be told apart from one by the thing
that produced it, because nobody holding the phone can do it: the key line
and the report now say that the notes stay, why they stay, what the signature
went from and to, and that two semitones will move them.

The hour before that went on looking for the fault in the reading - the
staves were found, the notes were found, the signature was redrawn, so the
shift must be failing - and the shift was doing exactly what it was asked.
The report that would have ended it in a minute is the one the page could not
give, which is the same lesson as the release before this one, arriving from
the other side.

### The band can never start after the first note

What moves is a band of the page, and it begins after whatever is set at the
head of the stave. "After" was computed as the right-hand edge of the last
such mark - which is fine for a clef, a key signature and a time signature,
and wrong for the thing nobody listed: a boxed section mark, INTRO or VERSE,
that begins before the first note and reaches well past it.

So the band's left edge landed in the middle of the first bar. Three notes a
line stood still while the rest of the line moved, with a beam stretched
between them, and the key signature changed as if everything had worked.

The fix is a floor rather than a better list of what can be up there: the
band starts before the first note, whatever else is found. A rule shaped like
"after the last of these" has to be paired with one shaped like "and never
past that", because the first is a description of what was thought of and the
second is a description of what has to be true.

The fixture now has a section box across the start of its first bar, and
taking the clamp out drops two notes off the front of the melody - which is
the symptom as reported, arriving in a test.


### A stave line is the only thing on the page that thin

The five lines are lifted out of the music before it moves, and something has
to decide, pixel by pixel, which ink on a line is the line and which is a
stem or a notehead passing through it. The rubbing is cut wider than the line
to take its soft edges with it, so whatever is kept has to be put back.

The test was: is there ink above this pixel, and ink below it? That reads the
page the way a person does - something is passing through here - and it is
wrong in both directions.

It keeps too little. The top beam of a group of semiquavers has nothing above
it but paper, and a beam lands along a line often, because the lines are a
fifth of an inch apart and a beam is drawn wherever the stems end. So it went
with the line, and what came back was a grey smear where the beam that makes
them semiquavers should be. Every group on the page.

And it keeps too much. Where a slur ends just above a notehead that sits on a
line there is ink above and ink below belonging to two different things, with
the line in between - so a piece of the line was kept and travelled down with
the music, to sit as a dash over the note.

Thickness has neither failure, and it is not a reading of the page at all: a
stave line is drawn at a fraction of a space and nothing else on a stave is.
So the run of ink through the pixel is measured, and anything thicker than a
line stays, whatever is or is not somewhere else.

What is left is only what is actually ambiguous: a note resting against a
line really is one piece of ink with it, and comes down with a sliver on its
shoulder. That is in the list of what the page does not do yet.

### Width cannot tell a beam from a stave line, but thickness can

A stem is only turned when it is free, and whether it is free is whether a
beam lies at its end. That was read as how far the ink spread either side of
the stem's tip - and a stave line spreads the width of the page, so the
narrowest of three readings a couple of pixels apart was taken, on the
grounds that a line is crossed once and a beam is wide all the way through.

Two beams are not. Between the beam of a quaver group and the second beam
that makes it semiquavers there is a gap of white, and a reading taken in the
gap is as narrow as the stem. So every semiquaver on a real chart read as
free, and the ones that crossed the middle line were turned: a stem standing
on its own above the stave with its beam still lying under it.

The answer is the same one as the line-rubbing above, which is the point of
writing both down. A beam is thick and a line is thin - that is why a beam
reads as black and a line as grey at any size - so the ink beside the stem is
measured the short way instead of the long way, and the question of how far
it spreads does not come up.

### Half a pixel is a photocopy

A step is half a space; half a space is rarely a whole number of pixels. The
band of music was dropped by that fraction, and `drawImage` at a fraction of
a pixel does not move an image, it resamples it. Every horizontal edge is
mixed across two rows at half strength, and because the band goes back on
with multiply, half strength is grey.

Nothing was missing and nothing was in the wrong place. The page just came
back looking like a bad photocopy - which is the hardest kind of fault to
name, and the user named it exactly: *"전체적으로 조금씩 깨지네"*.

The five lines were already redrawn on whole pixels, with a comment saying
why. The music was not. Rounding the drop costs under half a pixel of pitch,
a tenth of a space, which nobody can see.

### A line is the rows its own ink is on, not the rows that get rubbed

The release before this one decided which ink on a stave line was the line by
thickness: a stave line is the thinnest ink on a stave, so anything thicker
stays. That fixed the beams and it was still wrong twice.

A slur that runs *along* a line rather than across it is no thicker than the
line where the two meet, so it was rubbed out in pieces - and a slur that
comes back in pieces is the thing the user sees, because it is a long smooth
curve and the eye follows it.

And a notehead resting against a line reads as one tall run of ink with it,
so the line's own rows were kept, travelled down with the note and sat on its
shoulder as a little black cap. Every note in a space under a line grew one.

The rubbing has to be cut wider than the line, to take the soft edges with
it. That gives a line two extents, and the fix is to stop using one of them
for both jobs: decide against the rows the line's own ink is on, apply to the
rows that get rubbed.

  - Ink carrying on above the line's own rows *and* below them is something
    passing through, and all of it stays.
  - Ink in the rubbed rows but not on the line's own, carrying on out of the
    rubbing, is something resting against the line. It stays, and the line's
    rows go.
  - Anything else is the line.

What is left is only what is genuinely ambiguous: something exactly as thin
as a line, lying exactly on it, is not telling anybody anything.

### A guard the size of the thing it guards

Marks that stay put are lifted off the page before the music moves and put
back after, each under a rectangle. For a word the rectangle is the height of
its letters. For everything else it was two and a half spaces up and nearly
two down - a fixed size, chosen once for marks of every size.

The rules under the lyrics are half a space tall. Their guards reached up
through the slurs above them, so a piece of each slur was lifted with the
rule, held still, and put back while the rest of the curve went down a step.
The slur came back in pieces at two heights, which looks like the curve
itself is broken.

A drawn mark arrives with a height - it is a path, and a path has a box. So
the guard is that box and a sliver more, and a mark no longer carries off
whatever happens to be lying near it.

The catch, and it cost an hour: `text` on these marks does not mean "this is
text", it means "this is a word". A chord symbol of one letter is text with
`text: false`, and sizing its guard like a drawn mark cut the top off every
G and D on the page. A flag named for what it is used for rather than what it
holds reads correctly right up until somebody uses it for something else.

### Nothing to move is nothing to touch

A semitone down from G is G flat. The two keys use the same seven letters, so
not one note changes place: the signature goes from one sharp to six flats
and every notehead stays exactly where it is. Five of the seven letters do
this going down a semitone, so it is not a corner case, it is most of them.

The code moved the band by zero anyway. It lifted the music, rubbed the five
lines out of the copy, took the bar lines out, masked the words, wiped the
strip white, drew the lines back, put the music down in the same place and
restored the words. Every rule in that pass that is not perfect spent it
damaging the page, and some of them are not perfect: a slur grazing a stave
line came back nicked, for a move that moved nothing.

> "G에서 g flat으로 바꾸면 음표는 하나도 안 바꿀텐데 이미 slur가 깨져있어"

Which is the whole report, and the whole diagnosis with it. A pass that is
known to be lossy has to be skipped when there is nothing to gain from it,
not merely made less lossy. The signature still changes and an accidental in
the music is still worked out again for the new key; the music is not
touched.

The test is the strongest kind available here: render as written, render a
semitone down, and require the two to be **the same pixels**. Taking the
guard out changes 4,853 of them.

### A page that says two keys at once

The app has moved chord symbols since long before it could move a note, and
the stave page moved notes without touching the chords. Either on its own is
coherent. Both on the same page, with only one of them done, is a chart that
says one key in letters and another in notes — and the letters are the ones
the guitarist reads, so the band plays the wrong key with the evidence right
there on the stand.

So the preview page paints the chords too, with the app's own painter on the
app's own reading of the symbols. One copy of that code, because the whole
point of a preview is to be checked against, and two copies would drift.

Which spelling the new chords take is decided by the key signature the stave
reader found, when it found one, and only inferred from the chords
themselves when there is no stave to read. A printed key signature is
evidence; a key guessed from a list of chords is not.

### A key signature takes the room there is

One sharp becomes six flats on the way from G to G flat. The box that rubs
out the old signature was cut to the size the new one wanted, which on that
move is six times the room a single sharp was printed in — so it rubbed out
the time signature beside it and reached on into the first bar.

A key change that deletes the music is worse than a key change that is tight
to read. The box now takes the room there is, as far as the time signature or
the first note, and the accidentals are set closer together to fit. Six flats
where one sharp stood are cramped. They are also all there, and so is the bar
after them.

### The finders already work in pixels; the picture was the problem

A scan is one photograph and nothing else — no glyphs, no paths, no text. It
reads like a different kind of input, and the first instinct is that reading
it needs a different kind of reader.

It does not, or not yet. The staff finder has always worked in pixels: it
looks for rows of ink. Handed a photograph it found nothing, and the reason
turned out to be nothing to do with music.

  - **The ink is not black.** A scanner returns grey. The row test called
    anything under 128 ink, and the stave lines on a washed-out scan sit
    between 128 and 200 — so lines that are plainly there read as paper. The
    fix is not a bigger number; it is to stop using a number. The page says
    where its own paper is, and ink is what is darker than four fifths of it.

  - **The page is not straight.** A fifth of a degree is enough: the line
    drifts four pixels across the width, spreads over four rows, and none of
    them is solid enough to be a line.

Nine pages of a scanned Faber edition went from no staves at all to four,
nine, eleven and twelve staves on seven of them, and that is the whole of
the change. No notehead was looked at.

Two things kept the work honest. The cleaning is tried only when the page
looks like a photograph — by how much of it is neither ink nor paper, which
separates a rendering from a photograph by a factor of five — and its result
is kept only when it finds *more* staves than the page did as it stands. So
a PDF that was written as music never goes near any of it.

### The first answer is not the better answer

The cleaning first thresholded the page, looked, and returned what it found
if that was anything at all. On one page of twelve staves that was three; the
same page levelled gave twelve. "Found something" is not "found the staves",
and a function that stops at the first non-empty answer is a function that
cannot tell the two apart. It does both now and keeps the better.

The same mistake, in the same hour, in a different shape: the cleaning only
ran when the page gave up *nothing*. The page that gave up two staves of
twelve never reached it. What decides now is whether the page looks
photographed, not whether it happened to yield a crumb.

### A test fixture is a photograph of our own page

The scans that sent us looking belong to their publishers — a Korean lead
sheet and a Faber edition of Eric Coates — and neither can live in this
repository. So `tools/make-scanned-score.mjs` photographs our own menuet
instead: it renders it, pushes black up to grey and white down to grey, leans
it a seventh of a degree, adds noise, and saves it as JPEG inside a PDF with
nothing else in it. The three numbers at the top of that file are what a
scanner does, written down.

It finds three of the four staves on it, which is the honest number and is
in the release note. The real scans do better, because they are better
photographs than this one.

### A notehead is the one solid thing of its size

Reading a photograph has to start somewhere, and the notehead is the right
place: it is the only mark on a stave that is solid ink about a space across
and a space tall. A stem is a sixth of a space wide, a beam is half a space
thick and a stave line is thinner still, so a box that fits inside a
notehead fits inside nothing else on the stave. Slide it over the band and
where it comes up full there is a note.

A beam fills the same box, and goes on filling it for half a bar — so the
run of full boxes either side of a hit tells the two apart. Nothing a
notehead is part of is wider than two spaces.

Three things had to be added before it was any use, and each of them was a
specific wrong answer rather than a tidying-up:

**The middle of the cluster, not the best hit.** The box comes up full over
most of a head, so one note gives a cluster of hits. Taking the single best
one puts the note wherever the box happened to fit best, which on an oblique
head is its top or bottom corner — half a space out, which is a wrong note.
The middle of the cluster is the middle of the head. With the best hit the
fixture matched nought of its forty notes; with the middle, thirty-six.

**Holes filled, or a minim is not a notehead.** Half the notes in a piano
piece are open: a ring of ink with paper inside, which a test for solid ink
never sees. Nought of the four on each bass stave of the menuet. A pixel is
inside something if there is ink close by in all four directions, and that
is four passes over the band carrying the distance to the last ink seen.

**A ruler, not a measurement, for the clef.** A bass clef's two dots are
notehead-shaped blobs at the head of every stave, and nothing tells them
from notes by shape. What tells them is that they are always first. The
first try measured the clef — "a column of ink as tall as the stave" — and a
bar line is exactly that, so the music was skipped as far as the last bar
line in the first third of the page. No stave starts its music within three
spaces of its own left edge, because the clef and whatever follows it are in
the way, and three and a half spaces of ruler is both simpler and right.

### The fixture that marks its own work

The scanned fixture is a photograph of `fixtures/menuet-in-g.pdf`, so the
engraved page says where every note really is, down to the point. The test
reads the notes off the engraved file and requires the photograph to agree:
thirty-six of the forty, and no more than six marks taken for notes that are
not. That is the only check here whose answer was not decided by a person
looking at a picture.

### What a photograph still cannot do, said on the page

It finds thirty-six of forty on our own photographed menuet and rings them
cleanly on a scanned Faber edition. On a heavy photocopy of a Korean lead
sheet it rings four hundred and forty things where there are about two
hundred notes: the chord letters, the lyrics and the beams are all solid ink
of about a notehead's size when the print is that blurred.

So the rings are drawn on the page rather than a count being reported. A
number in a report is not checkable by the person holding the chart; a ring
round a notehead is, and a ring round a lyric is too. Nothing moves on a
photograph until the key signature can be read off one as well, and showing
the working is what makes the gap between "found" and "usable" visible
instead of a claim.

### Read a photograph by where things sit, not by what they look like

A sharp and a flat on a scan are both a blob half a space wide and two
spaces tall. Telling them apart by shape at that size is a coin toss, and
the same goes for a treble clef against a bass one once the curls have
blurred together.

Position survives where shape does not, and position is what these marks
*are*. A clef is placed by the line it names: a treble clef is seven spaces
tall and hangs below the stave, a bass clef is half that and sits in the top
half, touching neither end. And a key signature starts on the top line but
one if it is sharps and on the middle line if it is flats — two spaces
apart, which no amount of blur closes.

So nothing here looks at the shape of anything. It measures extents.

### A key signature is not a row of accidentals, it is *the* row

Three things came out of that, each of them a specific wrong answer.

**The first note was counted as a second sharp.** A continuation system has
no time signature, so nothing stood between the key signature and the music.
The fix is that a key signature's places are fixed and in order — a sharp
three spaces under the one before it, then four over, then three under — so
a mark that is not where the next accidental goes is not an accidental.

**The steps between them, not the places.** A flat is measured a degree
high: its bowl sits on the line it names and its stem goes up, so the middle
of its ink is above the note it means. Matching absolute places lost the
third flat of the nocturne; matching the steps between them is immune to a
constant bias, and the first mark only has to answer sharp or flat, which is
a two-space difference.

**Touching accidentals are still two accidentals.** Three flats in a row on
a blurred scan run into each other, and one mark three spaces wide is not an
accidental — so the run was thrown away and the signature read as empty. But
a key signature puts its accidentals at different heights by design, so a
jump in the middle of the ink, going across, ends one mark and starts the
next as surely as a gap does. Only after the clef, and only on marks too
wide to be one accidental: a clef's own ink wanders up and down the stave,
and splitting on that shatters it into nine pieces.

### The clef is not the first thing on the stave

The brace and the bar line that open a system are both tall, both come
first, and both sit on the stave's left edge — which the clef never does,
because they are in front of it. Taking the first mark as the clef read the
brace of a piano stave as a treble clef on every system of the page.

### Using the notes to find the key signature is circular

The first attempt bounded the search at the first notehead found, which is
tidy and wrong: the notehead finder takes a flat or a figure for a note
often enough, and then the search stops short of the key signature it was
looking for. A clef, seven sharps and a time signature fit in fourteen
spaces, and fourteen spaces is a fact about music rather than about this
page.

### A line with holes in it is still a line

Nine pages of a scanned Faber edition, and two of them read nothing while
seven read every stave. The difference was not faintness or lean: it was
that a tired photocopy prints a stave line in *lengths*. Two hundred pixels
of it, eighty of nothing, two hundred more.

The gap-closing already there filled anything narrower than a point, which
is right for the speckle a scanner adds and useless against a hole that big.
So a row that was plainly a line to anybody looking at it never reached the
four fifths of ink a line has to have, and a page of perfectly visible
staves gave up none of them.

What makes the long bridge safe is asking first: a row that is already half
ink, across most of the page, is a line with holes in it. Nothing else on a
page of music is that shape — a row of noteheads is a fifteenth of ink at
best, a beam is dense but short, lyrics are dense but low. So those rows,
and only those, have their holes filled however long they are.

Pages 2, 8 and 9 went from seven, eleven and nine staves to twelve each.
Pages 1 and 5 still read nothing: on those the line is not in lengths, it is
gone for most of the width, and no threshold, lean, thickness or bridge
brings back ink that was never scanned.

### The page that gets opened is page one

The two pages this cannot read are the first page of the file and one in the
middle, and the user opened the file and pressed the button — which opens
page one. The honest measurement, "seven of nine pages", was in the release
note and the pull request, and it was worthless as a guide to what would
happen because it never occurred to me which page they would be looking at.

Nothing in the code was wrong, and the report said exactly the right thing.
It was still a failure of the work: a feature that works on seven pages in
nine, where the two it cannot do are the ones you see first, is a feature
that does not work.

### A clef is a drawing of the line it names

The reader knew two clefs and asked each one how far down the stave it came:
a treble clef hangs below the bottom line, a bass clef sits in the top half.
There was no floor under the second question, so a C clef — which passes
over everything a bass clef covers and keeps going — answered to it. A viola
part read as a bass part, and would have been moved by a sixth without
anything looking wrong, because a bass part is a perfectly ordinary thing
for a stave to be.

Adding a floor is not enough. On a photocopy the two measure six half-spaces
tall against seven, which is no difference at all, and the measurement moves
by more than that when a stave line's fading edge leaves three pixels under
the bottom line.

What separates them is where the weight is. A bass clef keeps everything in
the top half of the stave: a quarter of its ink below the middle line, at
most, and usually a fifth. A C clef is drawn symmetrically about that line
and puts half of it below. Measured on the real scan: 0.16, 0.22, 0.24, 0.25
and 0.40 for the bass clefs against 0.47, 0.51, 0.52 and 0.55 for the alto
ones. Three times over rather than a tenth, and it is the difference the
clefs are for — each one is a drawing of the line it names, so the line it
names is where its ink is.

### How thick a line is cannot be assumed

Three rows was a generous allowance for a stave line, and on an engraved
page it is. A photocopier draws one four rows thick and fading. The row left
over puts ink in *every column* of the stave, so the brace, the clef, the
key signature and the first bar of music come back as one shape starting at
the left edge, and there is no clef in it to find. Six staves in twelve read
nothing at all for this reason, and the report said "clef?" twelve times
over a page where every clef was perfectly visible.

A line is now grown from its middle for as long as the row is still mostly
ink the whole way across the strip, which is what only a stave line is there
— a beam is as dark but is not touching a line, and a word is not that dark.

The same page then showed the other half of it: three stray pixels under the
bottom line, far too faint for that test to see, were enough to stretch a
bass clef down over ground it never covers and give it a C clef's shape
exactly. So a row counts towards a mark's height only if the mark is
standing on it in more than a few columns. On the real scan that one is
worth a clef: twelve of twelve on page two instead of eleven.

### One page is in one key, whatever its staves say one at a time

A lone sharp standing after the clef and a crotchet standing after the clef
are the same width, the same height, and at the same place on the stave.
There is nothing left to measure. Shape fails because a photocopy blurs a
sharp into a blob; position fails because the top line but one is both where
the first sharp goes and a thoroughly ordinary note.

But every stave of a system carries the same key signature, and so does
every system on the page, so these are not twelve readings of twelve things
— they are twelve readings of one thing, and they can hold each other up.
Page two of the scan: nine staves said C, two said F, one said G. Page
three: nine said G, two said C, one said D. Taking what most of them say
gives C and G, and both are right — the piece changes key between the pages.

The cost is a page where the key changes half way down, which is rare,
against three wrong staves on every page, which was happening every time.
A wrong key is not a cosmetic error: it is the number of steps everything
moves by.

### A baseline is the only thing on a page of music that letters do

On a photograph nothing is known to be a word. The obvious attack is to ask
what a mark looks like — and at this size, on this paper, that is
unanswerable: a blurred "o" and a blurred notehead are the same blob, and a
blurred "l" and a stem are the same sliver.

The question that can be answered is about a whole row at once. Letters
stand side by side on a baseline. Nothing else on the page does: a
notehead's bottom is wherever its pitch puts it, a stem's is wherever its
beam leaves it. So a row that several marks stand on is a line of writing,
and a mark on its own is left alone.

Two things stand on a common row and are not words, and both are dealt with
by where they are rather than by what they look like. A run of noteheads at
one pitch is rejected for being all exactly alike — letters differ, that is
what makes them letters. And everything standing on the stave is rejected
for carrying on into it: the top of a clef, the stub of four stems cut off
at the top line. A word never does. There is a gap under the chord symbols
and over the lyrics on every page ever engraved, because otherwise you
could not read either.

### The repairs that make a stave readable make a word unreadable

The word finder reads a different copy of the page from everything else: the
ink cut and nothing more. No gaps closed, no long bridge.

Both of those exist to put a photocopied stave line back together, and both
are ruinous to writing. Closing five pixels welds "Let the morning find us"
into one piece of ink thirty spaces long; the bridge welds the whole lyric
line, because a line of lyrics is dense enough across enough of the page to
pass the test meant for a stave line. Reading the repaired copy costs 36 of
125 letters, and every one of them is a whole word.

It is worth one more pass over the page and one more bitmap in memory. The
alternative — tuning the repairs until they suit both readers — would make
each of them worse at its own job.

### A chord symbol is not always one piece of text

Every chart this had been tried on wrote `Gm7` as one text run, so the
reader took one run at a time. Finale writes `AbM9` as three: the letter in
the text font, the flat as a glyph of the *music* font set higher and to the
right, and `M9` smaller again.

The failure that makes is the worst kind. The chords with a plain letter —
`Gm7`, `Cm7` — moved correctly. The ones with a flat were read as the bare
letter and moved from there, so A flat down a semitone came back as G sharp,
a semitone above where it belongs. Half a chart right is worse than a chart
that did not move at all, because nothing on the page says which half.

A symbol is now grown rightwards from its letter for as long as the next
piece is touching it and the whole still reads as a chord. That rule needs
no list of what a piece might be: `A` takes the flat beside it because `Ab`
is a chord, and does not take the lyric after it because `Ababy` is not.

### A page whose notes came out of a font is not a photograph

How much of a page is neither ink nor paper is a good way to tell a scan
from an export — digital fixtures measure under one and a half per cent, a
scan seven and up — and it is a margin, not a wall. A dense chart with a
watermark across it came in at 3.21 against a scan's 4.04, and was cleaned
up as though it were a photograph: a one-bit copy of the whole page painted
over the canvas, with rings drawn on it, while its own staves were used to
move the music. Every readable page on the wrong side of that line came back
looking like a bad photocopy.

The page itself settles what the measurement cannot: its notes came out of a
font, so somebody exported it, so there is nothing to clean up. The
measurement still decides whether cleaning is *tried*; it no longer decides
whether the result is used.

The other half of the same mistake is that the cleaned page was kept even
when it was not used. It found fewer staves than the page had of its own,
the page's own were used — and the cleaned copy was painted over the canvas
anyway. A result that loses is a result that never happened.

### A key signature is written on a stave

The key signature was read as the run of marks of one shape between the clef
and the first note. Finale sets a tempo mark over the clef, in the same font
as the music, and on the last system of a chart that put the crotchet of
"= 80" first in that run. The signature was read off it — one sharp, on a
page in three flats — and that system alone came back in the wrong key with
its new signature printed over the old one.

Nothing about that crotchet distinguishes it from an accidental except where
it is: three spaces above the top line, where no key signature has ever been
written.

### The glyph says that there is a note; the ink says where it sits

A PDF does not have to draw one note at a time. Finale draws a beamed group
with a single show-text operation, and pdf.js reports that as one item with
one position — so every notehead in it comes back at the run's own baseline,
evenly spaced across its width. On a four-minute ballad that is a third to a
half of the notes on every stave, read as rows of notes at one pitch.

The honest fix is to walk the operator list and work out each glyph's place
from the text matrix. The cheaper one is to ask the page. A notehead is the
one solid thing of its size on a stave, and the finder written for
photographs finds it on a rendered page without any trouble at all. So the
glyph is kept for what it is reliable about — that there is a note here, and
roughly where along the stave — and the ink is asked for the one thing it
got wrong.

Only the guessed ones are moved, and only onto ink no properly placed glyph
has claimed, so a page that draws its notes one at a time is untouched by
any of this.

### A mark whose place is a guess cannot be pinned

A pin is not a note about something that must not move. It is a rectangle of
the page, kept back before the move and laid down again after it, with the
same rectangle whited out of the music in between. Put one in the wrong
place and it does two things at once: it cuts a hole in the music that is
about to move, and it stamps a piece of the old page over the new one.

So a mark whose position came from a run — a rest, a dot, a flag drawn in
the same operation as the notes — is not pinned at all. It travels with the
music instead. Moving a rest a step is wrong and looks it; stamping the old
page over the new reads as damage.

### A stem is a column of ink spanning the stave, and so is a bar line

A bar line was found as a column of ink running the height of the stave,
which is exactly what it looks like. When a beamed group hangs low notes
under a high beam, every stem in it looks like that too — and on a small,
densely set chart that is most of them. Six stems of one group were taken
for bar lines; each had its column cut out of the music that was about to
move, and a bar line drawn back over the gap.

What tells them apart is not the column but what is attached to it. A stem
has a notehead at its foot. A bar line has nothing beside it at all.

### A notehead's shoulder is as thin as the line it sits on

The rubbing that takes a stave line out of the moving music is cut a row or
two wider than the line, to catch the soft edges a renderer puts on it. What
is kept out of that rubbing is ink that reaches past the line — through it,
or resting against it and carrying on beyond the rubbing.

A notehead's shoulder does neither. Eight pixels tall at its middle, it is
three by the time it reaches its edge, and the rubbing on a chart with a
point of stave line is seven. So the shoulders came off every note sitting
on a line, and a beam lying along one came back in pieces.

Ink outside the line's own rows whose run is taller than the line is now
kept where it is. Outside only: keeping a whole run for being thicker than
the line keeps the line's rows wherever something rests on it, and then a
sliver of stave travels down with the music under every slur — which is
what the check "a mark resting on a line leaves the line behind" is there
to catch, and it caught it.

### What a run loses is the chunks, not the marks

Not everything pdf.js reports as one item is a guess. It joins chunks that
follow one another along a line, and it is only the chunks after the first
whose places are lost — so the first mark of a run is where the item says
it is, and a single glyph set with a trailing space is not a run at all.

Both of those were being called guesses, and a guess is not pinned, so both
travelled with the music. Every clef on the page, because a clef is set as
`"& "`. And every rest, with the dot beside it: a rest and its dot are
written in one go, so the dot really is at the rest's height, and calling it
a guess sent it up a step on its own while the rest stayed.

The rule that settles the dot is about what the run begins with. A run that
starts with a notehead is a row of noteheads and may well be several chunks.
A run that starts with anything else was written in a single go.

### A bar line is told from a stem by what is attached to it

Three ways of saying "a bar line closes the stave and a stem does not" were
measured on a real chart, and only one of them holds.

*It fills the stave from top to bottom.* Both do: a beamed group that hangs
low notes under a high beam gives stems that are 100 per cent ink from the
top line to the bottom, exactly like the bar lines beside them.

*It stands apart from everything else.* Engraved music sets a note hard
against a bar line, and a double bar sets two of them a hair apart. Real
bar lines measured anything from nothing to thirty-seven rows of ink within
a space of them; stems measured up to twenty-eight. There is no line to
draw.

*It stops at the stave.* This one holds. A stem carries on to its beam —
between a space and a half and three spaces above the top line on the chart
this was found on, against seven hundredths of a space for every real bar
line on the page. The exception is the bar line of a piano brace, which
carries on all the way to the stave above, so what is rejected is a column
that leaves the stave and then stops in mid-air.

Alongside it: a stem has a notehead at its foot, which catches the stems
whose beam lies inside the stave and never leave it.

### A line put back is not the line that was there

The page's own stave line is drawn soft — three rows of 64, 0 and 191 — and
the one put back after a key change is a hard bar of three black rows, half
a pixel higher. Neither is wrong. What is wrong is a strip of the original
surviving between two redrawn stretches, because then the difference has an
edge and the edge reads as a break in the line.

The box that rubs out a key signature is cut to what the new signature
needs, which stopped four pixels short of where the moved band begins. Four
pixels of the original, between two hard redraws, on every system of the
page.

The lines now go back as far as the music when there is nothing in between.
Where a time signature stands between the key and the music they still stop
at it, because drawing anything across it is how this used to rub it out —
and there is a check that says so.

### A mark that runs out of its guard is not the mark the guard is for

Marks that must not move are lifted off the page under a rectangle, rubbed
out of the copy that travels, and laid back down afterwards. The rectangle
is a guess at how much room a mark needs, and it has to be generous or it
clips the mark — a lyric rule is a dash half a space tall and its guard is
a text line two and a half spaces tall.

Two things were wrong with that, and the first one hid the second.

The rectangle was lifted and stamped back whole, paper and all. What was
inside it and did not belong to the mark was rubbed out of the music that
moved, and then the old page was printed over the new. Cutting the box down
to the ink in it answers that, and a guard holding nothing at all stops
being a pin.

But the ink inside a guard is not all the guard's ink. A slur passing over
a word crosses the word's box, so the slur's own pixels are in it, and
trimming the box still took them: the curve came back with a gap and a
stray piece under it.

What tells the two apart is whether the mark carries on outside. Everything
that is passing through — a slur, a tie, a beam, a hairpin — leaves by one
side and comes back in on the other. The word, the rest, the clef, the rule
the guard was drawn around sits inside it. So each piece of ink in a guard
is followed, and one that carries on outside is put back to paper before
the box is used as a pin.

Not every edge counts the same way, which is why the test is the ink
outside and not the box's border: a mark's own ink often touches the border
of a box drawn tightly around it.

### The spelling with the fewest accidentals, and the note goes with it

Transposing a written note is arithmetic: keep the pitch, take the letter the
move gives it, and see what is left over. E natural in B flat is the
sharpened fourth; down a minor third it is the sharpened fourth of G, which
is C sharp and not C natural. That is right, and it is what `respell` does.

It is also, now and then, unreadable. The letter the move gives is the old
letter plus the move's steps, and a semitone move between keys of the same
letter — E flat to E — gives zero steps, so every letter is kept. B natural
comes out as B sharp, E natural as E sharp, and a sharp already in the music
comes out as a double sharp, for which there is no sign among the three this
draws: nothing was written and the note was left sounding wrong.

Each of those is a plain note one letter along. So the arriving pitch is
spelt three ways — on the letter the move gives, and on each neighbour — and
the one with the fewest accidentals is written. The move's own letter breaks
a tie, which matters: A natural up a semitone is A sharp or B flat at one
sign each, and A sharp is the one that belongs to the move.

The cost is that the note itself has to move a step further than the rest of
the stave, which the band move cannot do — it lifts everything by the same
amount, and that is the point of it. So the head is lifted on its own
afterwards, by the same recipe at the size of a notehead.

What the head leaves behind is a gap in a stave line, and the line is not
drawn again to fill it: a redrawn line is a hard bar of black where the page's
own is one row of black between two of grey, and a stretch of that the width
of a notehead reads as a thickening of the stave. The line is already in the
box on both sides of the head, so the gap is filled from the same row — the
page's own line, its own grey. The stem on the far side is carried across its
gap the same way, out of the first row the box did not touch, which gets the
stem's own width without measuring it.

### A flat has one upright; the other two have two

The three signs were told apart by width: a sharp is half again as wide as a
natural, so anything wide was a sharp and anything narrow was a natural, with
a flat caught by whether its ink sat mostly above the line.

A flat is wider than a natural and narrower than a sharp — four fifths of a
space against two thirds and one and a tenth — so the threshold put it on
whichever side it happened to fall. In a flat key that never showed: the key
signature is a labelled example of a flat and every flat in the music is
drawn with the same glyph, so it matched before any measuring happened. In a
sharp key the example is a sharp and a flat matches nothing, so every flat in
the music was read as a sharp. Nobody had lowered a chart in G by a semitone.

Shape is steadier than size. A sharp is two uprights crossed by two bars, a
natural is two uprights joined by two bars, and a flat is one upright with a
bowl hung off the bottom of it. Counting the tall columns of ink says which,
in any font and any key, and width then separates the sharp from the natural,
which it does well once the flat is out of the way.

### Everything fixed stands clear of the first note

The clef, the key signature and the time signature do not move when the music
does, so the band that moves has to begin after the last of them — and the
last of them was taken to be everything before the first notehead.

An accidental on the first note of a system is before the first notehead and
is not furniture. Counting it in put the left edge of the band to the right
of it, so the note moved and its sign stayed; and because the same line is
where the search for accidentals begins, the sign was never read at all.

What separates them is distance. Everything fixed stands at least two spaces
clear of the first notehead — measured across four systems of two fixtures,
the closest was two and a hundredth. A sign that belongs to that note is set
tight against it: a third of a space, at the note's own height. A space is a
wide enough line to draw between them.

### A note that carried a sign carries one

A sign the new key signature already gives is a sign nobody writes — that is
how a page is engraved, and it was the rule here. Work out what the note
needs in the new key, compare it with what the signature already does to that
letter, write nothing when they agree.

It is the wrong rule for a page that is being changed rather than set. The
old sign is rubbed out whatever happens next, because it says the wrong thing
in the new key; so writing nothing in its place hands the reader a note that
looks as though it was never altered. A flat in E flat whose note becomes a
plain note in E came back bare, and so did a note that had been moved a step
to be spelt properly.

Writing it again is a courtesy accidental. An engraver transposing a part
writes them for exactly this reason — the reader's eye has just been told
something about that note — and one is never wrong to read, only redundant.
A note with nothing beside it still grows nothing: that rule is untouched,
and it is the one that matters, because it is what makes transposing a map
from scale degree to scale degree.

### Which of the three signs it is, read off its shape

A sharp, a flat and a natural were told apart by width: a sharp is half again
as wide as a natural, and a flat was caught before them by its own test.

Width does not survive a change of font. Measured across three — LilyPond's
default, LilyPond at another size, and the Maestro a Finale 2008 export uses
— a natural is 0.66 to 0.80 of a space, a flat 0.79 to 0.80, and a sharp
1.09. Any threshold that separates a natural from a sharp in one of them
reads the other's naturals as sharps, and a natural read as a sharp is a note
moved a semitone too far with a sign beside it that says the wrong thing.

The shapes do not move. A flat is one upright with a bowl hung off the bottom
of it. A sharp is two uprights crossed by two bars, level with each other —
the glyph reads the same turned upside down. A natural is two uprights joined
by two bars, the left one high and the right one low. Counting the tall
columns of ink says which: one upright is a flat, and two uprights offset by
a fifth of the glyph (0.18 to 0.23 measured, against 0.04 for a sharp) is a
natural.

Width is still the fallback where there are no pixels to look at, and it
still throws out a rest that happened to line up with a notehead — except for
a mark drawn with the key signature's own glyph, which is that sign whatever
width the file claims. The file's widths are not always the mark's: Finale
sets a line of music as runs of text and reports each glyph's share of the
run, so one chart's key signature flats measured 1.01, 1.01 and 0.85 spaces
and its one flat in the music 1.49 — thrown out as a rest, leaving the note
under it with a flat that meant something else in the new key.

### A new sign goes against the left of the space the old one took

A sign that replaces another is rarely the same width: a flat becomes a
natural, a natural becomes a sharp, and as drawn here those are 0.59, 0.54
and 1.06 of a space across. The old sign is rubbed out and the new one has to
go somewhere in the room it leaves.

Centring it is the obvious choice and the wrong one. The gap between a sign
and its notehead is not slack — it is what the engraver left, and on a run of
semiquavers it is all there is. Centring a wider sign on a narrower one
spends half the difference on moving closer to the note, and a natural set
where a flat had been reached the head.

Against the left of what the old sign occupied is safe, because that is where
the old sign was: nothing can be in the way. It also leaves every pixel the
new sign does not need on the side the note is on. A sign wider than the one
it replaces cannot do that, so it goes against the right of the old sign's
space instead and overruns on the empty side.

What this needs is the old sign's ink, not the width the file gives it, which
is why the ink is measured — no further right than the notehead the sign
belongs to, because on some pages the two touch and there is no blank column
to stop at.

### The notes move, and they are moved rather than typeset

The entry above says the staff cannot move, and for a long time that was
right: what is in a PDF is "draw this shape here" and not "this is a D", and
recovering the pitch means reconstructing the stave origin, the line spacing,
the clef, the key signature and every accidental in force. Putting it back
means re-stemming, re-beaming, respacing the bar, redrawing ties and slurs.
That is a typesetter.

What changed is that none of it is necessary, because **a change of key moves
every note by the same number of steps**. The page does not have to be
understood, only measured: the stave lines are the thinnest ink on the page
and they are found in the pixels; a notehead is a glyph sitting on one; the
key signature is the run of accidentals between the clef and the first note.
A band of the page is lifted, the stave lines are rubbed out of the copy, and
it is put back down a whole number of pixels higher or lower with everything
that must not move — words, rests, clefs, bar lines — pinned in place.

Nothing is laid out again. The spacing of the bar is the spacing the engraver
set, because it is the same pixels. What is redrawn is the key signature, the
accidentals in the music, the ledger lines a note needs where it has landed,
and a stem that has to change sides. Everything else travels.

It is not right on every page and it says so: the screen reports what it
managed, and a page it could not read says that rather than looking like one
nobody touched.

### A moved page does not leave as a file; the handwriting always does

What the key change does happens in Volti. A PDF of a moved page would leave
as a file in a key no engraver set, to be printed, put on a stand and read by
somebody who never saw this app and has no way of knowing which parts of it
were moved by measurement rather than typeset.

The handwriting is a different thing. It is the player's own, they want it
whatever the screen is showing, and holding it back to make a point about the
key would be taking their fingerings hostage. So the copy is always offered
and is always burned from the stored file, as printed, with the writing on
it — and the panel says which key it will come out in, because finding that
out after sending it to somebody is finding it out too late.

### A mark that never leaves the head of the stave is furniture

Noteheads are found by width: the commonest glyph that sits on exact degrees
across the page is a notehead, and anything in the same font near enough the
same width is another kind of one. The window was eight tenths to one and
three tenths of it.

In LilyPond's font a notehead is 1.30 spaces across, a sharp 1.11 and a flat
0.91 — so a sharp is 0.85 of a head and a flat 0.69, and the line between
them is a tenth of a space wide. It held anyway for one sharp and for two,
because the same test asks for three different degrees and a key signature
does not reach three until A major.

From A major on, the sharp was a notehead. The first notehead on the stave
was then the first sharp of the key signature; the window a signature is read
in runs from the clef to the first notehead, so it was empty; and every piano
part in A, E or B read as C and moved as though it were. Nobody had
transposed one, because until the notes moved there was nothing to transpose
on a page with no chord symbols.

Width is a measurement of a font. Where a mark stands is a fact about music:
a key signature is written once, at the head of the stave. A glyph that turns
up three times or more and never gets past the first fifth of a stave is
furniture, whatever it measures.

### A timeout with permission granted is a camera that was still working

Once the camera permission is granted, a `getUserMedia` that is going to work
normally answers in a few hundred milliseconds. So a long wait there means
another app is holding the camera, and waiting the full ten seconds for it
costs the player a page turn they will not get back. That is why the budget
after permission is granted is 1.2 seconds and not ten.

The mistake was treating 1.2 seconds as a fact about cameras rather than a
guess about this one. A Samsung phone turned up whose camera answers in 1.5
to 1.9 seconds: granted, healthy, free — and cut off at the budget every
time, for ever, nine or ten attempts in twenty seconds, with the screen
saying *Starting the camera…* throughout. The budget was the only thing wrong
with it.

A refusal is a fact: the person said no, or another app said no on their
behalf, and the app is told so. Running out of time is not a fact about
anything but the clock. So the two are read differently now. A timeout with
permission granted raises the budget one rung — 1200, 1800, 2700 and up to
the ten seconds the refused-or-busy case already had — and the rung is
remembered, because a device that is slow today is slow tomorrow and nobody
should pay the first two seconds of the ladder at the start of every service.
A refusal leaves the rung where it is, so the fast path stays fast for
everybody it already suited.

### Time, then the question

A camera that runs out of time gets more time — once. When the time ladder
reaches its limit and the camera still has not answered, the next thing to
change is not the clock but the question.

The order matters both ways round. 720p from the front camera is what the
gesture actually wants: on a stand, the face is 50 to 70cm away and small in
frame, and at VGA an eyelid gap is a handful of pixels, which is the
measurement running out rather than a threshold needing a nudge. So a camera
that is merely slow must get its longer wait at full resolution before
anything is given away. But a camera that never opens reads nothing at all,
and a thumb at VGA is worth more than a face at 720p that does not exist. The
last rung asks for nothing but a camera.

Both rungs are remembered, because both are facts about the device and not
about the moment, and re-learning them at the start of every service is the
same bug arriving more slowly.

### A tap is worth a retry; a second tap is not worth undoing the first

A tap carries user activation, and "NotAllowedError, permission granted" is
the browser asking for precisely that. So a tap takes over a start that a
timer made: that attempt cannot succeed where this one can.

A start that a tap made already has everything the next tap could give it.
Taking it over costs two things. It throws away a request that may have been
about to answer — on the phone in the report nothing answered inside ten
seconds, so every three-second tap was discarding one with seven to go. And
it means the request never reaches its own deadline, so the one event that
teaches the app anything, *the wait ran out*, never fires; the ladders never
climb and nothing new is ever tried. Somebody tapping because nothing is
happening was holding the recovery down.

So a start with a tap behind it is left alone until its budget is up, after
which it is as stale as any other and the next tap is welcome to it.

### Follow the request you gave up on

A deadline says when to stop waiting. It says nothing about what the thing
you stopped waiting for went on to do, and that is the fact every round of
this turned on: a camera that answers at 1.9 seconds and a camera that will
never answer produce the same line in the log, and they need opposite fixes.

The abandoned request is now followed to its end and the end is written down
— answered late, refused late, or never heard from again. It costs one log
line on a failure and nothing at all on a success, and it is the difference
between the next fix being a measurement and the next fix being a guess.

### The band belongs to the change, not to the key

The line that writes the key band runs where the page is drawn. It has to:
that is the only place that knows whether the notes moved, the chords moved,
or neither did, and saying which is the whole job of the band. The cost was
that every page drawn in another key put the band back up, for six seconds,
over the music — so a transposed set carried the notice almost all the time.

Being in another key is a state, and the panel is where a state belongs: the
key row says `A (+2)` for as long as it is true. What happened is an event,
and the band is for events. It now appears when the key moves and not when a
page is drawn.

How long it stays follows from the same distinction. Somebody who just
pressed the button knows what they pressed, so a second is enough and the
music gets its space back. Two cases are not confirmations and get four: a
thumb can move the key without being asked to, and the band is the way back
from that; and a move that managed nothing is news.

### Count the fingers, not the first one

A long press is one finger that stays put. Everything that cancelled one was
about that finger: it moved too far, it came up, it left the element. A
second finger was not in the list, and a pinch is nothing but a second
finger — so zooming in on a small stave opened a pin card, every time.

The timer was armed per `pointerdown`, so the second one overwrote the handle
without clearing the timer it replaced, leaving the first running with
nothing able to stop it. The browser drives a pinch itself and sends the page
no `pointermove` while it does, so the one cancel that would have caught it
never fired.

Fingers are counted on the window rather than on the score, because the
second one does not have to land on the music for the gesture to be a pinch,
and in capture, so the count is already right when the score's own handler
runs. Two fingers is never a press. A press waiting while the page scales or
is panned is over for the same reason: that is not a finger holding still.

### Say nothing until the draw has said it

The key band reports what a key change managed: notes, chords, both, or
neither. Only the draw knows which — the measuring happens there — and the
key changes a redraw earlier than that. So every look at the band before the
draw is a look at the previous move's answer, and on a page nobody has drawn
yet that is no answer at all: the band said nothing had moved, and then said
what had.

A first word that is wrong is worse than no first word. The band waits for
the draw. The one case with no draw to wait for — a page already rendered in
this key, which comes back out of the cache — says its piece once the page is
up, from what the last draw of it left behind.

### Watching and acting are different privileges

Level — where this player's head rests — is taken from the first frame with a
face in it, and that frame is whatever the camera opened on. Following it
quickly afterwards was tried and made things worse, for a good reason: a tilt
held while level converges gets taken on *as* level, and the gesture
dissolves underneath the player. So level follows slowly when the head is far
from it, and a wrong seed stays wrong for several seconds.

That reasoning is sound, and it is only true while a gesture can fire. The
two were never separated.

For the first two seconds after level is taken from a single frame, the app
watches and learns fast and turns nothing. Nothing can dissolve, because
nothing can fire. By the time a gesture can fire, level is where the head
actually sits — and the same window covers the auto-exposure ramp, whose
jitter is a flick to anything measuring how fast a head moved.

The window is for a level that is genuinely new, not for every face the
camera loses and finds. A player looking down at their hands is gone for
seconds at a time, and coming back to the same posture is the same person in
the same chair; restarting the window there would put a two-second hole in
the gesture at the moment they look up to turn.

Turning nothing, not merely being harder to set off. Less sensitive was
tried, and the measurement killed it: sitting up from a 25 degree lean is 25
degrees of movement away from a level that is 25 degrees wrong, arriving with
a flick and held still afterwards — which is the same measurement as a
deliberate 20 degree tilt away from a level that is right. Raising the bar
raises it for both. At 16 degrees the sit-up turned the page at 0.8s and the
real gesture turned it back at 4.2s, which is worse than either outcome on
its own. What separates a posture from a gesture is how long it lasts, and a
two-second window has no time to spend on that.

A hand is not in this bind. A thumb is read from the picture alone and owes
nothing to a learned level, so the only trouble there is the jitter of the
first frames, and that gets a longer hold rather than a refusal.

And it is said on the panel while it lasts. A gesture that is deliberately
doing nothing looks exactly like a gesture that is broken.

### Count the pieces, not the rules

A page that comes back from a key change with something broken on it has been
reported half a dozen times, in half a dozen shapes: a slur in two, a beam
shredded, a ledger line travelling with the note, a bite out of the top
stave line. Each one was found by eye, diagnosed from a screenshot, and
fenced off with a rule of its own.

They are all the same measurement. Take every long horizontal run of ink on
the page, count the pieces each one is in, move the key, and count again. A
line that was one piece has to come back one piece. That is what a reader
sees, and it is checked across every fixture at once rather than one glyph at
a time.

A line that *moves* with the music — a beam, a bracket over the notes — is
not a break. Only a line that stayed and came back in more pieces than it
went in is.

### A patch gives up its margin before it gives up a line

Anything lifted off the page and written again is lifted with a margin: a
little above for soft edges, a little below for the brackets and commas that
hang under a baseline. The margin is a guess about how far the mark might
reach, and a guess that is too small leaves feet behind on the paper.

So the guess is generous, and generous patches eat their neighbours. A chord
symbol sitting close above the stave took the top line out with it.

The mark's own extent is not negotiable — that is what has to go. The margin
is, so the patch stops clear of any line it would have crossed. A descender
that overlaps a stave line survives, which is a mark on a line and hard to
see; a hole in the line is neither.

### A glyph's advance is not its width

The reader hands every notehead an `x` and a `w`, and `w` is what the PDF
says the glyph advances by — the step to the next thing on the line, side
bearings included. It is not how wide the head is drawn, and on one engraver
it is half as wide again: Finale reports 8.48pt for a notehead in a stave
whose spaces are 5pt, where the head itself is nearer 6pt.

Anything sized from that is sized from a number that means something else.
Ledger lines were `w * 1.66`, which came out at 14pt against the 6.7pt the
page prints, and three notes in a row came back joined into one line under
the music.

Where a thing *is* on the page, `x` and `w` answer well enough. How *big* it
is, they do not. Measure that off the ink.

### Measure the mark you are about to rub out

A ledger line is 1.33 stave spaces in Finale and 2.07 in LilyPond. A notehead
is 1.2 spaces in one and 1.37 in the other. There is no constant that suits
both, and picking one means every page from the other house comes back
subtly wrong.

The page is right there, and the mark is lifted off it a moment before the
new one is drawn. So it is measured on the way past — how long, and where its
middle sits in the head — and the new one is drawn to match. The fallback,
for a note arriving somewhere the stave has nothing to measure, is a number
between the two houses, and it is used rarely enough to be a fallback rather
than a rule.

This is the same principle as reading the key off the signature rather than
guessing it from the chords: the page knows, so ask the page.

### What a line is, is a measurement too

The rubbing that lifts a stave line off the page keeps whatever is thicker
than the line — a beam lying along it, a notehead it runs through. That rule
needs to know how thick the line is, and it was told by the stave's own
weight, which is a number read once for the whole stave and rounds to a
single pixel on a chart whose lines are drawn three.

For a stave line that does no harm: the line is drawn again across the whole
band a moment later, so whatever the rubbing left is covered. A ledger line
is not drawn across anything. Two of its three rows survived, travelled up
with the music, and landed half a step off a degree — where no ledger line
can be.

So the ledger is measured before it is rubbed: how long, where its middle
sits, and how thick. All three are facts about the page, and none of them is
worth taking from a number that means something else.

### Sweep for the marks the reader missed

Every rub has to be told where to look, and what tells it is the reader. The
reader finds most noteheads. It does not find all of them — a hollow one
whose glyph the font hangs off a degree, a head drawn inside a text run with
the rest of its beamed group — and the ledger line under a note that was
missed was never rubbed at all.

A rub that depends on perfect reading will keep producing this. So after the
notes have had their turn, the ledger rows are swept for what is left: at an
exact ledger degree the page actually uses, as long as this engraver draws
them, thin, and with paper above and below.

The narrowness is what makes it safe. Sweeping whole rows was tried first and
took bites out of a slur, because a slur at the top of its arc is ink lying
flat with paper above and below it and there is no telling that from a short
line. Four conditions at once is a ledger line and very little else — and
only on rows the page has ledger lines on, which a slur's height is not.

### A ledger line is part of the stave, so it stays

The ones belonging to notes the reader found are taken off and drawn again
under the note's new place. That is the same thing done the long way round,
and it is only possible because the note is known.

The ones the sweep finds are not. There is nothing to draw them from, and
deleting them leaves a note hanging in the air with no line under it. So
they are lifted out of the moving copy and laid back down exactly where the
engraver had them: a ledger line is a stave line that happens to be short,
and the stave does not move when the key changes.

A note that was sitting on one and has gone up a step is then in the space
above it, which is a thing a reader can read. The error that remains is a
line one step from where it should be, on a line the stave is allowed to
have — not a mark half a step out of any key, which is the kind of error
that gets a note played wrong.

### A damaged note is worse than a line in the wrong place

The sweep that picks up the ledger lines of notes the reader missed was
narrow on purpose: at a ledger degree the page uses, as long as this engraver
draws them, thin, and with paper above and below. Four conditions at once
looked like a ledger line and very little else.

A hollow notehead is all four. Its top edge is a thin horizontal run about a
notehead wide, with paper above it and the inside of the head below, and a
head sitting in the space beside a ledger puts that edge exactly on the
ledger's row.

So the sweep took the top stroke off every half note and whole note in the
piano part. A leftover ledger line is a line in the wrong place and a reader
works around it; a notehead with a bite out of it is the note itself
damaged. When a rule cannot tell two things apart, the one it is allowed to
get wrong is the one that costs less.

### A measurement that wanders is a measurement, not a disqualification

A glyph kind was called a notehead if it was the right width, landed on
three or more stave degrees, and sat close to one every time. The last of
those threw away every hollow notehead on a Finale chart — and with them
every half note and whole note in the piano part, which is what put a
ledger line under a note nobody had found and started three builds of
chasing it.

They do sit on degrees. Their reported height creeps down the page: four at
one pitch on one stave read 193.5, 193.6, 193.7, 193.8, and about a point
and a quarter from the top of the page to the bottom, which is half a
degree.

The test now says what the measurement shows rather than throwing it away.
The right width on enough degrees is a notehead. A height that wanders does
not stop it being one; it means the file is guessing at where it sits, and
there is already machinery for a notehead whose place is a guess — the ink
is right there, and `placeRuns` finds it.

Which is the rule the whole reader runs on, arrived at from the other
direction: when a number the file gives you disagrees with the page, the
page wins.

### Measure a line where the line is alone

A ledger line's thickness decides how much of the page the rubbing takes
off, so it is worth measuring rather than assuming. It was measured at one
spot a quarter of the way along the run, on the reasoning that a stem or a
notehead would not be standing there.

They are. A ledger line and the head sitting on it are one piece of ink, and
a quarter of the way along that piece is often inside the head. The
measurement came back a whole space, and a rubbing a space tall takes the
noteheads off with the line.

Seven places along the run and the middle answer, with a cap at 0.45 of a
space: a line can be that thick and a notehead cannot. The cap matters more
than the measurement. A measurement can be wrong in a way that destroys the
page; a bound cannot.

### Watch the notes, not only the lines

Every check written for the staff work has been about lines — are they
whole, are they where they should be, do they come back the length the
engraver drew them. Twice a rule written to take a line off the page took a
bite out of the notes instead, and both times it shipped, because nothing
was looking at the notes.

So the ink in every notehead is counted before the move and after it. A
handful always measure short — a head the turned stem used to stand in, a
head under a beam the box clips — so one in thirty is allowed; anything past
that is a rule eating the music. With the rubbing set a space thick it
reports 24 noteheads of 148.

The lesson is older than this bug: a measurement guards what it is pointed
at. Point it at what you would be sorriest to lose.

### A bound is worth more than a better measurement

Three times now a number measured off the page has come back wrong in a way
that destroyed part of the page. The ledger's length, read from a notehead
advance that meant something else. Its thickness, read at one spot that
turned out to be inside a notehead. Its thickness again, read at seven spots
and averaged, where four of the seven ran along the inside of a hollow
head's wall.

Each time the answer was a better measurement, and each time the next page
found a way to fool it. What ends it is a bound that does not depend on the
measurement being right:

*A ledger line is a stave line that happens to be short. The same pen drew
it.* So the rubbing is never deeper than the stave's own weight plus two
pixels — enough for any line, and nowhere near enough for a notehead.

The measurement still earns its place, because the stave's weight rounds to
one pixel on a chart whose ledger lines are drawn three. But it is now only
allowed to be wrong in the direction that leaves a mark on the page, never
in the direction that takes one off it.

### The ledger rows come off like the stave's own

A ledger line is a stave line that happens to be short, and the stave does
not move when the key changes. So the rows are taken off the moving copy the
way the five lines are: across the whole band, without asking which notes
are on them.

Rubbing them note by note made the rub only as good as the reading, and the
reading is never perfect. The line under a notehead nobody found was never
rubbed; it went up a step with the music and landed half a step off a
degree, where no ledger line can be, and three builds went into chasing what
that left behind.

The same thing was tried early and took bites out of a slur, which is why it
was taken out again. What makes it hold now is two bounds rather than a
better rule. The depth is the stave's own weight and two pixels, so a slur
at the top of its arc is thicker than the rubbing. And it reaches only as
far from the stave as the furthest note that needs a ledger: past that there
are no ledger lines at all, and the band down there is lyrics and the slurs
that arch over them.

Neither bound has to be right about the page. That is the point of them.
