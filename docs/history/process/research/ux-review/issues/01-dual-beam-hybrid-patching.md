Parent: #391

```mermaid
flowchart LR
  QXF[Varytec Hero 140 2in1<br/>16-Ch / 23-Ch, 0 Heads] --> Rig[rig/capabilities.rs<br/>groups all channels as light 0]
  Rig --> Mix[Wash RGBW + Spot Wheel<br/>share one light]
  Mix --> Bypass[bypass() checks white slot<br/>finds adds = true]
  Bypass --> Refused[Refusal::Unsupported<br/>Patch blocked]
```

## What happens

| Fixture or corpus slice | Evidence | Actual behaviour |
|---|---|---|
| Varytec Hero Spot Wash 140 2in1 `16-Ch`, `23-Ch` | `crates/rig/src/capabilities.rs:74-87`, `348-359` | Refused at patch time (`Unsupported { light: 1, property: Colour }`) |
| Varytec Hero Spot Wash 140 2in1 `12-Ch` | `crates/rig/src/lib.rs:254-267` | Spot dimmer, Wash dimmer, and CTO merge into one `Intensity` writer |
| QLC+ corpus (1,782 `.qxf` files) | `research/ux-review/evidence/fixture-corpus-qlcplus.txt` | 110 hybrid colour-wheel modes and 336 multi-dimmer modes hit this shape |
| Channel-model lowering | `crates/rig/src/channels.rs:146-179` | Partitions strictly by QXF `<Head>`, so modes with zero `<Head>` collapse into head 0 |

Real dual-beam fixtures (such as Spot + Wash movers) often omit `<Head>` tags in QLC+ files. Both `rig` v11 and `channels::lower` in T3 group all channels into head 0. Because head 0 then contains both additive RGBW emitters (Wash) and a subtractive colour wheel (Spot), `capabilities.rs` looks for a colour-wheel bypass, rejects a white slot on an additive light, and refuses the fixture. In `12-Ch`, both dimmers bind to light 0 and move together.

## Recommendation

- Keep every channel independent in the channel-model lowering instead of rejecting colour wheels that coexist with RGBW emitters.
- Expose a colour wheel as its own `Slot` compound alongside any `Rgb`/`Rgbw` compound in the same head, and rest it at its open/white slot only when its own beam is unused.
- Split multi-dimmer or multi-beam channels when a QXF file omits `<Head>` (or allow independent dimming per emitter group) instead of tying unrelated beams to one intensity value.

## Falsifiable check

Patch `Varytec Hero Spot Wash 140 2in1` in `12-Ch`, `16-Ch`, and `23-Ch` modes. Every mode patches without `Refusal::Unsupported`, Spot and Wash dimmers move independently, and the Spot colour wheel stays selectable while Wash RGBW mixes colour.
