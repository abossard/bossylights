# Issue tracker, labels, domain docs

For skills that ask where issues, labels or domain docs live.

## Issues: GitHub, `gh` CLI

| Trap | Do |
|---|---|
| `--label` fails on a label the repo lacks | `gh label create "<name>" --force` first |
| `gh issue view --comments` piped prints only the comments | `gh issue view <n> --json title,body,labels,comments` |
| `#42` can be an issue or a PR (one number space) | `gh api repos/{owner}/{repo}/issues/42 --jq 'if .pull_request then "pr" else "issue" end'` |
| A blocking edge needs the blocker's database id, not its number | `gh api repos/{owner}/{repo}/issues/<n> --jq .id`, then `POST .../issues/<child>/dependencies/blocked_by -F issue_id=<id>` |

| Skill term | Here |
|---|---|
| Map | the issue labelled `map` |
| Child of an issue | an open issue whose `## Parent` section names it, or a sub-issue. Open blockers: `issue_dependencies_summary.blocked_by` |
| Frontier | open children with no open blocker and no assignee, map order |
| Claim | `gh issue edit <n> --add-assignee @me` |
| PRs as a request surface | no |

## Triage labels

Each role uses the label of the same name: `bug`, `enhancement`, `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.

## Domain docs

Use the words in the [glossary](../../GLOSSARY.md). Read the relevant [design documents](../design/). Name any design decision that your output contradicts.
