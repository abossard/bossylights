The engine answers each question about a play in one place, and all others ask it. (part of ONE-PLACE)

The questions are, for example: does it run, does it wait, does it take Go and Back, is it in its Fade out, does it give light. The state of a play is closed for other modules, so that they can only ask. The controllers, the picture, Update and the window use the same answers.

`front.rs` and the engine thread use one state machine for a play, with one table of states and events. A combination that cannot occur cannot be written. If the front needs a state of its own, because it runs before the engine thread, the item says which one and why, and a test compares both after each command.

Verify: the trial with the state "paused" again: no place outside the owner needs a change that no tool names. The recorded presses give equal DMX frames on the old and the new engine. The existing tests of Execute, Go and Back, fades, controllers and Update pass with no changed DMX value.

Built on 2026-12-25. `PlayState` in `crates/engine-core/src/playback.rs` has a private stage, one table of stages and events, and one method for each question. The second places fell from 108 to 61. 676 presses give 15,343 equal DMX frames on the engine before and after. The trial with the state "paused" gives 10 errors of the compiler, all in the file of the owner.

- **A pattern of the owner stays**: only the state can make the value for a Stop, a Go or a Back (`Stop` and `RowPress`, with private fields). It stops 2 planted acts that `design/check.mjs` misses, and the code is about 30 lines shorter. The value has no borrow of the play, because it goes through a queue and the engine thread asks again. It does not protect an answer that starts no act, and not Release.
- **The front has a state of its own**, of the same type with no times, because it answers a press before the engine thread takes it. A test in `crates/engine/tests/plays.rs` compares both after each command.
- **The operator sees 1 change**: a cue stack in its Fade out finishes it when another cue stack of its solo group starts, also when its Fade out is 0 s by then.
- **Open, for a calm Mac**: the time from a press to DMX, old against new, and the blind trial with 2 agents.

Proof: `npm run test:tools`, `npm run compare -- OLD NEW` and `crates/engine/tests/plays.rs`.
