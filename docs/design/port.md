# The engine port

Phase 2 of #673. The UI talks to one port. Two engines are behind it. One contract suite runs against both engines and the Theory Lab, and compares the frame bytes.

```mermaid
flowchart LR
  UI["UI<br/>ui/src/engine.ts"] --> P["Engine port<br/>ui/src/port.ts<br/>wire requests in, wire replies out"]
  P --> S["socket-port.ts<br/>WebSocket"] --> R["Rust engine<br/>crates/engine-server"]
  P --> B["browser-port.ts<br/>WebAssembly"] --> W["In-browser engine<br/>crates/browser-engine"]
  C["Contract suite<br/>contract/port.test.mjs"] --> S
  C --> B
  C --> L["lab-port.mjs"] --> T["Theory Lab<br/>simulation/"]
```

| Part | What it is | Where |
|---|---|---|
| Port | `send(request)`, `close()`, and the events `opened`, `reply`, `lost`. Requests and replies are the types of `crates/wire`. There is no new API | `ui/src/port.ts` |
| Command queue | One queue: the engine takes the requests in the order sent and replies in the same order (DP1.1) | each engine |
| Snapshot | `Picture` and `Changed` carry `frame`: the bytes of all channels of the last frame, in full each time, never a change (DP5.1) | `crates/wire` |
| Time | The in-browser engine reads no clock. The page gives the time with each call. The Rust engine takes the time from its tick thread | `browser-port.ts`, `crates/engine` |
| Choice of engine | `?engine=browser` opens the in-browser engine. A `ws:` address opens the Rust engine | `ui/src/connection.ts` |

## Selection of the in-browser engine

Two candidates: the engine core compiled to WebAssembly, or a new engine in JavaScript. The selection uses the Information Axiom (skill `axiomatic-select`). The functional requirements only:

| FR | Design range | WebAssembly | JavaScript | Evidence |
|---|---|---|---|---|
| Share of contract rows with the same bytes as the Rust engine | >= 0.99 | 0.97 to 1.0 (P 0.33) | 0.80 to 1.0 (P 0.05) | both estimated |
| Share of commands with the same refusal as the Rust engine | >= 0.99 | 0.95 to 1.0 (P 0.20) | 0.70 to 1.0 (P 0.03) | both estimated |
| All FRs | | P 0.07 | P below 0.01 | |

WebAssembly wins. It runs the same core, Rig and looks crates as the Rust engine. JavaScript must copy the Mixer, the Rig and the checks a third time, after the Rust engine and the Lab. The decision changes if the code that joins the crates in `crates/browser-engine` gets so large that its range falls to 0.80 to 1.0.

The non-functional constraints are a separate table. The design lead owns them (D-10):

| Constraint | Value now | Evidence |
|---|---|---|
| Size of the `.wasm` file, release build | 1.07 MB | measured |
| Imports of the module | none | measured |
| Toolchain | the target `wasm32-unknown-unknown` of rustup; no `wasm-bindgen` | measured |
| Exports | five functions; `no_mangle` is the only unsafe code (rule 6) | `crates/browser-engine/src/exports.rs` |

## The contract

`npm run test:contract` builds both engines and runs `contract/port.test.mjs`. Each case starts a fresh engine, sends its commands, then reads one picture. 12 cases on 3 engines, and one wire check: 37 tests.

| Case | Frame bytes 1 to 6 | Master | Blackout |
|---|---|---|---|
| nothing plays | 0 0 0 0 0 0 | 255 | off |
| a pad press starts its look | 255 128 0 255 128 0 | 255 | off |
| Master 200 scales the look, with one rounding | 200 100 0 200 100 0 | 200 | off |
| Master at half | 128 64 0 128 64 0 | 128 | off |
| Master at 0 | 0 0 0 0 0 0 | 0 | off |
| Blackout hides the look | 0 0 0 0 0 0 | 255 | on |
| Blackout off shows the look again | 255 128 0 255 128 0 | 255 | off |
| Master set under Blackout shows when Blackout goes off | 200 100 0 200 100 0 | 200 | off |
| the Blackout latch hides the look | 0 0 0 0 0 0 | 255 | on |
| the latest pad press wins | 0 0 255 0 0 255 | 255 | off |
| a press of the first pad again wins again | 255 128 0 255 128 0 | 255 | off |
| a look that does not exist is refused (`NoSuchLook`), nothing changes | 255 128 0 255 128 0 | 255 | off |

Wire check, Rust engine only: a DDP output on a local UDP port sends the same 510 bytes as the `frame` of the picture.

## Findings

| Finding | What it means | Now |
|---|---|---|
| `Query` of the Rust engine answers the last painted picture. The server paints twice a beat | A picture can come before the commands sent before it | The suite sends a marker (a raw hold on channel 512) and reads pictures until the marker shows. One queue makes this exact |
| The picture carried only the raw holds (#634) | The screen could not show the value on the light | `frame` is in each `Picture` and `Changed`. No view draws it yet: that is Phase 3 |
| The in-browser engine joins the crates on one thread. The slot of a play and the count of Blackout holders are a second copy of the code in `crates/engine/src/front.rs` | A change there can make the two engines differ | The contract suite finds a difference for the slice commands only |
| The in-browser engine refuses with `NotACommand`: direct holds of a light, StopLook, EndFlash, mix rules, outputs, fixtures from the library | The UI can show a refusal that the Rust engine does not give | The contract has rows for the slice only |
| The Lab adapter changes a 16-bit colour to a byte with the coarse byte (`>> 8`) | The Lab is the reference for the Mixer, not for the Rig | The table uses 0, 0x8000 and 0xFFFF, where all rules agree |
