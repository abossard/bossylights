#!/bin/sh
# After an edit of an agent (PostToolUse in .claude/settings.json): the check reads the checkout of the changed file, which can be another one than the one of the session.
# Only a new second place in this file ends with 2, which gives the text to the agent. A tool that fails is no matter of the edit.
file=$(jq -r '.tool_input.file_path // empty' 2>/dev/null)
[ -n "$file" ] || exit 0
cd "$(dirname "$file")" 2>/dev/null || exit 0
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/design/catalog.mjs" ] || exit 0
# git knows the folder in the checkout, also when the path of the edit goes through a link
changed=$(git rev-parse --show-prefix)$(basename "$file")
cd "$root" || exit 0
node design/check.mjs design/catalog.mjs --hook "$changed"
[ $? -eq 2 ] && exit 2
exit 0
