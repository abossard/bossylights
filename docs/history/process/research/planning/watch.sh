#!/bin/bash
# Ends on: unread mail for the pane named planner, a pull request that is no longer open,
# a first check on a pull request that had none, or after 45 min.
repo=abossard/bossylights
end=$(( $(date +%s) + 2700 ))
before=""
while [ "$(date +%s)" -lt "$end" ]; do
  unread=$(tuios list-agents -s bossy-crew --json 2>/dev/null | jq -r '(.agents // .)[] | select(.name=="planner") | .unread')
  [ "${unread:-0}" -gt 0 ] 2>/dev/null && { echo "$(date -u +%H:%M) mail: $unread unread"; exit 0; }
  now=""
  for pr in "$@"; do
    state=$(gh pr view "$pr" -R "$repo" --json state --jq .state 2>/dev/null)
    n=$(gh pr checks "$pr" -R "$repo" --json name 2>/dev/null | jq 'length' 2>/dev/null)
    has=0; [ "${n:-0}" -gt 0 ] 2>/dev/null && has=1
    now="$now #$pr:$state:$has"
  done
  if [ -n "$before" ] && [ "$now" != "$before" ]; then echo "$(date -u +%H:%M) changed:$now (was:$before)"; exit 0; fi
  before="$now"
  /bin/sleep 120
done
echo "$(date -u +%H:%M) 45 min over:$before"
