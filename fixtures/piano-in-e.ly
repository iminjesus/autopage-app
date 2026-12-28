\version "2.24.0"

% A piano part in E, with no chord symbols anywhere on it.
%
% E and B are the two keys a thumb steps a semitone out of, because a tone up
% from either lands on six sharps. With no chord symbols to read, the key had
% to be guessed as C and the thumb stepped a tone whatever the page said —
% so this fixture is the one that tells the stave's key signature from the
% guess.

#(set-global-staff-size 20)

\header {
  title = "Piano in E"
  subtitle = "AutoPage test fixture — four sharps, no chord symbols"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
}

\score {
  \new PianoStaff <<
    \new Staff { \clef treble \key e \major \time 4/4
      e'4 fis' gis' a' | b' cis'' dis'' e'' | dis'' cis'' b' a' | gis' fis' e' b |
      e'4 gis' b' e'' | dis'' b' gis' e' | fis' a' cis'' fis'' | e'' b' gis' e' |
      a'4 b' cis'' dis'' | e'' dis'' cis'' b' | a' gis' fis' e' | fis' gis' a' b' |
      cis''4 b' a' gis' | fis' e' dis' e' | fis' gis' a' b' | cis'' dis'' e'' fis'' |
      gis''4 fis'' e'' dis'' | cis'' b' a' gis' | fis' gis' a' b' | e''1 |
    }
    \new Staff { \clef bass \key e \major \time 4/4
      e2 b, | e b, | e b, | e e, |
      e2 b, | gis, b, | b,, fis, | e, b, |
      a,2 e, | e b, | a, e, | b,, fis, |
      a,2 gis, | b, e, | a, b, | e, b, |
      e2 b, | a, e, | b,, fis, | e,1 |
    }
  >>
  \layout { }
}
