import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, fontFaults } from "./licences.mjs";

const cases = [
  ["MIT", true],
  ["Apache-2.0 OR MIT", true],
  ["MIT/Apache-2.0", true],
  ["(MIT OR Apache-2.0) AND Unicode-3.0", true],
  ["Apache-2.0 WITH LLVM-exception", true],
  ["OFL-1.1", true],
  ["MIT OR GPL-3.0-only", true],
  ["GPL-3.0-only", true],
  ["GPL-3.0-or-later", true],
  ["AGPL-3.0-or-later", false],
  ["LGPL-2.1", false],
  ["MIT AND GPL-2.0", false],
  ["Apache-2.0 WITH Classpath-exception-2.0", false],
  ["", false],
];

for (const [expression, expected] of cases) {
  test(`"${expression}" is ${expected ? "allowed" : "refused"}`, () => {
    assert.equal(allowed(expression), expected);
  });
}

const OFL = "This Font Software is licensed under the SIL Open Font License, Version 1.1.";

// [what, the files of a font folder: name and text (null for a font), the fonts refused]
const folders = [
  ["a font with its OFL beside it", { "A.ttf": null, "A.licence.txt": OFL }, []],
  ["a font with no licence file", { "A.ttf": null }, ["A.ttf"]],
  ["a font with the licence of another font", { "A.ttf": null, "B.licence.txt": OFL }, ["A.ttf"]],
  ["a font with a licence that is not allowed", { "A.ttf": null, "A.licence.txt": "GNU General Public License, version 3" }, ["A.ttf"]],
  ["two fonts, one licence each", { "A.ttf": null, "A.licence.txt": OFL, "B.otf": null, "B.licence.txt": OFL }, []],
  ["a licence file alone", { "A.licence.txt": OFL }, []],
];

for (const [what, files, refused] of folders) {
  test(`fonts: ${what}`, () => {
    assert.deepEqual(fontFaults(files), refused);
  });
}
