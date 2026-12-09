import assert from "node:assert/strict";
import { test } from "node:test";
import { msFromTimecode, tempoFromTap } from "../src/engine/clock.js";

test("tap tempo ignores a bounce under 200 milliseconds", () => {
  assert.equal(tempoFromTap([0, 750]), 80);
  assert.equal(tempoFromTap([0, 100]), null);
});

test("timecode input resolves to an exact millisecond position", () => {
  assert.equal(msFromTimecode("00:01:02:00", 30), 62_000);
  assert.equal(msFromTimecode("01:02:05:24", 25), 3_725_960);
  assert.equal(msFromTimecode("bad", 30), null);
});

