\version "2.24.0"
#(set-global-staff-size 23)

\header {
  title = "Nocturne in E-flat"
  subtitle = "Volti demonstration score — not a work of Chopin's"
  composer = "in the manner of a romantic nocturne, 12/8"
  tagline = ##f
}

\paper {
  #(set-paper-size "a4")
  systems-per-page = #2
  print-page-number = ##t

}

right = \relative c'' {
  \clef treble \key ees \major \time 12/8 \tempo "Andante" 4. = 44
  \partial 8 bes8 |
  g'4.~ g8 f ees  bes4.~ bes8 c des |
  c4.~ c8 bes aes  g4.~ g8 aes bes |
  \grace { aes16 bes } c4.~ c8 bes aes  ees'4.~ ees8 d c |
  bes4.~ bes8 \times 2/3 { c16 bes aes } g4.~ g8 f ees |

  d4.~ d8 ees f  g4.~ g8 \grace { aes16 } bes aes |
  g4. ees'4.~ ees8 des c  bes4. |
  aes4.~ aes8 g f  ees4.~ ees8 \times 2/3 { f16 g aes } |
  g2.~ g4.~ g8 r bes, |

  g'4.~ g8 f ees  bes4.~ bes8 c des |
  c4.~ c8 bes aes  \grace { g16 aes } bes4.~ bes8 c d |
  ees4.~ ees8 f ges  f4.~ f8 ees des |
  c4.~ c8 \times 2/3 { des16 c bes } aes4.~ aes8 bes c |

  des4.~ des8 c bes  aes4.~ aes8 g f |
  \times 2/3 { ees16 f g } aes4.~ aes8 bes c  des4.~ des8 c bes |
  c4.~ c8 bes aes  g4.~ g8 aes bes |
  aes2.~ aes4.~ aes8 r bes, |

  g'4.~ g8 f ees  bes4.~ bes8 c des |
  \grace { c16 des } ees4.~ ees8 f g  aes4.~ aes8 g f |
  g4.~ g8 \times 2/3 { aes16 g f } ees4.~ ees8 f g |
  f4.~ f8 ees d  ees2. |

  c'4.~ c8 bes aes  g4.~ g8 f ees |
  \times 2/3 { d16 ees f } g4.~ g8 aes bes  c4.~ c8 bes aes |
  bes4.~ bes8 aes g  f4.~ f8 g aes |
  g2.~ g4.~ g8 r r |

  ees'4.~ ees8 d c  bes4.~ bes8 aes g |
  \grace { f16 g } aes4.~ aes8 bes c  bes4.~ bes8 aes g |
  f4.~ f8 g aes  g4.~ g8 f ees |
  <ees g bes ees>2.~ q4.~ q8 r r \bar "|."
}

left = {
  \clef bass \key ees \major \time 12/8
  \partial 8 r8 |
  ees,8 bes, g bes, g bes,  ees,8 bes, g bes, g bes, |
  ees,8 bes, g bes, g bes,  ees,8 bes, g bes, g bes, |
  aes,8 ees c' ees c' ees  aes,8 ees c' ees c' ees |
  bes,,8 f d' f d' f  ees,8 bes, g bes, g bes, |

  bes,,8 f d' f d' f  ees,8 bes, g bes, g bes, |
  c,8 g, ees g, ees g,  aes,8 ees c' ees c' ees |
  f,8 c aes c aes c  bes,,8 f d' f d' f |
  ees,8 bes, g bes, g bes,  ees,8 bes, g bes, g bes, |

  ees,8 bes, g bes, g bes,  ees,8 bes, g bes, g bes, |
  aes,8 ees c' ees c' ees  g,,8 d bes d bes d |
  c,8 g, ees g, ees g,  f,8 c aes c aes c |
  aes,8 ees c' ees c' ees  f,8 c aes c aes c |

  bes,,8 f d' f d' f  ees,8 bes, g bes, g bes, |
  aes,8 ees c' ees c' ees  bes,,8 f d' f d' f |
  ees,8 bes, g bes, g bes,  ees,8 bes, g bes, g bes, |
  aes,8 ees c' ees c' ees  bes,,8 f d' f d' f |

  ees,8 bes, g bes, g bes,  ees,8 bes, g bes, g bes, |
  aes,8 ees c' ees c' ees  f,8 c aes c aes c |
  c,8 g, ees g, ees g,  aes,8 ees c' ees c' ees |
  bes,,8 f d' f d' f  ees,8 bes, g bes, g bes, |

  aes,8 ees c' ees c' ees  ees,8 bes, g bes, g bes, |
  g,,8 d bes d bes d  aes,8 ees c' ees c' ees |
  bes,,8 f d' f d' f  bes,,8 f d' f d' f |
  ees,8 bes, g bes, g bes,  ees,8 bes, g bes, g bes, |

  aes,8 ees c' ees c' ees  g,,8 d bes d bes d |
  f,8 c aes c aes c  ees,8 bes, g bes, g bes, |
  bes,,8 f d' f d' f  bes,,8 f d' f d' f |
  <ees, ees>2.~ q4.~ q8 r r \bar "|."

}

\score {
  \new PianoStaff <<
    \new Staff = "up" \right
    \new Staff = "down" \left
  >>
  \layout { }
}
