# Releases

What was handed to people, and how to get back to it.

A player reports the build string from the Setup panel — `2026-12-06w update
budget` — so that is what this list is keyed on. Find the row, take the
commit, and you have exactly what they are running.

This file exists because the session that writes the code cannot create tags:
the push credential covers branches only, and the API path is refused too.
Tagging is a thing to do from a machine with full access, and the command is
in each row. The record is here either way, which is the part that matters —
a tag nobody made is a rollback nobody can do.

## How to go back

```sh
git checkout <commit>          # look at it
git revert --no-commit <bad>..HEAD && git commit   # undo forward, keeping history
```

Reverting forward is better than force-pushing: every device that already has
the broken version only ever learns about *newer* releases, so the way back is
a new release, not a rewritten old one. Remember that a rollback is itself a
release — bump `BUILD` and `CACHE`, or no device will fetch it.
(`tools/release.mjs` refuses a release where those have not both moved.)

## The list, newest first

### `2026-12-24b a code to send, and the artist in the search` — written in another chat

- commit `fdb47314592f25f8300c5c43cf7eff27fb9ee632`
- cache `autopage-v204`
- **94 of 95 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-24b fdb4731 -m "a code to send, and the artist in the search" && git push origin v2026-12-24b`
- written in a different chat and handed over for the suite, this row and the
  pull request. The suite had not been run to completion on it there; it has
  been now, on this commit.

**What is in it**

- **"Tell someone about Volti" opens a card with a QR code**, with *Share
  this card* (a PNG) and *Send the link* beside it.
- **The YouTube search has the artist in it again.** `titleFrom()` reports
  the credits it finds, chosen by where they sit on the page; `creditNames()`
  takes the first two of a long writers' list, reads 작사/작곡, and skips
  chords, section names and key/tempo lines. A stored "Just the title" no
  longer suppresses the offer of the artist.
- **The practice loop gained a *Repeat* row** (1 by default, 20 at most),
  which plays the whole *From → Up to* climb again from the bottom.
- Three lines of interface were removed: the thumb hint, the "Markings"
  heading, and the practice loop's *Bars* row.

**Three of those want confirming before this ships** — they are changes of
behaviour rather than fixes, and the chat they were made in did not settle
them:

1. **The *Bars* row is gone and a go is always four bars.** Lengths saved
   from before are dropped on load. The engine still has the number; only the
   control and the stored value are gone.
2. **What *Repeat* means.** It replays the whole climb from the bottom —
   `From 60, Up to 100, Repeat 2` plays 60…100 twice. The other reading, that
   it repeats each tempo, is what *Goes* already does.
3. **The thumb hint was removed**, and "힌트 삭제는 중단" was said about
   exactly that line on 2026-12-22. A later instruction wins, but it was
   given in another chat and is worth saying out loud rather than merging
   quietly.

### `2026-12-24a the key, and the ladder, read off the signature` — G is not E minor

- commit `51ba041e14c011a1b36ffc48ac93732b069b657c`
- cache `autopage-v203`
- **92 of 93 tests pass.** `qr-check` wants numpy; `hand-real` measures frame
  rates and flaked under a full run, passing on its own.
- tag it with:
  `git tag -a v2026-12-24a 51ba041 -m "the key, and the ladder, read off the signature" && git push origin v2026-12-24a`
- note: this branch is cut from `main` before `2026-12-23e the capo follows
  the key` (PR #60), so the list skips it until that one merges.

**Take this one if a chart reads as the wrong key, or a thumb moves a
semitone when it should move a tone.** Three faults, all found on real
charts.

**A chord that will not parse is a chord left behind.** `Gno3` — ordinary on
a modern worship lead sheet — did not match the chord pattern. It was not
merely uncounted: transposing the chart moved `C2`, `Em`, `D` and left
`Gno3` printed in the old key, with nothing to show which. `no3`, `no5` and
alterations like `m7b5` are read now, and the pattern is still tight enough
that no lyric word parses as a chord.

**The key is read from the whole chart, not from page one.** A major key and
its relative minor own the same seven chords, so the set says nothing; the
only evidence is where the chart begins and ends. On "Holy Forever" page one
stops mid-phrase on Em7, so the "end" the app was reading was the end of a
sheet of paper. The remaining pages are read in the background and the key is
settled from all of them.

**And minor is only in the running when the chart opens on a minor chord** —
*"첫코드가 마이너가 아닌이상 장조라고 보면돼"*. A chord with no third in it
(`C2`, `Dsus4`, `Gno3`) is not minor, so it points at major too. A chart that
*does* open on a minor chord keeps both readings, because plenty of major
songs open on vi. Neither half is enough alone: with the rule and page one
only, "Holy Forever" answers C, because it opens on its IV.

**The thumb ladder reads the key signature, not the tonic.** A chart in E
minor carries one sharp — G major's signature — and up a tone from it is A,
three sharps. Measured from the tonic, E minor looked like E major, so the
thumb took the "six sharps" escape and went to **F minor, four flats**: the
harder key, and the opposite of what the rule is for. The ladder in a minor
key now runs `Em F#m G#m Am Bm C#m Dm Em`, the relative minors of the same
white notes.

### `2026-12-28t the ledger stays with the stave` — the three steps

- commit `PENDING`
- cache `autopage-v250`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28t PENDING -m "the ledger stays with the stave" && git push origin v2026-12-28t`

*"덧줄은 유지 음표만 위아래로이동 음표 위치에따라 맨위 맨아래 필요없는 덧줄
지우기 순으로 하면 될것 같은데"*

A ledger line belongs to the stave, and the stave does not move when the key
does. So the ledger rows now come off the copy the way the stave's own lines
do — **across the whole band, without being told which notes are on them** —
and what the notes need is drawn again afterwards.

Rubbing them per note meant the rub was only as good as the reading. A
notehead the reader missed kept its line; the line went up a step with the
music and landed half a step off a degree, where no ledger line can be.

This was tried once before and took bites out of a slur. Two things make it
hold now:

- **The depth has a bound** (`28s`): the stave's own weight and two pixels.
  A slur at the top of its arc is thicker than that.
- **It only goes as far out as the music does.** Past the last note that
  needs a ledger there are no ledger lines, and the band down there is
  lyrics and the slurs that arch over them. Without that second rule a slur
  still comes back in 15 pieces where the page has 13 — measured.

Ghost lines half a step out of any key:

| fixture | `28s` | now |
|---|---|---|
| nocturne-in-e-flat | 72 | **41** |
| viola-and-piano-in-g | 14 | **12** |
| menuet-in-g | 21 | 20 |

With the slurs whole — 252 of 252 across a lyric rule — and every notehead
whole.

### `2026-12-28s the same pen drew the ledger` — the rest of the shaving

- commit `eea4ae4`
- cache `autopage-v249`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28s eea4ae4 -m "the same pen drew the ledger" && git push origin v2026-12-28s`

*"아까보다는 좋아짐. 여전히 좀 깎임."*

Reproduced on `fixtures/viola-and-piano-in-g.pdf`, so no more of the player's
own music was needed to finish it.

`28r` measured the ledger's thickness at seven places along the run and took
the middle answer. The seven came back:

```
[8, 8, 4, 8, 4, 8, 4, 8, 8, 6]      the line is four
```

A ledger line that runs through a **hollow** notehead passes along the
inside of the head's side wall, and a probe there measures the wall. The
middle of those is **eight**, and a rubbing eight pixels deep swallows the
side wall whole — at which point it is no longer ink passing *through* the
line, so the rubbing takes it. Half a notehead, gone.

The fix is not another way of measuring. It is a bound:

> **A ledger line is a stave line that happens to be short. The same pen
> drew it.**

So the rubbing is never more than **two pixels deeper than the stave's own
weight**. Enough for any line, and nowhere near enough for a notehead. The
measurement still earns its place — the stave's weight rounds to one pixel
on a chart whose ledger lines are drawn three, which is the fault that
started all of this — but it no longer gets to be wrong in a direction that
destroys the page.

Checked by eye on a hollow head sitting on a ledger: it came back as a
crescent of its top edge, and now comes back whole.

### `2026-12-28r the rubbing was shaving the noteheads` — and a check that watches the notes

- commit `351a740`
- cache `autopage-v248`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28r 351a740 -m "the rubbing was shaving the noteheads" && git push origin v2026-12-28r`

*"여전히 음표머리가 깎임"*

`28o` sized the ledger rubbing from the ledger's own thickness, measured at
one spot a quarter of the way along the run, on the reasoning that no stem
or head would be standing there. **They are.** A ledger line and the head
sitting on it are one piece of ink, and a quarter of the way along that
piece is often inside the head. The answer came back **a whole space**, and
a rubbing a space tall took the noteheads out with the line.

Measured now at seven places along the run, middle answer, and **capped at
0.45 of a space**. A line can be that thick and a notehead cannot. The cap
matters more than the measurement: a measurement can be wrong in a way that
destroys the page, and a bound cannot.

**And the tests were all watching the lines.** Two rules written to take a
line off the page have taken a bite out of the notes instead, and both
shipped, because nothing here was looking at the notes. So
`tools/staff.mjs` counts the ink in every notehead before the move and
after it — one in thirty allowed to measure short, for a head the turned
stem used to stand in or one a beam clips:

| fixture | noteheads | short of whole | allowed |
|---|---|---|---|
| nocturne-in-e-flat | 148 | 1 | 4 |
| viola-and-piano-in-g | 78 | 2 | 2 |
| menuet-in-g | 40 | 1 | 2 |

With the rubbing set a space thick it reports **24 of 148** and **15 of 78**
and fails.

### `2026-12-28q a hollow notehead is a notehead` — the root of all of it

- commit `f9e4d26`
- cache `autopage-v247`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28q f9e4d26 -m "a hollow notehead is a notehead" && git push origin v2026-12-28q`

Every ledger-line fault of the last few builds has had one cause behind it:
**the reader does not see hollow noteheads.** Nineteen of them on the
reported chart, every half note and whole note in the piano part. A note
nobody finds has a ledger line nobody rubs out, so the note goes up a step
and the line stays — and the sweep built to pick that line up could not
tell it from the top edge of the very head that was missed.

The kind was thrown away for sitting nowhere near a stave degree. It does
sit near one; its reported height **creeps down the page**. Four half notes
at one pitch on one stave:

```
ty 193.5   193.6   193.7   193.8
```

About a point and a quarter from the top of the page to the bottom, which is
half a degree. The last of them reads `-5.49` — a hair from rounding onto
the wrong line.

So the test says what the measurement shows. A kind the width of a notehead
that lands on three or more degrees **is** a notehead; one whose height
wanders is a notehead **whose place the file is guessing at**. `placeRuns`
already knows what to do with that — it finds the ink and puts the note
there — and it was written for exactly this engraver, for the beamed groups
it draws in one go.

| | on a ledger position | half a step out | bass notes found |
|---|---|---|---|
| the printed page | 132 | 51 (slurs lying flat) | — |
| `28n` | 75 | **139** | 12, 12, 15, 12 |
| `28o` | 123 | 105 | 12, 12, 15, 12 |
| **now** | **138** | **71** | **16, 16, 18, 16** |

With every ledger line owned by a note again, the sweep `28p` took out is not
needed: they are all rubbed and drawn the ordinary way, and no notehead is
at risk of being mistaken for one.

**And the rubbing itself was shaving the heads.** `28o` sized it from the
ledger's own thickness, measured at one spot a quarter of the way along, on
the reasoning that no stem or head would be standing there. They are: a
ledger line and the head sitting on it are one piece of ink, and a quarter
of the way along that piece is often inside the head. The answer came back a
whole space, and a rubbing a space tall took the noteheads out with the
line. Measured now at seven places along the run, middle answer, and capped
at 0.45 of a space — a line can be that thick and a notehead cannot.

**The tests were all watching the lines.** Two rules written to take a line
off the page have taken a bite out of the notes instead, and both shipped.
So `tools/staff.mjs` now counts the ink in every notehead before the move
and after it: at most one in thirty may come back short. With the rubbing
set a space thick it reports 24 of 148 and 15 of 78 and fails.

### `2026-12-28p the sweep ate the noteheads` — taken back out

- commit `719189c`
- cache `autopage-v246`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28p 719189c -m "the sweep ate the noteheads" && git push origin v2026-12-28p`

*"음표동그라미가 작아짐"*

The sweep `28o` added — the one that picks up the ledger lines of notes the
reader missed — eats hollow noteheads.

Its four conditions were: at a ledger degree the page uses, as long as this
engraver draws them, thin, and with paper above and below. **A hollow
notehead's top edge is all four.** It is a thin horizontal run about a
notehead wide, with paper above it and the inside of the head below — and a
head sitting in the space beside a ledger puts that edge exactly on the
ledger's row. Every half note and whole note in the piano part came back
with its top or bottom stroke taken off.

A leftover ledger line is a line in the wrong place. A notehead with a bite
out of it is the note itself damaged, which is worse. So the sweep is out
until it can tell the two apart.

What stays is `28o`'s actual fix, which is the one that mattered: the ledger
is rubbed at **its own measured thickness** rather than the stave's weight,
which on this chart rounds to one pixel where a ledger is drawn three. That
is 139 stray dashes down to 105.

What a hollow head has that a ledger line does not is **a matching run a
space away with the same ends** — the other side of its outline. That is the
test to write, and it can be measured on the fixtures, which have half notes
on ledger lines.

### `2026-12-28o the old ledger goes` — a line half a step out of any key

- commit `e5b0a60`
- cache `autopage-v245`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28o e5b0a60 -m "the old ledger goes" && git push origin v2026-12-28o`

*"덧줄이 없어도 되는곳에 여전히 있음"*

`28n` drew the new ledger lines the right length and left the old ones on
the page. They travelled up with the music and landed **half a step off** a
degree — a place no engraver ever puts a ledger line, and read as a pitch
that is not there.

**Why the rub missed them.** `stripLines` keeps ink thicker than the line it
is taking off, so that a beam lying along a stave line survives. The
thickness it compares against comes from the stave's own weight, which on
this chart rounds to **one pixel** where a ledger line is drawn **three**:
the one-pixel core took off the middle row and "thicker than the line" kept
the other two. Measured on one note, **117 pixels of ink and 115 after the
rub**.

A stave line survives that, because it is drawn again right across the band
a moment later. A ledger line is not drawn across anything. So the ledger is
now measured before it is rubbed — how long, where its middle sits, and how
thick — and rubbed at its own thickness.

**And the ones belonging to notes nobody found.** Every rub has to be told
where to look and the reader is what tells it, and the reader finds most
noteheads but not all: nineteen hollow ones on this page sit at a glyph
offset that disqualified them, and the line under a note that was missed was
never rubbed at all. So the ledger rows are swept afterwards for what is
left: at an exact ledger degree the page actually uses, as long as this
engraver draws them, thin, and with paper above and below. Four conditions
at once is a ledger line and very little else. Sweeping whole rows was tried
first and took bites out of a slur.

And then it is laid back down exactly where it was — *"오선지와 마찬가지로
덧줄은 유지하되"*. A ledger line is a stave line that happens to be short,
and the stave does not move when the key changes. A note that was sitting on
one and has gone up a step is now in the space above it, which is what a
reader sees: a line of the stave, in a place a ledger line can be, telling
the truth about the pitch above it. Deleting it instead left the note
hanging in the air with nothing under it.

Measured on the reported chart, dashes that look like ledger lines:

| | on a ledger position | half a step out |
|---|---|---|
| before the move | 132 | 51 (slurs lying flat) |
| after, on `28n` | 75 | **139** |
| after, now | 123 | 85 |

New check in `tools/staff.mjs`: the move leaves no ledger line half a step
out, counted before and after so a slur at that height cancels. Without the
thickness fix `menuet-in-g` goes 21 to 24 and it fails.

**Still open.** The hollow notehead itself is not recognised, so a half note
on a ledger comes back with the line it was sitting on still under it rather
than through it — a step out, but on a line the stave can have. Its offset from a degree drifts across the page, from
0.01 to −0.41, and what that drift is has not been worked out.

### `2026-12-28n a ledger line is a dash` — not a line under the whole bar

- commit `1175e36`
- cache `autopage-v244`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28n 1175e36 -m "a ledger line is a dash" && git push origin v2026-12-28n`

*"여기가 가로줄이 그냥없으면 되는데 있어서 엄청 헷갈리네"*

How long a ledger line is came off the notehead's width, and that width is an
**advance**, not a measurement. On the reported chart — Finale, stave spaces
of 5pt — a notehead advance reads **8.48pt** for a head nearer 6pt across, so
`w * 1.66` drew a **14pt** ledger where the printed ones are **6.7pt**. Three
notes in a row came back joined into one **25.7pt** line running under the
music: a sixth stave line, where the page has three short dashes. Exactly the
kind of mark that makes you read the wrong pitch.

There is no number to pick. Measured off the page instead:

| engraver | notehead advance | stave space | printed ledger |
|---|---|---|---|
| Finale (the chart) | 8.48pt | 5.00pt | 6.67pt — **1.33 spaces** |
| LilyPond (menuet) | 12.30pt | 9.00pt | 18.66pt — **2.07 spaces** |
| LilyPond (nocturne) | 7.47pt | 5.71pt | 11.33pt — **1.99 spaces** |

Neither a multiple of the notehead nor a multiple of the space is right for
both. So the line about to be rubbed out is measured first, and the new one is
drawn to match it — length and where its middle sits in the head. A note
arriving on a ledger the stave has none of to measure gets 1.7 spaces, which
is between the two houses.

New check in `tools/staff.mjs`: a ledger comes back the length the engraver
drew it. Measured to the pixel on both fixtures — 11.33pt and 18.67pt,
printed and drawn. With the old rule they come back 12.33 and 20.33.

### `2026-12-28m the chord patch spares the stave` — a bite out of the top line

- commit `65da4f2`
- cache `autopage-v243`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28m 65da4f2 -m "the chord patch spares the stave" && git push origin v2026-12-28m`

