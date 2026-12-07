#!/usr/bin/env python3
"""Tests for adx.py. The fixtures are the worked cases of the two sources, so a
failing test means that the tool no longer agrees with the deck or the paper.

Run: python3 -m unittest discover -s skills/axiomatic-design/tools -p 'test_*.py'
"""

import io
import math
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adx  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
SKILLS = os.path.normpath(os.path.join(ROOT, ".."))


def example_paths():
    """Every worked example, in the examples/ folder of the skill that uses it."""
    return sorted(
        os.path.join(SKILLS, skill, "examples", name)
        for skill in os.listdir(SKILLS)
        if os.path.isdir(os.path.join(SKILLS, skill, "examples"))
        for name in os.listdir(os.path.join(SKILLS, skill, "examples"))
    )


def matrix(rows, row_ids=None, col_ids=None):
    """'X0/XX' -> a matrix dict with FR1.. and DP1.. labels."""
    cells = [[{"X": 1, "0": 0, "?": 2}[c] for c in row] for row in rows.split("/")]
    return {
        "name": "",
        "rows": row_ids or [f"FR{k + 1}" for k in range(len(cells))],
        "cols": col_ids or [f"DP{k + 1}" for k in range(len(cells[0]))],
        "cells": cells,
    }


def run(*argv, stdin=""):
    out, err, old = io.StringIO(), io.StringIO(), sys.stdin
    sys.stdin = io.StringIO(stdin)
    try:
        with redirect_stdout(out), redirect_stderr(err):
            code = adx.main(list(argv))
    finally:
        sys.stdin = old
    return code, out.getvalue(), err.getvalue()


class MatrixForms(unittest.TestCase):
    def test_diagonal_is_uncoupled(self):  # deck s12, eq. 1.4
        report = adx.classify(matrix("X00/0X0/00X"))
        self.assertEqual(report["class"], "uncoupled")

    def test_lower_triangular_is_decoupled_in_given_order(self):  # deck s12, eq. 1.5
        report = adx.classify(matrix("X00/XX0/XXX"))
        self.assertEqual(report["class"], "decoupled")
        self.assertEqual(report["sequence"], [["DP1"], ["DP2"], ["DP3"]])

    def test_upper_triangular_is_decoupled_in_reverse_order(self):  # paper p5, eq. 3
        report = adx.classify(matrix("XXX/0XX/00X"))
        self.assertEqual(report["class"], "decoupled")
        self.assertEqual(report["sequence"], [["DP3"], ["DP2"], ["DP1"]])

    def test_paper_coupled_example(self):  # paper p5, eq. 3, third matrix
        report = adx.classify(matrix("XX0/XXX/0XX"))
        self.assertEqual(report["class"], "coupled")

    def test_full_two_by_two_names_the_marks_that_couple_it(self):  # deck s15
        report = adx.classify(matrix("XX/XX"))
        self.assertEqual(report["class"], "coupled")
        self.assertEqual(report["blocks"], [["FR1:DP1", "FR2:DP2"]])
        cuts = sorted(tuple(cell) for cut in report["cuts"][0] for cell in cut)
        self.assertEqual(cuts, [("FR1", "DP2"), ("FR2", "DP1")])

    def test_coupled_block_sits_between_independent_parts(self):
        report = adx.classify(matrix("X000/XXX0/0XX0/00XX"))
        self.assertEqual(report["class"], "coupled")
        self.assertEqual(report["sequence"], [["DP1"], ["DP2", "DP3"], ["DP4"]])


class RefrigeratorExample(unittest.TestCase):
    def test_freezer_level_is_decoupled_after_reordering(self):  # deck s66
        m = matrix("XX0/0X0/0XX", ["FR11", "FR12", "FR13"], ["DP11", "DP12", "DP13"])
        report = adx.classify(m)
        self.assertEqual(report["class"], "decoupled")
        self.assertEqual(report["sequence"], [["DP12"], ["DP11", "DP13"]])
        self.assertEqual(report["reordered"]["rows"][0], "FR12")
        self.assertEqual(report["reordered"]["cells"], [[1, 0, 0], [1, 1, 0], [1, 0, 1]])

    def test_scrambled_columns_still_find_the_pairing(self):
        m = matrix("0XX/0X0/X0X", ["FR11", "FR12", "FR13"], ["DP13", "DP12", "DP11"])
        report = adx.classify(m)
        self.assertEqual(report["class"], "decoupled")
        self.assertIn(["FR13", "DP13"], report["pairing"])

    def test_full_matrix_of_slide_67_is_decoupled(self):
        rows = ["FR12", "FR11", "FR13", "FR22", "FR21"]
        cols = ["DP12", "DP11", "DP13", "DP22", "DP21"]
        report = adx.classify(matrix("X0000/XX000/X0X00/000X0/000XX", rows, cols))
        self.assertEqual(report["class"], "decoupled")

    def test_matrix_of_slide_68_shares_one_dp_between_two_frs(self):
        rows = ["FR12", "FR11", "FR13", "FR22", "FR21"]
        cols = ["DP12", "DP11", "DP13", "DP22", "DP21"]
        report = adx.classify_with_unsure(matrix("X0000/XX000/X0X00/X0000/000X?", rows, cols))
        self.assertEqual(report["class"], "coupled")
        self.assertIn("FR12", report["why"])
        self.assertIn("FR22", report["why"])


