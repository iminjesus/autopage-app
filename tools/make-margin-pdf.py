#!/usr/bin/env python3
"""A score-shaped PDF with a known, generous margin round the ink.

The LilyPond fixture is engraved right to the edge of its page, which makes it
useless for the one thing this has to show: that the white border a real score
is printed with is found and kept off the screen. Here the margins are stated
rather than discovered, so a test can say what the answer should be.

Page is 600x800. Ink lives inside: 60 left, 54 right, 80 top, 120 bottom —
i.e. 0.100 / 0.090 / 0.100 / 0.150 as fractions.
"""
import sys

W, H = 600, 800
LEFT, RIGHT, TOP, BOTTOM = 60, 54, 80, 120


def page_content(label: str) -> bytes:
    x0, x1 = LEFT, W - RIGHT
    # PDF y counts up from the bottom.
    y_top, y_bottom = H - TOP, BOTTOM
    lines = [f"BT /F1 20 Tf {x0} {y_top - 16} Td ({label}) Tj ET"]
    # Staves, five lines each, filling the box down to the bottom margin.
    y = y_top - 60
    while y > y_bottom + 40:
        for k in range(5):
            lines.append(f"1 w {x0} {y - k * 7} m {x1} {y - k * 7} l S")
        y -= 70
    # The very corners of the ink box, so the measurement has something exact
    # to find at each edge.
    lines.append(f"2 w {x0} {y_bottom} m {x1} {y_bottom} l S")
    return ("\n".join(lines) + "\n").encode("latin-1")


def build(pages: int) -> bytes:
    kids, objects = [], []
    # 1 catalog, 2 pages; then per page: page obj, contents obj.
    first = 3
    for i in range(pages):
        kids.append(f"{first + i * 2} 0 R")
    font_num = first + pages * 2
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(
        ("<< /Type /Pages /Kids [" + " ".join(kids) + f"] /Count {pages} >>").encode()
    )
    for i in range(pages):
        content = page_content(f"Margin fixture - page {i + 1}")
        objects.append(
            (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] "
                f"/Resources << /Font << /F1 {font_num} 0 R >> >> "
                f"/Contents {first + i * 2 + 1} 0 R >>"
            ).encode()
        )
        objects.append(
            b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"endstream"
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
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{start}\n".encode()
        + b"%%EOF\n"
    )
    return bytes(out)


if __name__ == "__main__":
    pages = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    path = sys.argv[2] if len(sys.argv) > 2 else "fixtures/with-margins.pdf"
    with open(path, "wb") as f:
        f.write(build(pages))
    print(path)