*"조옮김 했을 때 오선지 이외의 가로줄이 좀 깨지네"*

A chord symbol that moves is lifted off the page and written again, and the
patch that lifts it reaches below the symbol's baseline — brackets and commas
hang there, and a patch that stops at the baseline leaves their feet behind
under the new chord. On a chart whose symbols sit close above the music, that
reach went into the top line of the stave.

Measured on `fixtures/words-and-music-in-g.pdf`, up a tone: the top line came
back in **three pieces**, with 67 and 63 pixel gaps under the two symbols
that changed. The other four lines were whole.

The patch now stops clear of any stave line it would have crossed. The
symbol's own extent is never given up — its baseline, and how far above it
the letters reach — only the margin around it, which exists for descenders
and soft edges and is not worth a hole in the stave.

New measure, in `tools/staff.mjs`: every long horizontal run of ink on the
page, counted before the move and after it, across five fixtures. A line that
was one piece has to come back one piece. This is what a dozen separate rules
about slurs and beams and ledgers were all reaching for, and it is the one a
person actually sees. A line that moves with the music — a beam, a bracket
over the notes — is not a break and is not counted as one.

### `2026-12-28l watch first, turn later` — the start of a camera is not evidence

- commit `6fa640c`
- cache `autopage-v242`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28l 6fa640c -m "watch first, turn later" && git push origin v2026-12-28l`

*"초반에 카메라 인식이 좀 불안정함. 시간이 지나면서 좀 괜찮아지긴 하는데.."*

This is the half of the problem `first-gesture.mjs` has carried as **KNOWN,
unsolved** since it was written: three seconds after sitting up, a tilt in
the same direction as the posture the camera first caught did nothing, while
the other direction worked. One case of four passed.

It was the creep. Level is seeded from the one frame the camera opened on —
somebody leaning over the stand settling the iPad — and a posture far from
level is followed at the *slow* six-second tau, deliberately, because
adopting a held tilt as level dissolves the gesture underneath the player.
Three seconds of sitting up against six seconds of tau leaves level still
leaning, and a tilt measured from a leaning level, in the same direction, has
already spent most of its angle before it starts.

What that reasoning never separated is **acting** from **learning**.

For the first two seconds after level has been taken from a single frame, the
app watches, follows the head at a 400ms tau, and turns nothing. There is no
gesture to dissolve, because none can fire. By the time one can, level is
where the head actually sits. Four cases of four, in both directions, at one
second and at three.

The same window covers the rest of it. Auto-exposure and auto-focus are still
moving for a second or so after a camera opens, and landmarks found on a dark
or soft frame jitter — which is a flick to anything measuring how fast a head
moved. Thumbs wait for it too; the hand model reads the same picture.

Turning nothing, rather than merely being harder to set off. That was tried
first and the measurement killed it. Sitting up from a 25 degree lean is 25
degrees of movement away from a level that is 25 degrees wrong, arriving with
a flick and held still afterwards; a deliberate tilt is 20 degrees of
movement away from a level that is right, arriving with a flick and held
still afterwards. Inside the window those are the same measurement, and
raising the bar raises it for both — at 16 degrees the sit-up turned the page
at 0.8s and the real gesture turned it back at 4.2s. What separates a posture
from a gesture is time, and time is what a two-second window does not have.

The hand is different: a thumb is read from the picture alone and owes
nothing to a learned level, so the only trouble there is the jitter of the
first frames. That gets a longer hold — 560ms instead of 350 — rather than a
refusal.

The window does not restart every time a face is lost. A pianist reading the
left hand is away from the camera for seconds at a time, and coming back to
the same posture is the same player in the same chair — so it starts again
only when the level being taken is genuinely new. While it lasts the panel
says `SETTLING 1400ms — working out level, turning nothing`, because
silence there reads as the gesture being broken.

### `2026-12-28k the band waits for the draw` — it said nothing, then said something

- commit `3aca979`
- cache `autopage-v241`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28k 3aca979 -m "the band waits for the draw" && git push origin v2026-12-28k`

*"처음에 새로고침 조옮기면 nothing nothing page가 처음에 잠깐 뜨는데
필요없음"*

What the band says — notes, chords, both or neither — is worked out where the
page is drawn. The key changes before that happens, so the first look at the
band was always taken against the *previous* move's result, which on a freshly
loaded page is no result at all. It said **Nothing on this page could be
moved**, and a moment later said what had moved.

Nothing is worth saying until the draw has said it, so the band is held back
until then. A page already drawn in this key comes out of the cache without
being drawn again and nothing up there speaks for it, so that case says its
piece afterwards instead, from what the last draw left behind.

### `2026-12-28j a pinch is not a hold` — and a thumb gets the short band too

- commit `4507c8f`
- cache `autopage-v240`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28j 4507c8f -m "a pinch is not a hold" && git push origin v2026-12-28j`

*"악보를 확대만해도 pin이 뜸. pin은 hold할때만 나올수 있도록. 그리고 엄지로
바꿔도 1초만 나오면 됨"*

Spreading two fingers to read a small stave put a pin card on the screen
every time. Only the first of the two pointers was ever looked at: the second
`pointerdown` overwrote the timer handle without clearing the timer it
replaced, so the first went on running and opened a card six hundred
milliseconds into the zoom. Nothing cancelled it either, because the browser
handles a pinch itself and sends the page no `pointermove` while it does — so
the press was never told it had stopped being still.

Fingers are now counted on the window, in capture, because the second finger
does not have to land on the score for the gesture to be a pinch. Two of them
is never a press. A zoom this never saw the start of is caught as well: the
page scaling or being panned under a finger ends a press that is waiting.

And the key band is 1.2 seconds for a thumb too. The longer one is left for
the two cases that are news rather than confirmation — a move that managed
nothing, and a score that comes back still in another key.

### `2026-12-28i the key band gets out of the way` — a notice, not a sign

- commit `387a851`
- cache `autopage-v239`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28i 387a851 -m "the key band gets out of the way" && git push origin v2026-12-28i`

*"키를 바꾸고 바꿨다는 notice가 너무 길게나옴 1초정도면 충분함"*

Six seconds, and shown again every time a page was drawn — because the line
that writes it runs where the page is drawn, which is the only place that
knows whether the notes moved, the chords moved, or neither did. Over a
transposed set that is a box sitting on the music nearly all the time, and
the screenshot shows it over the bottom stave.

It belongs to the change, not to the state of being in another key. So it
appears when the key moves and not when a page is drawn, and a move somebody
made with their own hand on the control gets **1.2 seconds**: they know what
they pressed, and the box is over the music.

Four seconds for the two cases where it is not a confirmation:

- a thumb moved the key, which can happen without being asked for, and the
  band is the way back from it — a second is not long enough to notice an
  accident and undo it,
- and a move that managed nothing, which is news rather than confirmation.

A score that opens still transposed says so for the same four seconds. Its
chords are read after the first page is drawn, so the band is written before
the key it names is known — a band that is already up is now brought up to
date without its clock being restarted.

### `2026-12-28h ask the camera for less` — it was never going to answer

- commit `9dfaa29`
- cache `autopage-v238`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28h 9dfaa29 -m "ask the camera for less" && git push origin v2026-12-28h`

`28g` was wrong about the cause and the log says so plainly:

```
camera FAILED TimeoutError at camera after 9117ms (model 0 cam 9116)
  budget=10000 permission=granted attempt=7
```

The budget climbed its whole ladder and the camera still never answered. Ten
seconds, permission granted, nothing refused. A request that does not answer
in ten seconds is not a slow camera, and no amount of waiting fixes it. The
time ladder stays — a camera that answers in 1.9s is real and `28g` serves it
— but it is no longer the only thing that gets tried.

Three changes, and a fourth that is only a measurement:

- **A second ladder: the same camera, asked for less.** 720p from the front
  camera, then the front camera, then any camera at all. Climbed only once
  the clock has nothing left to give, so a genuinely slow camera gets its
  long wait at full resolution first. The rung is remembered.
- **A tap no longer undoes the tap before it.** Taking over a start a *timer*
  made is right: it has no user activation and cannot succeed where a tap
  can. Taking over one a tap made threw away a request with nine seconds
  still to run — and because the request never reached its own deadline, the
  app never learnt the wait had run out. Somebody tapping every three seconds
  because nothing was happening was holding the recovery down.
- **The abandoned request is now followed to its end.** Whether it answers
  late, says no late, or is never heard from again is the one fact that tells
  a slow camera from an unanswerable request, and the app had never written
  it down.
- **The Setup panel lists the cameras the browser can see**, with what is
  being asked for and the budget, because "there is no camera here the page
  can see" and "there is one that will not open" are different bugs and
  nothing in the report could tell them apart.

### `2026-12-28g a camera that needs longer` — the budget was the bug

- commit `0fe44ee`
- cache `autopage-v237`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28g 0fe44ee -m "a camera that needs longer" && git push origin v2026-12-28g`

The camera still would not start after `28f`, and the Setup panel said why:

```
camera FAILED TimeoutError at camera after 1201ms (model 0 cam 1201)
  budget=1200 permission=granted attempt=9
camera FAILED TimeoutError at camera after 2142ms (model 277 cam 1864)
  budget=1200 permission=granted attempt=2
```

Permission granted, nothing refused, nothing hung. That phone's
`getUserMedia` answers in about 1.5 to 1.9 seconds and the app was giving it
1.2 — so every attempt was cut off at exactly the budget, ten of them in
twenty seconds, for ever. Not caused by `28e` or `28f`; the short budget has
been there since the day a camera held by another app cost somebody a page
turn, and this is the first device slow enough to fall through it.

A timeout with permission granted now reads as a camera that was still
working, so the budget climbs — 1200, 1800, 2700, 4050, 6075, 9113, and then
the ten seconds a refused-or-busy camera already gets — and the rung is kept
in `localStorage`, so a slow phone climbs it once in its life rather than
once per launch. A refusal does not move it.

### `2026-12-28f the camera comes first` — the key reading got off its thread

- commit `9b3fa69`
- cache `autopage-v236`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28f 9b3fa69 -m "the camera comes first" && git push origin v2026-12-28f`

*"갑자기 starting the camera. tap to.. 이런게 나오네 카메라 작동이 안되는듯"*

Reading the page's key signature is a render of it at three pixels to the
point: tens of milliseconds of the one thread the camera also starts on.
`28e` asked for it from `render()`, which is called from everywhere —
including the camera's own retry, which calls `render()` every time it fails.
So a camera that was slow to come up made the main thread read the page, and
read it again, and again, while the screen said *Starting the camera…*.

Three things, each of which would have been enough on its own:

- it is asked for in a gap now (`requestIdleCallback`, or a second's wait
  where there is none) rather than in the middle of drawing,
- never while a camera start is in flight — an idle callback with a timeout
  fires whether or not the thread is idle,
- and never twice at once: five askings read the page once and all five get
  the same answer, which is what the retry was producing.

`render()` does not ask for it at all any more. A score is read when the
thumb is switched on, when a score is opened with the thumb already on, and
for nothing when a page has been moved, because moving it read the page
anyway.

### `2026-12-28e a thumb moves any score` — the gesture caught up

- commit `d646aaa`
- cache `autopage-v235`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28e d646aaa -m "a thumb moves any score" && git push origin v2026-12-28e`

*"thunbs인식이 안되는데? 악보조옮김에 엄지 인식되게해줘"*

Four places asked whether the score had chord symbols on it before letting a
hand do anything, and every one of them was right until yesterday:

- the vision loop did not call the hand at all without them,
- the hand frame returned early and said "no chords on this score to move",
- the thumb, once held and counted, was answered with "No chord symbols on
  this score to move",
- and the diagnostics line said the gesture was off for that reason.

The notes move now, so a score with no chord symbols is not the exception —
it is the piano part, which is most of the music anybody practises. All four
are gone. A thumb is seen, held, counted and acted on whatever is on the
page, and the band says what moved as it does for the buttons.

### And the ladder is climbed from the printed key

A thumb steps a tone, except out of E and B where a tone lands on six sharps
and a semitone lands on a white note. Which key the page is in was read off
its first chord symbol — so a score with none was assumed to be in C and
stepped a tone whatever it was really in.

**The stave's own key signature is printed evidence.** It is read now, once
per page and only for somebody who has switched the thumb on, because + and −
always step a semitone and need no reading at all. A page that has already
been moved has been read for nothing, so it is kept from that instead.

### Which turned up a key signature read as music

A sharp is 1.11 spaces across in LilyPond's font and a notehead is 1.30, so a
sharp is 0.85 of a head — inside the window that says "near enough the same
width to be another kind of notehead". It held for one sharp and for two,
because a key signature has to reach three before it sits on three different
degrees, which is the other half of that test.

From A major on, the sharp was called a notehead. The first notehead on the
stave was then the first sharp of the key signature; the window the signature
is read in runs from the clef to the first notehead, so it was empty. **Every
piano part in A, E or B came back reading as C**, and moved as though it were.

Where a mark stands does not depend on the font. A key signature is written
once, at the head of the stave, and a notehead that never gets past the first
fifth of one is a stave with no music on it.

### `2026-12-28d the notes move in Volti` — the whole feature, in the app

- commit `9ea2ef0`
- cache `autopage-v234`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28d 9ea2ef0 -m "the notes move in Volti" && git push origin v2026-12-28d`

*"악보 transpose기능 volti메인에 합쳐줘"* — and *"transpose한건 pdf저장은 안되게
하자"*, then *"손글씨 pdf 저장은 살려줘"*.

The move has lived in `staff.html` since it was written: a page of its own
that draws a score at three pixels to the point and moves it. The app beside
it moved the chord symbols and said so in a band across the foot of the
score. They are one thing now.

**Every open score gets the Key control**, not only a chart with chord
symbols on it. A piano part has no chords and every note on the page, and
whether a page can be read is not a thing to decide before anybody has asked.

**Three pixels to the point, on a phone as well.** A page fitted to a phone
is drawn at about one and a half, and the stave reading needs three — two is
enough to find the lines and not enough to keep a beam's edge through the
rubbing out. So the move is done on a copy drawn at three and scaled back
down to what the screen asked for. The notes land in the same places on a
phone as on a tablet, and the page is still the size the screen wanted.
Measured: a 411-pixel canvas, which is a page drawn at seven tenths.

**The screen says what it managed** — `Notes in A`, `Notes and chords in A`,
`Chords in A`, or `Nothing on this page could be moved`. A page the reader
throws on still moves its chords and still reads, and the throw goes to the
diagnostics.

Costs: 41ms for the first transposed page, and a page turn is still a blit at
21ms, because the pages either side are rendered ahead as they always were.

### And what leaves as a file

A PDF of a moved page would leave in a key no engraver set, to be printed,
put on a stand and read by somebody who never saw this app and has no way of
knowing which parts of it were moved by measurement rather than typeset. So
nothing about the key is exported.

The handwriting is a different thing. It is the player's own, they want it
whatever the screen is showing, and holding it back to make a point about the
key would be taking their fingerings hostage. **PDF with my writing** is
always offered and is always burned from the stored file, as printed, with
the writing on it — and the panel says which key it will come out in,
because finding that out after sending it to somebody is finding it out too
late.

The writer has lost the chord-moving it used to do: nothing asks for it now.
`burnIntoPdf` takes the strokes and the bytes.

### `2026-12-28c fewer words on the card` — and bigger ones

- commit `46779b3`
- cache `autopage-v233`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28c 46779b3 -m "fewer words on the card" && git push origin v2026-12-28c`

*"the pages turn when you do 문구 없애고 tuner metronome 에서 already open이라는
문구 필요없음"*

Both were saying something the line next to them already said. "PDF for
musicians. The page turns when you do." sat above four lines the first of
which is about turning, and "already open" was arguing with a reader who had
not yet asked the question.

What the space buys: the four lines go up from 34px to 38 and the code from
600 to 610 across. A card that is held up is read at whatever distance the
room allows, and every point of type is worth more than a word.

### `2026-12-28b the card says what it is` — four lines above the code

- commit `96257a0`
- cache `autopage-v232`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28b 96257a0 -m "the card says what it is" && git push origin v2026-12-28b`

*"이 카드를 다시만들라는건데"* — the card in **Tell someone about Volti**, the
one held up to be scanned.

It had a name, a line about page turning, and a code. That asks a stranger in
a rehearsal room to scan first and find out afterwards. It now says what the
app is in four lines, above the code:

```
Turn and transpose without a hand
A link, a voice, a note pinned to the bar
Tuner and metronome, already open
Teacher, student, band — one copy
```

The code is a little smaller to make room and still fills more than half the
card's width, which is what it is held up at. The text that goes with the
picture when the card is shared says the same four things in a sentence.

And the card now records where it drew the code, so the check that every
module is the encoder's reads it off the card instead of being told the
layout a second time — that check went red on this change for no reason
other than having the old numbers in it.

### `2026-12-28a a narrower natural` — and room between a sign and its note

- commit `ffde2dd`
- cache `autopage-v231`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-28a ffde2dd -m "a narrower natural" && git push origin v2026-12-28a`

