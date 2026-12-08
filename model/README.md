# The model of the slice

`Slice.tla` is a TLA+ model of the engine command queue and the Phase 3 slice (`docs/design/port.md`). `npm run model` checks the model with TLC. `scripts/check-model.mjs` downloads the TLA+ tools v1.7.4 once to `target/tla2tools.jar` and checks the SHA-256. It writes the TLC output to `target/tlc-slice.txt`.

What the model has:

- Two hands send commands: `StartLook` for looks 1, 2 and 9, `SetMaster`, `Blackout` and `SetBlackoutLatch`. Each hand sends a marker last (a raw hold on an unpatched channel, value 77).
- A hand can drop. The engine then releases the Blackout hold of that hand.
- One queue gives the commands to the engine in send order. The engine sends a reply to each hand.
- A tick paints the frame of one RGB pixel and the marker channels. A query returns the last painted picture.
- The frame under Blackout is dark, and the marker channel is dark too. This behaviour is fixed.

| Name | What TLC checks |
|---|---|
| `TypeOK` | each variable has its type |
| `RepliesInSendOrder` | each hand gets one reply for each command, in the send order of that hand (DP1.1) |
| `FrameIsAFunctionOfState` | the frame of the tick (Mixer, Master, Blackout) is equal to `Frame` of the painted state |
| `BlackoutDark` | under Blackout every byte is 0, and the marker channel is 0 too |
| `MasterKeptUnderBlackout` | Blackout, the latch and a drop never change Master. Lit bytes are the look under Master |
| `RefusalChangesNothing` | a refused command does not change the state |
| `GenerationNeverZero` | no play and no `Started` reply has generation 0 |
| `PlayIdsUnique` | no two `Started` replies hold the same play |
| `MarkerHoldsAllBefore` | a picture that shows the marker of a hand also shows every command that the hand sent before it |
| `LatestPressWins` | the play with the highest generation is the latest press, and the light shows it |

The constants in `Slice.cfg` are small: 3 commands for all hands together and 3 plays. With 3 plays and 2 saved looks, `PlayFull` cannot occur. Set `PLAYS = 1` to check `PlayFull`.
