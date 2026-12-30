// What Add and Place give: the fixture type and its mode, or the pixel panel, that he selected in the library, how many, into which group, and where they would go now.
import { batch, createEffect, createMemo, createSignal, onCleanup, type Accessor } from "solid-js";
import type { Panel } from "../engine-api";
import { ADDRESS } from "./address";
import { addressOf, channelOf } from "./channels";
import type { Ask, DeskHand, Ghost } from "./hand";
import { isSame, PANEL } from "./library";
import { changed, NEW_PANEL, sizeFault, sizeOf } from "./panel";
import type { FixtureType, Items, PanelChange, Ref, TypeName } from "./things";

/** What he selected in the library: a type with the place of its mode in `modes`, or the pixel panel. */
export type Picked = { type: FixtureType; mode: number } | "panel";
/** The size of the pixel panel that he would add, as he typed it, also when it is no size. */
export interface Size {
  columns: string;
  rows: string;
}
export const nameOfPicked = (picked: Picked) => (picked === "panel" ? PANEL : picked.type.model);

export const MOST = 999;
/** Where Add would put the new fixtures. `more` has the places after the first one, at most `SHOWN` of them. */
export interface Planned extends Ghost<number> {
  more: readonly number[];
}
const SHOWN = 100;
/** So many types stay under "Recently used". */
const RECENT = 5;

/** `isUsed`: the actions work on the type, and not on fixtures of the show. `patch` is another list after each change of the patch. */
export function createAdding(desk: { hand: DeskHand; ask: Ask; isUsed: Accessor<boolean>; patch: Accessor<unknown>; failed: (error: unknown) => void }) {
  const { hand, failed } = desk;
  const [picked, setPicked] = createSignal<Picked>();
  /** The text in the field Quantity. */
  const [quantity, setQuantity] = createSignal("1");
  const [group, setGroup] = createSignal<Ref<"Group">>();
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
    return (now === "panel" ? (columns ?? rows) : undefined) ?? offQuantity();
  };
  const items = createMemo((): Items | undefined => {
    const now = picked();
    if (!now || off() !== undefined) return undefined;
    const into = group() && desk.ask.get(group()!);
    const shared = { kind: "Fixture", name: nameOfPicked(now), quantity: Number(quantity()), into: into ? [into.name] : [] } as const;
    if (now === "panel") {
      return { new: { ...shared, of: { panel: panel() }, channels: sizeOf(panel()) } };
    }
    const { maker, model, modes } = now.type;
    const mode = modes[now.mode];
    return mode && { new: { ...shared, of: { maker, model, mode: mode.name }, channels: mode.channels } };
  });

  /** Where Add would put them now. The answer for an older type, spot or patch is thrown away. */
  const [planned, setPlanned] = createSignal<Planned>();
  createEffect(() => {
    desk.patch();
    const now = desk.isUsed() && hand.isEmpty() ? items() : undefined;
    if (!now) {
      setPlanned(undefined);
      return;
    }
    let isLast = true;
    onCleanup(() => { isLast = false; });
    const plan = async (spot: number) => {
      const room = await ADDRESS.room(now, spot, desk.ask);
      if (!isLast) return;
      setPlanned(room.why === undefined ? { items: now, ...room, more: [] } : undefined);
      const more: number[] = [];
      if (room.why !== undefined || !("new" in now)) return;
      while (more.length + 1 < Math.min(now.new.quantity, SHOWN)) {
        const { at } = await desk.ask.freePlace(addressOf(more.at(-1) ?? room.at), now.new.channels, true);
        if (!isLast) return;
        if (!at) break;
        more.push(channelOf(at));
      }
      if (more.length > 0) setPlanned({ items: now, ...room, more });
    };
    plan(hand.chosenIn(ADDRESS) ?? ADDRESS.first).catch(failed);
  });

  return {
    picked, items, off, offQuantity, planned, quantity, setQuantity, group, setGroup, size, panel, fault, recent,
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
      const now = picked();
      if (now && now !== "panel") setRecent((was) => [now.type, ...was.filter((type) => !isSame(type, now.type))].slice(0, RECENT));
    },
    /** Puts them at the spot that he pressed last, else at the first free one. */
    add: () => { hand.land(ADDRESS, () => { const now = items(); return now && { items: now }; }).catch(failed); },
  };
}