*"제자리표가 좀 넓어서 그런지 음표를 약간 가리네 제자리표를 조금 좁게 그릴수 있을까"*

Two things, and the second is the one that was really doing it.

**The natural is drawn narrower** — about half a space across rather than
five eighths. A natural is the tallest of the three signs and the slimmest,
and the one here was as wide as a flat. Its two uprights are drawn on whole
pixels now as well: a stroke an eighth of a space wide landing half way
across two pixels is drawn at half strength in each, so one upright came out
black and the other grey, which reads as a mark that is not quite printed.

**And the new sign is set against the left of the space the old one took.**
The sign that replaces another is rarely the same width — a flat replaced by
a natural, a natural by a sharp — and the gap to the notehead is the gap the
engraver left. Centring the new sign on the old spends half of any room it
saves on moving closer to the note. Setting it against the left of what the
old sign occupied is safe, because that is where the old sign was, and it
leaves every pixel the new sign does not need on the side where the note is.
A sign wider than the one it replaces goes against the right of that space
instead, so what it overruns is the empty side.

On the fixture a natural now stands between a third and two thirds of a
space clear of its note, where before it was a third at best.

### `2026-12-27k a note that had a sign still has one` — courtesy accidentals

- commit `093cd31`
- cache `autopage-v230`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27k 093cd31 -m "a note that had a sign still has one" && git push origin v2026-12-27k`

*"제자리있는곳에 음표하나가 올라갔는데 거기에 제자리 기호가 빠지면 안됨. 플랫있던곳은
제자리 기호 붙여야 하는데 여전히 안붙어있음"*

A sign the new key already gives is a sign an engraver setting the page fresh
would not write, and that was the rule here: work out what the note needs,
compare it with what the key signature already does to that letter, and write
nothing when they agree.

The page is not being set fresh. The old sign is rubbed out either way — it
has to be, because it says the wrong thing now — so "write nothing" means the
reader, who saw a flat beside that note a moment ago, is handed a note with
nothing beside it at all. A flat in E flat that becomes a plain note in E
came back bare. So did a note that had moved a step in order to be spelt
properly.

**A note that carried a sign carries one.** Writing it again where the key
already gives it is a courtesy accidental, which is what an engraver
transposing a part does, and which is never wrong to read. `keySignFor` had
no other caller and has gone with the rule.

## And then the chart itself

The chart the report came from was read back, and it had four more faults on
it. All four were invisible on fixtures engraved by LilyPond and plain on a
page out of Finale.

**A natural was read as a sharp.** The three signs were told apart by width,
and this font draws a natural four fifths of a space wide — the far side of a
threshold set where LilyPond's two thirds and one and a tenth sit. Every
natural in the music was read as a sharp, which is why the note went up a
step and came back with a sign that said the wrong thing.

Width cannot do this job. The shapes can: a sharp is two uprights crossed by
two bars and reads the same upside down; a natural is two uprights joined by
two bars, the left one high and the right one low. Measured across three
fonts, a natural's uprights are offset by a fifth of the glyph (0.18 to 0.23)
and a sharp's by a twenty-fifth (0.04). A flat has one upright, and that is
read two ways now — one upright, or ink nearly all above the line.

**A flat in the music was thrown out for being a rest.** A rest is about two
spaces wide and a sign about one, so anything wider than one and a half was
not a sign. But Finale sets a line of music as runs of text and the width
that comes back is the run's share, not the glyph's: the three flats of the
key signature came back as 1.01, 1.01 and 0.85 spaces, and the one flat in
the music as 1.49. A mark drawn with the key signature's own glyph is that
sign at any width — the key signature is a labelled example — and only an
unfamiliar glyph is measured.

**Rubbing out the old sign took a bite out of the beam over it.** The box is
two spaces wide and nearly four tall and it was whited, with the stave lines
drawn back across it. Everything else inside went: a beam passing a space
above the note, a slur, a tie. The mark is rubbed out now and not the box —
the ink inside that does not carry on outside it — with the rows a stave line
runs along put back from the line's own pixels either side.

**The new sign was set from the old one's claimed width** and landed on top
of the note. It is set from the old one's ink now, measured no further right
than the notehead it belongs to.

And one that is not about accidentals at all: **A♭mM7 was not a chord.** A
minor-major seventh has two quality words and the pattern allowed one, so the
root was rewritten and `mM7` was left beside it in the old font.

### `2026-12-27j the spelling a player reads` — and the note that goes with it

- commit `5713552`
- cache `autopage-v229`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27j 5713552 -m "the spelling a player reads" && git push origin v2026-12-27j`

*"임시표 제자리가 있으면 반키 올릴때 제자리 있는 음표를 한칸만 올리고 플랫은 제자리로
바꿔줘"* — and that is exactly the rule, once you follow it back.

A key signature is replaced wholesale. The accidentals **in the music** have
to be worked out one at a time, because what each one says depends on the key
it is read in, and that arithmetic was already here and already exact. Exact
and, taken literally, unreadable. In E flat, up a semitone into E:

| written | sounds | the numbers say | a player wants |
|---|---|---|---|
| D♭ | D♭ | D♮ | D♮ — same place |
| A♮ | A | A♯ | A♯ — same place |
| B♮ | B | **B♯** | C♮, a step up |
| E♮ | E | **E♯** | F♮, a step up |
| F♯ | F♯ | **F𝄪** | G♮, a step up |

The last one was worse than ugly: there is no sign for a double sharp in the
three this draws, so nothing was written at all and the note was left sounding
a semitone wrong.

Each of those is a plain note one letter along. So the three spellings of the
arriving pitch are compared and **the one with the fewest accidentals wins**,
the move's own letter breaking a tie — which is what keeps A natural as A
sharp instead of respelling it B flat. Across all twelve keys and all
twenty-three moves, no note now needs two signs to spell.

And then the note has to go. A change of key moves every note by the same
number of steps; that is the whole principle the band move rests on, and
respelling breaks it for one note at a time. So that head is lifted on its
own — the band move, the size of a notehead: the stave lines rubbed out of
the copy, the gap the head leaves filled from the line's own pixels on either
side of it, the copy laid down half a space higher with multiply. The stem
comes along for free, because the piece of it inside the box rises with the
head, which is what a stem does when its note moves; all that is left is to
carry the stem across the gap on the other side, out of its own row.

## And then lowering one

*"반키 내리는것도 해줘"*. The arithmetic was already symmetrical. The page
was not, and looking at it turned up four separate faults, three of them old
and one of them the reason the other three had never shown.

Going down a semitone from a **sharp** key is where the flats are. A chart in
G lowered a semitone is in G flat, the letters do not change, and almost every
accidental in the music has to be respelt a step lower: F♮→E♮, B♭→A♮, E♭→D♮,
A♭→G♮. That is the common case, not a corner one — and it was the one path
nothing had ever been run down.

**A flat in a sharp key was read as a sharp.** The three signs were told
apart by width, and a flat is wider than a natural and narrower than a sharp,
so the threshold put it on the wrong side. In a flat key it never showed,
because the key signature is a labelled example of a flat and every flat in
the music matched it. In a sharp key the example is a sharp and there is
nothing to match, so every flat on the page was moved as though it said the
opposite. They are told apart by shape now: a sharp and a natural are each
built on two uprights, a flat has one with a bowl hung off it. Width then
separates the other two, which it does well once the flat is out of the way.

**An accidental on the first note of a system was not in the music.** The
fixed furniture at the head of a stave — clef, key, time — is everything
before the first notehead, and that swept up the sign belonging to that note.
It set the left edge of the moving band to the right of it, so the note moved
and its sign stayed behind, and the sign was never even read. Everything
fixed stands at least two spaces clear of the first notehead; a sign that
belongs to it is set about a third of a space away, at its own height. That
is the test now.

**A ledger line followed its note down.** A note that comes off its ledger
is not on a ledger any more, and the line cannot simply be rubbed out of the
copy the way a stave line is: where it runs through the notehead the two are
one piece of ink, so the rule that keeps what passes through a line kept a
stub of ledger on each side of the head. The copy keeps the ledger inside the
head's own width, where it cannot be seen; the page keeps nothing.

**Six flats were printed on top of one another.** One sharp becomes six flats
on the way from G to G flat, and the room a single sharp was printed in is a
sixth of what six flats would like. They were already being set closer
together to fit — close enough, on a system with no time signature to stop
at, that they landed one on top of the next and the key came out as a black
smudge. They are drawn smaller as well as closer now.

And **the top of a flat is higher than the box that rubbed it out**: a flat
is nearly all above the note it belongs to, and the box reached one and three
quarter spaces, which left a tick of every flat on the page behind.

### `2026-12-27i the slur comes back whole` — a pin is a mark, not a box

- commit `c33421b`
- cache `autopage-v228`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27i c33421b -m "the slur comes back whole" && git push origin v2026-12-27i`

*"이음줄 안깨지게 하는건 안어려울것 같은데 엉청어렵나봐"* — it was not hard. It
was two faults wearing the same face, and the first one hid the second.

Marks that must not move are **pinned**: lifted off the page before the
move, rubbed out of the copy that travels, and laid back down afterwards.
A pin was a rectangle, and the rectangle is a guess at how much room a mark
needs — a guess that has to be generous or it clips the mark. A lyric rule
is a dash half a space tall; the guard around it is a text line two and a
half spaces tall. A slur arching over the words is inside that guard.

So the slur was rubbed out of the music that moved, and the old rectangle —
paper and all — was stamped back over whatever had moved into its place.
The curve came back in two pieces with the middle missing.

**A pin is now trimmed to the ink in it**, only the mark's own non-paper
pixels come out of the copy, and it is laid back with `multiply` so what
moved underneath is still there around it. A guard holding nothing at all
is not a pin.

That fixed the chart the report came from. It did not fix the fixture
written to prove it, because the rest of the fault was one level further
in: **the ink inside a guard is not all the guard's ink.** Where the slur
crosses the word, the slur's own pixels are in the word's box, so trimming
the box still took them.

A mark that runs out of its guard is not the mark the guard is for.
Everything that passes through — a slur, a tie, a beam, a hairpin — leaves
by one side and comes back in on the other; the word, the rest, the clef,
the rule the guard was drawn around sits inside it. Each piece of ink in a
guard is now followed, and one that carries on outside is put back to paper
before the box is used.

### `2026-12-27h the rests stay where they are` — and the seam at the key signature

- commit `f319ea5`
- cache `autopage-v227`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27h f319ea5 -m "the rests stay where they are" && git push origin v2026-12-27h`

*"오선지를 안움직이고 음표만 움직이고있는거라면 쉼표들은 움직일필요 없음"* — right,
and they were moving. `27g` stopped pinning any mark whose place was a
guess, because a pin in the wrong place stamps the old page over the new
one. That was too broad by two kinds of mark.

**A clef is set as `"& "`** — one glyph and the space it is spaced with —
and a space counts as a character, so every clef on the page was called a
run and left unpinned. It stayed put only because the band begins after it.

**And a rest, with the dot beside it.** What a run loses is the places of
the chunks pdf.js joined together, and it joins them because they follow
one another along a line — which is what a row of noteheads does. A rest
and its dot are written in one go, so the dot really is at the rest's own
height. Treating it as a guess sent the dot up a step on its own while the
rest stayed where it belonged.

Only the marks after the first in a run that begins with a notehead are
guesses now. All twelve rests on the chart are pinned again, and so are all
eight clefs; the dots after noteheads still travel with their note, which
is where they belong.

**The seam at the key signature.** The page's own stave line is drawn soft —
three rows of 64, 0 and 191 — and the one put back after a key change is a
hard bar of three black rows. The box is cut to what the new signature
needs, which stopped four pixels short of where the moved band begins, so a
strip of the original survived between two redrawn stretches and read
lighter: a hairline break through all five lines, just after the key
signature, on every system. The lines now go back as far as the music when
there is nothing in between, and stop at the time signature when there is.

**And the bar lines, once more.** *"오선지를 완전히 닫는건 마디야"* — a bar line
closes the stave and stops; a stem carries on to its beam. That is in the
reader now, and it is worth having: on the chart it rejects the stems that
reach above the stave. Two other readings of the same idea were measured
and do not hold, which is worth writing down —

| | real bar lines | stems |
|---|---|---|
| fills the stave top to bottom | 100% | **100%** |
| ink touching it within a space | 0–37 rows | 0–28 rows |
| carries on above the top line | 0.00–0.07sp | 1.66–2.98sp |

So "closes it completely" does not separate them, because a stem under a
high beam closes it too; and neither does "stands apart", because engraved
music sets a note hard against a bar line. What separates them is what is
attached: a notehead at the foot, or a beam above.

### `2026-12-27g where the note really is` — four things that were shredding a page

- commit `f34578d`
- cache `autopage-v226`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27g f34578d -m "where the note really is" && git push origin v2026-12-27g`

**Take this one if a transposed page comes back with its beams in pieces
and bites out of its noteheads.** *"한키올렸더니 여전히 깨지는데 하나씩
해결해보자"* — the same Finale chart, up a tone. Four separate faults, found
one at a time by taking each step of the move away and putting it back.

**A PDF does not have to draw one note at a time.** Finale draws a beamed
group with a single show-text operation — `"œ œ œœœ"` — and pdf.js reports
that as one item with one position, so every notehead in it comes back at
the run's own baseline, evenly spaced across its width. On this chart that
is **115 of the noteheads, on every stave**: read as rows of notes at one
pitch, in the wrong places. Everything downstream believed them.

The page itself knows better. A notehead is the one solid thing of its size
on a stave, and the finder written for photographs finds it on a rendered
page without any trouble. So the glyph says *that* there is a note and
roughly where along the stave; the ink says where it sits. **111 of the 115
were put back.**

**A mark whose place is a guess cannot be pinned.** A pin is a rectangle of
the page kept back and laid down again after the move, so a pin in the wrong
place stamps the old page over the new one. The rests, dots and flags that
Finale draws in the same operation as the notes were pinned at those guessed
positions.

**A notehead's shoulder is as thin as the line it sits on.** The rubbing
that takes a stave line out of the moving music is cut "a row or two wider
than the line" — on this chart seven pixels against an eight-pixel notehead.
Ink that reaches past the line is kept, and a shoulder does not reach. Now
ink *outside* the line's own rows whose run is taller than the line stays
where it is; the line's own rows still go, and since the line is drawn again
across the band afterwards, a beam that touched one reads as whole.

**A stem is a column of ink spanning the stave, and so is a bar line.** When
a beamed group hangs low notes under a high beam every stem runs the full
height. Six stems of one group were taken for bar lines, and each had its
column cut out of the music and a bar line drawn back over the gap. What
tells them apart is what is attached: a stem has a notehead at its foot.

New fixture `fixtures/small-and-beamed-in-g.ly` — a point of stave line
against an eight-pixel notehead, and low notes under high beams. On it,
seven columns span the stave and four of them are bar lines.

### `2026-12-27f the chord is the whole chord` — and a readable page is left readable

- commit `25b92e7`
- cache `autopage-v225`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27f 25b92e7 -m "the chord is the whole chord" && git push origin v2026-12-27f`

**Take this one if a chart with flats in its chords comes back a semitone
wrong, or if a readable page comes back looking like a bad photocopy.**
*"이악보 조옮기면 이렇게 깨져 이악보뿐 아니라 어제부터 전체적으로 깨져"* — a
Finale export of 밤편지, in E flat.

**A chord symbol is not always one piece of text.** Finale writes `AbM9` as
three runs: the letter in the text font, the flat as a glyph of the *music*
font set higher and to the right, and `M9` smaller again. Read one run at a
time that is an `A`, so taking the chart down a semitone turned every A flat
into **G sharp** — a semitone above where it belongs — while `Gm7` and `Cm7`
moved correctly to `F#m7` and `Bm7`. Half a chart right is worse than none
of it: a guitarist has no way of telling which half.

A symbol is now grown rightwards from its letter for as long as the next
piece is touching it and the whole still reads as a chord. `A` takes the
flat beside it because `Ab` is a chord; it does not take the lyric after it,
because `Ababy` is not. And `M` is a quality like any other — without it the
root was covered and rewritten while `M9` stayed where it was, in the old
font, beside the new chord.

**A page whose notes came out of a font is not a photograph.** How much of a
page is neither ink nor paper is what tells a scan from an export, and it is
a margin rather than a wall: our own digital fixtures measure under one and
a half per cent and a scan seven and up, but this chart — dense, with a
watermark across it — came in at **3.21 against a scan's 4.04**. It was then
cleaned up as though it were a photograph: a one-bit copy of the whole page
painted over the canvas, with rings drawn on it, while its own staves were
used to move the music. That is the "전체적으로 깨져", and it has been there
since `27a`. Two things now stop it — the cleaned page is kept only when it
finds *more* staves than the page did on its own, and a page with a music
font is never cleaned at all — and either alone is enough.

**A key signature is written on a stave.** Finale sets its tempo mark over
the clef in the same font as the music, so on the last system the first mark
after the clef was the crotchet of `= 80` rather than the first flat. That
system alone read as one sharp on a page in three flats, and came back in
the wrong key with its new signature printed over the old one.

