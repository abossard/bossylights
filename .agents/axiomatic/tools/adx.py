#!/usr/bin/env python3
"""adx: tools for Axiomatic Design. Standard library only, Python 3.9 or later.

  adx.py matrix  [FILE] [--json] [--require-independent]
      Classify every design matrix in a Markdown file: uncoupled, decoupled,
      coupled or redundant, with the order in which to set the DPs.
  adx.py product A.md B.md [--json]
      Structure of [C] = [A][B], the product of a product matrix and a process matrix.
  adx.py info    [FILE] [--json]
      Information content in bits of each candidate against the design ranges.
  adx.py frlint  [FILE] [--json]
      Questions about FR statements. A finding is a question, not a verdict.
      It sees a means only behind a word such as "using" or "via", or as a
      product name. It cannot tell that "push notification" is a means.
  adx.py graph   lint | build | list | show ID | neighbors ID | path A B | search TEXT
      Check, build and query the knowledge graph in ../graph.

Without FILE the text comes from standard input.
Exit codes: 0 done, 1 a requested check failed, 2 wrong usage or unreadable input.
"""

from __future__ import annotations

import argparse
import itertools
import json
import math
import os
import re
import sys
from collections import deque

# ───────────────────────── calculations: Markdown tables ─────────────────────────

SEPARATOR = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")


def split_row(line):
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    return [cell.strip() for cell in line.split("|")]


def find_tables(text):
    """Every pipe table in the text, with the nearest heading above it.

    Tables inside fenced code blocks are skipped, so a document can quote tool output.
    """
    tables, heading, in_fence = [], "", False
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        elif not in_fence:
            m = re.match(r"^#{1,6}\s+(.*)$", line)
            if m:
                heading = m.group(1).strip()
        if not in_fence and "|" in line and i + 1 < len(lines) and "|" in lines[i + 1] and SEPARATOR.match(lines[i + 1]):
            rows, j = [], i + 2
            while j < len(lines) and "|" in lines[j] and lines[j].strip():
                rows.append(split_row(lines[j]))
                j += 1
            tables.append({"heading": heading, "line": i + 1, "header": split_row(line), "rows": rows})
            i = j
            continue
        i += 1
    return tables


def short_id(label):
    """'FR1 Commute time' -> 'FR1'; a label without a leading id stays whole."""
    first = label.strip().strip("*`").split(" ", 1)[0].rstrip(":")
    return first if re.match(r"^[A-Za-z]{1,4}\d[\w.]*$", first) else label.strip().strip("*`")


def md_table(header, rows):
    widths = [max(len(str(r[k])) for r in [header] + rows) for k in range(len(header))]
    line = lambda r: "| " + " | ".join(str(c).ljust(w) for c, w in zip(r, widths)) + " |"
    return "\n".join([line(header), "|" + "|".join("-" * (w + 2) for w in widths) + "|"] + [line(r) for r in rows])


# ───────────────────────── calculations: design matrix ─────────────────────────

MARK_X = {"x", "×", "✓", "1"}
MARK_0 = {"0", "o", "", "-", ".", "·"}
MARK_UNSURE = {"?", "0/x", "x/0", "x?", "(x)"}
RANK = {"uncoupled": 0, "decoupled": 1, "coupled": 2}


def as_matrix(table):
    """A table is a design matrix when every cell after the first column is an X or 0 mark.

    Cell values: 1 for X, 0 for no effect, 2 for an effect that the author is unsure about.
    """
    header, rows = table["header"], table["rows"]
    n = len(header) - 1
    if n < 1 or not rows:
        return None
    cells = []
    for row in rows:
        row = (row + [""] * (n + 1))[: n + 1]
        marks = []
        for cell in row[1:]:
            key = cell.strip().strip("*`").lower()
            if key in MARK_X:
                marks.append(1)
            elif key in MARK_0:
                marks.append(0)
            elif key in MARK_UNSURE:
                marks.append(2)
            else:
                return None
        cells.append(marks)
    if not any(v for r in cells for v in r):
        return None
    return {
        "name": table["heading"],
        "line": table["line"],
        "rows": [short_id(r[0]) for r in rows],
        "cols": [short_id(c) for c in header[1:]],
        "cells": cells,
    }


def max_matching(cells):
    """Give as many rows as possible a column of their own. Returns col_of_row (-1 = none)."""
    m, n = len(cells), len(cells[0])
    row_of_col = [-1] * n

    def augment(r, seen):
        for c in range(n):
            if cells[r][c] and c not in seen:
                seen.add(c)
                if row_of_col[c] == -1 or augment(row_of_col[c], seen):
                    row_of_col[c] = r
                    return True
        return False

    for r in range(m):
        augment(r, set())
    col_of_row = [-1] * m
    for c, r in enumerate(row_of_col):
        if r != -1:
            col_of_row[r] = c
    return col_of_row


def hall_violation(cells, col_of_row):
    """For an unmatched row: the rows that compete for too few columns."""
    m, n = len(cells), len(cells[0])
    row_of_col = {c: r for r, c in enumerate(col_of_row) if c != -1}
    start = col_of_row.index(-1)
    rows, cols, queue = {start}, set(), deque([start])
    while queue:
        r = queue.popleft()
        for c in range(n):
            if cells[r][c] and c not in cols:
                cols.add(c)
                nxt = row_of_col.get(c)
                if nxt is not None and nxt not in rows:
                    rows.add(nxt)
                    queue.append(nxt)
    return sorted(rows), sorted(cols)


def strong_components(count, edges):
    """Kosaraju. Returns the components in an order where every edge points forward."""
    out = [[] for _ in range(count)]
    back = [[] for _ in range(count)]
    for a, b in edges:
        out[a].append(b)
        back[b].append(a)
    order, seen = [], [False] * count
    for start in range(count):
        if seen[start]:
            continue
        stack = [(start, iter(out[start]))]
        seen[start] = True
        while stack:
            node, it = stack[-1]
            for nxt in it:
                if not seen[nxt]:
                    seen[nxt] = True
                    stack.append((nxt, iter(out[nxt])))
                    break
            else:
                order.append(node)
                stack.pop()
    comp_of, comps = [-1] * count, []
    for start in reversed(order):
        if comp_of[start] != -1:
            continue
        comp, stack = [], [start]
        comp_of[start] = len(comps)
        while stack:
            node = stack.pop()
            comp.append(node)
            for nxt in back[node]:
                if comp_of[nxt] == -1:
                    comp_of[nxt] = len(comps)
                    stack.append(nxt)
        comps.append(sorted(comp))
    return comps


