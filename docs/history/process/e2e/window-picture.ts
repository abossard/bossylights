// A picture of the app window for the proof page (#499): Playwright sees a page in Chromium, never the window of the shell.
// For a display that no person looks at (Xvfb on the Linux runner), with `xdotool` and ImageMagick.
import type { TestInfo } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as later } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

/** The first visible window of the process. No match and a window that vanishes during the search both call for a new search.
 * By the process and not by the title: GTK keeps a second, hidden window with the name of the program. */
async function windowOf(pid: number, signal: AbortSignal): Promise<string> {
  for (;;) {
    const found = await run("xdotool", ["search", "--onlyvisible", "--pid", String(pid)], { signal }).catch((fault: { code?: unknown; stderr?: string }) => {
      const vanished = /^X Error of failed request:\s+BadWindow\b/m.test(fault.stderr ?? "");
      if (fault.code === 1 && (!fault.stderr || vanished)) return { stdout: "" };
      throw fault;
    });
    const window = found.stdout.split("\n").find(Boolean);
    if (window) return window;
    await later(200, undefined, { signal }); // poll
  }
}

/** Attaches a picture of the window of the process `pid` to the test, as a screenshot of its results file.
 * It waits for the window, and for its page: a window with one colour did not draw yet, and the picture is taken again
 * until it has. So a test that ends at once has its picture too.
 * A tool that is not there or fails: the error of the tool. No limit of its own: the caller races it against its deadline
 * and the end of the process, and stops it with `signal`. After that it starts no tool and attaches nothing. */
export async function windowPicture(testInfo: TestInfo, pid: number, signal: AbortSignal) {
  const window = await windowOf(pid, signal);
  // `attach` copies the file into the output folder of the test: a file made there would be in the artifact twice.
  const folder = await mkdtemp(join(tmpdir(), "bossylights-window-"));
  try {
    const file = join(folder, "window.png");
    for (;;) {
      await run("import", ["-window", window, file], { signal });
      const colours = Number((await run("identify", ["-format", "%k", file], { signal })).stdout);
      if (colours > 1) break;
      await later(200, undefined, { signal }); // poll
    }
    signal.throwIfAborted();
    await testInfo.attach("screenshot", { path: file, contentType: "image/png" });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
