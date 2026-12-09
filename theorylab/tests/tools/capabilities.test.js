import assert from "node:assert/strict";
import { test } from "node:test";
import { CAPABILITIES } from "../../src/data/capabilities.js";

test("the issue and product inventory has one row for every capability", () => {
  assert.equal(CAPABILITIES.length, 85);
  assert.equal(new Set(CAPABILITIES.map((row) => row.id)).size, 85);
  assert.deepEqual(
    CAPABILITIES.reduce(
      (counts, row) => ({
        ...counts,
        [row.verification]: (counts[row.verification] ?? 0) + 1,
      }),
      {},
    ),
    { E: 49, R: 23, H: 13 },
  );
});

test("every capability names its lab check, boundary and source links", () => {
  for (const row of CAPABILITIES) {
    assert.ok(row.summary.length > 0, row.id);
    assert.ok(row.labTest.length > 0, row.id);
    assert.ok(row.limitation.length > 0, row.id);
    assert.ok(row.sourceLinks.length > 0, row.id);
    for (const source of row.sourceLinks) {
      assert.match(
        source.url,
        /^https:\/\/github\.com\/abossard\/bossylights\//,
      );
    }
  }
});