def stages(count, edges):
    """Group nodes so that every edge goes from an earlier group to a later one. None on a cycle."""
    indeg = [0] * count
    out = [[] for _ in range(count)]
    for a, b in set(edges):
        out[a].append(b)
        indeg[b] += 1
    current = [k for k in range(count) if indeg[k] == 0]
    result, placed = [], 0
    while current:
        result.append(sorted(current))
        placed += len(current)
        following = []
        for a in current:
            for b in out[a]:
                indeg[b] -= 1
                if indeg[b] == 0:
                    following.append(b)
        current = following
    return result if placed == count else None


def smallest_cut(block, edges, limit=3):
    """The smallest sets of edges inside a coupled block whose removal breaks every loop."""
    inside = sorted({(a, b) for a, b in edges if a in block and b in block})
    index = {node: k for k, node in enumerate(sorted(block))}
    if len(block) > 8 or len(inside) > 24:
        return []
    for size in range(1, limit + 1):
        found = []
        for cut in itertools.combinations(inside, size):
            rest = [(index[a], index[b]) for a, b in inside if (a, b) not in cut]
            if stages(len(block), rest) is not None:
                found.append(list(cut))
        if found:
            return found
    return []


def classify_square(cells):
    """Classify a square boolean matrix. Rows are FRs, columns are DPs."""
    m = len(cells)
    diagonal = all(cells[k][k] for k in range(m))
    col_of_row = list(range(m)) if diagonal else max_matching(cells)
    if -1 in col_of_row:
        rows, cols = hall_violation(cells, col_of_row)
        return {"class": "coupled", "reason": "shared-dp", "starved_rows": rows, "shared_cols": cols}
    # Pair k is (row k, its column). DP of pair a affects FR of pair b: set a before b.
    edges = [(a, b) for a in range(m) for b in range(m) if a != b and cells[b][col_of_row[a]]]
    result = {"pairing": col_of_row, "pairing_given": diagonal, "edges": edges}
    if not edges:
        return {**result, "class": "uncoupled", "stages": [list(range(m))]}
    order = stages(m, edges)
    if order is not None:
        return {**result, "class": "decoupled", "stages": order}
    comps = strong_components(m, edges)
    blocks = [c for c in comps if len(c) > 1]
    return {
        **result,
        "class": "coupled",
        "reason": "loop",
        "components": comps,
        "blocks": blocks,
        "cuts": [smallest_cut(set(b), edges) for b in blocks],
    }


def best_subset(cells, limit=20000):
    """For a redundant design: the choice of one DP per FR that leaves the best matrix."""
    m, n = len(cells), len(cells[0])
    if math.comb(n, m) > limit:
        return None
    best = None
    for cols in itertools.combinations(range(n), m):
        sub = [[row[c] for c in cols] for row in cells]
        if any(not any(r) for r in sub):
            continue
        res = classify_square(sub)
        if best is None or RANK[res["class"]] < RANK[best[1]["class"]]:
            best = (cols, res)
            if res["class"] == "uncoupled":
                break
    return best


def classify(matrix, unsure_as=1):
    """Full report for one matrix. unsure_as says how to read the cells marked as unsure."""
    rows, cols = matrix["rows"], matrix["cols"]
    cells = [[bool(v == 1 or (v == 2 and unsure_as)) for v in r] for r in matrix["cells"]]
    m, n = len(rows), len(cols)
    report = {
        "name": matrix["name"],
        "line": matrix.get("line"),
        "frs": m,
        "dps": n,
        "notes": [],
        "unused": [cols[j] for j in range(n) if not any(cells[i][j] for i in range(m))],
        "unmet": [rows[i] for i in range(m) if not any(cells[i])],
    }
    if report["unmet"]:
        report["notes"].append("No DP satisfies " + ", ".join(report["unmet"]) + ".")
    if report["unused"]:
        report["notes"].append(", ".join(report["unused"]) + " affects no FR: why does it exist?")
    if n < m:
        report["class"] = "coupled"
        report["why"] = f"{n} DPs for {m} FRs. Fewer DPs than FRs always gives a coupled design (Theorem 1)."
        return report
    if n > m:
        report["class"] = "redundant"
        report["why"] = f"{n} DPs for {m} FRs (Theorem 3). Whether independence holds depends on which DPs are held fixed."
        best = best_subset(cells)
        if best:
            chosen, res = best
            report["subset"] = {
                "class": res["class"],
                "active": [cols[c] for c in chosen],
                "fixed": [cols[c] for c in range(n) if c not in chosen],
            }
        return report
    res = classify_square(cells)
    report["class"] = res["class"]
    if res.get("reason") == "shared-dp":
        starved = [rows[i] for i in res["starved_rows"]]
        shared = [cols[j] for j in res["shared_cols"]]
        report["why"] = (
            f"{len(starved)} FRs ({', '.join(starved)}) depend on only {len(shared)} DPs "
            f"({', '.join(shared) or 'none'}), so they cannot be set independently (Theorem 1)."
        )
        return report
    pairing = res["pairing"]
    pair_name = lambda k: f"{rows[k]}:{cols[pairing[k]]}"
    report["pairing"] = [[rows[k], cols[pairing[k]]] for k in range(m)]
    if not res["pairing_given"]:
        report["notes"].append("The diagonal was not full, so the pairing of FRs and DPs was worked out from the marks.")
    if res["class"] in ("uncoupled", "decoupled"):
        order = [k for stage in res["stages"] for k in stage]
        report["sequence"] = [[cols[pairing[k]] for k in stage] for stage in res["stages"]]
        report["reordered"] = {
            "rows": [rows[k] for k in order],
            "cols": [cols[pairing[k]] for k in order],
            "cells": [[int(cells[a][pairing[b]]) for b in order] for a in order],
        }
        report["why"] = (
            "The matrix is diagonal: each DP affects only its own FR."
            if res["class"] == "uncoupled"
            else "The matrix is triangular after reordering: set the DPs in the sequence given."
        )
        return report
    report["blocks"] = [[pair_name(k) for k in block] for block in res["blocks"]]
    report["cuts"] = [[[[rows[b], cols[pairing[a]]] for a, b in cut] for cut in cuts] for cuts in res["cuts"]]
    report["sequence"] = [[cols[pairing[k]] for k in comp] for comp in res["components"]]
    loops = "; ".join("{" + ", ".join(b) + "}" for b in report["blocks"])
    report["why"] = f"No order of setting the DPs keeps the FRs independent. Coupled blocks: {loops}."
    return report


