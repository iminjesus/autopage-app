# Sixty seconds

## The idea

**The music never stops.**

That is the product, and it is also the soundtrack. One piece, played
through, one take. No voice-over — a narrator talking over a pianist is the
advertisement admitting the music is not interesting, which for a music app
is a strange thing to admit.

The hook is the break. Everybody who reads from paper knows the half-second
where a hand leaves the keys and the music sags. Show that, then show it not
happening. Nothing needs explaining after that.

## The shots

Timings are what the edit should hit, not what the shoot needs. Shoot long.

| | | |
|---|---|---|
| **0:00–0:07** | Close on hands, playing. The music is the only sound. The eyes flick up: three bars left on the page. | nothing on screen |
| **0:07–0:12** | A hand leaves the keys, grabs the corner, turns. **The music sags** — a missed beat, a wrong note, whatever really happens. Let it be ugly. Cut hard to black on the stumble. | nothing |
| **0:12–0:15** | Black. The piece carries on underneath, unbroken, as if the stumble never happened. | **Volti** |
| **0:15–0:24** | The same passage again. Wide enough to see both hands and the face. Three bars left. A small tilt of the head. **The page turns.** Hands never move. Hold on the player, who does not react — because there is nothing to react to. | *Tilt your head. The page turns.* |
| **0:24–0:32** | The iPad on the stand, from the player's eye line. Then screen footage: the first screen, Open PDF, a score filling the page. | *A web page. No app store, no account.* <br> *Works with no signal.* |
| **0:32–0:44** | Screen: the practice loop. The passage name, 60, 84. Start. The readout climbing — **Go 4 · 68 BPM** — then **Go 9 · 76 BPM**. Under it, audio of the same bars played faster each time. | *Set a passage and a tempo to reach.* <br> *It climbs while you play.* |
| **0:44–0:54** | Screen: a page with the player's own blue marking. A teacher's red marking appears beside it. | *Your teacher's markings, on your copy.* <br> *In ink you can rub out.* |
| **0:54–1:00** | Back to the hands. Still playing. Pull out: the stand, the iPad, nobody touching it. The piece resolves on the last chord. | **Volti** <br> iminjesus.github.io/autopage-app/ |

## Rules for the shoot

**One pianist, one piece, one take for the audio.** Cut the picture freely;
never cut the sound. If the music restarts, the idea is dead.

**A real page turn, filmed once.** Not a cut. The camera has to see the head
move and the page change in the same frame, or it is a claim rather than a
demonstration. Wide, no cutaway, no edit between the two.

**Do not fake the stumble.** Ask them to turn a page while playing something
difficult and film it four times. One will be genuinely bad. Use that one.

**Shoot the screen off the real device**, on the stand, at the angle a player
sees. Screen recordings are for the close inserts where text must be legible;
everything else should be the actual glass with the room's light on it.

**No stock music, no stock hands.** A church hall, an upright that needs
tuning, somebody who actually plays. The roughness is the point: this is for
people with both hands full on a Sunday morning.

## The screen inserts

`tools/promo.mjs` records them, repeatably, so they do not quietly start
advertising a version nobody has:

```sh
node tools/promo.mjs /tmp/volti-promo
```

29 seconds at 834×1194, in order: the first screen, a score, three pages
turning with nothing visible causing them, the practice loop climbing 60 → 84,
and a teacher's markings landing beside the player's own. It prints a
timestamp per scene so the edit can be cut against it.

The page turns in that footage come from a keypress, which leaves nothing on
screen — no ripple, no cursor, no control lighting up. The real turn needs a
face, and the film has one.

## What the film must not say

It cannot say "never touch your tablet again", and it should not try. The
camera is asked for, it can be refused, and on a bad day it loses the camera
and gets it back. The honest claim is narrower and still worth sixty seconds:

> Both hands stay on the instrument.

The sixty seconds are spent proving that one sentence, and nothing else.
