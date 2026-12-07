# #499 design: the proof table, written by CI

Planner (ninth session), 2026-12-02, facts read on `origin/main` at `0edaef9`. The floor for `plans/499.md` on `wip/499`. The planner builds this ticket itself (owner order, relayed by the lead, mails 223 and 225).

**Status:** plan only. No worktree, no code. Next: copy this file to `plans/499.md` in `../wip-499`, an Opus `checker` reads it ("plan ok" or gaps), then slice 0.

## The one picture

```mermaid
flowchart LR
  L["requirements.md<br/>rows r-* and f-*"] --> S["scripts/proof.mjs<br/>a calculation"]
  T["Tests name a row<br/>Playwright tag, Rust comment"] --> S
  R["Results of the run<br/>Playwright JSON"] --> S
  P["Byte plant run<br/>which tests go red"] --> S
  O["tried.json<br/>the owner's trials"] --> S
  S --> M["proof.md and proof.json"]
  M --> B["branch proof<br/>one page for the owner"]
  M --> J["job summary"]
```

No agent writes a cell. An agent writes only a row name at a test, and CI checks that the name exists.

## Decisions, each with the reason

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Where is the list of rows | `docs/plan/requirements.md`: 12 `r-*` and 69 `f-*` ids. No second list | the ids are the map ids of the issues, so a grey row is already a piece of the work order. One source (pstack `correct`: no hand-synced lists) |
| 2 | Which tests must name a row | Playwright `e2e/*.spec.ts` (22 tests) and Rust `crates/engine-server/tests/scenarios/**` (about 70). Not the catalog suite, not unit tests | these are the tests that run a real engine. The other engine-server tests can follow in a later ticket |
| 3 | How a test names its row | Playwright: `tag: "@f-panic"`. Rust: a line `// proves: f-panic` directly above the test attribute | the name sits at the test. Playwright JSON carries tags; libtest carries names only, so the script reads the Rust source |
| 4 | A test with no fitting row | add the row to `requirements.md` in the same change, in user words, and list it in the pull request text for the owner. No "internal" escape row | an escape row would hide tests |
| 5 | Levels | engine = a Rust scenario test. app = a Playwright test of `e2e/`. light = the owner's entry in `tried.json` | from where the test lives, no second tag |
| 6 | Rule d, "bytes checked" | not a claim in a comment. A plant run: CI applies one known-bad patch to each adapter (DDP, DMX USB Pro: each byte inverted on send), runs the test set, and records which tests go red. A test that stays green under the plant checks no bytes | deterministic, and it is the control that `principle-build-the-lever` asks for. The patch is applied in the CI copy only and never lands |
| 7 | Rule e, "seen red at" | the sha of the last plant run in which the test went red. Not the first red commit of history | no file records a first red sha today (searched), and a past claim cannot be proven again. This differs from the issue text: say so in the plan and to the lead |
| 8 | Cell states | grey: no test. half: a test passes, bytes not seen red. green: passes and seen red under the plant. For light: tried, stale, never | honest before slice 3 lands: no row is green by words alone |
| 9 | Rule f, stale | `tried.json` holds for each row the date, the sha and a hash of the bodies of the row's tests. The hash differs: stale | "expected bytes changed" is read as "the test changed". It asks the owner too often, never too rarely |
| 10 | Who writes `tried.json` | only from the owner's own words: a `verified_human` answer of `tuios ask-human`, quoted in the commit. A pull request that changes it changes no other file (CI check) | every agent uses the owner's GitHub account, so CI cannot tell the owner from an agent. This is a rule with a weak check: it shows grey in the rules table. Tell the owner |
| 11 | Where the owner sees it | CI on `main` pushes `README.md` (both tables) to a branch `proof`. One link, in the cockpit. Also the job summary | a workflow must not push `main`, and the cockpit artifact cannot be written by CI. Needs `contents: write` for this one job |
| 12 | The rules table | `docs/agents/rules.md`: one row for each bullet of `AGENTS.md` "Rules", with the path of the check that enforces it, or none. The script fails on a rule with no row, a row with no rule, and a path that does not exist or is not run by `npm test` | pstack `correct`: a table that pairs each rule with what enforces it |
| 13 | pstack skills | 4 entries in `skills-lock.json` with source `michael-denyer/pstack-claude`, pinned at one commit (`c5c8417` on 2 Dec), by the `skills` CLI the repo uses (`npm run skills:update`). `.agents/LICENSE-pstack` (MIT, both copyright lines) and the rows of `NOTICE-skills.md` for the 4 | pinned skills are exempt from `check-skills.mjs`, so no edit is needed: vanilla. The 4 have no link outside their folder. None writes `verify` |

## Slices, each lands alone

