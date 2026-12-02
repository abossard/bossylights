// Fails when a local skill (a folder in .agents/skills that is not in skills-lock.json) has the
// wrong form, the AGENTS.md index does not match the skills, AGENTS.md grows past its limit,
// or a relative link in the agent instructions finds no file (plans/472.md, "The check").
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  AGENTS_MD,
  CLAUDE_SKILLS,
  LINKED,
  SKILLS,
  alwaysOnFindings,
  claudeOnlyFindings,
  brokenLinks,
  indexFindings,
  indexRows,
  localSkills,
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
const skills = localSkills(namesIn(SKILLS), JSON.parse(readFileSync("skills-lock.json", "utf8")));
const agentsMd = readFileSync(AGENTS_MD, "utf8");
const files = [...LINKED, ...skills.map((name) => join(SKILLS, name))].filter(existsSync).flatMap(markdownIn);
const findings = [
  ...skills.flatMap((name) =>
    skillFindings({ name, text: read(join(SKILLS, name, "SKILL.md")), link: linkOf(join(CLAUDE_SKILLS, name)) }),
  ),
  ...indexFindings(indexRows(agentsMd), skills),
  ...alwaysOnFindings(agentsMd),
  ...claudeOnlyFindings(namesIn(CLAUDE_SKILLS), namesIn(SKILLS)),
  ...brokenLinks(
    files.map((path) => ({ path, text: readFileSync(path, "utf8") })),
    existsSync,
  ),
];
for (const finding of findings) console.error(`skills: ${finding}`);
process.exit(findings.length === 0 ? 0 : 1);
