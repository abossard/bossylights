# Repowise in the Bossylights crew

| When | Crew guidance |
|---|---|
| Start a ticket or plan a change | Use [the Repowise skill](../../.agents/skills/use-repowise/SKILL.md) before a broad source search. Find the owner, its callers and relevant decisions. Confirm a useful result at the exact ticket commit. |
| Build or review code | Use the index to find affected callers and candidate tests. It does not replace the layer rules, `verify` or CI. |
| Plan the lanes | Use branch overlap to find a possible collision. The current branch diff and a trial merge decide the order. |
| Verify the product | Keep the functional checker independent. Give it the user journey and expected output, not code-index answers. |
| Hand over or finish | For a useful result, name the indexed SHA, the ticket SHA and the source that you checked. Keep the one main-checkout index; do not copy or remove it with a ticket worktree. |

The local setup has no model or embedder. A result marked `no-llm-provider` is normal. If there is no usable result, use Git and the source and continue the ticket. Do not treat index availability as a merge gate.

## Give each builder a repository question

| Step | What the builder does |
|---|---|
| Brief | The lead names a question that affects this ticket. For example: which tests exercise the USB adapter when there is no port? |
| Plan | Use `search_codebase` to locate the owner. Use `get_context` on the path for callers or tests. Follow `get_why` only if an earlier decision matters. |
| Before an edit to shared code | Check the named callers and possible branch overlap against Git. Ask the planner about a collision before editing shared files. |
| Hand-over | Record the useful query, indexed commit, ticket commit, and one path you confirmed. Say what it changed in the plan, or what the index could not answer. |

Use the `repowise` server for Bossylights. `repowise-sattle` indexes a different repository. For a ticket without a plan, use a short work note.

Do not require a count of searches. Stop when the question is answered. If the index is stale, check the path at the ticket commit. If the index is unavailable, continue with Git. Do not give code-index results to an independent functional checker.
