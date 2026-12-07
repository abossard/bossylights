---
type: object
title: Crew roles and harnesses
description: Owns the active crew roles and their model assignments.
cluster: crew-and-board
universe: live
status: verified
entity: docs/agents/orchestration.md
accuracy: 96
accuracy_basis: Issue 631 controls the roles, while repository role rows still contain older assignments.
confidence: 96
confidence_basis: The owner issue is current, but the architect pane is still active in a separate track.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Crew roles and harnesses

The latest owner decision in [issue 631](https://github.com/abossard/bossylights/issues/631)
controls the active harness.

| Role | Active harness and model |
|---|---|
| Lead and planner | Freehand, GPT 6.2 Astra, xhigh reasoning |
| Builder | Freehand, GPT 6.2 Sol, high or xhigh reasoning |
| Reviewer and verifier | Copilot, Gemini 4 Neon, xhigh, long context |
| Architect on #519 | One Freehand author pane with separate Copilot design breakers |
| Artifact writer | One Claude Code session |

## Why this shape

Each role has a narrow job and a separate evidence path.
The role split reduces accidental use of one draft as review evidence.

## Shape

- The lead runs the queue.
- The planner controls the road steps.
- A worker builds one ticket.
- A functional verifier uses the product and outside expected answers.
- A design breaker checks scenarios in the document.

Citations: `docs/agents/orchestration.md:3-18`,
`docs/agents/owner-rules.md:9-12`,
https://github.com/abossard/bossylights/issues/519,
https://github.com/abossard/bossylights/issues/631,
https://github.com/abossard/bossylights/issues/631#issuecomment-7393200603.

## Connected to

- **owns:** role boundaries and model assignment.
- **owned-by:** the owner's issue decisions.
- **joins:** lead playbook, checker agent, and verifier process.
- **looks-like-but-is-not:** a pane name; the role names the job.

## If you change this

- **Hits:** the lead playbook, crew watcher, ticket review, and owner rules.
- **Does not hit:** GitHub Actions model jobs.

## Surfaces

| Surface | Role |
|---|---|
| Owner | approve assignments |
| Lead | brief each role |
| Pane watcher | observe pane state |
| `#147` | carry current crew state |

## See

- Source: [orchestration.md](../../../orchestration.md)
- Current decision: https://github.com/abossard/bossylights/issues/631
- Live ledger: https://github.com/abossard/bossylights/issues/147
