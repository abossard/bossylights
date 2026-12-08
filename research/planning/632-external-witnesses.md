| Verifier action | Independent evidence | What it does not prove |
|---|---|---|
| Run `tools/drive-virtualdj.py` from [verify-branch](skills/verify-branch/SKILL.md) with an empty deck and an optional real library track. | Timestamped OSC JSONL. Live check: elapsed time advanced from 23 to 823 ms, stayed at 823 ms after pause, then the deck reported empty. | That Bossylights received those changes. Read the product UI or public API to check the VDJ Bridge (#217). |
| Run `tools/record-ddp.py` from the same skill with the kit's `ddp.jsonl`. | A finished GIF, the simulator build and capture hash. In a replay of 825 real packets, the first pixel was black in 235 frames and blue in 45. With no DDP, the helper failed and returned no path. | Wire timing, the RGBW white byte, physical light, or a VirtualDJ-to-light journey. |

The verifier drives VirtualDJ over OSC. The **product** reads deck data through its own VDJ Bridge. These are different connections. Keep both logs and the wire capture for a full Follows run. Until the bridge is implemented, do not report an end-to-end pass.