| Slice | What | Files | Check by |
|---|---|---|---|
| 0 | #484: mail from the watch pane, or text that starts `crew-watch:`, is never a request. The 3 real status mails of 2 Dec are rows, red first (`verify all 7 suites pass`, `verify=green`, the hand-over mail). Then crew-watch starts again | `scripts/agents/crew-watch.mjs` (`reviewRequests` gets `self`; `NOT_ASKS`), `crew-watch.test.mjs` | Opus checker |
| 1 | The list reader, the row names at the tests, the check "no test without a row, no unknown row", the table with levels and test names (states grey and half). `npm test` runs the check. CI writes the job summary | new `scripts/proof.mjs` (calculations), `scripts/write-proof.mjs` (action), `scripts/proof.test.mjs` (tables), `e2e/*.spec.ts` (tags), `scenarios/**/*.rs` (comment lines), `docs/plan/requirements.md` (new rows), `package.json`, `playwright*.config.ts` (JSON reporter beside the default) | Opus checker; it takes 15 tests at random and judges each row name |
| 2 | The page: the job on `main` pushes both tables to the branch `proof`. The rules table | `.github/workflows/ci.yml` (one job, `push` to `main` only), `docs/agents/rules.md`, `scripts/proof.mjs` | Opus checker |
| 3 | The plant run: two patches, a workflow like `mutants.yml` (nightly and by hand), the red set as `seen-red.json` on the branch `proof`. Cells turn green | `proof/plants/*.patch`, `.github/workflows/proof-plants.yml`, `scripts/proof.mjs` | Opus checker: a third patch that changes no byte must turn no test red |
| 4 | `tried.json`, the stale rule, the check "this file alone in its pull request" | `docs/proof/tried.json`, `scripts/proof.mjs` | Opus checker |
| 5 | The 4 pstack skills, the licence files, the line in `AGENTS.md` | `skills-lock.json`, `.agents/skills/<4>`, `.claude/skills/<4>`, `.agents/LICENSE-pstack`, `AGENTS.md` | Opus checker: the copies equal the source at the pin, byte by byte |

Slice 0 is first because crew-watch is stopped. Slices 1 to 4 are scripts and tests only: no product code, no engine code, no `scripts/layers.mjs` edge.

## Tables to write before code (each becomes a test table)

| Table | Rows |
|---|---|
| `rows(text)`: the list from `requirements.md` | an `r-*` table row, an `f-*` bold line, a line with no id, a repeated id (refused) |
| `named(source)`: the row names of one test file | Playwright tag, two tags, no tag; Rust comment above `#[test]`, above `#[tokio::test(...)]`, with another attribute between, no comment, a comment two lines up (not counted) |
| `problems(rows, tests)` | a test with no row, a row name not in the list, a test in a file outside the set (ignored) |
| `cell(tests, results, seenRed)` | no test; passed; skipped (counts as no test); passed and seen red; seen red in a run older than the test's hash (half again) |
| `tried(entry, hashNow)` | never; tried and same hash; tried and other hash |
| `ruleRows(agentsText, rulesText, files)` | rule and row; rule with no row; row with no rule; path missing; path not in `npm test`; "none" |

## Expected answers, from outside the code

| Claim | From |
|---|---|
| the rows | `requirements.md` as the owner approved it |
| which test belongs to which row | the builder's reading, sampled by the checker |
| a test checks bytes | the plant run, not the test's text |
| the copies of the skills | the source repository at the pinned commit |

## Risks

| Risk | What to do |
|---|---|
| The Rust source scan misses a test (macros, `include!` in `routes/`) | the set is `scenarios/` only, where each test is a plain function. The check compares the count of scanned tests with `cargo test -- --list` (`RUSTC_BOOTSTRAP=1`, as `scripts/mutants-reach.mjs` does) |
| One coarse row (`f-usbdmx`) turns green by one test | the cell lists its tests by name. Finer rows are a later ticket |
| The JSON reporter changes what `npm test` prints or returns | the default reporter stays first; a row in the plan compares the exit code and the pass count before and after |
| A plant makes a test hang, not fail | a hang guard is 60 s (#415); the plant job has its own time limit and counts a timeout as red only when the text starts with "hang:" |
| The branch `proof` grows | the job pushes one orphan commit each time (force-push of that branch only, by the workflow) |
| About 90 tests get a row name by judgment | slice 1 may land in two parts: Playwright first, Rust second |
| `skills update` moves the pin of bossycode too | run it for the 4 new entries only, or read the diff of `skills-lock.json` before the commit |

## Not in this ticket

- A row name for unit tests and for the other engine-server tests.
- `create-verification-skill`, `statechart`, TLA+: a later ticket, with a reason.
- A check that proves each rule check can fail (the plants of the `checker` do this for each landing).
