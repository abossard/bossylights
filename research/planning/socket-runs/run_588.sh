#!/bin/sh
# Starts the real engine with 256 descriptors through the engine slot, then floods it.
W=/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/62d3da7d-a3a0-4799-901b-3f8b2dc75642/scratchpad/exp-socket
BIN=$W/target-bin/debug/bossylights-engine
T=$(mktemp -d "$W/show.XXXX")
cd $W/repo
CARGO_TARGET_DIR=$W/target-bin cargo run -q -p engine-slot -- sh -c "ulimit -n 256; exec $BIN --listen 127.0.0.1:0 --show $T/show.bossylights" > $W/engine.out 2> $W/engine.err &
until grep -q listening $W/engine.out; do sleep 1; done
PORT=$(sed -n 's/.*127.0.0.1:\([0-9]*\).*/\1/p' $W/engine.out)
PID=$(pgrep -f "^$BIN --listen")
echo "port $PORT pid $PID limit: $(ps -o pid= -p $PID) $(lsof -p $PID 2>/dev/null | wc -l) lsof lines"
python3 -I $W/exp_588.py $PORT $PID $T
sleep 3
echo "engine still running after Stop: $(pgrep -f "^$BIN --listen" || echo no)"
ls -la $T
