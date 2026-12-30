# Design rules

Read this page before you write a brief, code or a review.
The owner of each decision: `node design/check.mjs design/catalog.mjs --table`.

A **decision** is a rule about the show, the lights, the plays, names, limits, permission or what a press means. Two places that answer it can give different answers.
No decision: how a value looks, and the state of a hand that is still on a control.

## Each work starts with the state machine

"Any work should start with verifying the FSM and figuring out how to design it, then implement it end to end and expand and extend in adherence to the design" (owner, 2026-12-26).

1. **Verify.** List each state machine that the work touches, as the code has it today, also a hidden one: several fields that change together. For each: the states, the events, the table of the transitions, the owner, and each derived answer with who gives it. Prove the table with a run. A difference between the table and the code is a fault, and it comes first.
2. **Design.** Draw the machine as it must be: closed states, 1 table of transitions, no combination that must not exist, and each derived answer as a calculation with 1 owner. Say what goes away. Work with no state says so in 1 line, and names its calculations.
3. **Build the thinnest way end to end.** From a press in the real UI, through the machine, to the DMX output, with its test. No part is built wide before this way works.
4. **Expand on the same design.** Each further case is a row of the table or a calculation from a state. When a case does not fit, change the design first, in the brief and in the table. Never add an exception beside it.

## The rules

1. **One decision has one owner, and all others ask it.** "Does this cue stack run?" was in 5 places. Now it is in 1: `PlayState::runs` in `engine-core/src/playback.rs`.
   - **A smaller decision can have its own owner in another module.** It asks the owner of the larger one for an answer and adds only its own rule: a derived state. Example: `Shows` in `controller.rs` says what an LED shows. It asks `PlayState::waits` and adds that a cue stack of the open take runs too. This keeps a state machine small and the concerns apart. (owner, 2026-12-26) It is a second place only when it answers the question of the owner again with its own words. The derived state is not stored beside its source, and it has one owner too. (D3)
2. **A state is closed.** Its stages are private to its module, and each question about it is a method with a full `match`. Example: `PlayState` has the private enum `Stage`. A new stage does not compile until each question has an answer. The type has no `==` and no public constant, so `matches!` and `==` outside do not compile. No bool field beside it.
   - **An act takes a value that only the state can make.** Example: `PlayState::stop` gives `Option<Stop>`, and `PlayState::press` gives `Option<RowPress>` for Go and Back. Their fields are private, and the commands of Stop, Go and Back take these values. So code that finds with its own words that a play can stop, such as `runs() && !holds_sample()`, cannot stop it: that does not compile, and `check.mjs` does not find it. The code got about 30 lines shorter, because the front and the engine thread had the rule "keep, Fade out or end at once" 3 times.
   - The value has no borrow of the play. It goes through a queue to the engine thread, and a stop can wait there for the launch of another play. So the engine thread asks the play again when it takes the value. A stop with no Fade out is the exception: it always ends the play, because the front already gave its FX places away.
   - The value proves that a state was asked, and not that it was the state of this play. It does not protect an answer that starts no act, such as a light on a controller, and it does not protect `Release`, which ends a play in each state. A review must find these.
3. **One table says how a state changes.** Example: `PlayState::after` serves the engine thread and `front.rs`. Outside the owner a state is made only by `start`, `after` and `reached`. The front has a `PlayState<(), ()>` of its own, because it answers a press before the engine thread takes it. It does not know the times, and it does not know if a play that waits started. A test compares the front with the engine thread after each command.
4. **The engine sends answers, not states.** Example: the picture has only the plays that run, each with `waits`. The window cannot find out that a play is in its Fade out. It can still select a request from the list of plays: rule 5 forbids it, and the row `chosen-command` finds it.
5. **A request says what the hand did.** No value that the engine can calculate, no list that the window made from the picture, no full object for one changed setting. Example: `PressButton { stack }`. A switch sends on or off, as the hand selected (`LockExecute { on }`), so 2 presses from 2 windows do no harm.
6. **A limit is a constant of the engine.** The window reads it from `engine-api.ts`. Example: `LIMITS.fx_of_a_cue` is `Cue::FX`. Wrong today: a name has at most 128 bytes in `text.rs`, and 100 in `Patch.tsx`.
7. **Size is no fault.** A file can be long when it has one responsibility and a small interface. Example: `mix.rs`. Do not split `front.rs` for its length. Move a rule out only to its owner.
8. **A new decision comes with its owner.** The brief names it. If a second place is easy to write, the same package adds a row to `design/catalog.mjs` and a planted fault to `design/planted.test.mjs`.

