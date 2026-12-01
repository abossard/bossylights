Parent: #391

```mermaid
flowchart LR
  User[Owner sets up real garage rig] --> InOut[In/Out catalog rows/inout.ts<br/>no IP, port, RGBW, spans, USB picker]
  User --> Add[Add lights wizard<br/>requires fixture to flash]
  Add --> Hazer[Stairville Hz-200 hazer<br/>cannot blink]
  Add --> Race[Step 4 sends AddFixture + Identify<br/>Identify on fast talk queue<br/>overtakes AddFixture on worker queue]
```

## What happens

| Workflow gap | Evidence | User impact |
|---|---|---|
| `In/Out` omits real transport fields | `ui/src/controls/rows/inout.ts`, `crates/outputs/src/` | Catalog lacks controls for DDP IP/port, `RGB`/`RGBW` format, spans for strips, a DMX USB picker, and Art-Net/sACN target or rate |
| `Add lights` requires physical flashing | `ui/src/controls/rows/patch.ts`, `ui/src/controls/machines.ts` | Blocks preparing a show offline before arriving at a venue, and traps non-light fixtures like `Stairville Hz-200` (haze never blinks) |
| Missing universe and batch count | `ui/src/controls/rows/patch.ts` (`addLights`) | No universe selector and no count/stride input when patching 4 identical fixtures in a row |
| Queue race on `AddFixture` + `Identify` | `crates/engine-server/src/lib.rs:514-530`, `623-630`, `ui/src/controls/rows/patch.ts` | `AddFixture` queues on the slower `worker` path while `Identify` runs at once on the `talk` path. Step 4 `Identify` can overtake `AddFixture` and miss the new light |

Note: this extends #221 (Add lights) and #211 (Art-Net/sACN) with concrete transport fields and a verified race in the server queues.

## Recommendation

- Specify per-protocol transport forms in `rows/inout.ts` matching `crates/outputs`: DDP (IP, port, pixel order, channel span), DMX USB (discovered port list + reconnect), and Art-Net/sACN (universe map, unicast/broadcast target, frame rate).
- Allow skipping the flash check in `Add lights` (default skipped for haze/control fixtures and offline mode), and add universe plus count/auto-address fields.
- Run `Identify` only after `AddFixture` completes, using either an atomic `PatchAndIdentify` reply or awaiting the `AddFixture` ACK in the UI. The `talk` queue then cannot race ahead of the edit worker.

## Falsifiable check

Configure 1 DMX USB adapter and 4 DDP WLED strips entirely through the `In/Out` catalog fields; patch a `Stairville Hz-200` offline without flashing; and run 50 consecutive `AddFixture` + `Identify` calls under load with zero out-of-order refusals.