Known and not fixed: where a PDF draws several noteheads with one
show-text operation, every one of them is reported at the same height. On
this chart that is the last system, whose notes all read as B flat. The
stave still moves as a whole and by the right amount; what is wrong is any
work that depends on a single note's pitch.

### `2026-12-27e which ink is a word` — the clef a viola reads, one page one key, and the lettering

- commit `91d62ef`
- cache `autopage-v224`
- **tests: see the pull request.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27e 91d62ef -m "which ink is a word" && git push origin v2026-12-27e`

**Which ink on a photograph is lettering.** *"글자인지 아닌지 구분하는것도 해줘"*, which
is the thing standing between reading a photograph and moving one: a PDF
says which of its marks are words and a photograph says nothing, so a page
moved without knowing takes the lyrics down a step with the notes.

What gives it away is the baseline. Letters stand side by side on one, and
they are the only thing on a page of music that does — a notehead's bottom
is wherever its pitch puts it, a stem's wherever its beam leaves it. So the
question asked is not "is this mark a letter", which at this size on this
paper is unanswerable, but "do several marks stand on the same line", which
is a question about a whole row at once and survives any amount of blur.

Checked the way the score reading is checked, against something the reader
has never seen: `fixtures/scanned-words.pdf` is a photograph of
`fixtures/words-and-music-in-g.pdf`, and that one still has its text layer.
**125 of the 130 letters near a stave came back, in 68 words, with one box
that held no letter.** On a real Korean lead sheet — 비와 당신, a heavy
photocopy — the Korean lyrics and the chord symbols are boxed and nothing
on the music is.

Three things had to be true and each has a check of its own. Nothing
between a stave's top and bottom line is a word, so the stave is cut out. A
mark whose ink carries on into that cut is standing on the stave — the top
of a clef, the stub of a stem — and is not a word; without that one, eleven
boxes land on the music of a page whose only words are its title. And the
word finder reads a copy of the page with **nothing done to it but the ink
cut**: the gap-closing and the long bridge are repairs for a stave line and
they weld "Let the morning find us" into one piece of ink thirty spaces
long. Reading the repaired copy costs 36 of the 125 letters.

It still does not move. A lone word with no neighbour on its line — an
`mf`, a bar number — is not found, because one mark is not a row.

**Take this one if a scanned page reads the wrong clef, or no clef at all.**
A screenshot of page two of nine: twelve staves found, two hundred and
seventy-nine noteheads ringed, and under them `bass C · clef? · bass C ·
bass C · clef? · treble C · clef? · clef? · clef? · clef? · clef? · clef?`.

**Six staves in twelve read nothing because a line is thicker than it was
allowed to be.** Three rows was a generous allowance for a stave line on an
engraved page. A photocopier lays one down four rows thick and fading, and
the row left over puts ink in every column of the stave — which welds the
brace, the clef, the key signature and the first bar of music into a single
shape running from the left edge, with no clef in it to find. Each line is
now grown from its middle for as long as the row is still mostly ink the
whole way across, which on that strip of the page is what only a stave line
ever is. All twelve staves now offer their clef.

**And a viola's clef was being read as a bass clef.** A C clef covers every
part of the stave a bass clef covers and more, and the test for a bass clef
had no floor under it, so the C clef answered to it. A third of the staves
on this score are viola staves and every one of them would have been moved
by a sixth — silently, since a bass part is an ordinary thing for a stave to
be. The two measure six half-spaces tall against seven, which on a
photocopy is no difference at all; what is a difference is where the weight
sits. A bass clef keeps everything in the top half of the stave — a quarter
of its ink below the middle line at most — and a C clef is drawn
symmetrically about that line and puts half of it there. Three times over,
and it is the difference the clefs are for: each one is a drawing of the
line it names.

On the scan this was written for: **twelve clefs in twelve on page two**,
and 76 of 84 over the seven pages it can read — several of the eight being
pages where the top staff really is a treble clef, not a viola staff.

**One page, one key.** A lone sharp standing after the clef and a crotchet
standing after the clef are the same width, the same height and at the same
place on the stave, and no amount of measuring one stave tells them apart.
Twelve staves of a page are twelve readings of the same key signature, so
they are now read as one: whatever most of them say. Page two of that scan
had nine staves saying C and three saying F or G; page three had nine saying
G. Both now read one key for the page, and both are right — the piece
changes key between them.

Costs a page where the key changes half way down, which is rare against
three wrong staves on every page, which was happening every time.

New fixture: `fixtures/viola-and-piano-in-g.ly` and the photograph of it,
`fixtures/scanned-viola.pdf` — three staves to a system with the top one in
alto clef, which is the shape of the score that sent us looking.

### `2026-12-27c the key signature on a photograph` — and the lines with holes in them

- commit `e651fc0dcf4ca6335e245f637dd2d4ae03ee5d77`
- cache `autopage-v222`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27c e651fc0 -m "the key signature on a photograph" && git push origin v2026-12-27c`

**Take this one if a scanned page says it is too faint to read.**
*"조표도 해줘"*, and then a screenshot of page one of nine saying nothing
moved.

**The clef and the key signature, read off a photograph.** Both by where
they sit rather than what they look like, which is the only thing a
photograph gives reliably: a sharp and a flat on a scan are both a blob half
a space wide and two tall. A clef is placed by the line it names, and a key
signature starts on the top line but one if it is sharps and the middle line
if it is flats — two spaces apart, which no amount of blur closes. On our
own photographed fixtures: `treble G (1 sharp) · bass G (1 sharp) · treble G
(1 sharp)` and `treble Eb (3 flats)`, both exact. On a real scan it is right
on some staves and silent on others, and it refuses the viola's alto clef
rather than guessing.

**And the two pages that read nothing now read almost everything.** A tired
photocopy prints a stave line in lengths — two hundred pixels of it, eighty
of nothing, two hundred more — and the gap-closing here filled anything
narrower than a point, which is useless against a hole that big. A row that
is already half ink across most of the page is a line with holes in it;
nothing else on a page of music is that shape. Those rows, and only those,
now have their holes filled however long they are.

| page of the scanned Faber edition | before | after |
| --- | --- | --- |
| 3, 4, 6, 7 | 12 | 12 |
| 2 | 7 | **12** |
| 8 | 11 | **12** |
| 9 | 9 | **12** |
| 1, 5 | 0 | 0 |

Pages 1 and 5 are still unread, and that is the honest state: on those the
line is not in lengths, it is gone for most of the width. Threshold, lean,
thickness and bridge were all tried and measured.

### `2026-12-27b the noteheads on a photograph` — and they are ringed on the page

- commit `4af97e2ec826b567ab6c15d45c3c75ffc826c5fe`
- cache `autopage-v221`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27b 4af97e2 -m "the noteheads on a photograph" && git push origin v2026-12-27b`

**Take this one to see what a scan gives up.** Still nothing moves on a
photograph; what it finds is drawn on the page instead.
*"음표 머리도 해줘"*

A notehead is the only mark on a stave that is solid ink about a space
across and a space tall — a stem is a sixth of a space wide, a beam half a
space thick, a line thinner still. So a box that fits inside a notehead fits
inside nothing else, and sliding it over the band finds the notes. A beam
fills the same box and goes on filling it for half a bar, which is what
tells the two apart.

Three things were needed beyond that, each of them a specific wrong answer:

- **the middle of the cluster, not the best hit** — one note gives a cluster
  of full boxes, and the best single one sits at a corner of an oblique
  head, half a space out. With the best hit the fixture matched nought of
  forty; with the middle, thirty-six.
- **holes filled** — half the notes in a piano piece are open, and a ring of
  ink is not solid ink. Nought of the four on each bass stave of the menuet.
- **a ruler for the clef** — a bass clef's dots are notehead-shaped, and
  nothing tells them from notes by shape. The first try measured the clef as
  "a column as tall as the stave", which is also a bar line, and skipped the
  music as far as the last bar line in the first third of the page.

**On our own photographed menuet: 36 of its 40 notes, and 2 marks taken for
notes that are not.** The test reads the engraved file to know where the
notes really are, so that check marks its own work.

**On a scanned Faber edition the rings sit on the notes.** On a heavy
photocopy of a Korean lead sheet it rings 440 things where there are about
200 notes: at that print quality the chord letters, the lyrics and the beams
are all solid ink of a notehead's size.

Which is why the rings are drawn rather than a count reported. A number in a
report is not checkable by the person holding the chart; a ring round a
notehead is, and a ring round a lyric is too. The page is straightened on
screen now as well, because a ring is drawn where the reader looked.

Still missing before a photograph can be transposed: the key signature read
off one.

### `2026-12-27a a photograph of a page` — the staves, off a scan

- commit `67f1f0178746d8fb87e635eb07e8bdb794b31743`
- cache `autopage-v220`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-27a 67f1f01 -m "a photograph of a page" && git push origin v2026-12-27a`

**Take this one to see what a scanned chart gives up.** Nothing moves on a
photograph yet; this is the first of the steps that would let it.
*"명암이랑 기울기부터 해줘"*

A scan is one photograph and nothing else — no glyphs, no paths, no text —
and two scans sent in got nowhere for reasons that turned out to have
nothing to do with music.

The staff finder has always worked in pixels: it looks for rows of ink. What
stopped it was the picture. **The ink is not black** — a scanner returns
grey, and the lines of a washed-out scan sit between 128 and 200, so a test
for "darker than 128" reads them as paper. And **the page is not straight**:
a fifth of a degree is enough to drift a line across four rows, none of them
solid.

So the ink is read against the page's own paper rather than a fixed grey,
short gaps along a row are closed, and a page that leans is levelled. Nine
pages of a scanned Faber edition went from **no staves at all to four, nine,
eleven and twelve staves on seven of the nine** — the other two are too
faint for any threshold to rescue. A scanned Korean lead sheet already found
its seven and still does.

Tried only when the page looks photographed — by how much of it is neither
ink nor paper, which separates a rendering from a photograph by a factor of
five — and kept only when it finds more staves than the page did as it
stands. A PDF written as music never goes near any of it, and the suite
checks that it does not.

`tools/make-scanned-score.mjs` photographs our own menuet to test against,
because the scans that sent us looking belong to their publishers. It finds
three of its four staves, which is the honest number; the real scans do
better because they are better photographs.

Also in: `tools/pages.mjs` follows imports all the way down now, not just
the page's own. staff-shift.js grew an import of scan.js and nothing noticed
— which is a shell with a hole in it, offline, on a Sunday.

### `2026-12-26j the chords move with the notes` — one key on the page, not two

- commit `a345facee35bb0c964f73a40278e16f9d5b5564c`
- cache `autopage-v219`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26j a345fac -m "the chords move with the notes" && git push origin v2026-12-26j`

**Take this one for a preview page that moves the whole chart.**
*"이제 코드랑 같이 바꿔줘"*

The app has moved chord symbols since long before it could move a note, and
the stave page moved notes without touching the chords. Either on its own is
coherent; both on one page with only one of them done is a chart that says
one key in letters and another in notes — and the letters are what a
guitarist reads, so the band plays the wrong key with the evidence sitting
on the stand.

So the page paints the chords too, with the app's own painter on the app's
own reading of the symbols. One copy of that code: the whole point of a
preview is to be checked against, and two copies would drift. Which spelling
the new chords take is decided by the key signature the stave reader found,
and only guessed from the chords when there is no stave to read.

And the key signature itself now takes the room there is. One sharp becomes
six flats going from G to G flat, and the box that rubs the old one out was
cut to what the new one wanted — six times the room a single sharp was
printed in — so it took the time signature with it and reached into the
first bar. It stops at the time signature now, or at the first note where
there is none, and the accidentals are set closer together to fit. Six flats
where one sharp stood are cramped; they are also all there, and so is the
bar after them.

### `2026-12-26i nothing to move is nothing to touch` — a move that moved nothing

- commit `320983133f0a5763ad476b2a69b7d4cfe1750f7a`
- cache `autopage-v218`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26i 3209831 -m "nothing to move is nothing to touch" && git push origin v2026-12-26i`

**Take this one if a key change that moves no notes still spoils the page.**
*"G에서 g flat으로 바꾸면 음표는 하나도 안 바꿀텐데 이미 slur가 깨져있어"* —
which is the report and the diagnosis in one line.

A semitone down from G is G flat, and the two keys use the same seven
letters, so not one note changes place: the signature goes from one sharp to
six flats and every notehead stays where it is. Five of the seven letters do
this going down a semitone, so it is most of them rather than a corner case.

The band was moved by zero anyway — lifted, the lines rubbed out of the copy,
the bar lines taken out, the words masked, the strip wiped white, the lines
drawn back, the music put down in the same place. Every rule in that pass
that is not perfect spent it damaging the page, and the one that is not
perfect is a slur that grazes a stave line rather than crossing it.

So the pass is skipped when there is nothing to gain from it. The signature
still changes and an accidental in the music is still worked out again for
the new key; nothing else is touched.

The test is as strong as this gets: render the page as written, render it a
semitone down, and require the two to be the same pixels. Taking the guard
out changes 4,853 of them.

### `2026-12-26h slurs and the marks beside them` — the curves came back whole

- commit `0ed402ee53e9bcf80ffc154aa468dd77d671720a`
- cache `autopage-v217`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26h 0ed402e -m "slurs and the marks beside them" && git push origin v2026-12-26h`

**Take this one if the slurs come back in pieces, or the noteheads have
little black caps on their shoulders.**
*"곡선, 점음표 등이 좀 지저분하게나와"* — zoomed in on a phone, after the page
had stopped looking faded.

The release before this one decided which ink on a stave line was the line by
thickness: a stave line is the thinnest ink on a stave, so anything thicker
stays. That fixed the beams, and it was still wrong twice. A slur running
*along* a line is no thicker than the line where they meet, so it was rubbed
out in pieces. And a notehead resting against a line reads as one tall run of
ink with it, so the line's own rows were kept, came down with the note and
sat on its shoulder.

A line has two extents — the rows its own ink is on, and the wider band that
gets rubbed to take the soft edges — and the fix is to stop using one of them
for both jobs. Ink carrying on above the line's own rows *and* below them is
passing through, and stays. Ink in the rubbed rows but not on the line's own,
carrying on out of the rubbing, is resting against the line: it stays and the
line's rows go.

The other half was the guards. Marks that stay put are lifted off under a
rectangle, and for anything that is not a word that rectangle was a fixed two
and a half spaces — around rules half a space tall. The rules under the
lyrics reached up through the slurs above them, so a piece of each slur was
held back while the rest went down a step. A drawn mark arrives with a height
of its own, and that is its guard now.

That one cost an hour: `text` on these marks means "this is a word", not
"this is text", so a one-letter chord symbol is text with `text: false` — and
sizing its guard like a drawn mark cut the top off every G and D on the page.

The fixture grew a curve over a lyric rule and a thin bar tucked under the
bottom line. Reverting either fix turns one of them red: the curve lands with
nothing of it in the right place, or the bar comes down half as thick again
as it went up.

Still not right: where a slur runs along a stave line rather than across it,
the two are the same piece of ink and the slur loses a pixel or two there.

### `2026-12-26g the beams come back black` — the page stopped looking photocopied

- commit `f7628b5b733c7bf477807a79ba404bdd13df0c18`
- cache `autopage-v216`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26g f7628b5 -m "the beams come back black" && git push origin v2026-12-26g`

**Take this one if a transposed page comes back faded, or a stem ends up
standing on its own above the stave.**
*"잘했는데 전체적으로 조금씩 깨지네"* — the notes were landing in the right
places by then, and the page still looked wrong. Three faults, all of them
small and all of them everywhere.

The band of music was dropped by a fraction of a pixel, which resamples it
rather than moving it: every horizontal edge mixed across two rows at half
strength, and half strength going back on with multiply is grey. The drop is
rounded to whole pixels now, as the five lines already were.

The lines are lifted out of the music before it moves, and what decided which
ink was the line was whether there was ink above the pixel and ink below it.
The top beam of a group has nothing above it but paper, so it went with the
line; and where a slur ended over a note on a line there was ink both ways,
so a piece of the line was kept and came down with the music as a dash over
the note. It is decided by thickness now — a stave line is the only thing on
a stave drawn that thin.

And whether a beam lies at a stem's end was read by how far the ink spread
sideways, which a stave line does too. Between two beams there is a gap, and
a reading taken in the gap is as narrow as the stem, so every semiquaver read
as free and the ones crossing the middle line were turned — a stem on its own
above the stave with its beam still under it. Thickness again.

The fixture now hangs a beam off two stems along the bottom line. Taking any
of the three fixes out turns a check in `tools/staff.mjs` red: the beam comes
back at half strength, or four solid rows instead of five, or two stems
turned that should have been left.

### `2026-12-26f the band starts before the first note` — three notes left behind

- commit `3636ef05353e3766c74f7305f187b5d890daaaa2`
- cache `autopage-v215`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26f 3636ef0 -m "the band starts before the first note" && git push origin v2026-12-26f`

**Take this one if the first notes of a line stand still while the rest move.**
*"-2로 해보니까 3번째 음부터 적용됨"* - and with a beam stretched between the
notes that moved and the ones that did not.

The band of music that moves begins after whatever is set at the head of the
stave: the clef, the key signature, the time signature. That was taken as
"after the right-hand edge of the last of them", and a boxed section mark -
INTRO, VERSE - begins before the first note and reaches well past it. So the
band's left edge landed in the middle of the first bar, and everything in
front of it was left exactly where it was.

It can never start after the first note now, whatever is up there. The
drawn-score fixture has a section box over the start of its first bar, and
taking the clamp out again drops two notes off the front of the melody:

```
FAIL stave 0 reads the degrees it was drawn with: 6,4,2,0,2,4,6,8,...
                                      instead of 2,4,6,4,2,0,2,4,6,8,...
