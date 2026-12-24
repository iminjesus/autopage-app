/**
 * The practice loop.
 *
 * Two chores, both of which a musician currently does by hand, and both of
 * which break the practice while they are being done.
 *
 * The first is counting. Bars 33–40 will not come right until they have been
 * played twenty times, and keeping the count is attention that was supposed
 * to be on the passage.
 *
 * The second is worse: the tempo ramp. Slowly until it is clean, then a
 * little faster, then a little faster again — which means stopping after
 * every few goes to change a number. That stop is the moment the hands
 * forget what they had just started to learn, and it happens every forty
 * seconds for an hour.
 *
 * So: a plan is set once — how many bars, from what tempo to what tempo, how
 * big a step, how many goes per step — and then nothing needs touching until
 * it is finished.
 *
 * There is no audio in here and no DOM. This module counts beats that the
 * metronome tells it about and decides what the tempo should be; the click
 * belongs to tempo.js, the panel and the saving belong to app.js. That is so
 * the arithmetic can be tested without a browser, and so a mistake in here
 * cannot reach the score, the camera or the page turning.
 */

export const MIN_BARS = 1;
export const MAX_BARS = 32;
export const MIN_REPS = 1;
export const MAX_REPS = 20;
export const MIN_STEP = 1;
export const MAX_STEP = 20;

/**
 * Four bars, 60 to 100, four goes at each tempo, up four at a time.
 *
 * Chosen to be a real practice plan rather than round numbers: four bars is
 * about as much as a hand learns at once, four goes is enough to know whether
 * a tempo is clean, and ten steps of four gets from "slowly" to "nearly up to
 * speed" in about fifteen minutes — which is a practice session, not a
 * demonstration of a feature.
 */
/** Long enough for "chorus, second time" and short enough to read at a glance. */
export const MAX_NAME = 40;

export const DEFAULTS = {
  /**
   * Which passage this is.
   *
   * Without it a session says "four bars" and not *which* four bars, and two
   * passages of the same piece are indistinguishable in the record. That is
   * not only a gap: it made the panel lie. Loop an easy run at 140 and then
   * start the hard passage at 60, and "Best so far: 140 BPM" was still on
   * screen — a number with nothing to do with the thing being practised.
   *
   * The name is also the selector. Type one that has been used before and
   * its history comes back; there is no list to manage.
   */
  name: "",
  bars: 4,
  fromBpm: 60,
  toBpm: 100,
  step: 4,
  repsPerStep: 4,
  /** How many times the whole climb, `fromBpm` to `toBpm`, is played. */
  repeats: 1,
};

const clamp = (n, lo, hi) => Math.round(Math.min(hi, Math.max(lo, n || 0)));

let plan = { ...DEFAULTS };
let running = false;
/** Beats counted since this go began. */
let beats = 0;
/** Goes completed at the current tempo, and in the session as a whole. */
let repsAtTempo = 0;
let reps = 0;
/** Whole climbs completed. */
let rounds = 0;
let bpm = DEFAULTS.fromBpm;
/** The highest tempo this session actually played at, which is the result. */
let reached = 0;
let startedAt = 0;
let finished = false;
let onChange = () => {};
let onRep = () => {};

export const current = () => ({ ...plan });
export const beatsPerRep = (beatsPerBar) => plan.bars * Math.max(1, beatsPerBar);

export const status = () => ({
  running,
  finished,
  reps,
  repsAtTempo,
  rounds,
  beats,
  bpm,
  reached,
  // What is left to do, which is the only number anybody looks at twice.
  stepsLeft: Math.max(0, Math.ceil((plan.toBpm - bpm) / Math.max(1, plan.step))),
});

/** Told when anything a panel would show has changed. */
export function watch(fn) {
  onChange = fn ?? (() => {});
}

/**
 * Told at the end of each go, so the view can be put back.
 *
 * A passage that crosses a page break leaves the player on the wrong page
 * after every repeat, and turning back by hand is the chore this is supposed
 * to be removing. app.js knows about pages; this does not.
 */
export function watchReps(fn) {
  onRep = fn ?? (() => {});
}

/**
 * A plan is set, not computed, so the numbers are whatever was asked for —
 * clamped, and with the one relationship that has to hold enforced: a ramp
 * that goes downwards is not a ramp, so `toBpm` is never below `fromBpm`.
 */
