import { createMemo, Show } from "solid-js";
import { useLookOf } from "../fabric/light-of";
import { Rows } from "../fabric/Rows";
import { useFabric } from "../fabric/store";
import { createCues, createProgrammerRows } from "../fabric/today-cues";
import { createAutoDj } from "../fabric/today-auto-dj";
import { createFx } from "../fabric/today-fx";
import { createShow, type SongPlays } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Button, Fader } from "../kit/index";
import { StackPicture } from "./StackPicture";
import { counted } from "../counted.ts";

/** What the running cue of a cue stack does, else its first cue: the fixtures and groups, and with the FX and the cue stacks that it contains, in words. Running and the line of a contained cue stack say it. */
export function useDoes() {
  const { part } = useFabric();
  const { controlledBy, runsOf, stackOf } = part(createShow);
  return (id: number) => {
    const cue = runsOf(id)?.cue ?? 1;
    const record = part(createCues).recordOf(id, cue);
    const fx = record?.values?.fx ?? [];
    const on = controlledBy(id, cue, fx.flatMap(({ on: places }) => places.flatMap(({ kind, id: fixture }) => (kind === "Fixture" ? [fixture] : []))));
    const beside = [...new Set(fx.map((row) => part(createFx).wordsOf(row.fx))), ...(record?.contains ?? []).map((each) => stackOf(each.stack)?.name)].filter(Boolean);
    const words = [on.names, ...beside].filter(Boolean).join(" · ") || "No values";
    // a name that has its fixtures or its group already does not get them a second time beside it
    const named = on.names !== "" && (stackOf(id)?.name.toLowerCase().includes(on.names.toLowerCase()) ?? false);
    return { on, words, besideName: named ? beside.join(" · ") : words };
  };
}

