import { createMemo, Show } from "solid-js";
import { useLookOf } from "../fabric/light-of";
import { Rows } from "../fabric/Rows";
import { useFabric } from "../fabric/store";
import { createProgrammerRows } from "../fabric/today-cues";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Button, Fader } from "../kit/index";
import { StackPicture } from "./StackPicture";

/** What lights the rig: the cue stacks that play, the latest first, each one with its cue, its intensity and Stop, then each song that gives light, then the programmer while it has values. A cue stack that waits under another one is in the line of that one. */
export function Running() {
  const { part, live, act, named } = useFabric();
  const { controlledBy, levelOf, placesOf, openInSong, running, runsOf, overriddenBy, setLevel, showStack, songsPlay, stopSong, stackOf, stop, waitsUnder } = part(createShow);
  const ids = createMemo(() => running().filter(({ under }) => under === undefined).map(({ id }) => id), [], { equals: (was, now) => was.length === now.length && was.every((id, at) => id === now[at]) });
  /** What the programmer sets. */
  const set = () => part(createProgrammerRows).rows().flatMap(({ refs }) => refs);
  const count = () => set().filter(({ kind }) => kind === "Fixture").length;
  const Row = (props: { id: number }) => {
    const stack = () => stackOf(props.id);
    const look = useLookOf(() => ({ Cue: { stack: props.id, cue: runsOf(props.id)?.cue ?? 1 } }), () => false);
    /** The fixtures and groups of its cue. */
    const on = () => controlledBy(props.id, runsOf(props.id)?.cue ?? 1);
    const says = () => {
      const [now, of] = [runsOf(props.id), stack()];
      if (now?.waits) return `Starts on the next ${placesOf(props.id).some(({ start }) => start === "Bar") ? "bar" : "beat"}`;
      const next = waitsUnder(props.id).map(({ id }) => stackOf(id)?.name);
      const left = now?.nextIn;
      const wait = left !== undefined && (of?.unit === "Beats" ? `next in ${left} ${left === 1 ? "beat" : "beats"}` : `next in ${left} s`);
      return [of && of.cues > 1 && [now?.cue === undefined ? `${of.cues} cues` : `Cue ${now.cue} of ${of.cues}`, wait].filter(Boolean).join(", "), on().noFixtures ? `No fixtures in the group ${on().names}` : look.isDark() && !now?.fades && on().names !== "" && "No intensity", overriddenBy(props.id), next.length > 0 && `Then the ${next.length === 1 ? "cue stack" : "cue stacks"} ${next.join(", ")}`].filter(Boolean).join(" · ");
    };
    return (
      <li aria-label={stack()?.name}>
        <button type="button" class="s-run" aria-label={`Select ${stack()?.name}`} onClick={() => showStack(props.id)}><StackPicture stack={props.id} /><span><span><b>{stack()?.name}</b> <i>{on().names || "No values"}</i></span><small title={says()} data-warn={overriddenBy(props.id) ? "" : undefined}>{says()}</small></span></button>
        {/* Only Stop ends it: a drag to the left end keeps the lowest intensity. */}
        <div class="s-level"><Fader across label={`Intensity of ${stack()?.name}`} most={100} value={levelOf(props.id)} onChange={(percent) => void setLevel(props.id, Math.max(1, percent))} /></div>
        <Button local label="Stop" says={`Stop ${stack()?.name}`} onPress={() => void stop(props.id)} />
      </li>
    );
  };
  const places = createMemo(() => songsPlay().map(({ place }) => place), [], { equals: (was, now) => was.length === now.length && was.every((place, at) => place === now[at]) });
  const SongRow = (props: { place: number }) => (
    <Show when={songsPlay().find(({ place }) => place === props.place)}>
      {(now) => (
        <li aria-label={`Song ${now().title}`}>
          <div class="s-run"><Show when={now().stacks[0]} keyed fallback={<span class="s-picture" />}>{(stack) => <StackPicture stack={stack} />}</Show><span><span><b>{now().title}</b> <Show when={now().deck === undefined}><i>Song</i></Show></span><small data-warn={now().overridden ? "" : undefined}>{[now().deck !== undefined && `Deck ${now().deck}`, now().staysOn ? "Stays on" : !now().runs && "Paused", now().level < 100 && `${now().level} %`, (now().noCues ? "No cues for this song" : now().stacks.map((id) => stackOf(id)?.name).join(", ") || "No cue stack now"), now().overridden && "Overridden"].filter(Boolean).join(" · ")}</small></span></div>
          <Show when={now().noCues} fallback={<span />}><Button local label="Open" says={`Open ${now().title} in Song`} title="Opens this song in Song" onPress={() => void openInSong(now().place)} /></Show>
          <Button local label="Stop" says={`Stop the song ${now().title}`} onPress={() => void stopSong(now().place)} />
        </li>
      )}
    </Show>
  );
  return (
    <View name="Running" reading={(ids().length + songsPlay().length).toLocaleString("en").replace(/^0$/, "")}>
      <Show when={ids().length === 0 && songsPlay().length === 0}><p class="s-none">No cue stack or song is playing.</p></Show>
      <Show when={ids().length > 0 || songsPlay().length > 0 || live().holds}>
        <ul class="s-running" aria-label="Running cue stacks">
          <Rows of={ids()} as="li">{(id) => <Row id={id} />}</Rows>
          <Rows of={places()} as="li">{(place) => <SongRow place={place} />}</Rows>
          <Show when={live().holds}>
            <li aria-label="Programmer">
              <div class="s-run"><span><span><b>Programmer</b> <i>{count() > 0 ? `${count()} ${count() === 1 ? "fixture" : "fixtures"}` : "No fixtures"}</i></span><small title={named(set())}>{named(set())}</small></span></div>
              <span />
              <Button local label="Release" says="Release the Programmer" onPress={() => act("Release")} />
            </li>
          </Show>
        </ul>
      </Show>
    </View>
  );
}
