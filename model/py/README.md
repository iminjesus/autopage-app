# homr's score writer, shipped as homr wrote it

Volti reads a photographed page with homr's transformer and then has to
lay what it read — a flat stream of clefs, notes, beams and bar lines —
out into a score: measures, voices, ties, stems, accidentals. That is
about two thousand lines of careful Python in homr, and every line of it
is a decision somebody made for a reason.

Translating it into JavaScript would be two thousand chances to differ
from it, and a difference would not announce itself: it would come out
as one wrong bar in one piece, months later, at a rehearsal. So the
Python is not translated. It runs here, in the browser, under Pyodide,
and a test checks that what it writes for a page is what homr writes for
the same page.

## What is here

Every file under `homr/` is copied unchanged from
<https://github.com/liebharc/homr>, at the commit named in
`PROVENANCE`. Nothing in them has been edited.

`numpy.py` is not homr's — it is Volti's. `homr/music_xml/tokens.py`
calls `numpy.median` four times and uses numpy for nothing else, so this
answers to that name rather than carrying numpy into a browser, and
rather than editing homr's file and thereby holding a changed copy of
it.

## Licence

The files under `homr/` are part of the homr Library and are licensed
**AGPL-3.0**, with the additional permission in `LICENSE_EXCEPTION.md`.
They are unchanged, and this directory is their Corresponding Source:
the app serves these very files, so anyone running Volti already has
them.

Volti is an Independent Module in the sense of that permission — it
contains no part of the homr Library and only calls it.

Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0.
