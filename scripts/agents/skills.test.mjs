import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  alwaysOnFindings,
  brokenLinks,
  claudeOnlyFindings,
  folderHash,
  indexFindings,
  indexRows,
  licenceFindings,
  localSkills,
  lockFindings,
  relativeLinks,
  skillFindings,
} from "./skills.mjs";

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
  ["2: the words later in the line", { ...good, text: skillMd("hand-over", "Hand-over. Use when you stop.") }, [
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
const row = (name, use = "when you stop", target = `.agents/skills/${name}/SKILL.md`) => `| [${name}](${target}) | ${use} |`;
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
  ["4: a link to another skill", agentsMd([row("hand-over", "when you stop", ".agents/skills/public-text/SKILL.md")]), ["hand-over"], [
    "index: the line of hand-over links to .agents/skills/public-text/SKILL.md, not to .agents/skills/hand-over/SKILL.md",
  ]],
  ["4: a ### heading inside the section", agentsMd(["### More", row("hand-over")]), ["hand-over"], []],
  ["4: the last section", "# AGENTS.md\n\n## Skills\n\n" + row("hand-over") + "\n", ["hand-over"], []],
  ["6: 25 words", agentsMd([row("hand-over", words(24))]), ["hand-over"], []],
  ["6: 26 words", agentsMd([row("hand-over", words(25))]), ["hand-over"], ["index: the line of hand-over has more than 25 words"]],
  ["IX1: a row for a pinned skill", agentsMd([row("hand-over"), row("correct")]), ["hand-over"], [
    "index: correct is pinned in skills-lock.json: a pinned skill has no row",
  ], ["correct"]],
];
for (const [name, text, skills, findings, pinned] of indexCases) {
  test(`index: ${name}`, () => assert.deepEqual(indexFindings(indexRows(text), skills, pinned), findings));
}

// [case, AGENTS.md, limit, findings] (rule 5: the words outside the index table. Outside the table, the fixture
// has 15: "# AGENTS.md Intro. ## Skills Each skill loads at its step. ## Read next More.")
const alwaysOnCases = [
  ["at the limit", agentsMd([row("hand-over", words(20))]), 15, []],
  ["the index table does not count", agentsMd([row("hand-over", words(200))]), 15, []],
  ["the limit plus 1 word", agentsMd([row("hand-over")], " w"), 15, ["AGENTS.md: 16 words without the index table, the limit is 15"]],
  ["text in the Skills section counts", agentsMd(["w", row("hand-over")]), 15, ["AGENTS.md: 16 words without the index table, the limit is 15"]],
  ["a table line with no skill link counts", agentsMd(["| w |", row("hand-over")]), 15, [
    "AGENTS.md: 18 words without the index table, the limit is 15",
  ]],
  ["a $ pattern in the section is plain text", agentsMd(["$'", row("hand-over")]), 15, [
    "AGENTS.md: 16 words without the index table, the limit is 15",
  ]],
  ["the limit: 580", agentsMd([row("hand-over")], ` ${words(565)}`), undefined, []],
  ["the limit plus 1 word: 581", agentsMd([row("hand-over")], ` ${words(566)}`), undefined, [
    "AGENTS.md: 581 words without the index table, the limit is 580",
  ]],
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
  ["a link in a ~~~ block", "~~~\n[x](nowhere.md)\n~~~", []],
  ["a link in inline code", "`[x](nowhere.md)` and [y](y.md)", ["y.md"]],
  ["a link with a title", '[a](x.md "title")', ["x.md"]],
  ["a link in <>", "[a](<x.md>)", ["x.md"]],
  ["a reference link", "[a]: ../x.md\n[b]: https://x.y", ["../x.md"]],
  ["an <a href>", '<a href="x.md">x</a>', ["x.md"]],
];
for (const [name, markdown, targets] of linkCases) {
  test(`links: ${name}`, () => assert.deepEqual(relativeLinks(markdown), targets));
}

const there = (...paths) => (path) => paths.includes(path);
// [case, files, files that exist, findings] (rule 7: a link is read from the folder of its file)
const brokenCases = [
  ["a link finds its file", [{ path: "docs/agents/owner-rules.md", text: "[p](../../.agents/skills/public-text/SKILL.md)" }],
    there(".agents/skills/public-text/SKILL.md"), []],
  ["a link to a moved file", [{ path: "docs/agents/owner-rules.md", text: "[s](ste.md)" }], there(), [
    "docs/agents/owner-rules.md: the link ste.md finds no file",
  ]],
  ["read from the folder of the file, not the root", [{ path: "docs/agents/lead.md", text: "[o](orchestration.md)" }],
    there("orchestration.md"), ["docs/agents/lead.md: the link orchestration.md finds no file"]],
  ["two files", [{ path: "AGENTS.md", text: "[g](GLOSSARY.md)" }, { path: "docs/agents/lead.md", text: "[x](x.md)" }],
    there("GLOSSARY.md"), ["docs/agents/lead.md: the link x.md finds no file"]],
];
for (const [name, files, exists, findings] of brokenCases) {
  test(`broken links: ${name}`, () => assert.deepEqual(brokenLinks(files, exists), findings));
}

// [case, names in .claude/skills, names in .agents/skills, findings]
const claudeOnlyCases = [
  ["each has its folder", ["hand-over", "stop-slop"], ["hand-over", "stop-slop"], []],
  ["a skill only in .claude/skills, or a dangling link", ["hand-over", "lost"], ["hand-over"], [
    ".claude/skills/lost has no folder in .agents/skills",
  ]],
];
for (const [name, claude, agents, findings] of claudeOnlyCases) {
  test(`claude only: ${name}`, () => assert.deepEqual(claudeOnlyFindings(claude, agents), findings));
}

test("local skills: the pinned ones are not local", () =>
  assert.deepEqual(localSkills(["stop-slop", "public-text", "hand-over"], { skills: { "stop-slop": {} } }), ["hand-over", "public-text"]));

// [case, files, hash] (plans/499.md, slice 5, rows H). H1 to H3: the test vectors of the README of skills@1.9.0.
// H5, H6: printf | shasum -a 256 by hand. H8: the computedHash that skills@1.9.0 wrote for the folder at the pin.
const file = (path, text) => ({ path, bytes: Buffer.from(text, "latin1") });
const pinned = (path) => file(path, readFileSync(`.agents/skills/principle-prove-it-works/${path}`, "latin1"));
const hashCases = [
  ["H1: no file", [], "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["H2: one file", [file("SKILL.md", "# hi\n")], "93c36952d8843b33e68ae970ebabcc03e1687c9bb0dd1ecaf357060318952f55"],
  ["H3: two files in the other order", [file("docs/b.md", "b\n"), file("SKILL.md", "a\n")],
    "b22c4d22aa319d2924312fa18fcbfedc88fa89c74dbd8f298c683e1caf7b7f24"],
  ["H4: CRLF in a text file", [file("docs/b.md", "b\r\n"), file("SKILL.md", "a\r\n")],
    "b22c4d22aa319d2924312fa18fcbfedc88fa89c74dbd8f298c683e1caf7b7f24"],
  ["H5: CRLF in a binary file stays", [file("b.bin", "a\0\r\n")], "77d789263011b9ad139f5e9dbc58f4f900d1326802e0a2ee41096e6eea73eb36"],
  ["H6: sort by bytes", [file("a.md", "a\n"), file("Z.md", "z\n")], "d2671421a757a55625b890d029676d8e0c9d9dbcad2307874a85981116382a18"],
  ["H7: the files that the tool does not copy", [
    file("SKILL.md", "# hi\n"), file("metadata.json", "{}"), file("docs/metadata.json", "{}"), file(".git/x", "x"),
    file("__pycache__/x", "x"), file("docs/__pypackages__/x", "x"),
  ], "93c36952d8843b33e68ae970ebabcc03e1687c9bb0dd1ecaf357060318952f55"],
  ["H8: principle-prove-it-works at the pin", [pinned("SKILL.md"), pinned("agents/openai.yaml")],
    "a97ab580d7ecaf091ad3fd6373abafcd1a5179b1366b830fa75a6cf349c65a2b"],
];
for (const [name, files, hash] of hashCases) {
  test(`folderHash: ${name}`, () => assert.equal(folderHash(files), hash));
}

const PIN = "c5c8417aea6bac28da9b9166f85d143f61d2b2ca";
const HASH = "7962b6c21f6f3207ac9bbae36ee2ddb6f7eb9ec4ba842c3906b44eba726f5502";
const pstack = { source: "michael-denyer/pstack-claude", ref: PIN, commit: PIN, computedHash: HASH };
const bossycode = { source: "abossard/bossycode", commit: "c8a26647ce15ea79279700ad0295f5d6455e8290", computedHash: HASH };
const linked = (name) => `../../.agents/skills/${name}`;
const on = (name, hash = HASH, link = linked(name)) => ({ [name]: { hash, link } });
const edited = "correct: the files differ from skills-lock.json. Never edit a pinned skill: git restore .agents/skills/correct";
// [case, lock entries, folders, findings] (plans/499.md, slice 5, rows L)
const lockCases = [
  ["L1, L4: as the tool wrote it", { correct: pstack }, on("correct"), []],
  ["L2: an edited file", { correct: pstack }, on("correct", "0".repeat(64)), [edited]],
  ["L3: no folder", { correct: pstack }, on("correct", null), ["correct: no folder in .agents/skills"]],
  ["L5: ref is not commit", { correct: { ...pstack, ref: "main" } }, on("correct"), [`correct: ref main is not commit ${PIN}`]],
  ["L6: a short ref", { correct: { ...pstack, ref: "c5c8417", commit: "c5c8417" } }, on("correct"), [
    "correct: ref c5c8417 is not a full sha of 40 characters",
  ]],
  ["L7: bossycode with no ref", { "stop-slop": bossycode }, on("stop-slop"), []],
  ["L8: another source with no ref", { correct: { ...pstack, ref: undefined } }, on("correct"), [
    "correct: michael-denyer/pstack-claude has no ref: add it with @<full sha>",
  ]],
  ["L6: a ref of 41 characters", { correct: { ...pstack, ref: `${PIN}0`, commit: `${PIN}0` } }, on("correct"), [
    `correct: ref ${PIN}0 is not a full sha of 40 characters`,
  ]],
  ["L6: a ref in capital letters", { correct: { ...pstack, ref: PIN.toUpperCase(), commit: PIN.toUpperCase() } }, on("correct"), [
    `correct: ref ${PIN.toUpperCase()} is not a full sha of 40 characters`,
  ]],
  ["L9: findings of each name, in the order of the names", {
    "principle-build-the-lever": { ...pstack, ref: undefined }, correct: pstack, "stop-slop": bossycode,
    "principle-prove-it-works": { ...pstack, ref: "main" }, "principle-encode-lessons-in-structure": { ...pstack, ref: "c5c8417", commit: "c5c8417" },
  }, {
    ...on("principle-build-the-lever"), ...on("correct", null), ...on("stop-slop", "0".repeat(64)),
    ...on("principle-prove-it-works"), ...on("principle-encode-lessons-in-structure"),
  }, [
    "correct: no folder in .agents/skills",
    "principle-build-the-lever: michael-denyer/pstack-claude has no ref: add it with @<full sha>",
    "principle-encode-lessons-in-structure: ref c5c8417 is not a full sha of 40 characters",
    `principle-prove-it-works: ref main is not commit ${PIN}`,
    "stop-slop: the files differ from skills-lock.json. Never edit a pinned skill: git restore .agents/skills/stop-slop",
  ]],
  ["L10: files, then pin, for one name", { correct: { ...pstack, ref: "main" } }, on("correct", "0".repeat(64)), [
    edited, `correct: ref main is not commit ${PIN}`,
  ]],
  ["L11: no link", { correct: pstack }, on("correct", HASH, null), [
    "correct: .claude/skills/correct is missing, not a link to ../../.agents/skills/correct",
  ]],
  ["L11: a link to another place", { correct: pstack }, on("correct", HASH, "../../skills/correct"), [
    "correct: .claude/skills/correct is ../../skills/correct, not a link to ../../.agents/skills/correct",
  ]],
  ["L11: a copy, not a link", { correct: pstack }, on("correct", HASH, "not a link"), [
    "correct: .claude/skills/correct is not a link, not a link to ../../.agents/skills/correct",
  ]],
  ["L10, L11: files, link, pin", { correct: { ...pstack, ref: "main" } }, on("correct", "0".repeat(64), null), [
    edited,
    "correct: .claude/skills/correct is missing, not a link to ../../.agents/skills/correct",
    `correct: ref main is not commit ${PIN}`,
  ]],
];
for (const [name, skills, folders, findings] of lockCases) {
  test(`lockFindings: ${name}`, () => assert.deepEqual(lockFindings({ skills }, folders), findings));
}

// The sums: shasum -a 256 of LICENSE of each source (bossycode at c8a26647, pstack at the pin), by hand on 3 Dec.
const BOSSYCODE_SUM = "f4304729f823e98b810c22c592b69d3cc1f9a2277cac994df10c774beacc34e4";
const PSTACK_SUM = "5b1faca8cef6b7433b49c812c5e9e04bb1eb73b67171d67729983e0b46b9bb78";
const ICM_SUM = "e13cd56a64956720629206c84499871594585bb3e17b6ef01ccca570cf38ce1d";
const sums = (bossy, pst, icm) => ({
  ".agents/LICENSE-bossycode": bossy,
  ".agents/LICENSE-pstack": pst,
  ".agents/LICENSE-icm-architect": icm,
});
// [case, lock entries, sums, findings] (plans/499.md, slice 5, rows LC)
const licenceCases = [
  ["LC1: each source with its licence", { "stop-slop": bossycode, correct: pstack }, sums(BOSSYCODE_SUM, PSTACK_SUM), []],
  ["LC2: a changed licence, two entries of one source give one line", { correct: pstack, "principle-prove-it-works": pstack },
    sums(BOSSYCODE_SUM, BOSSYCODE_SUM), [
    "michael-denyer/pstack-claude: .agents/LICENSE-pstack is not the licence of the source",
  ]],
  ["LC3: no licence file", { correct: pstack }, sums(BOSSYCODE_SUM, null), ["michael-denyer/pstack-claude: no .agents/LICENSE-pstack"]],
  ["LC4: a source with no licence in LICENCES", { other: { ...pstack, source: "someone/skills" } }, sums(BOSSYCODE_SUM, PSTACK_SUM), [
    "someone/skills: no licence file in LICENCES",
  ]],
  ["LC5: a source of LICENCES that the lock does not hold", { "stop-slop": bossycode }, sums(BOSSYCODE_SUM, null), []],
  ["LC6: the ICM source has its MIT licence", {
    "icm-architect": { ...pstack, source: "RinDig/icm-architect" },
  }, sums(null, null, ICM_SUM), []],
];
for (const [name, skills, found, findings] of licenceCases) {
  test(`licenceFindings: ${name}`, () => assert.deepEqual(licenceFindings({ skills }, found), findings));
}
