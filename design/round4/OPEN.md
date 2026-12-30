# What is open (30 December 2026, 13:15)

**In the new window (`/desk.html`) on `main`:** all layouts of the mockup, the Engine page with Doctor, the menu File, Tours, Undo and Redo, several MIDI controllers with functions and live LED colours, WLED on the network, outputs with a name. Each has a browser test down to the DMX values, `e2e/workflows/*-desk.spec.ts`, `patch.spec.ts`, `window.spec.ts`, `files.spec.ts`, `programmer.spec.ts`.

**Not on GitHub:** all commits since 30 December, 5:58. The check before a push stops at clippy and cargo fmt (`harness/out/b4/push.log`).

The owner, 30 December 2026: "main, finish all work and make it one coherent product".

**The fixed limits are gone** (f3eea988). Before a push: a lost DMX USB Pro must come back (`engine-desk.spec.ts:20`), a press during a long edit must be in the next frame (`front_on_the_wire`), and `scripts/pre-push` must be green.

**Each goal and the cards that build it (30 December 2026, 16:00)**

The owner: "I would expect the PLAN to match the GOAL". So each goal of `GOAL.md` has 1 card on the TUIOS board, with the name GOAL. A goal is reached only when somebody has done it in the real desk like in the mockup.

| Goal | Card | Built by |
|---|---|---|
| Start anywhere, in no fixed order, also in an empty show | t53 | t71 |
| Every widget can be moved, resized, added and removed, and no text is cut | t54 | not checked |
| Library left, work in the middle, details right, and the sides collapse | t55 | not checked |
| The screen shows the real thing: gobo, beam, colour, movement, cable | t56 | t71, light |
| Select by name or by picture, and a fader is only for an amount | t57 | t71, choices |
| 1 selection, and 1 way to pick up and put down, with mouse and keys | t58 | t71, functions |
| Everything for a task is in view, with no sudden change and no question | t59 | t71 |
| Each layout has its own job: Patch shows the outputs, I/O sets them | t60 | t71, devices |
| The Programmer: select, set values, record cues, build cue stacks | t61 | t71 |
| Safe editing: Undo and Redo for everything, Accept only for what breaks | t62 | not checked |
| See the light before it goes to the stage: cue, button and FX | t63 | t71, light |
| Files and folders open with the selector of macOS | t64 | not checked |
| The words are those of light operators | t65 | not checked |
| Tours help with a new, empty show, and he can skip them | t66 | tours |
| MIDI controllers show under Found, and nothing uses one before Add | t67 | t71, functions |
| The Engine page shows live how the desk works and where load comes from | t68 | not checked |
| No fixed limits: the desk refuses nothing because there is too much | t69 | t34 |

**The engine is 1 card, t71** (the owner, 30 December 2026: "I see all engine changes required for the new UX as one or two items max. not like 10"). All other cards are a goal, or something that the operator cannot do yet.

A step is finished when the operator can do it in `/desk.html`. The owner: "if the code runs and looks fine and a smoked test confirms it or a visual check, than it's good to go".

**Checks** (the owner, 30 December 2026: "the checks need to be very quick, and then we do a large check, once the work is generally finished"): a step has only 1 smoke test or 1 look at the desk. When both lines are finished, a fresh agent reviews the complete desk 1 time, as a light desk operator. Then comes the large check with all tests, 1 time.

The differences from the mockup: `harness/out/compare/differences.md`. Open points for the lead: `harness/out/lead/todo.md`.

**At the end:**
1. All tests. Known red or never run: 1 FX test ("a script that does not answer"), `scenarios` and `admit` of `engine-server`, `deck_shows`, `exec-grid.spec.ts`, `show-file.spec.ts`, the app (`npm run test:app`), the file selectors in the real app, a real WLED, a real controller.
2. Fresh operators use the desk: `design/round4/verify.js`.
3. The new window replaces the old one, and the old window, its commands and its tests go.
4. The old marks in the comments of the code go, for example "(D3)" and "(Q 50)".

**A desk to try** runs at `http://127.0.0.1:5174/desk.html?engine=ws://127.0.0.1:7755/api` (state of 10:05, folder `harness/out/b4/try`). It belongs to the session "OLD BUILD 3" and stops with it.
