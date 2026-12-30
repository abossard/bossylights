// What the operator holds, and where he puts it down. This file knows no fixture and no map: a target says what a place in it means.
import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import { createDrag, listen, type Guard } from "./drag";
import { WORD_OF, type Answer, type Edit, type Holdable, type Ref } from "./things";

/** A place where things can go. `Spot` is a number or a text, so that 2 equal spots are the same. */
export interface Target<Spot extends string | number> {
  /** As in "A fixture goes on the DMX map". */
  name: string;
  takes: Holdable;
  element: () => Element | undefined;
  /** The spot at a place of the window, or nothing when no thing can go there. */
  spotAt: (x: number, y: number, held: Held) => Spot | undefined;
  /** What a drop there changes. Nothing: the thing is there already. */
  edits: (things: readonly Ref[], spot: Spot) => Edit[];
}
/** What a target shows of the held things. `why`: the engine refused them there. */
export interface Ghost<Spot> {
  things: readonly Ref[];
  spot: Spot;
  why?: string | undefined;
}
type AnyTarget = Target<string | number>;
type Over = { target: AnyTarget; spot: string | number; why?: string | undefined };

/** What he holds, and how: with the mouse down, or until he presses a place. `grabbed` is where he took it, as the widget of the thing said it to `hold`. */
export interface Held {
  things: readonly Ref[];
  by: "drag" | "press";
  grabbed?: number;
}
/**
 * | state   | event                          | next                                                    |
 * |---------|--------------------------------|---------------------------------------------------------|
 * | each    | take                           | held                                                    |
 * | each    | end                            | empty                                                   |
 * | held    | over: a spot, or none          | held, there                                             |
 * | held    | put on a spot                  | asked                                                   |
 * | held    | put beside each target         | a drag: empty. Else held                                |
 * | asked   | done                           | empty                                                   |
 * | asked   | refused                        | a drag: refused. Else held, with the reason at the spot |
 * | refused | the next press or key, as end  | empty. Until then the spot shows the reason             |
 *
 * `end` is Escape, another client that changes or removes the thing, and an engine that goes. An event that is not in the table changes nothing.
 */
export type Hand = { is: "empty" } | (Held & { is: "held"; over?: Over | undefined }) | (Held & { is: "asked" | "refused"; over: Over });
type HandEvent = { take: Held } | { over: Over | undefined } | "put" | "done" | { refused: string } | "end";

const EMPTY: Hand = { is: "empty" };

export function handStep(hand: Hand, event: HandEvent): Hand {
  if (event === "end") return EMPTY;
  if (typeof event === "object" && "take" in event) return { is: "held", ...event.take };
  switch (hand.is) {
    case "empty":
    case "refused":
      return hand;
    case "held":
      if (event === "put") {
        const { over } = hand;
        return over ? { ...hand, is: "asked", over } : hand.by === "drag" ? EMPTY : hand;
      }
      if (typeof event !== "object" || !("over" in event)) return hand;
      return hand.over?.target === event.over?.target && hand.over?.spot === event.over?.spot ? hand : { ...hand, over: event.over };
    case "asked":
      if (event === "done") return EMPTY;
      if (typeof event !== "object" || !("refused" in event)) return hand;
      return { ...hand, is: hand.by === "drag" ? "refused" : "held", over: { ...hand.over, why: event.refused } };
  }
}

/** The hand of the window. `change` sends the edits and says why the engine refused them, `say` shows a text, `get` gives a thing of the show, `next` hears each press, and `guarded` and `failed` hear a fault. */
export function createHand(desk: { change: (edits: Edit[]) => Promise<Answer>; say: (text: string) => void; get: (ref: Ref) => object | undefined; next: () => void; guarded: Guard; failed: (error: unknown) => void }) {
  const [hand, setHand] = createSignal<Hand>(EMPTY);
  const step = (event: HandEvent) => setHand((now) => handStep(now, event));
  const targets = new Set<AnyTarget>();
  const takes = ({ things }: Held) => [...targets].filter((target) => target.takes === things[0]?.kind);

  /** The target at a place of the window for what he holds, with the spot in it. */
  const at = ({ clientX: x, clientY: y }: MouseEvent, held: Held): { target: AnyTarget; over: Over | undefined } | undefined => {
    const element = document.elementFromPoint(x, y);
    const target = takes(held).find((each) => each.element()?.contains(element));
    const spot = target?.spotAt(x, y, held);
    return target && { target, over: spot === undefined ? undefined : { target, spot } };
  };

  const put = async (held: Held) => {
    const asked = step("put");
    const [target] = takes(held);
    if (asked.is === "empty" && target) desk.say(`A ${WORD_OF[target.takes]} goes on the ${target.name}`);
    if (asked.is !== "asked") return;
    const { why } = await desk.change(asked.over.target.edits(asked.things, asked.over.spot));
    // He can have taken another thing before the answer.
    if (hand() === asked) step(why === undefined ? "done" : { refused: why });
  };

  const over = (event: PointerEvent, held: Held) => step({ over: at(event, held)?.over });
  const drag = createDrag(desk.guarded);
  const end = () => {
    drag.cancel();
    step("end");
  };

  listen("pointerdown", desk.guarded((event) => {
    desk.next();
    const now = hand();
    if (now.is !== "held" || event.button !== 0 || !at(event, now)) return;
    // The press puts the thing down, and does nothing else.
    event.stopPropagation();
    over(event, now);
    put(now).catch(desk.failed);
  }));
  const waits = createMemo(() => { const now = hand(); return now.is !== "empty" && now.by === "press"; });
  createEffect(() => {
    if (waits()) listen("pointermove", desk.guarded((event) => { const now = hand(); if (now.is === "held") over(event, now); }));
  });

  // Another client changed or removed what he holds: it is no longer where he took it.
  const things = createMemo(() => { const now = hand(); return now.is === "empty" ? undefined : now.things; });
  createEffect(() => {
    const held = things();
    if (held) createEffect(on(() => JSON.stringify(held.map(desk.get)), end, { defer: true }));
  });

  return {
    end,
    /** The ghost of a refused drop goes with the next press. */
    next: () => { if (hand().is === "refused") step("end"); },
    /** He holds the things until he presses a place for them. */
    waits,
    wait: (held: readonly Ref[]) => step({ take: { things: held, by: "press" } }),
    /** The mouse goes down on a thing: he drags `things`, or it was a press. */
    down: (event: PointerEvent, things: readonly Ref[], grabbed: number, press: () => void) => {
      const held: Held = { things, by: "drag", grabbed };
      drag.start(event, {
        onPress: press,
        onMove: (now) => {
          if (hand().is !== "held") step({ take: held });
          over(now, held);
        },
        onDrop: () => { put(held).catch(desk.failed); },
        onCancel: () => step("end"),
      });
    },
    /** A target is there until its widget goes. It gives what the target shows of the held things. */
    target: <Spot extends string | number>(target: Target<Spot>): Accessor<Ghost<Spot> | undefined> => {
      const any = target as unknown as AnyTarget;
      targets.add(any);
      onCleanup(() => targets.delete(any));
      return createMemo(() => {
        const now = hand();
        return now.is !== "empty" && now.over?.target === any ? { things: now.things, spot: now.over.spot as Spot, why: now.over.why } : undefined;
      });
    },
  };
}