class Counts(unittest.TestCase):
    def test_fewer_dps_than_frs_is_coupled(self):  # deck s71, Theorem 1
        report = adx.classify(matrix("X0/XX/0X"))
        self.assertEqual(report["class"], "coupled")
        self.assertIn("Theorem 1", report["why"])

    def test_more_dps_than_frs_is_redundant(self):  # deck s72, Theorem 3
        report = adx.classify(matrix("X0XXX/XX0X0"))
        self.assertEqual(report["class"], "redundant")
        self.assertEqual(report["subset"]["class"], "uncoupled")
        self.assertEqual(report["subset"]["active"], ["DP2", "DP3"])

    def test_dp_that_affects_nothing_is_reported(self):
        report = adx.classify(matrix("X00/0X0"))
        self.assertEqual(report["unused"], ["DP3"])


class ConcurrentEngineering(unittest.TestCase):
    """Deck s70, Table 1.3: the structure of [C] = [A][B]."""

    DIAG, FULL, LOWER, UPPER = "X00/0X0/00X", "XXX/XXX/XXX", "X00/XX0/XXX", "XXX/0XX/00X"

    def product_class(self, a, b):
        pv = ["PV1", "PV2", "PV3"]
        dp = ["DP1", "DP2", "DP3"]
        return adx.classify(adx.product(matrix(a, None, dp), matrix(b, dp, pv)))["class"]

    def test_table_rows(self):
        expected = [
            (self.DIAG, self.DIAG, "uncoupled"),
            (self.DIAG, self.FULL, "coupled"),
            (self.DIAG, self.LOWER, "decoupled"),
            (self.LOWER, self.LOWER, "decoupled"),
            (self.LOWER, self.UPPER, "coupled"),
            (self.FULL, self.FULL, "coupled"),
        ]
        for a, b, result in expected:
            self.assertEqual(self.product_class(a, b), result, (a, b))


class MarkdownInput(unittest.TestCase):
    def test_tables_inside_code_fences_are_skipped(self):
        text = "```\n| | DP1 |\n|--|--|\n| FR1 | X |\n```\n"
        self.assertEqual(adx.find_tables(text), [])

    def test_only_tables_of_marks_are_matrices(self):
        text = (
            "## Notes\n| Town | Bits |\n|---|---|\n| A | 1.0 |\n\n"
            "## Level 1\n|     | DP1 | DP2 |\n|-----|-----|-----|\n| FR1 Freeze | X | O |\n| FR2 Chill | 0 | x |\n"
        )
        found = [m for m in (adx.as_matrix(t) for t in adx.find_tables(text)) if m]
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["name"], "Level 1")
        self.assertEqual(found[0]["rows"], ["FR1", "FR2"])
        self.assertEqual(adx.classify(found[0])["class"], "uncoupled")

    def test_unsure_mark_reports_both_readings(self):
        report = adx.classify_with_unsure(matrix("X?/0X"))
        self.assertEqual(report["class"], "decoupled")
        self.assertEqual(report["class_if_unsure_zero"], "uncoupled")

    def test_cli_exit_codes(self):
        coupled = "| | DP1 | DP2 |\n|--|--|--|\n| FR1 | X | X |\n| FR2 | X | X |\n"
        self.assertEqual(run("matrix", stdin=coupled)[0], 0)
        self.assertEqual(run("matrix", "--require-independent", stdin=coupled)[0], 1)
        self.assertEqual(run("matrix", stdin="no table here")[0], 2)


HOUSE = """
| FR | Design range | A | B | C |
|----|--------------|---|---|---|
| FR1 Commute (min) | 15..30 | 20..40 | 20..30 | 25..45 |
| FR2 School (%) | more than 65 | 50..70 | 50..75 | 50..80 |
| FR3 Air (days) | more than 340 | 300..320 | 340..350 | 350 and up |
| FR4 Price ($) | less than 650k | 450k..550k | 450k..650k | 600k..800k |
"""