```

### `2026-12-26e a move that moves nothing says so` — and it was right all along

- commit `82947e3b351a7ead62081307b928977dc4c0ac65`
- cache `autopage-v214`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26e 82947e3 -m "a move that moves nothing says so" && git push origin v2026-12-26e`

**Take this one if a chart changes its key signature and leaves its notes
alone.** *"조 시그니쳐 샵 플랫은 바뀌는데 노트는 그대로임"*, on a chart in G
where every other move worked, and on another chart where the same button
was fine.

Nothing was broken. A semitone down from G is **G flat**, and G flat major is
spelt with the same letters as G major - G♭ A♭ B♭ C♭ D♭ E♭ F - so every note
keeps its place on the stave and only the key signature changes. A semitone
up from B flat is B, and the same thing happens there. It is how the music is
written; it just looks exactly like a button that does not work.

So the page says it now, in the key line and in the report:

```
G → Gb
-1 semitones · the notes stay where they are — Gb is spelt with the
same letters as G, so only the key signature changes

G → Gb: nought steps, so the 118 notes stay exactly where they are.
Only the key signature moves, 1 sharp to 6 flats. Try two semitones
for a key that moves them.
```

### `2026-12-26d notes that are drawn, not set` — the chart that would not open

- commit `50789cb56c5d6d3f1555192329e42b7ee1e74c75`
- cache `autopage-v213`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26d 50789cb -m "notes that are drawn, not set" && git push origin v2026-12-26d`

**Take this one if a SongSelect chart reads nothing.** A lead sheet in G
opened and did nothing while another chart on the same phone worked. It has
no music font at all: it was built in a browser by jsPDF, so the words and
the chord symbols are text and the stave, the clef, the key signature and
every notehead are **drawn**. The reader looked for glyphs, found none, and
said the notes were not glyphs - true, and useless.

They are still exactly where they are. The page is now walked a second way,
through its drawing operations, keeping the transform stack so each shape
comes back in page coordinates. A notehead is an ellipse about a space tall
and half again as wide; a treble clef is the only thing at the head of a
stave seven spaces tall; a time signature is two marks at the same x and an
accidental is alone where it stands. **118 notes on the first page**, read
and moved, in 95ms.

`fixtures/drawn-score-in-g.pdf` is new, written by `tools/make-drawn-score.py`
- rectangles for a stave, a blob for a clef, an ellipse of four curves for
each notehead, at degrees the generator chose and the test checks back. The
chart that found the fault belongs to its publisher.

### `2026-12-26c the staff page says what happened` — and what a stave is not

- commit `5d956bfdb846bf2111e9c777850e7dc2054c32da`
- cache `autopage-v212`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26c 5d956bf -m "the staff page says what happened" && git push origin v2026-12-26c`

**Take this one if the staff page opens a chart and then does nothing.** It
still might do nothing — but it will say why, which the last one could not:
the report sat under the score, and a page of music on a phone is a thousand
pixels tall. *"아무 반응이 없음"*, from a chart that had plenty to say.

The report is above the score now, the call is wrapped so a page that throws
says so, the first line is the verdict in words, and the button says
"working…" while it runs — a few million pixels read twice is seconds on a
phone, and a button that does nothing for three seconds is a button that does
nothing.

Also, a guess at the cause, fixed either way: a volta bracket a space above a
stave was being counted as one of its five lines. The five lines of a stave
are the same length, from the same place, the same distance apart; a bracket
is not. And `fixtures/lead-sheet-in-g` is new — one stave, chords over, two
verses under, voltas, boxed marks — because both other fixtures are piano
scores and the shape a worship team actually opens had never been tested.

### `2026-12-26b the staff page opens` — a page the worker was swallowing

- commit `e055127187b354982bc59971ea952860e3805a5d`
- cache `autopage-v211`
- **99 of 100 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26b e055127 -m "the staff page opens" && git push origin v2026-12-26b`

**Take this one if a page of this site opens the app instead.** `staff.html`
and `chords.html` were not in the worker's list, and the worker treats every
navigation as the shell: a navigation it has no copy of is answered with
`index.html`. So opening the staff page on a device that has the app simply
opened the app again, with no error and no 404, while the server answered
200 to anyone without a worker in front of them. Reported as *"오선지 쪽은
하나도 안 변하고 있음"* — and it had happened once before, to `mic-check.html`.

`tools/pages.mjs` is new and makes it a rule: every `.html` at the root is in
the list, and so is everything each of them imports. Checked by taking
`staff.html` back out, where it fails.

Nothing else changed. The new files are a prototype and nothing in the app
imports them — the bump is only so the worker learns they exist.

### `2026-12-26a nothing between Calibrate and the next heading` — three lines fewer

- commit `cbc32d03320bd703cd3d7caac88e2fda51f889ef`
- cache `autopage-v210`
- **97 of 98 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-26a cbc32d0 -m "nothing between Calibrate and the next heading" && git push origin v2026-12-26a`

**Take this one if Setup still shows numbers under Calibrate.** Three things
went, all of them text under a control:

- the calibration line and the live readout between **Calibrate** and
  **This device** — `Calibrated 2026-12-08 · x2.4 separation`, `tilt roll
  -2° (forward) moving 0°/0.3s held 0/280ms`, `needs past 14°, flicked there
  faster than 7°/0.3s`, `hand no hand, none yet in 89 reads`;
- *"Writing as christina's record. Tap Everyone in Score to come back out."*
  under People;
- the hint in the address box, `email, if you send to them`, now `email`.

**Both readouts are still written and still travel in Copy diagnostics.**
They are `hidden`, not deleted: the report quotes them verbatim, and the
numbers are worth having on the day a gesture will not fire.

**One thing moved rather than went.** Switching between Head tilt and Wink
used to put "Not calibrated for this gesture." in the line that is now
hidden. That is the only part of it a player acts on, so it is said on the
card instead — *Not calibrated for this gesture yet — tap Calibrate* — for
eight seconds, and only when it is true.

`panel-reach` was pointed at what is left. It used to grow the panel by
pasting a twelve-line turn report into the line that is now hidden, so it
would have gone on passing while measuring nothing. It now grows the panel
with the rows a gesture player really has — the mode, swap and hold fields,
the screen-dim warning, a refused name.

### `2026-12-25c the panel keeps the controls, the report travels` — nothing under the buttons

- commit `8e7186623a35ca1767dad6ed2fae76ff56758886`
- cache `autopage-v209`
- **97 of 98 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-25c 8e71866 -m "the panel keeps the controls, the report travels" && git push origin v2026-12-25c`

**Take this one if Setup still ends in a wall of text.** `2026-12-25b` took
the growing records off it and left a dozen lines standing — the page, the
camera, the video element, what the gesture could see, the share types, the
title, every name read off the page. *"밑에 수많은 설명들없애달라니까."*

The report is off the panel entirely. Setup now ends:

```
Tell someone about Volti
Check for update
Copy diagnostics
Can this device open a link?
Can this device record?
```

**Copy diagnostics still sends all of it.** Yesterday's change built the
report from the readings instead of reading it back off the panel, which is
what makes this possible: there is nothing on the panel to read now, and the
report is unaffected. Had the copy still been `el.diag.innerText`, deleting
the block would have emptied the report in the same stroke.

The fallback for a refused clipboard changed with it. It used to select the
panel's copy so a long press could take it; it now puts the report on screen
as a toast, which can be long-pressed and goes away by itself.

Six checks were moved from the panel to the report. `upgrade` takes either,
because the release it upgrades *from* may still be one that printed the
report onto the panel.

### `2026-12-25b a tidier panel, and a record that still travels` — Setup, pruned

- commit `3735496914e406eada2510d1ccc1f98ffe5bcf22`
- cache `autopage-v208`
- **97 of 98 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-25b 3735496 -m "a tidier panel, and a record that still travels" && git push origin v2026-12-25b`

Two things out of Setup, asked for together.

**The backup buttons are gone** — *"back up관련 버튼 다 없애줘"*. The group,
both buttons, the file input and the note under them.

**The way back is not gone.** A backup file handed to *Open a score* is still
restored, and that needs no button and no gear: Open is on the first screen,
which is exactly where somebody stands when their library has been emptied.
This morning's empty-screen trouble had Restore sitting behind a gear that
could not be reached, so one button fewer is also one fewer thing to be
behind.

**What it costs, plainly: nothing in the app makes a backup any more.**
`backupEverything` is kept — it is the only thing that can produce one, and
restoring it to the panel is a line of markup — but until then there is no
new backup to restore from.

**And the records are off the panel** — *"세팅에 히스토리 남는것들 다
숨겨줘"*. Two kinds of line lived in the diagnostics block: what the app is
doing now, and a record that grows — every turn, every launch, every update
check, thirty lines of it under the controls.

The record is still in **Copy diagnostics**. It is what three rounds of the
camera bug and every diagnosis since were read from, so hiding it from the
panel must not mean losing it — and the copy used to be taken from the panel
with `innerText`, which skips whatever CSS has hidden. The panel and the
report are now built from one function instead.

### `2026-12-25a the button says what it makes` — a label with no tail

- commit `d384c8b9b933888886b204e0276f75ea806a85f1`
- cache `autopage-v207`
- **96 of 98 tests pass.** `qr-check` wants numpy; `hand-real` measures frame
  rates and flaked under a full run, passing on its own.
- tag it with:
  `git tag -a v2026-12-25a d384c8b -m "the button says what it makes" && git push origin v2026-12-25a`

The file button reads **`PDF with my writing`**. Nothing else changed: it
still asks where to put it.

It carried a tail, and the tail had already been wrong twice — *for anyone*
while a second button filed, then *for a folder* when that button was
removed and this one took the job. *"for a folder없애줘."*

The tail described where the file was going. What the button does is make a
PDF of the score with the writing on it, and that is true wherever the file
lands — so the part that kept having to change is the part that is gone.

The check changed with it, from "does it say for a folder" to the two things
that are actually load-bearing: it says what it makes, and it names nobody.
A person's name on a button that opens a save dialog is the oldest complaint
in this app.

### `2026-12-24e one file button, and it files` — the PDF goes in the folder

- commit `33972d4c452172c01fb27d8d9f930dab94b9654d`
- cache `autopage-v206`
- **97 of 98 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-24e 33972d4 -m "one file button, and it files" && git push origin v2026-12-24e`

**Take this one if the two file buttons never made sense.** They did not:

> "a file for a folder버튼 아예없애고 pdf with my writing 버튼 누르면
> 선택하는 폴더에 저장하게해줘"

There were two, a tap apart. One made a PDF anybody can read without this
app; the other made the markings, which mean nothing without it. The second
was asked about three releases running and never became clear, so it is
gone, and the PDF is the file.

- **`A file, for a folder` is removed**, and the code path behind it with it.
- **`PDF with my writing` now asks where to put it** and says *for a folder*
  rather than *for anyone*, because a button that names a place asks where
  first. On a browser with no save dialog it still falls through to the share
  sheet, where Drive and Files are.
- **Open reads a Volti link out of a text file.** A link can arrive written
  down rather than tapped — pasted in a note, kept in a folder, saved out of
  a mail — and handing that file to Open now lands the markings on the score.

**This reverses `2026-12-22h` for this button**, which made it open the share
sheet first after *"pdf copy를 했으면 pdf를 보내야하는데 저장이 나오고"*. Not
a change of mind about the order: the order belongs to what a button is for,
and this button became the filing one when the other was removed.

**What it costs.** Sending a PDF straight to somebody is a step longer now —
file it, then share it from the file manager. On a device with no save
dialog nothing changes.

### `2026-12-24c the capo follows the key` — one page, one key

- commit `d61bbff065c622ea53430247015159a619734a3a`
- cache `autopage-v205`
- **94 of 95 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-24c d61bbff -m "the capo follows the key" && git push origin v2026-12-24c`
- held open while `2026-12-24a` merged ahead of it, so this is `main` with the
  capo work merged back on top. Its cache and build move past `2026-12-24b`
  (v204), which is open as PR #62 — merge that one first.

**Take this one if you transpose worship charts that carry a capo mark.**

A chart that says `Capo3 (G)` is two charts at once: B♭ for whoever reads the
staff, and G shapes at the third fret for whoever is holding a guitar. Both
sound B♭, which is the whole reason it is written that way.

Move the chart up two and the staff reader is in C — while G shapes at the
third fret still sound B♭. The page said two different keys, with nothing on
it to show that, and the band played in both.

The fix is the one a guitarist makes without thinking: **the shapes stay and
the capo moves.** Shape + fret = pitch, so a chart up two needs the capo two
frets higher. `Capo3 (G)` becomes `Capo5 (G)` — the number is rewritten where
it stands and everything around it is kept exactly as its engraver set it.

Where the capo cannot follow — below the nut, or past the ninth fret — the
screen says so instead of leaving a wrong number:

> "Capo3 (G)" cannot follow that key — a capo only goes from the nut to the
> 9th fret, so the guitar shapes would have to change.

The bracketed shapes themselves were already safe: `[G]` is not a chord and
the chord parser never touched it. That is now held in place by a check
rather than by luck.

Fixed in all three places a transposed chart is drawn — the screen, the
preview, and **the exported PDF** — through one `movedText()`, because a capo
right on screen and wrong in the file handed to the band is worse than
neither being touched.

### `2026-12-23d the library opens, or says why not` — the empty screen that was not empty

- commit `603a9bd0af709fdf003f75f4ced2e1d1137419aa`
- cache `autopage-v201`
- **91 of 93 tests pass.** `qr-check` wants numpy; `hand-real` measures frame
  rates and flaked under a full run, passing on its own.
- tag it with:
  `git tag -a v2026-12-23d 603a9bd -m "the library opens, or says why not" && git push origin v2026-12-23d`

**Take this one if the start screen comes up with no scores on it and
nothing works.** Reported as *"갑자기 첫페이지가 열리고 여기에서 open a
score안됨"*. **No scores were lost** — they were behind a door that never
answered.

`indexedDB.open()` has three endings and two were handled. When another tab
holds the database open at an older version it fires `blocked` and then does
nothing at all: no success, no error, ever. The promise never settled, so
every await behind it never returned — which is not an error anything can
catch, log or recover from. The score list awaited it and stayed empty;
picking a file awaited it and stopped. `DB_VERSION` is 2, so one tab still
running a release from before the recordings store blocks every newer tab on
the device, and eighty tabs is a normal day on that phone.

- `blocked` is an answer now, and so is eight seconds of silence, and both
  say *what to do*: close the other Volti tabs and reload.
- An empty list is no longer the same as a library that would not open:
  `catch { return [] }` had made a hundred megabytes of scores read as "no
  scores yet". The screen says **"Your scores are still here, but …"**.
- **The gear is on the start screen.** The dock lives inside the Setup panel
  and the panel was unhidden by `openScore` and nowhere else, so a device
  that could not open a score had no Setup, no Copy diagnostics — and no
  Restore from a backup. Everything that explains the trouble, and the one
  thing that undoes it, sat behind the thing that was broken.

**Also in this one, from the same device's diagnostics:**

- **A chord is not a composer.** A worship chart sets its first chord under
  the title, smaller than the title and larger than the footnotes — the exact
  description of a credit. So "King Of Kings" was credited to "D/F", and
  since a chord has a slash in it nothing downstream would call it a name:
  the composer line went blank and the real credit two lines down was never
  reached. Chords are now read rather than guessed at, and a name said in the
  middle of a sentence is taken: "King Of Kings Hillsong Worship".
- **Open takes either Volti text file.** In a folder a markings file and a
  backup are one thing — a `.txt` with a name and a date. Open understood
  only the first and answered "That is not a markings file", which is true,
  useless and indistinguishable from the app being broken. A backup opened
  through Open is restored.
- **A file that never got written says so**, rather than being called the
  wrong kind.

### `2026-12-23c the shell cache cannot lie about its release` — the way out of a stuck device

