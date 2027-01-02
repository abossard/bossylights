import { createEffect, createMemo, For, on, Show, untrack } from "solid-js";
import { createSongDesk } from "../fabric/song";
import { useFabric } from "../fabric/store";
import type { Piece } from "../fabric/today-song";
import { View } from "../fabric/View";
import { Button, Empty, InPlace, named, Picker, readNumber } from "../kit/index";
import { secondsFault } from "../refusals";
import { levelText } from "../take";
import { StackPicture } from "./StackPicture";
import "./song.css";

const NO_TAKE = "No take";

/** The cues of the open song and what he recorded, as a table: the bar, the name, the Fade in and the length. The choice Take says which recording the song plays. */
export function SongCues() {
  const fabric = useFabric();
  const song = fabric.part(createSongDesk);
  let table: HTMLTableElement | undefined;
  // A row stays while its piece changes, so a field in it stays open.
  const ids = createMemo(() => song.pieces().map(({ id }) => id), [], { equals: (was, now) => was.join() === now.join() });
  const pieceOf = (id: string) => song.pieces().find((piece) => piece.id === id);
  const isPicked = (id: string) => song.picked().some((piece) => piece.id === id);
  createEffect(on(() => song.picked()[0]?.id, (id) => id !== undefined && queueMicrotask(() => table?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }))));
  /** To a quarter. A hit that is shorter than that does not show as 0. */
  const inBars = ({ start, end }: Piece) => {
    const bars = (end - start) / (song.bars()?.every ?? 1000);
    return String(Math.round(bars * 4) / 4 || Math.ceil(bars * 100) / 100);
  };
  const press = (id: string, event: PointerEvent) => { if (event.button === 0 && !(event.target as Element).closest("input, button")) song.pick(id, event); };
  /** A field changes each selected piece when its own is 1 of them. */
  const own = (id: string) => { if (!isPicked(id)) song.pick(id, { shiftKey: false, metaKey: false }); return pieceOf(id)!; };
  /** An empty column takes no more room than its heading, so the names get the room. */
  const isNoFade = createMemo(() => song.pieces().every(({ fade }) => fade === undefined));
  const playing = () => song.takes().find(({ plays }) => plays)?.name ?? NO_TAKE;
  return (
    <View name="Cues of the song" reading={ids().length > 0 ? String(ids().length) : ""} tools={
      <Show when={song.takes().length > 0}>
        <Picker kind="list" label="Take" options={named([NO_TAKE, ...song.takes().map(({ name }) => name)])} picked={playing()} onPick={(name) => void song.ask(song.playTake(song.takes().find((take) => take.name === name)?.take ?? null))} />
      </Show>
    }>
      <Show when={ids().length > 0} fallback={
        <Empty words={!(song.open() && song.stackNow()) && "Right-click a button, then Add as cue"}>
          <Show when={song.open() && song.stackNow()}>{(stack) => <Button label={`Add ${stack().name} at the Playhead`} onPress={() => void song.addCues([stack().id])} />}</Show>
          <Show when={!song.isRecording()}><Button label="Record live" off={song.off.record()} onPress={song.toggleRecord} /></Show>
        </Empty>
      }>
        <table class="f-table w-song-cues" aria-label="Cues of the song" ref={(element) => { table = element; }}>
          <colgroup><col class="w-col-bar" /><col /><col class="w-col-fade" data-empty={isNoFade() ? "" : undefined} /><col class="w-col-length" /></colgroup>
          <thead><tr><th>{song.bars() ? "Bar" : "Time"}</th><th>Name</th><th>Fade in, s</th><th>{song.bars() ? "Length, bars" : "Length, s"}</th></tr></thead>
          <tbody data-times>
            <For each={ids()}>
              {(id) => {
                const piece = createMemo<Piece>((was) => pieceOf(id) ?? was, untrack(() => pieceOf(id)!));
                const isOn = () => piece().start <= song.playhead() && song.playhead() < piece().end;
                return (
                  <tr aria-selected={isPicked(id)} data-own={isPicked(id) ? "" : undefined} tabindex={-1} data-on={isOn() ? "" : undefined} data-live={piece().live ? "" : undefined} onFocus={() => { if (!isPicked(id)) song.pick(id, { shiftKey: false, metaKey: false }); }} onPointerDown={(event) => press(id, event)} onDblClick={() => void song.jump(piece().start)}>
                    <td><InPlace press label={`Bar of ${piece().name}`} value={song.barText(piece().start)} refuse={song.placeFault} onText={(text) => song.setStart(song.readPlace(text)!, own(id))} /></td>
                    <td><Show when={piece().stack}>{(stack) => <StackPicture stack={stack()} />}</Show>{piece().name}<Show when={!piece().stack && levelText(song.fadersIn(piece()))}>{(level) => <b>{level()}</b>}</Show><Show when={piece().cue === undefined}><small>Take</small></Show></td>
                    <td><Show when={piece().fade !== undefined}><InPlace press label={`Fade in of ${piece().name}`} value={String(piece().fade)} refuse={secondsFault} onText={(text) => { own(id); song.setFade(readNumber(text)!); }} /></Show></td>
                    <td><InPlace press label={`Length of ${piece().name}`} value={inBars(piece())} refuse={(text) => song.lengthFault(text, piece())} onText={(text) => song.setLength(readNumber(text)!, own(id))} /></td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </Show>
    </View>
  );
}
