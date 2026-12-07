---
type: object
title: Owner trials
description: Owns proof from a real owner run on physical lights.
cluster: checks-and-proof
universe: live
status: verified
entity: proof/tried.json
accuracy: 100
accuracy_basis: The trial command, check, issue, and root rule were read.
confidence: 94
confidence_basis: The JSON file is absent, and GitHub cannot prove author identity.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Owner trials

`proof/tried.json` holds the owner's own verified hardware words.
`npm run tried` writes one trial through the flow for an owner check.

## Why this shape

Automated tests do not replace a real light check.
The trial record connects owner words to a proof row and its test files.

## Shape

- One answer starts with the `verified_human` marker.
- The command hashes the row's end-to-end test files.
- The trial changes only `proof/tried.json`.
- The file goes in its own pull request.
- A changed test can make the trial stale.

Citations: `scripts/tried-run.mjs:1-73`,
`scripts/tried.mjs:8-137`,
`scripts/check-tried.mjs:1-22`,
`AGENTS.md:30`,
https://github.com/abossard/bossylights/issues/499,
https://github.com/abossard/bossylights/issues/503.

## Connected to

- **owns:** the durable record of owner trials.
- **owned-by:** the owner and `npm run tried`.
- **joins:** proof table, hardware kit, and exception rules.
- **looks-like-but-is-not:** a test report from an agent; the owner must supply the answer.

## If you change this

- **Hits:** the proof view, trial check, CI commit checks, and hardware evidence.
- **Does not hit:** nightly mutation plants.

## Surfaces

| Surface | Role |
|---|---|
| Owner | supply `verified_human` words |
| `npm run tried` | write |
| `check-tried.mjs` | enforce the one-file commit |

## See

- Command: [tried-run.mjs](../../../../../scripts/tried-run.mjs)
- Proof issue: https://github.com/abossard/bossylights/issues/499
- Authorship gap: `docs/agents/rules.md:23`
