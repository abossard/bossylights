---
name: lane-check
description: Find which open branches of Bossylights change the same files, and compare with the lane map. Use after every landing, before starting a builder on a new ticket, and when two builders report a merge conflict.
---

# Who touches the same files

Use [Repowise](../../../../.agents/skills/use-repowise/SKILL.md) to find possible overlap. The branch diffs and a trial merge decide the order.

```sh
git fetch -q origin
for n in $(gh issue list --state open --limit 300 --json number | jq -r '.[].number'); do
  for b in $(git for-each-ref --format='%(refname:short)' "refs/heads/wip/$n" "refs/heads/wip/$n-*"); do
    git diff --name-only origin/main...$b | sed "s|^|$b |"
  done
done | sort -k2 > /tmp/lane-files.txt
# files changed by two or more branches
awk '{n[$2]++; who[$2]=who[$2]" "$1} END {for (f in n) if (n[f]>1) print n[f], f, who[f]}' /tmp/lane-files.txt | sort -rn | head -40
```

Only branches of open issues count: a landed branch still differs from `main` after the squash. The local branches include every worktree, pushed or not.

## Read the result

| You see | Do |
|---|---|
| Only generated files overlap (`ui/src/engine-api.ts`, `docs/design/controls.md`, `docs/design/kit.md`, `ui/src/controls/inventory.json`) | fine. The second lander runs skill `regen` |
| A hot file of `research/planning/lanes.md` overlaps | check the order in its table. The later one merges `main` after the first has landed, before its next edit of that file |
| A file overlaps that the lane map does not name | add it to "Hot files", decide who goes first, mail both builders through the lead |
| A branch older than a day | it lands what is done, dark, or the lead asks why |

## Keep the map true

After each landing update `research/planning/lanes.md`: the status line, the ticket's row, the watch list. Then mail the lead one line with what changed for the queues.
