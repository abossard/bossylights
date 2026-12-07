import assert from "node:assert/strict";
import { test } from "node:test";
import { TUTORIAL, kindOf, opener, plan, table, tabs } from "./up.mjs";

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
  ["rig", null, "none"],
  ["rig", answer(200, "", { "x-bossylights-rig": "1" }), "ours"],
  ["rig", answer(200, ""), "stranger"],
  ["rig", answer(500, "", { "x-bossylights-rig": "1" }), "stranger"],
];
for (const [part, found, kind] of kindCases) {
  test(`${part} answering ${JSON.stringify(found)} is ${kind}`, () => assert.equal(kindOf(part, found), kind));
}

// Rows of docs/history/process/plans/423.md, table A: [row, found, starts, stops the engine on Ctrl+C, refusal]
const planCases = [
  [1, { app: "none", engine: "none", rig: "none" }, ["app", "rig"], true, null],
  [2, { app: "none", engine: "ours", rig: "none" }, ["app", "rig"], false, null],
  [3, { app: "ours", engine: "ours", rig: "none" }, ["rig"], false, null],
  [4, { app: "none", engine: "none", rig: "ours" }, ["app"], true, null],
  [5, { app: "ours", engine: "ours", rig: "ours" }, [], false, null],
  [6, { app: "none", engine: "ours", rig: "ours" }, ["app"], false, null],
  [7, { app: "ours", engine: "none", rig: "none" }, [], false, /dev UI runs without its engine/],
  [8, { app: "ours", engine: "none", rig: "ours" }, [], false, /dev UI runs without its engine/],
  ["S app", { app: "stranger", engine: "none", rig: "none" }, [], false, /port 5174 .*not Bossylights/],
  ["S engine", { app: "none", engine: "stranger", rig: "none" }, [], false, /port 7744 .*not Bossylights/],
  ["S rig", { app: "none", engine: "none", rig: "stranger" }, [], false, /port 7477 .*not Bossylights/],
  ["S before row 7", { app: "ours", engine: "none", rig: "stranger" }, [], false, /port 7477 .*not Bossylights/],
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

// [desks the rig lists, tab names]
const tabCases = [
  [["fable", "gemini"], ["Fable desk", "Gemini desk", "Garage", "APC tutorial"]],
  [["gemini"], ["Gemini desk", "Garage", "APC tutorial"]],
  [[], ["Garage", "APC tutorial"]],
];
for (const [desks, names] of tabCases) {
  test(`tabs for desks ${JSON.stringify(desks)}`, () => {
    const opened = tabs(desks);
    assert.deepEqual(opened.map((tab) => tab.name), names);
    assert.equal(opened.at(-1).url, TUTORIAL);
    for (const tab of opened.slice(0, -1)) assert.match(tab.url, /^http:\/\/127\.0\.0\.1:7477\//);
  });
}

test("a listed desk opens at its own path", () =>
  assert.equal(tabs(["fable"])[0].url, "http://127.0.0.1:7477/desks/fable"));

// [platform, command and arguments]
const openerCases = [
  ["darwin", ["open", ["http://x/"]]],
  ["linux", ["xdg-open", ["http://x/"]]],
  ["win32", ["cmd", ["/c", "start", "", "http://x/"]]],
];
for (const [platform, command] of openerCases) {
  test(`opener on ${platform}`, () => assert.deepEqual(opener(platform, "http://x/"), command));
}

// [found, starts, desks, lines the table must hold]
const tableCases = [
  [
    { app: "none", engine: "none", rig: "none" },
    ["app", "rig"],
    ["fable", "gemini"],
    [/Desktop app .*started/, /Engine .*started by the app .*127\.0\.0\.1:7744/, /Garage .*started .*7477/, /Ctrl\+C stops what up started/],
  ],
  [
    { app: "ours", engine: "ours", rig: "ours" },
    [],
    ["fable", "gemini"],
    [/Desktop app .*already running/, /Engine .*already running/, /Garage .*already running/, /nothing to stop/],
  ],
  [
    { app: "none", engine: "ours", rig: "ours" },
    ["app"],
    ["gemini"],
    [/Engine .*already running, left alone/, /Fable desk .*not found/],
  ],
];
for (const [found, starts, desks, lines] of tableCases) {
  test(`table for ${JSON.stringify(found)}`, () => {
    const text = table(found, starts, desks);
    for (const line of lines) assert.match(text, line);
  });
}
