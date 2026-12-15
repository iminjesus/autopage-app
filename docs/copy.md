# The words that were on screen

> 모든 설명 삭제. 일단 설명은 저장해놓고 설명이 없어도 다 직관적으로알수 있을것 같아

Every line of standing explanation that was removed from the app on
15 December 2026, with where it was and what it was for. Nothing here is
lost: any of it goes back by putting the markup in `index.html` where the
entry says, and `style.css` still has every class these used.

Eight of these had an id the app knew about, and the id went too: the page and
the script have to agree, and `practice-loop.mjs` checks that they do. Putting
one of those back is the markup, the id in the `el` list near the top of
`app.js`, and — for the first-screen line, which the app writes rather than
states — the few lines that wrote it, which are in this file's git history at
the commit that removed them.

Live messages were not touched — errors, progress, "Straightening… 40%",
"Found the page — check the corners", the names of buttons. What went is the
standing prose that explained a control somebody had not pressed yet.

Nothing in `privacy.html`, `mic-check.html` or `open-check.html` was touched
either. Those pages are explanation; that is what they are for.

## First screen, under the title — `#lede`

> Tilt your head to turn the page. No pedal. The camera stays on this device.

Named the gesture. The app writes it, so `describeGesture` said "Wink" instead when that was the chosen one. It is the only place the gesture was named before you had a score open.

## First screen, under Open a score

> A PDF, or photographs of a paper one — the camera makes the PDF.

Said that Open takes photographs as well.

## Setup → Score, under Open a score

> A PDF, or photographs of a paper one — the camera makes the PDF, so it opens like any other score.

The same, in the panel.

## Setup → Write, above the markings buttons — `#marksSaved`

> Your writing is saved as you go. These make a copy for someone else.

Answered "why do I press download to save?" — the writing is already saved; these buttons make a copy to give away.

## Setup → Score, under Key — `#keyNote`

> Moves the chord symbols. The printed notes stay as they are.

Said what transposing does and does not touch. `key-change.mjs` asserted this one.

## Setup → Score, under the thumbs switch — `#thumbsNote`

> Up to the next white note, down a semitone.

Which way each thumb goes.

## Setup → Write, under Send my markings to — `#marksToNote`

> Opens an email already addressed to them. The markings ride in the link, so it is a long one — but there is nothing to attach, and they tap it to open.

Warned that the link is long on purpose, before somebody decided it was broken.

## Setup → Write, under the PDF copy button — `#marksPdfNote`

> For somebody without Volti. The writing is printed into the page: it opens anywhere and cannot be rubbed out.

The difference between sending markings and sending a PDF with the writing burnt in.

## Setup → Tempo, above the practice loop

> Play a passage over and over while the tempo climbs on its own.

What the practice loop is.

## Setup → Tempo, under the tempo — `#tempoNote`

> Kept with this score.

That the tempo belongs to the song, not the app.

## Setup → People — `#peopleNote`

> Tapping a name copies their address and opens the share sheet — the app cannot send mail itself.

**The element is kept** — it still shows a live reason when a name or address is refused. Only the standing sentence went. It said the app cannot send mail itself, so that tapping a name and finding nothing sent would not look like a failure. `marks-swap.mjs` asserted this one under the heading "the honest part".

## Setup → Score, under the pins switch — `#pinsNote`

> Pins are hidden. Recordings are still saved — turn this back on to play them. Drag a pin to move it off the notes.

Shown only while pins are off: that the recordings are still there and how to get them back. `cue-pins.mjs` asserted this one — "rather than leaving a recording with no way to play it and no explanation".

## Setup → Setup, beside the link check

> Can this device open a link? — run it from the home-screen app. If a pin that holds a recording does nothing when you tap it, this says why.

**The link is kept.** Only the sentence telling you when to run it went.

## Setup → Setup, beside the microphone check

> Can this device record? — four questions, two minutes. Worth running again after an operating system update.

**The link is kept.** Only the sentence telling you when to run it went.
