import assert from "node:assert/strict";
import { test } from "node:test";
import { kindOf, plan, table } from "./up.mjs";

const answer = (status, body, headers = {}) => ({ status, body, headers });

// [part, what answered on its port, kind]
const kindCases = [
  ["app", null, "none"],
  ["app", answer(200, "<!doctype html><title>Bossylights</title>"), "ours"],
  ["app", answer(200, "<title>Other app</title>"), "stranger"],
  ["app", answer(404, "<title>Bossylights</title>"), "stranger"],
  ["engine", null, "none"],
  ["engine", answer(200, "13"), "ours"],
  ["engine", answer(200, "12\n"), "ours"],
  ["engine", answer(200, "hello"), "stranger"],
  ["engine", answer(500, "13"), "stranger"],
];
for (const [part, found, kind] of kindCases) {
  test(`${part} answering ${JSON.stringify(found)} is ${kind}`, () => assert.equal(kindOf(part, found), kind));
}

// Rows of docs/history/process/plans/423.md, table A: [row, found, starts, stops the engine on Ctrl+C, refusal]
const planCases = [
  [4, { app: "none", engine: "none" }, ["app"], true, null],
  [5, { app: "ours", engine: "ours" }, [], false, null],
  [6, { app: "none", engine: "ours" }, ["app"], false, null],
  [8, { app: "ours", engine: "none" }, [], false, /dev UI runs without its engine/],
  ["S app", { app: "stranger", engine: "none" }, [], false, /port 5174 .*not Bossylights/],
  ["S engine", { app: "none", engine: "stranger" }, [], false, /port 7744 .*not Bossylights/],
];
for (const [row, found, starts, stopsEngine, refusal] of planCases) {
  test(`plan row ${row}`, () => {
    const planned = plan(found);
    if (refusal) {
      assert.match(planned.refusal, refusal);
      assert.deepEqual(planned.starts, []);
    } else {
      assert.equal(planned.refusal, null);
      assert.deepEqual(planned.starts, starts);
      assert.equal(planned.stopsEngine, stopsEngine);
    }
  });
}

// [found, starts, lines the table must hold]
const tableCases = [
  [
    { app: "none", engine: "none" },
    ["app"],
    [/Desktop app .*started/, /Engine .*started by the app .*127\.0\.0\.1:7744/, /Ctrl\+C stops what up started/],
  ],
  [
    { app: "ours", engine: "ours" },
    [],
    [/Desktop app .*already running/, /Engine .*already running/, /nothing to stop/],
  ],
  [{ app: "none", engine: "ours" }, ["app"], [/Engine .*already running, left alone/]],
];
for (const [found, starts, lines] of tableCases) {
  test(`table for ${JSON.stringify(found)}`, () => {
    const text = table(found, starts);
    for (const line of lines) assert.match(text, line);
  });
}
