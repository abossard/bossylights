// Fails when any Rust or npm dependency has a licence that is not compatible with Apache-2.0, or when a font or an FX script ships without its notice.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { allowed, fontFaults, ledFxFaults, npmLicence } from "./licences.mjs";

const lockfiles = ["package-lock.json"];

const crates = JSON.parse(
  execFileSync("cargo", ["metadata", "-q", "--format-version", "1", "--locked"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }),
).packages.map((p) => ({ name: `crate ${p.name} ${p.version}`, licence: p.license ?? "" }));

const npm = lockfiles.flatMap((file) =>
  Object.entries(JSON.parse(readFileSync(file, "utf8")).packages)
    .filter(([path]) => path !== "")
    .map(([path, p]) => ({ name: `npm ${path} ${p.version}`, licence: npmLicence(path.split("node_modules/").at(-1), p) })),
);

// The fonts the UI ships: each needs its licence file beside it.
const FONTS = "ui/src/kit/fonts";
const fontFiles = Object.fromEntries(readdirSync(FONTS).map((name) => [name, name.endsWith(".txt") ? readFileSync(`${FONTS}/${name}`, "utf8") : null]));
const fonts = Object.keys(fontFiles).filter((name) => fontFiles[name] === null && name !== "README.md");
const fontsRefused = fontFaults(fontFiles);

// The FX scripts the app ships: each with parts from LedFx starts with its notice.
const FX_SCRIPTS = "fx-scripts";
const fxScripts = Object.fromEntries(readdirSync(FX_SCRIPTS).filter((name) => name.endsWith(".js")).map((name) => [name, readFileSync(`${FX_SCRIPTS}/${name}`, "utf8")]));
const fxScriptsRefused = ledFxFaults(fxScripts);

const refused = [...crates, ...npm].filter((d) => !allowed(d.licence));
for (const d of refused) console.error(`refused: ${d.name}: "${d.licence || "no licence"}"`);
for (const font of fontsRefused) console.error(`refused: font ${FONTS}/${font}: no allowed licence in ${font.replace(/\.[^.]+$/, ".licence.txt")}`);
for (const script of fxScriptsRefused) console.error(`refused: FX script ${FX_SCRIPTS}/${script}: the LedFx notice is not at its start`);
const count = refused.length + fontsRefused.length + fxScriptsRefused.length;
console.log(`${crates.length} crates, ${npm.length} npm packages, ${fonts.length} fonts, ${Object.keys(fxScripts).length} FX scripts, ${count} refused`);
process.exit(count ? 1 : 0);