## The window

It shows what the engine says and sends what the hand did.

It keeps:
- how a value looks: format, position, colour, the blink of a control that waits, and the words of a refusal (one table);
- the state of a hand: drag, long press, open menu, zoom, selected tool, text that is not entered;
- the value of the hand until the next picture (`inputTarget`), so that a press shows at once.

A second window, a controller and Learn make the same requests, and one owner in the engine answers them. So the result is the same.

## Who decides what

| Module | Decides | Must not decide |
| --- | --- | --- |
| engine-core `playback.rs` | Where a play is, each answer about it, and how it stops | Room in the queue, Lock |
| engine-core `api.rs`, `lib.rs` | The requests, the limits, tap and long press | Which control sends a request |
| engine-core `mix.rs` | Which source gives each channel | What a stage of a play means |
| engine-core `clock.rs` | The source of the tempo, the beat | Which play starts |
| engine `front.rs` | What a press does, whether there is room, Lock | Where a play is |
| engine `blackout.rs` | Latch and hold of Blackout | |
| engine `tick.rs` | When an effect comes into a frame | Whether a press is permitted |
| engine `fx_lane.rs` | Which scripts are loaded, and which FX has which thread | Which FX can start next: `cue-stacks` says it |
| `show` | The things of the show with their ids and records, and what an edit of them makes | A plan, a channel, a file, the time |
| `cue-stacks`, `rig` | Cue stacks, names, patch, channels, the light of a fixture | The state of a play now |
| engine-server `lib.rs` | Connections, the picture | A rule of a play or of Lock |
| engine-server `why.rs` | Which sources and masters Why shows | Which source wins, what a master does to a value |
| engine-server `channel_history.rs` | The bytes of each channel in the last 60 s, and since when the programmer and Doctor have it | Which source has the channel |
| engine-server `programmer.rs` | The selection and what a value goes to | What the mix does with a value |
| engine-server `controller.rs`, `midi` | Which control sends which request, how an LED shows an answer | What a press means |
| engine-server `update.rs`, `played.rs` | What Update stores, what Play again starts | Whether a play runs |
| `projection` | Which part has a fault, and how far it goes | A rule of the show |
| `wire` | The form of a message | A rule |
| ui `picture.ts` | Whether a message has the correct form | A rule of the show |
| ui `kit` | The state of a hand | A request |
| ui views | How a value looks, which request the hand sends | All of the above |

## The checks

| When | What | Time |
| --- | --- | --- |
| Compile | Closed states, values that only their owner makes, types of the requests | |
| After each edit of an agent | `check.mjs --hook`: a new second place in the changed file, with the name of the owner | 0.3 s |
| `npm run test:checks` | The same against `design/baseline.json`, which has the text of each old place. An old place can go or move, and a new one cannot come in | 0.3 s |
| `npm run test:tools` | The planted faults, and each tool on a small project of another kind | 20 s |
| Review | What no tool sees: a rule with new words in a second place, a second answer made from 2 answers, an `if` around one request, an object that is copied field by field, a flag with a new name, a default value that the window makes, a new state that the window must show, a wrong owner, a rule that takes the first, the only or a fixed number of fixtures, outputs, groups or heads. A design finding of a review is repaired in its package or becomes a line in the plan | |
| A change that must keep each frame | `npm run compare -- OLD NEW`: the same presses on 2 engines, each frame byte by byte, each answer and each LED. A package that changes an answer on purpose says so in its result | 30 s |
| Merge | `check.mjs --numbers BASE` for the progress page | 0.4 s |

How the tools work, and all settings: design/README.md.

The catalog holds a small part of all decisions: its rows hit about 70 of the 455 second places that the survey found. As a trial, 52 second places were written, and the checks stopped 14 of them. A green check is no proof that a decision has one place.
