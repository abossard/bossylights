#!/bin/sh
# Builds what the acceptance tests use: the engine (debug, with fake devices) and the finished window. Both are copies, so later builds do not change a run.
set -e
cd "$(dirname "$0")/../.."
out="$PWD/harness/out/acceptance"
mkdir -p "$out"
cargo build -q -j 3 -p engine-server
cp -p target/debug/bossylights-engine "$out/bossylights-engine.new"
mv "$out/bossylights-engine.new" "$out/bossylights-engine"
node_modules/.bin/vite build ui --outDir "$out/window" --emptyOutDir --logLevel error
