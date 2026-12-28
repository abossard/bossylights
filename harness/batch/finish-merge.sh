#!/bin/zsh
# After the merges: raises the API version, makes the types of the UI again, writes the locks, commits, and runs the full check.
# Use in the merge checkout: finish-merge.sh NAME. Logs: harness/out/packages/merge/NAME
B=${0:A:h} O=${0:A:h:h}/out/packages/merge/$1; mkdir -p $O
export CARGO_TARGET_DIR=$PWD/target WLED_SIMULATOR=${WLED_SIMULATOR:-/Users/abossard/Desktop/projects/wled-simulator}
old=$(git show main:crates/wire/src/lib.rs | grep -oE 'API_VERSION: u16 = [0-9]+' | grep -oE '[0-9]+$')
sed -i '' -E "s/(API_VERSION: u16 = )[0-9]+/\1$((old + 1))/" crates/wire/src/lib.rs
UPDATE_TS=1 cargo test --manifest-path crates/wire/Cargo.toml > $O/wire-update.log 2>&1
cargo test --manifest-path crates/wire/Cargo.toml > $O/wire.log 2>&1 || { echo "wire failed"; exit 1; }
npx tsc -p ui > $O/tsc-ui.log 2>&1 && npx tsc -p e2e > $O/tsc-e2e.log 2>&1 || { echo "types failed"; exit 1; }
cargo fmt --all --check > $O/fmt.log 2>&1 || { echo "format failed"; exit 1; }
node $B/relock.mjs; git add -A; git diff --cached --quiet || git commit -q -m "API version $((old + 1)) and the locks after the merge"
git log -1 --format='%h %s'; $B/queue.sh node $B/check.mjs $O/full; echo "full check exit $?"
