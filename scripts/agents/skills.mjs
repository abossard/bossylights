// Calculations for `scripts/check-skills.mjs` (plans/472.md, "The check"): no files, no processes.
import { dirname, join } from "node:path";

export const SKILLS = ".agents/skills";
export const CLAUDE_SKILLS = ".claude/skills";
export const AGENTS_MD = "AGENTS.md";
export const LINKED = ["AGENTS.md", "docs/agents", ".claude/agents"];
// AGENTS.md without its index table: 526 words after part 2 (2 Dec), plus about 10 % (planner, mail 74).
export const ALWAYS_ON_WORDS = 580;
export const INDEX_LINE_WORDS = 25;
const STARTS = ["Use when", "Use before", "Use after", "Use at"];
const INDEX = /^## Skills\n[\s\S]*?(?=^## |(?![\s\S]))/m;

export const words = (text) => text.split(/\s+/).filter(Boolean).length;

export const localSkills = (folders, lock) => folders.filter((name) => !(name in lock.skills)).sort();

const frontMatter = (text) => {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!block) return {};
  return Object.fromEntries(
    block[1].split("\n").flatMap((line) => {
      const pair = /^(\w+):\s*(.*)$/.exec(line);
      return pair ? [[pair[1], pair[2].trim()]] : [];
    }),
  );
};

// skill: { name, text: SKILL.md or null, link: target of .claude/skills/<name>, "not a link", or null }
export const skillFindings = ({ name, text, link }) => {
  const found = [];
  if (text === null) found.push(`${name}: no SKILL.md`);
  else {
    const meta = frontMatter(text);
    if (meta.name !== name) found.push(`${name}: name in SKILL.md is "${meta.name ?? ""}"`);
    if (!STARTS.some((start) => (meta.description ?? "").startsWith(start)))
      found.push(`${name}: description does not start with ${STARTS.join(", ")}`);
  }
  const want = `../../${SKILLS}/${name}`;
  if (link !== want) found.push(`${name}: ${CLAUDE_SKILLS}/${name} is ${link ?? "missing"}, not a link to ${want}`);
  return found;
};

// The index is the head of the table in the "## Skills" section and its rows with a skill link.
// Each other line of that section counts as always on.
const INDEX_HEAD = ["| Skill | Use |", "|---|---|"];
const SKILL_ROW = /^\| \[([^\]]+)\]\(([^)\s]+)\)/;
const sectionOf = (agentsMd) => INDEX.exec(agentsMd)?.[0] ?? "";
const isIndexLine = (line) => INDEX_HEAD.includes(line) || SKILL_ROW.test(line);

export const indexRows = (agentsMd) =>
  sectionOf(agentsMd)
    .split("\n")
    .map((line) => [line, SKILL_ROW.exec(line)])
    .filter(([, link]) => link)
    .map(([line, [, name, target]]) => ({ name, target, line }));

export const indexFindings = (rows, skills) => {
  const named = rows.map((row) => row.name);
  return [
    ...skills.filter((name) => !named.includes(name)).map((name) => `index: ${name} is not in the index of ${AGENTS_MD}`),
    ...named.filter((name, at) => named.indexOf(name) !== at).map((name) => `index: ${name} is in the index twice`),
    ...[...new Set(named)].filter((name) => !skills.includes(name)).map((name) => `index: ${name} has no folder in ${SKILLS}`),
    ...rows
      .filter((row) => row.target !== `${SKILLS}/${row.name}/SKILL.md`)
      .map((row) => `index: the line of ${row.name} links to ${row.target}, not to ${SKILLS}/${row.name}/SKILL.md`),
    ...rows
      .filter((row) => words(row.line.replaceAll("|", " ")) > INDEX_LINE_WORDS)
      .map((row) => `index: the line of ${row.name} has more than ${INDEX_LINE_WORDS} words`),
  ];
};

export const alwaysOnFindings = (agentsMd, limit = ALWAYS_ON_WORDS) => {
  const section = sectionOf(agentsMd);
  const rest = section.split("\n").filter((line) => !isIndexLine(line)).join("\n");
  const count = words(agentsMd.replace(section, () => rest));
  return count > limit ? [`${AGENTS_MD}: ${count} words without the index table, the limit is ${limit}`] : [];
};

// Targets of relative links, without their #part: inline links (with <> or a title), reference links and
// <a href>. Code blocks and inline code are not links. Web, mail and #-only links are not files.
const LINKS = [/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, /^\s*\[[^\]]+\]:\s*<?([^\s>]+)>?/gm, /<a\s[^>]*href="([^"]+)"/g];
export const relativeLinks = (markdown) => {
  const text = markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "");
  return LINKS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1].split("#")[0]))
    .filter((target) => target && !/^[a-z]+:/i.test(target));
};

// A skill in .claude/skills needs its folder in .agents/skills (a dangling link has none).
export const claudeOnlyFindings = (claudeNames, agentsNames) =>
  claudeNames.filter((name) => !agentsNames.includes(name)).map((name) => `${CLAUDE_SKILLS}/${name} has no folder in ${SKILLS}`);

// files: [{ path, text }]. exists(path) says if a file is at that path. A link is read from the folder of its file.
export const brokenLinks = (files, exists) =>
  files.flatMap(({ path, text }) =>
    relativeLinks(text)
      .filter((target) => !exists(join(dirname(path), target)))
      .map((target) => `${path}: the link ${target} finds no file`),
  );
