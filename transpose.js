/**
 * Moving chord symbols to another key.
 *
 * Only the symbols. The notes on the staff stay exactly where they are, which
 * is honest about what this does: a singer asking for it a tone down wants the
 * chords the band reads, and on a lead sheet that is what the band is reading.
 * Anything that claimed to redraw the notation would be claiming far more.
 */

const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * The twelve keys, as a worship chart names them:
 *
 *   C  Db  D  Eb  E  F  Gb  G  Ab  A  Bb  B
 *
 * Five of them are written with sharps and the other seven with flats, which
 * is not a preference but the key signature: there is no key of D# or F#, and
 * a chart in Eb that comes back saying D# is one nobody wants to read at
 * speed. It settles the chords inside the chart too — D major takes F#m, F
 * major takes Bb, and getting that backwards is the thing a musician notices
 * first.
 */
const SHARP_KEYS = new Set([7, 2, 9, 4, 11]); // G D A E B

/**
 * A whole chord symbol and nothing else: no stray capital from the lyrics.
 *
 * The tail is deliberately a short list rather than "anything goes". This is
 * run over every text run on the page, so a loose pattern turns lyrics into
 * chords — "Bear", "Fine", "Add" are all a letter and some letters.
 *
 * `M` is a major seventh — "AbM9" on a Korean ballad chart — and without it
 * the quality was not part of the symbol at all: the root was covered and
 * rewritten while "M9" stayed where it was, in the old font, beside it.
 *
 * `no3` and `no5` are here because a modern worship chart is full of them —
 * "Gno3" on a Chris Tomlin lead sheet — and a chord that will not parse is
 * not merely uncounted: it is left behind, unmoved, when the rest of the
 * chart is transposed. One chord in the old key on an otherwise moved chart
 * is worse than not moving the chart at all.
 */
