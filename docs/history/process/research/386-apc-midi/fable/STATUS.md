# ux-fable: status and hand-over

| | |
|---|---|
| Done | rounds 1 to 3, the duel and round 5 (the first look: `round5.md`). `concept.md` complete. `prototype.html` on the owner's real rig. `scenarios.spec.mjs`: S1 to S10, B1 to B3, X1 to X3 a mouse click-through (C1) and the guide (F1 to F4), 174 checks, all pass. 38 screenshots in `shots/`. DMX sender to the #387 relay checked (`dmx-check.mjs`). `duel.md`: the rival played through its hook (`duel/`), three attacks sent (mail 77), three received and answered, six of its points built in |
| Reported | "round 3 done", "duel done", "frozen" and "round 5 done" mailed to the lead |
| Open | nothing owed. ux-gemini's answers are in section 6 of `duel.md`. The hardware questions are in the "what to record" table of `concept.md` |

## Run it

| What | Command (from the repo root `wip-386`) |
|---|---|
| All scenarios, with pictures | `node research/386-apc-midi/fable/scenarios.spec.mjs` |
| The same scenarios on another prototype | `node research/386-apc-midi/fable/scenarios.spec.mjs <path to prototype.html>` (the notes in the file are for my layout) |
| DMX to the rig relay | `node research/386-apc-midi/fable/dmx-check.mjs` while `research/rig-viz/server.mjs` runs |
| Play it | open `prototype.html?example` in Chrome, press AUTO |

## The design in ten lines

| | |
|---|---|
| Columns 1 to 7 | the lights. Column 8: the looks, top to bottom, the song |
| A free pad | step inside that light. The white corner pad keeps it and steps out |
| Inside | seven strips from the fixture file, steps on the top row, pages on the red buttons |
| White | you: the way out, and where a fader stands (pick-up shown on the pads) |
| Hold and press | carry a pad, copy a look, set bars, name a part, CLEAR |
| Press twice | step inside a saved pad |
| Green buttons | UNDO, CLEAR, RELEASE, BLACKOUT, AUTO, TAP, BACK, GO. Never change |
| Faders | 1 to 7 the lights (inside: the strips), 8 speed, 9 master |
| Ranks | AUTO = show. Hand = manual, latest wins. Red lamp = your hand holds that light |
| Never | Shift, SysEx, a fader jump, a silent wrong press |
| The guide (round 5) | on the screen only: one ringed control with its verb, one line why, a path of ten words. It reads the state. "Guide: off" or `?noguide`: the desk alone |

## Pitfalls for whoever goes on

| Pitfall | |
|---|---|
| The data block at the top of the script in `prototype.html` is one very long line (line 178) | never read lines 170 to 185 of that file. Edit by exact string |
| The guide is one calculation | `lesson()` then `guide()` in section 4b of the script. The band, the ring, Show me and `window.apc.guide()` all read it. Never write a second "what comes next" |
| Style names are short and global | `.look` and `.cap` already mean something. A new class with such a name takes their style (it happened twice). Name new ones apart |
| The fake clock does not move CSS transitions | a picture taken right after a class change shows the old state. No transition on anything a check or a picture reads |
| The first look check is not in the spec | fresh agents, three screenshots, nine questions: `round5.md`, section 3. One reader a row, so a score moves by one |
| The fixture data is generated | from Akai's PDF and the QLC+ files by a script that lived in the session scratchpad. To change the rig, regenerate `PALETTE` and `QXF` the same way (channels with name, preset, group, default, ranges; heads) |
| Never send MIDI to the real APC from a test | the spec never asks for MIDI access. The page connects by itself only where MIDI is already allowed and no test driver runs |
| The Introduction SysEx left the owner's pads dead until replug | the prototype sends no SysEx at all |
| Tests use a paused fake clock | `page.clock.pauseAt`, then `runFor`. Real time would make the taps drift |
| A hidden tab pauses animation frames | the engine (`engine()` in the prototype) then runs from a worker's timer. Checked in Chromium (`dmx-check.mjs`). Not checked in Safari: WebKit is not installed for Playwright on this Mac. If Safari slows worker timers in a hidden tab, the rig view updates about once a second instead of freezing |
