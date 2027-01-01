# Requirements (unconfirmed)

Rules for all design ranges:

- A level of p % gives the DMX value p x 255 / 100. The difference is at most 1.
- "At once" is at most 0.1 s of the desk after the action.

Basis: **stated** is in the source. **inferred** follows from the source. The time range is **stated** (the user). The difference of 1 is **guessed**.

| No | The operator can | Design range | Source | Basis | Table |
|---|---|---|---|---|---|
| R1 | put a new fixture at an address that he selects | Address 1 to 512 for a 1 channel fixture. Before the press, the desk says the address where the fixture goes. A used address: the fixture goes to the next free address. An address after 512 adds nothing. | GOAL "Patch: adds fixtures and sets their addresses". Review 6, page 7: overflow was blocked. The lead: 2 decisions, on the address on the button and on a used address. | stated | `patch` |
| R2 | give the fixtures that he selects an intensity | 0 to 100 % at once. "a to b" spreads from a to b. Text that is no number changes nothing. Other fixtures do not change. | GOAL "Programmer: selects fixtures, sets their values". Review 6, page 7: "Enter 25 to 70". | stated | `intensity` |
| R3 | give the fixtures that he selects a colour | Red, green, blue: that channel 255, the other two 0, at once. | GOAL "sets their values". Review 6, page 3: Blue lit the wash. Page 15: Red gave a red beam. | inferred | `colour` |
| R4 | take back the values that he set | 1 click. The channels go to 0 at once. | OWNER "record or release them" (GLOSSARY Programmer). Review 6, page 1: "Release clears Programmer values". | stated | `release` |
| R5 | keep values and start and stop them again in the show | 1 click or 1 pad starts. 1 more stops. The stored values come at once. In Programmer a pad does not play the page. | GOAL "Show: plays cue stacks". Review 5: record and append, recall of the green cue. TASK: pads in Programmer. | stated | `play` |
| R6 | go through the values of a cue stack one after the other | 1 press for each move. Go gives the next cue. Back gives the cue before. | OWNER "Space is Go". Review 6, page 7: Space, Go and Z. | stated | `go` |
| R7 | make light only while he holds a pad of a Flash button | On at once at the press. Off at once at the release. Holds of 0.2 s and 5 s. | Review 5 "Off-page release". Review 4, page 9: hold and release. | stated | `hold` |
| R8 | stop all cue stacks in one action | 1 click or 1 key. Stored levels go to 0 at once. Programmer values stay. | Review 4, page 73: Stop all stopped playback and kept the Programmer. | stated | `stopAll` |
| R9 | make the rig dark and get it back | 1 press each. Intensity 0 at once. The next press gives the levels before. | OWNER "Command B is Blackout". Review 6, page 7: Blackout held through Back. Review 5: 5 pairs. | stated | `blackout` |
| R10 | limit the intensity of all the rig with one fader | Grand Master 0 to 100 % scales each level at once. | GLOSSARY Grand Master. Review 5: "Grand Master crossed zero during playback". | stated | `master` |
| R11 | find his stored work after a quit | After quit and open: 0 before he starts it, the same values after. | OWNER "Changes... Each change happens at once". Review 6, page 7: "Recover". Review 4, page 8. | stated | `keep` |
| R12 | take back his last change and do it again | 1 key each way. The level before comes back at once. | GOAL "Undo and Redo for everything". Review 4, page 65, A6. | stated | `undo` |

## Check: no 2 requirements test the same thing

- R2 and R3 set different attributes.
- R4 removes Programmer values. R8 stops cue stacks. R9 cuts intensity and keeps both.
- R5 starts and stops one look. R6 moves in a cue stack. R7 depends on the time of the hold.
- R9 is on or off. R10 is an amount.
- R11 is about a quit. R12 is about the last change.

## Left out

Auto-DJ, the contents of a cue, Record live: they still change (TASK).

## Decided by the user

- 0.1 s is the limit for "at once".
- A level above 100 is left out. It is not decided.
- The order of a cue stack is left out, also what comes after the last cue. It is not decided.
