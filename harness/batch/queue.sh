#!/bin/zsh
# Runs one test command when no other checkout runs one of its kind: more runs side by side cost more time than they save.
# Measured on 2026-12-23 with 4 runs: 75% of the processor time was overhead of the system. The full browser run took 26 minutes, and 8 with 1 run.
# There are 2 places, one for Rust tests and one for the rest (browser tests, a full check, a push): with 1 place the load was 17 on 10 cores.
# Use: queue.sh COMMAND...
[ "$1" = cargo ] && place=rust || place=tests
exec lockf -k /tmp/bossylights-$place.lock "$@"
