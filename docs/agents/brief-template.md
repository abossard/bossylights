# Worker brief template

The lead writes `crew/t-<ticket>.md`. Only what is special to this ticket: the steps and rules are in `docs/agents/`.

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
| Planner notes | <lines from crew/notes-for-briefs.md, or "none"> |
```
