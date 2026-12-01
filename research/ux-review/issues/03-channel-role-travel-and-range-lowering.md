Parent: #391

```mermaid
flowchart TB
  QXF[QXF Channel + Ranges] --> Func[fixture-library/function.rs<br/>352 dimmers -> Other 'Intensity']
  Func --> Role[Channel::role() fixes dimmers<br/>for T3 only]
  Func --> Old[capabilities.rs reads raw .function<br/>Follows::NONE, ignores Blackout]
  QXF --> Ranges[63.8% of 108,358 ranges<br/>have does = None]
  Ranges --> Travel[channels.rs:799-817<br/>Tilt stays 0..255 -> motor spins]
  Ranges --> Jump[channels.rs:287-304, 760-795<br/>Strobe/Frost/Haze snap to midpoint]
```

## What happens

| Defect | Evidence | Corpus impact |
|---|---|---|
| Split `Channel::function` vs `Channel::role()` | `crates/fixture-library/src/function.rs:12-36`, `crates/rig/src/capabilities.rs` | 352 real dimmers across 249 QLC+ modes parse as `Other("Intensity")`, get `Follows::NONE`, and ignore Blackout and Master |
| Static `Change::Jump` table | `crates/rig/src/channels.rs:760-795` | `Haze`, `Fan Speed`, `Speed`, `Strobe`, `Prism`, and `Other` channels always snap instead of fading |
| Unbounded `Travel` on mixed Pan/Tilt channels | `crates/rig/src/channels.rs:799-817` | 67 QLC+ modes (including `Stairville Beam Ball` Tilt `0..191` position + `192..255` spin) keep `Travel = 0..255`, so dragging XY past 75% spins the motor |
| Continuous sub-ranges collapsed to static slots | `crates/rig/src/channels.rs:287-304` | Ranges such as `Stroboscope 10..250`, `Prism 131..255`, and `Frost 0..255` lose continuous control and snap to their midpoint; `ActsOn` (427 channels) is dropped |

Note: this is distinct from #357 (reverse or strobe dimmers) and #358 (laser dimmer master/blackout). Here, ordinary dimmer, fog, tilt, and variable-rate ranges lose their metadata at parse and lowering time.

## Recommendation

- Resolve dimmer roles once during QXF parsing. `Channel::function` and `Channel::role()` then agree, and all 352 dimmers obey Blackout and Master.
- Derive `Travel` bounds by excluding trailing `Rotation*`, `Control`, or `Macro` ranges so XY pads stop at the mechanical limit (`0..191` on `Beam Ball`).
- Preserve variable ranges (`min < max` with a ramp or speed capability) as segmented controls (button to select the band, slider to sweep inside `min..max`) instead of midpoint-only slots, and allow continuous fade on `Haze`, `Fan`, `Speed`, and `Frost`.

## Falsifiable check

Parse the QLC+ corpus and `Stairville Beam Ball 15-Ch` / `49-Ch`: zero `Other("Intensity")` dimmer channels remain with `Follows::NONE`, `Beam Ball` Tilt `Travel` ends at `191`, and `Stroboscope 10..250` exposes both mode selection and a `10..250` sweep.
