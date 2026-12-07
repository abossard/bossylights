---
type: object
title: Check suite
description: Owns the left-shift checks and the full CI command.
cluster: checks-and-proof
universe: live
status: verified
entity: package.json
accuracy: 98
accuracy_basis: Package scripts, CI workflows, and all check files were inspected.
confidence: 98
confidence_basis: Open issues name narrow check gaps without replacing the suite.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Check suite

`npm test` is the full repository check command.
CI runs the same command on Linux and macOS.

## Why this shape

One command gives the branch one common gate.
Small checks catch code, text, licence, timing, proof, and rule failures early.

## Shape

| Part | Purpose |
|---|---|
| `test:checks` | run script tests, nine policy checks, and `test:process-map` |
| `test:process-map` | check map contracts, scores, generated indexes, links, and citations |
| `test:rust` | format, clippy, compile checks, and Rust tests |
| `test:proof` | prove requirement tags and proof counts |
| `test:release-shell` | reject named test-only release symbols |
| `test:ui` | type, lint, and test the UI |
| `test:e2e` | test the real app in Playwright |
| `test:catalog` | test controls and the control catalog |
| `test:scorecard` | print the product scorecard |

Citations: `package.json:17-26`,
`.github/workflows/ci.yml:14-132`,
https://github.com/abossard/bossylights/issues/101,
https://github.com/abossard/bossylights/issues/413,
https://github.com/abossard/bossylights/issues/499.

## Connected to

- **owns:** the local and CI check sequence.
- **owned-by:** package scripts and workflows.
- **joins:** all checks, proof table, engine slot, and release rules.
- **looks-like-but-is-not:** `npm run verify`; verify is reach-scoped.

## If you change this

- **Hits:** CI, verify reach, proof, tests, and the product scorecard.
- **Does not hit:** the state model of the product by itself.

## Surfaces

| Surface | Role |
|---|---|
| Developer | run |
| CI | run on every gate |
| Verify | select reached suites |

## See

- Source: [package.json](../../../../../package.json)
- CI: [ci.yml](../../../../../.github/workflows/ci.yml)
