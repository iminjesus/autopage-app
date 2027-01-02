# A chart with tails

What `fixtures/photo-of-a-chart.pdf` says, so a test can be held against
it. The same standing as the `.ly` files beside it: the page is the
picture, this is the truth it was made from.

Twelve measures, one chord symbol over each, in G major. Nine on the
first system, three on the second.

    G  Gsus4  D7  Cmaj7  Em7  A/C#  D  G6  Aadd9
    Bm7  Csus2  G

Made by engraving this MusicXML with Verovio — the same engraver Volti
sets a read page with — and rasterising the result onto white paper at
1700 pixels across, which is about fourteen and a half pixels to a stave
space: a good photograph, better than a hurried one.

Two things on it are not as a page would have them, and both are left in
because a test is better for them:

  - The sharp of `A/C#` comes out as a box. Verovio sets the bass of a
    slash chord in its music font, and the rasteriser has no glyph for
    it. What stands on the paper is `A/C` and a black mark, so reading
    `A/C` is reading what is there.
  - `Aadd9` is set by `<kind text="add9">other</kind>`, which Verovio
    prints as written. A real chart would set it the same way.

The MusicXML is in `chart-with-tails.musicxml`.
