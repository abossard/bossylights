import assert from "node:assert/strict";
import { test } from "node:test";
import {
  gatherRoute,
  normalizeRoute,
  routeLength,
} from "../src/outputs/route.js";

test("route spans are joined in order without universe padding", () => {
  const values = {};
  const starts = [0, 512, 1_024, 1_536];
  starts.forEach((start, row) => {
    for (let offset = 0; offset < 320; offset += 1) {
      values[start + offset] = offset === 0 ? 17 + row : (row + offset) & 0xff;
    }
  });

  const route = starts.map((start) => ({ start, length: 320 }));
  const stream = gatherRoute(values, route);

  assert.equal(routeLength(route), 1_280);
  assert.equal(stream.length, 1_280);
  assert.deepEqual(
    Array.from(stream, (value, index) =>
      index === 0 || index === 320 || index === 640 || index === 960
        ? value
        : 0,
    ).filter(Boolean),
    [17, 18, 19, 20],
  );
  assert.equal(stream[319], 319 & 0xff);
  assert.equal(stream[320], 18);
  assert.equal(stream[640], 19);
});

test("a route also accepts one span and universe/address notation", () => {
  assert.deepEqual(
    normalizeRoute({ start: 512, length: 3 }),
    [{ start: 512, length: 3 }],
  );
  assert.deepEqual(
    normalizeRoute({ spans: [{ universe: 2, address: 1, count: 3 }] }),
    [{ start: 512, length: 3 }],
  );
  assert.deepEqual(
    Array.from(gatherRoute([10, 20, 30], { start: 1, length: 2 })),
    [20, 30],
  );
});

test("missing route channels are zero and bounds are refused", () => {
  assert.deepEqual(
    Array.from(gatherRoute({ 1: 9 }, [{ start: 0, length: 3 }])),
    [0, 9, 0],
  );
  assert.throws(
    () => normalizeRoute({ start: 0, length: 65_537 }),
    /65,536/,
  );
  assert.throws(
    () =>
      normalizeRoute(
        Array.from({ length: 1_025 }, () => ({ start: 0, length: 1 })),
      ),
    /1,024/,
  );
});
