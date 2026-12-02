// Fails when any Rust or npm dependency has a licence that is not compatible with Apache-2.0.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { allowed, fontFaults } from "./licences.mjs";

const lockfiles = ["package-lock.json", "mockups/package-lock.json"];

const crates = JSON.parse(
  execFileSync("cargo", ["metadata", "-q", "--format-version", "1", "--locked"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }),
).packages.map((p) => ({ name: `crate ${p.name} ${p.version}`, licence: p.license ?? "" }));

const npm = lockfiles.flatMap((file) =>
  Object.entries(JSON.parse(readFileSync(file, "utf8")).packages)
    .filter(([path]) => path !== "")
    .map(([path, p]) => ({ name: `npm ${path} ${p.version}`, licence: p.license ?? "" })),
);

// The fonts the UI ships: each needs its licence file beside it.
const FONTS = "ui/src/kit/fonts";
const fontFiles = Object.fromEntries(readdirSync(FONTS).map((name) => [name, name.endsWith(".txt") ? readFileSync(`${FONTS}/${name}`, "utf8") : null]));
const fonts = Object.keys(fontFiles).filter((name) => fontFiles[name] === null && name !== "README.md");
const fontsRefused = fontFaults(fontFiles);

const refused = [...crates, ...npm].filter((d) => !allowed(d.licence));
for (const d of refused) console.error(`refused: ${d.name}: "${d.licence || "no licence"}"`);
for (const font of fontsRefused) console.error(`refused: font ${FONTS}/${font}: no allowed licence in ${font.replace(/\.[^.]+$/, ".licence.txt")}`);
console.log(`${crates.length} crates, ${npm.length} npm packages, ${fonts.length} fonts, ${refused.length + fontsRefused.length} refused`);
process.exit(refused.length + fontsRefused.length ? 1 : 0);