def classify_with_unsure(matrix):
    report = classify(matrix, unsure_as=1)
    if any(v == 2 for r in matrix["cells"] for v in r):
        other = classify(matrix, unsure_as=0)
        report["notes"].append(
            "Unsure marks were read as X. Read as 0 the design is " + other["class"] + "."
            if other["class"] != report["class"]
            else "Unsure marks do not change the class."
        )
        report["class_if_unsure_zero"] = other["class"]
    return report


VERDICT = {
    "uncoupled": "satisfies the Independence Axiom",
    "decoupled": "satisfies the Independence Axiom when the DPs are set in sequence",
    "coupled": "violates the Independence Axiom",
    "redundant": "more DPs than FRs",
}


def render_matrix_report(index, report):
    title = f"Matrix {index}"
    if report["name"]:
        title += f": {report['name']}"
    if report.get("line"):
        title += f" (line {report['line']})"
    out = [f"{title}, {report['frs']} FRs x {report['dps']} DPs", f"  class     {report['class']} ({VERDICT[report['class']]})"]
    out.append(f"  why       {report['why']}")
    if "pairing" in report:
        out.append("  pairing   " + "  ".join(f"{fr}:{dp}" for fr, dp in report["pairing"]))
    if "sequence" in report:
        steps = []
        for k, stage in enumerate(report["sequence"], 1):
            text = ", ".join(stage)
            if report["class"] == "coupled" and len(stage) > 1:
                text = "{" + text + "} together"
            steps.append(f"{k}. {text}")
        out.append("  sequence  " + "   ".join(steps))
    for block, cuts in zip(report.get("blocks", []), report.get("cuts", [])):
        if cuts:
            options = " or ".join(" and ".join(f"({fr}, {dp})" for fr, dp in cut) for cut in cuts[:6])
            out.append(f"  cut       {{{', '.join(block)}}} becomes decoupled without the mark at {options}")
        else:
            out.append(f"  cut       {{{', '.join(block)}}} needs more than three marks removed")
    if "subset" in report:
        s = report["subset"]
        out.append(f"  subset    with {', '.join(s['fixed'])} held fixed, {', '.join(s['active'])} give a design that is {s['class']}")
    for note in report["notes"]:
        out.append(f"  note      {note}")
    if "reordered" in report and report["class"] == "decoupled":
        r = report["reordered"]
        table = md_table([""] + r["cols"], [[fr] + ["X" if v else "0" for v in row] for fr, row in zip(r["rows"], r["cells"])])
        out.append("  reordered")
        out.extend("    " + line for line in table.splitlines())
    return "\n".join(out)


def product(a, b):
    """Boolean structure of [A][B]: FR i depends on PV j through some DP."""
    if len(a["cols"]) != len(b["rows"]):
        raise ValueError(f"[A] has {len(a['cols'])} DPs and [B] has {len(b['rows'])}: they must be the same DPs")
    cells = [
        [int(any(a["cells"][i][k] and b["cells"][k][j] for k in range(len(b["rows"])))) for j in range(len(b["cols"]))]
        for i in range(len(a["rows"]))
    ]
    return {"name": "[C] = [A][B]", "rows": a["rows"], "cols": b["cols"], "cells": cells}


# ───────────────────────── calculations: information content ─────────────────────────

NUMBER = r"[-+]?\d[\d,]*(?:\.\d+)?(?:[kKM](?![A-Za-z]))?"
INF = math.inf


def to_number(token):
    token = token.replace(",", "")
    scale = {"k": 1e3, "K": 1e3, "M": 1e6}.get(token[-1])
    return float(token[:-1]) * scale if scale else float(token)


def parse_range(text):
    """A range expression. Returns ('interval', lo, hi) or ('normal', mean, sd)."""
    raw = text.strip().strip("*`")
    s = raw.replace("$", "").replace("≥", ">=").replace("≤", "<=").replace("−", "-")
    s = s.replace("–", "..").replace("—", "..").replace("±", "+/-")
    if not s:
        raise ValueError("empty")
    m = re.match(rf"^[nN]\(\s*({NUMBER})\s*,\s*({NUMBER})\s*\)", s)
    if m:
        mean, sd = to_number(m.group(1)), to_number(m.group(2))
        if sd <= 0:
            raise ValueError("the standard deviation must be positive")
        return ("normal", mean, sd)
    m = re.search(rf"({NUMBER})[^\d+]*\+/-\s*({NUMBER})", s)
    if m:
        mid, tol = to_number(m.group(1)), abs(to_number(m.group(2)))
        return ("interval", mid - tol, mid + tol)
    m = re.search(rf"({NUMBER})\s*[A-Za-z%]*\s*(?:\.\.|\bto(?=[\s\d])|(?<=[\w%])\s*-\s*(?=\d))\s*({NUMBER})", s) or re.search(
        rf"between\s+({NUMBER})\s*[A-Za-z%]*\s+and\s+({NUMBER})", s, re.I
    )
    if m:
        lo, hi = to_number(m.group(1)), to_number(m.group(2))
        if lo > hi:
            raise ValueError(f"the range runs backwards: {raw}")
        return ("interval", lo, hi)
    numbers = re.findall(NUMBER, s)
    if len(numbers) != 1:
        raise ValueError(f"cannot read a range from: {raw}")
    value = to_number(numbers[0])
    if re.search(r">=|=>|>|at least|no less than|more than|over\b|above|greater than|minimum|\bmin\b|\d\s*\+|and up|or more", s, re.I):
        return ("interval", value, INF)
    if re.search(r"<=|=<|<|at most|up to|no more than|less than|under\b|below|maximum|\bmax\b|or less", s, re.I):
        return ("interval", -INF, value)
    return ("interval", value, value)


