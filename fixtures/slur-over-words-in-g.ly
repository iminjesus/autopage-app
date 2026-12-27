\version "2.24.0"

% A slur arching over a lyric extender.
%
% A pin is a rectangle of the page, kept back before the move and laid down
% again after it. A lyric rule is a dash half a space tall and its guard is
% a text line two and a half spaces tall, so the slur passing over it was
% inside the guard: rubbed out of the music that moved, and the old page
% stamped back over it. The slur came back in two pieces.

#(set-global-staff-size 22)

\header {
  title = "Slur Over Words"
  subtitle = "AutoPage test fixture — a long slur with a lyric rule under it"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  print-page-number = ##f
}

melody = \relative c'' {
  \clef treble \key g \major \time 4/4
  % Under the notes, where the words are: that is the collision.
  \slurDown
  b4( a g a | b2 d4 c | b a g fis | g1) |
}

words = \lyricmode {
  Sing __ __ __ __ __ __ __ __ __ __ __ __ __ __ __
}

\score {
  <<
    \new Staff { \new Voice = "tune" { \melody } }
    \new Lyrics \lyricsto "tune" \words
  >>
  \layout {
    % Far enough that the slur does not touch the words, close enough that
    % the guard round a lyric rule still reaches it. That is the case on a
    % real chart, and it is the one that breaks.
    \context {
      \Lyrics
      \override VerticalAxisGroup.nonstaff-relatedstaff-spacing.padding = #0.6
    }
  }
}
