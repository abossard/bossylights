---
name: use-repowise
description: Use when you look up code, callers, decisions or branch overlap for a Bossylights ticket. Check results at the ticket commit.
---

# Use Repowise to find the right code

| Your question | Start here | Check the result |
|---|---|---|
| Where does this happen? | `search_codebase` for a name or phrase. For a how or why question, use `get_answer`. | Open the cited file at the ticket SHA. A low-confidence answer is a lead. |
| Who calls it? What else changes? | `get_context` with the paths and `callers`, `callees` or `references`. Use `get_symbol` for one symbol ID returned by a previous call. | Check the callers on the branch. For a module edge, check `scripts/layers.mjs`. |
| Why is it this way? | `get_why` for the path. | Read the cited decision, issue or commit. The index does not make product decisions. |
| Is another ticket changing the same files? | From the main checkout, run `repowise overlap --base origin/main --branch wip/<N>`. | Check the open pull requests, the lane map and the actual diffs. Overlap is not a merge conflict. |
| Which tests might cover it? | Use `repowise impacted-tests <base>...<head>` if coverage is stored. `repowise health` can suggest a file to inspect. | No coverage or no hits does not mean no tests are needed. Run the checks that the ticket requires. |
| What should the next builder read? | Save the useful query, indexed SHA and one confirmed path in the hand-over. | Record the ticket SHA and the check that established the result. Do not copy a whole search response. |

## Start with the index, finish at the ticket commit

One index lives in the main checkout. Do not initialize one in each ticket worktree. From the ticket checkout, compare the index, main checkout and ticket commits:

```sh
main_checkout=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
(cd "$main_checkout" && repowise status --format json) | jq -r '.state.last_sync_commit'
git -C "$main_checkout" rev-parse HEAD
git rev-parse HEAD
```

The index can be current for the main checkout and still lack a merged change on `origin/main` or an unmerged ticket change. Check a citation with `git show <ticket-sha>:<path>` or `git grep -n <name> <ticket-sha>`. If the index is stale for the main checkout itself, run `repowise update` there. Do not switch, reset or clean the checkout to refresh the index.

## One example in Freehand

```sh
freehand mcp tools repowise
freehand mcp call repowise search_codebase '{"query":"stop_outputs","kind":"implementation","limit":3}'
freehand mcp call repowise get_context '{"targets":["crates/engine/src/front.rs"],"include":["callers"]}'
```

Use `freehand mcp tools repowise <tool>` for its arguments. Without MCP, use `repowise search` and `repowise context` in the main checkout. If the index is unavailable or cannot answer, use Git and the source. Report the gap and continue.

**The functional verifier does not use the code index.** It uses the product, independent expected values, wire captures and screenshots. Search results, test suggestions and health scores are not proof that the desk works.

**Keep it local.** Keyword search and cited results work without a model. Do not publish the repo, enable a provider, send code to an embedder or change agent hooks as part of a ticket. Ask the owner first. Keep the index out of Git and out of worktree cleanup.
