// What Add and Place give: the fixture type and the mode that he selected in the library, how many, and where they would go now.
import { createEffect, createMemo, createSignal, onCleanup, type Accessor } from "solid-js";
import { ADDRESS } from "./address";
import type { Ask, DeskHand, Ghost } from "./hand";
import type { FixtureType, Items } from "./things";

/** The type that he selected, and the place of its mode in `modes`. */
export interface Picked {
  type: FixtureType;
  mode: number;
}
export const isSame = (a: FixtureType, b: FixtureType) => a.maker === b.maker && a.model === b.model;

export const MOST = 999;

/** `isUsed`: the actions work on the type, and not on fixtures of the show. `patch` is another list after each change of the patch. */
export function createAdding(desk: { hand: DeskHand; ask: Ask; isUsed: Accessor<boolean>; patch: Accessor<unknown>; failed: (error: unknown) => void }) {
  const { hand, failed } = desk;
  const [picked, setPicked] = createSignal<Picked>();
  /** The text in the field Quantity. */
  const [quantity, setQuantity] = createSignal("1");
  /** Why he cannot add something now. */
  const off = () => (!picked() ? "Select a type in the library" : /^[1-9]\d{0,2}$/.test(quantity()) ? undefined : `Type a quantity from 1 to ${MOST}`);
  const items = createMemo((): Items | undefined => {
    const now = picked();
    const mode = now?.type.modes[now.mode];
    if (!now || !mode || off() !== undefined) return undefined;
    const { maker, model } = now.type;
    return { new: { kind: "Fixture", maker, model, mode: mode.name, channels: mode.channels, quantity: Number(quantity()) } };
  });

  /** Where Add would put the first one now. The answer for an older type, spot or patch is thrown away. */
  const [planned, setPlanned] = createSignal<Ghost<number>>();
  createEffect(() => {
    desk.patch();
    const now = desk.isUsed() && hand.isEmpty() ? items() : undefined;
    if (!now) {
      setPlanned(undefined);
      return;
    }
    let isLast = true;
    onCleanup(() => { isLast = false; });
    ADDRESS.room(now, hand.chosenIn(ADDRESS) ?? ADDRESS.first, desk.ask).then((room) => { if (isLast) setPlanned(room.why === undefined ? { items: now, ...room } : undefined); }, failed);
  });

  return {
    picked, items, off, planned, quantity, setQuantity,
    /** The mode that he selected stays until he selects another type. Then it is the one that the engine proposes. */
    pick: (type: FixtureType, mode?: number) => setPicked((was) => ({ type, mode: mode ?? (was && isSame(was.type, type) ? was.mode : type.mode) })),
    /** Puts them at the spot that he pressed last, else at the first free one. */
    add: () => { hand.land(ADDRESS, () => { const now = items(); return now && { items: now }; }).catch(failed); },
  };
}
