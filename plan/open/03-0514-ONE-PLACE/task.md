Each decision of the desk is taken in one place, and the checks keep it so while the desk grows. (one work item with 6 parts: DESIGN-FACTS, DESIGN-GATES, PLAY-ANSWERS, INTENT-ONLY, DESIGN-DEBT, DESIGN-KIT)

The owner asked for it on 2026-12-24: "is our software design and modules and finite state machines done well enough to be expanded without getting diluted? e.g. typical would be that a single conceptual decision might be taken in different places". Then: "can we even enforce it with the type system, static analysis and e.g. like a catalog of where certain decisions have to happen? UI should have 0 decisions, and that should be part of the contract in that regard, e.g. the API should not allow a decision to come in". On large files: "size is fine, we want narrow and deep, but it should be well understood and clear which responsibilities are where". On the way: "think like a professional software design factory approach and build up efficient tooling and checks that keep the design solid", and do not overengineer it. It comes before DOCTOR.

The owner decided on 2026-12-24, after he read this plan: "Whatever the study comes up with, is what you take and use to build the static analysis verification and harness and fully overhaul the parts in the code." So the result of DESIGN-FACTS is built with no further question. It is a full overhaul: when a decision gets its owner, each other place goes in the same package. No old way stays beside the new one, and no part is left for later without a line in the plan. If the study shows that a part of this plan is wrong, the study wins, and the item says what changed and why.

## Words

- A decision is a rule about the show, the lights, the plays, names, limits, permissions, or what a press means. Two places that answer the same question can give different answers.
- No decision of the desk: how a value looks, and the state of a hand that is still on a control (a drag, a long press, an open menu, the zoom). Only the intent of the hand goes to the engine.
- The owner of a decision is the one module that answers the question. All others ask it.
- An intent says what the hand did, on what, and with which value. It never says what the result must be.

## What is wrong today (counted on main, cf016d82, 24 December)

- "Does this cue stack run?" is answered in 5 places: `front.rs`, `controller.rs`, `update.rs` and `played.rs` in the engine, and `runsNow` in `ui/src/PlaybackControls.tsx`.
- 10 places ask for only one state of a play with `matches!`. The compiler names none of them when a state is added.
- `front.rs` keeps its own copy of a play: 1 state and 2 flags, so 8 combinations. The engine thread has 4 states. 2 faults of MOVEMENT-FX came from this difference.
- About 40 of the 70 design findings of the last 16 packages are one rule or one value in 2 places. 38 findings had the mark "later", and none of them came into the plan.
- 12.4M of the 50.6M tokens of these 16 packages went into repairs and second rounds (25%).
- The trial with the state "paused": the compiler named 6 places, and 28 more places had to change with no sign from any tool. The worst one: the window then refuses the whole picture of the state, with Blackout and Grand Master in it.
- 29 comments refer to 4 documents that are gone, for example `docs/engine.md`.

## The line of tools

1. Facts: one command lists each state, each use of it, each field that the window reads, each command that is sent, and the condition around it. It uses the language servers and structural search.
2. Catalog: a small table with each decision and its owner. The checks read it, so it cannot get old.
3. Gates, the strongest first: the wrong code does not compile; if this is not possible, a lint rule; then a script; and the review only for what no tool can see.
4. Numbers: each merge writes the numbers below on the progress page. A number of faults can only fall.

## How we verify it

Each number is made by the same command before the first change and after the last one.

**The desk does the same as before** (a fault here stops the package)
- The full browser suite and all Rust tests pass. The expected DMX values in the tests do not change. The item lists each locked test that must change, with its reason.
- The same recorded presses run on the old engine and on the new engine in virtual time, on the garage rig: Execute, Go and Back, fades, Flash, Blackout, a song with PERFORM and a jump, the programmer, and a controller. All DMX frames of both runs are equal, byte by byte.
- The same act from the window, from a second window and from a controller gives the same command and the same DMX frames.
- The time from a press to its DMX frame, and the load of each part, are not worse in a comparison of both engines on the same Mac. There is no fixed limit.

**The design is better** (the goal is in brackets)
- Decisions of the catalog with more than one place (0).
- Places that no tool names when a state is added (0 outside the owner). The trial adds the state "paused" to a play, before and after.
- Places where the window selects a command from a state that it sees (0), and raw states in the picture that the window reads (0, or a line in the catalog with the reason).
- Lines of product code (fewer than the 90,271 of today: 74,879 in Rust and 15,392 in the UI).
- A blind trial: an agent that does not know this item adds the state "paused", and another one adds a button to a controller, on the old code and on the new code. We compare the tokens, the missed places and the result of the first check run.

**The checks work, and nobody switches them off**
- At least 8 planted faults, as a builder in a hurry writes them. Each fault is found by a type, a lint rule or a script, or the item says that only the review can find it. The message names the owner of the decision.
- The planted faults stay as tests of the checks in `npm run test:tools`, so a broken check shows.
- No false alarm on main. The time of `npm run test:checks` before and after is in the result.

**It stays better** (measured after 5 more packages, and the owner sees it on the progress page)
- Design findings for each package (today 4.4).
- Tokens for repairs and second rounds (today 25%).
- Faults of the kind "one rule in 2 places" that the review finds and the gates missed. Each one gives a new line in the catalog.

## Limits against too much

- No change that the operator sees, and none in the DMX output.
- One exception: where 2 places give different answers today, one of them is a fault. The right answer stays, and a test that fails today shows the repair. The item lists each such change. The study found 40 decisions where the operator can see a difference, for example: Update can take another cue than the one that gives the light, and Why names no fixture for the second universe of a large pixel panel.
- The product code gets smaller. The program that we ship gets no new library. A development tool with a fixed version is allowed when it replaces code of our own.
- Only decisions where the operator can see a fault, or that a later package changes, come into the catalog.
- When a gate catches none of the planted faults, it goes.

## Order

- The line of tools must also serve other Rust projects (owner, 2026-12-24, DESIGN-KIT). So DESIGN-FACTS and DESIGN-GATES keep the tool and the data of Bossylights apart from the start. DESIGN-KIT proves this on a second project, after the gates work here.
- DESIGN-FACTS needs no free place for a build. DESIGN-GATES and PLAY-ANSWERS come next, and then INTENT-ONLY and DESIGN-DEBT.
- FX-LAYERS, SONG-CUES, DECK-SHOWS and DOCTOR start after PLAY-ANSWERS, because they add to the state of a play or read it.
- RECORD-LIVE, SCRIPT-FX and UI-EXECUTE build now. INTENT-ONLY starts after they are on main, because it changes the same views.

**All 6 parts are on `main` since 2026-12-25.** Second places in the catalog: 108 at the start, 6 now. Open are 2 measurements that need a calm Mac:

- the time from a press to DMX, with the engines of `8c8837ce`, `4be278c9` and `main`: `cargo run --release -p engine-server --example send_to_frame -- show 20`, 5 times each in turn
- the blind trial: 2 agents add the state "paused", one at `8c8837ce` and one at `main`
