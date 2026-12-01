Parent: #391

```mermaid
flowchart LR
  Shape[rig::channels::Shape<br/>Byte, Word, Xy, Rgb, Rgbw,<br/>Rgba, Cmy, Components, Slot] -.not used.-> Looks[ui/src/controls/rows/looks.ts<br/>24 static looks.step.* rows]
  Looks --> Only[Hardcodes Spot/Wash dimmer<br/>and 1 gobo wheel]
  RigViz[research/rig-viz/scene.json<br/>6 hardcoded fixture kinds] --> Crash[fixture-model.mjs throws on<br/>any unseen fixture type]
```

## What happens

| Surface | Evidence | Hardcoded assumption |
|---|---|---|
| Catalog for Looks steps | `ui/src/controls/rows/looks.ts`, `evidence/param-audit.json` | Defines 24 fixed `looks.step.*` rows modelling one moving-head stereotype (`dimmer.part` fixed to Spot/Wash, single gobo wheel) |
| Missing real fixture controls | `ui/src/controls/rows/looks.ts`, `evidence/fixture-corpus-qlcplus.txt` | No generated controls for Amber, UV, Lime, Indigo, Frost, Iris, CTO, dual-white balance, multi-head selector, or second gobo/prism wheels |
| Duplicate JS QXF parser in `rig-viz` | `research/rig-viz/fixture-runtime.mjs:43-76`, `204-213`, `341-351` | Classifies channels with English regexes (`spot`, `wash`, `/\bUV\b/i`) separate from Rust `fixture-library` |
| Closed geometry and pixel stride in `rig-viz` | `research/rig-viz/scene.json:35-236`, `fixture-model.mjs:391-401`, `pixels.mjs:45-55` | Hardcodes 6 `kind` strings and 4-byte `RGBW` pixel stride (`i * 4`); throws `Unknown fixture geometry` on an unseen RGB PAR or 3-byte RGB strip |

`AGENTS.md` requires every control to come from fixture metadata with zero fixture shape assumed. Both the storyboard catalog (`rows/looks.ts`) and `rig-viz` hardcode fixed fixture types instead of compiling controls and preview primitives from lowered `rig::channels::Shape` data.

## Recommendation

- Replace the 24 static `looks.step.*` rows in the catalog spec with a deterministic compiler from `rig::channels::Shape`: `Rgb`/`Rgbw`/`Rgba`/`Cmy`/`Components` -> colour/emitter picker, `Xy` -> 2D pad, `Slot` -> named buttons (plus sweep slider on variable ranges), `Byte`/`Word` -> fader, grouped automatically by head.
- Drive `rig-viz` from the same lowered fixture metadata exported by Rust `fixture-library`/`rig`, deriving 3D primitives (yoke for `Xy`, emitter meshes per head, pixel stride from channel order, fog volume for haze) with no closed `kind` enum.

## Falsifiable check

Patch an unseen `.qxf` fixture (such as an RGBAWUV PAR or 3-byte RGB WLED strip) with zero custom UI or `rig-viz` code: the Looks editor renders a colour picker plus Amber/UV/White controls from metadata, and `rig-viz` renders the fixture without throwing.
