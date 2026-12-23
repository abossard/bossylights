// The trace of a session (`npm run trace`) in a test: it runs as a client of the engine and writes its file in a folder of its own.
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, watch } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEmitted } from "./settled";

/** Starts the trace of the engine at `engine`. */
export function openTrace(engine: string) {
  const folder = mkdtempSync(join(tmpdir(), "trace-"));
  // One watch of the trace folder for each wait of the test: it starts before the trace, so each line that the trace writes is a change of it.
  // A new watch for each wait can miss a line that comes before its stream starts (`changesIn` of `settled.ts`).
  const changes = new EventEmitter();
  const watching = watch(folder, { recursive: true }, () => changes.emit("change"));
  const trace = spawn(process.execPath, ["scripts/trace-run.mjs", "--engine", engine], {
    env: { ...process.env, BOSSYLIGHTS_DATA_DIR: folder },
    stdio: "ignore",
  });
  const ended = new Promise<number | null>((done) => trace.on("exit", done));
  const file = () => {
    if (!existsSync(join(folder, "traces"))) return undefined;
    const files = readdirSync(join(folder, "traces"), { withFileTypes: true }).filter((f) => f.isFile());
    return files.length === 1 ? join(folder, "traces", files[0].name) : undefined;
  };
  const lines = () => {
    const written = file();
    return written ? readFileSync(written, "utf8").split("\n").filter(Boolean) : [];
  };
  // Each order check looks for its line after the line of the step before it.
  const index = (pattern: RegExp, after = -1) => lines().findIndex((line, at) => at > after && pattern.test(line));
  return {
    /** The event "change": the trace wrote into its folder. */
    changes,
    lines,
    /** Waits for the first line after the line `after` that matches `pattern`, and gives its number from 0. */
    written: async (pattern: RegExp, after = -1) => {
      await afterEmitted(changes, "change", () => index(pattern, after), String(pattern)).toBeGreaterThan(after);
      return index(pattern, after);
    },
    /** Does `act` while the trace stands still: it reads no message before the end of `act`. */
    late: async (act: () => Promise<void>) => {
      trace.kill("SIGSTOP");
      try {
        await act();
      } finally {
        trace.kill("SIGCONT");
      }
    },
    /** Stops the trace, and gives its exit code. */
    stop: async () => {
      watching.close();
      trace.kill("SIGINT");
      return ended;
    },
  };
}
