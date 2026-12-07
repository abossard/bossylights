#!/usr/bin/env python3
"""Table tests for quality.py."""

import importlib.util
import io
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("quality", Path(__file__).with_name("quality.py"))
QUALITY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(QUALITY)
check_tree = QUALITY.check_tree

ROOT_FRONT = """---
type: catalog
title: Test map
description: A test map.
accuracy: 100
accuracy_basis: Direct check.
confidence: 100
confidence_basis: Full evidence.
---

# Test
"""


def write(path, text=ROOT_FRONT):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


class QualityTest(unittest.TestCase):
    def test_valid_tree(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            write(root / "objects" / "CONTEXT.md")
            self.assertEqual(check_tree(root), [])

    def test_missing_folder_contract(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            (root / "objects").mkdir()
            findings = check_tree(root)
            self.assertEqual(findings, ["objects/CONTEXT.md: missing"])

    def test_missing_score_and_basis(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            bad = ROOT_FRONT.replace("accuracy: 100\n", "")
            write(root / "objects" / "CONTEXT.md", bad)
            findings = check_tree(root)
            self.assertEqual(findings, ["objects/CONTEXT.md: missing accuracy"])

    def test_rejects_invalid_score_and_type(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            bad = ROOT_FRONT.replace("accuracy: 100", "accuracy: 101")
            bad = bad.replace("type: catalog", "type: guess")
            write(root / "bad.md", bad)
            self.assertEqual(
                check_tree(root),
                [
                    "bad.md: accuracy is not an integer from 0 to 100",
                    "bad.md: unknown type guess",
                ],
            )

    def test_verified_card_needs_citation(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            write(root / "objects" / "CONTEXT.md")
            card = ROOT_FRONT.replace(
                "description: A test map.\n",
                """description: A test map.
universe: live
status: verified
entity: owner file
source_commit: 0123456789abcdef0123456789abcdef01234567
captured_at: 2026-12-07
""",
            ).replace("type: catalog", "type: object").replace(
                "---\n\n# Test", "---\n\n# Card"
            )
            write(root / "objects" / "ticket-flow.md", card)
            write(root / "objects" / "_index.md", QUALITY.render_index(root / "objects"))
            self.assertEqual(
                check_tree(root),
                ["objects/ticket-flow.md: verified status needs a direct citation"],
            )

    def test_rejects_stale_generated_index(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            write(root / "objects" / "CONTEXT.md")
            write(root / "objects" / "card.md")
            write(root / "objects" / "_index.md", "hand edited\n")
            self.assertEqual(check_tree(root), ["objects/_index.md: is stale"])

    def test_rejects_bad_capture_date(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            bad = ROOT_FRONT.replace(
                "confidence_basis: Full evidence.",
                """confidence_basis: Full evidence.
source_commit: 0123456789abcdef0123456789abcdef01234567
captured_at: 2026-13-40""",
            ).replace("type: catalog", "type: source")
            write(root / "source.md", bad)
            self.assertEqual(check_tree(root), ["source.md: captured_at is not YYYY-MM-DD"])

    def test_rejects_citation_past_file_end(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            (root / ".git").mkdir()
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            (root / "evidence.txt").write_text("one\ntwo\n", encoding="utf-8")
            source = ROOT_FRONT.replace(
                "# Test", "# Source\n\nCited: `evidence.txt:1-3`"
            ).replace("type: catalog", "type: source").replace(
                "confidence_basis: Full evidence.",
                """confidence_basis: Full evidence.
source_commit: 0123456789abcdef0123456789abcdef01234567
captured_at: 2026-12-07""",
            )
            write(root / "source.md", source)
            self.assertEqual(
                check_tree(root),
                ["source.md: citation exceeds 2 lines: `evidence.txt:1-3`"],
            )

    def test_singular_cli_count(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            write(root / "AGENTS.md")
            write(root / "CONTEXT.md")
            write(root / "objects" / "CONTEXT.md")
            write(root / "objects" / "card.md")
            write(root / "objects" / "_index.md", "hand edited\n")
            with redirect_stdout(io.StringIO()) as output:
                old_args = sys.argv
                try:
                    sys.argv = ["quality.py", str(root)]
                    result = QUALITY.main()
                finally:
                    sys.argv = old_args
            self.assertEqual(result, 1)
            self.assertTrue(output.getvalue().endswith("1 finding\n"))


if __name__ == "__main__":
    unittest.main()
