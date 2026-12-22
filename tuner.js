/**
 * Is the note in tune.
 *
 * The click was ported from the metronome app "minus everything that is not
 * the click: no voice, no tuner, no speed trainer" — tempo.js says so at the
 * top. This is the tuner coming back, and for the same reason the click is
 * here at all: the thing being tuned is the thing on the screen, and a
 * separate app cannot know what that is. A guitarist at a stand with a capo
 * on, reading a chart transposed up a tone, wants to be told the note in the
 * spelling the chart in front of them uses.
 *
 * No model, no network, no new asset: twenty lines of arithmetic over the
 * microphone's own samples. It has to stay that cheap, because the camera is
 * already reading thirty frames a second on the same thread and that is the
 * work this app exists to do.
 */

/** Concert A. Not settable — one number nobody at a church stand changes. */
export const A4 = 440;

const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/**
 * The lowest and highest worth looking for.
 *
 * Below the bottom of a guitar (82Hz), and above the top of a violin's E
 * string with room over it. Narrow is cheaper, and the floor is a real
 * defence against reading a note an octave down — but the ceiling is the
 * opposite, and that is worth being clear about.
 *
 * A tone repeats at its own period and at every multiple of it. If the
 * ceiling is low enough that the true period falls *below* the shortest lag
 * being looked at, the first repetition still in range is the double one,
 * and the reading comes back an octave down. At a ceiling of 1300 a 2kHz
 * whistle read 1000Hz: confidently, and wrong. The fix is a ceiling high
 * enough that what people actually play has its own period inside the range.
 */
export const MIN_HZ = 70;
export const MAX_HZ = 2100;

/** Quieter than this is a room, not a note. */
export const QUIET = 0.012;

/** How clear the repetition has to be before it is called a pitch. */
export const CLEAR = 0.9;

export function rms(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/**
 * The pitch in a window of samples, by normalised square difference.
 *
 * Plain autocorrelation picks the loudest repetition, and on a string the
 * loudest repetition is often twice or half the note — the octave error that
 * makes a tuner useless. Normalising by the energy in the same window, and
 * then taking the *first* peak that is nearly as good as the best rather
 * than the best one, is McLeod's answer to that: the first strong repetition
 * is the period, and the ones after it are its multiples.
 *
 * Returns null rather than a guess. A tuner that always shows a note shows a
 * note when nobody is playing, and then it is furniture.
 */
export function pitchFrom(samples, sampleRate, { minHz = MIN_HZ, maxHz = MAX_HZ,
  quiet = QUIET, clear = CLEAR } = {}) {
  if (!samples?.length || !sampleRate) return null;
  if (rms(samples) < quiet) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(samples.length - 2, Math.ceil(sampleRate / minHz));
  if (maxLag <= minLag) return null;

  // n[lag] in [-1, 1]: 1 is a window that repeats itself exactly at that lag.
  const n = new Float32Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let diff = 0;
    let energy = 0;
    const end = samples.length - lag;
    for (let i = 0; i < end; i++) {
      const a = samples[i];
      const b = samples[i + lag];
      diff += (a - b) * (a - b);
      energy += a * a + b * b;
    }
    n[lag] = energy > 0 ? 1 - diff / energy : 0;
  }

  // The best, then the first peak that comes close to it. "Close" is what
  // keeps a note whose second harmonic is louder than its fundamental from
  // being read an octave up.
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) if (n[lag] > best) best = n[lag];
  if (best < clear) return null;

  const good = best * 0.93;
  let at = 0;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (n[lag] > good && n[lag] >= n[lag - 1] && n[lag] >= n[lag + 1]) {
      at = lag;
      break;
    }
  }
  if (!at) return null;

  // Between the samples, by the parabola through the peak and its
  // neighbours. Without this the reading steps in lumps — at 440Hz a whole
  // sample of lag is about 8 cents, which is the error being looked for.
  const y0 = n[at - 1];
  const y1 = n[at];
  const y2 = n[at + 1];
  const denom = 2 * (2 * y1 - y0 - y2);
  const shift = denom === 0 ? 0 : (y2 - y0) / denom;
  const lag = at + (Math.abs(shift) < 1 ? shift : 0);

  const hz = sampleRate / lag;
  if (hz < minHz || hz > maxHz) return null;
  return { hz, clarity: y1 };
}

/** What to call that frequency, and how far off it is. */
export function noteFrom(hz, { flats = false, a4 = A4 } = {}) {
  if (!(hz > 0)) return null;
  const exact = 69 + 12 * Math.log2(hz / a4);
  const midi = Math.round(exact);
  const cents = Math.round((exact - midi) * 100);
  const names = flats ? FLAT : SHARP;
  return {
    midi,
    name: names[((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
    cents,
    hz,
  };
}

/** In tune enough to stop turning the peg. */
export const IN_TUNE_CENTS = 5;
