import { createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Command, GridCell, PriorityLevel } from "./engine-api";
import { commandError } from "./PlaybackControls";
import { cellName, sameCell } from "./Programmer";
import { Button, named, offWith, Picker } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

const COLUMNS = 8;
const ROWS = 8;

/** The cells of the grid, row by row. */
const CELLS: GridCell[][] = Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLUMNS }, (_, column): GridCell => [column + 1, row + 1]));

const LEVELS: PriorityLevel[] = ["Low", "Normal", "High"];

/**
 * Move, as the MOVE key of MagicQ, and Cue stack options, as SET in MagicQ (A 27): off, on with no button selected,
 * or on with the look of the selected button. Only one of Move, Cue stack options and Remove is on at a time.
 */
type Mode = "off" | "on" | { look: number };

/**
 * Execute: a grid of 8 columns and 8 rows, with the button of each cue stack in its cell. The button is pressed while its cue stack runs.
 * A press stops a cue stack that runs, and starts a cue stack that is stopped. While Move is pressed, a press on a button selects its cell
 * and does not start or stop its cue stack. A press on a free cell then moves the button there, and Move ends.
 * While Cue stack options is pressed, a press on a button opens the options of its cue stack and does not start or stop it.
 * While Remove is pressed, a press on a button removes its cue stack, and Remove ends (A 31). A cue stack that runs stops at once first.
 */
export function Execute(props: { engine: Engine }) {
  const [reason, setReason] = createSignal("");
  const [move, setMove] = createSignal<Mode>("off");
  const [options, setOptions] = createSignal<Mode>("off");
  const [removing, setRemoving] = createSignal(false);
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const buttonOn = (cell: GridCell) => props.engine.picture()?.buttons.find((each) => sameCell(each.cell, cell));
  const stackOn = (cell: GridCell) => {
    const look = buttonOn(cell)?.look;
    return props.engine.picture()?.looks.find((each) => each.look === look);
  };
  const plays = (look: number) => props.engine.picture()?.state.plays.filter((play) => play.look === look) ?? [];
  const play = async (look: number) => {
    const running = plays(look);
    const commands: Command[] = running.length > 0 ? running.map((each) => ({ StopLook: { play: each.play } })) : [{ StartLook: { look } }];
    const replies = await Promise.all(commands.map((command) => props.engine.command(command)));
    setReason(replies.map(commandError).find((why) => why !== undefined) ?? "");
  };
  /** Releases each play of the cue stack `look`, so that its channels go to the value below at once, then removes the cue stack. */
  const remove = async (look: number) => {
    setRemoving(false);
    const released = await Promise.all(plays(look).map((each) => props.engine.command({ ReleaseHold: { play: each.play } })));
    const replies = [...released, await props.engine.command({ RemoveLook: { look } })];
    setReason(replies.map(commandError).find((why) => why !== undefined) ?? "");
  };
  const pressButton = (look: number) => {
    if (removing()) void remove(look);
    else if (move() !== "off") setMove({ look });
    else if (options() !== "off") setOptions({ look });
    else void play(look);
  };
  const selected = (cell: GridCell): boolean => {
    const chosen = move() === "off" ? options() : move();
    return typeof chosen === "object" && buttonOn(cell)?.look === chosen.look;
  };
  const toggleMove = () => {
    setOptions("off");
    setRemoving(false);
    setMove(move() === "off" ? "on" : "off");
  };
  const toggleOptions = () => {
    setMove("off");
    setRemoving(false);
    setOptions(options() === "off" ? "on" : "off");
  };
  const toggleRemove = () => {
    setMove("off");
    setOptions("off");
    setRemoving(!removing());
  };
  /** The cue stack whose options are open, with its priority level. */
  const opened = () => {
    const open = options();
    if (typeof open !== "object") return undefined;
    const picture = props.engine.picture();
    const stack = picture?.looks.find((each) => each.look === open.look);
    const level = picture?.priorities.find((each) => each.look === open.look);
    return stack && level ? { look: stack.look, name: stack.name, priority: level.priority } : undefined;
  };
  const setPriority = async (look: number, name: string) => {
    const priority = LEVELS.find((level) => level === name);
    if (priority === undefined) return;
    const reply = await props.engine.command({ SetPriorityLevel: { look, priority } });
    setReason(commandError(reply) ?? "");
  };
  /** A press on a free cell moves the selected button there. A press on a cell with a button is the press of the button. */
  const pressCell = async (cell: GridCell) => {
    const moving = move();
    if (typeof moving !== "object" || buttonOn(cell) !== undefined) return;
    const reply = await props.engine.command({ MoveButton: { look: moving.look, cell } });
    setMove("off");
    setReason(commandError(reply) ?? "");
  };
  return (
    <section aria-label="Execute" class="execute">
      <div class="execute-grid" role="grid" style={{ "--columns": COLUMNS }}>
        <For each={CELLS}>
          {(row) => (
            <div class="execute-row" role="row">
              <For each={row}>
                {(cell) => (
                  <div class="execute-cell" role="gridcell" aria-label={cellName(cell)} aria-selected={selected(cell)} onClick={() => void pressCell(cell)}>
                    <Show when={stackOn(cell)}>
                      {(stack) => (
                        <Button kind="toggle" label={stack().name} state={plays(stack().look).length > 0 ? "on" : "off"} {...offWith(off())} onPress={() => pressButton(stack().look)} />
                      )}
                    </Show>
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
      <Button kind="toggle" label="Move" state={move() === "off" ? "off" : "on"} {...offWith(off())} onPress={toggleMove} />
      <Button kind="toggle" label="Cue stack options" state={options() === "off" ? "off" : "on"} {...offWith(off())} onPress={toggleOptions} />
      <Button kind="toggle" label="Remove" state={removing() ? "on" : "off"} {...offWith(off())} onPress={toggleRemove} />
      <Show when={opened()}>
        {(stack) => (
          <section aria-label={`Options of ${stack().name}`}>
            <Picker kind="segments" label="Priority level" options={named(LEVELS)} picked={stack().priority} {...offWith(off())} onPick={(name) => void setPriority(stack().look, name)} />
          </section>
        )}
      </Show>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </section>
  );
}
