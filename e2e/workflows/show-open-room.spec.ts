import { readFileSync } from "node:fs";
import { expect, test } from "../engine";

// SHOW-OPEN-ROOM (FR8 atomic show open, DP11 show file on DP4.4 queue budget): the desk opens a show file whole or not at all when the queue has no room.
// The queue of commands is not reachable from the UI: the room that is left depends on the commands that wait. So the engine tests fill the queue until the desk refuses the open.
// They are `a_show_open_is_atomic_if_admission_runs_out_of_room` and `a_show_opens_whole_or_not_at_all` in `crates/engine-server/tests/show.rs`. The gate runs them with the check of their text.
// The tests of the show file that the UI opens again, and the check of its DMX values, are in `masters.spec.ts`, `exec-grid.spec.ts` and `priority.spec.ts`.

test("the Why test has no time limit", { tag: ["@SHOW-OPEN-ROOM"] }, async () => {
  // The Why test has no time limit.
  expect.soft(readFileSync("e2e/workflows/why-view.spec.ts", "utf8"), "the Why test has no time limit").toContain("test.setTimeout(0);");
});
