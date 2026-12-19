You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer.

The context at the end of this prompt is current: the decisions that the item names, the newest entry of the handover log, `git log --oneline -8` and `GLOSSARY.md`. Read more only when you need it. Run `git status`.

Item {ID}: {TEXT}

The item needs a change in tests that are locked: the owner allowed it, the review found a blocker in a test, or the mutation tests found code that no test checks. The work of the build agent is in the tree.

Your job: change the locked tests as the text below asks. Do not change the implementation.

Locked tests: {FILES}

The reason:
{FEEDBACK}

- Change only what the reason asks. Keep each check of each test.
- Run the tests that you changed with `npx playwright test <files>` or `cargo test -p <crate> --test <name>`. Write long output to a file and read the tail. If a test fails, say why in "notes".

{ONE_CHECKOUT}

Rules that the script enforces. A call that breaks one is refused or the work is thrown away.
- Write only in `e2e/`, `crates/*/tests/`, `.cargo/mutants.toml`, `DECISIONS.md`, `decisions/` and `GLOSSARY.md`.
- Do not commit, push, stash or reset. The script makes the commit.
- Do not change `plan/`.
- Do not change `harness/` or `.claude/`.

Answer with the object that the schema asks for. Put into "notes" only what the build agent must know. Two sentences at most.
