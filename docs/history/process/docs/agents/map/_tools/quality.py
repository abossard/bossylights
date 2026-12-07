#!/usr/bin/env python3
"""Check the ICM map schema, folder contracts, and evidence scores."""

import datetime
import re
import sys
import urllib.parse
from pathlib import Path

REQUIRED = (
    "type",
    "title",
    "description",
    "accuracy",
    "accuracy_basis",
    "confidence",
    "confidence_basis",
)
TYPES = {"catalog", "object", "process", "effect", "source", "schema", "tool", "template"}
STATUSES = {"stub", "verified", "stale", "proposal"}
UNIVERSES = {"live", "leftover", "ghost"}
SKIP_DIRS = {"_archive", "__pycache__"}
SKIP_FILES = {"_index.md", "index.md"}
NOT_NOTES = {"_index.md", "index.md", "log.md", "context.md", "agents.md", "claude.md", "gemini.md"}
REPOSITORY_CITATION = re.compile(r"`[^`\n]+:\d+(?:-\d+)?`")
BACKTICK_CITATION = re.compile(
    r"`(?P<path>[^`\n]+):(?P<start>\d+)(?:-(?P<end>\d+))?`"
)
ISSUE_CITATION = re.compile(
    r"https://github\.com/abossard/bossylights/issues/\d+(?:#issuecomment-\d+)?"
)
COMMIT = re.compile(r"[0-9a-f]{40}")


def frontmatter(text):
    if not text.startswith("---\n"):
        return {}, text
    end = text.find("\n---\n", 4)
    if end == -1:
        return {}, text
    fields = {}
    for line in text[4:end].splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        fields[key.strip()] = value.strip().split(" #", 1)[0].strip("\"'")
    return fields, text[end + 5 :]


def repository_root(root):
    for candidate in (root, *root.parents):
        if (candidate / ".git").exists():
            return candidate
    return None


def check_citations(path, root, body):
    findings = []
    relative = path.relative_to(root).as_posix()
    repo = repository_root(root)
    if repo is None:
        return findings
    for match in BACKTICK_CITATION.finditer(body):
        citation_path = match.group("path")
        start = int(match.group("start"))
        end = int(match.group("end") or start)
        source = (repo / citation_path).resolve()
        shown = match.group(0)
        try:
            source.relative_to(repo)
        except ValueError:
            findings.append(f"{relative}: citation leaves the repository: {shown}")
            continue
        if not source.is_file():
            findings.append(f"{relative}: citation file is missing: {shown}")
            continue
        length = len(source.read_text(encoding="utf-8", errors="replace").splitlines())
        if start < 1 or end < start or end > length:
            findings.append(
                f"{relative}: citation exceeds {length} lines: {shown}"
            )
    return findings


def check_note(path, root):
    findings = []
    fields, body = frontmatter(path.read_text(encoding="utf-8", errors="replace"))
    relative = path.relative_to(root).as_posix()
    missing = [name for name in REQUIRED if not fields.get(name)]
    if missing:
        findings.append(f"{relative}: missing {', '.join(missing)}")
    if fields.get("type") and fields["type"] not in TYPES:
        findings.append(f"{relative}: unknown type {fields['type']}")
    captured_at = fields.get("captured_at")
    if captured_at:
        try:
            datetime.date.fromisoformat(captured_at)
        except ValueError:
            findings.append(f"{relative}: captured_at is not YYYY-MM-DD")
    for score in ("accuracy", "confidence"):
        value = fields.get(score)
        if value is not None and (not value.isdigit() or not 0 <= int(value) <= 100):
            findings.append(f"{relative}: {score} is not an integer from 0 to 100")
    if "{" in fields.get("title", "") or "}" in fields.get("description", ""):
        findings.append(f"{relative}: frontmatter keeps a template placeholder")

    note_type = fields.get("type")
    if note_type in {"object", "process"}:
        for name in ("universe", "status", "entity", "source_commit", "captured_at"):
            if not fields.get(name):
                findings.append(f"{relative}: missing {name}")
        if fields.get("universe") and fields["universe"] not in UNIVERSES:
            findings.append(f"{relative}: unknown universe {fields['universe']}")
        if fields.get("status") and fields["status"] not in STATUSES:
            findings.append(f"{relative}: unknown status {fields['status']}")
        if note_type == "process":
            for name in ("consumes", "produces"):
                if name not in fields:
                    findings.append(f"{relative}: missing {name}")
        if fields.get("status") == "verified":
            if not COMMIT.fullmatch(fields.get("source_commit", "")):
                findings.append(f"{relative}: verified status needs a full source commit")
            if not REPOSITORY_CITATION.search(body) and not ISSUE_CITATION.search(body):
                findings.append(f"{relative}: verified status needs a direct citation")
            if "{" in body or "}" in body:
                findings.append(f"{relative}: verified status keeps a template placeholder")

    if note_type == "source":
        for name in ("source_commit", "captured_at"):
            if not fields.get(name):
                findings.append(f"{relative}: missing {name}")
        if not COMMIT.fullmatch(fields.get("source_commit", "")):
            findings.append(f"{relative}: source notes need a full source commit")

    if note_type not in {"template", "schema"} and ("{" in body or "}" in body):
        findings.append(f"{relative}: keeps a template placeholder")
    findings.extend(check_citations(path, root, body))
    return findings


