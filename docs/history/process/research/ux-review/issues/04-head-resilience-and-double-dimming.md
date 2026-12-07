Parent: #391

```mermaid
flowchart LR
  Eurolite32[Eurolite Frost 32-Ch<br/>Head 11 lists ch 32] --> Read[fixture-library/read.rs:334-364<br/>HeadPastEnd refuses whole file]
  Eurolite33[Eurolite Frost 33-Ch<br/>same 1-based shift] --> Silent[Accepted silently<br/>Frost driven as Pixel 11 Blue]
  Beam49[Beam Ball 49-Ch<br/>global dimmer + 12 head dimmers] --> Double[Has::dimmer scales both<br/>50% x 50% = 25% light]
```

## What happens

| Defect | Evidence | Corpus impact |
|---|---|---|
| Hard refusal on one broken `<Head>` index | `crates/fixture-library/src/read.rs:334-364` | Owner's `Eurolite LED Bar-8 Frost` (`32-Ch`) fails to load (`HeadPastEnd { head: 11, channel: 32, mode_channels: 32 }`), blocking all 8 modes in that file |
| Undetected off-by-one shift in `<Head>` | `Eurolite Frost 33-Ch` in `evidence/fixture-corpus-garage.txt` | Channel 32 exists in `33-Ch`. The same bug loads without warning and binds `Frost` as Pixel 11 Blue |
| 2D `<Layout>` dropped when width x height != heads | `crates/fixture-library/src/read.rs:365-395` | 442 of 891 multi-head modes (49.6%), including `Stairville Beam Ball 15-Ch`, lose their 2D layout |
| Master dimmer + per-head dimmer double-dimming | `crates/rig/src/lib.rs:254-267`, `395-408` | 367 QLC+ multi-head modes (including `Beam Ball 49-Ch` and `Eurolite 19-Ch`) scale both global and per-head dimmers, producing 25% light at 50% intensity |

A single typo in one QLC+ mode's `<Head>` tag rejects the entire fixture definition across all valid modes, while an identical off-by-one shift in a 33-channel mode silently corrupts DMX output. Separately, multi-head fixtures suffer squared brightness scaling when they carry both a master dimmer and per-head dimmers.

## Recommendation

- Quarantine malformed `<Head>` tags per mode (degrading that mode to flat channels with a structured warning) instead of rejecting the entire `.qxf` file, and validate that head channels match emitter/dimmer roles to flag shifted heads (catching `33-Ch` binding `Frost` into a pixel head).
- Retain partial or non-rectangular `<Layout>` hints with explicit cell counts instead of discarding 49.6% of multi-head grids.
- In fixtures with both a fixture-wide dimmer and per-head dimmers, hold the fixture-wide dimmer open (at full) while dimming per head, or bind Master only once per light path so 50% produces 50% output.

## Falsifiable check

Load `Eurolite LED Bar-8 Frost.qxf` and `Stairville Beam Ball.qxf`: `Eurolite` loads all valid modes with a warning on `32-Ch`/`33-Ch`, `Frost` is never bound as a Blue emitter, `Beam Ball 15-Ch` keeps its layout, and setting `Beam Ball 49-Ch` to 50% sets its master dimmer to 255 and head dimmers to 128 (or vice versa), never both to 128.
