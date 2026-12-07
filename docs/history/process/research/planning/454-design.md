# #454 design: the show file carries no version

Planner, 2026-12-02, read on `origin/wip/456` at `5d0ff54` (`main` at `6b5666e` with #456). The floor for `plans/454.md`, not a script. Lane C, after #469. Before #455.

**Rule:** no version, no reader for another shape, no migration. A file that is not in today's shape is `Broken`.

## The one picture

```mermaid
flowchart LR
  subgraph Today
    direction TB
    T1["pass 1: Head<br/>reads only version"] --> T2{"version"}
    T2 -- "above 10" --> TN["Newer"]
    T2 -- "below 10" --> TO["Older"]
    T2 -- "10" --> T3["pass 2: count the looks"] --> T4["pass 3: the whole file"]
  end
  subgraph After
    direction TB
    A3["pass 1: count the looks"] --> A4["pass 2: the whole file<br/>5 keys, an unknown key is Broken"]
  end
  Today --> After
```

| Who | Today | After |
|---|---|---|
| `show-file` writer (`lib.rs:197`) | writes `"version": 10` first | writes 5 keys: `patch`, `groups`, `looks`, `rules`, `modes` |
| `show-file` reader (`lib.rs:292-299`) | `Head`, then `Newer` or `Older` | no `Head`. `File` loses the field (`lib.rs:421-422`) |
| `show_file::VERSION` (`lib.rs:80-82`) | `pub const`, used by 2 test files only | gone |
| `Unopened` (`engine-core/src/show.rs:32-49`) | 8 reasons | 6 reasons: `Newer` and `Older` go |
| `ui/src/engine-api.ts:403` | generated with both | generated again |
| Window (`ui/src/picture.ts:88-89, 135-136`) | decodes both, 2 sentences | both go. 6 sentences stay, unchanged |

## State machine: unchanged

`ShowFile` keeps its 4 states and its table (`engine-core/src/show.rs:4-9`). Only the list of reasons in `LeftAlone { why }` gets shorter. The test at `show.rs:77` uses `Newer` as its example of `LeftAlone`: it takes another reason.

`docs/engine.md:391` (the diagram) says "newer, broken, refused by a check": the word "newer" goes, in the doc first.

## Decision table of `read`, in order (written in `docs/design/show-file-format.md` first)

| # | The text | Today | After |
|---|---|---|---|
| 1 | longer than `MOST_BYTES` | `TooBig` | = |
| 2 | no `version`, or it is 0 or no number | `Broken` | row goes |
| 3 | `version` above 10 | `Newer` | row goes |
| 4 | `version` below 10 | `Older` | row goes |
| 5 | not JSON, `looks` missing or no list | `Broken` | = (now the first parse) |
| 6 | more than `LOOKS` looks | `Refused(TooManyLooks)` | = |
| 7 | an unknown key, a missing key, a bad value | `Broken` | = |
| 8 | a fixture names a mode that `modes` has not | `Refused(NoSuchMode)` | = |
| 9 | a fixture number or light taken | `Taken` | = |
| 10 | a check refused, a group refused | `Refused` | = |
| 11 | a look number twice | `LookTaken` | = |
| 12 | would be written back over the limit | `TooBig` | = |
| 13 | else | read | = |

- A file with a `version` key falls in row 7 through `deny_unknown_fields`. No row of its own in this table and no words for it. Corrected 2 Dec: one test row, "a version key", stays (plan review, mail 85). The checker's plant 2b shows it is the only guard against a reader that ignores the key (mail 110).
- Rows 5 and 6 keep their order: the looks are counted before any other part is decoded.
- The count pass has a second job: it refuses a file written as a JSON list in key order (probe with `serde_json`: "trailing characters"). The `File` struct alone would read that list. So the count pass stays the first parse.

## Edges

No change in `scripts/layers.mjs`. `show-file` exports one name fewer.

**API number:** stays 16. The rule at `wire/src/lib.rs:53-56` asks for a raise when a client of the old number would get a message wrong. Here the engine only stops sending two reasons. The plan says so in one line.

## One landing

About 14 files, most lines removed. No cut gives two halves that both work: the two reasons leave Rust, the generated types and the window together.

| Part | Files | Check by |
|---|---|---|
| Docs first | `docs/design/show-file-format.md` (title, lines 1-9 history, the block at 15-42, line 174, the table at 289-294), `docs/engine.md:391, 407, 408, 435`, `docs/design/ui-states.md:78`, the show file words of `docs/design/tempo-feeds.md:495` and `docs/design/channel-model.md:474` | planner, in the plan |
| Rust | `crates/show-file/src/lib.rs` and `tests/file.rs`, `crates/engine-core/src/show.rs`, `crates/engine-server/src/main.rs:9-11` (doc), `crates/engine-server/tests/show.rs` | an Opus checker |
| Window | `ui/src/engine-api.ts` (generated), `ui/src/picture.ts`, `ui/src/picture.test.mjs`, `e2e/shell.spec.ts:124-213` | `ux-review-2`, then a fresh Fable checker |

## Tests: what goes, what changes

| Where | Today | After |
|---|---|---|
| `show-file/src/lib.rs:554-561` | a newer file with too many looks says `Newer` | goes: the loop above it has both rows (`Broken`, `TooManyLooks`) |
| `show-file/src/lib.rs:699-709` | versions 5 to 10 in a loop, `"version": 10` in the canonical text | one read, the round trip stays |
| `show-file/tests/file.rs:989-1012` | versions 1 to 9 are `Older` | the test goes |
| `show-file/tests/file.rs:483-513` | rows "a newer version", "version 0", "no version" | the three rows go |
| `show-file/tests/file.rs:520-547` | 4 `Broken` rows at lines 7, 7, 5, 5 of the written file | lines 6, 6, 4, 4: the file lost its line 2. The columns stay (14, 25, 16, 155) |
| `show-file/tests/file.rs:339, 361, 387` | `show["version"] == 10`, the key in a literal, a comment "(version 9)" | go |
| `engine-server/tests/show.rs:324-347` | rows "newer", "older"; the key in two literals | rows go, literals lose the key |
| `engine-server/tests/show.rs:522-524` | a newer file is the example of `LeftAlone` | a broken file, with its line and column |
| `engine-server/tests/show.rs:1135-1145, 1279` | the key in literals | literals lose the key |
| `ui/src/picture.test.mjs:117-118, 143, 147` | 2 sentence rows, 2 bad payload rows, "two tags in one object" built from both | rows go. The two-tag row uses two reasons that stay |
| `e2e/shell.spec.ts:127-213` | `Newer.bossylights` with `{"version":999}`, the sentence "newer file format (version 999)" | a broken file with another name. The bytes stay equal to the end: that proof is the point of the test |

## Expected answers from outside the code

| Claim | From |
|---|---|
| the written file has 5 keys | the key table of `show-file-format.md`, changed first |
| the bytes of a small show | a file text written by hand in the test (as `DIMMER` in `tests/file.rs`), and the top-level keys of a written file against the 5 keys of the key table, in order. Corrected 2 Dec: no test opens the block of `show-file-format.md`; its sentence "The test of #199 opens this block" is false (found by `dev-codex-3`, mail 100) |
| the 4 `Broken` rows that stay in `tests/file.rs` | the old line minus 1, the same column. A row that needs another change has a reason in the plan |
| `Broken { line, column }` of each new broken text | counted by hand, the count beside the row. A short text, no `version` key in it |
| the window's 6 sentences | the rows of `picture.test.mjs` that stay, not edited |
| the protected file is never written | `readFile` equals the planted bytes, twice, as today |

## Plants for the checker

| Plant | Must turn red |
|---|---|
| the writer puts `"version": 10` back | the round trip (`read` of `write`) and the test that names the top-level keys of a written file |
| the reader keeps a `Head` pass | a test that reads a file with 5 keys |
| the window accepts an unknown reason | the bad payload table in `picture.test.mjs` |

## Risks

| Risk | What to do |
|---|---|
| `e2e/shell.spec.ts` is also edited by #469 (its waits) and #398 part 4 | #469 lands first, same lane |
| `engine-server/tests/show.rs` is in #415 part 2 (lane B) | never side by side. The second merges `main` |
| `ui/src/engine-api.ts` is generated and #396 part 3 may change it | generate it again after each merge of `main` |
| A plan that keeps a `version` field "ignored", a special word for the old key, or a test "version 10 is refused" | reject: that is a path for another shape |
| A mutant pin that names a removed line | none found in `.cargo/mutants.toml`. The plan checks again at its sha |
| `tempo-feeds.md:495` also says "next API version" | that half is #455's. #454 takes only the show file words |
