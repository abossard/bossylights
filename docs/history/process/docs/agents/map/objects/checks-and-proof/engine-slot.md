---
type: object
title: Engine slot
description: Owns one slot on the machine for real test engines.
cluster: checks-and-proof
universe: live
status: verified
entity: crates/engine-slot/src/lib.rs
accuracy: 100
accuracy_basis: The lock code, package use, and engine-slot issue were read.
confidence: 97
confidence_basis: Open issues name narrow leaks, but the main path for the lock is live.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Engine slot

The engine slot serializes all real test engines on one machine.
The lock stays outside the test process.

## Why this shape

Two engines in one test host can change product timing and output state.
The slot gives each real engine one clean turn.

## Shape

- `Engine::start` takes the slot before its test clock starts.
- A Playwright app suite wraps the command with `engine-slot`.
- A Rust test suite takes the slot internally.
- `cargo test` must not receive an outer engine-slot wrapper.

Citations: `crates/engine-slot/src/lib.rs:1-95`,
`AGENTS.md:10`, `package.json:24`,
https://github.com/abossard/bossylights/issues/319,
https://github.com/abossard/bossylights/issues/322,
https://github.com/abossard/bossylights/issues/624.

## Connected to

- **owns:** the lock for test engines on one machine.
- **owned-by:** each test engine start path.
- **joins:** check suite, functional verification, and night kit.
- **looks-like-but-is-not:** the machine lock for verify that issue 615 proposes.

## If you change this

- **Hits:** app tests, Playwright wrappers, release checks, and night verification.
- **Does not hit:** unit calculations with no real engine.

## Surfaces

| Surface | Role |
|---|---|
| Test engine | acquire |
| Playwright app suite | wrap |
| Open issue 322 | track known gaps |

## See

- Source: [engine-slot](../../../../../crates/engine-slot/src/lib.rs)
- Owner rule: https://github.com/abossard/bossylights/issues/319