def render_index(folder):
    lines = ["<!-- generated by _tools/index.py; do not edit -->", f"# {folder.resolve().name.capitalize()}", ""]
    notes = [path for path in folder.glob("*.md") if path.name.lower() not in NOT_NOTES]
    records = [
        child / "CONTEXT.md"
        for child in folder.iterdir()
        if child.is_dir() and (child / "CONTEXT.md").is_file()
    ]
    for path in sorted(notes + records, key=lambda item: item.relative_to(folder).as_posix()):
        fields, body = frontmatter(path.read_text(encoding="utf-8-sig", errors="replace"))
        heading = re.search(r"^# (.+)$", body, re.M)
        name = urllib.parse.quote(path.relative_to(folder).as_posix())
        title = fields.get("title") or (
            heading.group(1).strip() if heading else path.stem
        )
        line = f"- [{title}]({name})"
        if fields.get("description"):
            line += f" - {fields['description']}"
        if fields.get("status"):
            line += f" ({fields['status']})"
        lines.append(line)
    return "\n".join(lines) + "\n"


def has_indexed_notes(folder):
    notes = [path for path in folder.glob("*.md") if path.name.lower() not in NOT_NOTES]
    records = [
        child
        for child in folder.iterdir()
        if child.is_dir() and (child / "CONTEXT.md").is_file()
    ]
    return bool(notes or records)


def check_tree(root):
    root = root.resolve()
    findings = []
    if not (root / "AGENTS.md").is_file():
        findings.append("AGENTS.md: missing")
    if not (root / "CONTEXT.md").is_file():
        findings.append("CONTEXT.md: missing")

    directories = [root]
    directories.extend(
        path
        for path in root.rglob("*")
        if path.is_dir()
        and path != root
        and not any(part in SKIP_DIRS or part.startswith(".") for part in path.relative_to(root).parts)
    )
    for directory in directories:
        if directory != root and not (directory / "CONTEXT.md").is_file():
            findings.append(f"{directory.relative_to(root).as_posix()}/CONTEXT.md: missing")
        relative = directory.relative_to(root)
        if (
            directory != root
            and relative.parts[0] not in {"_meta", "_templates", "_tools", "effects"}
            and has_indexed_notes(directory)
        ):
            index = directory / "_index.md"
            if not index.is_file():
                findings.append(f"{relative.as_posix()}/_index.md: missing")
            elif index.read_text(encoding="utf-8") != render_index(directory):
                findings.append(f"{relative.as_posix()}/_index.md: is stale")

    for path in root.rglob("*.md"):
        relative = path.relative_to(root)
        if any(part in SKIP_DIRS or part.startswith(".") for part in relative.parts):
            continue
        if relative.parts[0] == "_templates" and path.name != "CONTEXT.md":
            continue
        if path.name in SKIP_FILES:
            continue
        findings.extend(check_note(path, root))
    return sorted(findings)


def main():
    root = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    findings = check_tree(root)
    for finding in findings:
        print(finding)
    print(f"{len(findings)} finding{'s' if len(findings) != 1 else ''}")
    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
