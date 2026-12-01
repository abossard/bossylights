# ux-fable: status and hand-over

| | |
|---|---|
| Done | rounds 1 to 3 and the duel. `concept.md` complete. `prototype.html` on the owner's real rig. `scenarios.spec.mjs`: S1 to S10, B1 to B3, X1 to X3 and a mouse click-through (C1), 136 checks, all pass. 28 screenshots in `shots/`. DMX sender to the #387 relay checked (`dmx-check.mjs`). `duel.md`: the rival played through its hook (`duel/`), three attacks sent (mail 77), three received and answered, six of its points built in |
| Reported | "round 3 done" and "duel done" mailed to the lead |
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

## Pitfalls for whoever goes on

| Pitfall | |
|---|---|
| The data block at the top of the script in `prototype.html` is two very long lines | never read the file near line 150. Edit by exact string |
| The fixture data is generated | from Akai's PDF and the QLC+ files by a script that lived in the session scratchpad. To change the rig, regenerate `PALETTE` and `QXF` the same way (channels with name, preset, group, default, ranges; heads) |
| Never send MIDI to the real APC from a test | the spec never asks for MIDI access. The page connects by itself only where MIDI is already allowed and no test driver runs |
| The Introduction SysEx left the owner's pads dead until replug | the prototype sends no SysEx at all |
| Tests use a paused fake clock | `page.clock.pauseAt`, then `runFor`. Real time would make the taps drift |
| A hidden tab pauses animation frames | the engine (`engine()` in the prototype) then runs from a worker's timer. Checked in Chromium (`dmx-check.mjs`). Not checked in Safari: WebKit is not installed for Playwright on this Mac. If Safari slows worker timers in a hidden tab, the rig view updates about once a second instead of freezing |
