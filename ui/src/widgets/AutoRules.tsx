// All rules of Auto-DJ, the top one first. A press selects a rule, and a drag moves it.
import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import { createSongDesk } from "../fabric/song";
import { useInside } from "../fabric/store";
import { createAutoDj, type Rule } from "../fabric/today-auto-dj";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Button, named, Picker } from "../kit/index";
import { say } from "../rules/place";
import { RulePicture } from "../rules/Rule";
import { listenToEscape, wholeOf } from "./AutoSong";
import { createCarried, type Taker } from "./carried";
import "./auto-dj.css";

export function AutoRules() {
  const desk = useInside();
  const auto = desk.part(createAutoDj);
  const song = desk.part(createSongDesk);
  const show = desk.part(createShow);
  const { takers } = desk.part(createCarried);
  /** Where the rule that he drags goes: its new place in the list, from 0. */
  const [moving, setMoving] = createSignal<number>();
  const [over, setOver] = createSignal<number>();
  let list: HTMLDivElement | undefined;

  const rowUnder = (event: PointerEvent) => { const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-rule-row]"); return row && list?.contains(row) ? Number(row.dataset.ruleRow) : undefined; };
  const taker: Taker = {
    places: ["a rule"],
    over: (event) => setOver(rowUnder(event)),
    end: () => { const id = over(); setOver(undefined); return id === undefined ? undefined : (what) => { if (!("stack" in what)) return; auto.select(id); void auto.addStack(id, what.stack); }; },
    isOpen: () => desk.isOpen("autoRules"),
  };
  onMount(() => { takers.add(taker); onCleanup(() => takers.delete(taker)); });

  const drag = createDrag(desk.guarded);
  onCleanup(drag.cancel);
  listenToEscape(drag.cancel, drag.isLifted);
  createEffect(on(() => JSON.stringify(auto.rules()), () => { drag.cancel(); setMoving(undefined); }, { defer: true }));
  const down = (event: PointerEvent, rule: Rule) => {
    if (event.button !== 0 || (event.target as Element).closest("button")) return;
    auto.select(rule.id);
    if (auto.isDraft(rule.id)) return;
    const spot = ({ clientX, clientY }: PointerEvent) => {
      const room = list!.getBoundingClientRect();
      if (clientX < room.left || clientX > room.right || clientY < room.top || clientY > room.bottom) return undefined;
      const rows = [...list!.querySelectorAll("[data-rule-row]")];
      const at = rows.findIndex((row) => { const box = row.getBoundingClientRect(); return clientY < box.top + box.height / 2; });
      return at < 0 ? rows.length : at;
    };
    drag.start(event, {
      onMove: (now) => setMoving(spot(now)),
      onDrop: () => {
        const to = moving();
        setMoving(undefined);
        const from = auto.numberOf(rule.id) - 1;
        if (to !== undefined && to !== from && to !== from + 1) auto.move(rule.id, to > from ? to - 1 : to);
      },
      onCancel: () => setMoving(undefined),
    });
  };

  const bring = (id: number) => list?.querySelector(`[data-rule-row="${id}"]`)?.scrollIntoView({ block: "nearest" });
  // The rule that he selects comes into view, and the rule that plays, but not while his mouse or his keys are in the list.
  createEffect(on(auto.selected, (id) => { if (id !== undefined) queueMicrotask(() => bring(id)); }));
  createEffect(on(() => (auto.on() ? auto.piece()?.rule : undefined), (id) => { if (id != null && moving() === undefined && !list?.matches(":hover") && !list?.contains(document.activeElement)) bring(id); }));

  const addAt = () => { const plan = auto.shown(); if (plan) auto.newRule(wholeOf(plan, Math.max(0, auto.partAt(plan, auto.bar())))); };
  const keys = (event: KeyboardEvent) => {
    const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (by === 0 || event.altKey || event.metaKey || event.shiftKey) return;
    const rows = [...list!.querySelectorAll<HTMLElement>("[data-rule-row]")];
    const next = rows[rows.indexOf(event.target as HTMLElement) + by];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  const Row = (props: { id: number }) => {
    const rule = () => auto.ruleOf(props.id)!;
    const state = () => auto.stateOf(rule());
    const words = () => say(rule().place);
    const number = () => auto.numberOf(props.id);
    const playing = () => (state().is === "plays" ? auto.piece()?.stack : undefined);
    // The list says only what plays, what comes, and what never does. The editor has the full reason.
    const says = () => { const { is, text } = state(); return is === "empty" ? "Never plays: no cue stack yet" : ["plays", "soon", "never"].includes(is) ? text : ""; };
    return (
      <Show when={auto.ruleOf(props.id)}>
        <div class="a-rule" role="option" tabindex={-1} aria-label={words()} aria-selected={auto.selected() === props.id} data-rule-row={props.id} data-state={state().is} data-draft={auto.isDraft(props.id) ? "" : undefined} data-off={rule().off ? "" : undefined} data-over={over() === props.id ? "" : undefined}
          data-drop={moving() === number() - 1 ? "above" : moving() === auto.rules().length && number() === auto.rules().length ? "below" : undefined}
          onFocus={() => auto.select(props.id)} onPointerDown={(event) => down(event, rule())}>
          <b class="a-number">{number()}</b>
          <RulePicture of={rule().place} />
          <span class="a-tools">
            <Picker kind="segments" label="This rule" options={named(["Off", "On"])} picked={rule().off ? "Off" : "On"} onPick={(name) => { if ((name === "Off") !== rule().off) auto.toggle(props.id); }} />
            <Button glyph="×" label={`Remove rule ${words()}`} title="Remove" onPress={() => auto.remove(props.id)} />
          </span>
          <p>{words()}</p>
          <span class="a-uses">
            <For each={rule().stacks}>{(stack) => <span data-now={playing() === stack ? "" : undefined}><i style={{ background: song.colourOf(stack) }} />{show.stackOf(stack)?.name}</span>}</For>
          </span>
          <div class="a-status">
            <small title={says()}>{says()}</small>
            <Show when={state().by}>{(by) => <Button label="Move up" title={`Move this rule above rule ${auto.numberOf(by())}`} onPress={() => auto.move(props.id, auto.numberOf(by()) - 1)} />}</Show>
          </div>
        </div>
      </Show>
    );
  };

  return (
    <View name="Rules" reading="The top rule wins" tools={<Button label="+ Rule" title="A new rule for the phase at the playhead" off={auto.shown() ? undefined : "No song yet"} onPress={addAt} />}>
      <div class="a-rules" role="listbox" aria-label="Rules" ref={(element) => { list = element; }} onKeyDown={keys}>
        <For each={auto.rules().map(({ id }) => id)} fallback={<div class="a-first"><Button label="Add ready rules" onPress={() => void auto.addReady()} /><p class="a-none">For the phases of each song, with the cue stacks of the show. Or click a phase of the song to make 1 rule.</p></div>}>
          {(id) => <Row id={id} />}
        </For>
      </div>
    </View>
  );
}
