% Half notes stacked on ledger lines, above the stave and below it.
%
% A hollow notehead is the only place a leftover ledger line can be seen: a
% filled head covers one, and paper shows one up at once. This page is
% nothing but hollow heads on ledgers, so a rubbing that leaves a row behind
% has nowhere to hide. "2분음표에 특히 필요없는 덧줄이 보임."
\version "2.24.0"
\header { tagline = ##f }
\score {
  \new Staff \absolute { \clef treble \key c \major \time 4/4
    a''2 c'''2 | e'''2 g'''2 | c'2 a2 | f2 d2 |
    b''1 | d'''1 | b1 | g1 }
  \layout { indent = 0 }
}
\paper { paper-width = 180\mm paper-height = 90\mm }
