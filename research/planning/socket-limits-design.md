# Floor for #550 and #566: two limits of the API socket

Planner, 3 Dec 2026, version 2: the 9 findings of the Opus check are in (table at the end). **The lead decided on 3 Dec, 12:53 UTC (mail 237): K6 option a (the last free place is for an app window), the limit 64, and option A for the reason of #550.** The follow-ups are open: F1 is #587, F2 is #588, F4 is #589. F3 is not opened. Read on `wip/530` at `c2992134` (#530 part 1); line numbers are of that commit. Both tickets change `crates/engine-server/src/lib.rs` (hot file, area B, after #530 part 2). Not the real-time core.

```mermaid
flowchart LR
  U["upgrade request<br/>GET /api"] --> R{"the engine runs?"}
  R -- no --> E503["503, as today"]
  R -- yes --> O{"origin allowed?"}
  O -- no --> E403["403, as today"]
  O -- yes --> P{"a place is free?<br/>(#566, new)"}
  P -- no --> C1013["upgrade, then close 1013<br/>with the reason.<br/>No hand, no worker"]
  P -- yes --> T["the connection talks"]
  T --> M{"a message above<br/>1 MiB? (#550, new)"}
  M -- yes --> C1009["close 1009 with the reason.<br/>Its hand lets go"]
  M -- no --> A["parsed and answered,<br/>as today"]
```

| | #550 | #566 |
|---|---|---|
| The limit | 1 MiB (1,048,576 bytes) for a message and for a frame | 64 open connections |
| Where the number comes from | the largest valid command is 786,528 bytes | 5 times the largest honest use; at worst about 486 MB |
| Over the limit | close code 1009 with a reason, the connection ends | the upgrade is accepted, then close code 1013 with a reason |
| The other connections | not touched: a press is in the next frame | not touched: a press is in the next frame |
| Pull request | 1, first | 2, after #550 |

## Facts

I read each line of this table myself, or I name the research agent.

| Fact | Where |
|---|---|
| `connect` sets no limit. It refuses with 503 (the engine does not run), the rejection of the upgrade, 403 (a foreign origin), in this order | `lib.rs:482-502` |
| The library limits are 64 MiB for a message and 16 MiB for a frame | `tungstenite-0.29.0/src/protocol/mod.rs:96-103`; axum 0.8.9 takes the defaults |
| The length of a frame is checked from its header, before memory is reserved for it | `tungstenite-0.29.0/src/protocol/frame/mod.rs:177-190` |
| A message of one frame is checked against the message limit only after the whole frame is read. So the frame limit must not be larger than the message limit | `protocol/mod.rs:697-698` |
| A message of many frames is checked before each frame is added | `protocol/message.rs:117-125` |
| Above a limit, the read gives `Error::Capacity(CapacityError::MessageTooLong)`. The library sends no close frame. After the error it reads no more; a send still works | `tokio-tungstenite-0.29.0/src/lib.rs:297-313` |
| Today each read error ends the connection with no close frame. A browser sees code 1006 | `lib.rs:702` |
| The end of a connection lets go what its hand holds, in the next frame | `lib.rs:724-737` (`Holding`) |
| The engine process has one runtime thread. It parses each message of each connection | `main.rs:46` (`current_thread`) |
| Each `Command` is `Copy` and holds no heap. `SaveShowAs` is a `Request`, not a `Command`. Its path is the only text with no limit in the parse. The path is checked after the parse: 131,072 bytes, no NUL | agent; `show.rs:30, 174-179` (read) |
| The show file, the patch and the fixture definitions never come as a message: the engine reads them from disk | agent (`show.rs:111-115`) |
| `api.connections` is a `watch::Sender<()>`. Each connection holds one receiver until `talk` ends. `serve` waits for all | `lib.rs:145, 180, 230, 497-500` |
| TCP connections come from `axum::serve`. No count, no limit. axum 0.8.9 has no `limit_connections` | `lib.rs:169`; grep of `axum-0.8.9/src` |
| The window opens one socket. At `onopen` it sends `Subscribe`. At `onclose` it shows `disconnected`, waits 1,000 ms, asks `/version`, opens again. It sends nothing again. It does not read the close code | `ui/src/engine.ts:22, 74-84, 98` |
| `tokio-tungstenite` is a dev-dependency of `engine-server` only | `crates/engine-server/Cargo.toml:56-64` |

