# #499 parts 4 and 5: `tried.json`, and the pstack skills

Floor for two sections of `plans/499.md`. Written 3 Dec, 00:30 UTC, by planner session 13. Not checked by Opus. No code. Each part gets its section, an Opus plan check, then code.

## Part 4: "the owner tried it", and when it goes stale

```mermaid
flowchart LR
  O["the owner's words<br/>verified_human answer"] --> N["npm run tried -- row words<br/>writes the entry and the hash"]
  N --> T["docs/proof/tried.json<br/>alone in its pull request"]
  T --> C["cell: tried, stale, never"]
  B["the bodies of the row's tests<br/>hash of today"] --> C
```

Adds to decisions 9 and 10 of the floor in `plans/499.md`.

| # | Question | Decision | Why |
|---|---|---|---|
| T1 | The file | `docs/proof/tried.json`: `{ "<row id>": { date, sha, hash, words } }`. `words`: what the owner said, letter for letter. `hash`: one hash over the bodies of each engine test and app test that names the row, in the order of the list | decision 9 |
| T2 | Who makes the hash | a script: `npm run tried -- <row id> "<words>"`. No person and no agent writes a hash by hand | a hash by hand is wrong at once |
| T3 | The body of a test | the calculation of part 3 (P9 of `499-part3-design.md`). Part 4 comes after part 3 | one meaning of "the test changed" for "seen red" and for "tried" |
| T4 | The states | `never`: no entry. `tried`: the entry's hash is the hash of today. `stale`: the hashes differ, or the row has no test today | rule f of the issue. "The expected bytes changed" is read as "a test of the row changed": it asks the owner too often, never too rarely |
| T5 | The cell "Real light" | `never`; `tried on <date> at <sha8>`; `stale: tried on <date>, a test of this row changed after. Try it again` | the row asks the owner again |
| T6 | `proof.json` | `rows[].light` is `never`, `tried` or `stale` (a string, as today). A new key `rows[].tried`: `{ date, sha }` or `null` | the shape of today holds |
| T7 | An entry for a row that the list does not hold | `npm test` fails (`check-proof.mjs`) | a row id with a typing fault |
| T8 | "Alone in its pull request" | a step in the job `scope` of the pull request workflow: when the diff against the base names `docs/proof/tried.json`, it names no other file. The step reads the diff only | decision 10. Read the job `scope` first: its file and what it has |
| T9 | The rule | a new bullet in `AGENTS.md` "Rules" (535 of 580 words today): "`docs/proof/tried.json` holds the owner's own words only: an entry comes from a `verified_human` answer, by `npm run tried`, alone in its pull request." And its row in `docs/agents/rules.md`: check = the step of T8, with the plant that turned it red; not covered: that the words are the owner's | S18: a changed "Rules" section needs its row, or `npm test` fails. No machine can tell the owner from an agent: each agent uses the owner's GitHub account |
| T10 | The first entry | none. The file starts as `{}` | only the owner's words make an entry |

State rows to write before code: `tried(entry, hashNow)` (never; tried; stale by a changed test; stale by a row with no test; an entry with no `hash`: refused), `rowHash(tests, bodies)` (no test; one; two in the order of the list; the order of the list changes: the hash changes, say so), `alone(files)` (only `tried.json`; `tried.json` and another file; no `tried.json`), `entry(row, words, date, sha, hash)`.

Expected answers: the states from rule f of the issue; the date and the sha from the clock and `git rev-parse` in the action, given to the calculation; the step of T8 seen red in the pull request of a trial branch is not possible in the same pull request (the file is new): the checker runs the script on a made diff.

## Part 5: the 4 pstack skills, vanilla, pinned

The research is done: `research/planning/499-part5-skills.md` (way A). This is the list of decisions for the section.

| # | Question | Decision | Where in the research |
|---|---|---|---|
| K1 | The set | `correct`, `principle-prove-it-works`, `principle-build-the-lever`, `principle-encode-lessons-in-structure`. No `verify` (pstack has none) | section 2 |
| K2 | The pin | `c5c8417aea6bac28da9b9166f85d143f61d2b2ca`. Before the copy: `gh api repos/michael-denyer/pstack-claude/commits/main` and read if the 4 folders or `LICENSE` changed after the pin. If they did: take the new full sha and say so | section 2 |
| K3 | The one script | `npm run skills:update`, no change. The first copy is one command, run once: `DISABLE_TELEMETRY=1 npx -y skills@1.9.0 add michael-denyer/pstack-claude@c5c8417aea6bac28da9b9166f85d143f61d2b2ca --skill correct principle-prove-it-works principle-build-the-lever principle-encode-lessons-in-structure -a universal claude-code -y`. **The full 40 characters: a short sha installs the head with no error** | section 3 |
| K4 | The check with no network | `check-skills.mjs` (in `npm test`): the hash of each locked folder is the `computedHash` of `skills-lock.json` (the method and 3 test vectors are in the README of the tool), and an entry with a `ref` has `ref` = `commit` = 40 hex characters. It covers the 8 bossycode skills too: "never edit them here" gets a check | section 4 |
| K5 | The licence | `.agents/LICENSE-pstack`: the `LICENSE` of the source at the pin, by hand (the tool does not copy it). The check holds its sha256 (`5b1faca8...`, the full value is in section 2) | section 4 |
| K6 | Our rules | not in the copies. A new local file names where our rule wins (the 13 rows of section 5) and at which step each skill applies: the 3 principles do not load by themselves in Codex and are not in the slash menu of Claude Code. Place: one section in an existing agent doc (for example `docs/agents/owner-rules.md` or the skills `build-and-test` and `verify-branch`), not a new skill, unless the plan check says so | section 5 |
| K7 | `AGENTS.md` | the last line becomes: "Skills in `.agents/skills/` are pinned from bossycode and from pstack (`npm run skills:update`). Never edit them here." A pinned skill has no row in the `AGENTS.md` index: a row fails the check | "Surprises" |
| K8 | The proof "unchanged" | the checker compares `git hash-object` of the 7 files with the tree of the pin (network, once), and runs `npm run skills:update` in a copy: the lock must not change | section 4 |

Files: `skills-lock.json`, `.agents/skills/<4>` (7 files), `.claude/skills/<4>` (4 links), `.agents/LICENSE-pstack`, `AGENTS.md`, `scripts/agents/skills.mjs`, `scripts/agents/skills.test.mjs`, `scripts/check-skills.mjs`, the local doc of K6, `plans/499.md`.

Not confirmed (from the research): `skills:update` with a mixed lock (8 entries with no `ref`, 4 with one): run it in the worktree and read `git status` before the commit. Which agent folders the tool writes on this machine.

Order: part 5 shares no code file with parts 2d, 3 and 4. It can go into the queue at any place. Part 4 changes `AGENTS.md` too: take `origin/main` first.

## Added 3 Dec, 02:20 UTC (planner session 15): the Proof tab of the cockpit

Part 4 adds the state of "you tried it" to `proof.json`. In the same pull request `tab` in `scripts/proof-tab.mjs` shows it in the column "Real light" (today: `rows[].light`, always "never"), with its rows in `scripts/proof-tab.test.mjs`.
