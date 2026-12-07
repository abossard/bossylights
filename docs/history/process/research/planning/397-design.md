# #397 design: a step's controls come from the fixture file

Planner, 2026-12-01. The floor for `plans/397.md`, not a script. Lane A. Read with `lanes.md` and `396-design.md`.

**Status:** waiting for #396 slice 2 (`Controls` on the wire) and #393 (colour as a list of emitters).

## The one picture

```mermaid
flowchart LR
  Q["Fixture file"] --> R["rig, in Rust<br/>the only reader of .qxf"]
  R --> C["Controls<br/>colour, position,<br/>choice, level (#396)"]
  C --> K["compile.ts<br/>one table:<br/>control to kit part"]
  K --> E["Step editor<br/>in the catalog"]
  C --> V["rig-viz<br/>its own parser goes"]
  C --> L["Controller lens (#404)"]
```

| Today | After |
|---|---|
| 24 `looks.step.*` rows. 15 of them describe one kind of moving head: Spot and Wash dimmer, one gobo wheel, prism, focus, zoom (`ui/src/controls/rows/looks.ts:326-500`) | 12 rows: the 8 that are about the step itself, the position row, and 3 new ones by kind of control. The instances come from the file |
| Amber, UV, lime, frost, iris, a second wheel, warm and cold white have no control | whatever the file has |
| `research/rig-viz` reads `.qxf` with its own JavaScript parser and knows 6 kinds of fixture | it asks the engine |

## What this ticket is not

