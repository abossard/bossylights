---
type: object
title: Verification kit
description: Owns the live kit for verification without source code.
cluster: checks-and-proof
universe: live
status: verified
entity: docs/agents/verification-night.md
accuracy: 96
accuracy_basis: The live Part A kit is direct, while planted-bug and full-night parts remain planned.
confidence: 93
confidence_basis: Part A is live, but the full night, soak, and fault recovery remain open.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Verification kit

The verification kit tests the product as a user runs a night show.
The verifier does not read the implementation or the diff.

## Why this shape

Product evidence must come from visible screens, controller input, and output bytes.
The kit must not accept the builder's captures or expected values.

## Shape

- Expected answers come from hand tables, manuals, fixture files, standards, or owner words.
- A witness receives the actual network output.
- Browser screenshots cover desktop and phone widths.
- The clock comes from outside the implementation.
- Part A uses ad-hoc planted failures to prove a review boundary.
- A measured rate for finding bugs in the product remains open under issue 632.
- The full kit will add a six-hour soak and recovery from software faults.

Citations: `docs/agents/verification-night.md:1-65`,
`scripts/agents/verify-night.mjs:1-196`,
`scripts/agents/night-witness.py:1-42`,
https://github.com/abossard/bossylights/issues/631,
https://github.com/abossard/bossylights/issues/632,
https://github.com/abossard/bossylights/issues/660.

## Connected to

- **owns:** functional verification evidence for one run.
- **owned-by:** the independent verifier.
- **joins:** verification, engine slot, proof table, and owner trials.
- **looks-like-but-is-not:** a code test; it must not read code.

## If you change this

- **Hits:** verification skill, witness code, operational profile, and escape counts.
- **Does not hit:** CI unless a workflow later names the kit.

## Surfaces

| Surface | Role |
|---|---|
| Person or controller | send input |
| Witness | observe bytes |
| Browser | observe screens |
| Functional verifier | report evidence |

## See

- Source: [verification-night.md](../../../verification-night.md)
- Controlling issue: https://github.com/abossard/bossylights/issues/632
- Independent-run rule: https://github.com/abossard/bossylights/issues/631
