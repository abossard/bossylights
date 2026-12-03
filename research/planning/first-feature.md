# The first feature that works end to end on a real light

Planner, tenth session, 2 Dec. Revision 2, 20:38 UTC: the findings of the Gemini reader are in (`.claude/decisions/crew/reports/first-feature-rubberduck-gemini.md`, lead mail 257). Answer to lead mails 249, 251, 252, 254, 256 (owner orders) and #503. Facts: a research agent read `main` at `29fe083`; nothing was run on real hardware. Organize only: no ticket is opened.

```mermaid
flowchart LR
  T0["T0: the app opens<br/>a show on this Mac"] --> A
  R1["R1: check commands<br/>adapter, DMX out, Identify"] --> A["Day A with hardware<br/>adapter, wire, any light"]
  R2a["R2a: trace over the API"] --> A
  T1["T1: the show file<br/>holds its outputs"] --> T3["T3: a command writes<br/>the first show"]
  T3 --> T2["T2: test, pad press<br/>to DMX USB Pro bytes"]
  T2 --> B["Day B = M1<br/>pad in the window,<br/>real light, Blackout"]
  A --> B
  R2b["R2b: trace in the engine<br/>frame by frame"] --> B
  T6["T6: MIDI in<br/>spec, build, check"] --> C["Day C = M2<br/>a pad on the APC,<br/>unplug and replug"]
  B --> C
  B --> M3["M3: output, patch, look<br/>made in the window"]
```

## State of the tickets, 2 Dec, 21:15 UTC (eleventh session)

| Ticket | State | Floor or plan | Open point |
|---|---|---|---|
| #504 T0 | run done: 3 of 4 steps pass on this Mac, press to light 7.9 ms. No Open control (#276), M1 does not need it | comment on #504 | closes with no merge |
| #505 R1 | plan reviewed, 4 gaps, then code | `plans/505.md` on `wip/505` | no Identify command in the API: the third command is "a light answers" (Patch, hold intensity and colour, Unpatch) |
| #506 R2a | built, before verify. Read only: plays, Blackout, outputs, counters. No Mixer bytes (the API has none) | `plans/506.md` on `wip/506` | new row `f-trace` for the owner |
| #507 T1 | waits for the end of the stop | `507-design.md` | no new machine: the show names its adapter as the API does. Two adapters: #514 (later). "Another program holds the port" has no word in the window: a new issue, beside #507 |
| #508 T3, #509 T2 | wait for #507 | the issues | |
| #510 R2b | waits for the end of the stop | `510-design.md` | the frame number is the wake number. The engine sends the trace over the API, the client of #506 writes the file |
| #511 T6a | waits for the end of the stop | the issue | spec only |

Order after the stop: #455, with #507 slice 1 and #510 slice 1 beside it; then #507 slice 2, #508, #509 (day B); #510 slice 2 last.

## What works today

| Step | In the real window today | Evidence | Missing |
|---|---|---|---|
| USB DMX output | no. The engine can (ENTTEC DMX USB Pro), only through the API | `crates/outputs/src/lib.rs:78-80`, `scenarios/wire/dmx_usb_pro.rs` (a fake serial port) | no control sends `SetOutput`; outputs are not in the show file; the engine starts with none (`engine-server/src/main.rs:85`) |
| Patch one fixture | no. API: yes. A hand-written show file: yes | `e2e/shell.spec.ts:301-338`; 1,782 QLC+ files ship with the app | no Patch screen; no example show file on `main` |
| A pad starts a look | yes, when the show has a look. A new show has no pad | `ui/src/PlaybackControls.tsx:168,204-210`; `e2e/live-press.spec.ts:298` checks DDP bytes | no control makes a look (today: `PutStep` through the API, or the show file) |
| Blackout | yes | `e2e/live-press.spec.ts:153,202,254`, `blackout_on_the_wire.rs` | nothing |
| MIDI in | no. No MIDI code on `main` | `git grep -i midi`: only a tempo feed name | all of it. #386 is research only |
| Start | `npm run dev`. No packaged build | `shell/src/main.rs:446-470` | #29, not needed for the first feature |

