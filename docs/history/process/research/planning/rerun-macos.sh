#!/bin/bash
# Runs a macOS test job again only when GitHub cancelled it with no runner (0 steps) and its run has ended.
# Never touches a job that ran and failed. Ends when every pull request is merged or closed, or after 45 min.
repo=abossard/bossylights
end=$(( $(date +%s) + 2700 ))
while [ "$(date +%s)" -lt "$end" ]; do
  open=0
  for pr in "$@"; do
    state=$(gh pr view "$pr" -R "$repo" --json state --jq .state 2>/dev/null)
    [ "$state" = "OPEN" ] || continue
    open=$((open + 1))
    link=$(gh pr checks "$pr" -R "$repo" --json name,state,link 2>/dev/null | jq -r '.[] | select(.name=="test (macos-latest)" and .state=="CANCELLED") | .link')
    [ -n "$link" ] || continue
    run=$(echo "$link" | sed -E 's|.*/runs/([0-9]+)/.*|\1|'); job=$(echo "$link" | sed -E 's|.*/job/([0-9]+).*|\1|')
    steps=$(gh api "repos/$repo/actions/jobs/$job" --jq '.steps | length' 2>/dev/null)
    runstate=$(gh run view "$run" -R "$repo" --json status --jq .status 2>/dev/null)
    if [ "$steps" = "0" ] && [ "$runstate" = "completed" ]; then
      gh run rerun "$run" -R "$repo" --failed >/dev/null 2>&1 && echo "$(date -u +%H:%M) rerun macOS job of #$pr (run $run)"
    fi
  done
  [ "$open" -eq 0 ] && { echo "$(date -u +%H:%M) all merged or closed"; exit 0; }
  /bin/sleep 240
done
echo "$(date -u +%H:%M) 45 min over"; for pr in "$@"; do gh pr view "$pr" -R "$repo" --json number,state --jq '"#\(.number) \(.state)"' 2>/dev/null; done
