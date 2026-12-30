Follow jumps, loops and jog wheel movements on the playing deck. (one work item)

Use `@SONG-FOLLOW-JUMP` on each test. Add the tag of each part that the test covers.

`@SONG-FOLLOW-JUMP` A song time report that differs from the playhead by more than the jitter that the engine measures on the link is a jump: the playhead takes it at once, the show plays from its state at the new place with no output of the cues in between, and the song end ends the run (recording `beat-jump`; FSM T14 song end, T15, guard G3; requirements Q9, Q13 on the DP9 playhead and DP8.2 evaluator).

`@SONG-FOLLOW-LOOP` While the followed deck loops or plays in reverse, the playhead wraps at the loop out point and runs backward, so the DMX output plays the same cue again on each loop pass (recording `loop-in-out`; FSM T17 loop and reverse; requirement Q8 on the DP9 playhead).

`@SONG-FOLLOW-TOUCH` While the jog wheel of the followed deck is touched, the playhead shows the last song time report and does not run on, and it runs on from the next report after the release (decision F; FSM states Touched, T18 to T20; requirement Q15 on the DP9 playhead).
