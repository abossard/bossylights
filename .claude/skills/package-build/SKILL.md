---
name: package-build
description: Write the product code of a step whose tests exist. For the build agent and for a repair.
---
# The code of a step

You write product code, and change no test, no helper and no lock. When a test is wrong, name the line and the evidence.

1. Read the brief, then `design/RULES.md`. `node design/check.mjs design/catalog.mjs --table` shows who owns which decision. Ask the owner in place of a second place.
1a. Build the state machine of the brief first, then the thinnest way end to end, and then the other cases. A case that does not fit the table is a fault of the design: say it in your answer and change the table in the brief first. Add no exception beside it, and no flag that repeats a state.
2. Extend the module that owns the matter before you add one. Remove the code that your change makes useless.
3. Keep data, calculations and actions apart. Put each rule into a pure function, and keep the actions thin.
4. Prove each part with its smallest test, and commit it.
5. At the end, compare the text of the item with your code, clause by clause.

- Words of the UI come from `GLOSSARY.md`. Add a new term there first.
- Decide a small open point as MagicQ does, then as QLC+ does. Write it into `decisions/` as one line with (D3).
- No unsafe code, no wait and no lock on the tick, audio and device threads. Each queue, list and thread has a bound.
- `API_VERSION` rises only at the merge.
- Load the skill `package-checks` to run tests.

## Learned

A line stays only with its evidence. The lead adds a line when an agent proved it, and deletes one that did not help in 3 packages.

- In a replay or a preview, the builds forgot most often: the fader level for an FX, a One time that ended, and the hand that takes a thing over. (reviews of RECORD-LIVE, 2026-12-25)
