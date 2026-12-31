// The actions of the layout Auto-DJ: a row for each, in the order of the line.
import type { ActionRow } from "../fabric/tables";
import type { Fabric } from "../fabric/store";
import { createSongDesk } from "../fabric/song";
import { createAutoDj } from "../fabric/today-auto-dj";

const autoOf = (desk: Fabric) => desk.part(createAutoDj);
const songOf = (desk: Fabric) => desk.part(createSongDesk);
const line = "autodj";
const NONE = "Select a rule";
const NOT_YET = "Add a cue stack first";
/** The number of the selected rule, from 1. A rule that is not in the show yet has none. */
const placeOf = (desk: Fabric) => { const auto = autoOf(desk); const rule = auto.rule(); return rule && !auto.isDraft(rule.id) ? auto.numberOf(rule.id) : undefined; };
const why = (desk: Fabric) => (!autoOf(desk).rule() ? NONE : placeOf(desk) === undefined ? NOT_YET : undefined);
const onRule = (does: (desk: Fabric, id: number) => void) => (desk: Fabric) => { const rule = autoOf(desk).rule(); if (rule) does(desk, rule.id); };

/** What the actions work on. */
export const whatAuto = (desk: Fabric) => { const auto = autoOf(desk); const rule = auto.rule(); return rule ? `Rule ${auto.numberOf(rule.id)}` : "Auto-DJ"; };

export const AUTO_ACTIONS: readonly ActionRow[] = [
  { line, name: "Play", key: "Space", on: "own", called: (desk) => (autoOf(desk).playing() ? "Pause" : "Play"), off: (desk) => (autoOf(desk).playing() || songOf(desk).open() ? undefined : "No song yet"), does: (desk) => autoOf(desk).play() },
  { line, name: "Turn Auto-DJ on", key: "A", on: "own", wide: 1.2, called: (desk) => (autoOf(desk).on() ? "Turn Auto-DJ off" : "Turn Auto-DJ on"), off: () => undefined, does: (desk) => void autoOf(desk).setOn(!autoOf(desk).on()) },
  { line, name: "Next song", key: "N", on: "own", wide: 1.3, sub: (desk) => (songOf(desk).list().length > 0 ? autoOf(desk).songBeside(1)?.title : undefined), off: (desk) => (songOf(desk).list().length > 0 ? undefined : "No song yet"), does: (desk) => { const row = autoOf(desk).songBeside(1); if (row) void autoOf(desk).go(row, 0); } },
  { line, name: "Move up", key: "⌥↑", on: "own", off: (desk) => why(desk) ?? (placeOf(desk) === 1 ? "It is the first rule" : undefined), does: onRule((desk, id) => autoOf(desk).move(id, autoOf(desk).numberOf(id) - 2)) },
  { line, name: "Move down", key: "⌥↓", on: "own", off: (desk) => why(desk) ?? (placeOf(desk) === autoOf(desk).rules().length ? "It is the last rule" : undefined), does: onRule((desk, id) => autoOf(desk).move(id, autoOf(desk).numberOf(id))) },
  { line, name: "Turn rule off", key: "O", on: "own", wide: 1.2, called: (desk) => (autoOf(desk).rule()?.off ? "Turn rule on" : "Turn rule off"), off: why, does: onRule((desk, id) => autoOf(desk).toggle(id)) },
  { line, name: "Copy rule", key: "D", on: "own", off: why, does: onRule((desk, id) => void autoOf(desk).copy(id)) },
  { line, name: "Remove", key: "⌫", on: "own", last: true, sub: () => "rule", off: (desk) => (autoOf(desk).rule() ? undefined : NONE), does: onRule((desk, id) => autoOf(desk).remove(id)) },
];