def normal_cdf(x):
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def probability(design, system):
    """Probability that the system range falls inside the design range."""
    _, dlo, dhi = design
    if system[0] == "normal":
        _, mean, sd = system
        return max(0.0, normal_cdf((dhi - mean) / sd) - normal_cdf((dlo - mean) / sd))
    _, slo, shi = system
    if slo == shi:
        return 1.0 if dlo <= slo <= dhi else 0.0
    lo, hi = max(dlo, slo), min(dhi, shi)
    if hi <= lo:
        return 0.0
    if dlo <= slo and shi <= dhi:
        return 1.0
    if math.isinf(slo) or math.isinf(shi):
        raise ValueError("an open system range lies partly outside the design range: give its other end or a distribution")
    return (hi - lo) / (shi - slo)


def bits(p):
    return INF if p <= 0 else max(0.0, -math.log2(p))


def as_info_table(table):
    """A table with a 'Design range' column and one column per candidate to its right."""
    header = table["header"]
    design_col = next((k for k, h in enumerate(header) if re.search(r"design\s*range", h, re.I)), None)
    if design_col is None or design_col == 0:
        return None
    skip = re.compile(r"^(notes?|evidence|sources?|units?|comments?|why)$", re.I)
    candidates = [k for k in range(design_col + 1, len(header)) if not skip.match(header[k].strip())]
    if not candidates:
        return None
    return {"name": table["heading"], "design_col": design_col, "candidates": candidates, "header": header, "rows": table["rows"]}


def information(info):
    header, design_col = info["header"], info["design_col"]
    names = [header[k].strip().strip("*`") for k in info["candidates"]]
    result = {"name": info["name"], "candidates": names, "rows": [], "totals": {}, "errors": []}
    totals = {name: 0.0 for name in names}
    for row in info["rows"]:
        row = row + [""] * (len(header) - len(row))
        label = row[0].strip().strip("*`")
        if not label or label.lower().startswith("total"):
            continue
        entry = {"fr": label, "design_range": row[design_col], "cells": {}}
        try:
            design = parse_range(row[design_col])
            if design[0] != "interval":
                raise ValueError("a design range is an interval")
        except ValueError as exc:
            result["errors"].append(f"{label}: design range: {exc}")
            design = None
        for k, name in zip(info["candidates"], names):
            cell = {"system_range": row[k]}
            try:
                if design is None:
                    raise ValueError("no design range")
                system = parse_range(row[k])
                p = probability(design, system)
                cell.update({"p": p, "bits": bits(p)})
                if system[0] == "interval" and not math.isinf(system[1]) and not math.isinf(system[2]):
                    if not math.isinf(design[1]) and not math.isinf(design[2]):
                        cell["bias"] = (system[1] + system[2]) / 2 - (design[1] + design[2]) / 2
                totals[name] += cell["bits"]
            except ValueError as exc:
                cell["error"] = str(exc)
                result["errors"].append(f"{label}, {name}: {exc}")
                totals[name] = math.nan
            entry["cells"][name] = cell
        result["rows"].append(entry)
    result["totals"] = totals
    ranked = sorted((n for n in names if not math.isnan(totals[n])), key=lambda n: totals[n])
    result["ranking"] = ranked
    result["best"] = ranked[0] if ranked and not math.isinf(totals[ranked[0]]) else None
    result["impossible"] = {
        name: [r["fr"] for r in result["rows"] if r["cells"][name].get("bits") == INF] for name in names if totals[name] == INF
    }
    return result


def fmt_bits(value):
    if isinstance(value, float) and math.isnan(value):
        return "unknown"
    if value == INF:
        return "infinite"
    return "0" if value < 0.005 else f"{value:.2f}"


def render_info(result):
    names = result["candidates"]
    rows = []
    for r in result["rows"]:
        line = [r["fr"], r["design_range"]]
        for name in names:
            cell = r["cells"][name]
            line.append("unreadable" if "error" in cell else f"{fmt_bits(cell['bits'])} (P {cell['p']:.2f})")
        rows.append(line)
    rows.append(["Total", ""] + [fmt_bits(result["totals"][n]) for n in names])
    out = []
    if result["name"]:
        out.append(result["name"])
    out += ["Information content in bits, lower is better", "", md_table(["FR", "Design range"] + names, rows), ""]
    if result["best"]:
        total = result["totals"][result["best"]]
        out.append(f"Best: {result['best']} with {fmt_bits(total)} bits (probability of meeting every FR {2 ** -total:.2f}).")
    else:
        out.append("No candidate can be ranked as best.")
    for name, frs in result["impossible"].items():
        out.append(f"{name} cannot meet {', '.join(frs)}: its system range and the design range do not overlap.")
    for error in result["errors"]:
        out.append(f"Unreadable: {error}")
    out.append("Assumes a uniform distribution inside each a..b system range, and independent FRs so that the bits add.")
    return "\n".join(out)


# ───────────────────────── calculations: FR statements ─────────────────────────

FR_LINE = re.compile(r"^\s*(?:[-*]\s*)?\**\s*(FR[\d.]*\d|FR)\**\s*(?:[:=.)]|\s-\s)\s*(.+)$")
MEANS = re.compile(
    r"\b(using|via|by means of|through|over(?!\s+\d)|based on|built (?:on|with)|implemented (?:in|with|as)|powered by|"
    r"backed by|running on|stored in|written in)\b",
    re.I,
)
VAGUE = re.compile(
    r"\b(fast|quick(?:ly)?|easy|easily|simple|user[- ]friendly|robust|scalable|flexible|efficient(?:ly)?|"
    r"good|reasonable|seamless(?:ly)?|intuitive|modern|reliabl[ey]|performant|secure(?:ly)?|high[- ]quality)\b",
    re.I,
)
NOT_A_VERB = re.compile(r"^(the|a|an|it|its|there|this|that|system|users?|we|our|should|must|shall|will|ability|support for|needs?)\b", re.I)
BOUND = re.compile(r"\b(cost|budget|price|deadline|weigh[ts]?|size|licen[cs]e|complian\w+|must not|no more than|at most|within budget)\b", re.I)
QUANTITY = re.compile(r"\d|\b(every|all|never|none|exactly)\b", re.I)
PROPER = re.compile(r"\b(?:[A-Z][a-z]+[A-Z]\w*|[A-Z]{2,}\w*|[A-Z][a-z]{2,})\b")
NOT_A_PRODUCT = {
    "GB", "MB", "KB", "TB", "EU", "US", "UK", "UTC", "ID", "OK", "AM", "PM",
    "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
    "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
}  # fmt: skip


