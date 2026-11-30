# Worker brief template

The lead writes one brief per ticket into `crew/t-<ticket>.md` and names it in the worker's start prompt. Tables, few words. The worker's steps are in [orchestration.md](orchestration.md); the brief adds only what is special to this ticket.

```markdown
# w-<ticket>: <what the owner gets> (#<ticket>)

| Read | For |
|---|---|
| #<ticket> | the boxes |
| <design doc section> | the rule it builds |
| <issue comment or decisions page question> | what the owner decided |

| Rule | |
|---|---|
| Kind | behaviour or module edge: plan first, slice table first. Real-time core: plan to the planner. Test, CI or doc fix: no plan step |
| Owns | the crates, files or folders this worker may write. Hands off: <files another worker owns> |
| Out of scope | <what not to touch>. Another defect you notice: one line in your report, no fix |
| Planner notes | <the lines for this ticket from the planner's notes for briefs, or "none"> |
| Pane | keep the pane name `w-<ticket>` (do not rename it) |
| Load | machine load is normal: never wait, retry or raise limits because of it. Never load the Mac on purpose. No broad pkill |
| Check and land | steps 4 to 9 of `docs/agents/orchestration.md`. The checker gets `docs/agents/failure-list.md`. `--last` on the last slice |
| After the PR | mail the lead, release the card, set done, stop |
```

| A good brief | |
|---|---|
| Names | the issue, the design doc section, what the owner decided, the modules the worker owns |
| Settles first | every box can pass with this ticket's own commands; no box needs an open who-wins rule or a state that cannot come out right (the lead's pre-check) |
| Leaves out | the general steps and rules: the worker reads them in `docs/agents/` |