- commit `6fff9a5f546c77c14c7a449d7a1e4a828200c6b8`
- cache `autopage-v200`
- **91 of 92 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-23c 6fff9a5 -m "the shell cache cannot lie about its release" && git push origin v2026-12-23c`

**Take this one if a device is stuck on an older release and Check for update
says it is the newest.** Reported as *"merge했는데 check for update에서 계속
newest래 그리고 전체적으로 옛날버전으로 돌아갔어"*, and then, from the same
device, markings files not opening and titles not being read — which is
simply what the older release did not do.

Two faults that only brick a device together, which is why neither was
caught:

1. **The shell was served from any cache, not this release's.** It is
   cache-first and never revalidated — that is what makes it work with no
   network — and `caches.match()` searches every cache there is, oldest
   first. One cache the activate sweep failed to remove is enough to serve an
   older release for ever.
2. **Check for update compared cache names.** A cache called `autopage-v199`
   holding v190's files agrees with the server for ever, and `update()` has
   nothing to do because the script up there is the one already installed. So
   the button said "Already the newest" every time, and there was no way out
   at all.

Now the shell is read from this release's cache alone, so an old cache is
inert rather than authoritative. Install **verifies** that the `app.js` it
fetched is the release it belongs to and fails if not — a wrong fill is worse
than a failed one, because a failed install leaves the working old worker in
charge while a wrong one takes over under the right name. Install fetches
with `?v=<cache>` so the CDN, which keeps its own ten minutes in front of
GitHub Pages, cannot hand a new worker the files from before the push. And
Check for update compares **the release the page is running** against the one
the server publishes; where the names agree and the releases do not, it
refills the cache in place and reloads.

**Getting a stuck device onto this one.** The cache name moves to
`autopage-v200`, which differs from the stuck device's, so the old button's
name comparison does see it: press Check for update, a few minutes after the
merge. Failing that, clear the site's data — but take a backup first, since
the scores and markings go with it.

### `2026-12-23b the copy is named when it is saved` — a save on Thursday says Thursday

- commit `646a94d993560fb47e64dbc8bfe9f86f12b1e9cb`
- cache `autopage-v199`
- **90 of 91 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-23b 646a94d -m "the copy is named when it is saved" && git push origin v2026-12-23b`

**Take this one if a file you saved today is filed under an older date.**
Reported as *"최근에 저장했음에도 날짜가 처음 다운로드 받은 날짜로 나옴"*.

The marked PDF is burned in advance — the share sheet only opens while the
tap is live and burning takes longer than that — and it was cached together
with **the name it would be saved under**. The cache key is
`scoreId|transposeBy|marksVersion`, which is what the *contents* depend on;
the day is deliberately not in it, because nothing about the PDF changes at
midnight. The name does have the day in it, so once a tab had been open
across a night, every save went out under the day the copy was first burned
— and, being the same name as last time, overwrote the file already there.
Hence a folder that looked untouched.

A phone with eighty tabs open never reloads anything, so this was the
ordinary case rather than an edge of one.

Now only the bytes are cached. The name is made at the press, which costs
nothing and cannot go stale. Markings files and backups were never affected:
they are named at the moment they are sent.

### `2026-12-23a the markings file opens its score` — open the .txt, get the score

- commit `866a5d0672052a9fc50a0f393145004c43799233`
- cache `autopage-v198`
- **90 of 91 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-23a 866a5d0 -m "the markings file opens its score" && git push origin v2026-12-23a`

**Take this one if a saved markings file would not open.** Reported as *"open
a score에서 아까 저장한 txt파일 불러오면 열려야되는데 안열림"*, and there were
two faults stacked on top of each other:

1. **The picker would not offer the file.** Both Open inputs still said
   `accept=".json"`. The markings had moved to `.txt` so the share sheet
   would take them, and the accept lists were never moved with them — so the
   phone greyed out the very file the app had just written.
2. **Even once it was in, nothing opened.** The markings name their score,
   the score was in the library, and the answer was a sentence asking the
   player to go and open a score.

Now **Open a score takes the markings file and opens the score it belongs
to**, with the markings already on it, from the start screen or the menu, and
whatever else was on the stand at the time. Markings for a score this device
has never seen still say so — the test for that is still there.

### `2026-12-22h where first, or who first` — the folder button opens the folder

- commit `e26f48b35167b0d718645f630063dc343626643d`
- cache `autopage-v197`
- **89 of 90 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22h e26f48b -m "where first, or who first" && git push origin v2026-12-22h`

**Take this one if `A file, for a folder` looked identical to `Send a link to
a chat`.** It was: both opened the same share sheet, and only the attachment
differed. Reported as *"a file a folder 를 클릭하면 send a link to a chat이랑
똑같이 나오되 txt를 보내는건데 먼저 저장소가 나와야할것 같고"*.

Now **A file, for a folder** opens the save dialog first — Drive, the phone,
wherever you keep that student — and falls back to the share sheet only on a
browser that has no dialog. The other two are unchanged: a **name** mails,
**Send a link to a chat** opens the sheet, and neither can ever open a Save
dialog.

**What the `.txt` is.** The markings themselves and nothing else: the pen
strokes as page fractions, the typed notes and pins with their conversations,
a reference to any recording, and whose they are. Not the PDF — the score is
assumed to be at the other end already — and not the recordings, which travel
beside it. A few kB. It is JSON inside; the extension is `.txt` because the
share sheet's file types are an allowlist that `application/json` is not on,
and mail providers strip what they do not recognise. A file that does not
arrive is not a backup. Outside Volti it reads as coordinates; inside, open
the piece and feed it the file.

### `2026-12-22g a file for a folder` — save the markings where you keep things

- commit `f0cc28434b734b471a8efe02941d395d9dc8cf20`
- cache `autopage-v196`
- **89 of 90 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22g f0cc284 -m "a file for a folder" && git push origin v2026-12-22g`

**Take this one if you keep a folder per student.** There is an **A file, for a folder** button. On a phone it goes to the share sheet, where
Drive and Files already are; on a desktop, to the save dialog. The file names
itself — the piece, who it is for, the day — so a folder sorts by song and
reads as a list of weeks.

It is back because it had gone: the button that used to make a file became
the one that sends a link, which left nothing to put in a folder. The three
ways out now say where they go rather than what they contain:

- tap a **name** — mail, addressed
- **Send a link to a chat** — KakaoTalk, WhatsApp, a message
- **A file, for a folder** — Drive, the phone, anywhere

### `2026-12-22f markings wait for their score` — no more "added" over an empty screen

- commit `1623ed1dcaf6f8a8dd19d75b6305947c08ceaa69`
- cache `autopage-v195`
- **89 of 90 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22f 1623ed1 -m "markings wait for their score" && git push origin v2026-12-22f`

**Take this one if a link has ever opened on the Volti front screen.** Opening
a markings link with no score open said "8 markings added" and showed the
empty screen — and the markings were not added to anything. They were put in
memory and dropped, because the code that saves them starts by giving up when
there is no score.

They wait now. The message says which score they are for, and opening that
score brings them in. Opening it twice does not bring them in twice.

If you tapped the link in KakaoTalk, that is a browser of its own with its own
storage — the markings wait *there*, where your scores are not. Open the link
in your usual browser instead, which is what WhatsApp already does.

### `2026-12-22e a name is an address again` — fixes the release below

- commit `67c5182348226ae61ac7bd68005375de7d3e8774`
- cache `autopage-v194`
- **88 of 89 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22e 67c5182 -m "a name is an address again" && git push origin v2026-12-22e`

**Take this one if you took `2026-12-22d`.** That release sent the markings
through the share sheet when you tapped a name, so the link could reach a
chat — and a share sheet has no recipient field, so picking Gmail out of it
left the To line empty and the address you had stored had to be typed again.
That address is kept precisely so it does not have to be.

Three roads now, by what is known:

- **a name with an address** — mail, addressed, nothing to type
- **a name with no address, or no name** — the share sheet, so KakaoTalk,
  WhatsApp, a message, anything. Nothing is lost by the sheet here, because
  there was no address to fill in
- **markings too big for a link** — a file, as before

What goes to a chat is also fixed. The link used to travel inside the
sentence, which left a chat app holding a paragraph with five hundred
characters in the middle of it to make its own mind up about. It goes as a
link in its own right now, beside a one-line message, which is a thing every
chat app already knows how to handle.

### `2026-12-22d the link goes to a chat` — send markings on KakaoTalk

- commit `32f1e4206f5a987ce5f3a8f078ecbc581ff9b2d7`
- cache `autopage-v193`
- **88 of 89 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22d 32f1e42 -m "the link goes to a chat" && git push origin v2026-12-22d`

**Take this one if your students are on a messenger rather than email.**
Tapping somebody's name now offers the markings to the share sheet, so they
can go to a KakaoTalk chat, a message, mail — whatever is on the phone, with
the people you messaged this morning in the first row.

What goes into the chat is the **link**, not the file, and that is the whole
difference: a link in a chat is tapped once and opens on the music, while a
file in a chat has to be downloaded, found in Files, shared again and handed
to Volti.

The message is one line and the link, rather than the six lines of
explanation a mail gets. A device with no share sheet still sends the
pre-addressed mail exactly as before.

### `2026-12-22c the link carries the notes` — one tap again, and files that name themselves

- commit `96321e27cdb78e8e23c09dc1384a7cb57059bd1a`
- cache `autopage-v192`
- **88 of 89 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22c 96321e2 -m "the link carries the notes" && git push origin v2026-12-22c`

**Take this one if sending markings has started meaning download-then-upload.**
Tapping somebody's name sends a link they open in one tap. That is how it was
built — but the link was switched off the moment a score had a pin on it,
because the format it used carried pen strokes and nothing else. Which meant
the one-tap route worked until you wrote a note on a bar, and then quietly
became the four-step one.

The link carries the notes now. On a real score with a pin and a stroke it is
499 characters against a limit of 6000, so it was never close to not fitting.
Markings too big for a link still go as a file and still say so.

A file is still four steps for somebody in a browser tab — Volti only appears
in a phone's share sheet once it has been added to the Home Screen, which is
the platform's rule and not a setting. Tapping a name avoids it entirely.

**Files name themselves now**, so a folder per student is an archive without
anybody typing anything:

```
menuet-in-g caleb 2026-12-22 markings.txt
menuet-in-g 2026-12-22 marked.pdf
volti backup jayden 2026-12-22.txt
```

The piece, who it is for, then the day — so a folder groups by song and reads
as a list of weeks. The date is the local day: a Tuesday evening lesson is
filed as Tuesday.

### `2026-12-22b everything in one file` — a backup you can actually put back

- commit `915a664bec51850fa7c0851b4f3f7a0fa0412799`
- cache `autopage-v191`
- **86 of 87 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22b 915a664 -m "everything in one file" && git push origin v2026-12-22b`

**Take this one. Then make a backup.** Setup → Backup → **Back up everything**
writes one file holding every score, every marking, the people, the folders,
the keys and tempos, the practice and the recordings. Send it to yourself or
park it in a shared folder — anywhere that is not this phone.

This is not the same as sending markings to somebody. That is one score to
one person and carries no recordings, no folders, no people and no settings.
This is the lot.

**Restore from a backup** puts back what is missing and never overwrites what
is already here, so running it on a device you are still using cannot lose
today's work. The YouTube key is deliberately left out of the file: it is a
credential and the file is going to be emailed.

Why it matters: all of this lives in the browser's own storage, and browsers
clear site data when they are short of room without asking.

### `2026-12-22a a tuner beside the click` — tune to the chart in front of you

- commit `23b607a977397f6c8a8151cd7b60156a0415913a`
- cache `autopage-v190`
- **84 of 85 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-22a 23b607a -m "a tuner beside the click" && git push origin v2026-12-22a`

**Take this one if anybody tunes before playing.** There is a tuner in the
metronome panel now. Tap **Listen**, play a note, and it says which note and
how far off, with a bar that tells you which way to turn the peg. Green means
within five cents.

It names the note the way the chart in front of you spells it — Bb on a chart
in Eb, A# on a chart in B — because it reads the key off the chords on the
page. A separate tuner app cannot do that.

Nothing is downloaded for it and it works offline like everything else. It
stops listening and lets go of the microphone when you leave the panel, and
it will not interrupt a recording that is running.

### `2026-12-20f the PDF goes to the sheet` — sending a PDF offers to send it

- commit `b76bb74192da345ee1ce1835c5c7bd3d762a99d8`
- cache `autopage-v189`
- **82 of 83 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-20f b76bb74 -m "the PDF goes to the sheet" && git push origin v2026-12-20f`

**Take this one if the PDF button has ever offered to save instead of send.**
On Android it opened a Save-to-Drive dialog and never offered to hand the file
to anybody. The app asked for a save dialog first and a share sheet only if
there was none — an order written when a save dialog meant a desktop, where
there is no share sheet to lose. Android browsers have both now.

The share sheet comes first. It can save too — Files and Drive are in every
one of them — while a save dialog cannot send.

Pressing the PDF button in Setup also showed no sign of anything happening:
the "Saving…" went onto the pen bar's button instead of the one that was
pressed.

### `2026-12-20e nothing after the button` — the Setup panel ends where it ends

- commit `349a086f72ecb84810ed2e7d4a08f4a1a705cb96`
- cache `autopage-v188`
- **82 of 83 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-20e 349a086 -m "nothing after the button" && git push origin v2026-12-20e`

**Take this one if Setup has had a stray line at the bottom.** "2 pages. No
staves found — this looks like a scan." sat after **Send as a file**, which is
the last thing in the panel. The page count is answered by turning the page,
and that a score is a scan is already said where it changes what you can do —
the search offers explain there is no title to read off a picture of a page.

The diagnostics block is not affected.

The two sending buttons are renamed, because with the explanation gone the
labels had to carry the difference and "Send as a file" did not — both of them
are a file. **PDF with my writing, for anyone** is the score with your pen
marks drawn in, flat, openable by anybody and impossible to reply to. **My
markings, for Volti** is the marks, notes and pin conversations on their own:
a small file that lands on the other person's copy of the same score, which
they can write back on.

### `2026-12-20d the loop panel says less` — the practice loop stops explaining itself

- commit `d1b30caaeb004d42ee81f13cc126a12dcccbea01`
- cache `autopage-v187`
- **82 of 83 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-20d d1b30ca -m "the loop panel says less" && git push origin v2026-12-20d`

**Take this one if the practice loop has felt like a form.** Two things go:

- the **Passage** field at the top, which asked for a name before any sound
  came out. It existed to label the history underneath, and that has gone too.
- everything under **Start the loop** — "4 bars, 60 to 100 BPM in steps of 4:
  44 goes", which is the four rows directly above it read back, and the list
  of other passages below that.

Your practice sessions are still recorded exactly as before. Taking the
display away is not the same thing as throwing the records away, and nothing
stored has been touched.

### `2026-12-20c the margins take a hold` — holding near an edge makes a pin

- commit `9f487fb5199ac300d2f0948083e5f80e00d2c8af`
- cache `autopage-v186`
- **82 of 83 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-20c 9f487fb -m "the margins take a hold" && git push origin v2026-12-20c`

**Take this one if holding on the music has ever done nothing.** The strips
down each side that turn pages are buttons, and they sit beside the page
rather than on it — so a long press in one was never seen by the page and no
pin was made. On a phone that is about 64 pixels a side: nearly a third of the
width, in which holding did nothing and nothing said why. The middle always
worked, which is why it looked like it depended on the page.

Holding anywhere now makes a pin, margins included, and the pin lands where
the finger was. A short tap in a margin still turns the page as before; the
tap that ends a long press does not, so the page no longer turns out from
under a card that has just opened.

### `2026-12-20b the box comes back, shorter` — fixes the release below

- commit `6c0a701e70bd792a32373841bf9308cb5baacf26`
- cache `autopage-v185`
- **81 of 82 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-20b 6c0a701 -m "the box comes back, shorter" && git push origin v2026-12-20b`

**Take this one if you took `2026-12-20a`.** That release hid the search box
on any score that had something to offer, which read "모든게 없으면 맨밑에
서치박스" as a condition on the box existing at all. It is back, at the bottom
under the offers, and empty — which was the actual fix. A pre-filled box is an
answer dressed as a question; an empty one under the answers is the place to
type when none of them is what you wanted.

Two things said less:

- the thumbs setting's note is one line — "Hold the thumb up beside your
  face." The rest of it explained the camera's framing to somebody who could
  simply be told where to put their hand.
- **Send as a file** is the last thing in Setup, with the two sentences of
  file-format reasoning under it gone. Nobody at a music stand is choosing
  between formats; both buttons say what they do.

### `2026-12-20a the offers come first` — the search becomes a list of taps

- commit `849e5c6f05b17ce02c5b2d5e3d70e0d64475a07e`
- cache `autopage-v184`
- **81 of 82 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-20a 849e5c6 -m "the offers come first" && git push origin v2026-12-20a`

**Take this one if finding a recording has ever felt like filling in a form.**
Setup → Score now shows the searches as a short column of one-tap rows: the
one the app recommends first and unlabelled, then the title, then the file
name. Tapping one is the whole search.

The text box has gone from above them. It was holding the app's own
recommendation, which is output with a cursor in it rather than a question,
and in this release it appears only in a pin card and on a score with nothing
to offer. **`2026-12-20b` puts it back at the bottom of every score**, which
is where it should have gone in the first place.

"Search without leaving — add a YouTube key" has gone from Setup. It is a
one-time chore and it was standing in front of somebody who only wanted to tap
the title; it now appears in the pin card, where finding a recording without
leaving is the whole point. Nothing breaks without a key: tapping an offer
opens YouTube exactly as before.

### `2026-12-19c the key, from the chords` — the chart's key stops being a guess

- commit `904c76073f9847ea5e1f7007aa8b4237fa6f1a33`
- cache `autopage-v183`
- **81 of 82 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-19c 904c760 -m "the key, from the chords" && git push origin v2026-12-19c`

**Take this one if a chart has ever shown the wrong key.** A Joy to the World
printed in C reported F. The key was never being worked out: it was whichever
chord the PDF wrote into its text stream first — not even the first chord on
the page, let alone the key.

It is now read from all the chords on page one. The twenty-four keys are
scored on how much of the chart each explains, and the best explanation wins:
C F G Am7 Dm is every chord of C major and is not F major, where that G would
have to be a Gm. A key and its relative minor own the same chords, so those
two are settled by where the chart starts and ends.