| Not here | Where |
|---|---|
| A step that **stores** an amber or a frost value in the engine. Today a step holds a fixed `Light` (intensity, colour, position, zoom, 3 gobos: `crates/engine-core/src/api.rs:14-17`) | #253, looks in refs |
| A Looks screen in the product | after the catalog rows are approved (gate #102) |

The issue's check is "the Looks editor renders a colour picker plus amber, UV and white controls". It is met in the catalog, on the page of the step editor, drawn from real fixture data.

## The table: control to kit part

`ui/src/controls/compile.ts`, a calculation. In: the `Controls` answer of #396. Out: the list of step controls, grouped by cell. This table is the whole compiler and the test.

| Control from the engine | Its parts | Kit part | Row |
|---|---|---|---|
| `Colour` | red, green, blue, or cyan, magenta, yellow, or hue and saturation | the step's swatches, as today: twelve swatches and the wheel (`XY.colour`) | the five `looks.step.colour.*` rows, unchanged |
| | each further emitter: white, warm white, cold white, amber, UV, lime, indigo | one `Fader.percent` under the swatches, named from the file | new `looks.step.colour.part` |
| | two whites only, no colour to mix | one `Fader.percent` per part, no swatches | same row |
| `Position` | pan, tilt | `XY.position`, limited to the travel the file gives | `looks.step.position`, kept. There only when a light has one |
| `Choice` | 2 to 5 choices | `Picker.segments` | new `looks.step.choice` |
| | more choices | `Picker.list` | same row |
| | choices with a picture (gobos) or a colour (colour wheel) | `Picker.pictures` | same row |
| | the picked choice has a band | plus one `Fader` inside the band | same row |
| `Level` | a known function (dimmer, zoom, focus, iris, frost, speed) | `Fader.percent` | new `looks.step.level` |
| | function "other" | `Fader.byte` | same row |
| any guarded control | strobe, haze, sound, macro, reset | as above, in its own group "Guarded", never set by "Set" on the whole step | same rows |

Rows that stay as they are: `looks.step.fixtures`, `.set`, `.clear`, and the five colour rows (`.colour.add`, `.remove`, `.other`, `.wheel`, `.add-other`). They are about the step, not about a fixture shape.

Rows that go (15): `gobo`, `dimmer`, `spin`, `dimmer.part`, `colour.slot`, `gobo.shake`, `spin.direction`, `prism`, `prism.speed`, `focus`, `zoom`, `shutter`, `strobe`, `channel`, `macro`.

Rules that the 15 removed rows carried move into the new rows as states. The plan lists each removed row beside the state that replaces it, so nothing that the owner approved is lost. Two examples. The rule of `looks.step.colour.slot` (#296) becomes a state of `looks.step.choice` for a colour wheel: "a colour from the swatches takes the nearest slot of the wheel, never a split one". "One fader per part: Spot, Wash" (`looks.step.dimmer.part`) is just two `Level` controls named from the file.

## State of one control in a step

```mermaid
stateDiagram-v2
  direction LR
  [*] --> NotSet
  NotSet --> Set: Set (first value)
  Set --> Set: change the value
  Set --> NotSet: Clear
  Set --> [*]: the light leaves the step
  NotSet --> [*]: the light leaves the step
```

| State | Event | Next | Sends | Note |
|---|---|---|---|---|
| not set | Set | set | `SetStepProperty` | first value: the channel's rest from the file. Never a guarded control through "Set" on the whole step |
| set | change the value | set | `SetStepProperty` | one Undo step per drag |
| set | Clear | not set | `SetStepProperty` | another look shows through |
| set or not set | its light leaves the step (`looks.step.fixtures`) | gone | `SetStepFixtures` | |
| set | a patch edit would remove this control (other mode, unpatch) | set, unchanged | none | the patch edit is refused (`LookInUse`, `docs/design/channel-model.md:396`). Never allow and flag |
| not set | the same patch edit | gone | none | the list is compiled again when `Changed` carries `patch` |

## Several kinds of light in one step

| Control | Merged into one when | Else |
|---|---|---|
| `Colour` | always: one picker for every light that has a colour. A further emitter gets its fader when any light has it, and acts on the lights that have it | |
| `Position` | always | |
| `Level` | same known function (dimmer with dimmer) | "other": one per exact label |
| `Choice` | same model and mode, so the same choices | one per model, titled with the model |

## Module edges

| Edge | State |
|---|---|
| `controls` imports the generated types (`data`) | added by #396 slice 1. `compile.ts` needs nothing more |
| `catalog` draws `compile.ts` output with the kit | allowed today |
| The catalog has no engine, so it cannot ask `Controls` | real answers are saved as sample data: a Rust test in `engine-server` writes them (as `engine-api.ts` is written), another run checks them. One more generated file: it changes whenever the lowering changes, so lane A regenerates it in #393 and #395 follow-ups |
| A second reader of `.qxf` anywhere in JavaScript | forbidden from here on. `research/rig-viz/qxf.mjs` and the regexes in `fixture-runtime.mjs:43-76, 204-213, 341-351` go |

## Expected answers, from outside the code

| What | Source |
|---|---|
| The list of step controls for each of the owner's five fixtures, every mode | written by hand from the maker's DMX chart, as in #396. The same table serves both tickets: #396 checks the answer, #397 checks the kit parts |
| Two fixtures no code has seen | one RGBAWUV PAR and one 3-byte RGB strip from the QLC+ corpus, picked by the builder and named in the plan. Expected by hand from their files |
| Which tool another desk shows | QLC+ scene editor on the same file: colour tool, position tool, capability buttons |
| Sizes | 44 px live targets and no overflow at 1024 px wide, as #402 measures them (`ui/src/catalog/catalog.spec.ts:902-913`) |
| rig-viz | the DMX it shows equals the DMX that the engine sends for the same look: its existing check in `research/rig-viz/verify` |

## Slices

| # | Slice | Dark or on | Proves |
|---|---|---|---|
| 1 | `compile.ts`, the sample data from Rust, the table test | dark | every row of the table above, on real fixture data. The two unseen fixtures compile with no new code |
| 2 | Catalog: 15 rows out, 3 rows in, the page of the step editor drawn per sample fixture. `docs/design/controls.md` and `kit.md` regenerated | on, in the catalog. The owner reviews the 3 new rows | every control of every sample is on the page, 44 px, fits 1024 px |
| 3 | rig-viz asks the engine. Three things go: its parser, the 6 kinds in `scene.json` and the 4-byte pixel stride | research only | an RGB PAR and a 3-byte strip render without an error |

Slice 3 changes no product file. `viz-codex` built rig-viz and could take it: the lead's call.

## Risks

| Risk | What to do |
|---|---|
| The owner approved the 24 rows (gate #102). Removing 15 changes an approved catalog | slice 2 ends with the owner's review of the 3 new rows. No product screen uses them before |
| A choice needs its picture or colour | checked on 2 Dec: the model keeps them (`Range.does` in `crates/fixture-library/src/model.rs:269-310`: `Color`, `Colors` for a split, `Gobo` with its picture). The wire must carry them: asked of the #396 slice 2 plan (its `ChoiceItem` had label, byte and band only) |
| A compiled control needs a stable name, for Learn (#405) and for a step's value later (#253) | name it by cell, kind and first channel offset in the mode. Write the rule in the plan. It must not depend on the address |
| The merge rules for mixed lights grow special cases | the table above is all of it. A case it does not cover gets a row, with the owner's word if it changes what a press does |
| The sample data goes stale when lane A changes the lowering | the Rust test fails until it is regenerated. Part of the regenerate step in `lanes.md` |
