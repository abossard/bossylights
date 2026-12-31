// What Add and Place give: the fixture type and its mode, or the pixel panel, that he selected in the library, how many, into which group, and where they would go now.
import { batch, createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import type { Panel } from "../engine-api";
import { ADDRESS } from "./address";
import { addressFault, channelIn, textOf, UNIVERSE } from "./channels";
import type { Ask, DeskHand, Ghost } from "./hand";
import { isSame, PANEL } from "./library";
import { nextNumber, numberFault } from "./numbers";
import { changed, NEW_PANEL, sizeFault, sizeOf } from "./panel";
import type { FixtureType, GroupOfNew, NewFixtures, PanelChange, Things, TypeName } from "./things";

/** What he selected in the library: a type with the place of its mode in `modes`, or the pixel panel. */
export type Picked = { type: FixtureType; mode: number } | "panel";
/** The size of the pixel panel that he would add, as he typed it, also when it is no size. */
export interface Size {
  columns: string;
  rows: string;
}
export const nameOfPicked = (picked: Picked) => (picked === "panel" ? PANEL : picked.type.model);

/** Why new fixtures cannot start exactly at the typed address, and the next free channel from it. */
export interface Refused {
  why: string;
  next?: number | undefined;
}

export const MOST = 999;
/** So many types stay under "Recently used". */
const RECENT = 5;

/** `isUsed`: the actions work on the type, and not on fixtures of the show. `patch` is another list after each change of the patch. */
export function createAdding(desk: { hand: DeskHand; ask: Ask; isUsed: Accessor<boolean>; patch: Accessor<readonly Things["Fixture"][]>; types: () => readonly FixtureType[]; failed: (error: unknown) => void }) {
  const { hand, failed } = desk;
  const [pressed, setPicked] = createSignal<Picked>();
  /** A type that he made has its name and its channels of now. */
  const picked = (): Picked | undefined => {
    const was = pressed();
    if (was === undefined || was === "panel" || was.type.made === undefined) return was;
    const type = desk.types().find(({ made }) => made === was.type.made);
    return type && { ...was, type };
  };
  /** The text in the field Quantity. */
  const [quantity, setQuantity] = createSignal("1");
  const [group, setGroup] = createSignal<GroupOfNew>();
  /** The number that he typed for the first one. */
  const [typedNumber, setNumber] = createSignal<number>();
  const offNumber = () => { const now = typedNumber(); return now === undefined ? undefined : numberFault(String(now), desk.patch(), Number(quantity())); };
  const [size, setSize] = createSignal<Size>({ columns: String(NEW_PANEL.columns), rows: String(NEW_PANEL.rows) });
  const [panel, setPanel] = createSignal<Panel>(NEW_PANEL);
  const [recent, setRecent] = createSignal<readonly TypeName[]>([]);
  const fault = createMemo(() => sizeFault(size().columns, size().rows));
  /** Why the text in the field Quantity is no number of fixtures. */
  const offQuantity = () => (/^[1-9]\d{0,2}$/.test(quantity()) ? undefined : `Type a quantity from 1 to ${MOST}`);
  /** Why he cannot add something now. */
  const off = () => {
    const now = picked();
    if (!now) return "Select a type in the library";
    const { columns, rows } = fault();
    return (now === "panel" ? (columns ?? rows) : undefined) ?? offQuantity() ?? offNumber();
  };
  const items = createMemo((): { new: NewFixtures } | undefined => {
    const now = picked();
    if (!now || off() !== undefined) return undefined;
    const to = group();
    const into = typeof to === "object" ? desk.ask.get(to) : undefined;
    const shared = { kind: "Fixture", name: nameOfPicked(now), quantity: Number(quantity()), group: into?.name, number: typedNumber(), into: [], naming: to === "None" ? "Number" : undefined } as const;
    if (now === "panel") {
      return { new: { ...shared, of: { panel: panel() }, channels: sizeOf(panel()) } };
    }
    const { maker, model, modes } = now.type;
    const mode = modes[now.mode];
    return mode && { new: { ...shared, of: { maker, model, mode: mode.name }, channels: mode.channels } };
  });

  /** The text in the field Address, from the first letter that he types. */
  const [typed, setTyped] = createSignal<string>();
  // A press on a channel of the map and a selection of fixtures give up the typed address.
  createEffect(on(() => [hand.chosenIn(ADDRESS), desk.isUsed()], () => setTyped(undefined), { defer: true }));
  /** Where the new fixtures go from a typed address: exactly there, or why not. The hint and Add both use this. */
  const check = async (of: NewFixtures, text: string): Promise<{ at: number; more?: readonly number[] | undefined } | Refused> => {
    // A channel alone is in universe 1.
    const at = channelIn(text, 1);
    if (at === undefined) return { why: addressFault(text, 1)! };
    const room = await ADDRESS.room({ new: of }, at, desk.ask);
    if (room.why === undefined && room.at === at) return room;
    const next = room.why === undefined ? room.at : undefined;
    // Only a pixel panel, or a fixture with more channels than a universe has, goes on in the next universe.
    const inUniverse = at % UNIVERSE;
    if (!("panel" in of.of) && of.channels <= UNIVERSE && inUniverse + of.channels > UNIVERSE) return { why: `${of.channels} channels do not fit here. The last start address is ${textOf(at - inUniverse + UNIVERSE - of.channels)}`, next };
    const user = desk.patch().find(({ runs }) => runs.some(({ start, count }) => start < at + of.channels && at < start + count));
    return { why: user ? `The fixture ${user.name} uses these channels` : (room.why ?? `${textOf(at)} is not free`), next };
  };

  /** Where Add would put them now, or why it cannot use the typed address. The answer for an older type, spot, address or patch is thrown away. */
  const [planned, setPlanned] = createSignal<Ghost<number>>();
  const [refused, setRefused] = createSignal<Refused>();
  createEffect(() => {
    desk.patch();
    const now = desk.isUsed() && hand.isEmpty() ? items() : undefined;
    const text = typed();
    if (!now) {
      batch(() => { setPlanned(undefined); setRefused(undefined); });
      return;
    }
    let isLast = true;
    onCleanup(() => { isLast = false; });
    const answer = text === undefined ? ADDRESS.room(now, hand.chosenIn(ADDRESS), desk.ask).then((room) => (room.why === undefined ? room : undefined)) : check(now.new, text);
    answer.then((room) => isLast && batch(() => {
      setPlanned(room && "at" in room ? { items: now, ...room } : undefined);
      setRefused(room && "why" in room && room.why !== undefined ? (room as Refused) : undefined);
    }), failed);
  });

  return {
    picked, items, off, offQuantity, planned, typed, setTyped, refused,
    /** Why Add does nothing now. A drag and Place do not use the typed address. */
    offAdd: () => off() ?? refused()?.why, quantity, setQuantity, group, setGroup, number: () => typedNumber() ?? nextNumber(desk.patch()), setNumber, size, panel, fault, recent,
    /** The mode that he selected stays until he selects another type. Then it is the one that the engine proposes, and no group is selected. */
    pick: (what: FixtureType | "panel", mode?: number) => batch(() => {
      const was = picked();
      const isOther = was === undefined || (what === "panel" || was === "panel" ? what !== was : !isSame(was.type, what));
      if (isOther) setGroup(undefined);
      setPicked(what === "panel" ? what : { type: what, mode: mode ?? (isOther || was === "panel" ? what.mode : was.mode) });
    }),
    /** Changes the pixel panel that he would add. A size that does not fit stays as its text. */
    setSize: (part: Partial<Size>) => batch(() => {
      const { columns, rows } = setSize((was) => ({ ...was, ...part }));
      if (Object.keys(fault()).length === 0) setPanel((was) => changed(was, { columns: Number(columns), rows: Number(rows) }));
    }),
    changePanel: (to: PanelChange) => { setPanel((was) => changed(was, to)); },
    /** The new fixtures are in the show. */
    added: () => {
      setQuantity("1");
      setNumber(undefined);
      setTyped(undefined);
      const now = picked();
      if (now && now !== "panel") setRecent((was) => [now.type, ...was.filter((type) => !isSame(type, now.type))].slice(0, RECENT));
    },
    /** Puts them at the typed address, else at the spot that he pressed last, else at the first free one. */
    add: () => {
      const text = typed(), now = items();
      const land = (spot?: number) => hand.land(ADDRESS, () => { const now = items(); return now && { items: now, ...(spot !== undefined && { spot }) }; });
      if (text === undefined || !now) return void land().catch(failed);
      // The check can still be under way for the last letter.
      check(now.new, text).then((room) => {
        if (!("at" in room)) return void setRefused(room);
        hand.choose(ADDRESS, room.at);
        return land(room.at);
      }).catch(failed);
    },
  };
}
