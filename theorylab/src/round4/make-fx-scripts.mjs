// Makes fx-scripts.js from the FX scripts of the desk in fx-scripts/: 1 function for each file, with its text as it is, so no script needs eval. The page loads it as a chunk of its own.
// Run after a change in fx-scripts/: node theorylab/src/round4/make-fx-scripts.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const FROM = new URL("../../../fx-scripts/", import.meta.url), TO = new URL("fx-scripts.js", import.meta.url), HELPER = "hsvutil.js", id = (file) => file.slice(0, -3);
const files = readdirSync(FROM).filter((f) => f.endsWith(".js")).sort(), texts = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, FROM), "utf8")]));
// The notices at the head of the files. A build removes the comments, so the page gets them as a text too.
const heads = new Map(); for (const f of files) { const head = texts[f].slice(0, texts[f].indexOf("*/")).split("\n").map((l) => l.replace(/^\/\/ ?/, "").trim()).filter((l) => l && l !== "/*" && l !== "Q Light Controller Plus" && !l.endsWith(".js")).join("\n"); heads.set(head, [...(heads.get(head) ?? []), f]); }
const notices = [...heads].map(([head, of]) => `${of.join(", ")}\n${head}`).join("\n\n");
const wrapped = (f, needs, gives) => `(${needs}) => {\n${texts[f]}\nreturn ${gives};\n}`;
writeFileSync(TO, `// Made by make-fx-scripts.mjs from fx-scripts/. Do not change it here. Each function holds 1 file as it is, with its notices.
export const NOTICES = ${JSON.stringify(notices)};
/** The helper that the scripts share. */
export const HELPER = ${wrapped(HELPER, "Math", "HSVUtil")};
/** Each call gives a script with a state of its own. */
export const SCRIPTS = {
${files.filter((f) => f !== HELPER).map((f) => `${JSON.stringify(id(f))}: ${wrapped(f, "HSVUtil, Math, Date", "testAlgo")},`).join("\n")}
};
`);
console.log(files.length - 1, "scripts,", readFileSync(TO).length, "bytes");
