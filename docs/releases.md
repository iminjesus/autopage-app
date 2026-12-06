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
