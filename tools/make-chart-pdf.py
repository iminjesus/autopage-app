#!/usr/bin/env python3
"""A chord chart with real text in it, for the transposition probe.

Not a pretty one — it only has to be the shape the probe has to read: chord
symbols as their own text runs, sitting above a line of lyrics, with the
positions that an overlay would have to land on. A scanned chart has none of
that, which is exactly the difference being measured.
"""
import sys

# Chords packed as tightly as a real hymn sheet packs them. The spacing is
# the point: with neighbours this close, a patch that picks its colour from a
# single pixel beside the box lands on the next chord's ink and paints the
# gap black.
TIGHT = [
    (("Ab", 72), ("Db", 118), ("Ab/C", 162), ("Ab", 230), ("Ab/C", 272), ("Db/F", 334)),
    (("Guide", 72), ("me", 118), ("O", 162), ("Thou", 230), ("great", 272), ("Je", 334)),
    (("Ab", 72), ("Db/F", 112), ("Db", 168), ("Bbm7", 212), ("Ab/Eb", 268), ("Eb7", 330)),
    (("Pil-", 72), ("grim", 112), ("through", 168), ("this", 212), ("bar", 268), ("ren", 330)),
]

LINES = [
    (("C", 72), ("Am", 180), ("F", 300), ("G", 420)),
    (("What", 72), ("can", 150), ("wash", 215), ("a-", 300), ("way", 350), ("my", 420), ("sin", 470)),
    (("F", 72), ("C/E", 180), ("Dm7", 300), ("G(sus4)", 420)),
    (("Noth-", 72), ("ing", 150), ("but", 215), ("the", 300), ("blood", 350), ("of", 430), ("Je-sus", 470)),
    (("Bb", 72), ("F#m", 180), ("Gmaj7", 300), ("A7", 420)),
]


# A worship chart with a capo mark, which is two charts on one page.
#
# "Capo3 (G)" means: the staff is in Bb, and a guitarist fingers G shapes with
# a capo at the third fret. Both sound Bb. The bracketed shapes beside each
# chord are those shapes — printed with square brackets, as the real chart
# this was copied from prints them, which is also why the chord parser has
# never touched them.
#
# Transposing this and leaving "Capo3" where it is puts the staff in one key
# and the guitar in another, with nothing on the page to show it.
CAPO = [
    (("Capo3 (G)", 72),),
    (("Bb", 72), ("[G]", 104), ("Eb", 200), ("[C]", 232), ("F", 330), ("[D]", 356)),
    (("Hap-", 72), ("py,", 130), ("hap-", 200), ("py", 260), ("day", 330)),
    (("Cm7", 72), ("[Am7]", 110), ("Bb/D", 230), ("[G/B]", 280), ("F", 400)),
    (("God", 72), ("with", 130), ("us", 200), ("oh", 260), ("hap-py", 330)),
]


# A chart in E minor: one sharp, the same signature as G major.
#
# For the thumb ladder, where the step has to be read off the key *signature*
# rather than off the tonic. Measured from the tonic, E minor looks like E
# major and the thumb "escapes" to F minor — four flats — while avoiding F
# sharp minor, which is three sharps and perfectly ordinary.
MINOR = [
    (("Em", 72), ("C", 180), ("G", 300), ("D", 420)),
    (("Be", 72), ("still", 150), ("my", 215), ("soul", 300)),
    (("Em", 72), ("Am", 180), ("D", 300), ("Em", 420)),
]


# A chart in G whose first page ends in the middle of a phrase, on Em7.
#
# G major and E minor own the same seven chords, so the set says nothing. The
# only evidence is where the chart begins and ends — and from page one alone
# the "end" is a chord halfway through the pre-chorus. The song ends on G, on
# page two, which is the page that was never read.
#
# Copied from the shape of a real lead sheet: "Holy Forever", in G, with
# Gno3 among its chords.
HOLY_P1 = [
    (("C2", 72), ("Em", 180), ("D", 300), ("D/G", 420)),
    (("A", 72), ("thou-", 150), ("sand", 215), ("gen-er-a-tions", 300)),
    (("G", 72), ("C2", 180), ("Gno3", 300), ("Em7", 420)),
    (("fall-", 72), ("ing", 150), ("down", 215), ("in", 300), ("wor-ship", 350)),
    (("C2", 72), ("Em7", 180), ("D", 300), ("Em7", 420)),
]
HOLY_P2 = [
    (("C2", 72), ("Em7", 180), ("D", 300), ("C2", 420)),
    (("Your", 72), ("name", 150), ("stands", 215), ("a-bove", 300)),
    (("Em7", 72), ("D", 180), ("C2", 300), ("G", 420)),
    (("ho-", 72), ("ly", 150), ("for-", 215), ("ev-er", 300)),
]


