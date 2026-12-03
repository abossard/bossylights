// Makes the file of the Proof tab of the cockpit (#499 part 2e): `test-results/cockpit/proof-tab.json`, with the
// tab as HTML and each picture as data. It fetches the branches `proof` and `main` of `origin`, reads `proof.json`
// and the texts from the branch `proof`, and
// downloads the pictures from the artifact of the run that `proof.json` names (`gh`: the last attempt of that run,
// which is the attempt that wrote the page). The folder is made new each time. The lead then puts the file
// beside the cockpit page with one `publish_files` call (`docs/agents/lead.md`).
// Exit code 1: no page on the branch, a download that failed, or a picture or a text that the page names and that
// is not there. Then the folder holds no file.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { OUTPUT } from "./proof.mjs";
import { file, missing, named, runOf, tab } from "./proof-tab.mjs";

const FOLDER = join(OUTPUT, "cockpit");
const DOWNLOAD = join(FOLDER, "download");
const BRANCH = "refs/remotes/origin/proof";
const MAIN = "refs/remotes/origin/main";

const run = (command, args) => spawnSync(command, args, { encoding: "utf8", maxBuffer: 64 << 20 });
const said = (result) => (result.error?.message ?? result.stderr).trim();
// The content of a file of the branch, or null.
function onBranch(path) {
  const shown = run("git", ["show", `${BRANCH}:${path}`]);
  return shown.status === 0 ? shown.stdout : null;
}

// The problems that stop the script, or the data for the file: { data, texts, pictures }.
function read() {
  const fetched = run("git", ["fetch", "--quiet", "origin", `+refs/heads/proof:${BRANCH}`, `+refs/heads/main:${MAIN}`]);
  if (fetched.status !== 0) return { problems: [`git fetch did not get the branches proof and main of origin: ${said(fetched)}`] };
  const text = onBranch("proof.json");
  if (text === null) return { problems: ["the branch proof has no proof.json"] };
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { problems: [`proof.json of the branch proof is no JSON: ${error.message}`] };
  }
  const places = [...new Set(data.rows.flatMap((row) => row.evidence ?? []))];
  const texts = Object.fromEntries(places.map((place) => [place, onBranch(place)]));
  const lost = places.filter((place) => texts[place] === null).map((place) => `proof.json names the text ${place}, and the branch proof does not hold it`);
  if (lost.length > 0) return { problems: lost };
  const names = named(data);
  if (names.length > 0) {
    const id = runOf(data.pictures?.url ?? "");
    if (!id) return { problems: [`proof.json names pictures and no run that made them: "${data.pictures?.url ?? ""}"`] };
    mkdirSync(DOWNLOAD, { recursive: true });
    const download = run("gh", ["run", "download", id, "-n", data.pictures.artifact, "-D", DOWNLOAD]);
    if (download.status !== 0) return { problems: [`gh did not download the artifact ${data.pictures.artifact} of run ${id}: ${said(download)}`] };
  }
  const gone = missing(
    names,
    names.filter((name) => existsSync(join(DOWNLOAD, name))),
  );
  if (gone.length > 0) return { problems: gone.map((name) => `proof.json names the picture ${name}, and the artifact does not hold it`) };
  const pictures = Object.fromEntries(names.map((name) => [name, `data:image/png;base64,${readFileSync(join(DOWNLOAD, name)).toString("base64")}`]));
  return { problems: [], data, texts, pictures, commit: run("git", ["rev-parse", BRANCH]).stdout.trim() };
}

rmSync(FOLDER, { recursive: true, force: true });
const { problems, data, texts, pictures, commit } = read();
if (problems.length > 0) {
  for (const problem of problems) console.error(`proof:cockpit: ${problem}`);
  process.exitCode = 1;
} else {
  const made = join(FOLDER, "proof-tab.json");
  const content = file(tab(data, texts, commit), pictures);
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(made, content);
  const main = run("git", ["rev-parse", MAIN]).stdout.trim();
  console.log(`The proof table of ${data.of} at ${data.sha.slice(0, 8)} (${data.result}), from ${data.url}`);
  if (main && main !== data.sha) console.log(`The page is of ${data.sha.slice(0, 8)}, main is at ${main.slice(0, 8)}: the run of main did not push its page yet.`);
  console.log(`${data.rows.length} rows, ${data.rules.length} rules, ${Object.keys(pictures).length} pictures, ${Object.keys(texts).length} texts, ${Math.ceil(content.length / 1024)} KB`);
  console.log(`The file for publish_files, as proof-tab.json: ${resolve(made)}`);
}
