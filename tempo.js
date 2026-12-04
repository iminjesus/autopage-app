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
let playing = false;
let taps = [];
let onChange = () => {};

/** Told when the tempo or the transport changes, so the panel can follow. */
export function onTempo(fn) {
  onChange = fn;
}

export const tempo = () => bpm;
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

function click(at) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.value = 1000;
  // Ramped, not switched: a gain that jumps to full leaves a click of its own
  // on top of the click, which on a tablet speaker is a thud.
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.4, at + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  osc.connect(g);
  g.connect(out);
  osc.start(at);
  osc.stop(at + 0.06);
}

function pump() {
  while (nextAt < ctx.currentTime + SCHEDULE_AHEAD) {
    click(nextAt);
    nextAt += 60 / bpm;
  }
}

export function setTempo(n) {
  const next = Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, n || 0)));
  if (next === bpm) return bpm;
  bpm = next;
  onChange();
  return bpm;
}

export function start() {
  if (playing) return;
  audio();
  playing = true;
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