class InformationContent(unittest.TestCase):
    def house(self):
        return adx.information(adx.as_info_table(adx.find_tables(HOUSE)[0]))

    def test_house_example_totals(self):  # deck s80
        result = self.house()
        self.assertEqual(result["totals"]["A"], math.inf)
        self.assertAlmostEqual(result["totals"]["B"], 1.32, places=2)
        self.assertAlmostEqual(result["totals"]["C"], 5.0, places=6)
        self.assertEqual(result["best"], "B")
        self.assertEqual(result["impossible"], {"A": ["FR3 Air (days)"]})

    def test_house_example_cells(self):  # deck s80
        cells = {r["fr"][:3]: r["cells"] for r in self.house()["rows"]}
        self.assertAlmostEqual(cells["FR1"]["A"]["bits"], 1.0)
        self.assertAlmostEqual(cells["FR2"]["A"]["bits"], 2.0)
        self.assertAlmostEqual(cells["FR2"]["B"]["bits"], 1.3219, places=3)
        self.assertAlmostEqual(cells["FR4"]["C"]["bits"], 2.0)

    def test_range_expressions(self):
        cases = {
            "15..30": (15, 30),
            "15 to 30 min": (15, 30),
            "15-30": (15, 30),
            ">= 65 %": (65, math.inf),
            "at most $650,000": (-math.inf, 650000),
            "<650k": (-math.inf, 650000),
            "350+": (350, math.inf),
            "-18 C +/- 2 C": (-20, -16),
            "between 10 ms and 50 ms": (10, 50),
            "2M": (2e6, 2e6),
        }
        for text, (lo, hi) in cases.items():
            self.assertEqual(adx.parse_range(text), ("interval", lo, hi), text)
        self.assertEqual(adx.parse_range("N(120, 15)"), ("normal", 120.0, 15.0))

    def test_normal_system_range(self):
        p = adx.probability(("interval", -1, 1), ("normal", 0, 1))
        self.assertAlmostEqual(p, 0.6827, places=4)
        self.assertAlmostEqual(adx.bits(p), 0.5507, places=3)

    def test_open_system_range_partly_outside_is_refused(self):
        with self.assertRaises(ValueError):
            adx.probability(("interval", 100, 200), ("interval", 150, math.inf))

    def test_unreadable_cell_makes_the_total_unknown(self):
        text = "| FR | Design range | A |\n|--|--|--|\n| FR1 | 1..2 | soon |\n"
        result = adx.information(adx.as_info_table(adx.find_tables(text)[0]))
        self.assertTrue(math.isnan(result["totals"]["A"]))
        self.assertIsNone(result["best"])

    def test_cli_prints_the_ranking(self):
        code, out, _ = run("info", stdin=HOUSE)
        self.assertEqual(code, 0)
        self.assertIn("Best: B with 1.32 bits", out)
        self.assertIn("A cannot meet FR3", out)


class FrLint(unittest.TestCase):
    def kinds(self, statement, design_range=None):
        return [k for k, _, _ in adx.lint_fr({"id": "FR1", "statement": statement, "range": design_range})]

    def test_paper_tank_level_fr_is_clean(self):  # paper p10
        self.assertEqual(self.kinds("Measure the tank level continuously within 10 ms to 50 ms."), [])

    def test_means_inside_an_fr(self):  # paper p10
        self.assertIn("how", self.kinds("Receive a call over electromagnetic waves"))

    def test_two_frs_in_one_statement(self):
        self.assertIn("compound", self.kinds("Make and receive calls"))
        self.assertNotIn("compound", self.kinds("Hold the temperature between 2 C and 3 C"))

    def test_vague_word_without_a_range(self):
        self.assertEqual(self.kinds("The system should be fast"), ["verb", "vague"])
        self.assertNotIn("vague", self.kinds("Return search results fast", design_range="p95 under 200 ms"))

    def test_each_and_continuously_are_no_range(self):  # found by the first eval run
        self.assertIn("range", self.kinds("Measure the fill level of each tank continuously"))
        self.assertIn("vague", self.kinds("Report the level reliably"))

    def test_product_name_inside_an_fr(self):
        self.assertIn("name", self.kinds("Store user sessions in Redis"))
        self.assertIn("name", self.kinds("Publish the level over MQTT"))
        self.assertNotIn("name", self.kinds("Keep a user signed in across requests for 30 days"))
        self.assertNotIn("name", self.kinds("Hold the origin under 40 requests per second at the Monday peak"))

    def test_comparison_is_not_a_means(self):
        self.assertNotIn("how", self.kinds("Keep the air good over 340 days a year"))

    def test_statements_are_found_in_lines_and_tables(self):
        text = (
            "- **FR1**: Bend a titanium tube to prescribed curvatures\n"
            "FR2 = maintain the circular cross-section of the bent tube\n\n"
            "| FR | Statement | Design range |\n|--|--|--|\n| FR1.1 | Control temperature | -18 C +/- 2 C |\n"
        )
        found = adx.find_fr_statements(text)
        self.assertEqual([f["id"] for f in found], ["FR1", "FR2", "FR1.1"])
        self.assertEqual(found[2]["range"], "-18 C +/- 2 C")


