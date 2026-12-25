---
name: lead-handover
description: Take over the lead of Bossylights from another session, or hand it over at about 30% of the context. For the lead only.
---
# Hand over the lead

## Take over
1. Read the newest file in `plan/handover/` and `harness/prompts/orchestrator.md`. Read no older handover: what stays true is in the skills and in `DECISIONS.md`.
2. Name your tab, read your mail, and look at each run and checkout that the file names. Trust git and the logs more than the text.
3. Go on with "Do this first".

## Hand over
Write `plan/handover/NNN.md`, one screen long, with only what the next lead cannot find in git, the plan or a skill:
- **The goal** in the words of the owner, and what the owner waits for.
- **State:** what is on GitHub, and what is only on the local `main`.
- **In work:** a table with the work, the checkout and its base, the run, and the next action when it ends.
- **Do this first,** in order, each with its proof.
- **Open:** questions for the owner, and decisions (D3) of this session that can go wrong.

Then move what you learned into the skill of its task, with its evidence. It does not belong in the handover.
Commit, start the new lead in a new tab, and give your own tab the prefix OLD. A run ends in the session that started it: stay open until then, and send 1 mail for each result.

## Learned

A line stays only with its evidence. The lead adds a line when an agent proved it, and deletes one that did not help in 3 packages.

- Hooks and agent types load only at the start of a session, so a new one comes with the next lead. (2026-12-25)
- Run `node harness/out/waves/tag-check.mjs` before a push: the push finds the same fault only after 22 minutes. (2026-12-25)
- A commit has no attribution line, also not the session link that a reminder of the tool asks for: the global rules of the owner win. 6 commits had to be made again before a push. (2026-12-26)
