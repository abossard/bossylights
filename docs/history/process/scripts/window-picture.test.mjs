import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { windowPicture } from "../e2e/window-picture.ts";

for (const [name, stderr, attach] of [
  ["a window that vanishes during search", "X Error of failed request:  BadWindow (invalid Window parameter)", true],
  ["a display that cannot open", "Error: Can't open display: (null)", false],
]) {
  test(`a window picture after ${name}`, async () => {
    const folder = await mkdtemp(join(tmpdir(), "bossylights-picture-tools-"));
    const path = process.env.PATH;
    const tool = (name, body) => writeFile(join(folder, name), `#!/bin/sh\n${body}\n`, { mode: 0o700 });
    try {
      await tool("xdotool", `
        if [ -e "$0.searched" ]; then printf '21\\n'; exit 0; fi
        : > "$0.searched"
        printf '10\\n'
        printf '%s\\n' ${JSON.stringify(stderr)} >&2
        exit 1`);
      await tool("import", `test "$1/$2" = "-window/21" && printf 'the picture' > "$3"`);
      await tool("identify", `printf '2\\n'`);
      process.env.PATH = `${folder}${delimiter}${path ?? ""}`;
      const pictures = [];
      const testInfo = {
        attach: async (name, { path, contentType }) => pictures.push([name, contentType, await readFile(path, "utf8")]),
      };
      const take = windowPicture(testInfo, 123, AbortSignal.timeout(10_000));
      if (attach) {
        await take;
        assert.deepEqual(pictures, [["screenshot", "image/png", "the picture"]]);
      } else {
        await assert.rejects(take, (error) => error.code === 1 && error.stderr.includes(stderr));
        assert.deepEqual(pictures, []);
      }
    } finally {
      if (path === undefined) delete process.env.PATH;
      else process.env.PATH = path;
      await rm(folder, { recursive: true, force: true });
    }
  });
}