export const CHORD_RE =
  // Two quality words, not one: a minor-major seventh is written mM7, and
  // one alternation only parsed the m — so A flat minor-major seventh was
  // not a chord at all, and the symbol was left half rewritten on the page.
  /^([A-G])([#b♯♭]?)((?:maj|min|m|M|dim|aug|sus|add|°|ø|\+)?(?:maj|Maj|M|Δ)?\d*(?:sus[24]|add\d+)?(?:\s?no\s?[35])?(?:[#b♯♭]\d{1,2})?(?:\([^)]*\))?)(?:\/([A-G])([#b♯♭]?))?$/;

const semitone = (letter, accidental) => {
  const sharp = accidental === "#" || accidental === "♯";
  const flat = accidental === "b" || accidental === "♭";
  return (PITCH[letter] + (sharp ? 1 : 0) + (flat ? -1 : 0) + 12) % 12;
};

/** Pull a chord apart, or say it is not one. */
export function parseChord(text) {
  const m = CHORD_RE.exec(String(text ?? "").trim());
  if (!m) return null;
  const [, letter, accidental, quality, bassLetter, bassAccidental] = m;
  return {
    pitch: semitone(letter, accidental),
    quality: quality ?? "",
    bass: bassLetter ? semitone(bassLetter, bassAccidental) : null,
  };
}

const name = (pitch, flats) => (flats ? FLATS : SHARPS)[((pitch % 12) + 12) % 12];

/**
 * How the new key should be spelled.
 *
 * Taken from the first chord, because the first chord of a worship chart is
 * the key often enough to be worth more than asking. A minor first chord
 * points at its relative major, which is the key the accidentals belong to —
 * and is why C#m stays C#m rather than turning into Dbm.
 */
/** Whether a chord's quality makes it a minor one. */
const isMinor = (quality) =>
  /^(m|min|ø|°|dim)/.test(quality) && !/^maj/.test(quality);

/**
 * The pitch of the key *signature* a chart is written in.
 *
 * Not the tonic. A chart in E minor carries one sharp, which is G major's
 * signature — the relative major, three semitones up. Everything that reasons
 * about how hard a key is to read has to reason about this number rather than
 * about the tonic, because the signature is what is printed on the stave.
 *
 * Both callers had their own copy of the "+3 if minor" and one of them had
 * forgotten it, which is how a thumb on an E minor chart went to F minor —
 * four flats — while avoiding F sharp minor, which is three sharps.
 *
 * @returns 0–11, or null when there is no chord to read.
 */
export function signaturePitch(firstChord, semitones = 0) {
  const chord = parseChord(firstChord);
  if (!chord) return null;
  return (chord.pitch + semitones + (isMinor(chord.quality) ? 3 : 0) + 144) % 12;
}

export function spelling(firstChord, semitones) {
  const key = signaturePitch(firstChord, semitones);
  if (key === null) return false;
  return !SHARP_KEYS.has(key);
}

/** The same chord, that many semitones up. Returns null if it is not a chord. */
export function transposeChord(text, semitones, flats) {
  const chord = parseChord(text);
  if (!chord) return null;
  // A chart that has not moved must not be respelled. Opening one and finding
  // that Bb has quietly become A# before anybody asked for anything is a bug
  // whatever the theory says about the key.
  if (((semitones % 12) + 12) % 12 === 0) return String(text).trim();
  const root = name(chord.pitch + semitones, flats);
  const bass = chord.bass === null ? "" : `/${name(chord.bass + semitones, flats)}`;
  return `${root}${chord.quality}${bass}`;
}

/** What to call the key a chart has been moved to, for saying so on screen. */
export function keyName(firstChord, semitones) {
  const chord = parseChord(firstChord);
  if (!chord) return null;
  const flats = spelling(firstChord, semitones);
  const minor = /^(m|min)(?!aj)/.test(chord.quality);
  return `${name(chord.pitch + semitones, flats)}${minor ? "m" : ""}`;
}

/**
 * Which key a chart is in, from the chords printed on it.
 *
 * The first chord was being called the key. It is the key often enough that
 * the gamble looked fine for a year, and then a Joy to the World whose first
 * chord is C reported F — because the chord nearest the top of the *text
 * stream* is not the chord nearest the top of the *page*, and because even
 * the right first chord is only a guess. Songs open on IV and on vi all the
 * time.
 *
 * The honest signal is the key signature, and it cannot be read: it is drawn
 * as glyphs in a music font, and a music font in a PDF arrives in the text
 * layer as private-use codepoints with no ToUnicode map. The title scan hit
 * the same wall.
 *
 * But the chords carry the same information the key signature does — they are
 * what the accidentals are *for*. Joy to the World prints C F G Am7 Dm, which
 * is every chord of C major and is not F major, where the G would be a Gm.
 * So each of the twenty-four keys is scored on how much of the chart it
 * explains, and the best explanation wins.
 */

// Scale degrees of a major key, and the quality each one takes.
const MAJOR_KEY = [
  [0, "maj"], [2, "min"], [4, "min"], [5, "maj"], [7, "maj"], [9, "min"], [11, "dim"],
];
// A minor key, with both the natural seventh and the raised one a cadence
// uses: a chart in Am prints Em and E7 for the same bar on different pages.
const MINOR_KEY = [
  [0, "min"], [2, "dim"], [3, "maj"], [5, "min"], [7, "min"], [7, "maj"],
  [8, "maj"], [10, "maj"], [11, "dim"],
];

/**
 * Major, minor, diminished — or neither, which is not a failure.
 *
 * A sus chord and a bare fifth name no third, so they belong to a major key
 * and its relative minor equally and must not be made to vote for one.
 */
function chordColour(quality) {
  const q = String(quality ?? "");
  if (/^(dim|°|ø)/.test(q) || /^m\d*b5/.test(q) || /^m7b5/.test(q)) return "dim";
  if (/^(m|min)(?!aj)/.test(q)) return "min";
  if (/^(sus|5$)/.test(q) || q === "5") return null;
  return "maj";
}

/**
 * How well one key explains one chord.
 *
 * A chord the key owns outright is worth most. A chord whose root is in the
 * scale but whose quality is not — the borrowed major IV of a minor key, the
 * secondary dominant every second chorus has — is worth something, because a
 * key that gets the root right is still closer than one that does not. A
 * chord from outside the scale is worth nothing rather than counting against
 * it: real charts borrow, and a key should not be ruled out by one bar.
 */
function fit(chord, tonic, degrees) {
  const step = ((chord.pitch - tonic) % 12 + 12) % 12;
  const colour = chordColour(chord.quality);
  let best = 0;
  for (const [interval, wants] of degrees) {
    if (interval !== step) continue;
    if (colour === null || colour === wants) return 1;
    best = 0.4;
  }
  return best;
}

/**
 * The chord that names the key, as a chart would write it: "C", "Am".
 *
 * Takes the chord symbols in reading order and returns one of them in spirit
 * — the tonic — or null when there is nothing to go on.
 */
export function keyFromChords(texts) {
  const chords = [];
  for (const text of texts ?? []) {
    const chord = parseChord(text);
    if (chord) chords.push(chord);
  }
  if (!chords.length) return null;

  // What is printed most is what the song is built from, so a chord repeated
  // through four pages is not outvoted by a passing one.
  const weight = new Map();
  for (const chord of chords) {
    const key = `${chord.pitch}:${chordColour(chord.quality) ?? "none"}`;
    const at = weight.get(key) ?? { chord, n: 0 };
    at.n += 1;
    weight.set(key, at);
  }

  /**
   * A chart tends to start and end at home, and this is the only evidence
   * that can tell a key from its relative minor.
   *
   * It has to be credited to the *candidate* rather than to the chord, which
   * is what the first attempt got wrong: weighting the Am in "Am F C G Am"
   * made it heavier in C major and in A minor alike — both own that chord
   * outright — so the thing that was supposed to break the tie fed both sides
   * of it equally and the tie stood. Asking instead whether the chart begins
   * and ends on *this* key's own tonic is a question the two answer
   * differently.
   */
  const ends = [chords[0], chords[chords.length - 1]];
  const HOME = chords.length * 0.25;
  const home = (tonic, minor) =>
    ends.reduce((sum, chord) => {
      if (chord.pitch !== tonic) return sum;
      const colour = chordColour(chord.quality);
      if (colour === null) return sum + HOME * 0.5; // sus names no third
      return colour === (minor ? "min" : "maj") ? sum + HOME : sum;
    }, 0);

  /**
   * A minor key is only in the running when the chart starts on a minor
   * chord.
   *
   * The player's own rule: "첫코드가 마이너가 아닌이상 장조라고 보면돼". It
   * does the work that nothing else here can, because a major key and its
   * relative minor own the same seven chords and the *set* says nothing at
   * all — on "Holy Forever" the chords are C2 Em D G, which is G major and E
   * minor equally, and the chart opens on C2.
   *
   * The evidence left is where the chart begins, and a song in a minor key
   * nearly always begins on its own tonic. A chord with no third in it —
   * C2, Dsus4, Gno3 — is not minor, so it points at major too.
   *
   * Note what this does *not* do: a chart that opens on a minor chord still
   * gets both readings scored, because plenty of major songs open on vi. It
   * only takes minor out of the running when the opening says it is not.
   *
   * On its own it is not enough. "Holy Forever" opens on C2, so this rules
   * out E minor — and then page one alone answers C, because the chart
   * begins on its IV and the only other evidence, the last chord, is a page
   * break away. The key is read over the whole chart for that reason; the
   * two together give G.
   */
  const opensMinor = chordColour(chords[0].quality) === "min";

  let bestScore = -1;
  let best = null;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of opensMinor ? [false, true] : [false]) {
      const degrees = minor ? MINOR_KEY : MAJOR_KEY;
      let score = home(tonic, minor);
      for (const { chord, n } of weight.values()) score += fit(chord, tonic, degrees) * n;
      // A major key and its relative minor own the same seven chords, so this
      // is decided by where the chart sits rather than by the set: nothing
      // else can tell C from Am. Major is preferred on a true tie because
      // most charts are, and the tonic bias above is what usually breaks it.
      if (minor) score -= 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = { tonic, minor };
      }
    }
  }
  if (!best) return null;

  const flats = !SHARP_KEYS.has((best.tonic + (best.minor ? 3 : 0)) % 12);
  return `${name(best.tonic, flats)}${best.minor ? "m" : ""}`;
}

