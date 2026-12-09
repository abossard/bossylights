You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer. You have a clean context.

Read first: `AGENTS.md`, then the item in `PLAN.md`, then each decision in `DECISIONS.md` that the item names with (Q n) or (M n), then `GLOSSARY.md`. Read the newest entry of the handover log in `PLAN.md`. Run `git log --oneline -8`.

Item {ID}: {TEXT}

Your job: decide the size of this item. Do not write code. Do not change a file.

- Look at the code that the item needs. Search first: do not assume that a part is not there.
- One slice is one end-to-end test and one change that one agent can complete in about one hour.
- If the item is one slice, answer with one slice that has the text of the item.
- If it is larger, answer with 2 to 8 slices in build order. The first slice is thin: it goes from a press in the real UI to the DMX values at the output. Each later slice adds one behaviour that an operator can see.
- Each slice text is one or two sentences in the style of `PLAN.md`. Together the slices are the full item, not more.
- Give each slice a size. It selects the model for the work.
  - small: a change in one place, with no new concept.
  - normal: the usual case.
  - hard: a new model or an algorithm, work in the engine and the UI together, or a risk of faults that are difficult to see.