# A carol in C, with the text runs emitted out of page order.
#
# This is the shape of the chart that reported the wrong key: its first
# printed chord is C, but the generator wrote an F into the content stream
# first, so whatever read "the first chord" read F. The chords are Joy to the
# World's — C F G Am7 Dm, which is all of C major and is not F major, where
# the G would have to be a Gm.
JOY = [
    (("C", 72), ("F", 180), ("G", 300), ("Am7", 420)),
    (("Joy", 72), ("to", 150), ("the", 215), ("world", 300)),
    (("F", 72), ("C", 180), ("Dm", 300), ("G", 420)),
    (("Let", 72), ("earth", 150), ("re-ceive", 215), ("her", 330), ("King", 400)),
    (("C", 72), ("Am7", 180), ("F", 300), ("C", 420)),
]


def stream_for(rows, step, scramble) -> bytes:
    parts = []
    y = 700
    for row in rows:
        size = 13 if row[0][0][0].isupper() and len(row[0][0]) <= 7 else 11
        for text, x in row:
            parts.append(f"BT /F1 {size} Tf {x} {y} Td ({text}) Tj ET")
        y -= step
    if scramble:
        # Second row first, then the rest. Enough to put a chord from further
        # down the page at the head of the stream, which is the whole point.
        parts = parts[len(parts) // 3:] + parts[: len(parts) // 3]
    return ("\n".join(parts) + "\n").encode("latin-1")


def build(rows=None, step=36, scramble=False, more=None) -> bytes:
    """One page, or several when `more` carries the rows for the rest.

    Several, because a chart's key cannot be read off its first page: a major
    key and its relative minor own the same seven chords, and the only thing
    that tells them apart is where the chart begins and *ends*.
    """
    pages = [stream_for(rows if rows is not None else LINES, step, scramble)]
    for extra in more or []:
        pages.append(stream_for(extra, step, False))

    # 1 catalog, 2 pages, then a page object and a content object per page,
    # and the font last.
    first = 3
    page_ids = [first + i * 2 for i in range(len(pages))]
    font_id = first + len(pages) * 2
    kids = b" ".join(f"{i} 0 R".encode() for i in page_ids)

    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [" + kids + b"] /Count " + str(len(pages)).encode() + b" >>",
    ]
    for i, content in zip(page_ids, pages):
        objects.append(
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 760] "
            b"/Resources << /Font << /F1 " + str(font_id).encode() + b" 0 R >> >> "
            b"/Contents " + str(i + 1).encode() + b" 0 R >>"
        )
        objects.append(
            b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream"
        )
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    start = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode()
    out += b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n"
    ).encode()
    return bytes(out)


if __name__ == "__main__":
    tight = "--tight" in sys.argv
    joy = "--joy" in sys.argv
    capo = "--capo" in sys.argv
    # A real hymn sheet stacks chord row on lyric row with almost nothing
    # between them, which is what puts a lyric's descender exactly where a
    # patch looks for the colour of the paper.
    if capo:
        open(sys.argv[1], "wb").write(build(CAPO, 36))
    elif "--minor" in sys.argv:
        open(sys.argv[1], "wb").write(build(MINOR, 36))
    elif "--holy" in sys.argv:
        open(sys.argv[1], "wb").write(build(HOLY_P1, 36, more=[HOLY_P2]))
    elif joy:
        open(sys.argv[1], "wb").write(build(JOY, 36, scramble=True))
    else:
        open(sys.argv[1], "wb").write(build(TIGHT if tight else None, 17 if tight else 36))
