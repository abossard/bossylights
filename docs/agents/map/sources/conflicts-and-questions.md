---
type: source
title: Conflicts and owner questions
description: Records current winners, unresolved conflicts, and explicit choices by the owner.
accuracy: 100
accuracy_basis: Each row cites the competing sources and its current issue state.
confidence: 97
confidence_basis: Open owner questions stay open and do not receive invented answers.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
status: verified
---

# Conflicts and owner questions

The map preserves conflicts instead of smoothing them into one rule.

## Current source conflicts

| Conflict | Current result | Accuracy | Confidence |
|---|---|---:|---:|
| Crew models and harness | [#631](https://github.com/abossard/bossylights/issues/631) controls; older owner-rule rows are stale | 99 | 99 |
| Code check and functional check | Both exist; a functional verifier must not read code or diffs | 97 | 96 |
| Worktree count and reuse | #631 C9 and C10 control the one writer plus one verifier model | 98 | 94 |
| 30 percent and 60 percent hand-over | 60 percent is the Freehand workaround; 30 percent remains the written standing rule | 96 | 92 |
| Shared DMX addresses | Owner decision is open; code currently refuses overlaps | 98 | 90 |
| `proof/tried.json` authorship | The file rule is live; the check cannot prove the account author | 99 | 99 |
| QLC+ scope | Issue #88 says that fixture files are the only QLC+ product input | 100 | 100 |
| V1 scope | Issue #147 controls; older map and product pages need repair | 98 | 96 |
| Pushes after merge | The proposed `landed` check remains open | 98 | 98 |
| Live watcher | The watcher code exists; active Freehand typing remains blocked | 98 | 95 |

## Owner questions

| Question | Evidence |
|---|---|
| Which shared-address option applies? | https://github.com/abossard/bossylights/issues/406 |
| Which exception route replaces interim Option A? | https://github.com/abossard/bossylights/issues/557 |
| Which CI runner and numeric range can test real-time policy? | https://github.com/abossard/bossylights/issues/375 |
| Does a GitHub `landed` check protect pushes after a merge? | https://github.com/abossard/bossylights/issues/609 |
| Which profile for one full night controls the verification kit? | https://github.com/abossard/bossylights/issues/632 |
| Which Node 24 shell setup applies to Freehand? | https://github.com/abossard/bossylights/issues/631 |
| Which parallel design track follows the current shadow-byte phase? | https://github.com/abossard/bossylights/issues/519 |

## Rules for a conflict

1. Keep both source statements.
2. Name the current source or mark the decision open.
3. Do not infer an owner answer from a commit or model agreement.
4. Change the stale document in its own ticket.