This also settles how a transposed chart is **spelled** — F major takes Bb,
D major takes F#m — because the spelling was being taken from that same first
chord. Charts already moved to another key keep the shift they were given;
only the name at the top and the choice of sharps or flats can change.

### `2026-12-19b finding the hand` — the camera stops missing the thumb

- commit `73718a3e9a443cef841649a2941a9b7b90230559`
- cache `autopage-v182`
- **80 of 81 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-19b 73718a3 -m "finding the hand" && git push origin v2026-12-19b`

**Take this one if the thumb has ever reported "no hand" at a thumb.** The
phone said `hand no hand` the whole time one was being held up — not a weak
thumb, no hand at all, which is the palm detector declining to fire rather
than the classifier being unsure. Three things come of that:

- the detector is asked less strictly (0.3 where MediaPipe defaults to 0.5).
  Those defaults assume a hand held up to a webcam; this camera is framed for
  a face at arm's length on a stand, and the thumb arrives at the edge of
  that picture. Whether a hand is a hand is not the judgement to be strict
  about — the gesture still needs 0.7 and still has to be held.
- the setting now says where to hold it: beside your face, about where your
  head is in the picture.
- the `hand` line says how long it has been since it saw a hand at all —
  `no hand, none yet in 183 reads` against `last seen 4s ago`. A thumb held
  up for ten seconds and a camera nobody is in front of used to read the
  same.

### `2026-12-19a the hand loop, measured` — the thumb stops starving the page turn

- commit `f1b3a2112302829f97398da34c39b20cdae7cafb`
- cache `autopage-v181`
- **80 of 81 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-19a f1b3a21 -m "the hand loop, measured" && git push origin v2026-12-19a`

**Take this one if you have ever ticked "Thumbs up or down to change key".**
Watching for a hand had a timer of its own, so on any score with chord symbols
two vision models read the camera at once and the face loop — the one that
turns the pages — dropped from about 29 frames a second to between 13 and 17.
The hand now takes every third face frame instead of adding one, which bounds
the work at one frame per tick.

Nothing about using it changes: the thumb is still held for the same third of
a second and read ten times a second. Page turning on a score with chords and
the setting on should be steadier than it was.

Ticking the box before the camera is running used to tick the box and say
nothing at all. It now says the thumbs are on and start when the camera does.

### `2026-12-18j the key is on the screen` — the key control stops hiding below the list

- commit `4d244e5ddd866a44632c45217bdb4e51483e8887`
- cache `autopage-v180`
- **80 of 81 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18j 4d244e5 -m "the key is on the screen" && git push origin v2026-12-18j`

**Take this one if the library has more than about eight scores in it.** The
Key row and the thumbs toggle sat under the list of recent scores, inside a
panel that scrolls — so with eight scores they were 583 pixels below the
bottom of what the panel shows, and with more they were further.

Setup → Score now reads: who is at the stand, what has been said on this
score, the key, the search, then the other scores. Everything about the score
in front of you comes before the list of the ones that are not.

### `2026-12-18i the link first, the search blank` — the Link tab reads in order

- commit `83dfe902dfb67450dfa546f9706569fe18b6eda4`
- cache `autopage-v179`
- **80 of 81 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18i 83dfe90 -m "the link first, the search blank" && git push origin v2026-12-18i`

Two small things in the pin card's **Link** tab. *Start at* sat above
*Change the recording*, so a score that already had a recording showed the
moment before the thing it was a moment of; the link controls are above it
now. And the search box opened pre-filled with the score's name, which is a
box to clear before typing — it opens empty, with the title one tap below,
and that tap searches straight away.

Setup → Score is unchanged: there the box is about the score, so it still
opens with the score's name in it.

### `2026-12-18h the recording travels beside the markings` — voice notes reach the other person

- commit `c7e9feecafdc22bc5ec0447bba9892d7d310ddec`
- cache `autopage-v178`
- **80 of 81 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18h c7e9fee -m "the recording travels beside the markings" && git push origin v2026-12-18h`

**Take this one if anybody records on a pin.** Recordings did not travel at
all — the markings file left them out, because a take is hundreds of
kilobytes and the file is two. Now the file carries what each take *is*
(which pin, when, how long, who) and the audio goes as its own file in the
same share.

Either half can arrive first, and either can be missing. A recording whose
sound has not come shows as *0:08 · no sound yet* and says so when tapped,
rather than vanishing. If the share sheet refuses the megabytes, the markings
go on their own and the sender is told.

Recordings are signed with your name from now on, like notes are.

### `2026-12-18g four things, one row` — the link joins the other three

- commit `4f0b05712336df5809b01b6aab874758aa0dc5cb`
- cache `autopage-v177`
- **79 of 80 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18g 4f0b057 -m "four things, one row" && git push origin v2026-12-18g`

**Take this one if anybody has asked where the YouTube link went.** Four
things can be left on a spot — Type, Write, Record and a **Link** — and until
now only three of them were on the card's row of tabs. The fourth sat behind
a line of small text reading *or pin a moment of a recording*.

A pin now opens on whatever it already holds, and an address typed on one tab
is kept when the pin is finished on another.

### `2026-12-18f two offers, and room to write` — a shorter list and a bigger box

- commit `3d44394d5662b0188296626cffed9116deb508c5`
- cache `autopage-v176`
- **79 of 80 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18f 3d44394 -m "two offers, and room to write" && git push origin v2026-12-18f`

**Take this one for the writing box alone.** It was three lines tall, so a
sentence scrolled out of sight while being typed. It is more than twice that
now, the drawing pad is bigger too, and the card never grows past the screen.

The search box also changed. It opens with the title *and whoever is named
with it* — "Joy to the World George Frederic Handel" rather than the title
alone — and the list underneath went from six lines to at most two. Picking
one searches for it straight away instead of filling the box for a second tap.

### `2026-12-18e the pen belongs to the person too` — ink is separated per person

- commit `eae5b81b59a815fa8b54342efb5b9fe626a6f830`
- cache `autopage-v175`
- **78 of 79 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18e eae5b81 -m "the pen belongs to the person too" && git push origin v2026-12-18e`

**Take this one if more than one person writes on the same iPad.** Pins and
recordings were separated per person in `2026-12-17i`; the pen was not, so a
teacher's red circle stayed on the page whichever pupil was picked. It is
separated now, and switching person redraws the page rather than leaving the
last pupil's ink on it.

Nothing on a device moves: with nobody named there is no prefix, so every
marking stays exactly where it is. Ink written under a person before this
release was written under *Everyone* and is still there.

### `2026-12-18d removing somebody does not put them back` — fixes a one-in-three fault

- commit `331c5dcc3b81a4d098535c09ed379f3df79d05d9`
- cache `autopage-v174`
- **78 of 79 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18d 331c5dc -m "removing somebody does not put them back" && git push origin v2026-12-18d`

**Take this one if you took `2026-12-18c`.** Removing a person from the list
failed about one run in three and put them straight back — the folder removal
was not waited for, and the reload inside it is where a folder with nobody in
the list is matched back in by name.

Nothing else changes. The chooser is now driven by tapping its chips in the
tests, which is how the fault was found at all.

### `2026-12-18c one list of people` — the two name lists become one

- commit `0495163883ae37831be1b57eef3c52530ea0a17c`
- cache `autopage-v173`
- **78 of 79 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18c 0495163 -m "one list of people" && git push origin v2026-12-18c`

**Take this one if Setup has confused anybody.** There were two lists of names
in it — *Send my markings to* and *Sharing this iPad* — and a name put in one
was not in the other. There is one list now: a person with an address can be
sent to, a person picked in Score is whose record is being written, and
nothing has to be switched on to make either true.

Names already on a device are kept, both kinds. Folders made before this join
the list by name with their id, so what was written under them is still
theirs. Removing a person now takes their folder with them; the scores stay,
and so does what was written.

### `2026-12-18b the record travels` — the conversation reaches the other person

- commit `f1da4118f8dddca1c6209c629152416ca569264d`
- cache `autopage-v172`
- **78 of 79 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18b f1da411 -m "the record travels" && git push origin v2026-12-18b`

**Take this one if a teacher and a pupil are on different devices.** The notes
on a pin were real and local — a teacher wrote on a bar and the pupil never
saw it. They go in the markings file now, through the same *Send as a file*
that already carries the ink, and merge on arrival: added to what is there,
in the order things were said, never replacing anybody's own words.

Sending the same file twice adds nothing twice. A note corrected on one device
stays corrected when an older copy of it arrives. A send that is all notes and
no ink is no longer refused as empty.

Voice takes do not travel (megabytes), and neither does the folder — that is
who is holding the iPad, not a fact about the music. The *mail a link* route
carries ink only and now falls back to the file when there are notes, rather
than dropping them silently.

### `2026-12-18a the folder feature gets a door` — fixes the release above

- commit `cc827733a87f55b9d2f5620774976650b250f846`
- cache `autopage-v171`
- **77 of 78 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-18a cc82773 -m "the folder feature gets a door" && git push origin v2026-12-18a`

**Take this one if you took `2026-12-17i`.** That release's folders could not
be started by hand: the chooser carried the only *add* button and the chooser
is hidden until a folder exists. The first person is made in Setup →
**Sharing this iPad** now; the chooser keeps *+ name* for the rest.

### `2026-12-17i a folder is a person` — one iPad, several pupils

- commit `62dc5b545019dd4f360804218af558b6c68cab3b`
- cache `autopage-v170`
- **77 of 78 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17i 62dc5b5 -m "a folder is a person" && git push origin v2026-12-17i`

**Take this one if more than one person writes on the same iPad.** A teacher's
tablet has one copy of the Czerny and three pupils who play out of it — and
until this, all three wrote on the same pins. A folder is a person, and it is
in the storage key, so each pupil's record is their own.

Nothing on a device changes: no folders means no prefix, so every score and
every note stays exactly where it is, under **Everyone**. A pupil's own iPad
has one person on it and never sees the row of names at all.

Removing a folder leaves the scores alone and keeps what was written in it.

### `2026-12-17h a pin is a conversation` — notes that accumulate, with dates

- commit `3bc30cc8bac26b83c47d4ce2cc2eb19ab6371db2`
- cache `autopage-v169`
- **76 of 77 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17h 3bc30cc -m "a pin is a conversation" && git push origin v2026-12-17h`

**Take this one if a teacher and a pupil both write on the same score.** A pin
used to hold one note, and writing replaced it — so every answer overwrote the
question. Now each pin keeps every entry with the date and the name on it, the
card opens on the newest with `2 before this` one tap away, and Setup → Score
shows the line a lesson starts with: *today 선생님 1 · yesterday 지혜 1*.

Nothing already on a device is lost or changed: an older pin reads as one
entry from *before this was kept*, and everything that draws or exports a pin
is untouched.

### `2026-12-17g the list is read here` — choosing a recording without leaving

- commit `04aed806f3aa9b8a6b8bdb74d59025ec9263dea6`
- cache `autopage-v168`
- **74 of 75 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17g 04aed80 -m "the list is read here" && git push origin v2026-12-17g`

**Take this one if finding recordings is a chore.** Searching used to mean
leaving: open YouTube, read a list, pick one, enlarge it, turn the phone, find
the share arrow, copy, come back. The results are a list in Setup → Score now,
and tapping one asks only where on the music it belongs.

It needs a YouTube Data API key, which is the player's own, from their own
Google account, kept on their device and sent to Google and nobody else — a
key committed to a static site is a key anybody can spend. The field is in
Setup → Score, folded behind one line. **Without a key nothing changes:**
"Search YouTube" opens YouTube exactly as before.

### `2026-12-17f one tap pastes the link` — the short way, with nothing installed

- commit `13b448851a9e4fd606138e6f3344952bacb04275`
- cache `autopage-v167`
- **73 of 74 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17f 13b4488 -m "one tap pastes the link" && git push origin v2026-12-17f`

**Take this one if Volti is being used in a browser tab.** The share route
added in `2026-12-17e` only exists for the app once it is installed to the
home screen, and Android re-registers it about once a day — so in a tab there
is no share sheet entry at all, and on a fresh install there is none until the
next day.

This adds a **Paste the copied link** button under the address box, which
works in a tab with nothing installed. It reads the clipboard the way a share
is read — the first web address in it wins, so a copied title above the link
does not matter — and puts a `?t=` into the Start at box.

Also fixes the button being absent behind "Change the recording", which is the
route somebody takes when they are replacing a link.

### `2026-12-17e share a recording straight in` — the share sheet carries the link

- commit `0fe85e5f67989ed199da6e913997ad6b56f1cf33`
- cache `autopage-v166`
- **73 of 74 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17e 0fe85e5 -m "share a recording straight in" && git push origin v2026-12-17e`

**Take this one if anybody pins YouTube links from a phone.** Getting an
address into a pin took eight moves — leave the app, find the recording, share
sheet, copy, come back, pin card, unfold the link half, paste. Volti is in the
share sheet now, so it is: share to Volti, tap where it belongs, Pin. Tick
"start at" when sharing from YouTube and the moment comes with it, already in
the Start at box.

Nothing else changes. A link shared in waits, parked, until it is pinned or
waved off, so it survives arriving before the score is open.

### `2026-12-17d the search comes to the link card` — the search is where it is wanted

- commit `333da13c41c1f0dd87d4698ddcca8f5fc52084a3`
- cache `autopage-v165`
- **73 of 74 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17d 333da13 -m "the search comes to the link card" && git push origin v2026-12-17d`

**Take this one if anybody pins YouTube links to a score.** Two faults, one
release. `2026-12-17a` had moved the YouTube search out of the pin card into
Setup → Score; reported as *링크가 안나옴* — an empty "Paste the link to the
recording" with nothing beside it to go and find one with. The box is one
element now and it moves: into the pin card while the link half is open, back
to Setup when the card closes.

And in Setup it sat *below* the list of recent scores, inside a panel that
scrolls, so with twelve scores it was 830 pixels below the bottom of what the
panel shows. It is above the list now, and a test holds it there at 8, 12, 24
and 40 scores.

`2026-12-17c` was this second fix on its own. It was never handed to anybody —
the first fault was found before it went out — so it has no row of its own.

### `2026-12-17b a title is not cut at a word` — scanned titles read whole

- commit `adc58449137853ce938f24327464e40249d2a693`
- cache `autopage-v163`
- **73 of 74 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17b adc5844 -m "a title is not cut at a word" && git push origin v2026-12-17b`

**Take this one if any score in the library is a scan.** The title was being
split at a word — *The Happy Farmer* came back as *The Happy* — because a line
was broken wherever the type size changed by more than six per cent, and an OCR
text layer measures each word off its own ink so no two words of a title agree
that closely.

A line is broken on the **gap** now, which is what actually separates a title
from a composer, and two blocks on one baseline are no longer rejoined as if
one had wrapped onto the other.

### `2026-12-17a the search where the score is` — and what the page handed over

- commit `908a0aacb03ce27f69d38dd7b5ae64b9ee73f542`
- cache `autopage-v162`
- **73 of 74 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-17a 908a0aa -m "the search where the score is" && git push origin v2026-12-17a`

The YouTube search is in **Setup → Score** now, with the key and the markings —
two taps from the music, nothing to make first. It was inside the pin card
behind a line of small text, so seeing it meant creating a pin, and a pin that
carried a note opened the reading card where it was not present at all.

The box still fills with the name printed at the top of the first page. The
other lines from up there are offered beside it now, so a title that came
through a scanner as nonsense is a tap away from the readable one under it.

And Setup says what the page actually handed over:

    title read: "Menuet in G"
      top of page 1: "Menuet in G" 31.3pt   "…" 22.1pt

### `2026-12-15f the button says what it found` — so the next report is not a guess

- commit `a37f16d134e10066e796fc9da29ccb497421144c`
- cache `autopage-v161`
- **73 of 74 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-15f a37f16d -m "the button says what it found" && git push origin v2026-12-15f`

*Check for update* used to reload whatever it found, so a press that correctly
found nothing new looked exactly like a press that failed. It now ends in one
of three states and stays there to be read — **Already the newest** (and no
reload), **Updating… 14/26**, or the reason it failed — and the Setup report
carries a line saying the running version and the published one:

    last update check: 08:57:45 autopage-v161 → autopage-v161  same

This fixes no update bug. It makes the next report of one answerable.

### `2026-12-15e one press` — Check for update works the first time

- commit `c8b87cb7528d6642ae4b2bec48244798c8bb2197`
- cache `autopage-v160`
- **73 of 74 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-15e c8b87cb -m "one press" && git push origin v2026-12-15e`

**Take this one.** *Check for update* needed pressing twice. The worker fetched
the shell one file at a time — twenty-six round trips — and the whole update
had a single twenty-second budget that the install shared with the check before
it, against a three-megabyte shell. Past the budget it reloaded into the old
worker and tore down the install it had just started; the second press found
the work done.

Fetched together now, and an install has its own clock. Measured at 1.2 seconds
a request: 19 of 31 files and no new version before, 31 of 31 and the new
version after — in less time than the failure took.

The button also shows how far along it is, **Updating… 14/26**, because a
minute of nothing moving is a button somebody presses again.

### `2026-12-15d no standing explanations` — the words come off the screen

