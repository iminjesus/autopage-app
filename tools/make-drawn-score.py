#!/usr/bin/env python3
"""A score whose notes are drawn, not set.

Some charts have no music font at all. The one that sent us looking was from
SongSelect, built in a browser by jsPDF: the words and the chord symbols are
text and everything else — the stave, the clef, the key signature, every
notehead — is drawn. A reader that looks for glyphs finds none and says so,
which is true and useless.

Testing that path needs a score of that shape, and the score that found it
belongs to its publisher. So this writes one: five rectangles to a stave, a
tall blob for a clef, a small one for a sharp, and an ellipse of four bezier
curves for each notehead, at degrees this file knows and the test can check
against. No library, because the whole point is to control exactly what ends
up in the file.
"""
import sys, zlib

SP = 5.0                 # one staff space, in points
TOP = 700.0              # top line of the first stave, from the bottom of the page
LEFT = 70.0
RIGHT = 520.0

# Degrees, counting half-spaces up from the bottom line. G major, treble:
# 0 is E4, 2 is G4, 4 is B4.
TUNE = [2, 4, 6, 4, 2, 0, 2, 4, 6, 8, 7, 5, 2, 4, 6, 7]


def ellipse(cx, cy, rx, ry):
    """A filled ellipse, as four curves — which is what a notehead is."""
    k = 0.5523
    p = [f"{cx - rx:.2f} {cy:.2f} m"]
    p.append(f"{cx - rx:.2f} {cy + ry * k:.2f} {cx - rx * k:.2f} {cy + ry:.2f} {cx:.2f} {cy + ry:.2f} c")
    p.append(f"{cx + rx * k:.2f} {cy + ry:.2f} {cx + rx:.2f} {cy + ry * k:.2f} {cx + rx:.2f} {cy:.2f} c")
    p.append(f"{cx + rx:.2f} {cy - ry * k:.2f} {cx + rx * k:.2f} {cy - ry:.2f} {cx:.2f} {cy - ry:.2f} c")
    p.append(f"{cx - rx * k:.2f} {cy - ry:.2f} {cx - rx:.2f} {cy - ry * k:.2f} {cx - rx:.2f} {cy:.2f} c")
    p.append("f")
    return p


def stave(top):
    out = []
    for k in range(5):
        out.append(f"{LEFT:.2f} {top - k * SP:.2f} {RIGHT - LEFT:.2f} 0.5 re f")
    bottom = top - 4 * SP
    # A clef: seven spaces tall and hanging below the bottom line, which is
    # the only thing at the head of a stave that size.
    out.append(f"{LEFT + 6:.2f} {bottom - SP * 1.5:.2f} {SP * 1.4:.2f} {SP * 7:.2f} re f")
    # One sharp, on the top line, which is where the first sharp goes.
    out.append(f"{LEFT + 19:.2f} {top - SP * 0.9:.2f} {SP * 0.8:.2f} {SP * 1.8:.2f} re f")
    # A time signature: two marks at the same x, one above the other.
    out.append(f"{LEFT + 28:.2f} {top - SP * 2:.2f} {SP * 1.2:.2f} {SP * 1.7:.2f} re f")
    out.append(f"{LEFT + 28:.2f} {top - SP * 4:.2f} {SP * 1.2:.2f} {SP * 1.7:.2f} re f")
    return out, bottom


def section(top):
    """A boxed section mark - INTRO, VERSE - above the start of a stave.

    It begins before the first note and reaches past it, which is the shape
    of the second trap: the band of music that moves starts after whatever is
    set at the head of the stave, and taking that as "after the right-hand
    edge of the last of them" put the band's edge in the middle of the first
    bar. The notes in front of it stood still while the rest of the line
    moved, with a beam stretched between.
    """
    y = top + SP * 3.4
    w, h = SP * 13, SP * 1.6
    x = LEFT + 30
    return [f"{x:.2f} {y:.2f} {w:.2f} {h:.2f} re S"]


def tempo(top):
    """A tempo mark: a note and a number, set well above the stave.

    It is the shape of a trap. Its notehead is a notehead and its stem is a
    stem, so one was read as a very high note and given a ladder of ledger
    lines, and the other was counted into the key signature — three sharps on
    a chart in one, and that system transposed to the wrong key. Nothing
    about the marks says otherwise; what says otherwise is that they are
    nowhere near the stave.
    """
    y = top + SP * 5.5
    out = ellipse(LEFT + 12, y, SP * 0.65, SP * 0.47)
    out.append(f"{LEFT + 15:.2f} {y:.2f} m {LEFT + 15:.2f} {y + SP * 3:.2f} l S")
    out.append(f"{LEFT + 22:.2f} {y - SP * 0.4:.2f} {SP * 2:.2f} {SP * 1.5:.2f} re f")
    return out


