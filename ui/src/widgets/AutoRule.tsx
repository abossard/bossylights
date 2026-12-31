// The selected rule of Auto-DJ: its blocks, and the cue stacks that it selects from.
import { createMemo, For, onCleanup, onMount, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import { createSongDesk } from "../fabric/song";
import { useInside } from "../fabric/store";
import { createAutoDj, type Way } from "../fabric/today-auto-dj";
import { createShow } from "../fabric/today-show";
import { SAID } from "../fabric/Press";
import { View } from "../fabric/View";
import { Button, named, Picker } from "../kit/index";
import { along, say, usual, type Label } from "../rules/place";
import { RuleChain, RuleChoices } from "../rules/Rule";
import { listenToEscape } from "./AutoSong";
import { createCarried, type Dropped, type Taker } from "./carried";
import { StackPicture } from "./StackPicture";
import "./auto-dj.css";

const PICKS: readonly (readonly [Way, string])[] = [["Random", "Random"], ["InOrder", "In order"], ["NoRepeat", "Random, no repeat"]];
const EVERY: readonly (readonly [number | null, string])[] = [[null, "Once per phase"], [8, "Every 8 bars"], [16, "Every 16 bars"]];

export function AutoRule() {
  const desk = useInside();
  const auto = desk.part(createAutoDj);
  const song = desk.part(createSongDesk);
  const show = desk.part(createShow);
  const { takers, carry, drop, land, setAim } = desk.part(createCarried);
  let editor: HTMLElement | undefined;
  let isOver = false;

  /** A cue stack goes to the selected rule. With none, the desk says what comes first. */
  const put = (what: Dropped) => {
    if (!("stack" in what)) return;
    const id = auto.selected();
    if (id === undefined || !auto.rule()) return desk.say(aim()?.words);
    void auto.addStack(id, what.stack);
  };
  const taker: Taker = {
    places: ["the rule"],
    over: (event) => { isOver = editor?.contains(document.elementFromPoint(event.clientX, event.clientY)) === true; },
    end: () => { const was = isOver; isOver = false; return was ? put : undefined; },
    place: () => (auto.rule() ? put : undefined),
    isOpen: () => desk.isOpen("autoRule"),
  };
  /** The Library says where a press puts a cue stack. With no rule and no page, it puts nothing. */
  const aim = () => {
    const rule = auto.rule();
    if (!rule) return desk.isOpen("page") ? undefined : { words: auto.shown() ? "Click a phase of the song first" : "Click + Rule first" };
    return { words: `Click a cue stack to add it to rule ${auto.numberOf(rule.id)}`, mark: (stack: number | undefined) => (stack !== undefined && rule.stacks.includes(stack) ? "✓" as const : "+" as const) };
  };
  onMount(() => { takers.add(taker); setAim(aim); onCleanup(() => { takers.delete(taker); setAim(); }); });

  const drag = createDrag(desk.guarded);
  onCleanup(drag.cancel);
  listenToEscape(drag.cancel, drag.isLifted);
  /** A cue stack of the rule goes to another rule or to a phase with a drag. */
  const hold = (event: PointerEvent, stack: number) => {
    if (event.button !== 0 || (event.target as Element).closest("button")) return;
    const name = show.stackOf(stack)?.name ?? "";
    drag.start(event, {
      onMove: (now) => carry(now, { name, stack }),
      onDrop: () => drop()?.({ stack }),
      onCancel: () => { land(); },
    });
  };

  const parts = () => auto.shown()?.parts ?? [];
  const songs = () => [...auto.plans().values()];
  /** How long a phase with this label mostly is, in bars. */
  const barsOf = (label: Label | null) => { const all = songs().flatMap(({ parts }) => parts.filter((part) => label === null || part.is === label).map(({ from, to }) => to - from)).sort((a, b) => a - b); return all[all.length >> 1] ?? 16; };
  const mostOf = (label: Label | null) => Math.max(1, ...songs().map(({ parts }) => parts.filter((part) => label === null || part.is === label).length));
  const guess = (by: -1 | 1) => { const { path } = auto.rule()!.place; return usual(songs(), path.at(by < 0 ? 0 : -1)!.is, by); };

  const state = createMemo(() => { const rule = auto.rule(); return rule && auto.stateOf(rule); });
  const whole = createMemo(() => Math.floor(auto.bar()) + 0.01);
  /** The blocks while the song plays. The lit block says what the rule does now, each other block why it stops the rule. */
  const live = createMemo(() => {
    const rule = auto.rule();
    if (!rule || !auto.shown()) return null;
    const { is, text, k } = state()!;
    return { ...along(rule.place, parts(), whole(), is === "soon"), stop: { k, text, good: is === "plays" || is === "here" } };
  });
  /** Where the song is in the lit block, from 0 to 1, or null. */
  const head = () => {
    const now = live();
    const part = now ? parts()[now.part] : undefined;
    const bar = auto.bar();
    if (!part || !now!.on[auto.rule()!.place.at] || bar < part.from || bar >= part.to) return null;
    const { path, at, span } = auto.rule()!.place;
    const long = Math.max(barsOf(path[at]!.is), span?.bars ?? 0);
    const to = !span ? (bar - part.from) / (part.to - part.from) : span.edge === "Start" ? (bar - part.from) / long : 1 - (part.to - bar) / long;
    return to >= 0 && to <= 1 ? to : null;
  };
  /** The cue stack of this rule that plays now. */
  const playsNow = (stack: number) => auto.on() && auto.playing() && !song.other() && auto.piece()?.rule === auto.selected() && auto.piece()?.stack === stack;

  return (
    <View name={auto.rule() ? say(auto.rule()!.place) : "Rule"} reading={auto.rule() ? [`Rule ${auto.numberOf(auto.selected()!)}`, state()!.text].filter(Boolean).join(" · ") : ""}
      tools={<Show when={auto.keep()}>{(old) => <Button label="Also keep the old rule" title={`Keep also: ${say(old().place)}`} onPress={auto.keepOld} />}</Show>}>
      <div class="a-editor" ref={(element) => { editor = element; }}>
        <Show when={auto.rule()} fallback={<div class="a-first"><Button label="Add a rule" onPress={() => auto.pickPlace(auto.placeNow())} /><Show when={auto.shown()}><p class="a-none">Click a phase of the song above, or drag over its bars</p></Show></div>}>
          {(rule) => (<>
            <RuleChain of={() => `${auto.selected()} ${JSON.stringify(auto.rules())}`} where={rule().place} bars={barsOf} guess={guess} live={live()} head={head()} onChange={(place) => auto.reshape(rule().id, place)} />
            <RuleChoices where={rule().place} most={mostOf(rule().place.path[rule().place.at]!.is)} bpm={auto.shown()?.row.bpm ?? 125} onChange={(place) => auto.reshape(rule().id, place)} />
            <div class="a-then">
              <span class="a-label">Cue stacks</span>
              <div class="a-stacks">
                <For each={rule().stacks}>{(stack) => (
                  <span class="a-tile" data-now={playsNow(stack) ? "" : undefined} title={`${show.stackOf(stack)?.name}: drag it to another rule or to a phase`} onPointerDown={(event) => hold(event, stack)}>
                    <StackPicture stack={stack} />
                    <b>{show.stackOf(stack)?.name}</b>
                    <Button glyph="×" label={`Remove ${show.stackOf(stack)?.name} from the rule`} onPress={() => auto.dropStack(rule().id, stack)} />
                  </span>
                )}</For>
                <button type="button" class="a-slot" data-need={rule().stacks.length > 0 ? undefined : ""} onClick={() => desk.say("Click a cue stack in the Library, or drag one here")}>{rule().stacks.length > 0 ? "+" : "Click cue stacks in the Library, at the left"}</button>
              </div>
            </div>
            <div class="a-how">
              <Picker kind="segments" label="Which one" off={rule().stacks.length < 2 ? { by: SAID } : undefined} options={named(PICKS.map(([, words]) => words))} picked={PICKS.find(([way]) => way === rule().pick)![1]} onPick={(words) => auto.setThen(rule().id, { pick: PICKS.find((each) => each[1] === words)![0] })} />
              <Picker kind="segments" label="When" off={rule().stacks.length < 2 ? { by: SAID } : undefined} options={named(EVERY.map(([, words]) => words))} picked={EVERY.find(([bars]) => bars === rule().every)?.[1] ?? ""} onPick={(words) => auto.setThen(rule().id, { every: EVERY.find((each) => each[1] === words)![0] })} />
            </div>
          </>)}
        </Show>
      </div>
    </View>
  );
}
