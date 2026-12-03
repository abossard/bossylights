// Fails when a local skill (a folder in .agents/skills that is not in skills-lock.json) has the
// wrong form, the AGENTS.md index does not match the skills, AGENTS.md grows past its limit,
// or a relative link in the agent instructions finds no file (plans/472.md, "The check").
// Fails when a pinned skill differs from its computedHash, has no link in .claude/skills or has no full sha as its pin.
// Fails when a source of the lock has no licence file with its known sha256 (plans/499.md, slice 5).
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import {
  AGENTS_MD,
  CLAUDE_SKILLS,
  LICENCES,
  LINKED,
  SKILLS,
  alwaysOnFindings,
  claudeOnlyFindings,
  brokenLinks,
  folderHash,
  indexFindings,
  indexRows,
  licenceFindings,
  localSkills,
  lockFindings,
  skillFindings,
} from "./agents/skills.mjs";

const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
const linkOf = (path) => {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  return stat.isSymbolicLink() ? readlinkSync(path) : "not a link";
};
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
const markdownIn = (path) =>
  statSync(path).isDirectory()
    ? readdirSync(path, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.name.endsWith(".md"))
        .map((entry) => join(entry.parentPath, entry.name))
        .filter(isFile)
    : [path];

const namesIn = (dir) =>
  readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() || entry.isSymbolicLink()).map((entry) => entry.name);
const filesIn = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({ path: relative(dir, path).split(sep).join("/"), bytes: readFileSync(path) }));
const sha256 = (path) => (existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null);

const lock = JSON.parse(readFileSync("skills-lock.json", "utf8"));
const skills = localSkills(namesIn(SKILLS), lock);
const pinned = Object.keys(lock.skills);
const folders = Object.fromEntries(
  pinned.map((name) => {
    const dir = join(SKILLS, name);
    return [name, { hash: existsSync(dir) ? folderHash(filesIn(dir)) : null, link: linkOf(join(CLAUDE_SKILLS, name)) }];
  }),
);
const sums = Object.fromEntries(Object.values(LICENCES).map(({ path }) => [path, sha256(path)]));
const agentsMd = readFileSync(AGENTS_MD, "utf8");
const files = [...LINKED, ...skills.map((name) => join(SKILLS, name))].filter(existsSync).flatMap(markdownIn);
const findings = [
  ...skills.flatMap((name) =>
    skillFindings({ name, text: read(join(SKILLS, name, "SKILL.md")), link: linkOf(join(CLAUDE_SKILLS, name)) }),
  ),
  ...indexFindings(indexRows(agentsMd), skills, pinned),
  ...lockFindings(lock, folders),
  ...licenceFindings(lock, sums),
  ...alwaysOnFindings(agentsMd),
  ...claudeOnlyFindings(namesIn(CLAUDE_SKILLS), namesIn(SKILLS)),
  ...brokenLinks(
    files.map((path) => ({ path, text: readFileSync(path, "utf8") })),
    existsSync,
  ),
];
for (const finding of findings) console.error(`skills: ${finding}`);
process.exit(findings.length === 0 ? 0 : 1);