GOOD = """---
id: {id}
type: concept
title: {id}
summary: A node.
sources: suh-ch10 s8 s20-s22; homay-2026 p3
---

Text with a [mention](b.md).

## Links

- requires: [b](b.md)
"""


class GraphLint(unittest.TestCase):
    def lint(self, files):
        nodes = [adx.parse_node(name, text) for name, text in files.items()]
        ids = {n["header"].get("id") for n in nodes}
        return {n["file"]: adx.lint_node(n, ids, {"a.svg"}, {"axiomatic-design"}) for n in nodes}

    def test_clean_pair(self):
        files = {"a.md": GOOD.format(id="a"), "b.md": GOOD.format(id="b").replace("b.md", "a.md")}
        self.assertEqual(self.lint(files), {"a.md": [], "b.md": []})

    def test_each_rule_reports(self):
        base = GOOD.format(id="a")
        cases = {
            "does not exist": base.replace("[b](b.md)", "[c](c.md)"),
            "unknown relation": base.replace("requires:", "needs:"),
            "outside suh-ch10": base.replace("s20-s22", "s80-s82"),
            "unknown source key": base.replace("homay-2026 p3", "wikipedia"),
            "unknown type": base.replace("type: concept", "type: idea"),
            "no typed link": base.split("## Links")[0],
            "em dash": base.replace("Text with", "Text — with"),
            "drawing b.svg does not exist": base.replace("Text with", "![x](../../visuals/b.svg) with"),
            "does not match the file name": base.replace("id: a", "id: z"),
            "missing summary": base.replace("summary: A node.\n", ""),
            "a bridge node cites bridge": base.replace("type: concept", "type: bridge"),
        }
        for expected, text in cases.items():
            problems = self.lint({"a.md": text, "b.md": GOOD.format(id="b").replace("b.md", "a.md")})["a.md"]
            self.assertTrue(any(expected in p for p in problems), (expected, problems))

    def test_build_adds_mentions_only_where_no_typed_link_exists(self):
        a = GOOD.format(id="a").replace("Text with a [mention](b.md).", "See [c](c.md) and [b](b.md).")
        nodes = [adx.parse_node(f"{k}.md", t) for k, t in {"a": a, "b": GOOD.format(id="b").replace("b.md", "a.md"), "c": GOOD.format(id="c")}.items()]
        edges = {(e["from"], e["rel"], e["to"]) for e in adx.build_graph(nodes)["edges"]}
        self.assertIn(("a", "requires", "b"), edges)
        self.assertIn(("a", "mentions", "c"), edges)
        self.assertNotIn(("a", "mentions", "b"), edges)

    def test_path_and_search(self):
        nodes = [adx.parse_node(f"{k}.md", GOOD.format(id=k).replace("b.md", t + ".md")) for k, t in (("a", "b"), ("b", "c"), ("c", "a"))]
        graph = adx.build_graph(nodes)
        self.assertEqual([step[2] for step in adx.shortest_path(graph, "a", "c")], ["c"])
        self.assertEqual(adx.search(graph, "b")[0]["id"], "b")


