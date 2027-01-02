// All songs of the set, each with its phases and what the rules of Auto-DJ select there.
import { For, Show } from "solid-js";
import { createSongDesk } from "../fabric/song";
import { useFabric } from "../fabric/store";
import { createAutoDj } from "../fabric/today-auto-dj";
import { View } from "../fabric/View";
import { along, Button } from "../kit/index";
import { barAt } from "../song-time";
import { spanStyle, wholeOf } from "./AutoSong";
import "./auto-dj.css";

export function AutoSongs() {
  const desk = useFabric();
  const auto = desk.part(createAutoDj);
  const song = desk.part(createSongDesk);
  const share = () => auto.auto()?.empty ?? 0;
  /** Shows the first bar in which nothing plays, and the place for a rule that fills it. */
  const toEmpty = () => {
    for (const row of song.list()) {
      const plan = auto.plans().get(row.hash);
      const bars = plan?.empty[0];
      if (plan && bars) return void auto.look(plan, bars.start).then(() => auto.pickPlace(wholeOf(plan, auto.partAt(plan, bars.start))));
    }
  };
  /** A press on the strip shows the song at that place. A press on the name shows it at its start. */
  const press = (event: MouseEvent & { currentTarget: HTMLElement }, hash: string) => {
    const plan = auto.plans().get(hash);
    if (!plan) return;
    const strip = event.currentTarget.querySelector(".a-strip")!.getBoundingClientRect();
    void auto.look(plan, event.detail > 0 && event.clientY >= strip.top - 2 ? Math.max(0, Math.min(0.999, (event.clientX - strip.left) / strip.width)) * plan.bars : 0);
  };
  return (
    <View name="All songs" reading={share() || song.list().length === 0 ? "" : "Empty bars: 0"} tools={<>
      <Show when={share()}><Button label={`Empty bars: ${share()} %`} onPress={toEmpty} /></Show>
    </>}>
      <div class="a-set">
        <For each={song.list().map(({ hash }) => hash)} fallback={<p class="a-none">No songs</p>}>{(hash) => {
          const row = () => song.list().find((each) => each.hash === hash);
          const plan = () => auto.plans().get(hash);
          return (
            <Show when={row()}>{(x) => (
              <button type="button" class="a-track" aria-pressed={song.open()?.hash === hash} data-run={auto.playing() && song.isPlaying(x()) ? "" : undefined} title={x().title} onClick={(event) => press(event, hash)}>
                <span class="a-title"><b>{x().title}</b><small>{x().bpm === undefined ? "" : Math.round(x().bpm!)}</small></span>
                <Show when={plan()}>{(of) => (
                  <span class="a-strip">
                    <For each={of().parts}>{(part) => <i class="a-bit" data-phase={part.is ?? undefined} style={spanStyle(part.from, part.to, of().bars)} />}</For>
                    <For each={of().pieces.filter(({ rule }) => rule !== null)}>{(piece) => <i class="a-run" data-sel={piece.rule !== null && piece.rule === auto.selected() ? "" : undefined} style={{ ...spanStyle(piece.start_bar, piece.end_bar, of().bars), "--ink-of": song.colourOf(piece.stack ?? undefined) ?? "" }} />}</For>
                    <For each={of().empty}>{({ start, end }) => <i class="a-run" data-hole="" style={spanStyle(start, end, of().bars)} />}</For>
                    <For each={of().own}>{({ start, end }) => <i class="a-run" data-own="" title="Own cues" style={spanStyle(barAt(of(), start), Math.min(of().bars, barAt(of(), end)), of().bars)} />}</For>
                    <Show when={song.open()?.hash === hash}><span class="k-way"><i class="a-head" style={along(Math.min(of().bars, auto.bar()) / of().bars)} /></span></Show>
                  </span>
                )}</Show>
              </button>
            )}</Show>
          );
        }}</For>
      </div>
    </View>
  );
}