def find_fr_statements(text):
    """FR statements from list lines ('FR1: ...') and from tables whose first column holds FR ids."""
    found = []
    for number, line in enumerate(text.splitlines(), 1):
        if "|" in line:
            continue
        m = FR_LINE.match(line)
        if m:
            found.append({"id": m.group(1), "statement": m.group(2).strip(), "range": None, "line": number})
    for table in find_tables(text):
        header = [h.lower() for h in table["header"]]
        if as_matrix(table) or len(header) < 2:
            continue
        range_col = next((k for k, h in enumerate(header) if "design range" in h or h in ("range", "acceptance")), None)
        text_col = next((k for k, h in enumerate(header) if k and re.search(r"statement|requirement|what|function", h)), None)
        for row in table["rows"]:
            row = row + [""] * (len(header) - len(row))
            m = re.match(r"^\**\s*(FR[\d.]*\d?)\**\s*(.*)$", row[0].strip())
            if not m:
                continue
            # The statement is in its own column, or follows the id in the first cell.
            statement = row[text_col].strip() if text_col is not None else m.group(2).strip(" :")
            if statement:
                found.append(
                    {
                        "id": m.group(1),
                        "statement": statement,
                        "range": row[range_col].strip() if range_col is not None else None,
                        "line": table["line"],
                    }
                )
    return found


def lint_fr(fr):
    """Questions about one FR statement. Each is (kind, phrase, question)."""
    text = re.sub(r"\([^)]*\)", "", fr["statement"])
    findings = []
    m = MEANS.search(text)
    if m:
        tail = text[m.start() :].strip().rstrip(".")
        findings.append(("how", tail[:60], "Names a means. Is this a DP or an input constraint and not part of the FR?"))
    # A product or technology named after the first word: "Store sessions in Redis".
    for token in PROPER.findall(text.partition(" ")[2]):
        if token not in NOT_A_PRODUCT and not re.match(r"^(FR|DP|PV|CA)\d", token):
            findings.append(("name", token, "Names a product, a technology or a place. Is it a means or a constraint and not part of the FR?"))
            break
    joined = re.sub(r"between\s+\S+(\s+\w+)?\s+and\s+\S+", "", text, flags=re.I)
    m = re.search(r"\s(and|as well as|plus|while)\s|;\s|\s&\s", joined, re.I)
    if m:
        findings.append(("compound", m.group(0).strip(), "May hold two FRs. Can one be met without the other? Then split it."))
    m = NOT_A_VERB.match(text)
    if m:
        findings.append(("verb", m.group(0), "Start with the verb: what must be achieved?"))
    m = VAGUE.search(text)
    has_range = bool(fr["range"]) or bool(re.search(r"\d", fr["statement"]))
    if m and not has_range:
        findings.append(("vague", m.group(0), "Which measured range would count as satisfied?"))
    elif not has_range and not QUANTITY.search(fr["statement"]):
        findings.append(("range", "", "No design range. Within which bounds is this FR satisfied?"))
    m = BOUND.search(text)
    if m:
        findings.append(("bound", m.group(0), "Reads as a bound on solutions. Is it a constraint and not an FR?"))
    return findings


def frlint(text):
    statements = find_fr_statements(text)
    findings = []
    for fr in statements:
        for kind, phrase, question in lint_fr(fr):
            findings.append({"fr": fr["id"], "kind": kind, "phrase": phrase, "question": question, "statement": fr["statement"]})
    top = [s for s in statements if "." not in s["id"] and len(re.sub(r"\D", "", s["id"])) <= 1]
    if len(top) > 7:
        findings.append(
            {
                "fr": "all",
                "kind": "count",
                "phrase": str(len(top)),
                "question": "Many FRs on the first level. Does each one survive without an assumed solution?",
                "statement": "",
            }
        )
    return {"statements": len(statements), "findings": findings}


# ───────────────────────── calculations: knowledge graph ─────────────────────────

TYPES = ["source", "axiom", "concept", "equation", "theorem", "method", "heuristic", "pitfall", "claim", "example", "figure", "bridge"]
RELATIONS = [
    "is-a", "part-of", "maps-to", "requires", "satisfies", "violates", "judged-by", "leads-to",
    "fixes", "refines", "contrasts-with", "illustrates", "depicts", "interprets", "supports", "disputes",
]  # fmt: skip
SOURCE_KEYS = {"suh-ch10": ("s", 81), "homay-2026": ("p", 14), "suh-2001": None, "bridge": None}
LIMITS = {"summary": 220, "body_lines": 60}
NODE_LINK = re.compile(r"\]\(([a-z0-9-]+)\.md\)")
IMAGE = re.compile(r"!\[[^\]]*\]\(\.\./\.\./visuals/([^)\s]+)\)")


def parse_node(name, text):
    """Split a node file into header, body and links. Errors are returned, not raised."""
    node = {"file": name, "header": {}, "body": "", "typed": [], "mentions": [], "visuals": [], "errors": []}
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", text, re.S)
    if not m:
        node["errors"].append("no header between --- lines")
        return node
    for line in m.group(1).splitlines():
        if not line.strip():
            continue
        key, sep, value = line.partition(":")
        if not sep:
            node["errors"].append(f"header line without a colon: {line}")
            continue
        node["header"][key.strip()] = value.strip()
    body = m.group(2).strip("\n")
    node["body"] = body
    main, _, links = body.partition("\n## Links")
    if body.startswith("## Links"):
        main, links = "", body[len("## Links") :]
    for line in links.splitlines():
        lm = re.match(r"^- ([a-z-]+):\s*(.*)$", line.strip())
        if lm:
            for target in NODE_LINK.findall(lm.group(2)):
                node["typed"].append((lm.group(1), target))
        elif line.strip().startswith("- "):
            node["errors"].append(f"link line is not '- relation: [text](id.md)': {line.strip()[:60]}")
    node["mentions"] = sorted(set(NODE_LINK.findall(main)))
    node["visuals"] = sorted(set(IMAGE.findall(body)))
    return node


def parse_sources(value):
    """'suh-ch10 s8 s20-s22; homay-2026 p3' -> [(key, [locators])]."""
    entries = []
    for part in value.split(";"):
        tokens = part.split()
        if tokens:
            entries.append((tokens[0], tokens[1:]))
    return entries


