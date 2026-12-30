// What the operator holds, and where he puts it down. This file knows no fixture and no map: a place says what a spot in it means, and a target says where the spot is in the window.
import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import { createDrag, listen, type Guard } from "./drag";
import { refsOf, WORD_OF, type Answer, type Edit, type Holdable, type Items, type Kind, type Ref, type Things } from "./things";

/** What a place can ask: a thing of the show, and the engine for free addresses. */
export interface Ask {
  get: <K extends Kind>(ref: Ref<K>) => Things[K] | undefined;
  /** The channel where each new fixture goes, from the channel `from` on, or with none where the engine selects. None: `why` says it. */
  places: (items: Exclude<Items, { refs: unknown }>, from?: number) => Promise<{ at: readonly number[]; why?: string | undefined }>;
}
/** The spot where the things go when he puts them at another one, and those of the other ones when each has its own. `why`: they cannot go there. */
export interface Room<Spot> {
  at: Spot;
  more?: readonly Spot[] | undefined;
  why?: string | undefined;
}
/** A kind of place where things can go. A spot is a number or a text, so that 2 equal spots are the same. He gives one with the mouse on a target, or types it. */
export interface Place<Spot extends string | number> {
  /** As in "A fixture goes on the DMX map". */
  name: string;
  takes: Holdable;
  /** With no `spot`, the place selects one. */
  room: (items: Items, spot: Spot | undefined, ask: Ask) => Promise<Room<Spot>>;
  /** What changes when the things go there. Nothing: they are there already. */
  edits: (items: Items, at: Spot, ask: Ask) => Edit[];
  /** Puts them there itself, in place of `edits`, for a place that is no address. */
  put?: (items: Items, at: Spot) => Promise<Answer>;
}
/** A widget that shows a place. */
export interface Target<Spot extends string | number> {
  place: Place<Spot>;
  element: () => Element | undefined;
  /** The spot at a place of the window, or nothing when no thing can go there. */
  spotAt: (x: number, y: number, held: Held) => Spot | undefined;
}
/** What a target shows of the things that he holds, or of the new ones that he can add. */
export interface Ghost<Spot> extends Room<Spot> {
  items: Items;
}
type AnyPlace = Place<string | number>;
type AnyTarget = Target<string | number>;
/** `room` is the last answer for this place. It can be the one for the spot before. */
type Over = { place: AnyPlace; spot: string | number; room?: Room<string | number> | undefined };

/** What he holds, and how: with the mouse down, or until he presses a spot. `grabbed` is where he took it, as the widget of the thing said it to `hold`. */
export interface Held {
  items: Items;
  by: "drag" | "press";
  /** The only place where he can put it. Left out: each place that takes it. */
  to?: AnyPlace | undefined;
  grabbed?: number | undefined;
}
/**
 * | state   | event                          | next                                                    |
 * |---------|--------------------------------|---------------------------------------------------------|
 * | each    | take                           | held                                                    |
 * | each    | end                            | empty                                                   |
 * | held    | over: a spot, or none          | held, there                                             |
 * | held    | room: the answer for the spot  | held, and the ghost is there. An older answer: held     |
 * | held    | put on a spot                  | asked                                                   |
 * | held    | put beside each target         | a drag: empty. Else held                                |
 * | asked   | done                           | empty                                                   |
 * | asked   | refused                        | a drag: refused. Else held, with the reason at the spot |
 * | refused | the next press or key, as end  | empty. Until then the spot shows the reason             |
 *
 * `end` is Escape, another layout, another client that changes or removes the thing, and an engine that goes. An event that is not in the table changes nothing.
 */
export type Hand = { is: "empty" } | (Held & { is: "held"; over?: Over | undefined }) | (Held & { is: "asked" | "refused"; over: Over });
type HandEvent = { take: Held } | { over: Over | undefined } | { room: Room<string | number>; of: Over } | "put" | "done" | { refused: Room<string | number> } | "end";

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
      if (typeof event !== "object") return hand;
      if ("room" in event) return hand.over === event.of ? { ...hand, over: { ...event.of, room: event.room } } : hand;
      if (!("over" in event) || (hand.over?.place === event.over?.place && hand.over?.spot === event.over?.spot)) return hand;
      return { ...hand, over: event.over && { ...event.over, room: hand.over?.place === event.over.place ? hand.over.room : undefined } };
    case "asked":
      if (event === "done") return EMPTY;
      if (typeof event !== "object" || !("refused" in event)) return hand;
      return { ...hand, is: hand.by === "drag" ? "refused" : "held", over: { ...hand.over, room: event.refused } };
  }
}

/**
 * The hand of the window. `ask` answers a place, `change` sends the edits and says why the engine refused them, `say` shows a text, `next` hears each press, and `guarded` and `failed` hear a fault.
 */
