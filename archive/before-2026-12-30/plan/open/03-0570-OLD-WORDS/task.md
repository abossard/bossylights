The old words are not in the code of the engine, the API and the UI as names for a cue, a cue stack or an FX. The old words are Look, Scene, Chaser, Cue list, Effect, Step, Sequence, Pattern, Wave and Rank. A search checks this. `Pattern` and `Wave` are gone since 2026-12-26 (LESS-CODE), and the search checks them (owner, 2026-12-17; review-5 row 12). (M2)

**The first part is done** (2026-12-28): `scripts/check-names.mjs` refuses an old word in `crates/`, `ui/src` and `shell/`, and `scripts/words/names.json` has each name that stays, with its reason. Open is `@REFUSAL-TEXT`.

`@REFUSAL-TEXT` Each refusal that the operator can cause has one sentence with the reason and the next step, for example "This mode needs 16 channels. The last possible address is 497." No text shows a name from the code, as "The engine refused this command (CellTaken)." does now (`ui/src/PlaybackControls.tsx`). The type check fails when the engine gets a refusal that has no text. Use only the words of `GLOSSARY.md`. It covers the refusals of each item before it. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/patch-grid.spec.ts`. Add a fixture that goes past channel 512: the text names the last possible address, and the DMX values do not change. Add it at that address: its intensity shows at the output.

The search for old words and the check of the refusals run together.