def lint_node(node, ids, visuals, skills):
    errors = list(node["errors"])
    h = node["header"]
    for key in ("id", "type", "title", "summary", "sources"):
        if not h.get(key):
            errors.append(f"missing {key}")
    if errors:
        return errors
    if h["id"] + ".md" != node["file"]:
        errors.append(f"id {h['id']} does not match the file name")
    if not re.match(r"^[a-z0-9]+(-[a-z0-9]+)*$", h["id"]):
        errors.append("id must be lower case with hyphens")
    if h["type"] not in TYPES:
        errors.append(f"unknown type {h['type']}")
    if len(h["summary"]) > LIMITS["summary"]:
        errors.append(f"summary has {len(h['summary'])} characters, limit {LIMITS['summary']}")
    keys = []
    for key, locators in parse_sources(h["sources"]):
        keys.append(key)
        if key not in SOURCE_KEYS:
            errors.append(f"unknown source key {key}")
            continue
        spec = SOURCE_KEYS[key]
        if spec is None:
            continue
        prefix, last = spec
        if not locators:
            errors.append(f"source {key} needs a locator such as {prefix}1")
        for loc in locators:
            lm = re.match(rf"^{prefix}(\d+)(?:-{prefix}?(\d+))?$", loc)
            if not lm:
                errors.append(f"locator {loc} of {key} is not {prefix}N or {prefix}N-{prefix}M")
                continue
            first, second = int(lm.group(1)), int(lm.group(2) or lm.group(1))
            if not (1 <= first <= second <= last):
                errors.append(f"locator {loc} is outside {key} ({prefix}1 to {prefix}{last})")
    if h["type"] == "bridge" and "bridge" not in keys:
        errors.append("a bridge node cites bridge")
    if h["type"] != "bridge" and keys and all(k == "bridge" for k in keys):
        errors.append("only a bridge node may cite bridge alone")
    if h["type"] == "bridge" and not any(rel == "interprets" for rel, _ in node["typed"]):
        errors.append("a bridge node needs an interprets link to the idea it reads")
    for skill in h.get("skills", "").split():
        if skills is not None and skill not in skills:
            errors.append(f"unknown skill {skill}")
    if h["type"] != "source" and not node["typed"]:
        errors.append("no typed link under ## Links")
    for rel, target in node["typed"]:
        if rel not in RELATIONS:
            errors.append(f"unknown relation {rel}")
        if target == h["id"]:
            errors.append("links to itself")
    for target in sorted({t for _, t in node["typed"]} | set(node["mentions"])):
        if target not in ids:
            errors.append(f"link to {target}.md, which does not exist")
    for name in node["visuals"]:
        if visuals is not None and name not in visuals:
            errors.append(f"drawing {name} does not exist")
    if h["type"] == "figure" and not node["visuals"] and not find_tables(node["body"]):
        errors.append("a figure node embeds a drawing or holds a table")
    lines = node["body"].count("\n") + 1
    if lines > LIMITS["body_lines"]:
        errors.append(f"body has {lines} lines, limit {LIMITS['body_lines']}")
    if "—" in node["body"] or "—" in h["summary"] or "—" in h["title"]:
        errors.append("contains an em dash")
    return errors


def build_graph(nodes):
    """Nodes and edges as plain data. Typed links win over mentions between the same pair."""
    ids = {n["header"]["id"] for n in nodes}
    edges, typed_pairs = [], set()
    for n in nodes:
        for rel, target in n["typed"]:
            if (n["header"]["id"], rel, target) not in typed_pairs:
                typed_pairs.add((n["header"]["id"], rel, target))
                edges.append({"from": n["header"]["id"], "rel": rel, "to": target})
    linked = {(a, b) for a, _, b in typed_pairs}
    for n in nodes:
        for target in n["mentions"]:
            src = n["header"]["id"]
            if target in ids and target != src and (src, target) not in linked:
                edges.append({"from": src, "rel": "mentions", "to": target})
    data = []
    for n in sorted(nodes, key=lambda n: n["header"]["id"]):
        h = n["header"]
        data.append(
            {
                "id": h["id"],
                "type": h["type"],
                "title": h["title"],
                "summary": h["summary"],
                "sources": [{"key": k, "locators": loc} for k, loc in parse_sources(h["sources"])],
                "skills": h.get("skills", "").split(),
                "visuals": n["visuals"],
                "body": n["body"],
            }
        )
    edges.sort(key=lambda e: (e["from"], e["rel"], e["to"]))
    return {"nodes": data, "edges": edges}


def components(graph):
    """Pieces of the graph when links are read in both directions."""
    near = {n["id"]: set() for n in graph["nodes"]}
    for e in graph["edges"]:
        if e["from"] in near and e["to"] in near:
            near[e["from"]].add(e["to"])
            near[e["to"]].add(e["from"])
    seen, pieces = set(), []
    for start in sorted(near):
        if start in seen:
            continue
        piece, queue = [], deque([start])
        seen.add(start)
        while queue:
            node = queue.popleft()
            piece.append(node)
            for nxt in sorted(near[node] - seen):
                seen.add(nxt)
                queue.append(nxt)
        pieces.append(sorted(piece))
    return sorted(pieces, key=len, reverse=True)


def neighbors(graph, node_id):
    out = [(e["rel"], e["to"]) for e in graph["edges"] if e["from"] == node_id]
    back = [(e["rel"], e["from"]) for e in graph["edges"] if e["to"] == node_id]
    return out, back


def shortest_path(graph, start, goal):
    near = {}
    for e in graph["edges"]:
        near.setdefault(e["from"], []).append((e["to"], f"{e['rel']} ->"))
        near.setdefault(e["to"], []).append((e["from"], f"<- {e['rel']}"))
    queue, came = deque([start]), {start: None}
    while queue:
        node = queue.popleft()
        if node == goal:
            steps = []
            while came[node]:
                prev, label = came[node]
                steps.append((prev, label, node))
                node = prev
            return list(reversed(steps))
        for nxt, label in sorted(near.get(node, [])):
            if nxt not in came:
                came[nxt] = (node, label)
                queue.append(nxt)
    return None


