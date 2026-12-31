// Builds with cargo and answers where the programs are, from cargo's own answer: a fixed
// `target/debug` misses `CARGO_TARGET_DIR` and a release build. Tauri builds the shell for the app.
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";

/** The environment of each release build: `~` stands for the home folder in the program, because the repository is public. (The stable cargo has no `trim-paths`.) */
const RELEASE_ENV = { ...process.env, CARGO_ENCODED_RUSTFLAGS: `--remap-path-prefix=${homedir()}=~` };

/** The program of each binary target in cargo's `--message-format=json` lines: { name: path }. */
export function executables(lines) {
  return Object.fromEntries(
    lines
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line))
      .filter((message) => message.reason === "compiler-artifact" && typeof message.executable === "string")
      .filter((message) => message.target.kind.includes("bin"))
      .map((message) => [message.target.name, message.executable]),
  );
}

/** Runs `cargo build` with `args` and answers the programs it built: { name: path }. */
export function cargoBuild(args) {
  const lines = execFileSync("cargo", ["build", "--message-format=json-render-diagnostics", ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
    env: args.includes("--release") ? RELEASE_ENV : process.env,
  });
  return executables(lines);
}

/** Runs `tauri build` with `args` for the commit `build`, made at the time `built`: the release shell with the built UI in it, which goes into the folder of cargo's release programs. */
export function tauriBuild(args, build, built) {
  execFileSync("tauri", ["build", ...args], { stdio: "inherit", env: { ...RELEASE_ENV, BOSSYLIGHTS_BUILD: build, BOSSYLIGHTS_BUILT: built } });
}
