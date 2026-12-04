# Verify one song on the desk

| Run | What it can show |
|---|---|
| Row 1 blue and Blackout | Real browser input, a real engine, actual RGBW packets. Ten routes at each of two widths by default. |
| The owner's song | The profile below is proposed. There is no approved trace of the owner's presses, devices, hands or cadence yet. |
| Whole night | Not verified by the current kit. The example show and other user journeys are open. |

## Proposed profile

The owner's rig confirmation is on [#275](https://github.com/abossard/bossylights/issues/275). The patch and proposed looks are on [#202](https://github.com/abossard/bossylights/issues/202). This is a rehearsal outline, not a recording or a product decision. The lead will ask for one song's actions and their overlap. The kit needs no song audio or QLC+ workspace.

| When | You do | You see | The lights do | Hands and rate | Evidence |
|---|---|---|---|---|---|
| Before the song | Open the example show and set the routes | The patched rig is present; no look plays | Normal rest values; haze and strobe are not triggered | One hand on the desk, once | Example show first-start work is open. |
| First phrase | Tap the colour pad | The pad is active | Row 1 is blue | One mouse or touch tap; no measured owner cadence | Automated below on a prepared one-row show. |
| Next phrase | Tap or hold a second look; move a fader as the other hand plays | The affected controls show their states | The active look and the hand follow the approved Mixer table | Two hands, controller and window; overlaps and rate unconfirmed | Needs the owner's trace and the product controls. |
| Interrupt the phrase | Tap Blackout. Stop or start a pad while dark. Tap Blackout again | The desk shows Blackout and still shows which pad plays | Blackout hides the row. Only the still active look returns on release | One hand switches controls; two-width run below | Automated for Row 1. |
| End of the song | Turn off the look | The pad is idle | What is underneath returns; this setup is dark | One tap at the phrase end | Automated for Row 1. |
| During the night | Close and reopen the window. In separate runs, lose the engine or network. | The window shows the actual connection and recovery state | Record what the independent receiver sees before, during and after the fault | One fault per run; no artificial load | Software fault runs and six-hour run are pending. Hardware, unplug, sleep and wake are for the owner. |

## The rig and the part in this run

| Fixture | Source | Patch |
|---|---|---|
| Varytec Hero Spot Wash 140 | `Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf`, 23 Channel | 1/1 |
| Stairville Hz-200 DMX | `Stairville-Hz-200-DMX.qxf`, Default | 1/25: haze. 1/26: fan. |
| Cameo Thunderwash 600 UV | `Cameo-Thunderwash-600-UV.qxf`, 4 Channel | 1/27: dimmer. 1/28: strobe. 1/29: duration. 1/30: sound. |
| Stairville Beam Ball 100 Quad LED | `Stairville-Beam-Ball-100-Quad-LED.qxf`, 49-Channel | 1/31 |
| Four WLED strips | 80 RGBW pixels per row, from the owner's rig confirmation | 2/1, 3/1, 4/1, 5/1. Only 2/1 is exercised here. |
| Laserabc A1 | The owner's rig confirmation names OpenIDN/ILDA | Not exercised. The owner runs any hardware test. |

The current run patches Row 1 through the public API and saves it in Bossylights format. It uses IPv4 loopback only. It does not open a hardware adapter, touch another output or change permissions on a capture device. The first-start example is not the same show.

## Hand table for Row 1

| Pad active | Blackout on | DDP data offset 0 through 319 |
|---|---|---|
| No | No | `00 00 00 00` × 80 |
| Yes | No | `00 00 FF 00` × 80 |
| No | Yes | `00 00 00 00` × 80 |
| Yes | Yes | `00 00 00 00` × 80 |

The output covers one universe, as requested in the setup. Unpatched addresses 321 through 512 stay at zero.

`Row 1 blue` is a saved step with red and green at zero, full blue, and no white. The [3waylabs DDP field table](http://www.3waylabs.com/ddp/) gives RGBW byte order, version 1, the PUSH bit, display ID 1, offset and length. The approved `console.pad` and `top.blackout` rows in the [catalog](../design/controls.md) give the tap behaviour. [#416](https://github.com/abossard/bossylights/issues/416) says that a pad switched off reveals what is under it. The show file [rest table](../design/show-file-format.md#the-example-show) gives zero for Row 1 at rest. Nothing in the engine selects these expected values.

## Run and inspect

| You need | Where to look |
|---|---|
| Prepared show and run identity | `run.json` and `row-1.bossylights`. Confirm the commit and the configured repeat count. |
| Each press and packet range | `attempts.jsonl` and the corresponding lines of `ddp.jsonl`. The packet indices in an attempt start at zero. If valid packets span the press but stay at the wrong value, the row fails and names the first mismatched channel. |
| Counts | `summary.json`. A `noEvidence` attempt is not a pass. The command exits nonzero if any planned row has no pass. |
| Screens | One PNG per transition at each width in the first attempt, plus any failure PNGs. Look at them. The present kit does not compare them with an approved screenshot. |
| Timing | `timingMs` has one group per width. The count, median, 95th percentile, maximum and `oldFrames` histogram use unambiguous observed byte changes only. The histogram counts how many presses received each number of old frames before the change. Ambiguous samples have a separate count. These values are not limits or proof of the next scheduler frame. |

1. Use a clean detached copy of the commit that contains the kit. Install Node 24.22.1 and run `npm ci` there.
2. Install Chromium with `npx playwright install chromium` if it is not present. Check that `python3` and `cargo` are available.
3. Run `node scripts/agents/verify-night.mjs <full-commit> <new-path-outside-the-checkout>`. Pass `1` as the last argument for a smoke test only.
4. Read the raw view of a packet too, for example with `jq -r '.hex' ddp.jsonl | sed -n '1p' | xxd -r -p | xxd -g1`. Check the DDP header and the first and last pixels against the hand table. This checks the decoder calculation, not a second network capture.
5. Check each shot. In the report, separate screen, wire and recovery checks. State what is missing. Add `Kit changes`.
6. Stop your own processes. Preserve the evidence outside the worktree. Remove only the temporary worktree that you created, unless it has unexpected changes or files. Keep it and report its path in that case.

This measures from a trusted browser pointer event to a timestamp on receipt in a separate Python process. Both use the host wall clock. macOS supplies a kernel receive stamp. Elsewhere, use the time after the receiver gets its datagram. Samples in the same millisecond as the input are ambiguous and are excluded from the latency summary. None of these measures the physical fixture. There is no automatic visual verdict, Art-Net, sACN, physical DMX, six-hour soak result, or planted product bug detection rate in this part.
