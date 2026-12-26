\version "2.24.0"

% A lead sheet, which is a different animal from the two piano fixtures: one
% stave to a system, chord symbols over it, two verses of words under it,
% volta brackets, boxed section marks and a tempo mark whose note is set in
% the same music font as the music. Reported from a real one — a Hillsong
% chart that opened and then did nothing — where the piano scores worked.
#(set-global-staff-size 19)

\header {
  title = "Able"
  composer = "Volti test fixture"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
}

harmony = \chordmode {
  g1 | d | e2:m c | g1 |
  g1 | d | e2:m c | g1 |
  c1 | g | d2 e:m | c1 |
  g1 | d | c2 d | g1 |
}

melody = \relative c'' {
  \clef treble \key g \major \time 4/4 \tempo 4 = 79
  \mark \markup \box "INTRO"
  \repeat volta 2 {
    b4 a g a | b2 d | c4 b a g | g1 |
  }
  \alternative {
    { b4 a g a | b2 d | c4 b a g | g1 | }
    { d'4 c b a | g2 b | a4 g fis e | d1 | }
  }
  \mark \markup \box "VERSE"
  e'4 d c b | a2 c | b4 a g fis | g1 |
}

verseOne = \lyricmode {
  God is a -- ble, __ He will nev -- er fail.
  God is a -- ble, __ He will nev -- er fail.
  Great -- er than all we seek, __
  great -- er than all we ask. __
  He has done great things. __
}

verseTwo = \lyricmode {
  God is with us, __ God is on our side.
  God is with us, __ God is on our side.
  Far __ a -- bove all we know, __
  far __ a -- bove all we hope. __
  He has done great things. __
}

\score {
  <<
    \new ChordNames \harmony
    \new Staff = "lead" { \melody }
    \new Lyrics \lyricsto "lead" \verseOne
    \new Lyrics \lyricsto "lead" \verseTwo
  >>
  \layout { }
}