class Repository(unittest.TestCase):
    """The graph, the worked examples, and the copies of the tool in the other skills."""

    def test_graph_has_no_lint_errors(self):
        graph_dir = os.path.join(ROOT, "graph")
        graph, problems, _ = adx.lint_graph_dir(graph_dir)
        self.assertEqual(problems, [])
        self.assertGreater(len(graph["nodes"]), 50)

    def test_built_files_are_current(self):
        graph_dir = os.path.join(ROOT, "graph")
        graph, _, _ = adx.lint_graph_dir(graph_dir)
        for path, content in adx.built_files(graph_dir, graph).items():
            self.assertTrue(os.path.isfile(path), f"{path} is missing: run graph build")
            self.assertEqual(adx.read_input(path), content, f"{os.path.basename(path)} is stale: run graph build")

    def example(self, name):
        [path] = [p for p in example_paths() if os.path.basename(p) == name]
        return adx.read_input(path)

    def test_house_example_file(self):
        result = adx.information(adx.as_info_table(adx.find_tables(self.example("select-house.md"))[0]))
        self.assertEqual(result["best"], "B")
        self.assertAlmostEqual(result["totals"]["C"], 5.0)

    def test_refrigerator_node(self):  # deck s60, s66, s67, s68
        text = adx.read_input(os.path.join(ROOT, "graph", "nodes", "ex-refrigerator.md"))
        found = [m for m in (adx.as_matrix(t) for t in adx.find_tables(text)) if m]
        classes = [adx.classify_with_unsure(m)["class"] for m in found]
        self.assertEqual(classes, ["uncoupled", "decoupled", "decoupled", "decoupled", "coupled"])

    def test_pairs_of_weak_and_better_frs(self):
        """formulate-pairs.md: each weak statement draws the question of its table, no better one does."""
        expected = {"Neutral": {"how", "name"}, "Single": {"compound"}, "Bounded": {"range", "vague"}}
        checked = 0
        for table in adx.find_tables(self.example("formulate-pairs.md")):
            kinds = expected.get(table["heading"].split(":")[0])
            if not kinds:
                continue
            better_col = table["header"].index("Better")
            for row in table["rows"]:
                weak = {k for k, _, _ in adx.lint_fr({"id": "FR", "statement": row[0], "range": None})}
                self.assertTrue(weak & kinds, (row[0], weak))
                if table["heading"].startswith("Single"):
                    continue  # the better cell holds two FRs
                better = {k for k, _, _ in adx.lint_fr({"id": "FR", "statement": row[better_col], "range": None})}
                self.assertFalse(better & kinds, (row[better_col], better))
                checked += 1
        self.assertGreaterEqual(checked, 9)

    def test_every_example_states_what_the_tool_prints(self):
        """A line '<!-- adx matrix: a, b -->' or '<!-- adx info best: X -->' in an example is checked here."""
        checked = 0
        for path in example_paths():
            name = os.path.basename(path)
            text = adx.read_input(path)
            for kind, expected in __import__("re").findall(r"<!-- adx (matrix|info best|frlint): (.*?) -->", text):
                checked += 1
                if kind == "matrix":
                    found = [m for m in (adx.as_matrix(t) for t in adx.find_tables(text)) if m]
                    got = ", ".join(adx.classify_with_unsure(m)["class"] for m in found)
                elif kind == "info best":
                    tables = [i for i in (adx.as_info_table(t) for t in adx.find_tables(text)) if i]
                    got = ", ".join(str(adx.information(i)["best"]) for i in tables)
                else:
                    got = ", ".join(sorted({f["kind"] for f in adx.frlint(text)["findings"]})) or "clean"
                self.assertEqual(got, expected, name)
        self.assertGreater(checked, 3)

    def test_every_skill_copy_of_the_tool_is_this_one(self):
        """A skill that runs adx carries its own copy, so it works when installed alone."""
        source = adx.read_input(os.path.join(HERE, "adx.py"))
        copies = [os.path.join(SKILLS, s, "tools", "adx.py") for s in os.listdir(SKILLS) if s != os.path.basename(ROOT)]
        copies = [p for p in copies if os.path.isfile(p)]
        self.assertEqual(len(copies), 4)
        for path in copies:
            with self.subTest(path=os.path.relpath(path, SKILLS)):
                self.assertEqual(adx.read_input(path), source, "copy tools/adx.py of axiomatic-design over it")


class Cli(unittest.TestCase):
    def test_graph_commands_on_a_temporary_graph(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "graph", "nodes"))
            for key, target in (("a", "b"), ("b", "a")):
                with open(os.path.join(tmp, "graph", "nodes", f"{key}.md"), "w", encoding="utf-8") as handle:
                    handle.write(GOOD.format(id=key).replace("b.md", target + ".md"))
            graph_dir = os.path.join(tmp, "graph")
            self.assertEqual(run("graph", "lint", "--graph", graph_dir)[0], 0)
            self.assertEqual(run("graph", "lint", "--check-built", "--graph", graph_dir)[0], 1)
            self.assertEqual(run("graph", "build", "--graph", graph_dir)[0], 0)
            self.assertEqual(run("graph", "lint", "--check-built", "--graph", graph_dir)[0], 0)
            code, out, _ = run("graph", "neighbors", "a", "--graph", graph_dir)
            self.assertIn("a --requires--> b", out)
            self.assertEqual(run("graph", "show", "zzz", "--graph", graph_dir)[0], 2)


if __name__ == "__main__":
    unittest.main()
