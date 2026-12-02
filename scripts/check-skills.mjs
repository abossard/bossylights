// Fails when a local skill (a folder in .agents/skills that is not in skills-lock.json) has the
// wrong form, the AGENTS.md index does not match the skills, AGENTS.md grows past its limit,
// or a relative link in the agent instructions finds no file (plans/472.md, "The check").
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  AGENTS_MD,
  CLAUDE_SKILLS,
  LINKED,
  SKILLS,
  alwaysOnFindings,
  indexFindings,
  indexOf,
  indexRows,
  localSkills,
  relativeLinks,
  skillFindings,
} from "./agents/skills.mjs";

const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
const linkOf = (path) => {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  return stat.isSymbolicLink() ? readlinkSync(path) : "not a link";
};
const markdownIn = (path) =>
  lstatSync(path).isDirectory()
    ? readdirSync(path, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
        .map((entry) => join(entry.parentPath, entry.name))
    : [path];

const skills = localSkills(
  readdirSync(SKILLS, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name),
  JSON.parse(readFileSync("skills-lock.json", "utf8")),
);
const agentsMd = readFileSync(AGENTS_MD, "utf8");
const files = [...LINKED, ...skills.map((name) => join(SKILLS, name))].filter(existsSync).flatMap(markdownIn);
const findings = [
  ...skills.flatMap((name) =>
    skillFindings({ name, text: read(join(SKILLS, name, "SKILL.md")), link: linkOf(join(CLAUDE_SKILLS, name)) }),
  ),
  ...indexFindings(indexRows(indexOf(agentsMd)), skills),
  ...alwaysOnFindings(agentsMd),
  ...files.flatMap((file) =>
    relativeLinks(readFileSync(file, "utf8"))
      .filter((target) => !existsSync(join(dirname(file), target)))
      .map((target) => `${file}: the link ${target} finds no file`),
  ),
];
for (const finding of findings) console.error(`skills: ${finding}`);
process.exit(findings.length === 0 ? 0 : 1);
