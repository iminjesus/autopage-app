\version "2.24.0"

% Words over, under and among the music, on a page that will be photographed.
%
% A PDF says which of its marks are text; a photograph says nothing at all,
% and a page moved without knowing would take the words down a step with the
% notes. So this fixture puts lettering everywhere it really goes: chord
% symbols above the stave, two verses under it, a tempo mark, a boxed
% section mark, dynamics in the gap, and a fingering against a notehead.

#(set-global-staff-size 30)

\header {
  title = "Words and Music"
  subtitle = "AutoPage test fixture — lettering above, below and between"
  composer = "Volti test fixture"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
}

harmony = \chordmode {
  g1 | d | e2:m c | g1 |
  c1 | g | d2 e:m | g1 |
}

melody = \relative c'' {
  \clef treble \key g \major \time 4/4 \tempo 4 = 76
  \mark \markup \box "VERSE"
  b4\mf a g a | b2 d | c4 b a-3 g | g1 \break
  e'4\p d c b | a2 c | b4 a g fis | g1 \fermata |
}

verseOne = \lyricmode {
  Sing a song of glad -- ness,
  sing it loud and clear.
  Let the morn -- ing find us
  glad that we are here.
}

verseTwo = \lyricmode {
  Night has turned to morn -- ing,
  dark has turned to day.
  Ev -- ery road be -- fore us
  o -- pens on the way.
}

\score {
  <<
    \new ChordNames \harmony
    \new Staff { \new Voice = "tune" { \melody } }
    \new Lyrics \lyricsto "tune" \verseOne
    \new Lyrics \lyricsto "tune" \verseTwo
  >>
  \layout {
    % A photocopier never prints the stave fainter than the notes; a 2x
    % render of a hairline does, and then the page has no staves on it at
    % all. Thickening the line is what makes this fixture a photocopy
    % rather than an artefact of how it was made.
    \context { \Staff \override StaffSymbol.thickness = #2.2 }
  }
}
