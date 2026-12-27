\version "2.24.0"

% A page that is perfectly readable and measures like a photograph.
%
% How much of a page is neither ink nor paper is what tells a scan from an
% export — but it is a margin, not a wall. A dense chart with a watermark
% across it comes in above the line, and the page was then cleaned up as
% though it were a photograph: a one-bit copy of the whole thing painted
% over the canvas, with rings drawn on it. The grey box here is what a
% watermark does to that measurement, in one mark instead of a thousand.

#(set-global-staff-size 24)

\header {
  title = "Watermarked"
  subtitle = "AutoPage test fixture — grey enough to look scanned, with a tempo mark over the clef"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
  % The watermark: one grey mark, standing in for the thousand small ones a
  % dense chart puts on a page. It goes in the header so that it lands on
  % the same page as the music.
  oddHeaderMarkup = \markup \with-color #(x11-color 'grey65)
    \filled-box #'(0 . 60) #'(0 . 10) #0
}

melody = \relative c'' {
  \clef treble \key g \major \time 4/4
  % And a metronome mark dragged back over the clef, where Finale puts it.
  % The key signature used to be read off whatever mark came first after the
  % clef, and on a page like this that is the crotchet of "= 80" — so a
  % chart in three flats was read as one sharp.
  \once \override Score.MetronomeMark.X-offset = #-9
  \tempo 4 = 80
  b4 a g a | b2 d | c4 b a g | g1 |
  e'4 d c b | a2 c | b4 a g fis | g1 |
}

\score { \new Staff \melody \layout { } }