/** What lights the rig: the cue stacks that play, the latest first, each one with its cue, its intensity and Stop, then each song that gives light, then the programmer while it has values. A cue stack that waits under another one is in the line of that one. */
export function Running() {
  const { part, live, act, named } = useFabric();
  const doesOf = useDoes();
  const { levelOf, placesOf, openInSong, running, runsOf, overriddenBy, saysOverridden, setLevel, showStack, songsPlay, stopInSong, stopSong, stackOf, stop, waitsUnder } = part(createShow);
  const { numberOf } = part(createAutoDj);
  const ids = createMemo(() => running().filter(({ under }) => under === undefined).map(({ id }) => id), [], { equals: (was, now) => was.length === now.length && was.every((id, at) => id === now[at]) });
  /** What the programmer sets. */
  const set = () => part(createProgrammerRows).rows().flatMap(({ refs }) => refs);
  const count = () => set().filter(({ kind }) => kind === "Fixture").length;
  const Row = (props: { id: number }) => {
    const stack = () => stackOf(props.id);
    const look = useLookOf(() => ({ Cue: { stack: props.id, cue: runsOf(props.id)?.cue ?? 1 } }), () => false);
    const on = () => doesOf(props.id).on;
    const does = () => doesOf(props.id).words;
    /** The second line, with the count of the cues in words or, with `brief`, as 2/5. That a cue stack is overridden is the first thing in it, so this word is never cut. */
    const says = (brief = false, each = false) => {
      const [now, of] = [runsOf(props.id), stack()];
      if (now?.waits) return `Next ${placesOf(props.id).some(({ start }) => start === "Bar") ? "bar" : "beat"}`;
      const next = waitsUnder(props.id).map(({ id }) => stackOf(id)?.name);
      const left = now?.nextIn;
      const wait = left !== undefined && (of?.unit === "Beats" ? `next in ${counted(left, "beat")}` : `next in ${left}${brief ? "\u00a0" : " "}s`);
      return [overriddenBy(props.id)?.[each ? "all" : "line"], of && of.cues > 1 && [now?.cue === undefined ? `${of.cues} cues` : brief ? `${now.cue}/${of.cues}` : `Cue ${now.cue} of ${of.cues}`, wait].filter(Boolean).join(", "), on().noFixtures ? `Group ${on().names}: no fixtures` : look.isDark() && !now?.fades && on().names !== "" && "No intensity", next.length > 0 && `Then: ${next.join(", ")}`].filter(Boolean).join(" · ");
    };
    return (
      <li aria-label={stack()?.name}>
        <button type="button" class="s-run" aria-label={`Select ${stack()?.name}`} title={[stack()?.name, does(), says(false, true)].filter(Boolean).join(" · ")} onClick={() => showStack(props.id)}><StackPicture stack={props.id} /><span><span><b>{stack()?.name}</b> <Show when={doesOf(props.id).besideName}>{(words) => <i>{words()}</i>}</Show></span><small data-warn={overriddenBy(props.id) ? "" : undefined}><span class="s-long">{says()}</span><span class="s-brief" aria-hidden="true" data-says={says(true)} /></small></span></button>
        {/* Only Stop ends it: a drag to the left end keeps the lowest intensity. */}
        <div class="s-level"><Fader across label={`Intensity of ${stack()?.name}`} most={100} value={levelOf(props.id)} onChange={(percent) => void setLevel(props.id, Math.max(1, percent))} /></div>
        <Button local label="Stop" says={`Stop ${stack()?.name}`} onPress={() => void stop(props.id)} />
      </li>
    );
  };
  /** The rows of the songs: each song, and directly below it 1 row for each cue stack that it plays. */
  const songRows = createMemo(() => songsPlay().flatMap(({ place, stacks }) => [`${place}`, ...stacks.map(({ stack }) => `${place}:${stack}`)]), [], { equals: (was, now) => was.join() === now.join() });
  const songAt = (place: number) => songsPlay().find((song) => song.place === place);
  const songSays = (now: SongPlays) => [now.overridden && "Overridden", now.deck !== undefined && `Deck ${now.deck}`, now.mark, now.staysOn ? "Stays on" : !now.runs && "Paused", now.level < 100 && `${now.level} %`, now.noCues ? "Cues: none" : now.stacks.length === 0 && "Cue stack: none"].filter(Boolean).join(" · ");
  const SongRow = (props: { place: number }) => (
    <Show when={songAt(props.place)}>
      {(now) => (
        <li aria-label={`Song ${now().title}`}>
          <div class="s-run" data-wide={now().noCues ? undefined : ""} title={`${now().title} · ${songSays(now())}`}><Show when={now().stacks[0]?.stack} keyed fallback={<span class="s-picture" />}>{(stack) => <StackPicture stack={stack} />}</Show><span><span><b>{now().title}</b> <Show when={now().deck === undefined}><i>Song</i></Show></span><small data-warn={now().overridden ? "" : undefined}>{songSays(now())}</small></span></div>
          <Show when={now().noCues}><Button local label="Open" says={`Open ${now().title} in Song`} onPress={() => void openInSong(now().place)} /></Show>
          <Button local label="Stop song" says={`Stop the song ${now().title}`} onPress={() => void stopSong(now().place)} />
        </li>
      )}
    </Show>
  );
  const OfSong = (props: { place: number; stack: number }) => {
    const name = () => stackOf(props.stack)?.name;
    const from = () => {
      const rule = songAt(props.place)?.stacks.find(({ stack }) => stack === props.stack)?.rule;
      return rule === undefined ? "Cue of this song" : `Rule ${numberOf(rule)}`;
    };
    const overridden = () => saysOverridden(songAt(props.place)?.stacks.find(({ stack }) => stack === props.stack)?.overridden, props.place);
    return (
      <li data-of-song="" aria-label={`${name()} in ${songAt(props.place)?.title}`}>
        <div class="s-run" data-wide="" title={[name(), overridden()?.all, from()].filter(Boolean).join(" · ")}><StackPicture stack={props.stack} /><span><span><b>{name()}</b></span><small data-warn={overridden() ? "" : undefined}>{[overridden()?.line, from()].filter(Boolean).join(" · ")}</small></span></div>
        <Button local label="Stop" says={`Stop ${name()} in ${songAt(props.place)?.title}`} onPress={() => void stopInSong(props.place, props.stack)} />
      </li>
    );
  };
  /** The cue stacks that play: each one has a row with its own Stop. */
  const playing = () => ids().length + songsPlay().reduce((sum, { stacks }) => sum + stacks.length, 0);
  return (
    <View name="Running" reading={playing().toLocaleString("en").replace(/^0$/, "")}>
      <Show when={ids().length === 0 && songsPlay().length === 0 && !live().holds}><p class="s-none">Nothing plays</p></Show>
      <Show when={ids().length > 0 || songsPlay().length > 0 || live().holds}>
        <ul class="s-running" aria-label="Running cue stacks">
          <Rows of={ids()} as="li">{(id) => <Row id={id} />}</Rows>
          <Rows of={songRows()} as="li">{(row) => { const [place, stack] = row.split(":").map(Number); return stack === undefined ? <SongRow place={place!} /> : <OfSong place={place!} stack={stack} />; }}</Rows>
          <Show when={live().holds}>
            <li aria-label="Programmer">
              <div class="s-run" data-programmer="" title={`Programmer · ${named(set())}`}><span><span><b>Programmer</b> <i>{count() > 0 ? counted(count(), "fixture") : "No fixtures"}</i></span><small>{named(set())}</small></span></div>
              <Button local label="Release" says="Release the Programmer" onPress={() => act("Release")} />
            </li>
          </Show>
        </ul>
      </Show>
    </View>
  );
}