| The largest valid commands (agent, compact JSON) | Bytes |
|---|---|
| `SaveShowAs`: 131,072 path bytes, each written as `\u00XX` (6 bytes, RFC 8259 section 7), and 26 bytes around it | 786,458 |
| the same, and the two keys are escaped too (14 characters, 5 bytes more for each). The checker ran it: serde_json accepts it | 786,528 |
| `SetGroup`: 512 members and a name | about 16,300 |
| `PutSequence`: 64 items and a name | about 7,300 |

JSON allows any amount of white space, so "the largest valid text" has no end. The limit is set from the largest command with no white space.

| One connection holds | Idle | At worst |
|---|---|---|
| Today (plan of #530, part "memory") | about 0.3 MB (the read buffer of 128 KiB, two channels) | about 5.5 MB (4,099 slots, the reply texts, 32 jobs with a path of 128 KiB each), and the read of today: up to 64 MiB for a message and 16 MiB for a frame |
| After #550 | the same | 5.5 MB and 2 MiB for the read (one frame in the buffer and one message that is not complete): about 7.6 MB |

## Decisions of #550

| # | Decision | Why |
|---|---|---|
| M1 | The limit is 1 MiB, one constant. A `const` assert holds `6 * MOST_PATH_BYTES + 96 <= limit` (26 bytes around the path, 70 for the escaped keys) | No valid command is refused for its size: the owner order has no cut. A later, longer path limit then breaks the build, not a save |
| M2 | Both setters get the limit: `max_message_size` and `max_frame_size` | With the frame default, one frame of 16 MiB is read whole before the check |
| M3 | A message or a frame above the limit: the engine sends a close frame, code 1009, with a reason that names the limit in bytes. Then the connection ends | RFC 6455 section 7.4.1 has 1009 for "a message that is too big". The reason fits 123 bytes (section 5.5: a control frame holds at most 125) |
| M4 | The end is the row "the client closes" of the socket table: the running edit finishes alone, edits not started are dropped, waiting replies are dropped, the hand lets go. Nothing of the large message is parsed | One behaviour for each end of a connection. To answer the waiting requests first would keep a connection that cannot read for up to 32 edits |
| M5 | Only the capacity error gets 1009. Each other read error ends as today, with no close frame | A protocol error is not "too big" |
| M6 | The send of the close frame never waits for the client: one try, then the end | A client that reads nothing must not keep its place (#566) |
| M7 | Text and Binary have the same limit. Binary under the limit stays `NotACommand` | The library has one limit for both |
| M8 | The row of M3 holds in each state, also when the engine stops at that moment: if the connection reads the large message before it sees the stop, its waiting replies are dropped. During the drain of a stop nothing is read (`lib.rs:672-689`), so a message that comes later is never seen | The `select!` at `lib.rs:671` is not biased: the stop and the read can both be ready. The plan can put the stop first if that costs nothing; no test may depend on which one wins |
| M9 | A frame whose header says more than the limit gets 1009, also a Ping or a Pong. A control frame of 126 bytes to 1 MiB is a protocol error: no close frame (M5) | The library checks the length of each frame first (`frame/mod.rs:181`) |

**Risk: the reason can get lost (the TCP reset problem).** When the engine closes a socket that still has bytes it did not read, TCP sends a reset, and a reset can remove the close frame before the client reads it (RFC 9112 section 9.6). This is the case when the header of one frame says "above the limit" and the client still writes the payload.

The Opus check ran it on macOS loopback (axum 0.8.9, the limits of M2, a tokio-tungstenite client; the program is `exp/src/main.rs` in the scratchpad of the planner session):

| Case, 100 runs each | Close code seen | Lost |
|---|---|---|
| two frames: 1 MiB, then 1 byte | 100 | 0 |
| one frame of 1 MiB + 1 byte (the send of the client failed in most runs) | 100 | 0 |
| one frame of 16 MiB (the send of the client failed in each run) | 100 | 0 |
| close 1013 directly after the upgrade, the client sends `"Subscribe"` at once | 100 | 0 |

So on macOS the reason arrived each time. The builder of #550 ran the same program on the CI runner (`ubuntu-latest`, 100 runs for each case, run 47110988206): the close code came in 800 of 800. Windows was not measured. A client that stops at its failed send never reads the close frame: that is the client's choice.

| Option | The reason arrives | Cost |
|---|---|---|
| **A (recommended)**: M2 and M3 as written | on macOS in 400 of 400 runs. By TCP it is sure only when the engine read each byte that the client sent | 2 setters, one match on the error. `engine-server` needs `tungstenite` as a dependency to name the error (it is in the lock file already) |
| B: after the close frame, the engine closes its write side and drops what still comes, until the client closes (RFC 6455 section 7.1.1) | always | axum gives no way to the raw stream (`WebSocket.inner` is private). The way: a `Listener` of our own whose stream does this at its drop. A new module in the accept path |
| C: the library limit is 2 MiB, the server refuses above 1 MiB after the read | always from 1 to 2 MiB, by chance above | two limits, 4 MiB for one read |

With option A, `docs/engine.md` says what a client can see, and names the platforms that were measured. Rows T2 and T5 send in a way that leaves no byte not read. Row T4 accepts a reset, because the CI runs on Linux.

## Decisions of #566

| # | Decision | Why |
|---|---|---|
| K1 | A place is taken in `connect`, after the three refusals of today, and given back when the upgraded task ends or the upgrade is dropped. One calculation decides; one value holds the count of open places | A foreign page (403) must take no place. The receiver of `api.connections` already lives exactly this long, on each way a connection ends: close, read error, tick failed, stop, unwind, an upgrade that never completes (agent: axum drops the callback, `ws.rs:359-365`) |
| K2 | The check and the take are one step | `receiver_count()` and then `subscribe()` are two steps: two requests can both pass (the tests run on many threads) |
| K3 | The limit is 64 | See the table of numbers below |
| K4 | Over the limit: the engine accepts the upgrade, sends close code 1013 with a reason that names the limit, and ends. It makes no hand, no worker, no slots. The send is one try (M6). This task has no place, and `serve` does not wait for it | A page cannot read the HTTP status of a failed WebSocket handshake: it sees only code 1006. It can read the code and the reason of a close frame. 503 is also the answer of an engine that stops, so a script could not tell the two apart |
| K5 | Plain routes (`/version`, `/health`) take no place | They hold nothing after the reply |
| K6 | **Choice for the lead:** the last free place is kept for an app window (origin `tauri://localhost` or `http://tauri.localhost`). Each other client gets a place only while fewer than 63 are open; an app window while fewer than 64 are open. "Other" is a client with no origin, the UI in a browser (port 5174) and the page of an end-to-end run. So the others hold at most 63, and 62 while one window is connected: the free place then waits for a second window | See "Why a kept place" |

| Limit | Worst memory (7.6 MB each) | Idle (0.3 MB each) | Above the honest use |
|---|---|---|---|
| 16 | 122 MB | 5 MB | too near: the end-to-end run has about 12 at one time (agent: an estimate, not measured) |
| 32 | 243 MB | 10 MB | about 2.5 times |
| **64 (recommended)** | 486 MB | 19 MB | about 5 times |
| 128 | 973 MB | 38 MB | about 10 times |

The plan measures the largest count of one full `npm test` run first (a count in a throwaway build) and writes it into this table. If it is above 16, the lead decides the limit again.

**Why a kept place.** The limit makes a new failure. Today a script that opens sockets and does not close them costs 0.3 MB each: 64 of them are 19 MB, and the window still connects. With the limit, the same script takes each place. Scene on the owner's rig: a helper script hangs in a loop during a show and holds 64 sockets. The owner closes the window by mistake and opens it again. The window shows `disconnected` for good. The lights keep their last look, and nobody can change them, until the owner finds the script. With a kept place the window connects. The origin is no security (a program can send any header): the kept place is for a broken program, not for a hostile one. `docs/engine.md:126` says that a local program needs no key.

| K6 option | The scene | Cost |
|---|---|---|
| **a (recommended)**: 64 places, one kept for the app window | the window connects | one more input of the calculation, 4 rows, 2 doc sentences |
| b: 64 places for all | the window is locked out until the script ends | none |

The lead chose option a (mail 237).

## State rows

The socket table of `docs/engine.md:162-172` gets one row (#550).

| Event \ connection | Idle | Editing | Edits full | Slots full |
|---|---|---|---|---|
| a message or a frame above 1 MiB | close 1009, end | close 1009, end; the running edit finishes alone, its reply dropped; edits not started are dropped | as Editing | as Editing |

#566 gets a new table beside "Who may open `/api`" (`docs/engine.md:118-124`). The table below is for option a. "Others" are clients with another allowed origin or none.

| # | Open, windows and others together | Who asks | Result |
|---|---|---|---|
| A1 | fewer than 63 | any client | a place |
| A2 | 63 | an app window | a place (the last) |
| A3 | 63 (63 others, or 62 others and a window) | another client | close 1013 |
| A4 | 64 | any client | close 1013 |
| A5 | 63 others | an app window, then a second one | a place, then close 1013 |
| A6 | any | a foreign origin | 403, no place taken (also at 63 and at 64) |
| A7 | any | the engine does not run | 503, no place taken (also at 64) |
| A8 | 64 | one connection ends (each way of K1) | its place is free: the next request gets it, by A1 to A3 |
| A9 | 64 | the engine stops | each connection ends by the socket table; `serve` ends when all ended. A client that reads nothing can hold this for good, as today (follow-up F4) |

With option b, rows A2, A3 and A5 go, and A1 reads "fewer than 64".

## Tests

Each test is on the stepped engine or reads replies only: no test asserts a time. **Rows T11 to T16 are one test function on one engine**, one row after the other: the engine runs in the test process (`tests/common/mod.rs:160`), so 64 connections are about 130 file descriptors there, and the default limit of a macOS shell is 256. The plan counts the descriptors of that test, on a Mac and on the CI runner, before code. A new helper in `tests/common` reads a close frame and gives its code and reason (`closes`, `api.rs:1330`, does not look at them).

| # | Row | Expected | Notes |
|---|---|---|---|
| T1 | a text of exactly 1,048,576 bytes: `"Query"` and spaces. One time in one frame, one time in two frames | a `Picture` each time; the connection stays | kills a limit that is 1 too small |
| T2 | a text of 1,048,577 bytes in two frames: 1,048,576 bytes, then 1 byte | the next thing that the client reads is the close frame: 1009, the reason with `1048576`. No reply comes before it | the engine read each byte, so no reset |
| T3 | `SaveShowAs` with an absolute path of 131,072 bytes: `/`, 131,059 times `\u0001`, `.bossylights`, each character escaped, and both keys escaped (786,528 bytes) | a `SaveFailed` reply with `CannotWrite` (the name is longer than 255 bytes: `show.rs:291, 296`), not a close; a `Query` after it is answered | the largest valid command passes both limits. A path that is not absolute gets `InvalidPath` before the size matters (found by the check of the plan of #550) |
| T4 | one frame whose header says 1,048,577 bytes, with its payload | the stream ends, no reply. The test accepts the close frame or a reset | the reset problem: it asserts only what is always true |
| T5 | one frame header that says 1,048,577 bytes, no payload (a raw TCP client), or Binary in two frames as T2 | close 1009 | the frame limit (M2), with no reset |
| T6 | Editing (an open is held, as the tests of #530 hold one), then T2 | close 1009; the held edit finishes; the next edit of that connection never starts (the picture of another connection shows it) | M4 |
| T7 | end to end: the connection holds a press on a DDP output, then T2 | the next frame has the bytes with the press let go | the hand, `Holding` |
| T8 | end to end: connection 1 does T2; connection 2 presses | the press of connection 2 is in the next frame: the bytes and the frame number (`Event::Handed`) | the done-when of #550 |
| T9 | a read error that is no capacity error: the client drops TCP; a Ping of 126 bytes | no close frame, as today | M5, M9 |
| T9b | a Ping whose header says 1,048,577 bytes, no payload | close 1009 | M9 |
| T10 | a table over the admission calculation: rows A1 to A5, A8 | as the table | a calculation, no socket |
| T11 | 64 connections are open; each answers a `Query` | 64 pictures | |
| T12 | the 65th | the first thing that it reads is close 1013 with the reason. Then each of the 64 answers again | the client sends nothing before it reads, so no reset |
| T13 | end to end: at 64, connection 1 presses | the bytes in the next frame | the done-when of #566 |
| T14 | each way of K1 gives the place back: the client closes; the client drops TCP; T2; a raw client sends the upgrade request and closes before the reply | after each, a new client gets a place. The test asks again until it has one (hang guard 10 s) | the give-back runs on the task of the connection |
| T15 | at 63: a foreign origin gets 403; then an app window asks. At 64: a foreign origin. Then the engine stops and a client asks | 403; a place (the 403 took none); 403; 503 | A6, A7. At 64 a refusal that takes a place cannot be seen, so the 403 comes at 63 |
| T16 | 63 with no origin; one more with none; one with `tauri://localhost`; a second window | close 1013; a place; close 1013 | A3, A2, A5 (option a) |

| Mutant | Killed by |
|---|---|
| the limit is off by one | T1, T2 |
| one way of K1 does not give the place back | T14 |
| a refusal with 403 takes a place | T15: the window after the 403 at 63 gets no place |
| `<` for `<=` in the kept place | T10, T16 |

## Expected answers from outside the code

| Answer | Source |
|---|---|
| 1009, "a message that is too big for it to process" | RFC 6455 section 7.4.1 |
| 1013, "Try Again Later" | the IANA registry "WebSocket Close Code Numbers". I wrote it from memory: the plan reads the entry and quotes it |
| a close reason has at most 123 bytes | RFC 6455 section 5.5 |
| 6 bytes for one escaped character | RFC 8259 section 7 |
| a page gets no HTTP status of a failed handshake, and gets `code` and `reason` of a close | the WHATWG WebSockets standard, `CloseEvent`. From memory: the plan quotes it |
| the reset problem | RFC 9112 section 9.6, RFC 6455 section 7.1.1 |

## Files, edges, slices

| Slice | Files | On or dark |
|---|---|---|
| 1: #550 | `crates/engine-server/src/lib.rs` (`connect`, `serve_socket`, one constant with its assert), `show.rs` (`MOST_PATH_BYTES` becomes `pub(crate)`), `Cargo.toml` (`tungstenite`), `tests/common`, a file in `tests/routes/` or `scenarios/`, `docs/engine.md` (the row, the limit, what a client can see) | on |
| 2: #566 | `lib.rs` (`Api`, `connect`), the same test folders, `docs/engine.md` (the table of places), the module doc of `lib.rs:15-20` | on |

Edges: no new crate. `tungstenite` 0.29.0 is MIT or Apache-2.0 and is in `Cargo.lock`; the plan checks `scripts/layers.mjs` and the licence check. `crates/wire` does not change, so `ui/src/engine-api.ts` and the API version stay. The window is not changed: it shows `disconnected` and tries again each second, as today.

## Follow-ups (proposals, the lead opens them)

| # | What | Why not here |
|---|---|---|
| F1 | The window says why the engine closed or refused its connection (1009, 1013) | a new text in the window: its catalog row comes first (#102) |
| F2 | The engine has no limit for TCP connections. A process that the macOS desktop starts has 256 file descriptors (`launchctl limit maxfiles` on this machine; no `setrlimit` in the code). About 250 TCP connections that send nothing can take the descriptors that a device or the show file needs | another resource and another place (the accept loop). **Not checked by a run**: the issue needs one first |
| F3 | Option B of the reset problem | only if a run on Linux or Windows loses the close frame, or the lead decides that the reason must always arrive |
| F4 | A client that reads nothing holds a clean `Stop` for good: its task waits in a send (`lib.rs:657, 666, 687`), and `serve` waits for each connection (`lib.rs:180`). **Read, not run.** A failed tick is not held (`talk`, `lib.rs:633-636`) | true before this floor; it is not a limit. The lead looks if an issue has it already |

## Risks and what I did not check

| | |
|---|---|
| The parse of a 1 MiB message runs on the one runtime thread | I did not measure it. A press of another connection waits for it. The plan measures one parse of row T3 and writes the number into the doc. No test asserts it |
| When the limit is reached, a script cannot send `Stop` | the reason tells why. #268 (the Stop item of the menu) must know this |
| The 64 real sockets of T11 to T16 | I did not run them. Loopback handshakes are fast; if the test is slow, the plan says how long |
| The largest count of the end-to-end run | an estimate of the agent (about 12). The plan measures it |
| 1013 and the WHATWG rule | from memory, see above |
| A client that reads no replies keeps its place for good | as today for its memory (`docs/engine.md:174`). With option a it cannot lock the window out |
| The reset problem on Windows, and in the web view of the app | not measured. macOS and the Linux CI runner lost no close frame (1,200 runs) |

## Findings of the Opus check (3 Dec, all in)

The verdict was "floor ok after changes". The check read each fact (all true) and ran the reset cases.

| # | Finding | Where it went |
|---|---|---|
| 1 | At 64 a 403 that takes a place cannot be seen | T15 sends it at 63 |
| 2 | The reset risk did not show on macOS: 400 of 400 runs got the code | the risk section has the numbers; F3 is less urgent |
| 3 | The largest valid command is 786,528 bytes: the keys can be escaped too | the table, M1 (96 for 26), T3 |
| 4 | With the kept place the others get 62 while a window is connected | K6 and rows A1 to A5 say it |
| 5 | A large message can win against a stop of the engine in the `select!` | M8 |
| 6 | A client that reads nothing holds `serve` at a stop | A9, F4 |
| 7 | The 64 sockets are about 130 descriptors in the test process | one test function; the plan counts |
| 8 | Missing rows: a Ping above the limit, a Ping of 126 bytes, exactly 1 MiB in two frames, the refused task and `serve` | M9, T9, T9b, T1, K4 |
| 9 | Words: which origins are "others"; `SaveShowAs` is a `Request`; the read of today in the memory table | K6, the facts, the memory table |
