import { createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Command, GridCell } from "./engine-api";
import { commandError } from "./PlaybackControls";
import { cellName, sameCell } from "./Programmer";
import { Button, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

const COLUMNS = 8;
const ROWS = 8;

/** The cells of the grid, row by row. */
const CELLS: GridCell[][] = Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLUMNS }, (_, column): GridCell => [column + 1, row + 1]));

/** Move, as the MOVE key of MagicQ: off, on with no button selected, or on with the look of the selected button. */
type Move = "off" | "on" | { look: number };

/**
 * Execute: a grid of 8 columns and 8 rows, with the button of each cue stack in its cell. The button is pressed while its cue stack runs.
 * A press stops a cue stack that runs, and starts a cue stack that is stopped. While Move is pressed, a press on a button selects its cell
 * and does not start or stop its cue stack. A press on a free cell then moves the button there, and Move ends.
 */
export function Execute(props: { engine: Engine }) {
  const [reason, setReason] = createSignal("");
  const [move, setMove] = createSignal<Move>("off");
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const buttonOn = (cell: GridCell) => props.engine.picture()?.buttons.find((each) => sameCell(each.cell, cell));
  const stackOn = (cell: GridCell) => {
    const look = buttonOn(cell)?.look;
    return props.engine.picture()?.looks.find((each) => each.look === look);
  };
  const plays = (look: number) => props.engine.picture()?.state.plays.filter((play) => play.look === look) ?? [];
  const play = async (look: number) => {
    const running = plays(look);
    const commands: Command[] = running.length > 0 ? running.map((each) => ({ StopLook: { play: each.play } })) : [{ StartLook: { look, rank: "Manual" } }];
    const replies = await Promise.all(commands.map((command) => props.engine.command(command)));
    setReason(replies.map(commandError).find((why) => why !== undefined) ?? "");
  };
  const pressButton = (look: number) => {
    if (move() === "off") void play(look);
    else setMove({ look });
  };
  const selected = (cell: GridCell): boolean => {
    const moving = move();
    return typeof moving === "object" && buttonOn(cell)?.look === moving.look;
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
      <Button kind="toggle" label="Move" state={move() === "off" ? "off" : "on"} {...offWith(off())} onPress={() => setMove(move() === "off" ? "on" : "off")} />
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </section>
  );
}
