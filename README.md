# Bossylights

A lighting desk for a working operator in small clubs, on mobile rigs and at DJ sets. In function it is a clone of QLC+. It is one desktop app on macOS.

Version 1 is complete when the owner busks one full night by hand on the garage rig, with no fault.

## How it works

- The engine is a separate process. It sends the DMX output. The DMX output continues when the UI fails.
- The UI talks to the engine over a WebSocket.
- The desktop app starts the engine and shows the UI in a window.
- Outputs in version 1: ENTTEC DMX USB Pro and DDP.

## Commands

| Task | Command |
|---|---|
| Install | `npm install` |
| Start the desktop app | `npm run dev` |
| Start the engine only | `npm run engine` (API on `127.0.0.1:7744`) |
| Start the engine with a fixture library | `npm run engine -- --fixtures <folder>` |
| Start the UI in a browser | `npm run engine` and `npm run ui`, then open http://127.0.0.1:5174 |
| Build | `npm run build` |
| Run all tests | `npm test` |
| Run the browser tests | `npm run test:e2e` |

## Files

| File | What it gives |
|---|---|
| `PRODUCT.md` | What the desk does in version 1 |
| `DECISIONS.md` and `decisions/` | The decisions of the owner, and the reasons |
| `plan/` | The work items. The folder of an item gives its state. |
| `GLOSSARY.md` | The terms of the UI |
| `AGENTS.md` | The rules for agents |

## Folders

| Folder | What it holds |
|---|---|
| `crates/` | The engine in Rust |
| `shell/` | The desktop app |
| `ui/` | The UI |
| `e2e/` | The browser tests |
| `visualizer/` | The 3D view of the rig. It gets its connection to the engine in VISUALIZER. |
| `fixtures/qlcplus/` | Fixture definitions from the QLC+ library |
| `reference/` | Recordings of the hardware |

Licence: GPL-3.0.
