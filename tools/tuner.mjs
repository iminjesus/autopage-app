// Is the note in tune, in plain arithmetic.
//
// No browser: this is the half of the tuner that is sums over samples, and
// sums over samples can be checked against tones whose pitch is known to the
// cent. What a microphone hands over is the browser's problem and is tested
// in tuner-live.
import { pitchFrom, noteFrom, rms, MIN_HZ, MAX_HZ } from "../tuner.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const SR = 48000;
const N = 2048;

/**
 * A note, not a sine.
 *
 * A sine is the one signal every pitch detector gets right, so a test built
 * on sines proves nothing about a string. The harmonics are what make it
 * hard — and the third case below, where the fundamental is the quietest
 * part of its own note, is the octave error this whole method exists to
 * avoid.
 */
const tone = (hz, harm = [1, 0.5, 0.25], noise = 0) => {
  const s = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let v = 0;
    harm.forEach((a, k) => { v += a * Math.sin(2 * Math.PI * hz * (k + 1) * i / SR); });
    s[i] = v * 0.3 + (noise ? (Math.random() * 2 - 1) * noise : 0);
  }
  return s;
};
const centsBetween = (a, b) => 1200 * Math.log2(a / b);

// --- The open strings of the instruments this is for ----------------------
const strings = [
  ["E2", 82.41], ["A2", 110.00], ["D3", 146.83], ["G3", 196.00],
  ["B3", 246.94], ["E4", 329.63], ["A4", 440.00], ["E5", 659.25],
];
for (const [name, hz] of strings) {
  const got = pitchFrom(tone(hz), SR);
  const off = got ? Math.abs(centsBetween(got.hz, hz)) : Infinity;
  check(off < 1, `${name} at ${hz}Hz is read within a cent: ${off.toFixed(2)}`);
  check(noteFrom(got.hz).name + noteFrom(got.hz).octave === name,
    `and named ${name}: ${got ? noteFrom(got.hz).name + noteFrom(got.hz).octave : "nothing"}`);
}

// --- Out of tune, by a knowable amount ------------------------------------
//
// The whole job. A tuner that says "A" for anything near an A is a tuner
// that cannot be used to tune.
for (const cents of [-40, -12, -5, 5, 12, 40]) {
  const hz = 440 * Math.pow(2, cents / 1200);
  const note = noteFrom(pitchFrom(tone(hz), SR).hz);
  check(note.name === "A" && Math.abs(note.cents - cents) <= 1,
    `${cents > 0 ? "+" : ""}${cents} cents off A reads ${note.name} ${note.cents >= 0 ? "+" : ""}${note.cents}`);
}

// --- The octave trap ------------------------------------------------------
//
// A plucked string often has a second harmonic louder than its fundamental.
// Plain autocorrelation picks the loudest repetition and answers an octave
// up, which is the classic way for a tuner to be confidently wrong.
{
  const got = pitchFrom(tone(196, [0.15, 1, 0.7, 0.4]), SR);
  check(got && Math.abs(centsBetween(got.hz, 196)) < 5,
    `a G3 whose fundamental is the quietest part of it still reads G3: ${got ? got.hz.toFixed(1) : "null"}Hz`);
}
{
  // And the other way: a flute-ish tone that really is almost a sine.
  const got = pitchFrom(tone(587.33, [1, 0.05]), SR);
  check(got && Math.abs(centsBetween(got.hz, 587.33)) < 2,
    `a nearly pure D5 is not read an octave down: ${got ? got.hz.toFixed(1) : "null"}Hz`);
}

// --- When there is no note ------------------------------------------------
check(pitchFrom(new Float32Array(N), SR) === null, "silence is not a note");
check(pitchFrom(tone(440, [1], 0), SR, { quiet: 1 }) === null,
  "and nor is anything under the loudness gate");
{
  const hiss = new Float32Array(N);
  for (let i = 0; i < N; i++) hiss[i] = (Math.random() * 2 - 1) * 0.2;
  check(pitchFrom(hiss, SR) === null, "a room full of hiss is not a note either");
}
check(pitchFrom(tone(50), SR) === null, `below ${MIN_HZ}Hz is out of range and says so`);
// The top of the range is real, not nominal. A ceiling that stops below what
// somebody plays does not reject the note — it reads it an octave down,
// because the doubled period is the first repetition still being looked at.
// At a ceiling of 1300Hz a 2kHz tone came back as 1000Hz, which is a wrong
// answer rather than no answer.
{
  const got = pitchFrom(tone(1760, [1, 0.4]), SR);
  check(got && Math.abs(centsBetween(got.hz, 1760)) < 3,
    `an A6 at the top of the range reads A6, not A5: ${got ? got.hz.toFixed(0) : "null"}Hz`);
}
check(pitchFrom(null, SR) === null && pitchFrom(new Float32Array(N), 0) === null,
  "nothing handed in gives nothing back");

// --- Noise on top of a real note ------------------------------------------
{
  const got = pitchFrom(tone(329.63, [1, 0.6, 0.3], 0.05), SR);
  check(got && Math.abs(centsBetween(got.hz, 329.63)) < 5,
    `an E4 in a noisy room is still an E4: ${got ? got.hz.toFixed(1) : "null"}Hz`);
}

// --- Named the way the chart in front of you spells it --------------------
//
// A guitarist reading a chart in Eb wants Bb, not A#. The app knows which,
// because it worked the key out from the chords.
check(noteFrom(466.16, { flats: true }).name === "Bb",
  `a flat chart says Bb: ${noteFrom(466.16, { flats: true }).name}`);
check(noteFrom(466.16, { flats: false }).name === "A#",
  `a sharp chart says A#: ${noteFrom(466.16, { flats: false }).name}`);

// --- The loudness measure itself ------------------------------------------
check(rms(new Float32Array(N)) === 0, "silence measures zero");
check(Math.abs(rms(tone(440, [1])) - 0.3 / Math.SQRT2) < 0.01,
  `and a 0.3 sine measures its own amplitude over root two: ${rms(tone(440, [1])).toFixed(3)}`);

// --- What it costs --------------------------------------------------------
//
// The camera is reading thirty frames a second on the same thread and that
// is the work this app exists to do. Measured, not assumed — the last thing
// added beside it halved the face loop.
{
  const s = tone(196);
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) pitchFrom(s, SR);
  const each = (performance.now() - t0) / 100;
  console.log(`      one reading: ${each.toFixed(2)}ms`);
  check(each < 8, `a reading costs under 8ms: ${each.toFixed(2)}ms`);
}

console.log(bad ? `${bad} FAILED` : "the tuner knows the note and how far off it is");
process.exit(bad ? 1 : 0);
