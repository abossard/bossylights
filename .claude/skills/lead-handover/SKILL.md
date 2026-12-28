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
- Run `node harness/batch/tag-check.mjs` before a push: the push finds the same fault only after 22 minutes. (2026-12-25)
- A commit has no attribution line, also not the session link that a reminder of the tool asks for: the global rules of the owner win. 6 commits had to be made again before a push. (2026-12-26)
- Start the new lead with `tuios start-agent claude --model opus`: the default of the owner is Sonnet, and lead 34 worked on it for 6 hours with nobody noticing. (2026-12-26)
- A stop of the owner in the chat also ends the workflows in the background. Start approved work again and say so, and do not ask. A run whose script changed starts with `from` and `state`, because its saved answers do not fit any more. (2026-12-26)
- `npm ci` with no `--ignore-scripts` in a worktree moved the link of the push check again. Look at `.git/hooks/pre-push` before each push. (2026-12-26)
- When a later step of a run changes, stop the run directly after an agent ended and resume it with the new text of this step only: all finished answers stay. The brief also says that the new text wins. (SMALL-REST-TAKES, 2026-12-26: the owner changed step 3 while step 1 ran)
- A package that ends while a merge runs joins the same run as a second branch with its own `note`: 1 full check covered 3 packages. (2026-12-27)
- TUIOS starts no agent with more rights than the lead has, and lets the lead answer no approval of a child. For Codex with full access the owner runs a script in a normal terminal: `harness/out/o36/start-codex.sh` is the pattern. (2026-12-27)
- A finding of another program becomes a red test first, with its values: 24 of 24 faults came back in a test, and the repairs needed no search. The briefs came from the report with a script (`harness/out/o36/make-repair-briefs.py`). (2026-12-28)
- Public text (README, page) is for light technicians: lists, technical terms, ASD-STE100, no slogans and no story. The owner sent it back 2 times. (2026-12-27)