export function createHand(desk: { ask: Ask; change: (edits: Edit[]) => Promise<Answer>; say: (text: string) => void; next: () => void; guarded: Guard; failed: (error: unknown) => void }) {
  const [hand, setHand] = createSignal<Hand>(EMPTY);
  const step = (event: HandEvent) => setHand((now) => handStep(now, event));
  const targets = new Set<AnyTarget>();
  const takes = ({ items, to }: Held) => { const kind = "new" in items ? items.new.kind : refsOf(items)?.[0]?.kind; return [...targets].filter(({ place }) => (to ? place === to : place.takes === kind)); };
  /** The spot that he pressed with nothing in his hand: the next new things go there. */
  const [chosen, choose] = createSignal<{ place: AnyPlace; spot: string | number }>();
  const chosenIn = <Spot extends string | number>(place: Place<Spot>) => { const now = chosen(); return now?.place === (place as unknown as AnyPlace) ? (now.spot as Spot) : undefined; };

  /** The target at a place of the window for what he holds, with the spot in it. */
  const at = ({ clientX: x, clientY: y }: MouseEvent, held: Held): { over: Over | undefined } | undefined => {
    const element = document.elementFromPoint(x, y);
    const target = takes(held).find((each) => each.element()?.contains(element));
    const spot = target?.spotAt(x, y, held);
    return target && { over: spot === undefined ? undefined : { place: target.place, spot } };
  };

  let last: Promise<unknown> = Promise.resolve();
  /**
   * Puts things down. Each way to add or to move something ends here. It waits for the one before it, so 2 quick presses never get the same free place.
   * `what` runs when its turn comes. With no spot, the things go to the chosen one, or else where the place selects.
   */
  const land = <Spot extends string | number>(place: Place<Spot>, what: () => { items: Items; spot?: Spot } | undefined): Promise<Room<Spot> | undefined> => {
    const landed = last.then(async () => {
      const now = what();
      if (!now) return undefined;
      const room = await place.room(now.items, now.spot ?? chosenIn(place), desk.ask);
      if (room.why !== undefined) {
        desk.say(room.why);
        return room;
      }
      const { why } = await (place.put ? place.put(now.items, room.at) : desk.change(place.edits(now.items, room.at, desk.ask)));
      if (why !== undefined && place.put) desk.say(why);
      return { at: room.at, why };
    });
    last = landed.catch(() => {});
    return landed;
  };
  const put = async (held: Held) => {
    const asked = step("put");
    const [target] = takes(held);
    if (asked.is === "empty" && target) desk.say(`A ${WORD_OF[target.place.takes]} goes on the ${target.place.name}`);
    if (asked.is !== "asked") return;
    const room = await land(asked.over.place, () => ({ items: asked.items, spot: asked.over.spot }));
    // He can have taken another thing before the answer.
    if (room && hand() === asked) step(room.why === undefined ? "done" : { refused: room });
  };

  /** He points at a spot, or beside each one. Only a new spot asks where its room is. */
  const point = (over: Over | undefined) => {
    const before = hand();
    const now = step({ over });
    if (now === before || now.is !== "held" || !now.over) return;
    const { items, over: of } = now;
    of.place.room(items, of.spot, desk.ask).then((room) => step({ room, of }), desk.failed);
  };
  const over = (event: PointerEvent, held: Held) => point(at(event, held)?.over);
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
  const waits = createMemo(() => { const now = hand(); return now.is !== "empty" && now.by === "press" && !now.to ? now.items : undefined; });
  /** The place that is the only one for what he holds until he presses a spot. */
  const waitsTo = createMemo(() => { const now = hand(); return now.is !== "empty" && now.by === "press" ? now.to : undefined; });
  createEffect(() => {
    if (waits() || waitsTo()) listen("pointermove", desk.guarded((event) => { const now = hand(); if (now.is === "held") over(event, now); }));
  });

  // Another client changed or removed what he holds: it is no longer where he took it.
  const refs = createMemo(() => { const now = hand(); return now.is !== "empty" ? refsOf(now.items) : undefined; });
  createEffect(() => {
    const held = refs();
    if (held) createEffect(on(() => JSON.stringify(held.map(desk.ask.get)), end, { defer: true }));
  });

  return {
    end, land, chosenIn,
    choose: <Spot extends string | number>(place: Place<Spot>, spot: Spot | undefined) => { choose(spot === undefined ? undefined : { place: place as unknown as AnyPlace, spot }); },
    isEmpty: createMemo(() => hand().is === "empty"),
    isHeld: () => hand().is === "held",
    /** The ghost of a refused drop goes with the next press. */
    next: () => { if (hand().is === "refused") step("end"); },
    /** What he holds until he presses a spot for it. */
    waits,
    wait: (items: Items) => step({ take: { items, by: "press" } }),
    /** The same, for 1 place only: a press beside it keeps them in his hand. */
    waitTo: <Spot extends string | number>(place: Place<Spot>, items: Items) => step({ take: { items, by: "press", to: place as unknown as AnyPlace } }),
    waitsTo: <Spot extends string | number>(place: Place<Spot>) => waitsTo() === (place as unknown as AnyPlace),
    /** He typed a spot for what he holds. False: it did not go there, and he still holds it. */
    type: async <Spot extends string | number>(place: Place<Spot>, spot: Spot) => {
      const now = hand();
      if (now.is !== "held") return false;
      point({ place: place as unknown as AnyPlace, spot });
      await put(now);
      return hand().is === "empty";
    },
    /** The mouse goes down on a thing: he drags `items`, or it was a press. */
    down: (event: PointerEvent, items: Items, press: () => void, grabbed?: number) => {
      const held: Held = { items, by: "drag", grabbed };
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
      return createMemo<Ghost<Spot> | undefined>(() => {
        const now = hand();
        return now.is !== "empty" && now.over?.room && now.over.place === any.place ? { items: now.items, ...(now.over.room as Room<Spot>) } : undefined;
      }, undefined, { equals: (was, now) => was?.items === now?.items && was?.at === now?.at && was?.why === now?.why });
    },
  };
}
export type DeskHand = ReturnType<typeof createHand>;
