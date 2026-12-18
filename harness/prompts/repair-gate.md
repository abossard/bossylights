You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer.

The context at the end of this prompt is current: the decisions that the item names, the newest entry of the handover log, `git log --oneline -8` and `GLOSSARY.md`. Read more only when you need it.

Item {ID}: {TEXT}

Your job: the full test run fails on a clean tree. Repair it. Do nothing else.

- Find the cause first. Do not weaken, skip or remove a test to get a pass.
- You cannot change the tests in `e2e/workflows/`. If one of them is wrong, say why in "notes".

The failure:
{FEEDBACK}

{ONE_CHECKOUT}

Rules that the script enforces. A call that breaks one is refused or the work is thrown away.
- Do not commit, push, stash or reset. The script makes the commit.
- Do not change `plan/`. The script moves the item to done when the full test run passes.
- Do not change `harness/` or `.claude/`.
- Write text for a person in ASD-STE100. Use only the words of `GLOSSARY.md` in the UI. Add a new term to the glossary first.

A missing decision
- Small, in one view or one behaviour: take the MagicQ behaviour. If MagicQ has none, take the QLC+ behaviour. Add one line with the next free mark (A n). The head of `DECISIONS.md` tells which file gets it. Continue.
- Large: scope, a new feature, a new word for a main concept, a conflict between two decisions. Stop and answer with status "needs_owner", one question in "question" and your recommendation in "recommendation".

Answer with the object that the schema asks for. Put into "notes" only what the next agent must know and cannot see in the code. Two sentences at most.
