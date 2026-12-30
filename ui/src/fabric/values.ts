// The values that the operator sets for the selected fixtures and groups. The engine says which controls they have (`choices`), and this file sends what the hand did with one of them.
import { batch, createComputed, createEffect, createMemo, createSignal, on, untrack, type Accessor } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Engine } from "../engine";
import { shownValue, targetStep, type Target } from "../kit/machines";
import type { Control, Of, Ref, What } from "./things";
import { give as send, takesAmount, type Giving } from "./today";
import { createUses } from "./uses";
import type { Watch } from "./watch";

const keyOf = (of: Of) => JSON.stringify(of);

/** What a control shows: the value of the hand until the engine has it, else the value of the light. */
export interface Shown {
  now: Control["now"];
  mixed: boolean;
  held: boolean;
}

export function createValues(desk: { engine: Engine; watch: Watch; targets: Accessor<readonly Ref<"Fixture" | "Group">[]>; nameOf: (group: Ref<"Group">) => string; say: (text: string) => void; failed: (error: unknown) => void }) {
  const { engine, targets } = desk;
  const { count, use } = createUses();
  const answer = desk.watch(() => (count() > 0 && targets().length > 0 ? { choices: targets() } : undefined));
  // 1 store for the window: a control that changes draws only its own fader. The key is the text of `of`, because `of` can be an object.
  const [store, setStore] = createStore<{ controls: (Control & { key: string })[] }>({ controls: [] });
  createComputed(() => {
    const now = answer();
    setStore("controls", reconcile(targets().length > 0 && now && "Choices" in now ? now.Choices.controls.map((control) => ({ ...control, key: keyOf(control.of) })) : [], { key: "key" }));
  });

  /** The value that the hand gave last, until the engine has it. */
  const [hand, setHand] = createSignal<Target<{ key: string; what: What } | undefined>>({ sent: 0 });
  const frame = () => engine.picture()?.state.frame;
  const inHand = createMemo(() => shownValue(targetStep(hand(), { picture: frame() }), undefined));
  /** The control that he used last: the value field sets it. */
  const [last, setLast] = createSignal<string>();
  createEffect(on(targets, () => batch(() => {
    setLast(undefined);
    setHand(({ sent }) => ({ sent }));
  }), { defer: true }));

  /** What waits while 1 change is on its way. Only the newest value of a control waits, so a slow engine gets no queue from a drag. */
  const waiting: (Giving & { key: string; sent: number })[] = [];
  let isSending = false;
  const run = async () => {
    isSending = true;
    try {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const why = await send(engine, next, desk.nameOf);
        const { sent: reply } = next;
        setHand((before) => targetStep(before, { reply, accepted: why === undefined, frame: untrack(frame) }));
        if (why !== undefined) desk.say(why);
      }
    } finally {
      isSending = false;
    }
  };
  const change = (control: Control, what?: What) => {
    const [to, key] = [untrack(targets), keyOf(control.of)];
    if (to.length === 0) return;
    const { sent } = setHand((before) => targetStep(before, { send: what && { key, what } }));
    const older = waiting.at(-1);
    if (older?.key === key && older.to === to) waiting.pop();
    waiting.push({ to, control: { of: control.of, most: control.most }, what, key, sent });
    if (!isSending) run().catch(desk.failed);
  };

  return {
    /** The controls that the selected fixtures and groups have, in the order of the engine. While no widget calls it, the window does not ask for them. */
    controls: (): Accessor<readonly Control[]> => { use(); return () => store.controls; },
    /** What a control shows now. */
    shown: (control: Control): Shown => {
      const mine = inHand();
      return mine?.key === keyOf(control.of) ? { now: mine.what, mixed: false, held: true } : control;
    },
    /** Sets the control for the selected fixtures and groups. */
    give: (control: Control, what: What) => { setLast(keyOf(control.of)); change(control, what); },
    /** Takes the value of this control out of the programmer, for the selected fixtures and groups. */
    takeOut: (control: Control) => change(control),
    takesAmount,
    /** The control that he used last. */
    setLast: (control: Control) => void setLast(keyOf(control.of)),
    isLast: (control: Control) => keyOf(control.of) === last(),
  };
}
export type Values = ReturnType<typeof createValues>;
