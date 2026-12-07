# #455 design: the API has no version gate

Planner, 2026-12-02, read on `main` at `6b5666e`. The floor for `plans/455.md`, not a script. Lane C, after #454, #398 slice 4 and #469.

**Owner's answer:** `GET /version` stays and answers a fixed word. Nobody compares a number. The window loses the state "other version". The shell keeps "ours" and "not ours".

## The one picture

```mermaid
flowchart LR
  subgraph Today
    direction TB
    E1["engine<br/>GET /version: 16"] --> S1["shell<br/>same number: adopt<br/>other: wait"]
    E1 --> W1["window<br/>asks, compares,<br/>state other version"]
  end
  subgraph After
    direction TB
    E2["engine<br/>GET /version: one word"] --> S2["shell<br/>the word: adopt<br/>anything else: wait"]
    W2["window<br/>opens the socket,<br/>asks nothing"]
  end
  Today --> After
```

| Who | Today | After |
|---|---|---|
| Engine route | answers `API_VERSION` as text | answers one fixed word. It says "a Bossylights engine holds this port" |
| Shell | compares the number | compares the word. An engine that answers a number is "something else", with no row of its own |
| Window | `check`, then `matched` or `mismatched` | no check. It opens the socket |
| `scripts/up.mjs:6` | probes the route | unchanged, if it reads only the status. The plan says which |
| `wire::API_VERSION`, the line in `ui/src/engine-api.ts` | a number raised by hand | gone |

## State machine of the window (written in `docs/design/ui-states.md` first)

Out: the state `other version`, the events `matched` and `mismatched`, the effect `check`. Start: `connecting [open]`.

| state \ event | opened | lost | retry | garbled | close |
|---|---|---|---|---|---|
| connecting | connected | disconnected [wait] | = | = | closed [shut] |
| connected | = | disconnected [wait] | = | unreadable reply [shut, wait] | closed [shut] |
| disconnected | = | = | connecting [open] | = | closed [shut] |
| unreadable reply | = | = | connecting [open] | = | closed [shut] |
| no address | = | = | = | = | closed |
| closed | = | = | = | = | = |

- `lost` comes from the socket alone. Today it also comes from a `GET /version` without an answer.
- `ui/src/connection.test.mjs` walks all 30 boxes (today 49).
- An engine with other messages shows as `unreadable reply`. That state exists and keeps its words.

## State machine of the shell (`found` and `next` in `shell/src/main.rs`)

| Answer to `GET /version` | `Found` | `next`, this machine | `next`, another machine |
|---|---|---|---|
| none | Nothing | Start | Start |
| 200 and the word | Same | Adopt | Adopt |
| 200 and any other text (a number, empty, a web page) | Other(text) | Wait | Nothing |
| another status | Other("unknown (status)") | Wait | Nothing |
| no status line | Other("unknown") | Wait | Nothing |

`next` keeps its four rows. Only the test for `Same` in `found` changes. The stderr line and `docs/engine.md` ("Port held") lose "another API version".

## Edges

| Edge | Today | After |
|---|---|---|
| `shell` to `wire` (`scripts/layers.mjs:32`, "knows the API version it speaks") | for `API_VERSION` | stays, for the word: one constant in `wire`, read by the server and the shell. The comment in `layers.mjs` changes. No second copy of the word in the shell |
| `ui` to the generated types | imports `API_VERSION` | the import goes with the check |

## Slices, each lands alone

| Slice | What | Files | Check by |
|---|---|---|---|
| 1 | the window asks nothing: the table above, the state and its words go | `docs/design/ui-states.md`, `ui/src/connection.ts`, `engine.ts`, `connection.test.mjs`, `e2e/status.spec.ts` | `ux-review-2`, then a fresh Fable checker (the real app) |
| 2 | the word: route, shell, the constant and the generated line go | `crates/wire/src/lib.rs`, `ui/src/engine-api.ts` (generated), `engine-server/src/lib.rs`, `tests/api.rs`, `tests/scenarios/wire/health_on_the_wire.rs`, `shell/src/main.rs`, `e2e/shell.spec.ts`, `scripts/layers.mjs`, `scripts/verify.test.mjs`, `docs/engine.md`, `docs/design/tempo-feeds.md` | an Opus checker |

Slice 1 first: after it nothing in `ui/` reads the number, so slice 2 can remove it.

## Expected answers from outside the code

| Claim | From |
|---|---|
| the 30 boxes of the window | the table above, in `ui-states.md` before code |
| the 5 rows of `found` | the table above |
| "something else holds the port" in `e2e/shell.spec.ts` | the test's own HTTP server answers a text that is not the word. Today it answers another number |
| adopt still sends light | the test "kill the shell: the engine keeps sending, a new shell adopts it" checks the DDP bytes |

## Risks

| Risk | What to do |
|---|---|
| An engine left from an earlier build holds the port. The shell adopts it. Today it is refused only when the number was raised between the two builds | one row in `docs/engine.md` under "Port held": the shell adopts every Bossylights engine. No gate, no build id |
| `scripts/up.mjs` may read the body of the probe | read `up.mjs` in the plan. If it reads the body, it compares the word |
| `crates/engine-core/src/api.rs` names the version in a comment | words only, no code in the real-time core changes. If the plan finds code there, the planner reads it |
| `e2e/shell.spec.ts` is also edited by #469 (its waits) | #469 lands first, same lane |
| `ui/src/engine-api.ts` is generated and #454 changes it too | after each merge of `main` generate it again |
| #442 (the window says who holds the port) has a row E1 "another Bossylights engine (version v)" | after #455 the window asks nothing and an engine of another build is adopted. #442 goes after #455, its row E1 folds into E2: the window learns "not ours" from the shell (`window_engine`). Told to the lead (mail 878) |
| A catalog page that shows "other version" | none found by name in `ui/src/catalog`. The plan checks `status` pages by their frames and removes the frame if there is one |