## The smallest feature: M1

**Correction, 20:53 UTC (found by `dev-ux` in the plan of #504):** `main` has no `OpenShow`. The window cannot open a file; the engine keeps one show (`Show.bossylights` in its data folder) and the app opens it at its start. So in M1 "the owner opens a show file" reads: the command of #508 writes the show through the engine, and the owner starts the app. #508 and #509 say so. "The window opens a show file" becomes its own issue (`dev-ux` opens it), not part of M1.

**The owner opens a show file, presses a pad in the window, and the real light changes. Blackout makes it dark, and the light stays on when the window closes.** The show file holds one output (the adapter), one fixture and two looks. A command writes that show for the light the owner names (maker, model, mode, address). Any light of the library works: the looks come from the fixture's metadata only.

Why not "patch in the window" first: output setup, Patch and a look editor are three screens, and each needs its controls approved in the storyboard catalog first (#102). That is M3.

## Tickets in order

| # | Ticket (proposed title) | Kind | Rule it must keep | Time (crew, honest) |
|---|---|---|---|---|
| T0 = #504 | Pre-check: `npm run dev` on the owner's Mac opens a show file, with one engine | a run, no code | | 1 hour |
| R1 = #505 | Check commands, one each: adapter found; DMX out (no light connected, each channel 0, the widget counts the frames); Identify a named light | scripts, clients of the one running engine | "Identify only, no Test output": no raw value goes to a connected light. Never a second engine on the serial port | 1 day |
| R2a = #506 | Trace, first form: a client records each command and what the outputs send, a file for each session, and a live view in the terminal | script over the API | not checked: what the API gives for each frame | 0.5 day |
| T1 = #507 | The show file holds its outputs. A show that opens starts its outputs | engine, show-file. Plan first: the state rows of an output (there, not there, busy, back), by which name the show finds the adapter again, each channel 0 at the start | no invalid project state; the output thread never blocks | 2 days with the plan |
| T3 = #508 | A command writes the first show for one light: `--fixture --mode --address`, the adapter, two looks | script. After T1 (it writes T1's format) | looks from metadata only: intensity and colour. Never haze, strobe, sound, macro, reset, pan, tilt. A light with one dimmer: 100% and 30% | 0.5 day |
| T2 = #509 | End-to-end test: the show of T3 opens, a pad press in the window gives DMX USB Pro bytes in the next frame | test only. After T1 and T3 | expected bytes from the ENTTEC DMX USB Pro API document (start 0x7E, label 6, start code 0, end 0xE7), not from the encoder | 0.5 day |
| **M1** | **Day B: the owner tries it. The row is green on engine, app, light** | | | **3 to 4 days after the start** |
| R2b = #510 | Trace in the engine: each press, Blackout, MIDI message and sent frame with a frame number, through a ring that never blocks or allocates on the output thread, with a count of lost entries | engine, real-time core: plan first | the output thread rules of `AGENTS.md` | 2 days, in parallel |
| T6a = #511 | Spec of MIDI in. Read #404 and #386 first. The APC Mini MK2 port, the note of each pad, a release (Note Off) does not stop a look, how the show file binds a pad | spec | licence check of the whole MIDI crate tree (Apache-2.0 only) | 0.5 day |
| T6b | MIDI in, engine side, with an end-to-end test (a MIDI message in, DMX bytes out) and R3, the check command "MIDI in" | engine | | 2 days |
| **M2** | **Day C: a pad on the APC changes the real light; unplug and replug the adapter** | | | **M1 + 2 to 3 days** |
| T7, T8, T9 | Output setup, Patch, and making a look, each in the window | UI, each needs catalog approval (#213; #221, #279, #50; #223, #231, #64, #58) | #102 | about 2 weeks, the owner approvals decide (**M3**) |

**Owner answers, lead mail 260 (20:47 UTC):** (1) "yes": #504, #505, #506 start now beside #499, scripts only; the rest when the stop ends. (2) "what about a log file?": the trace writes one plain text log file for each session, one line for each event; the lead reads it during the hardware test and shows the lines of the step in the guided artifact; no live view. (3) "yes": the 5-pin to 3-pin adapter cable is there. The tickets are open since 20:49 UTC. Builders proposed (mail 261): #504 `dev-ux`, #505 `dev-codex-2`, #506 a fresh pane in lane C. #512 or later will be T6b: #511 opens it.

**Start rule as it was asked (answered above):** the owner stop says "no new work before #499 lands", and the owner also said "make as much real world tests ready as you can". Recommended: T0, R1 and R2a start now, beside #499 (scripts only, no product code, other files than #499). T1 and the rest start when the stop ends.

## The three hardware days

The 11 steps of the Gemini reader (its section 4) are the base of the guided protocol of #503 part 3: for each step what to connect, what to run or press, what the hardware must do, what the trace must show, what to do when it fails, and which test proves it.

| Day | Steps | Needs | The owner connects |
|---|---|---|---|
| A | 0 pre-flight, 1 adapter found, 2 DMX out with no light, 3 Identify a light | T0, R1, R2a: about 1.5 days after the start | the ENTTEC DMX USB Pro, then one light |
| B (M1) | 4 make and open the show, 5 pad to light, 6 Blackout and back, 7 the window closes and the light stays | T1, T3, T2 | the same |
| C (M2) | 8 MIDI in, 9 APC pad to light, 10 unplug and replug | T6b, R3 | the APC Mini MK2 |

| Hardware | Fact |
|---|---|
| Adapter | ENTTEC DMX USB Pro: the owner has it (lead mail 256). The only adapter with code (`crates/outputs/src/dmx_usb_pro.rs:37-40`) |
| Cable | the ENTTEC has a 5-pin XLR socket; most small lights have 3-pin. **Question to the owner: is a 5-pin to 3-pin adapter there?** (the reader's point, not checked on the device) |
| Light | any DMX light whose QLC+ file ships (1,782 files). The owner names maker, model, the mode on its display and its address |
| MIDI | Akai APC Mini MK2 |

## The guided page and the trace (#503 part 3, the lead's)

| Point | Fact | Recommended |
|---|---|---|
| A Claude artifact cannot reach this machine | the artifact guide: fetch and WebSocket to other hosts are blocked. So no live trace in the cockpit | the artifact guides the steps, shows the pictures and keeps the owner's answers. The live trace is a view on this machine (terminal first; a local page later). The owner decides (the lead asks) |

## What the reader found, and what changed

| Finding | Answer |
|---|---|
| R1 sent a raw value (channel 1 to 255) | changed: the wire check runs with no light and sends 0; a light gets Identify only |
| The trace came after the first hardware day | changed: R2a before day A; R2b (frame by frame) before day B |
| T3 before T1, and T2 without T1 | changed: T1, then T3, then T2 with the show of T3 |
| No plan for T1 | changed: its state rows are part of the ticket. How the show finds the adapter again (the reader says by the serial number of the widget) is decided in that plan, after a look at the code |
| No rule for the two looks of any light | changed: metadata only, a list of roles that never move |
| `npm run dev` not checked | changed: T0 |
| 2 of the 6 checks of #503 were missing | changed: "MIDI in" is R3 with T6b; "press to light" is day B |
| Expected bytes from the code | changed: the ENTTEC document for T2; the APC notes from Akai's protocol document in T6a |
| Note Off, the port of the APC, the licence of the MIDI crate, #404 not read | in T6a |
| Two engines on one serial port | in R1: each command is a client of the one engine |
| The gate of #499 was said two ways | one start rule above, for the owner |

## Not checked

- Nothing ran on a real adapter or a real light.
- What the API gives a trace client for each frame (R2a).
- How the engine names an adapter today, and if it finds it again after a replug by a serial number (two tests in `dmx_usb_pro.rs` cover a replug; not read).
- The bodies of #404, #405, #253, #275, #202.
- The 5-pin socket: from the reader, not from the device.
- The times: they come from the rate of 2 Dec (8 merges by 5 work areas in one day) and have no other base.
