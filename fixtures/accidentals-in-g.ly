\version "2.24.0"

% Accidentals in the music, in a sharp key, for a move down a semitone.
%
% G down a semitone is G flat, which is the same letter: no note moves of
% itself. Every flat in the music becomes a natural a step lower, because
% the letter the move gives it would need a flat the page has no sign for:
%
%   f natural  sounds f, down a semitone sounds e — the numbers say f flat.
%   b flat     sounds b flat, down a semitone sounds a — f flat's cousin.
%   e flat     sounds e flat, down a semitone sounds d.
%   c sharp    sounds c sharp, down a semitone sounds c — and that one
%              stays where it is, because C natural needs no help.
%
% The a flat above the stave is there for its ledger line: it sits on one,
% and the g natural it becomes does not, so the line has to go.

#(set-global-staff-size 22)

\header {
  title = "Accidentals in G"
  subtitle = "AutoPage test fixture — flats and a sharp, for a semitone down"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
}

\score {
  \new Staff {
    \clef treble \key g \major \time 4/4
    g'4 a' b' c'' | d'' e'' fis'' g'' | fis'' e'' d'' c'' | b' a' g' fis' |
    g'4 f'! e' d' | g' a' b' c'' | d'' c'' b' a' | g' a' b' c'' |
    d''4 bes' a' g' | fis' g' a' b' | c'' b' a' g' | a' b' c'' d'' |
    ees''4 d'' c'' b' | a' g' fis' e' | d' e' fis' g' | a' b' c'' d'' |
    cis''4 d'' e'' fis'' | g'' fis'' e'' d'' | c'' b' a' g' | fis' g' a' b' |
    aes''4 g'' fis'' e'' | d'' c'' b' a' | g' a' b' c'' | d'' e'' fis'' g'' |
    fis''4 e'' d'' c'' | b' a' g' fis' | e' fis' g' a' | g'1 |
  }
  \layout { }
}
