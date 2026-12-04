# VirtualDJ link and Follows

| You do | You see | The lights do |
|---|---|---|
| Load and play a song on either VirtualDJ deck | Both decks stay visible. Each shows its own title, artist, state, BPM and position. | The link alone does not change the lights. |
| With LIVE and DJ link on, select the deck that plays a song with a show | Follows identifies the chosen deck. The Show row shows the section at the deck's position. | The look comes from that section. The Mixer still applies manual control and Blackout. |
| Seek, loop or change the chosen deck | The Show row goes directly to the confirmed position. | The lights do not play the sections that the deck skipped. |
| Close the Bossylights window | The window presents the current engine state when it opens again. | The show continues. |

Parents: [#217](https://github.com/abossard/bossylights/issues/217) specifies the VirtualDJ parts of [#52](https://github.com/abossard/bossylights/issues/52), [#95](https://github.com/abossard/bossylights/issues/95) and [#96](https://github.com/abossard/bossylights/issues/96). The [verification kit](https://github.com/abossard/bossylights/issues/632) checks the whole path. This does not specify MIDI timecode, LTC, Art-Net timecode, or all of the Songs editor. The source list does not show an option that cannot work.

```mermaid
flowchart LR
  V["VirtualDJ<br/>decks 1 and 2"] -->|"telemetry"| B["Engine bridge<br/>confirmed decks"]
  B -->|"read-only state"| U["UI<br/>both decks"]
  U -->|"Follows setting"| F["Engine<br/>evaluate the selected position"]
  B --> F
  S["Saved show<br/>song identity and sections"] --> F
  F -->|"Show offers"| M["Mixer"]
  M --> O["Output<br/>real bytes"]
```

## Requirements

| FR | Statement | Range | Basis |
|---|---|---|---|
| FR1 | Know the state of each deck | Exactly deck 1 and deck 2. No old or partial track appears as the current track. | Stated in #52 and #217. |
| FR2 | Show both decks | Both numbers remain visible, with title, artist, state, BPM and position when known. The UI shows missing data as missing. | Stated in #52 and [the controls](controls.md). |
| FR3 | Retain the show for a song | One show per identified song. Save and reopen preserve the association. A duplicate title does not select another song's show. | Stated in #96. Rename and move cases come from the #217 planner design. |
| FR4 | Apply the show at the selected song's position | The Show row uses the selected deck's confirmed position. Manual control and Blackout still win. A tempo feed change cannot select a different show. | Stated in #217 and [the Mixer table](who-wins.md). |

| Requirement | DP1 Deck snapshot | DP2 Deck display | DP3 Saved association | DP4 Position evaluation |
|---|---|---|---|---|
| FR1 | X | 0 | 0 | 0 |
| FR2 | X | X | 0 | 0 |
| FR3 | 0 | 0 | X | 0 |
| FR4 | X | 0 | X | X |

FR2 needs the reported fields from DP1. FR4 needs the deck identity and position from DP1 and the saved show from DP3. The matrix is decoupled: DP1 and DP3 can proceed in parallel against the stated boundary. DP2 needs DP1. DP4 needs DP1 and DP3; the controls that turn it on also need the UI gate.

The engine owns the bridge, the association and the Show row. One API serves every window. The engine and its bridge outlive the window. The output thread never opens a connection, reads a file, decodes text, waits, locks or allocates for this feature. Actual position resolution and input-to-output delay are reported in the run. This spec does not infer a delay limit from the subscription rate or the picture.

## A. Receive two real decks

| Decision | Contract |
|---|---|
| Connection | The Bossylights bridge listens on TCP. VirtualDJ connects as a client. The listener alone is not a connection. On macOS, advertise the bridge over Bonjour as `_os2l._tcp`. With no discovery, use a manual address if supported by the installed VirtualDJ version. Use one bridge for a run; do not start a competing OS2L service. Report a bind or discovery failure, not a connected deck. |
| Writes to VirtualDJ | Send the read-only subscription once per connection. Never send a play, pause, seek, load, cue or mixer command. OSC drives VirtualDJ only from the independent verifier. |
| Messages | Read consecutive UTF-8 JSON objects. A socket read can contain part of an object or multiple objects. A `}{` inside an escaped string is not a boundary. Use a bounded buffer (at most 1 MiB for an incomplete object). A bad stream clears that connection's usable data. |
| Fields | Subscribe only to the deck fields that the contract needs. Confirm deck count using `get_decks`, not a message from a phantom deck. Accept decks 1 and 2 only when they exist. BPM is the reported pitch-adjusted BPM. Position is `get_time elapsed absolute` in milliseconds, not `get_time` remaining, a fraction, or a beat counter. A negative pre-start position does not select a section. |
| Track change | Keep the peer's last field values private and scoped to the connection. An unload hides the song immediately even when the peer omits an empty path. On a load or path change, clear the published state for that deck until a coherent current value is available. The same file can reload without a new path value. A new file can share the old artist or BPM. Never assemble a published song from fields that may belong to different loads. |
| Snapshot boundary | The trace shows deltas, not an explicit track transaction. A packet boundary, TCP read size or quiet interval does not prove coherence. Part A must record a real read-only observation that establishes how the adapter identifies one track and its fields together. If the needed fields cannot be confirmed, the deck remains unavailable for following. The plan for A must name the framing and the evidence before it starts product code. |
| Connection loss | EOF, an invalid stream, a replacement, or an expired telemetry lease invalidates the old connection. Drop its pending updates and do not expose its position as current. Reconnect starts a fresh snapshot. Beats before the snapshot may be backlog; Follows does not read beat messages. Establish the lease rule with traces of silence and paused playback. Do not infer a disconnect merely because the values stop changing while paused. |
| Privacy | A private path hint goes to the song resolver off the tick, tagged with its connection and deck generation. It is not a public song identifier. A peer path is never authority to read a file or fetch a URL. Do not include local paths in public state or committed evidence. |

The protocol facts come from the live capture described in `docs/DMXDESKTOP_PROTOCOL.md` in the reference checkout (2026-06-25). This is protocol evidence, not a product dependency or a source of code. A must confirm the behavior on real VirtualDJ. A trace is not acceptance by itself: if cue or track coherence is not proved, report an open build gap against V1 or V2. Discovery, socket lifecycle and message parsing stay inside the bridge. The rest of the engine consumes confirmed deck data, not TCP frames or VirtualDJ command strings.

### Bridge state and published deck data

| State / event | Start listener | Valid connection | Current snapshot confirms | Bad stream, EOF or proven stale | Stop / bind fails |
|---|---|---|---|---|---|
| Disabled or unavailable | Listening if bind succeeds | Ignore | Ignore | Keep state | Disabled or unavailable, with reason |
| Listening | Keep listener | Synchronizing; new connection ID | Ignore | Keep listener, no current decks | Disabled or unavailable, with reason |
| Synchronizing | Keep listener and connection | Apply the session ownership rule; a replacement must not reuse any old fields | Receiving; publish each deck only when it is usable | Listening; clear both decks | Disabled; clear both decks |
| Receiving | Keep listener and connection | Apply the session ownership rule; a replacement starts with no published decks | Receiving; publish only current, confirmed data | Listening; clear both decks | Disabled; clear both decks |

Part A must choose and test a session rule for simultaneous peers. The second socket must not mix data with the accepted peer. Only one session supplies either deck. A reconnect replaces an invalidated session, not just the fields that happen to arrive again.

| Deck state | What it means | What the consumer may use |
|---|---|---|
| Unavailable | The bridge has no current, coherent observation for this deck | The deck number, not the previous track or position |
| Empty | A current report confirms that no song is loaded | The deck number and Stopped; no title, artist, BPM or position |
| Loaded | One current generation has a confirmed track and state | The track fields and a valid position when known. Playing and Paused are distinct. A Cued label requires an observed cue signal; BPM, zero position and `play off` are not proof of a cue. |

## B. Show the decks and select a source

| Surface | Reads | Writes |
|---|---|---|
| In/Out, VirtualDJ | `dj { state, decks[2] }` in the engine snapshot. Show deck number, transport state, title, artist, BPM and absolute position. A missing field is not zero. | Nothing |
| In/Out, Follows (`inout.follows`) | App-level `follows`, beside the tempo feed | `SetFollows { source }`: Deck 1 or Deck 2 in this feature |
| Top bar, DJ link (`top.indicator.dj`) | The engine's DJ link status | `SetFollowDj` |
| Songs | The playing song in the library when it is identified. Mark it without the words “on air”. | The association and show edits belong to C, not the deck display. |

[Catalog decision 26](controls.md) separates three controls: DJ link turns the function on or off, Follows selects the source of song and position, and the tempo feed selects the beat source. Follows is not a property of an individual song. Do not show or accept a timecode choice until it works. The deck view can merge after A. Do not expose Follows or the DJ link switch until D can drive the Show row end to end. Check #102 before adding any product control. A window reconnect reads the engine's current snapshot, not the last copy in the window.

## C. Bind a song to its show

| Case | Required result |
|---|---|
| Same title and artist for two different files | Do not match by title or artist. Distinct song identities can have different shows. |
| Unchanged file renamed or moved inside an authorized library | The association survives when the library finds and resolves the file again. A digest of the file bytes can prove unchanged content, not permanent identity. |
| Retag, changed audio, moved outside the library, or several possible matches | Do not select by guess. Report an unresolved association until the supported product operation resolves it. Do not expose a rebind control without approval. |
| Load another song while resolution is in progress | Discard a result for an old connection or deck generation. It cannot activate any show. |
| Save, reopen and edit | Persist one song-to-show association per song. Store section boundaries and references to real looks. Refuse invalid references and overlaps, including edits that would break an existing association. |

The bridge supplies the generation and the private hint. The resolver matches only entries in the library that the operator authorized. Raw hints, symlink escapes and URLs cannot authorize file reads. The proposal for C is an opaque persistent library ID for the association and a content digest as evidence for an unchanged copy. The policy for retags and rebinding needs the owner's decision before C fixes the persistent identity contract. It does not stop A.

## D. Follow the position through the Mixer

| Input or event | Show row result |
|---|---|
| LIVE and DJ link on, chosen deck has a confirmed song, a bound show and a valid position | Evaluate the section that contains the position. Start is inclusive and end is exclusive. At an adjoining boundary the next section applies. Do not inspect the other deck for a substitute. |
| A seek, loop, or Follows change | Evaluate the destination directly. Do not issue plays for skipped sections. Replace the old followed contribution as one change. A repeated position does not retrigger the same look. |
| Paused with a confirmed position | Keep the sample at that position. Do not advance from wall time. Evaluate a later confirmed seek even while paused. |
| Load, unload, gap, or valid song has no bound show | No new Show contribution from Follows. End the old contribution as a Show source under the existing Mixer end rule. Never attribute a prior look to a different song. |
| LIVE or DJ link off | Stop adding contributions from Follows and end its last contribution under the same Mixer rule. Other manual and automatic sources are not disabled by this command. |
| Connection loss while following | Invalidate position. The proposed failure policy freezes the last valid Show sample while the selected deck is unavailable. Manual control and Blackout continue through the Mixer. The owner must confirm the loss policy before D is built. |
| Reconnect confirms the same song at a valid position | End the loss state. Evaluate the fresh position directly. Do not replay from the old position. |
| Reconnect confirms a different song, no bound show, or an empty deck | End the old contribution under the Mixer end rule. A different bound song can start only from its own confirmed position. Do not retain a loss hold for the wrong song. |

Part D resolves the position and prepares playback outside the output thread. Send compact, bounded changes through the existing engine path. The Mixer alone decides what wins and whether an ended source reveals or stays. The essential rule is that a change from VirtualDJ never writes directly to a channel, adds a second Mixer, overrides Blackout, or makes a press wait behind a queue of old deck positions. Do not synthesize movement on haze, strobe, sound or macro channels. A hand or an existing authored look can set those channels by the current rules.

## E. Check the real path

Start the real app and engine at the exact commit in the engine slot. Open a saved show and an independent DDP receiver before any action. The verifier controls real VirtualDJ over OSC, with two known tracks. It compares the product's public state and the real view with VirtualDJ, then checks the datagrams. An OSC reply alone is not evidence that Bossylights received anything. A fake sender on loopback is useful for deterministic transport cases, not a substitute for the real path.

| Row | What the verifier does | What the verifier observes |
|---|---|---|
| V1 | Start with no peer, connect, then deliver a partial and a full snapshot. | The real app distinguishes listening, synchronizing and receiving. The loopback test confirms partial JSON and adjacent JSON. No transport command is sent. |
| V2 | Load A, play, pause, cue and unload Deck 1 while Deck 2 plays B. Load A again, then another file with the same title. | Compare both decks with VirtualDJ throughout. No stale mixed track fields. A cue gets its own word only if observed; record any unavailable cue evidence explicitly. |
| V3 | Lose and restore the DJ connection while a song plays. Exercise paused silence as a separate case. | No stale current position or replay from the previous session. Record the last and next Show sample and the corresponding packets. |
| V4 | Select Deck 1 with LIVE and DJ link on. Change Deck 2 and choose Tap for tempo. Press a pad. | Neither change selects a song from Deck 2. The hand's change appears in the next due output frame under the normal engine rule. Record input, deck and packet time separately. |
| V5 | Play, seek across a section boundary, seek back and loop across it. | A saved show for an 80-pixel RGBW row uses red then blue. Each pixel is `ff 00 00 00` in red and `00 00 ff 00` in blue. Compare all 320 used payload bytes. Preserve the ordered packets around the transition. |
| V6 | Pause, seek while paused, select Deck 2, load an unbound song and toggle LIVE and DJ link. | Check the saved show position and the Mixer result for each transition. With a Reveal end rule and nothing underneath, the unbound and disabled cases show fixture rest, not the prior red or blue. |
| V7 | Engage a manual look and Blackout across section changes. Then release them. | With a full green manual look, each pixel is `00 ff 00 00`. With Blackout, it is `00 00 00 00`. On release, show the current lower-ranked offer. Read the real bytes. |
| V8 | Save and reopen, close and reopen the window, then reconnect VirtualDJ. | The saved association survives. The window close does not stop output. No duplicate playback, stale deck state or unsafe channel movement on reconnect. |

The current OSC driver loads, plays, pauses and unloads one deck in a run. E owns the additional actions and checks: keep both decks active, cue, seek forward and back, loop, and check that the other deck did not change. Until these actions and their independent observations exist, report the affected rows as not exercised. The kit reports each verdict with the action, deck generation, screenshot and raw output bytes. A WLED simulator GIF is optional visual evidence, not proof of packet order or a physical output. The owner checks physical output separately. Use the kit's OSC driver and independent receiver. Do not introduce a second product bridge to drive the test.

## Build parts

| Part | Parent map item | Starts after | Proof before merge |
|---|---|---|---|
| A. Receive VirtualDJ telemetry | #52 | This spec; does not wait for C | V1–V3 on the real engine and real VirtualDJ public deck state, plus deterministic framing and ownership cases. No light behavior changes. |
| B. Show both decks | #52 | A and approved deck view | V1–V3 in the real UI at both supported widths. No Follows or DJ link control until D. |
| C. Save the song-to-show association | #96 | This spec and the owner decision on durable identity | Save, rename, move, duplicate titles, refusal, reopen, stale generation and section lookup through the public product path. |
| D. Follow the selected deck | #52 and the deck part of #95 | A, B, C, and the loss policy and UI gate | V4–V8 with the real engine, approved Follows and DJ link controls, and independent bytes. Include the existing next-frame and no-allocation checks. |
| E. Check VirtualDJ to output | #632 | This spec for verifier actions; D for the complete run | Repeat the complete V1–V8 journey. The exact commit, real tracks, screenshots, ordered bytes and test controls are in the report. |

The D ticket names the remaining timecode work under #95 without treating it as implemented. The VirtualDJ tempo feed belongs to #45. Parts A to D do not add it or select it. The C ticket does not close the rest of #96. Each build plan lists its own complete state table, real expected observations, file owners and the repeatable check before product code starts.
