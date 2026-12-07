Parent: #391

```mermaid
flowchart LR
  DualWhite[Eurolite Frost 7/11/19/25/26/35-Ch<br/>Warm White + Cold White] --> Comp[channels.rs:820-831<br/>deduplicates by Function::White]
  Comp --> Drop[Cold White dropped<br/>No colour compound]
  Drop --> Eff[effects CellKind<br/>Rgb, Rgbw, Cmy, Level]
  Eff --> Fail[25/26-Ch grid returns NoCell<br/>Amber/UV/Lime/Indigo zeroed]
```

## What happens

| Fixture or corpus slice | Evidence | Actual behaviour |
|---|---|---|
| Eurolite LED Bar-8 Frost `7-Ch` | `crates/rig/src/channels.rs:820-831` | Both Warm White and Cold White map to `Function::White`; `components()` drops the second channel |
| Eurolite `11/19/25/26/35-Ch` and 172 QLC+ modes | `crates/rig/src/channels.rs:835-913` | `colour()` requires 3+ distinct emitter functions, so dual-white heads produce no colour compound |
| Eurolite `25-Ch`, `26-Ch` (its only 4x2 grid modes) | `docs/design/effects.md:208-216`, `281` | Heads have RGB + WW + CW with no dimmer; `CellKind` fails with `NoCell` or drops white channels |
| 782 QLC+ RGBAW / RGBAWUV / RGBL modes | `docs/design/effects.md:214` | `CellKind` supports only `Rgb`, `Rgbw`, `Cmy`, `Level`; Amber, UV, Lime, and Indigo stay zero, and `Rgbw` forces `w = min(r, g, b)` |

`rig::channels::components()` deduplicates emitters by `Function` enum equality, discarding any second white channel in a head (such as Cold White paired with Warm White). Downstream, `docs/design/effects.md` closes colour lowering around four fixed enum variants (`Rgb`, `Rgbw`, `Cmy`, `Level`) instead of operating on arbitrary emitter sets.

## Recommendation

- Preserve every emitter channel in `rig::channels::components()` by channel index instead of deduplicating by `Function`. Distinguish Warm White and Cold White from QXF `Colour` tags or range metadata.
- Emit a white-balance compound for 2-emitter WW+CW heads. Operators can then tune colour temperature without raw faders.
- Generalise `effects` cell lowering over each head's actual emitter list (supporting `Rgba`, `Rgbaw`, `Rgbawuv`, `Rgbl`, and `WwCw`) instead of a closed 4-variant enum.

## Falsifiable check

Lower `Eurolite LED Bar-8 Frost` in `7-Ch`, `25-Ch`, and `26-Ch` modes plus one RGBAWUV fixture from the QLC+ corpus. Both WW and CW channels survive in the lowered compounds, `25-Ch`/`26-Ch` run an effect without `NoCell`, and Amber/UV channels receive non-zero output for warm or violet hues.
