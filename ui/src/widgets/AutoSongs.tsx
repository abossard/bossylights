// All songs of the set, each with its phases and what the rules of Auto-DJ select there.
import { For, Show } from "solid-js";
import { createSongDesk } from "../fabric/song";
import { useFabric } from "../fabric/store";
import { createAutoDj } from "../fabric/today-auto-dj";
import { View } from "../fabric/View";
import { Button } from "../kit/index";
import { spanStyle, wholeOf } from "./AutoSong";
import "./auto-dj.css";

export function AutoSongs() {
  const desk = useFabric();
  const auto = desk.part(createAutoDj);
  const song = desk.part(createSongDesk);
  const share = () => auto.auto()?.empty ?? 0;
  const toHole = () => {
    for (const row of song.list()) {
      const plan = auto.plans().get(row.hash);
      const hole = plan?.note === "OwnShow" ? undefined : plan?.pieces.find((piece) => piece.rule === null);
      if (plan && hole) return void auto.look(plan, hole.start_bar).then(() => auto.pickPlace(wholeOf(plan, hole.phase)));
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
    <View name="All songs" reading={share() || song.list().length === 0 ? "" : auto.rules().length ? "A rule plays in each bar" : "No rules"} tools={<Show when={share()}><Button label={`No rule in ${share()} % of the bars`} title="Go to the first part with no rule" onPress={toHole} /></Show>}>
      <div class="a-set">
        <For each={song.list().map(({ hash }) => hash)} fallback={<p class="a-none">No song yet</p>}>{(hash) => {
          const row = () => song.list().find((each) => each.hash === hash);
          const plan = () => auto.plans().get(hash);
          const isOwn = () => plan()?.note === "OwnShow";
          return (
            <Show when={row()}>{(x) => (
              <button type="button" class="a-track" aria-pressed={song.open()?.hash === hash} data-run={auto.playing() && song.isPlaying(x()) ? "" : undefined} title={`${x().title}: click to see it on the timeline`} onClick={(event) => press(event, hash)}>
                <span class="a-title"><b>{x().title}</b><small>{isOwn() ? "own cues" : x().bpm === undefined ? "" : Math.round(x().bpm!)}</small></span>
                <Show when={plan()}>{(of) => (
                  <span class="a-strip">
                    <For each={of().parts}>{(part) => <i class="a-bit" data-phase={part.is ?? undefined} style={spanStyle(part.from, part.to, of().bars)} />}</For>
                    <For each={of().pieces}>{(piece) => <i class="a-run" data-hole={piece.rule !== null || isOwn() ? undefined : ""} data-own={isOwn() ? "" : undefined} data-sel={piece.rule !== null && piece.rule === auto.selected() ? "" : undefined} style={{ ...spanStyle(piece.start_bar, piece.end_bar, of().bars), "--ink-of": song.colourOf(piece.stack ?? undefined) ?? "" }} />}</For>
                    <Show when={song.open()?.hash === hash}><i class="a-head" style={{ left: `${(Math.min(of().bars, auto.bar()) / of().bars) * 100}%` }} /></Show>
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
