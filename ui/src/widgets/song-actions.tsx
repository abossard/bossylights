// The actions of the layout Song: a row for each, in the order of the line.
import { createMemo, For, Show } from "solid-js";
import { createSongDesk } from "../fabric/song";
import { useFabric, type Fabric } from "../fabric/store";
import type { ActionRow, FieldRow } from "../fabric/tables";
import { LABELS, type Label } from "../fabric/today-song";
import { Field, readNumber } from "../kit/index";
import { rangeFault } from "../kit/number";

const songOf = (desk: Fabric) => desk.part(createSongDesk);
const line = "song";
const always = () => undefined;

/** The level of the selected point, else the length of the selected cues, else the name of the selected phase. */
function LengthOrPhase() {
  const song = songOf(useFabric());
  const inBars = () => { const [piece] = song.picked(); const bars = song.bars(); return piece && bars ? String(Math.round(((piece.end - piece.start) / bars.every) * 4) / 4) : undefined; };
  const now = createMemo(() => song.pickedPhase()?.label);
  const level = () => { const point = song.pickedPoint(); return point && String(Math.round((point.level * 100) / 255)); };
  return (
    <Show when={level()} fallback={<Show when={inBars()} fallback={
      <label class="w-song-field">
        <span>Phase</span>
        <select aria-label="Name of the phase" title={song.off.label()} disabled={song.off.label() !== undefined} onChange={(event) => { const { value } = event.currentTarget; event.currentTarget.blur(); song.nameOfBar(value as Label); }}>
          <Show when={!now()}><option value="" selected>none</option></Show>
          <For each={LABELS}>{(label) => <option value={label} selected={now() === label}>{label}</option>}</For>
        </select>
      </label>
    }>
      {(bars) => (
        <div class="w-song-field">
          <span>Bars</span>
          <Field kind="text" saves="enter or leave" label="Length of the selected cue in bars" value={bars()} refuse={(text) => song.lengthFault(text, song.picked()[0]!)} onText={(text) => song.setLength(readNumber(text)!, song.picked()[0]!)} />
        </div>
      )}
    </Show>}>
      {(percent) => (
        <div class="w-song-field">
          <span>Level %</span>
          <Field kind="text" saves="enter or leave" label="Level of the selected point in %" value={percent()} refuse={(text) => rangeFault(text, { least: 0, most: 100 })} onText={(text) => song.setLevel(readNumber(text)!)} />
        </div>
      )}
    </Show>
  );
}

/** What the arrows move, in words. */
const moves = (desk: Fabric) => { const song = songOf(desk); return `${song.pickedPoint() ? "Point" : song.picked().length > 0 ? "Cue" : song.pickedPhase()?.name ?? "Playhead"} · ⇧ beat`; };
const nextName = (desk: Fabric) => {
  const song = songOf(desk);
  const cue = song.picked()[0];
  const here = cue && song.phases().find(({ start, end }) => start <= cue.start + 2 && cue.start + 2 < end);
  return here && song.phases().find(({ label, start }) => label === here.label && start > here.start)?.name;
};

/** While PERFORM is on, the deck plays the song, and the desk has nothing to pause. */
const pauses = (desk: Fabric) => songOf(desk).runs() && !songOf(desk).perform();

export const SONG_ACTIONS: readonly (ActionRow | FieldRow)[] = [
  { line, name: "Play", key: "Space", on: "own", wide: 0.9, called: (desk) => (pauses(desk) ? "Pause" : "Play"), isOn: pauses, off: (desk) => songOf(desk).off.play(), does: (desk) => void songOf(desk).play() },
  { line, name: "To the start", key: "Home", on: "own", wide: 1.15, off: (desk) => songOf(desk).off.move(), does: (desk) => void songOf(desk).jump(0) },
  { line, name: "Play 1 bar before", key: "P", on: "own", wide: 1.45, off: (desk) => songOf(desk).off.move(), does: (desk) => void songOf(desk).playBefore() },
  { line, name: "1 bar earlier", key: "←", on: "own", wide: 1.45, sub: moves, off: (desk) => songOf(desk).off.bar(), does: (desk) => songOf(desk).step(-1) },
  { line, name: "1 bar later", key: "→", on: "own", wide: 1.45, sub: moves, off: (desk) => songOf(desk).off.bar(), does: (desk) => songOf(desk).step(1) },
  { line, name: "1 beat earlier", key: "⇧←", on: "own", keyOnly: true, off: (desk) => songOf(desk).off.bar(), does: (desk) => songOf(desk).step(-1, true) },
  { line, name: "1 beat later", key: "⇧→", on: "own", keyOnly: true, off: (desk) => songOf(desk).off.bar(), does: (desk) => songOf(desk).step(1, true) },
  {
    line, name: "Add as cue", key: "A", on: "own", wide: 1.4, beside: true, off: (desk) => songOf(desk).off.add(),
    called: (desk) => { const row = songOf(desk).pickedRow(); return row ? `Add to ${row}` : "Add as cue"; }, sub: (desk) => songOf(desk).stackNow()?.name,
    does: (desk) => { const song = songOf(desk); const [row, stack] = [song.pickedRow(), song.stackNow()]; if (stack) void (row ? song.addToRow(row, [stack.id]) : song.addCues([stack.id])); },
  },
  { line, name: "Copy to next phase", key: "D", on: "own", wide: 1.4, called: (desk) => `Copy to ${nextName(desk) ?? "next phase"}`, off: (desk) => songOf(desk).off.copy(), does: (desk) => songOf(desk).copyNext() },
  { line, field: LengthOrPhase },
  { line, name: "Split phase", key: "S", on: "own", wide: 1.15, off: (desk) => songOf(desk).off.split(), does: (desk) => void songOf(desk).split() },
  { line, name: "Add to the phase", key: "⏎", on: "own", keyOnly: true, off: (desk) => { const song = songOf(desk); return song.pickedRow() ? song.off.add() : song.picked().length > 0 ? song.off.move() : "Select a phase or a cue"; }, does: (desk) => { const song = songOf(desk); const [row, stack, piece] = [song.pickedRow(), song.stackNow(), song.picked()[0]]; if (row && stack) void song.addToRow(row, [stack.id]); else if (piece) void song.jump(piece.start); } },
  { line, name: "Clear selection", key: "Esc", on: "own", keyOnly: true, off: (desk) => (songOf(desk).selected() ? undefined : "Nothing is selected"), does: (desk) => songOf(desk).setSelected(undefined) },
  { line, name: "Record live", key: "R", on: "own", keyOnly: true, off: (desk) => songOf(desk).off.record(), does: (desk) => songOf(desk).toggleRecord() },
  { line, name: "Whole song", key: "F", on: "own", keyOnly: true, off: always, does: (desk) => songOf(desk).toggleWhole() },
  { line, name: "Zoom in", key: "+", on: "own", keyOnly: true, off: always, does: (desk) => songOf(desk).zoom(1 / 1.6) },
  { line, name: "Zoom in", key: "=", on: "own", keyOnly: true, off: always, does: (desk) => songOf(desk).zoom(1 / 1.6) },
  { line, name: "Zoom out", key: "-", on: "own", keyOnly: true, off: always, does: (desk) => songOf(desk).zoom(1.6) },
  { line, name: "Remove", key: "⌫", on: "own", last: true, sub: (desk) => (songOf(desk).pickedPoint() ? "point" : songOf(desk).picked().length > 0 ? "cue" : songOf(desk).pickedPhase() ? "phase" : undefined), off: (desk) => songOf(desk).off.remove(), does: (desk) => void songOf(desk).remove() },
];
