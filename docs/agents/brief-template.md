# Worker brief template

The lead writes `crew/t-<ticket>.md` in the shared crew folder. Put only the instructions for this ticket in it.
The [crew process](orchestration.md) links to the live step skills. The [skill index](../../AGENTS.md#skills) lists all local skills.

Link to each file or folder in Git that a worker needs to open. Name private inputs, example paths and paths that a command creates as such.

```markdown
# w-<ticket>: <what the owner gets> (#<ticket>)

| Read | For |
|---|---|
| #<ticket> | the boxes |
| <design doc section> | the rule it builds |
| <issue comment or decisions page question> | what the owner decided |

| Rule | |
|---|---|
| Kind | behaviour or module edge (plan first) / real-time core (plan to the planner) / test, CI or doc fix (no plan) |
| Owns | the files this worker may write. Hands off: <files another worker owns> |
| Out of scope | <what not to touch>. Another defect: one line in the report, no fix |
| Repository question | Name one question about ownership, callers, decisions or tests. Use Repowise before a broad search. In the plan, record the useful path and check it at the ticket commit. |
| Planner notes | <lines from crew/notes-for-briefs.md, or "none"> |
```