/**
 * The capo mark on a chord chart, and the fret it names.
 *
 * "Capo3 (G)", "Capo 3", "CAPO: 5" — the number is what matters and the rest
 * of the line is left exactly as it was printed, because the part in brackets
 * is the *shape* the guitarist fingers and shapes do not move.
 */
export const CAPO_RE = /\bcapo\s*:?\s*(\d{1,2})\b/i;

/** The frets a capo is actually used at. Above this nobody reaches. */
export const CAPO_MAX = 9;

/**
 * Where the capo goes when the chart moves.
 *
 * A chart that says "Capo3 (G)" is two charts at once: B♭ for whoever reads
 * the staff, and G shapes with a capo at the third fret for whoever is
 * holding a guitar. Both sound B♭, which is the whole point of writing it
 * that way.
 *
 * Move the chart up two and the staff reader is in C — but G shapes at the
 * third fret still sound B♭. So the two halves of the page disagree, silently,
 * and the band plays in two keys.
 *
 * The fix is the one a guitarist makes without thinking: the shapes stay and
 * the capo moves. Shape + fret = pitch, so a chart moved up two needs the
 * capo two frets higher.
 *
 * @returns the new fret, or null when the capo cannot follow — below the nut
 *          there is nowhere to go, and above the ninth nobody is going.
 */
export function capoAfter(fret, semitones) {
  const n = Number(fret) + Number(semitones);
  if (!Number.isInteger(n)) return null;
  return n >= 0 && n <= CAPO_MAX ? n : null;
}

/**
 * The capo line, rewritten — the number and nothing else.
 *
 * Everything around the digits is kept exactly: "Capo3 (G)" becomes
 * "Capo5 (G)", brackets, spacing and all. Rewriting the whole line would mean
 * deciding how it ought to be spelt, and it is already spelt the way its
 * engraver spelt it.
 *
 * @returns the new line, or null when there is no capo mark or it cannot
 *          follow the key.
 */
export function capoLine(text, semitones) {
  const m = CAPO_RE.exec(String(text ?? ""));
  if (!m) return null;
  if (!semitones) return null;
  const moved = capoAfter(m[1], semitones);
  if (moved === null) return null;
  const at = m.index + m[0].lastIndexOf(m[1]);
  return `${text.slice(0, at)}${moved}${text.slice(at + m[1].length)}`;
}