def search(graph, query):
    words = [w for w in query.lower().split() if w]
    hits = []
    for n in graph["nodes"]:
        head = f"{n['id']} {n['title']}".lower()
        score = sum(8 * (w in head) + 3 * (w in n["summary"].lower()) + (w in n["body"].lower()) for w in words)
        if all(w in head or w in n["summary"].lower() or w in n["body"].lower() for w in words):
            hits.append((score, n))
    return [n for _, n in sorted(hits, key=lambda h: (-h[0], h[1]["id"]))]


def render_index(graph):
    typed = sum(1 for e in graph["edges"] if e["rel"] != "mentions")
    out = [
        "# Index",
        "",
        f"Built by `python3 ../tools/adx.py graph build` from `nodes/`. {len(graph['nodes'])} nodes, {typed} typed links.",
        "Reading paths for a person: [MAP.md](MAP.md). Format: [SCHEMA.md](SCHEMA.md).",
    ]
    for kind in TYPES:
        group = [n for n in graph["nodes"] if n["type"] == kind]
        if not group:
            continue
        out += ["", f"## {kind} ({len(group)})", ""]
        out += [f"- [{n['title']}](nodes/{n['id']}.md): {n['summary']}" for n in group]
    return "\n".join(out) + "\n"


# ───────────────────────── actions ─────────────────────────

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_GRAPH = os.path.normpath(os.path.join(HERE, "..", "graph"))


def read_input(path):
    if path in (None, "-"):
        return sys.stdin.read()
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def load_graph_dir(graph_dir):
    node_dir = os.path.join(graph_dir, "nodes")
    nodes = []
    for name in sorted(os.listdir(node_dir)):
        if name.endswith(".md"):
            with open(os.path.join(node_dir, name), encoding="utf-8") as handle:
                nodes.append(parse_node(name, handle.read()))
    visual_dir = os.path.normpath(os.path.join(graph_dir, "..", "visuals"))
    visuals = set(os.listdir(visual_dir)) if os.path.isdir(visual_dir) else None
    skill_dir = os.path.normpath(os.path.join(graph_dir, "..", "..", "skills"))
    skills = set(os.listdir(skill_dir)) if os.path.isdir(skill_dir) else None
    return nodes, visuals, skills


def lint_graph_dir(graph_dir):
    nodes, visuals, skills = load_graph_dir(graph_dir)
    ids = {n["header"].get("id") for n in nodes}
    problems = [(n["file"], e) for n in nodes for e in lint_node(n, ids, visuals, skills)]
    good = [n for n in nodes if all(n["header"].get(k) for k in ("id", "type", "title", "summary", "sources"))]
    graph = build_graph(good)
    warnings = []
    pieces = components(graph)
    for piece in pieces[1:]:
        warnings.append(f"not connected to the rest: {', '.join(piece)}")
    if visuals is not None:
        used = {v for n in nodes for v in n["visuals"]}
        for name in sorted(v for v in visuals if v.endswith(".svg") and v not in used):
            warnings.append(f"drawing {name} is used by no node")
    return graph, problems, warnings


def reading_paths(map_text):
    """The '## Path ...' sections of MAP.md as ordered lists of node ids."""
    paths = []
    for section in re.split(r"^## ", map_text, flags=re.M)[1:]:
        title, _, body = section.partition("\n")
        ids = []
        for node_id in re.findall(r"\]\(nodes/([a-z0-9-]+)\.md\)", body):
            if node_id not in ids:
                ids.append(node_id)
        if title.startswith("Path") and ids:
            paths.append({"title": title.strip(), "ids": ids})
    return paths


def built_files(graph_dir, graph):
    """Path -> content for everything the build writes."""
    files = {
        os.path.join(graph_dir, "graph.json"): json.dumps(graph, indent=1, ensure_ascii=False) + "\n",
        os.path.join(graph_dir, "INDEX.md"): render_index(graph),
    }
    template = os.path.join(HERE, "explorer.template.html")
    map_path = os.path.join(graph_dir, "MAP.md")
    if os.path.isfile(template):
        visual_dir = os.path.normpath(os.path.join(graph_dir, "..", "visuals"))
        drawings = {}
        for name in sorted({v for n in graph["nodes"] for v in n["visuals"]}):
            path = os.path.join(visual_dir, name)
            if os.path.isfile(path):
                drawings[name] = read_input(path)
        map_text = read_input(map_path) if os.path.isfile(map_path) else ""
        ids = {n["id"] for n in graph["nodes"]}
        paths = [{"title": p["title"], "ids": [i for i in p["ids"] if i in ids]} for p in reading_paths(map_text)]
        data = {"graph": graph, "visuals": drawings, "map": map_text, "paths": paths}
        embedded = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
        head = '<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        files[os.path.join(graph_dir, "explorer.html")] = head + read_input(template).replace("__ADX_DATA__", embedded)
    return files


def cmd_matrix(args):
    text = read_input(args.file)
    matrices = [m for m in (as_matrix(t) for t in find_tables(text)) if m]
    if not matrices:
        print("No design matrix found. A design matrix is a table whose cells are X or 0, with FRs as rows and DPs as columns.", file=sys.stderr)
        return 2
    reports = [classify_with_unsure(m) for m in matrices]
    if args.json:
        print(json.dumps(reports, indent=1))
    else:
        print("\n\n".join(render_matrix_report(k, r) for k, r in enumerate(reports, 1)))
    return 1 if args.require_independent and any(r["class"] == "coupled" for r in reports) else 0


def cmd_product(args):
    pair = []
    for path in (args.a, args.b):
        found = [m for m in (as_matrix(t) for t in find_tables(read_input(path))) if m]
        if not found:
            print(f"No design matrix found in {path}.", file=sys.stderr)
            return 2
        pair.append(found[0])
    try:
        matrix = product(pair[0], pair[1])
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    report = classify(matrix)
    report["cells"] = matrix["cells"]
    if args.json:
        print(json.dumps(report, indent=1))
    else:
        print(md_table([""] + matrix["cols"], [[fr] + ["X" if v else "0" for v in row] for fr, row in zip(matrix["rows"], matrix["cells"])]))
        print()
        print(render_matrix_report(1, report))
    return 0


def cmd_info(args):
    text = read_input(args.file)
    tables = [i for i in (as_info_table(t) for t in find_tables(text)) if i]
    if not tables:
        print("No range table found. It needs a 'Design range' column and one column per candidate to its right.", file=sys.stderr)
        return 2
    results = [information(i) for i in tables]
    if args.json:
        names = {"Infinity": "infinite", "-Infinity": "-infinite", "NaN": None}
        print(json.dumps(json.loads(json.dumps(results), parse_constant=names.get), indent=1))
    else:
        print("\n\n".join(render_info(r) for r in results))
    return 0


