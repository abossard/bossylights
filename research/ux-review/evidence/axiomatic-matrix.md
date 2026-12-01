# Bossylights UX & Parametrisation Axiomatic Matrix

## Before (Current Coupled Design)

| FR \ DP | DP1 `SetLive` gate | DP2 `Lock` scope | DP3 Local UI machines | DP4 Global `MixRules.brightness` | DP5 Dual overlap policy | DP6 Show Undo + `audio.input` | DP7 Static v11 `Light` + `looks.step.*` |
|---|---|---|---|---|---|---|---|
| FR1 Arm DJ link, Recording, Autopilot, Lock independently | X | 0 | 0 | 0 | 0 | 0 | 0 |
| FR2 Recover failed output or `Identify` mid-show | X | 0 | 0 | 0 | 0 | 0 | 0 |
| FR3 Keep press layout locked while editing looks live | X | X | 0 | 0 | 0 | 0 | 0 |
| FR4 Keep latched Blackout dark across UI disconnect | 0 | 0 | X | 0 | 0 | 0 | 0 |
| FR5 Keep pad, tempo, and Add+Identify true to engine | 0 | 0 | X | 0 | 0 | 0 | 0 |
| FR6 Control `highest` per channel and on dimmerless LEDs | 0 | 0 | 0 | X | 0 | 0 | 0 |
| FR7 Patch and move fixtures under one overlap rule | 0 | 0 | 0 | 0 | X | 0 | 0 |
| FR8 Undo portable show edits despite unplugged audio | 0 | 0 | 0 | 0 | 0 | X | 0 |
| FR9 Render controls for any fixture without hardcoded shapes | 0 | 0 | 0 | 0 | 0 | 0 | X |

## After (Uncoupled Target Design)

| FR \ DP | DP1 Per-system live arming | DP2 Separate output recovery and `Identify` | DP3 Single `Lock` boundary | DP4 Engine `SetBlackoutLatch` | DP5 Engine-owned pad/tempo/patch sync | DP6 Per-channel `highest` on all colour/dimmer channels | DP7 One overlap invariant | DP8 Separate OS audio settings from show Undo | DP9 Metadata-driven API v13 + control compiler |
|---|---|---|---|---|---|---|---|---|---|
| FR1 Arm DJ link, Recording, Autopilot, Lock independently | X | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| FR2 Recover failed output or `Identify` mid-show | 0 | X | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| FR3 Keep press layout locked while editing looks live | 0 | 0 | X | 0 | 0 | 0 | 0 | 0 | 0 |
| FR4 Keep latched Blackout dark across UI disconnect | 0 | 0 | 0 | X | 0 | 0 | 0 | 0 | 0 |
| FR5 Keep pad, tempo, and Add+Identify true to engine | 0 | 0 | 0 | 0 | X | 0 | 0 | 0 | 0 |
| FR6 Control `highest` per channel and on dimmerless LEDs | 0 | 0 | 0 | 0 | 0 | X | 0 | 0 | 0 |
| FR7 Patch and move fixtures under one overlap rule | 0 | 0 | 0 | 0 | 0 | 0 | X | 0 | 0 |
| FR8 Undo portable show edits despite unplugged audio | 0 | 0 | 0 | 0 | 0 | 0 | 0 | X | 0 |
| FR9 Render controls for any fixture without hardcoded shapes | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | X |
