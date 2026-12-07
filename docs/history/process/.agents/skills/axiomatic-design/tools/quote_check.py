#!/usr/bin/env python3
"""Check that every phrase a note puts in quotation marks stands on a slide or page that the note cites.

  quote_check.py --deck ch10.pdf --paper homay.pdf [--graph ../graph] [--min-words 4]

The PDFs are not in this repository, so this is run by hand with your own copies.
It needs `pdftotext` (poppler). Exit code 0 when every quote was found on a cited
slide or page, 1 otherwise.

What it cannot check: a quote from a slide that holds only an image (the text is
not in the PDF) or whose text the PDF holds in scrambled order, and whether a
paraphrase is faithful. Those need a person. A quote that a person compared with
the slide is listed in ../graph/quotes-checked-by-eye.tsv (note, locator, quote)
and is then reported as such.
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adx  # noqa: E402

DOCS = {"suh-ch10": ("deck", "s"), "homay-2026": ("paper", "p")}


def normalize(text):
    """Lower case, straight quotes, no line-break hyphens, single spaces, letters and digits only."""
    text = text.replace("­", "").replace("ﬁ", "fi").replace("ﬂ", "fl").replace("ﬀ", "ff")
    text = re.sub(r"-\s*\n\s*", "", text)
    text = text.lower()
    text = re.sub(r"[^a-z0-9]+", " ", text)
    text = re.sub(r"\b(f r|d p)(?=\d)", lambda m: m.group(1).replace(" ", ""), text)  # "F R1" as typeset in the paper
    return " ".join(text.split())


HEADER = re.compile(r"^\s*(\d+\s+Aydin Homay|A Deep Dive into Axiomatic Design.*\d+)\s*$", re.M)


def pages_of(pdf):
    """Text of each page, 1-based, from pdftotext."""
    whole = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True, check=True).stdout
    raw = [HEADER.sub("", page) for page in whole.split("\f")]
    if raw and not raw[-1].strip():
        raw.pop()
    pages = {k: normalize(page) for k, page in enumerate(raw, 1)}
    # A sentence can run over a page break: page k also answers for the text that continues on page k + 1.
    spans = {k: normalize(raw[k - 1] + " " + raw[k]) for k in range(1, len(raw))}
    return pages, spans


def cited_pages(locators, prefix):
    pages = set()
    for loc in locators:
        m = re.match(rf"^{prefix}(\d+)(?:-{prefix}?(\d+))?$", loc)
        if m:
            pages.update(range(int(m.group(1)), int(m.group(2) or m.group(1)) + 1))
    return pages


def quotes_in(body, min_words):
    """Phrases in straight double quotes, outside code, long enough to be a quotation."""
    body = re.sub(r"```.*?```", "", body, flags=re.S)
    body = re.sub(r"`[^`]*`", "", body)
    found = []
    for quote in re.findall(r'"(\S[^"\n]{6,400}\S)"', body):
        parts = [p for p in re.split(r"\s*(?:\.\.\.|…|\[[^\]]*\])\s*", quote) if p.strip()]
        if sum(len(p.split()) for p in parts) >= min_words:
            found.append((quote, [normalize(p) for p in parts]))
    return found


def has(parts, text):
    """Every part stands in the text, also when the PDF spaces the letters of a label apart."""
    return all(p in text for p in parts) or all(p.replace(" ", "") in text.replace(" ", "") for p in parts)


def check(graph, texts, min_words, by_eye=()):
    """One row per quote: (node, quote, verdict, where)."""
    rows = []
    seen = {(node, normalize(quote)): loc for node, loc, quote in by_eye}
    for node in graph["nodes"]:
        if node["type"] == "bridge":
            continue
        cited = {s["key"]: cited_pages(s["locators"], DOCS[s["key"]][1]) for s in node["sources"] if s["key"] in DOCS}
        for quote, parts in quotes_in(node["body"], min_words):
            def pages_with(key, only=None):
                pages, spans = texts.get(key, ({}, {}))
                hits = {k for k, text in pages.items() if (only is None or k in only) and has(parts, text)}
                hits |= {k for k, text in spans.items() if (only is None or k in only or k + 1 in only) and has(parts, text)}
                return sorted(hits)

            on_cited = {key: pages_with(key, pages) for key, pages in cited.items()}
            if any(on_cited.values()):
                where = ", ".join(f"{DOCS[k][1]}{n}" for k, hits in on_cited.items() for n in hits)
                rows.append((node["id"], quote, "found", where))
                continue
            if (node["id"], normalize(quote)) in seen:
                rows.append((node["id"], quote, "checked by eye", seen[(node["id"], normalize(quote))]))
                continue
            elsewhere = {key: pages_with(key) for key in texts}
            if any(elsewhere.values()):
                where = ", ".join(f"{DOCS[k][1]}{n}" for k, hits in elsewhere.items() for n in hits)
                rows.append((node["id"], quote, "not on a cited slide or page", where))
            else:
                rows.append((node["id"], quote, "not found", ""))
    return rows


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--deck", help="PDF of the slide deck (source key suh-ch10)")
    parser.add_argument("--paper", help="PDF of the paper (source key homay-2026)")
    parser.add_argument("--graph", default=adx.DEFAULT_GRAPH)
    parser.add_argument("--min-words", type=int, default=4, help="shorter quoted phrases are terms, not quotations")
    parser.add_argument("--all", action="store_true", help="also print the quotes that were found")
    args = parser.parse_args(argv)
    texts = {}
    if args.deck:
        texts["suh-ch10"] = pages_of(args.deck)
    if args.paper:
        texts["homay-2026"] = pages_of(args.paper)
    if not texts:
        parser.error("give --deck, --paper or both")
    graph, _, _ = adx.lint_graph_dir(os.path.abspath(args.graph))
    by_eye_path = os.path.join(os.path.abspath(args.graph), "quotes-checked-by-eye.tsv")
    by_eye = []
    if os.path.isfile(by_eye_path):
        for line in adx.read_input(by_eye_path).splitlines():
            if line.strip() and not line.startswith("#"):
                by_eye.append(tuple(line.split("\t", 2)))
    rows = check(graph, texts, args.min_words, by_eye)
    bad = [r for r in rows if r[2] not in ("found", "checked by eye")]
    for node, quote, verdict, where in rows if args.all else bad:
        print(f"{verdict}\t{node}\t{where}\t{quote[:110]}")
    empty = sorted(k for k, text in texts.get("suh-ch10", ({}, {}))[0].items() if len(text) < 20)
    found = sum(1 for r in rows if r[2] == "found")
    eye = sum(1 for r in rows if r[2] == "checked by eye")
    print(f"{len(rows)} quotations in {len({r[0] for r in rows})} notes: {found} found on a cited slide or page, {eye} checked by eye, {len(bad)} to look at.")
    if empty:
        print(f"Slides with no text in the PDF (image only, checked by eye): {', '.join(map(str, empty))}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
