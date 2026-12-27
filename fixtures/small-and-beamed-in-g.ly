\version "2.24.0"

% The two things a small, densely set chart does that a roomy one does not.
%
%  - Its stave lines are a full point thick where its noteheads are eight
%    pixels tall, so a rubbing cut "a row or two wider than the line" takes
%    most of a notehead with it, and a beam lying along a line comes back
%    in pieces.
%
%  - Its beamed groups hang low notes under a high beam, so a stem runs the
%    whole height of the stave — which is the whole of what a bar line looks
%    like from the pixels.

#(set-global-staff-size 19)

\header {
  title = "Small and Beamed"
  subtitle = "AutoPage test fixture — thick lines, low notes, high beams"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
}

melody = \relative c' {
  \clef treble \key g \major \time 4/4
  % Low notes under one beam: six stems the height of the stave.
  g8[ a b c b a] g4 |
  % And a beam lying along the middle line.
  b8[ b b b] b4 b |
  d8[ e fis g a b] d4 |
  g,8[ b d b] g4 g |
}

\score {
  \new Staff \melody
  \layout {
    % A point of stave line against an eight-pixel notehead, which is what a
    % chart engraved at this size really does.
    \context { \Staff \override StaffSymbol.thickness = #2.4 }
  }
}
