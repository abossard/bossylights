#!/bin/zsh
# Puts a package branch into the current checkout with its own base commit, and leaves conflict marks in the files.
# Use: merge-package.sh BRANCH BASE. Then repair the marks and commit with: git commit -m "Merge BRANCH"
[ -z "$(git status --porcelain)" ] || { echo "the checkout has open changes"; exit 1; }
out=$(git merge-tree --write-tree --merge-base=$2 HEAD $1); tree=${out%%$'\n'*}
git read-tree --reset -u $tree && git rev-parse $1 > $(git rev-parse --git-dir)/MERGE_HEAD && echo "Merge $1" > $(git rev-parse --git-dir)/MERGE_MSG
echo "$out" | grep '^CONFLICT'; grep -rln '^<<<<<<< ' $(git diff --cached --name-only --diff-filter=AM) 2>/dev/null
