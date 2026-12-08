import re, sys, statistics as st
from collections import defaultdict

log = open(sys.argv[1]).read().splitlines()
case = None
data = defaultdict(lambda: defaultdict(list))
notes = defaultdict(list)
for line in log:
    m = re.search(r"RUN-START case=(\S+)", line)
    if m:
        case = m.group(1)
        continue
    if case is None:
        continue
    m = re.search(r"PROBE-LANE lane=(\d+) .*join_ms=([\d.]+) finish_ms=([\d.]+) drop_ms=([\d.]+)", line)
    if m:
        data[case]["lane_finish"].append(float(m.group(3)))
        data[case]["lane_drop"].append(float(m.group(4)))
    m = re.search(r"PROBE-ENGINE tick_join_ms=([\d.]+) tick_state_drop_ms=([\d.]+) retry_ms=([\d.]+) free_ms=([\d.]+)", line)
    if m:
        for k, v in zip(["tick_join", "lanes_total", "retry", "free"], m.groups()):
            data[case][k].append(float(v))
    m = re.search(r"PROBE-FINISH lost_at_start=(\w+) took_ms=([\d.]+) end=(\w+)", line)
    if m:
        notes[case].append(f"finish lost={m.group(1)} {m.group(3)}")
    m = re.search(r"PROBE-HEARD (Stop|Finish\(\d+\)) life=\S+ link=(\w+)", line)
    if m:
        notes[case].append(f"heard {m.group(1)[:6]} link={m.group(2)}")
    m = re.search(r"PROBE-DRAIN link=(\w+).*drained=(\w+)", line)
    if m:
        notes[case].append(f"drain {m.group(2)}")
    m = re.search(r"RESULT case=(\S+) run=\d+ end_ms=([\d.]+) fail_ms=(\S+)", line)
    if m:
        data[case]["end"].append(float(m.group(2)))
        if m.group(3) != "None":
            data[case]["fail"].append(float(re.sub(r"[^\d.]", "", m.group(3))))
        for n, ms in re.findall(r"out(\d)_closed_ms=Some\(([\d.]+)\)", line):
            data[case][f"out{n}_closed"].append(float(ms))
        for n, s in re.findall(r"out(\d)\[status=Some\((\w+)", line):
            notes[case].append(f"out{n} status {s}")
        case = None

def f(v):
    return f"{min(v):.0f} / {st.median(v):.0f} / {max(v):.0f} (n={len(v)})"

for c, d in data.items():
    print(f"## {c}")
    for k, v in d.items():
        print(f"  {k}: {f(v)}")
    counts = defaultdict(int)
    for n in notes[c]:
        counts[n] += 1
    print("  notes:", dict(counts))
