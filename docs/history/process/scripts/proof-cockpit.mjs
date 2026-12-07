// Makes the file of the Proof tab of the cockpit (#499 part 2e): `test-results/cockpit/proof-tab.json`.
// The file holds the tab as HTML and each picture as data.
// The script fetches the branches `proof` and `main` of `origin`. It reads `proof.json` and the texts from `proof`.
// It downloads the pictures with `gh`, from the artifact of the run that `proof.json` names.
// `gh` gives the last attempt of that run: the attempt that wrote the page.
// The lead then puts the file beside the cockpit page with one `publish_files` call (`docs/agents/lead.md`).
// Exit code 1: no page on the branch, a download that failed, or a picture or a text that is not there.
// Then the folder `test-results/cockpit` is not there.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { OUTPUT } from "./proof.mjs";
import { file, lostPictures, lostTexts, named, parsed, pictureProblems, places, runOf, tab } from "./proof-tab.mjs";

const FOLDER = join(OUTPUT, "cockpit");
const DOWNLOAD = join(FOLDER, "download");
const BRANCH = "refs/remotes/origin/proof";
const MAIN = "refs/remotes/origin/main";

const run = (command, args) => spawnSync(command, args, { encoding: "utf8", maxBuffer: 64 << 20 });
const said = (result) => (result.error?.message ?? result.stderr).trim() || "no message";
// The content of a file of the branch, or null.
function onBranch(path) {
  const shown = run("git", ["show", `${BRANCH}:${path}`]);
  return shown.status === 0 ? shown.stdout : null;
}

// The lines that stop the script, or what the file needs: { data, texts, pictures, commit }.
function read() {
  const fetched = run("git", ["fetch", "--quiet", "origin", `+refs/heads/proof:${BRANCH}`, `+refs/heads/main:${MAIN}`]);
  if (fetched.status !== 0) return { problems: [`git fetch did not get the branches proof and main of origin: ${said(fetched)}`] };
  const { data, problem } = parsed(onBranch("proof.json"));
  if (problem) return { problems: [problem] };
  const texts = Object.fromEntries(places(data).map((place) => [place, onBranch(place)]));
  const names = named(data);
  const before = [...lostTexts(texts), ...pictureProblems(data, names)];
  if (before.length > 0) return { problems: before };
  if (names.length > 0) {
    const id = runOf(data.pictures.url);
    mkdirSync(DOWNLOAD, { recursive: true });
    const download = run("gh", ["run", "download", id, "-n", data.pictures.artifact, "-D", DOWNLOAD]);
    if (download.status !== 0) return { problems: [`gh did not download the artifact ${data.pictures.artifact} of run ${id}: ${said(download)}`] };
  }
  const gone = lostPictures(
    names,
    names.filter((name) => existsSync(join(DOWNLOAD, name))),
  );
  if (gone.length > 0) return { problems: gone };
  const pictures = Object.fromEntries(names.map((name) => [name, `data:image/png;base64,${readFileSync(join(DOWNLOAD, name)).toString("base64")}`]));
  return { problems: [], data, texts, pictures, commit: run("git", ["rev-parse", BRANCH]).stdout.trim() };
}

rmSync(FOLDER, { recursive: true, force: true });
const { problems, data, texts, pictures, commit } = read();
if (problems.length > 0) {
  rmSync(FOLDER, { recursive: true, force: true });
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
