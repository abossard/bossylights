Parent: #391

```mermaid
stateDiagram-v2
  [*] --> Saved: --show path writable
  [*] --> None: no --show flag
  Saved --> LeftAlone: file unreadable or newer schema
  Saved --> NotSaved: disk full or permission error
  LeftAlone --> LeftAlone: autosave stays off until restart
  NotSaved --> NotSaved: autosave stays off until restart
```

## What happens

| Failure point | Evidence | User impact |
|---|---|---|
| `show` field dropped in UI state | `ui/src/picture.ts`, `crates/wire/src/lib.rs` | Engine reports `ShowFile::{Saved, LeftAlone, NotSaved, None}`, yet the UI drops the field and never renders save trouble |
| No show-file state in catalog | `ui/src/controls/rows/top.ts` (`top.trouble`) | `top.trouble` lists output and clock problems, but has zero states for `LeftAlone`, `NotSaved`, or `None` |
| Permanent autosave death | `crates/engine-server/src/lib.rs` | Once `ShowFile` enters `LeftAlone` or `NotSaved`, autosave stops for the rest of the process lifetime with no retry or Save As command |
| False confirmation on stop | `ui/src/controls/rows/menubar.ts` (`menubar.stop-engine`) | Claims `"The show file was saved by itself"` even when `ShowFile` is `None`, `LeftAlone`, or `NotSaved` |

A lighting operator can build an entire show for an hour after a transient permission error or missing `--show` flag, see zero warnings, stop the engine after being told the file saved automatically, and lose every look and patch.

## Recommendation

- Surface `ShowFile` status in `ui/src/picture.ts` and add explicit `LeftAlone`, `NotSaved`, and `None` states to `top.trouble` with an immediate Save / Save As action.
- Add an engine command (`SaveShow` / `SetShowFile`) so the user can pick a writable path or retry saving without restarting the engine process.
- Gate `menubar.stop-engine` on the real `ShowFile` status so it warns clearly whenever unsaved edits will be lost.

## Falsifiable check

Start the engine pointing at a read-only show path and patch one fixture: `top.trouble` flags `NotSaved` within 1 second, `menubar.stop-engine` warns that changes are unsaved, and choosing a writable path saves the show and clears the trouble banner without restarting the engine.
