The engine answers each question about a play in one place, and all others ask it. (part of ONE-PLACE)

The questions are, for example: does it run, does it wait, does it take Go and Back, is it in its Fade out, does it give light. The state of a play is closed for other modules, so that they can only ask. The controllers, the picture, Update and the window use the same answers.

`front.rs` and the engine thread use one state machine for a play, with one table of states and events. A combination that cannot occur cannot be written. If the front needs a state of its own, because it runs before the engine thread, the item says which one and why, and a test compares both after each command.

Verify: the trial with the state "paused" again: no place outside the owner needs a change that no tool names. The recorded presses give equal DMX frames on the old and the new engine. The existing tests of Execute, Go and Back, fades, controllers and Update pass with no changed DMX value.
