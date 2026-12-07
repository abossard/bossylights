import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../..", import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, "manifest.json"), "utf8"));
const mode = process.argv[2] ?? "--verify";

if (!["--move", "--rewrite", "--verify"].includes(mode)) {
  console.error("usage: node docs/history/process/migrate.mjs [--move|--rewrite|--verify]");
  process.exitCode = 2;
} else {
  const problems = [];
  const textExtensions = new Set([
    ".cjs", ".css", ".html", ".js", ".json", ".jsx", ".md", ".mjs", ".py", ".rs", ".sh", ".toml",
    ".ts", ".tsx", ".txt", ".yml", ".yaml",
  ]);
  const lexicallyExists = (path) => {
    try {
      lstatSync(path);
      return true;
    } catch (error) {
      if (error.code === "ENOENT") return false;
      throw error;
    }
  };
  const redirectPattern = ({ from, boundary = false }) =>
    new RegExp(`${boundary ? "(?<![A-Za-z0-9_/-])" : ""}${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "g");
  const activeTextFiles = () =>
    execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" })
      .split("\0")
      .filter((path) => path && !path.startsWith(`${manifest.archiveRoot}/`) && textExtensions.has(extname(path)));
  const usesArchivedPath = (text, source) => {
    let from = 0;
    for (;;) {
      const index = text.indexOf(source, from);
      if (index < 0) return false;
      const prefix = `${manifest.archiveRoot}/`;
      if (!text.slice(Math.max(0, index - prefix.length), index).endsWith(prefix)) return true;
      from = index + source.length;
    }
  };

  if (mode === "--move") {
    for (const source of manifest.entries) {
      const destination = join(manifest.archiveRoot, source);
      const sourcePath = join(root, source);
      const destinationPath = join(root, destination);
      if (!lexicallyExists(sourcePath)) {
        if (!lexicallyExists(destinationPath)) problems.push(`missing source and archive entry: ${source}`);
        continue;
      }
      if (lexicallyExists(destinationPath)) {
        problems.push(`source and archive entry both exist: ${source}`);
        continue;
      }
      mkdirSync(dirname(destinationPath), { recursive: true });
      execFileSync("git", ["mv", "--", source, destination], { cwd: root, stdio: "inherit" });
    }
  }

  let rewrites = 0;
  if (mode === "--move" || mode === "--rewrite") {
    for (const file of activeTextFiles()) {
      const path = join(root, file);
      const before = readFileSync(path, "utf8");
      let after = before;
      for (const redirect of manifest.redirects) {
        after = after.replace(redirectPattern(redirect), redirect.to);
      }
      if (after === before) continue;
      writeFileSync(path, after);
      rewrites++;
    }
  }

  for (const source of manifest.entries) {
    const destination = join(manifest.archiveRoot, source);
    if (lexicallyExists(join(root, source))) problems.push(`active legacy path remains: ${source}`);
    if (!lexicallyExists(join(root, destination))) problems.push(`archive entry is missing: ${destination}`);
  }

  const skills = join(root, manifest.archiveRoot, ".claude", "skills");
  if (existsSync(skills)) {
    const archive = realpathSync(join(root, manifest.archiveRoot));
    for (const name of readdirSync(skills)) {
      const skill = join(skills, name);
      if (!lstatSync(skill).isSymbolicLink()) continue;
      try {
        const target = realpathSync(skill);
        const fromArchive = relative(archive, target);
        if (fromArchive === ".." || fromArchive.startsWith(`..${sep}`) || isAbsolute(fromArchive)) {
          problems.push(`skill link leaves the archive: ${join(manifest.archiveRoot, ".claude", "skills", name)}`);
        }
      } catch {
        problems.push(`broken skill link: ${join(manifest.archiveRoot, ".claude", "skills", name)}`);
      }
    }
  }

  const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const name of manifest.retiredPackageScripts) {
    if (Object.hasOwn(packageJson.scripts, name)) problems.push(`retired package script remains: ${name}`);
  }
  for (const [name, command] of Object.entries(packageJson.scripts)) {
    const entry = manifest.entries.find((source) => source.includes("/") && command.includes(source));
    if (entry) problems.push(`package script ${name} names an archived path: ${entry}`);
  }

  for (const [file, forbidden] of Object.entries(manifest.forbiddenText)) {
    const path = join(root, file);
    const text = existsSync(path) ? readFileSync(path, "utf8") : "";
    if (!existsSync(path)) problems.push(`file to inspect is missing: ${file}`);
    for (const textToReject of forbidden) {
      if (text.includes(textToReject)) problems.push(`${file} still names legacy text: ${textToReject}`);
    }
  }

  for (const file of activeTextFiles()) {
    const text = readFileSync(join(root, file), "utf8");
    for (const redirect of manifest.redirects) {
      if (redirectPattern(redirect).test(text)) problems.push(`${file} still uses the old path: ${redirect.from}`);
    }
    for (const source of manifest.entries) {
      if (source === "plans" || source === "proof") continue;
      if (usesArchivedPath(text, source)) problems.push(`${file} still names an archived path: ${source}`);
    }
  }

  const summary = mode === "--move" ? "archive migration" : mode === "--rewrite" ? "archive rewrite" : "archive check";
  if (problems.length > 0) {
    console.error(`${summary} failed with ${problems.length} problem(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else {
    console.log(`${summary} passed for ${manifest.entries.length} archived paths and ${rewrites} rewritten files.`);
  }
}
