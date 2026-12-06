/**
 * The click.
 *
 * Ported from the metronome app, minus everything that is not the click: no
 * voice, no tuner, no speed trainer, no time signature. What is here is what
 * a band needs at a stand — a tempo, a way to set it by feel, and a way to
 * start it — because the reason it is in a score reader at all is that the
 * tempo belongs to the song on the screen, and a separate app cannot know
 * which song that is.
 *
 * Timing is Chris Wilson's two clocks: a coarse timer wakes often and only
 * schedules clicks that fall inside a short window ahead, so every click
 * lands on the audio hardware's own clock rather than on a JS timer that
 * drifts whenever the page is busy — and this page is busy rasterizing PDF
 * pages.
 */

export const MIN_BPM = 30;
export const MAX_BPM = 240;
export const MIN_BEATS = 1;
export const MAX_BEATS = 8;

/** How often the timer wakes, and how far ahead of itself it schedules. */
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.1;
/** A tap more than this long after the last one starts a new count. */
const TAP_RESET_MS = 2000;
const TAP_KEEP = 5;

let ctx = null;
let out = null;
let timer = null;
let nextAt = 0;
let bpm = 120;
let beats = 4;
let beat = 0;
let playing = false;
let taps = [];
let onChange = () => {};
let onBeat = () => {};

/** Told when the tempo or the transport changes, so the panel can follow. */
export function onTempo(fn) {
  onChange = fn;
}

/**
 * Told about each beat as it is scheduled, for the practice loop to count.
 *
 * A separate slot from `onTempo` on purpose: that one is taken, by the panel,
 * and this module hands out single slots rather than keeping a list. Sharing
 * the one would have meant whichever registered second silently replaced the
 * other — the panel stopping following the tempo, or the loop never counting,
 * with nothing anywhere saying why.
 */
export function onEachBeat(fn) {
  onBeat = fn ?? (() => {});
}

export const tempo = () => bpm;
export const bar = () => beats;
export const ticking = () => playing;

/**
 * An AudioContext can only be created, or woken, inside a real tap. Every
 * caller here is one; nothing starts the clock on page load.
 */
function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function click(at, down) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  // The downbeat is higher and louder. Without one a click is a wall of
  // identical ticks and you have to count the bar yourself, which is the job
  // you turned the thing on to be rid of.
  osc.frequency.value = down ? 1500 : 1000;
  // Ramped, not switched: a gain that jumps to full leaves a click of its own
  // on top of the click, which on a tablet speaker is a thud.
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(down ? 0.6 : 0.4, at + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  osc.connect(g);
  g.connect(out);
  osc.start(at);
  osc.stop(at + 0.06);
}

function pump() {
  // `playing` is in the condition, not just checked before the loop: the
  // listener below is allowed to stop the click — the practice loop does
  // exactly that when its ramp reaches the target tempo — and without the
  // guard this would carry on scheduling clicks for a transport that has
  // already been switched off.
  while (playing && nextAt < ctx.currentTime + SCHEDULE_AHEAD) {
    const down = beat === 0;
    click(nextAt, down);
    nextAt += 60 / bpm;
    beat = (beat + 1) % beats;
    // After the click is scheduled and the clock has moved on, so a listener
    // that changes the tempo changes the *next* interval rather than the one
    // just scheduled. That is what somebody stepping a ramp up means by it.
    try {
      onBeat(down);
    } catch (err) {
      // A broken listener must not stop the click. Somebody is playing.
      console.warn("beat listener:", err?.message);
    }
  }
}

export function setTempo(n) {
  const next = Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, n || 0)));
  if (next === bpm) return bpm;
  bpm = next;
  onChange();
  return bpm;
}

/**
 * Beats to a bar, and where the accent falls.
 *
 * Changing it starts a new bar rather than carrying the old count: going from
 * four to three halfway through means the next click is a downbeat, which is
 * what anybody changing it is listening for.
 */
export function setBar(n) {
  const next = Math.round(Math.min(MAX_BEATS, Math.max(MIN_BEATS, n || 0)));
  if (next === beats) return beats;
  beats = next;
  beat = 0;
  onChange();
  return beats;
}

/**
 * Open the audio device while there is a tap to do it inside.
 *
 * A browser will only create or wake an AudioContext during a real gesture,
 * and a nod is not one. Opening the tempo menu is, so the device is opened
 * there and the click that a nod asks for a minute later has somewhere to go.
 */
export function wake() {
  try {
    audio();
  } catch {
    // No audio is not a reason to fail to open a menu.
  }
}

export function start() {
  if (playing) return;
  audio();
  playing = true;
  beat = 0;
  nextAt = ctx.currentTime + 0.05;
  timer = setInterval(pump, LOOKAHEAD_MS);
  onChange();
}

export function stop() {
  if (!playing) return;
  playing = false;
  clearInterval(timer);
  timer = null;
  onChange();
}

export function toggle() {
  playing ? stop() : start();
}

/**
 * Tempo by feel.
 *
 * The average of the last few gaps rather than the last one: a hand tapping
 * along to music is a few milliseconds out every time, and following the most
 * recent gap alone makes the number jump about while somebody is still
 * tapping.
 */
export function tap() {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1] > TAP_RESET_MS) taps = [];
  taps.push(now);
  if (taps.length > TAP_KEEP) taps.shift();

  // A tick back, so a tap is audible even with the click stopped.
  try {
    const c = audio();
    const at = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.frequency.value = 1200;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.3, at + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    osc.connect(g);
    g.connect(out);
    osc.start(at);
    osc.stop(at + 0.05);
  } catch {
    // No audio is not a reason to refuse to count.
  }

  if (taps.length < 2) return null;
  let total = 0;
  for (let i = 1; i < taps.length; i++) total += taps[i] - taps[i - 1];
  return setTempo(60000 / (total / (taps.length - 1)));
}