def main(path):
    body = ["0 0 0 rg", "0 0 0 RG", "0.5 w"]
    degrees = []
    for system in range(2):
        top = TOP - system * 120
        lines, bottom = stave(top)
        body += lines
        if system == 0:
            body += tempo(top)
        body += section(top)
        # A beam, lying along the bottom line, with the stems of the pair
        # at 10 and 11 hanging down to it and stopping there.
        #
        # It is the third trap, and it broke the page two ways at once. The
        # stave lines are lifted out of the music before it moves, by asking
        # of each pixel on a line whether something is passing through it —
        # and between two stems there is nothing above the beam and nothing
        # below it, so the beam went with the line and came back a grey
        # smear. And a stem is only turned when it is free, which is read
        # from whether a beam lies at its end; read wrong, the lower of these
        # two is turned, and stands on its own above the stave with its beam
        # still lying under it. A beam is drawn wherever the stems end and
        # the lines are a fifth of an inch apart, so this happens all day.
        #
        # A third of a space thick, like the inner beam of a group of
        # semiquavers, and lying across the line the way a beam does.
        beamed = (10, 11)
        beam_y = bottom - SP * 0.13
        x = LEFT + 50
        for i, deg in enumerate(TUNE):
            cy = bottom + deg * (SP / 2)
            body += ellipse(x, cy, SP * 0.65, SP * 0.47)
            # a stem, which is narrow and must not be taken for a rest
            if i in beamed:
                body.append(f"{x - SP * 0.6:.2f} {cy:.2f} m {x - SP * 0.6:.2f} {beam_y:.2f} l S")
            else:
                body.append(f"{x + SP * 0.6:.2f} {cy:.2f} m {x + SP * 0.6:.2f} {cy + SP * 3.2:.2f} l S")
            degrees.append(deg)
            x += 26
        left = LEFT + 50 + 26 * beamed[0] - SP * 0.6
        body.append(f"{left:.2f} {beam_y:.2f} {26:.2f} {SP * 0.33:.2f} re f")

        # A curve under the stave with a lyric rule below it.
        #
        # The fourth trap. Marks that stay put are lifted off under a
        # rectangle, and for anything not a word that rectangle was a fixed
        # two and a half spaces tall - around a rule half a space tall. It
        # reached up through the curve, so a piece of the curve was held
        # still while the rest of it went down a step, and a slur that comes
        # back in two pieces at two heights reads as a broken slur.
        cx = LEFT + 50 + 26 * 2
        body.append(f"{cx:.2f} {bottom - SP * 2.0:.2f} m "
                    f"{cx + 20:.2f} {bottom - SP * 1.4:.2f} "
                    f"{cx + 40:.2f} {bottom - SP * 1.4:.2f} "
                    f"{cx + 60:.2f} {bottom - SP * 2.0:.2f} c S")
        body.append(f"{cx - 2:.2f} {bottom - SP * 4:.2f} {64:.2f} {SP * 0.2:.2f} re f")

        # A thin bar tucked under the bottom line, between two notes.
        #
        # The fifth trap, and the smallest. Where something rests against a
        # line the two are one run of ink, and a rule that keeps whatever is
        # thicker than a line keeps the line's own rows too - so a sliver of
        # stave travelled down with it. Under every slur and half the
        # noteheads on a real chart, which is what "조금씩 깨지네" looks like.
        body.append(f"{LEFT + 50 + 26 * 5 + 6:.2f} {bottom - SP * 0.2:.2f} {14:.2f} {SP * 0.2:.2f} re f")

        # one rest, in the middle of the stave, which must not move
        body.append(f"{x:.2f} {bottom + SP * 1.6:.2f} {SP * 0.9:.2f} {SP * 2.2:.2f} re f")

    stream = "\n".join(body).encode("latin-1")
    packed = zlib.compress(stream)

    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << >> >>",
        b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(packed) + packed + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, start)
    open(path, "wb").write(bytes(out))
    print(f"{path}: 2 staves, {len(degrees)} notes, degrees {TUNE}")


main(sys.argv[1] if len(sys.argv) > 1 else "fixtures/drawn-score-in-g.pdf")
