The window shows what the engine says and sends what the hand did. It takes no decision. (part of ONE-PLACE)

A request carries only an intent. It has no result that the engine can calculate, no full object that the window built from an old picture, and no flag that says what the press means. The types of the requests make such a request impossible to write. The picture gives answers in place of raw states, so the window has nothing to decide from.

What stays in the window: the look of a value, and the state of a hand on a control. A press must still show at once, and no press gets slower.

Verify: for each request, the same act from the window, from a second window and from a controller gives the same command and equal DMX frames. The table of all requests shows only intents. A planted request with a decision does not compile or a gate refuses it. The time from a press to its DMX frame is not worse than before.

**Built on 2026-12-25.** Each request changes one setting, and the engine decides the rest. Blackout is a press and a release. The programmer has acts and no calculated values. The engine gives the next free number and address, the names with no spaces at the ends, and what a quit loses. One table (`ui/src/refusals.ts`) has the words of each refusal, and a new reason does not compile without a line there.

- **Second places fell from 61 to 6.** The last 6 are about Lock.
- **The light**: 714 presses give 15,704 DMX frames. 6 frames differ from the engine before, and the old engine was wrong there. A change of the Fade in during a Fade out made the light jump. Now it goes out on one line. With the 2 old rules put back, all frames are equal.
- **The merge with SONG-CUES found 3 faults**: a new cue got the bar of an old picture, the engine and the window had 2 answers for the first bar of a song, and the words of the quit were in 2 places. All 3 are repaired.
- **The product code got larger**, by about 1,100 lines, and not smaller.
- **Open, in ONE-PLACE**: the time from a press to its DMX frame, old against new, on a calm Mac.

Proof: `npm run compare -- OLD NEW`, `npm run test:checks` and the tests with `@INTENT-ONLY`.