export function setPlan(patch) {
  const next = { ...plan, ...patch };
  plan = {
    // Trimmed, because " bridge" and "bridge" are the same passage and
    // nobody would ever find the one with the space.
    name: String(next.name ?? "").trim().slice(0, MAX_NAME),
    bars: clamp(next.bars, MIN_BARS, MAX_BARS),
    fromBpm: clamp(next.fromBpm, 30, 240),
    toBpm: clamp(next.toBpm, 30, 240),
    step: clamp(next.step, MIN_STEP, MAX_STEP),
    repsPerStep: clamp(next.repsPerStep, MIN_REPS, MAX_REPS),
    repeats: clamp(next.repeats, MIN_REPS, MAX_REPS),
  };
  if (plan.toBpm < plan.fromBpm) {
    // Whichever one was just moved is the one that meant it: moving `from`
    // above `to` pushes `to` up, and moving `to` below `from` pulls `from`
    // down. Refusing the edit instead would make the two fields feel stuck.
    if ("fromBpm" in patch) plan.toBpm = plan.fromBpm;
    else plan.fromBpm = plan.toBpm;
  }
  if (!running) bpm = plan.fromBpm;
  onChange();
  return current();
}

/**
 * Begin. The tempo is the plan's starting tempo, not whatever the click was
 * left on — a ramp that starts wherever the last song finished is not the
 * plan anybody set.
 */
export function begin() {
  running = true;
  finished = false;
  beats = 0;
  reps = 0;
  rounds = 0;
  repsAtTempo = 0;
  bpm = plan.fromBpm;
  reached = plan.fromBpm;
  startedAt = Date.now();
  onChange();
  return bpm;
}

/**
 * Stop, and hand back what was done — or null if there is nothing worth
 * writing down.
 *
 * A session is the thing this feature exists to accumulate: which passage,
 * how many goes, and what tempo it got to. One line per session, and a year
 * of them is a record of getting better at something, which is worth more
 * than any of the arithmetic above.
 */
export function end() {
  // Keyed on there being a session at all, not on it still running. A plan
  // that reached its target tempo clears `running` from inside beat() — so
  // asking "is it running" threw away the one session most worth keeping,
  // the completed one. Caught by the first test written against this file.
  const had = startedAt > 0 && reps > 0;
  running = false;
  const session = had
    ? {
        at: startedAt,
        ms: Date.now() - startedAt,
        name: plan.name,
        bars: plan.bars,
        reps,
        fromBpm: plan.fromBpm,
        reached,
        finished,
      }
    : null;
  startedAt = 0;
  onChange();
  return session;
}

/**
 * One beat of the click, scheduled.
 *
 * Returns the tempo the metronome should now be using, so the caller does not
 * have to ask twice. Counting at schedule time rather than at hearing time
 * puts the step a fraction of a second early, which is the right direction:
 * the new tempo is in force for the first beat of the new go rather than the
 * second.
 *
 * @param beatsPerBar  Asked for each time instead of stored, because it
 *                     belongs to the song and the panel can change it.
 */
export function beat(beatsPerBar) {
  if (!running) return bpm;
  beats += 1;
  if (beats < beatsPerRep(beatsPerBar)) return bpm;

  // A go is done.
  beats = 0;
  reps += 1;
  repsAtTempo += 1;
  reached = Math.max(reached, bpm);
  onRep(reps);

  if (repsAtTempo >= plan.repsPerStep) {
    repsAtTempo = 0;
    if (bpm >= plan.toBpm) rounds += 1;
    if (bpm >= plan.toBpm && rounds < plan.repeats) {
      // Round again, from the bottom.
      bpm = plan.fromBpm;
    } else if (bpm >= plan.toBpm) {
      // The plan is finished. Stopping is the honest end of it: a ramp that
      // silently carries on at the target tempo for ever is a thing nobody
      // asked for, and it would spoil the one number the session is for.
      finished = true;
      running = false;
    } else {
      bpm = Math.min(plan.toBpm, bpm + plan.step);
    }
  }
  onChange();
  return bpm;
}

/**
 * For tests and for a panel being rebuilt from stored settings.
 *
 * The stored plan goes through `setPlan` rather than straight into `plan`,
 * so it gets the same trimming and clamping as anything typed. Assigning it
 * directly meant a plan read back from storage skipped every rule the setter
 * enforces — a name with spaces round it came back with the spaces, and a
 * hand-edited `bars: 999` would have been taken at its word.
 */
export function reset(to = DEFAULTS) {
  plan = { ...DEFAULTS };
  running = false;
  finished = false;
  beats = 0;
  reps = 0;
  rounds = 0;
  repsAtTempo = 0;
  reached = 0;
  startedAt = 0;
  setPlan(to ?? DEFAULTS);
}