def cmd_frlint(args):
    result = frlint(read_input(args.file))
    if args.json:
        print(json.dumps(result, indent=1))
        return 0
    if not result["statements"]:
        print("No FR statement found. Write them as 'FR1: ...' lines or in a table whose first column holds FR ids.", file=sys.stderr)
        return 2
    for f in result["findings"]:
        phrase = f' "{f["phrase"]}"' if f["phrase"] else ""
        print(f"{f['fr']}\t{f['kind']}{phrase}\t{f['question']}\t{f['statement']}")
    print(f"{result['statements']} FR statements, {len(result['findings'])} questions.", file=sys.stderr)
    return 0


def cmd_graph(args):
    graph_dir = os.path.abspath(args.graph)
    if not os.path.isdir(os.path.join(graph_dir, "nodes")):
        print(f"No nodes directory in {graph_dir}.", file=sys.stderr)
        return 2
    graph, problems, warnings = lint_graph_dir(graph_dir)
    by_id = {n["id"]: n for n in graph["nodes"]}
    action = args.action

    def need(count):
        if len(args.args) != count:
            print(f"graph {action} takes {count} argument(s).", file=sys.stderr)
            return False
        missing = [a for a in args.args if action != "search" and a not in by_id]
        if missing:
            close = [n["id"] for n in search(graph, missing[0].replace("-", " "))[:5]]
            print(f"No node {missing[0]}." + (f" Close: {', '.join(close)}" if close else ""), file=sys.stderr)
            return False
        return True

    if action == "lint":
        for name, problem in problems:
            print(f"ERROR {name}: {problem}")
        for warning in warnings:
            print(f"WARN  {warning}")
        stale = []
        if args.check_built:
            for path, content in built_files(graph_dir, graph).items():
                if not os.path.isfile(path) or read_input(path) != content:
                    stale.append(os.path.basename(path))
            for name in stale:
                print(f"ERROR {name}: out of date, run graph build")
        typed = sum(1 for e in graph["edges"] if e["rel"] != "mentions")
        print(f"{len(graph['nodes'])} nodes, {typed} typed links, {len(problems) + len(stale)} errors, {len(warnings)} warnings.")
        return 1 if problems or stale else 0
    if action == "build":
        if problems:
            print(f"{len(problems)} lint errors. Run graph lint and fix them first.", file=sys.stderr)
            return 1
        for path, content in built_files(graph_dir, graph).items():
            with open(path, "w", encoding="utf-8") as handle:
                handle.write(content)
            print(f"wrote {os.path.relpath(path)}")
        return 0
    if action == "list":
        for n in graph["nodes"]:
            if args.type and n["type"] != args.type:
                continue
            if args.skill and args.skill not in n["skills"]:
                continue
            if args.source and args.source not in [s["key"] for s in n["sources"]]:
                continue
            print(f"{n['id']}\t{n['type']}\t{n['summary']}")
        return 0
    if action == "show":
        if not need(1):
            return 2
        n = by_id[args.args[0]]
        sources = "; ".join(" ".join([s["key"]] + s["locators"]) for s in n["sources"])
        print(f"# {n['title']} [{n['type']}]\n{n['summary']}\nSources: {sources}\n\n{n['body']}")
        _, back = neighbors(graph, n["id"])
        if back:
            print("\n## Linked from\n")
            for rel, other in sorted(back):
                print(f"- {other} ({rel})")
        return 0
    if action == "neighbors":
        if not need(1):
            return 2
        out, back = neighbors(graph, args.args[0])
        for rel, other in sorted(out):
            print(f"{args.args[0]} --{rel}--> {other}\t{by_id[other]['summary'] if other in by_id else ''}")
        for rel, other in sorted(back):
            print(f"{other} --{rel}--> {args.args[0]}\t{by_id[other]['summary']}")
        return 0
    if action == "path":
        if not need(2):
            return 2
        steps = shortest_path(graph, args.args[0], args.args[1])
        if steps is None:
            print("No path.")
            return 1
        for a, label, b in steps:
            print(f"{a}  {label}  {b}")
        return 0
    if action == "search":
        if not args.args:
            print("graph search takes the words to look for.", file=sys.stderr)
            return 2
        for n in search(graph, " ".join(args.args))[:15]:
            print(f"{n['id']}\t{n['type']}\t{n['summary']}")
        return 0
    return 2


def main(argv=None):
    parser = argparse.ArgumentParser(prog="adx.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("matrix", help="classify design matrices")
    p.add_argument("file", nargs="?")
    p.add_argument("--json", action="store_true")
    p.add_argument("--require-independent", action="store_true", help="exit 1 when a matrix is coupled")
    p.set_defaults(run=cmd_matrix)
    p = sub.add_parser("product", help="structure of [A][B]")
    p.add_argument("a")
    p.add_argument("b")
    p.add_argument("--json", action="store_true")
    p.set_defaults(run=cmd_product)
    p = sub.add_parser("info", help="information content of candidates")
    p.add_argument("file", nargs="?")
    p.add_argument("--json", action="store_true")
    p.set_defaults(run=cmd_info)
    p = sub.add_parser("frlint", help="questions about FR statements")
    p.add_argument("file", nargs="?")
    p.add_argument("--json", action="store_true")
    p.set_defaults(run=cmd_frlint)
    p = sub.add_parser("graph", help="check, build and query the knowledge graph")
    p.add_argument("action", choices=["lint", "build", "list", "show", "neighbors", "path", "search"])
    p.add_argument("args", nargs="*")
    p.add_argument("--graph", default=DEFAULT_GRAPH, help="graph directory (default: ../graph next to this tool)")
    p.add_argument("--type", choices=TYPES)
    p.add_argument("--skill")
    p.add_argument("--source", choices=sorted(SOURCE_KEYS))
    p.add_argument("--check-built", action="store_true", help="lint also fails when INDEX.md, graph.json or explorer.html are stale")
    p.set_defaults(run=cmd_graph)
    args = parser.parse_args(argv)
    try:
        return args.run(args)
    except OSError as exc:
        print(str(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
