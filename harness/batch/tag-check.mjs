// The last check of a push, in one second: each done item has a test with its tag, or its proof line. Run it before each push.
import { readdirSync, readFileSync } from "node:fs";
import { covers, isTestItem, isRework } from "../run.mjs";
import { items, problem } from "../plan.mjs";
const root = process.cwd(), list = items(root), config = JSON.parse(readFileSync("harness/config.json", "utf8"));
const tests = readdirSync("e2e/workflows").filter((f) => f.endsWith(".ts")).map((f) => readFileSync(`e2e/workflows/${f}`, "utf8"));
const bad = list.filter((it) => it.done && config.needsTest.includes(it.section) && !list.some((x) => x.parent === it.id) && !isTestItem(it) && !isRework(it) && !/Proof: `/.test(it.text) && !tests.some((text) => covers(text, it.id)));
console.log(bad.length ? `no tag: ${bad.map((it) => it.id).join(", ")}` : `ok, ${list.filter((it) => it.done).length} done items`);
const folders = problem(root); if (folders) console.log(folders); // the push also refuses this, but only after the full test run
process.exit(bad.length || folders ? 1 : 0);
