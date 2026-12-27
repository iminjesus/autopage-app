\version "2.24.0"

% Accidentals in the music, in a flat key, for a move up a semitone.
%
% E flat up a semitone is E, which is the same letter: no note moves. What
% changes is the signature and the signs beside the notes, and the
% arithmetic that is right by the numbers is not always right on the page.
%
%   d flat  sounds d flat, up a semitone sounds d — a natural, where it is.
%   a natural  sounds a, up a semitone sounds a sharp — a sharp, where it is.
%   b natural  sounds b, up a semitone sounds c — the numbers say b sharp.
%   e natural  sounds e, up a semitone sounds f — the numbers say e sharp.
%
% The last two are the ones a player would not want to read.

#(set-global-staff-size 22)

\header {
  title = "Accidentals in E Flat"
  subtitle = "AutoPage test fixture — naturals and a flat, for a semitone up"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
}

\score {
  \new Staff {
    \clef treble \key ees \major \time 4/4
    ees'4 f' g' aes' | bes' c'' d'' ees'' | d'' c'' bes' aes' | g' f' ees' d' |
    ees'4 des'' c'' bes' | aes' g' f' ees' | f' g' aes' bes' | c'' bes' aes' g' |
    a'!4 bes' c'' bes' | aes' g' f' ees' | f' g' aes' g' | f' ees' d' c' |
    b'!4 c'' d'' ees'' | f'' ees'' d'' c'' | bes' aes' g' f' | ees' f' g' aes' |
    e'!4 f' g' aes' | bes' aes' g' f' | ees' f' g' aes' | bes' c'' d'' ees'' |
    d''4 c'' bes' aes' | g' f' ees' d' | c' d' ees' f' | g' aes' bes' c'' |
    bes'4 aes' g' f' | ees' d' c' bes | aes bes c' d' | ees'1 |
  }
  \layout { }
}
