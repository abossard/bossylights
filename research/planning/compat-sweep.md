# Compatibility and versioning already built on `main`

Planner, 2 Dec, read on `origin/main` at `33e7afb`. Owner rule: nobody uses the software yet, so no compatibility and no versioning (`docs/agents/owner-rules.md:19`, since 21 Nov; said again on 2 Dec).

```mermaid
flowchart LR
  F["Found on main"] --> A["A. Show file version<br/>constant, key, Older, Newer"]
  F --> B["B. API version gate<br/>GET /version, 'other version'"]
  F --> C["C. Fallbacks for old files<br/>beams default, Saved, one gobo"]
  F --> D["D. Docs that promise or rule it"]
  F --> E["E. Old labels<br/>v11 in names and comments"]
  A --> TA["ticket A"]
  B --> TB["ticket B<br/>owner decides one point"]
  C --> TC["ticket C"]
  D --> TC
  E --> TC
```

How it was read: three search agents, one per area, on `origin/main` only. The planner re-read the rows marked **checked**. Every other row is an agent's finding with its line, not re-read.

## Proposed removal tickets

| Ticket | Removes | Size | Lane, and what it collides with |
|---|---|---|---|
| A | the show file has no version: no `VERSION`, no `version` key, no `Older`, no `Newer`. A file in another shape is `Broken` | M | C (`show-file`, app messages: `Unopened` loses two variants). After #395 slice 1 and #398 slice 3: both edit `show-file` and `tests/show.rs` |
| B | the API has no version gate: no `API_VERSION` compare, no "other version" state | M to L | B and C (`wire`, `engine-server`, `shell`, `ui/src/connection.ts`). After #396 slice 2 and #398 slice 4. **One point for the owner, below** |
| C | fallbacks for old files, the docs that promise them, old labels | S | A (`fixture-library`, `rig`, `engine-core/src/api.rs`), docs. Any quiet moment |

**The point in B for the owner.** `GET /version` does two jobs. It compares versions, and it tells the shell and `npm run up` that the thing on the port is a Bossylights engine (`shell/src/main.rs:452-475`, `scripts/up.mjs:26`). The second job must stay in some form.

| Option | |
|---|---|
| **A (recommended)** | the route stays and answers a fixed word. Nobody compares a number. The UI state "other version" goes, the shell keeps "ours" and "not ours" |
| B | the route and the compare stay as the one check that two halves of one build talk to each other. Only the rule "raise it with every change" goes |

## A. The show file version

| Where | What |
|---|---|
| `crates/show-file/src/lib.rs:80-82` | `VERSION = 9`, "raise it with every change" |
| `crates/show-file/src/lib.rs:195-198, 384-388, 421-422, 15, 38` | the `version` key is written, read first (`Head`), kept as a field |
| `crates/show-file/src/lib.rs:292-299` | `read` refuses a file as `Newer` or `Older` |
| `crates/engine-core/src/show.rs:37-40, 76-78` | `Unopened::Newer`, `Unopened::Older` (generated into `ui/src/engine-api.ts:347`) |
| `ui/src/picture.ts:79, 88-89, 135-136`, `picture.test.mjs:117-118, 143, 147` | the window decodes and words "older file format", "newer file format" |
| `crates/engine-server/src/main.rs:9-11` | the process doc: a newer file is left alone |
| Tests: `show-file/tests/file.rs:930-953, 427-448, 283, 305, 331`, `show-file/src/lib.rs:660-718, 560-569`, `engine-server/tests/show.rs:322-343, 518-520`, `e2e/shell.spec.ts:102-124` | versions 1 to 8 refused as older, `VERSION + 1` as newer, "version 7 with manual end" |
| Docs: `docs/design/show-file-format.md:1-9, 15, 23, 40, 287-292`, `docs/engine.md:382-383`, `docs/design/ui-states.md:78` | the version history, "Older, newer and broken files" |

## B. The API version gate

