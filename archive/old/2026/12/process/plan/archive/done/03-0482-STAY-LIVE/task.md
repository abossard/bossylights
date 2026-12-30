The desk comes back by itself after the engine or the page fails. (one work item)

Use `@STAY-LIVE` on each test. Add the tag of each part that the test covers.

Build the parts in this order. After each part, run only the tests that this part changes. Extend the existing workflows and share their steps, so that one test proves more than one part where the actions follow each other. The full check runs one time, at the end.

`@ENGINE-START-AGAIN` When the engine of the app ends while the app is open, the app starts it again by itself and the desk connects again. Today `meet` runs once, in the setup of the app (`shell/src/main.rs`). Stop the engine normally: the app does not start it again. If the engine ends again directly after each start, the app stops trying, and the desk says that the engine does not start and what the operator can do. Never start a second engine beside one that runs or that another program holds. (owner, 2026-12-22; product audit)

`@PLAY-AGAIN` After an end that was not a normal quit, the desk shows one button with the names of the cue stacks that played, for example "Play again: Haze, Slow blue". One press brings them back with their active cue, their fader levels and the Grand Master. The desk starts nothing without this press, and the button goes when the operator starts something else or closes it. Keep what plays beside the show file and not in it, away from the output path. A normal quit and a change of show leave nothing to play again. Add the term Play again to `GLOSSARY.md` first. (owner, 2026-12-22; product audit)

The test starts 2 cue stacks in the UI, ends the engine by force and presses nothing: the engine comes back and the DMX values are at rest. One press on the button gives the DMX values from before. Do this also with the engine that the shell starts (`e2e/shell.spec.ts`). SHOW-COPIES recovers the show; this item recovers what played.

`@PAGE-RETURN` When the page of the app fails or its process ends, the app loads the page again by itself, and the operator gets the same layout and page of Execute back. A fault in one view shows a fault in that view only, and the other views work. If the page fails again directly after each load, the desk says so with one button to load it again, and does not load in a loop. The engine and the DMX output continue all the time. (owner, 2026-12-22; product audit, selected from the list)

The test starts a chase in the UI, ends the page while its window stays open, and presses nothing. The DMX values change at each cue as before, and the page comes back with the chase in Running. A press on Stop then works. Do this in the real window too (`e2e/shell.spec.ts`).
