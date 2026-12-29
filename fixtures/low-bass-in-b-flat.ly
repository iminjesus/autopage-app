% A piano part in B flat whose left hand already sits at the bottom of its
% stave. B flat to F is a fourth down or a fifth up — the same key, an octave
% apart — and the shorter of the two moves is the one that buries this page.
\version "2.24.0"
\header { tagline = ##f }
\score {
  \new PianoStaff <<
    \new Staff \absolute { \clef treble \key bes \major \time 4/4
      f'4 a' d'' a' | f' bes' d'' bes' | a' d'' bes' f' | bes'1 }
    \new Staff \absolute { \clef bass \key bes \major
      bes,,4 f, g,, d, | ees,, bes,, c, f,, | g,, d,, aes,, ees, | bes,,1 }
  >>
  % Hairline stave lines and heavy ledger lines, the way Finale sets them:
  % a chart whose stave lines come out one pixel and whose ledger lines come
  % out three is what showed the rubbing was clamped too tight.
  \layout {
    indent = 0
    \context { \Staff
      \override StaffSymbol.thickness = #0.6
      \override StaffSymbol.ledger-line-thickness = #'(4 . 0)
    }
  }
}
\paper { paper-width = 180\mm paper-height = 110\mm }
