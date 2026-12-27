\version "2.24.0"

% A viola with a piano under it: the shape of the scan that sent us looking.
% What this fixture is for is the clef on the top stave. A C clef covers
% every part of the stave a bass clef covers, so a reader that knows only
% two clefs calls it a bass clef and moves the viola part by a sixth.

#(set-global-staff-size 24)

\header {
  title = "Air for Viola"
  subtitle = "AutoPage test fixture — three staves to a system, the top one in alto clef"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  systems-per-page = #4
  print-page-number = ##f
}

viola = \relative c' {
  \clef alto
  \key g \major
  \time 4/4
  d4 g a b | c b a2 | g4 a b c | d2 g,4 r |
  b4 c d e | d c b2 | a4 b c a | g1 |
}

right = \relative c'' {
  \clef treble
  \key g \major
  \time 4/4
  <g b>2 <a c> | <b d>2 <g b> | <b d>4 <c e> <d fis> <e g> | <d fis>2 <b d> |
  <g d'>2 <a e'> | <b d>2 <g d'> | <c e>4 <d fis> <e g> <c e> | <b d>1 |
}

left = \relative c {
  \clef bass
  \key g \major
  \time 4/4
  g2 a | b g | g4 a b c | d2 g, |
  g2 c | b g | a4 b c a | g1 |
}

\score {
  <<
    \new Staff \viola
    \new PianoStaff << \new Staff \right \new Staff \left >>
  >>
  \layout { }
}
