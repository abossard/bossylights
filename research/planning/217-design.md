# #217: A look follows the playing position of the selected VirtualDJ deck

| Path | Who owns it | How to check it |
|---|---|---|
| Verifier → OSC → VirtualDJ | The verification skill, not the product | Play a track on one empty deck; check its identity and advancing clock. Pause and observe a stopped clock. [Tested instructions](skills/verify-branch/SKILL.md). |
| VirtualDJ → Bossylights | The engine receives the telemetry subscription. The window reads the engine's public API. | Start observing before the track loads. Compare both deck numbers, states, titles, artists, positions and BPM with the real app. Close the window; the engine must keep receiving. |
| Deck position → show → output | The selected deck provides the song and position. The show supplies the look. The Mixer decides channel values. | Follow a saved show with known sections. Seek, loop, change deck, then compare the real DDP frames with the hand table. The simulator GIF is additional visual evidence. |

Owner direction, 3 Dec: implement the full integration. #216, the recorded blocker of #217, is closed. This is the planner's input to the spec, not the approved spec or a product implementation. The spec must open build tickets, name their dependency edges and keep all remaining scope visible.

## Build order and boundaries

| Slice | Owns | Does not own |
|---|---|---|
| A. Receive two real decks (#52) | Bridge discovery and subscription, connection identity, partial/adjacent frames, initial snapshot, deck fields and recovery. Put the adapter boundary in `scripts/layers.mjs` before a new crate. Keep strings, sockets and decoding off the output thread. | No OSC transport controls in the product. A listener alone is not a connected deck. No competing Bonjour service for the verifier. |
| B. Show decks and select a source (#217) | The read-only deck picture and changes, then the approved `inout.follows` and `top.indicator.dj` controls. Keep deck 1 and 2 visible. Check product UI approval under #102 before that slice. | Do not use the tempo feed to select the song. Picking Tap for the beat must not disable a deck's position. |
| C. Bind a song to its show (#96) | The public path to save, reopen and select a show by song identity, with distinct sections and looks. One show per song. Start this work in parallel with A once the owners agree on the identifier. | #85 was closed **into #96**, not shipped. Do not count a hard-coded show, title-only guess or verifier-side mapping as product behavior. No need to duplicate the whole Songs ticket. |
| D. Follow the position (#52, #95) | The Show row evaluates the selected song at the reported position. Prepare commands off the tick; the output never blocks or allocates. Check the real-time plan before changing its boundaries. | Do not replay each skipped section on seek, send lights directly from the bridge, or create a second Mixer. Name the owner for other timecode sources under #95; do not mark them done with the deck work. |
| E. Verify the entire path (#632) | Real VirtualDJ on both decks, the exact Bossylights commit and UI in the engine slot, and an independent receiver. Keep correlated action, deck, screen and wire evidence. Exercise physical output separately when available. | Never feed the engine fake deck information in place of this acceptance run. Deterministic protocol fixtures are useful additional tests. |

## State rows for the builder's plan

| Row | Action | Witness |
|---|---|---|
| V1 | Listen with no DJ; connect; receive a partial snapshot; finish the snapshot | Distinguish idle/listening, connected and a deck with usable data. Keep Deck 2 independent of Deck 1. No transport command reaches VirtualDJ from the product. |
| V2 | Load A, play, pause, cue, unload on Deck 1 while Deck 2 plays B | Real state and identity on each deck. No old title, artist, position or BPM combined with a new track. The other deck remains independent. Define Cued vs Stopped from an observed cue, not a guess from BPM. |
| V3 | Stay silent, lose the connection, reconnect while a song is playing | Do not apply stale beats or state from the prior connection. Resume from the current snapshot, not from the old position. Name the disconnect output policy before coding. |
| V4 | Select Deck 1 with LIVE and DJ follow enabled. Change Deck 2 only; change tempo feed to Tap. | The song position stays on Deck 1. A hand on a pad still takes effect by the next due output frame. |
| V5 | Prepare a red section followed by blue on the 80-pixel RGBW row. Play, seek across the boundary, seek back and loop over it. | Independent expected pixels: `ff 00 00 00` for red, `00 00 ff 00` for blue. Probe the settled positions on either side. Keep the ordered packets around each transition; distinguish packet time from deck time. |
| V6 | Pause within a section; switch from Deck 1 to Deck 2 mid-song. Load a song with no show. Disable and enable DJ follow or LIVE. | The chosen deck's confirmed song and position drive the Show row when enabled. No fabricated show or stale look attributed to a new song. State the output in each disabled/unknown case using the Mixer and owner decisions. |
| V7 | Move a manual control or engage Blackout while a section changes; release it. | Compare bytes with the existing Mixer table. Following must not bypass a higher-ranked value. |
| V8 | Save and reopen the show, reconnect the window, then reconnect the DJ process. | Saved song associations survive. No stale connection, duplicate playback or wake-up of unsafe fixture channels. |

## Decisions before product code

- Use the protocol facts in the reference checkout's `docs/DMXDESKTOP_PROTOCOL.md`: the receiver listens; VirtualDJ connects; the receiver subscribes; VirtualDJ sends deck updates. The real trace includes adjacent JSON objects and beats before the first usable snapshot. Do not copy QLC+ code or use its lighting behavior as the answer.
- Specify song identity across rename, duplicate titles and a moved file. Specify which deck positions are valid after loss, how a paused position behaves, and what occurs at a section boundary. Check the owner's existing decisions first. Escalate only unresolved behavior; do not hold the independent receiver slice for show policy.
- Set any position or latency tolerance from observed clock resolution and the output period. Do not infer a hard deadline from the simulator GIF, UDP receipt on its own, or the time taken by an HTTP request.

| FR | DP1 Deck snapshot | DP2 Deck presentation | DP3 Song/show association | DP4 Position evaluation |
|---|---|---|---|---|
| Know the state of both decks | X | 0 | 0 | 0 |
| Show the selected and playing decks | X | X | 0 | 0 |
| Retain the show of each song | 0 | 0 | X | 0 |
| Produce the selected song's look at its current position | X | 0 | X | X |

The deck snapshot and saved association can be developed independently against an agreed song identifier. The last row needs both. The window displays engine state; closing it cannot stop the show.
