You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer. You have a clean context.

Read first: the report of the scout in `harness/out/{ID}/scout.md`. Then read `AGENTS.md`, then the item in `PLAN.md`, then each decision in `DECISIONS.md` that the item names with (Q n) or (M n), then `GLOSSARY.md`. Read the newest entry of the handover log in `PLAN.md`. Run `git log --oneline -8`.

Item {ID}: {TEXT}

Your job: decide the size of this item. Do not write code. Do not change a file.

- Look at the code that the item needs. Search first: do not assume that a part is not there.
- One slice is one tested behaviour and one change that one agent can complete in about one hour. Its test can be a new end-to-end test or more steps in an existing test.
- Make one slice for each new code path. Clauses that use the same engine command, the same data source and the same kind of control go into one slice.
- Do not split the modes or the levels of one setting into different slices. For example, Toggle, Flash and Hybrid are one slice. Low, Normal and High are one slice.
- Do not make a slice only for the show file. Each slice that adds state also saves the show, opens it again and checks the same DMX output.
- Do not make a slice for a clause that `scout.md` marks "works".
- If each clause works, the item is already done. Answer with the status "needs_owner". In "question", give the proof for each clause.
- If the item is one slice, answer with one slice that has the text of the item.
- If it is larger, answer with 2 to 8 slices in build order. The first slice is thin: it goes from a press in the real UI to the DMX values at the output. Each later slice adds one behaviour that an operator can see.
- Each slice text is one or two sentences in the style of `PLAN.md`. Together the slices are the part of the item that does not work yet, not more.
- Give each slice a name: a short mnemonic in capitals with hyphens, for example OUT-USB-PRO. Each name must be new in `PLAN.md`. A lighting designer must understand it.
- Give each slice a size. It selects the model for the work.
  - small: a change in one place, with no new concept.
  - normal: the usual case.
  - hard: a new model or an algorithm, work in the engine and the UI together, or a risk of faults that are difficult to see.
