# #386 Shared scenarios: every prototype is played through these

Both contestants, the lead and later people run the same scenarios on every `prototype.html`. The rig is `386-ref/rig.md` (the owner's real fixtures, no VJ). Inputs are real APC Mini MK2 messages (see `386-ref/apc/controls.jsonl`): pads notes 0-63 (0 = bottom left), faders CC 48-56, track buttons notes 100-107, scene buttons 112-119, Shift 122.

## Test hook every prototype must have

| Hook | Does |
|---|---|
| `window.apc.input([status, data1, data2])` | feeds one MIDI message exactly as the device would send it |
| `window.apc.leds()` | the 64 pads + 17 buttons as `[{note, channel, colour}]`, what the device would show |
| `window.apc.state()` | plain JSON: locked fixture, its parameter values, saved setups, looks, timeline, tempo, what plays, DMX values per channel |

## Scenarios

| # | Scenario | Pass when |
|---|---|---|
| S1 | Lock onto the Mover (Varytec Hero), set Colour to Red and Tilt to 30 %, save the setup | `state()` has the saved setup with those values; DMX shows them; LEDs show the lock and the save |
| S2 | Lock the Ball, set its heads to blue, save. Put a Plasma effect on the four WLED rows, save. Build a look from the Mover, Ball and Rows setups, store it on a pad | the look exists on that pad; pressing it plays both setups |
| S3 | Build 3 looks, set the tempo to 128 BPM (tap or set), put the 3 looks on the timeline, 4 beats each | `state()` timeline and tempo match |
| S4 | Run the show: Go, Go, Back, Go, then release everything | the playing look follows each press in the next frame; release leaves the rig dark, haze untouched |
| S5 | Safety: with fader 1 high, lock another fixture whose value is low, then move fader 1 a little | no jump in DMX until pick-up (or whatever the concept promises, stated in concept.md) |
| S6 | A wrong press in every mode | nothing invalid happens; the refusal is visible on the LEDs |
| S8 | Compose a look in several steps, the Bossylights way (`docs/design/looks.md`: the five primitives, steps, sequences, patterns, stacking by property): a step for the Mover, a sequence of 3 steps for the Ball, a matrix pattern on the rows that takes its colours from a step, stacked by property | `state()` holds the look as those primitives, not as a flat snapshot; each part can be changed later on its own |
| S9 | Build a show for one song: the song's parts (intro, build, drop, break, outro) as cues / sequences on the timeline, each part a look or a sequence of looks, timing in beats from the tempo | `state()` has the show for that song; Go walks the parts; the song has one show |
| S10 | Set up busking and busk the song: looks on pads, group masters on faders, effect speed on the beat, a flash/bump, Blackout and Master, who-wins visible (`docs/design/who-wins.md`) | a person can play the song live from the APC alone; every conflict resolves by the one who-wins table, shown on the LEDs |
| S7 | A beginner's first 2 minutes: only the lit pads, no manual | the core flow S1 to S4 is discoverable from LEDs alone (argue it from the LED states, step by step) |

## Evidence per scenario

A Playwright script `scenarios.spec.mjs` in your own folder that feeds the inputs through `window.apc.input`, asserts the pass condition, and saves a screenshot per step to `shots/` (screen and the simulated APC). Run it, fix what fails, keep the screenshots. Look at every screenshot yourself: is it clear, readable, beautiful, Nintendo simple?

## Show-off scenarios (each contestant adds its own)

Besides S1 to S10, each contestant adds show-off scenarios of its own: what it thinks is unique, or works especially well, in its design. Two kinds: **B1 to B3 for a beginner** (never touched a light desk: plays a great-looking song in the first minutes, cannot break anything, learns by lit pads) and **X1 to X3 for an expert lighting desk operator** (someone who knows grandMA, Avolites or ChamSys and busks festivals): speed under pressure, many fixtures at once, precise timing, no menu diving. Same form as above (inputs through `window.apc.input`, pass condition, screenshots), named B1 to B3 and X1 to X3 in your folder's `scenarios.spec.mjs`. In the duel the rival runs them too.