| Where | What |
|---|---|
| `crates/wire/src/lib.rs:48-51` **checked**, `:348`, `ui/src/engine-api.ts:349` | `API_VERSION = 14`, "a client that speaks another version does not talk to the engine" |
| `crates/engine-server/src/lib.rs:14, 155-158` | the route `GET /version` |
| `ui/src/engine.ts:6, 66-71`, `ui/src/connection.ts:8-14, 33-46` **checked**, `:50-52, 64-68` | the UI asks, compares, and holds the state "other version" |
| `shell/src/main.rs:8-13, 41-46, 72-77, 341-352, 394-396, 452-475`, `shell/Cargo.toml:20` | the shell compares: same is adopt, other is "not ours" |
| Tests: `ui/src/connection.test.mjs:8, 28-34, 64-77`, `e2e/status.spec.ts:58-69`, `e2e/shell.spec.ts:415-417`, `shell/src/main.rs:533-550`, `engine-server/tests/api.rs:733-735`, `tests/scenarios/wire/health_on_the_wire.rs:1076` | "other version" shown, the number pinned to 14 |
| Docs: `docs/engine.md:116, 355`, `docs/design/ui-states.md:15-49` | "Version 14", the state `other_version` |

## C. Fallbacks, docs, labels

| Where | What | Sure |
|---|---|---|
| `crates/fixture-library/src/model.rs:50-57` **checked**, `tests/beams.rs:216-227`, `show-file/tests/file.rs:219-238` | `Mode.beams` may be missing: "older show files omit them" | yes |
| `crates/engine-core/src/api.rs:18-27` **checked**, `:416-424`, `lib.rs:49-50`, `wire/src/lib.rs:190, 299`, `ui/src/engine-api.ts:191` | `Saved`, a step row "also read from earlier show files", exported to the UI, used by no UI code | yes |
| `crates/rig/src/capabilities.rs:208-233` **checked**, `rig/src/lib.rs:58` | `shows_one_gobo`: the check "of a show file before version 4". No caller | yes |
| `crates/engine-server/tests/scenarios/wire/who_wins_on_the_wire.rs:355-365` | a test that the removed `manual_end` field is refused | yes |
| `crates/engine-core/src/api.rs:333-335, 446-466`, `model/light.rs:114`, `ui/src/picture.ts:55` | `swatches` and `gobos` may be missing; `Row<S>` is generic for one type | unsure: may be the current sparse shape |
| `crates/fixture-library/tests/ranges.rs:420-432` | a round trip of "Random" as "old saved modes carry" it | unsure |
| Docs: `docs/design/channel-model.md:174, 417, 433, 439, 460, 467, 469, 472` | "v11 stays on the wire until T7", "an old file is a refusal case in the tests", "the one `/version` bump" | yes |
| Docs: `docs/design/tempo-feeds.md:136, 138, 530`, `docs/plan/requirements.md:45`, `docs/design/modules.md:95, 102` | "take the next show file version", "versioned", "migration" | yes |
| Labels: `crates/engine/src/lane.rs:93, 98`, `front.rs:45, 215`, `engine-core/src/channel.rs:333-334`, four `engine-server` test names, `show-file/src/lib.rs:754`, `engine-server/tests/show.rs:764-769` (`legacy_limit`), `ui/src/catalog/storage.ts:6` (`.v1`) | "v11" and "legacy" in names and comments, no behaviour | yes |

## Left alone, on purpose

| What | Why |
|---|---|
| `docs/history/*`, `plans/*.md` | records of what was built |
| QLC+ file format words ("legacy `Res`"), Art-Net and DDP version fields | another maker's format |
| The light commands (`SetIntensity`, `SetColour`) and the interim brightness rule until #253 | today's API, not an old one. #253 replaces it |

## From now on

Every plan and landing review rejects a compatibility path, a migration, a version gate and "keep the old one working", and says so. Until tickets A and B land, a builder raises the existing numbers as the code asks (#396 slice 2: API 15; #395 slice 1: API 16, show file 10). That is no reason for or against anything.
