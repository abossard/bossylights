import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// Git's NUL-separated paths. The expected owners come from the workspace manifests.
const cases = [
  ["docs and JS", ["docs/testing.md", "ui/src/controls.test.mjs"], []],
  ["integration tests", ["crates/rig/tests/rig.rs", "crates/rig/tests/second.rs"], ["rig"]],
  ["unit tests in a source file", ["crates/engine-core/src/mix.rs"], ["engine-core"]],
  ["test module and non-Rust test data", ["crates/engine/src/front/tests.rs", "crates/audio-in/tests/data/click-93_75.wav"], ["engine", "audio-in"]],
  ["fixture shared across crates", ["crates/fixture-library/tests/definitions/Generic-Generic-RGB.qxf"],
    ["fixture-library", "rig", "engine", "engine-server", "show-file"]],
  ["fixture outside the package directories", ["research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"],
    ["fixture-library", "rig", "engine-server", "show-file"]],
  ["both paths of a moved test", ["crates/rig/tests/kind.rs", "crates/engine/tests/kind.rs"], ["rig", "engine"]],
  ["package outside crates", ["shell/src/main.rs"], ["shell"]],
  ["explicitly excluded spike", ["spikes/dmx-timing/src/main.rs"], []],
  ["spike and workspace change", ["spikes/surface-scale/engine/src/main.rs", "crates/effects/src/lib.rs"], ["effects"]],
  ["standalone Archify extractor", [".agents/skills/archify/modules/code-analysis/extract/rust/src/main.rs"], []],
  ["extractor and workspace change", [".agents/skills/archify/modules/code-analysis/extract/rust/src/main.rs", "crates/effects/src/lib.rs"], ["effects"]],
  ["unowned Rust", ["crates/invalid/src/lib.rs"], null],
];
for (const [name, files, owners] of cases) {
  test(`PR mutation packages: ${name}`, () => {
    const temp = mkdtempSync(join(tmpdir(), "mutants-files-"));
    try {
      const paths = join(temp, "paths");
      writeFileSync(paths, files.join("\0") + "\0");
      const result = spawnSync(process.execPath, ["scripts/mutants-pr.mjs", "packages", paths], { encoding: "utf8" });
      if (owners === null) {
        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.includes(`no workspace package owns ${files[0]}`), result.stderr);
      } else {
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(result.stdout.trim().split("\n").filter(Boolean).sort(), [...owners].sort());
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
}

// The workflow invokes each matrix job separately. A name without a changed input
// cannot run a different package and supply its evidence.
test("a job cannot claim another package's mutation evidence", () => {
  const temp = mkdtempSync(join(tmpdir(), "mutants-wrong-package-"));
  try {
    const paths = join(temp, "files");
    writeFileSync(paths, "crates/wire/src/health.rs\0");
    const result = spawnSync(process.execPath, ["scripts/mutants-pr.mjs", "check", paths, "rig"], { encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no changed inputs for required package rig/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
