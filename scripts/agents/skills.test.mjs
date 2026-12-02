import assert from "node:assert/strict";
import { test } from "node:test";
import { alwaysOnFindings, indexFindings, indexOf, indexRows, localSkills, relativeLinks, skillFindings } from "./skills.mjs";

const skillMd = (name, description) => `---\nname: ${name}\ndescription: ${description}\n---\n\n# Title\n`;
const good = { name: "hand-over", text: skillMd("hand-over", "Use when you stop."), link: "../../.agents/skills/hand-over" };

// [case, skill, findings] (rules 1 to 3 of plans/472.md, "The check")
const skillCases = [
  ["good", good, []],
  ["1: no SKILL.md", { ...good, text: null }, ["hand-over: no SKILL.md"]],
  ["1: name differs", { ...good, text: skillMd("handover", "Use when you stop.") }, ['hand-over: name in SKILL.md is "handover"']],
  ["1: no front matter", { ...good, text: "# Hand-over\n" }, [
    'hand-over: name in SKILL.md is ""',
    "hand-over: description does not start with Use when, Use before, Use after, Use at",
  ]],
  ["2: Use before", { ...good, text: skillMd("hand-over", "Use before you stop.") }, []],
  ["2: Use after", { ...good, text: skillMd("hand-over", "Use after a merge.") }, []],
  ["2: Use at", { ...good, text: skillMd("hand-over", "Use at 30% context.") }, []],
  ["2: starts otherwise", { ...good, text: skillMd("hand-over", "Write the hand-over.") }, [
    "hand-over: description does not start with Use when, Use before, Use after, Use at",
  ]],
  ["2: empty", { ...good, text: skillMd("hand-over", "") }, [
    "hand-over: description does not start with Use when, Use before, Use after, Use at",
  ]],
  ["3: no link", { ...good, link: null }, [
    "hand-over: .claude/skills/hand-over is missing, not a link to ../../.agents/skills/hand-over",
  ]],
  ["3: a link to another place", { ...good, link: "../../skills/hand-over" }, [
    "hand-over: .claude/skills/hand-over is ../../skills/hand-over, not a link to ../../.agents/skills/hand-over",
  ]],
  ["3: a copy, not a link", { ...good, link: "not a link" }, [
    "hand-over: .claude/skills/hand-over is not a link, not a link to ../../.agents/skills/hand-over",
  ]],
];
for (const [name, skill, findings] of skillCases) {
  test(`skill: ${name}`, () => assert.deepEqual(skillFindings(skill), findings));
}

const agentsMd = (rows, rest = "") =>
  `# AGENTS.md\n\nIntro.\n\n## Skills\n\nEach skill loads at its step.\n\n| Skill | Use |\n|---|---|\n${rows.join("\n")}\n\n## Read next\n\nMore.${rest}\n`;
const row = (name, use = "when you stop") => `| [${name}](.agents/skills/${name}/SKILL.md) | ${use} |`;
const words = (count) => Array(count).fill("w").join(" ");

// [case, AGENTS.md, local skills, findings] (rule 4 and rule 6)
const indexCases = [
  ["each skill once", agentsMd([row("hand-over"), row("public-text")]), ["hand-over", "public-text"], []],
  ["4: a skill not in the index", agentsMd([row("hand-over")]), ["hand-over", "public-text"], [
    "index: public-text is not in the index of AGENTS.md",
  ]],
  ["4: a name twice", agentsMd([row("hand-over"), row("hand-over")]), ["hand-over"], ["index: hand-over is in the index twice"]],
  ["4: a name with no folder", agentsMd([row("hand-over"), row("lead-audit")]), ["hand-over"], [
    "index: lead-audit has no folder in .agents/skills",
  ]],
  ["4: no index", "# AGENTS.md\n\n## Read next\n", ["hand-over"], ["index: hand-over is not in the index of AGENTS.md"]],
  ["4: the last section", "# AGENTS.md\n\n## Skills\n\n" + row("hand-over") + "\n", ["hand-over"], []],
  ["6: 25 words", agentsMd([row("hand-over", words(24))]), ["hand-over"], []],
  ["6: 26 words", agentsMd([row("hand-over", words(25))]), ["hand-over"], ["index: the line of hand-over has more than 25 words"]],
];
for (const [name, text, skills, findings] of indexCases) {
  test(`index: ${name}`, () => assert.deepEqual(indexFindings(indexRows(indexOf(text)), skills), findings));
}

// [case, AGENTS.md, limit, findings] (rule 5: the words outside the index; the fixture outside has 7: "# AGENTS.md Intro. ## Read next More.")
const alwaysOnCases = [
  ["at the limit", agentsMd([row("hand-over", words(20))]), 7, []],
  ["the index does not count", agentsMd([row("hand-over", words(200))]), 7, []],
  ["the limit plus 1 word", agentsMd([row("hand-over")], " w"), 7, ["AGENTS.md: 8 words without the index, the limit is 7"]],
];
for (const [name, text, limit, findings] of alwaysOnCases) {
  test(`always on: ${name}`, () => assert.deepEqual(alwaysOnFindings(text, limit), findings));
}

// [case, markdown, targets] (rule 7: the check looks for each target beside the file)
const linkCases = [
  ["a relative link", "See [ste](../../.agents/skills/public-text/SKILL.md).", ["../../.agents/skills/public-text/SKILL.md"]],
  ["a link to a moved file", "See [ste](ste.md).", ["ste.md"]],
  ["the part after #", "[a](owner-rules.md#machine)", ["owner-rules.md"]],
  ["a web link", "[c](https://claude.ai/artifact/x)", []],
  ["a mail link", "[m](mailto:a@b.c)", []],
  ["a #-only link", "[t](#rules)", []],
  ["a link in a code block", "```\n[x](nowhere.md)\n```", []],
];
for (const [name, markdown, targets] of linkCases) {
  test(`links: ${name}`, () => assert.deepEqual(relativeLinks(markdown), targets));
}

test("local skills: the pinned ones are not local", () =>
  assert.deepEqual(localSkills(["stop-slop", "public-text", "hand-over"], { skills: { "stop-slop": {} } }), ["hand-over", "public-text"]));
