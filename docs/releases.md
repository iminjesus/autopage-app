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

### `2026-12-08a share into volti` — the address stops being typed

- commit `PENDING` (filled in below once this is committed)
- cache `autopage-v142`
- **61 of 62 tests pass.** The one that does not is `qr-check`, which wants
  numpy and is the build container's problem rather than the app's.
- tag it with:
  `git tag -a v2026-12-08a PENDING -m "the address stops being typed" && git push origin v2026-12-08a`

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
