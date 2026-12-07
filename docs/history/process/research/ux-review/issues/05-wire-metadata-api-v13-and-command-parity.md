Parent: #391

```mermaid
flowchart LR
  Rig[rig::channels::lower<br/>computes Compound + Shape] -.discarded.-> Wire[crates/wire/src/library.rs<br/>strips to name + function]
  Wire --> Api12[API_VERSION = 12<br/>still serves legacy Light API]
  Api12 --> Gen[ui/src/engine-api.ts<br/>37 commands]
  Cat[ui/src/controls/commands.ts<br/>103 untyped strings] -.only 14 match.-> Gen
```

## What happens

| Drift or bottleneck | Evidence | Impact |
|---|---|---|
| Lowered metadata stripped from wire | `crates/rig/src/lib.rs`, `crates/wire/src/library.rs:14-60` | `rig::channels::lower` computes `Compound`, `Shape`, `Travel`, and `Follows`, yet the wire API sends only `{ name, function }` |
| `API_VERSION = 12` collision | `crates/wire/src/lib.rs:50`, `ui/src/engine-api.ts:304`, `docs/design/channel-model.md:62` | The legacy light-based API already shipped as v12, colliding with the channel-model v12 plan |
| Command drift in catalog | `ui/src/controls/commands.ts`, `research/ux-review/evidence/param-audit.json` | Catalog lists 103 strings while engine exposes 37 commands. Only 14 match, 23 live commands are absent, and synonyms clash (`Patch`/`AddFixture`, `PutStep`/`SetStepProperty`, `SetBlackoutLatch`/`Blackout`, `SetMixRules`/`SetWhoWins`) |
| Weak parity test | `ui/src/controls/controls.test.mjs` | Checks only the 14-command intersection, letting 89 unverified command strings pass CI |
| Lockstep across 7 files | `crates/engine-core/src/project.rs`, `crates/engine/src/lib.rs` | About 30 pass-through arms make every new command touch 7 files across 5 crates |

Because wire responses drop lowered channel compounds and capability ranges, the UI cannot derive controls from fixture data. Meanwhile, the storyboard catalog has drifted onto a separate command vocabulary from the engine, and `API_VERSION = 12` is already spent on the old schema.

## Recommendation

- Bump `API_VERSION` to `>= 13` in `docs/design/channel-model.md`. Expose lowered `Compound` shapes, `Travel` bounds, `Follows` flags, and range segments on fixture and patch endpoints.
- Generate `ui/src/controls/commands.ts` directly from `ts-rs` (`engine-api.ts`) for all `engine: true` commands, and make `controls.test.mjs` fail CI on any missing or misspelled engine command.
- Route pure non-output commands through one table or sub-enum in `engine-core`. Adding a command then avoids duplicate pass-through arms across `Project::update` and `engine`.

## Falsifiable check

`API_VERSION` for the channel-model schema is `>= 13`; a patch query returns full lowered compounds and range segments for a real fixture; `npm test` fails if any `engine: true` command in `ui/src/controls/commands.ts` is missing from `ui/src/engine-api.ts`.
