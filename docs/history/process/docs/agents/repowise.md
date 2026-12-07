# Repowise in the Bossylights crew

| When | Crew guidance |
|---|---|
| Start a ticket or plan a change | Use [the Repowise skill](../../.agents/skills/use-repowise/SKILL.md) before a broad source search. Find the owner, its callers and relevant decisions. Confirm a useful result at the exact ticket commit. |
| Build or review code | Use the index to find affected callers and candidate tests. It does not replace the layer rules, `verify` or CI. |
| Plan the lanes | Use branch overlap to find a possible collision. The current branch diff and a trial merge decide the order. |
| Verify the product | Keep the functional checker independent. Give it the user journey and expected output, not code-index answers. |
| Hand over or finish | For a useful result, name the indexed SHA, the ticket SHA and the source that you checked. Keep the one main-checkout index; do not copy or remove it with a ticket worktree. |

The local setup has no model or embedder. A result marked `no-llm-provider` is normal. If there is no usable result, use Git and the source and continue the ticket. Do not treat index availability as a merge gate.
