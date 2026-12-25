// Starts the design checks in a project, with one command in the top folder of its checkout:
//   node PATH/design/start.mjs
// It copies the tool into design/, and writes the first catalog and the first baseline from the enums that the code asks in many places. README.md says what comes next.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { placesIn, TEST_FILE, TEST_FOLDERS } from "./check.mjs";

/** The files of the tool. All others in design/ belong to a project. */
const TOOL = ["README.md", "check.mjs", "facts.mjs", "hook.sh", "look.py"];
/** An enum with fewer places gets no row. */
const MANY = 3;
/** Files that are no part of the product. */
const APART = [...TEST_FOLDERS.map((folder) => `${folder}/**`), TEST_FILE];

/** The row of an enum. Two enums with one name share it, because a shape sees only the name. */
const rowOf = (name, files) => ({
  id: name,
  question: `Which ${name} is it, and what follows?`,
  owner: files.length === 1 ? `${files[0]}#${name}` : Object.fromEntries(files.map((file) => [file.replace(/\.rs$/, ""), `${file}#${name}`])),
  instead: `Ask ${name}: a question is a method beside it, with a full match.`,
  shapes: [{ language: "rust", enum: name }],
});

const settingsOf = (folders, decisions, state) => ({
  roots: folders,
  product: [...folders.map((folder) => `${folder}/*.rs`), ...APART.map((files) => `:!*/${files}`)],
  ignore: APART.map((files) => `**/${files}`),
  decisions,
  facts: { out: "target/design-facts", rust: folders, state },
});

const catalogOf = ({ roots, product, ignore, decisions, facts }) => `// The decisions of this project and their owners. README.md explains each setting.
export default {
  roots: ${JSON.stringify(roots)},
  product: ${JSON.stringify(product)},
  ignore: ${JSON.stringify(ignore)},
  decisions: [
${decisions.map((row) => `    {\n${Object.entries(row).map(([key, value]) => `      ${key}: ${JSON.stringify(value)},\n`).join("")}    },\n`).join("")}  ],
  facts: ${JSON.stringify(facts)},
};
`;

/** Each enum of the folders as { row, places }, the one with the most places first. */
function enumsIn(root, folders) {
  const scan = (decisions) => placesIn(settingsOf(folders, decisions), root);
  const found = scan([{ id: "enum", owner: "-", shapes: [{ language: "rust", any: [{ kind: "enum_item" }] }] }]);
  const named = Object.groupBy(found, ({ text }) => /\benum (\w+)/.exec(text)[1]);
  const rows = Object.entries(named).map(([name, places]) => rowOf(name, [...new Set(places.map(({ file }) => file))]));
  const placesOf = Object.groupBy(scan(rows), ({ id }) => id);
  return rows.map((row) => ({ row, places: placesOf[row.id] ?? [] })).sort((a, b) => b.places.length - a.places.length);
}

function main(root) {
  const there = ["catalog.mjs", "baseline.json", ...TOOL].find((file) => existsSync(join(root, "design", file)));
  if (there) {
    console.error(`design/${there} is there already, and the start writes over no file. Nothing changed.`);
    return 1;
  }
  const files = execFileSync("git", ["ls-files", "-z", "*.rs"], { cwd: root, encoding: "utf8" }).split("\0").filter((file) => file.includes("/"));
  const folders = [...new Set(files.map((file) => file.split("/")[0]))].filter((folder) => !TEST_FOLDERS.includes(folder));
  const enums = folders.length ? enumsIn(root, folders) : [];
  if (enums.length === 0) {
    console.error("git knows no Rust file with an enum in a folder below this one. Start in the top folder of the checkout. Nothing changed.");
    return 1;
  }
  const many = enums.filter(({ places }) => places.length >= MANY);
  mkdirSync(join(root, "design"), { recursive: true });
  for (const file of TOOL) cpSync(join(import.meta.dirname, file), join(root, "design", file));
  writeFileSync(join(root, "design/catalog.mjs"), catalogOf(settingsOf(folders, many.map(({ row }) => row), enums[0].row.id)));
  execFileSync(process.execPath, ["design/check.mjs", "design/catalog.mjs", "--update"], { cwd: root, stdio: "inherit" });

  for (const { row, places } of many) {
    const owners = [row.owner].flatMap((owner) => (typeof owner === "string" ? owner : Object.values(owner))).map((owner) => owner.split("#")[0]);
    console.log(`${row.id} ${owners.join(", ")}: ${places.length} places in ${new Set(places.map(({ file }) => file)).size} files`);
  }
  console.log(`${enums.filter(({ places }) => places.length > 0 && places.length < MANY).length} enums with 1 to ${MANY - 1} places have no row.`);
  console.log("Next: read design/README.md, and make each row of design/catalog.mjs true.");
  return 0;
}

process.exit(main(process.cwd()));