- commit `1af34730b6e4993d393f41ce0f1a7316f30aaa59`
- cache `autopage-v159`
- **72 of 73 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-15d 1af3473 -m "no standing explanations" && git push origin v2026-12-15d`

Fourteen lines of standing prose are gone from the app — the line under the
title, the hints under the controls in Setup, the sentences beside the device
checks. Live messages, button names and labels all stayed: what went is the
prose that explained a control nobody had pressed yet.

**Nothing is lost.** Every line is in `docs/copy.md` with where it sat and what
it was for, and goes back by putting the markup where the entry says. The
privacy page and the two device-check pages were not touched.

### `2026-12-15c one way in` — Open takes photographs too

- commit `75d4dca5071707111467406526488b8572428824`
- cache `autopage-v158`
- **72 of 73 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-15c 75d4dca -m "one way in" && git push origin v2026-12-15c`

**Open a score** now takes photographs as well as PDFs, and what comes back
decides where it goes: a PDF opens as a score, a picture goes to the
page-straightening and comes out as one. Both *Photograph a paper score*
buttons are gone — on Android, Open was already putting up *Choose an action:
Camera, Camera, Files* by itself, so the second button was a second route to a
choice the phone was making anyway.

### `2026-12-15b read the note` — reading one, rather than opening the thing that writes one

- commit `5428f266e044977abb65d516e82212c177a35977`
- cache `autopage-v157`
- **72 of 73 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-15b 5428f26 -m "read the note" && git push origin v2026-12-15b`

Tapping a pin that already carries a note now shows the note — the words, or
the handwriting on its own white paper, with **Play from 1:12** when the pin
holds a recording too, and Edit one tap away. It sits beside the pin rather
than in the middle of the screen, and a tap anywhere else puts it away.

Before, that tap opened the card that *writes* a note: three tabs, a text box,
a drawing pad, a recorder and a URL field, with the four words somebody wanted
somewhere inside it.

Making a pin for the first time is unchanged — there is nothing to read yet.

### `2026-12-15a pins out of the way` — the marks stop covering the music

- commit `2b467dfb75d99dbc747f67c127fa1eebb5686ea0`
- cache `autopage-v156`
- **71 of 72 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-15a 2b467df -m "pins out of the way" && git push origin v2026-12-15a`

The note and recording pins were 34px and nearly solid, and sat on the bar they
were about. They are 26px and see-through now, with the glyph left solid so the
mark stays readable while the staff shows through the disc.

What a thumb aims at went the other way: 44px, up from 34, through an invisible
reach around the disc. Smaller to look at, larger to hit — which is the only
way this change was safe to make after four releases spent on pins that did not
answer a tap.

### `2026-12-14e what the phone says` — the pins come out from behind the arrows

- commit `b4abca775cff62b4d61363f67fe60848272e8118`
- cache `autopage-v155`
- **71 of 72 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-14e b4abca7 -m "what the phone says" && git push origin v2026-12-14e`

**This is the one.** Every pin in either margin was behind the page-turn
columns, which are 15% of the width each with a 64px floor — on a phone, 31% of
the music, top to bottom. Those pins could not be tapped, could not be dragged,
and a tap on one turned the page.

A pin on sheet music goes at the start or the end of a system, which is exactly
where those columns are. The pins sit in front of them now; the columns keep
everything except the few pixels a pin is actually on.

The three releases before this each fixed something real and none of them this.
So the Setup report now says, per pin, what is in front of it and what touching
it did — read it out instead of guessing at it.

### `2026-12-14d a tap is not a drag` — the one that actually fixes it

- commit `1abcc46c9da716338b3c88e7c38853e23c3134f5`
- cache `autopage-v154`
- **71 of 72 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-14d 1abcc46 -m "a tap is not a drag" && git push origin v2026-12-14d`

**Take this one, and skip what it says about the two before it.** Tapping a pin
did nothing on a phone. Dragging pins was added with the line between a tap and
a drag set at four pixels, and a thumb on a 34-pixel disc clears four pixels
without trying — so the tap counted as a drag and the click behind it was
thrown away. Notes and recordings alike.

A finger now gets twelve pixels, a mouse keeps four. A drag is judged on where
the pointer finished rather than the furthest it strayed. And the tap acts on
`pointerup` instead of waiting for a click, because past its own threshold a
browser synthesises no click at all.

The two releases before this fixed real things that nobody had reported, and
neither was this. Setup also gains **Can this device open a link?**, which asks
a real device what leaving the app does, so the next one is measured.

### `2026-12-14c the pin opens it again` — a fix, and the one to take

- commit `bbdb30f1249ed52d3c711b3b8a5257754b7de4ef`
- cache `autopage-v153`
- **70 of 71 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-14c bbdb30f -m "the pin opens it again" && git push origin v2026-12-14c`

**Take this one.** A pin holding a note *and* a moment of a recording had
stopped opening the recording, and had done since notes were added: adding a
note to a pin turned it into a note pin, so a tap opened the card and the
recording looked as though it had gone. It had not — it was two taps away
behind a quiet line of text.

A pin holding both now carries a play badge, and the way to the recording is a
full-width button reading **Play from 1:12**, which plays from that bar rather
than from the top of the video.

Leaving for an external page also goes through one door now, which falls
through to navigating when a home-screen web app has no tab to open a tab in —
on iOS that call does nothing at all, and nothing at all is what a broken pin
looks like.

### `2026-12-14b the name on the page` — searching for the piece, not the file

- commit `709884aa5f5f25ef0782b64fc97a5ddd3cf40122`
- cache `autopage-v152`
- **69 of 70 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-14b 709884a -m "the name on the page" && git push origin v2026-12-14b`

Looking a piece up on YouTube used to search for the file name, so a score
saved as `01_BTMV_Gmaj_FINAL(2).pdf` searched for that and found nothing. It
now reads the title off the top of the first page and searches for *that*.

The button is a box. It opens with the best name available and the others —
the title with its credit line, the file's own details, the file name — sit
under it, one tap each, with only the ones that actually differ shown.
Anything typed is kept with the score.

A photographed score has no text in it, and the box says so rather than
quietly falling back and looking broken.

Checked against the fixture PDFs as well as against made-up text, which is
what caught the real problem: in an engraved score the notes are text too, set
larger than the title, and the first reading came back with the time
signature.

### `2026-12-14a photograph the page` — paper becomes a score

- commit `a9ed7b42d3b21f552c9453e8692b98ee970a093d`
- cache `autopage-v151`
- **67 of 68 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-14a a9ed7b4 -m "photograph the page" && git push origin v2026-12-14a`

Photograph a paper score and it becomes a PDF, on the device, with no
network and no service. **Photograph a paper score** sits under Open PDF on
the first screen and in Setup. One photograph per page: the page is found in
it, four handles appear on its corners, and a thumb moves any that are off.
Then it is straightened out of its perspective, evened out under whatever
light the room had, and the pages are bound into a score that opens like any
other.

The finding is never the last word, and the card says whether it found the
page or wants the corners dragged — it refuses a bare wall, a bright corner
of tablecloth, and anything with no edge where paper would end, and in every
one of those cases the handles start on the whole frame rather than somewhere
wrong.

Nothing about it has been on a device. Every number behind it comes from
fixtures drawn in a container, and what a real iPad photograph of real sheet
music on a real stand does to the corner-finding is the measurement that
counts.

### `2026-12-09d play it again` — record a passage, and record it again

- commit `1952406edad167eb8bbd28bee51cf3429943bb1c`
- cache `autopage-v150`
- **65 of 66 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-09d 1952406 -m "play it again" && git push origin v2026-12-09d`

A third tab on the pin card. Tap Record, play the passage, tap Stop and it
plays straight back. Don't like it? **Again** — one tap, no question asked.
Six live on a pin, the seventh pushes the oldest off, and a star keeps one
where nothing can reach it.

Built only after an iPad was asked directly whether it could record with
the camera already on. It could. Tuned for an instrument rather than a
voice: all three of the browser's speech processes are off, because
automatic gain flattens the very dynamics a teacher is recording to point
at.

Not yet sendable. Whether Safari honours the bitrate hint decides how long
a take may be, and that number only comes from the device.

### `2026-12-09c paper under the pen` — the note pad is visible again

- commit `63aab3c578ae76a737eb72cc9ae892087671475e`
- cache `autopage-v149`
- **64 of 65 tests pass.** `qr-check` wants numpy.
- tag it with:
  `git tag -a v2026-12-09c 63aab3c -m "paper under the pen" && git push origin v2026-12-09c`

Reported from a phone: the note pad came up dark with a black pen on it and
nothing to see. The paper was a CSS background and the ink is canvas
content, so a browser's own dark mode recoloured one and not the other.

The paper is painted into the canvas now, in the same pass as the strokes.
Not reproducible in Chromium, so it is fixed in the way that does not
depend on which browser it is — and the test reads the canvas's pixels
rather than the stylesheet that was being overruled.

### `2026-12-09b a note on the spot` — typed or written, pinned to a place

- commit `79cb1befd6c3bed89e4a9c313c175d0c5e3a2720`
- cache `autopage-v148`
- **64 of 65 tests pass.** `qr-check` wants numpy, which the build container
  does not have.
- tag it with:
  `git tag -a v2026-12-09b 79cb1be -m "a note on the spot" && git push origin v2026-12-09b`

Hold a spot on the page and leave a note there — type it, or write it with
a finger or a pencil. The card leads with the note now; pinning a moment of
a YouTube recording is still there, one line down.

Carries `mic-check.html` too — one page that asks a device whether it can
record at all, and whether it can do it with the camera already on. It is
not part of the app and not in the offline shell; it exists because 90% of
this app's use is on an iPad and nothing about recording has been near
Safari.

The writing is kept as strokes rather than as a picture, so a note written
on a phone is the same shape on an iPad, and a note costs a kilobyte rather
than a hundred.

A pin carrying only a note would have vanished when the score was next
opened: the load filter kept a pin only for a link or for takes. Fixed, and
the test reloads the page rather than trusting what is in memory.
### `2026-12-08f which pen is in hand` — with the release below

- commit `edf7de3b15e9c983c511f29fd4370bf5b9f9ffef`
- cache `autopage-v147`
- tag it with:
  `git tag -a v2026-12-08f edf7de3 -m "which pen is in hand" && git push origin v2026-12-08f`

The selected drawing tool was marked with a 16% white tint on a near-black
bar, which nobody could see — reported as not being able to tell whether
the pen, the highlighter or the eraser was in hand. It is a filled white
pill now, with the icon flipped dark.

Shipped together with the release below rather than after it, because two
pull requests merged in order is how the last one went out with its feature
switched off.

### `2026-12-08e the link is live` — the address is actually in the build

- commit `fc40a4d65ebd7233fff5599e60c403812a92b2c0`
- cache `autopage-v146`
- tag it with:
  `git tag -a v2026-12-08e fc40a4d -m "the link is live" && git push origin v2026-12-08e`

The release below shipped with `SHARE_HOST` empty, so every link was still
the long self-contained one — correct behaviour, and not what anybody
wanted. It was merged from a snapshot of the branch taken before the
worker existed, and three commits (KV instead of R2, the namespace id, the
address itself) stayed behind on the branch.

Nothing was broken by it; the app did exactly what an unconfigured host
means. But a release whose point is the short link, shipped without the
host, is a release that does nothing, and the build string did not move
either — so the next merge would have reached no device at all until this
bump.

### `2026-12-08d a short link` — shipped with no host configured

- commit `f7e7c7bdd2334279e83395fc86840232bd26c5c3`
- cache `autopage-v145`
- **63 of 64 tests pass.** `qr-check` wants numpy, which the build container
  does not have.
- tag it with:
  `git tag -a v2026-12-08d f7e7c7b -m "a short link" && git push origin v2026-12-08d`

The link goes from 2,711 characters to **69**, and the whole addressed email
from about 3,050 to 411. One line.

The worker is deployed at `volti-marks.iminjesus.workers.dev` and its
address is in `SHARE_HOST`. It keeps the markings in a KV namespace, which
expires them itself after thirty days — there is no lifecycle rule to
configure.

If it is ever unreachable, or the phone has no signal, the release falls
back to the long self-contained link of the release below. That path is
driven by a test, including opening the fallback link afterwards.

**Not verified end to end from here.** This container cannot reach
Cloudflare — a request to the worker returns nothing at all — so the client
half is tested against a stub shaped like it, and the worker itself has
only been deployed, not exercised. The first real send from a phone is the
test that matters.

The markings are encrypted on the device; the key rides in the fragment and
reaches no server. `privacy.html` was rewritten for this before the code
shipped, as that page promised it would be.

### `2026-12-08c a way with no link` — ready to hand out

- commit `2b5963e5ca1dccc00e36876199b6d6bc31137e2d`
- cache `autopage-v144`
- **62 of 63 tests pass.** `qr-check` wants numpy, which the build container
  does not have.
- tag it with:
  `git tag -a v2026-12-08c 2b5963e -m "a way with no link" && git push origin v2026-12-08c`

The link is a tenth of what it was and still fills a phone screen, because
two kilobytes of markings cannot be written in twenty characters by anybody.
So there is a second way to send, and it has no link in it: *Send as a file*
hands the markings to the share sheet, where a chat with the person is one
tap — no address to type, nothing to read in the message.

It had been unreachable: the button was hidden as soon as anybody was added
to the list, on the reasoning that the names did the same job. They do the
email job, which is a different job.

Both are offered now, with the cost of each written where the tap is.

### `2026-12-08b pack the link` — and the link stops being absurd

- commit `5d27387d737e0d5f557963037c02589829551ceb`
- cache `autopage-v143`
- **62 of 63 tests pass.** `qr-check` wants numpy, which the build container
  does not have; it is not the app's.
- tag it with:
  `git tag -a v2026-12-08b 5d27387 -m "and the link stops being absurd" && git push origin v2026-12-08b`

The release below shipped on a number that was not true. It reported a
lesson's markings as 1,643 characters of link, measured on a fixture whose
coordinates ran in a pattern that gzip ate. Real handwriting came to 28,911
— five times the budget — so the link route would almost never have fired
and every send would have fallen back to a file, which is the thing it was
built to stop.

`marks-wire.js` quantises a page into 4096 steps, about a quarter of a pixel
on a tablet, and stores each point as its difference from the one before:
2.33 bytes a point instead of thirty-seven.

```
strokes  points     JSON   before    after   goes by link?
     40    1200    47943    28911     2711   yes
     80    2400    95139    56622     5202   yes
    160    4800   190575   112687    10152   no — falls back to a file
```

A typical lesson goes by link. A score covered edge to edge goes as a file,
which is the right way round.

Links sent by the release below still open: the fragment says which form it
is carrying, and both readers are kept.

### `2026-12-08a share into volti` — the address stops being typed

- commit `e617f2dd3f0fcd2e99da762dbecfa9d7a0bb9a58`
- cache `autopage-v142`
- **61 of 62 tests pass.** The one that does not is `qr-check`, which wants
  numpy and is the build container's problem rather than the app's.
- tag it with:
  `git tag -a v2026-12-08a e617f2d -m "the address stops being typed" && git push origin v2026-12-08a`

Tapping a registered name now opens an email **already addressed**, with the
markings carried inside the link in its body. Nothing to attach, nothing to
paste. The recipient taps the link and the markings land on their own copy.

Everything after `#` is never sent to any server, so this needs no backend
and a pupil's lesson does not pass through GitHub on its way to their
teacher. A lesson's worth of ink — 17kB of JSON — compresses to about 1600
characters of link. Past 6000 characters of mail the old file route takes
over, because markings that arrive *partly* there are worse than markings
that arrive as an attachment.

Also: a `share_target`, so an attachment somebody mails you can be shared
into Volti on Android, where tapping it never offered Volti and never could
— the File Handling API has never shipped there. And a `hashchange` listener,
without which a link tapped while Volti was already open did nothing at all.

Known, and written down rather than discovered later: this suite has never
run the service worker. Worker `fetch` hangs in the build container, so
`install` never completes. `shared-in.mjs` says so in its own output and
checks the seam between manifest and worker instead.

### `2026-12-06x undim sooner` — ready to hand out

- commit `758645b`
- cache `autopage-v137`
- **56 of 57 tests pass.** The one that does not is `qr-check`, which wants
  numpy and is the build container's problem rather than the app's.
- tag it with:
  `git tag -a v2026-12-06x 758645b -m "ready to hand out" && git push origin v2026-12-06x`

Everything in the release below, plus the two things that had to be right
before this went to anybody: the update path, which is how any other mistake
gets fixed, and the score no longer sitting faded for a second after it was
readable.

### `2026-12-06w update budget` — the first one given to other people

- commit `bb5a2bddb789b821b8fca9e3876fe9c44bb3c84a`
- cache `autopage-v136`
- 55 of 57 tests pass. `ink` (handwriting at full opacity when nothing is
  rendering) and `qr-check` (wants numpy, absent from the build container).
- tag it with:
  `git tag -a v2026-12-06w bb5a2bd -m "first release to other people" && git push origin v2026-12-06w`

What a player gets: hands-free page turning that has held through a day of
real use after twenty-four rounds of work on it; the practice loop, with
section repeats and a tempo ramp that climbs on its own; recording pins that
can be dragged off the notes or hidden altogether; and markings sent to a
named person in one tap, opened by them the same way a score is opened.

The update path is the reason this is the first release to go out rather
than the one before it: both tests covering it were red, and a release whose
update path is broken is a release that cannot be taken back.
