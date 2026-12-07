Parent: #391

```mermaid
flowchart TB
  Open[User opens Bossylights.app] --> Shell[shell/src/main.rs:274-281<br/>launches bossylights-engine<br/>no --fixtures, no --show, 4 universes]
  Shell --> Empty[Empty fixture shelf<br/>Show lost on restart<br/>Garage rig needs 5 universes]
  Shell --> Ver{Engine API<br/>version match?}
  Ver -- No --> Dead[640x420 window shows<br/>other_version with 0 buttons]
  Open2[User opens app a second time] --> Exit[Single-instance exits silently<br/>without focusing existing window]
```

## What happens

| Cold-start gap | Evidence | User impact |
|---|---|---|
| No bundled fixture shelf | `shell/src/main.rs:274-281` | Launches `bossylights-engine` with only `--listen`, omitting `--fixtures`; a new user has zero fixtures to patch |
| No persisted show by default | `shell/src/main.rs:274-281` | Omits `--show`; all patching and looks vanish silently when the engine stops |
| Default universe cap is 4 | `crates/engine-server/src/main.rs`, `research/rig-viz/scene.json` | Owner's real garage rig uses 5 universes (1 DMX USB + 4 DDP), exceeding the cold-start default |
| Version mismatch with no recovery | `shell/src/main.rs:230-245`, `research/ux-review/shots/01-product-boot.png` | When another engine version listens on port 4420, the `640x420` window displays `other_version` with zero recovery buttons |
| Silent second launch | `shell/src/main.rs` | Opening the desktop app while a window is hidden or minimized exits without focusing the running window |

Note: this complements #378 (README/runbook) and #373 (reconnect banner) by fixing the real Tauri binary launch path in `shell/src/main.rs`.

## Recommendation

- Bundle the Apache-2.0 fixture library inside the desktop app resources and pass `--fixtures <bundled-dir>` plus a default OS app-data `--show <path>` from `shell/src/main.rs`.
- Raise the default limit of universes (or grow them dynamically on output or patch creation) so a garage rig with 5 universes works out of the box.
- Add explicit recovery actions to the `other_version` screen (restart engine to match this app, or quit) and focus the existing window on second launch.

## Falsifiable check

Install and launch the packaged desktop app on a clean machine with no CLI flags. Searching for fixtures returns results immediately, a patched fixture survives restarting the engine, universe 5 is patchable, and an API version mismatch presents a working recovery button.
