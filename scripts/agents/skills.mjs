// Calculations for `scripts/check-skills.mjs` (plans/472.md, "The check"): no files, no processes.
import { createHash } from "node:crypto";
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
  return [...found, ...linkFindings(name, link)];
};

const linkFindings = (name, link) => {
  const want = `../../${SKILLS}/${name}`;
  return link === want ? [] : [`${name}: ${CLAUDE_SKILLS}/${name} is ${link ?? "missing"}, not a link to ${want}`];
};

// The computedHash of skills@1.9.0 (its README, "Lock File Content Hash"). files: [{ path, bytes }], path relative
// to the skill folder with "/".
const LEFT_OUT = [".git", "__pycache__", "__pypackages__"];
export const folderHash = (files) => {
  const hash = createHash("sha256");
  files
    .filter(({ path }) => {
      const parts = path.split("/");
      return parts.at(-1) !== "metadata.json" && !parts.slice(0, -1).some((part) => LEFT_OUT.includes(part));
    })
    .map(({ path, bytes }) => ({
      path: Buffer.from(path),
      bytes: bytes.includes(0) ? bytes : Buffer.from(bytes.toString("latin1").replaceAll("\r\n", "\n"), "latin1"),
    }))
    .sort((a, b) => Buffer.compare(a.path, b.path))
    .forEach(({ path, bytes }) => hash.update(Buffer.concat([path, Buffer.from(`\0${bytes.length}\0`), bytes])));
  return hash.digest("hex");
};

// Our own source follows its head (npm run skills:update moves it). Each other source holds a full sha in `ref`.
const OWN_SOURCE = "abossard/bossycode";
const pinFindings = (name, { source, ref, commit }) => {
  if (ref === undefined) return source === OWN_SOURCE ? [] : [`${name}: ${source} has no ref: add it with @<full sha>`];
  if (ref !== commit) return [`${name}: ref ${ref} is not commit ${commit}`];
  return /^[0-9a-f]{40}$/.test(ref) ? [] : [`${name}: ref ${ref} is not a full sha of 40 characters`];
};

// folders: { name: { hash: hex or null when the folder is not there, link: as for skillFindings } }
export const lockFindings = (lock, folders) =>
  Object.keys(lock.skills)
    .sort()
    .flatMap((name) => {
      const entry = lock.skills[name];
      const { hash, link } = folders[name];
      const files =
        hash === null
          ? [`${name}: no folder in ${SKILLS}`]
          : hash === entry.computedHash
            ? []
            : [`${name}: the files differ from skills-lock.json. Never edit a pinned skill: git restore ${SKILLS}/${name}`];
      return [...files, ...linkFindings(name, link), ...pinFindings(name, entry)];
    });

// The sha256 of LICENSE of each source: bossycode at c8a26647, pstack-claude at c5c8417a (plans/499.md, slice 5).
export const LICENCES = {
  "RinDig/icm-architect": {
    path: ".agents/LICENSE-icm-architect",
    sha256: "e13cd56a64956720629206c84499871594585bb3e17b6ef01ccca570cf38ce1d",
  },
  "abossard/bossycode": { path: ".agents/LICENSE-bossycode", sha256: "f4304729f823e98b810c22c592b69d3cc1f9a2277cac994df10c774beacc34e4" },
  "michael-denyer/pstack-claude": {
    path: ".agents/LICENSE-pstack",
    sha256: "5b1faca8cef6b7433b49c812c5e9e04bb1eb73b67171d67729983e0b46b9bb78",
  },
  "tt-a1i/archify": {
    path: ".agents/LICENSE-archify",
    sha256: "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  },
};

// sums: { path: sha256, or null when the file is not there }
export const licenceFindings = (lock, sums) =>
  [...new Set(Object.values(lock.skills).map((entry) => entry.source))].sort().flatMap((source) => {
    const licence = LICENCES[source];
    if (!licence) return [`${source}: no licence file in LICENCES`];
    if (sums[licence.path] === null) return [`${source}: no ${licence.path}`];
    return sums[licence.path] === licence.sha256 ? [] : [`${source}: ${licence.path} is not the licence of the source`];
  });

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

export const indexFindings = (rows, skills, pinned = []) => {
  const named = rows.map((row) => row.name);
  return [
    ...skills.filter((name) => !named.includes(name)).map((name) => `index: ${name} is not in the index of ${AGENTS_MD}`),
    ...named.filter((name, at) => named.indexOf(name) !== at).map((name) => `index: ${name} is in the index twice`),
    ...[...new Set(named)]
      .filter((name) => !skills.includes(name))
      .map((name) =>
        pinned.includes(name)
          ? `index: ${name} is pinned in skills-lock.json: a pinned skill has no row`
          : `index: ${name} has no folder in ${SKILLS}`,
      ),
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
