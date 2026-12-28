import { createSignal, For, Index } from "solid-js";
import type { Engine } from "./engine";
import { blinkOf } from "./Execute";
import { LEVEL_TEXT } from "./Phases";
import { playOf, stopStack } from "./PlaybackControls";
import { commandError } from "./refusals";
import { Button, List, ListRow, Row, View } from "./kit/index";

/** The deck of a show and its level in percent, in the words of Decks: each one that the show has. */
export const deckText = (deck: number | null, level: number | null): string[] => [...(deck === null ? [] : [`Deck ${deck}`]), ...(level === null ? [] : [`Show ${level} %`])];

/**
 * Running, as the Playback status window of MagicQ (A 47): one row for each cue stack that runs, from each page of Execute.
 * A press on Stop stops that cue stack with its Fade out, as a press on its button. The row goes from the list at once (A 40).
 * The mark before the name has the colour of the cue stack, or paper when it has no colour (A 242). While the cue stack waits for its beat or its bar, the edge of the mark blinks as the edge of its button, and the row says "Waits".
 * A press on Release all stops each cue stack at once and releases each value in the programmer (Q29). Blackout stays as it is.
 * Release all is a tool of the view: it never moves, so a second press at the place of a Stop does not hit it.
 * After these come the cue stacks of the shows of the songs that sound now (SONG-SHOW, DECK-SHOWS): each with its level, its deck and the level that the crossfader gives its show, its control and its load, and with no Stop, because the Playhead starts and ends them.
 */
export function Running(props: { engine: Engine }) {
  const [reason, setReason] = createSignal("");
  /** The cue stacks that run. `For` keeps the row of each cue stack that stays, so a new picture keeps its Stop button. */
  const cues = () => props.engine.picture()?.state.plays.map((play) => play.stack) ?? [];
  const nameOf = (stack: number) => props.engine.picture()?.cues.find((each) => each.stack === stack)?.name ?? "";
  const blink = (stack: number) => blinkOf(playOf(props.engine, stack), props.engine.picture()?.state.clock.beat ?? 0);
  const colourOf = (stack: number) => props.engine.picture()?.colours.find((each) => each.stack === stack)?.colour;
  const releaseAll = async () => setReason(commandError(await props.engine.command("ReleaseAll")) ?? "");
  return (
    <View name="Running" refused={reason()} tools={<Row kind="end"><Button filled label="Release all" onPress={() => void releaseAll()} /></Row>}>
      <List label="Running" empty="No cue stack runs.">
        <For each={cues()}>
          {(stack) => (
            <ListRow name={nameOf(stack)} mark={{ own: colourOf(stack), blink: blink(stack) }} readings={blink(stack) === undefined ? [] : ["Waits"]}
              actions={<Button label="Stop" onPress={() => void stopStack(props.engine, stack).then(setReason)} />} />
          )}
        </For>
        <Index each={props.engine.picture()?.song_stacks ?? []}>
          {(stack) => (
            <ListRow name={nameOf(stack().stack)} mark={{ own: colourOf(stack().stack) }}
              readings={[LEVEL_TEXT[stack().level], ...deckText(stack().deck ?? null, stack().show_level ?? null), `Control ${stack().control} %`, `Load ${stack().load} ${stack().load === 1 ? "value" : "values"}`]} />
          )}
        </Index>
      </List>
    </View>
  );
}
