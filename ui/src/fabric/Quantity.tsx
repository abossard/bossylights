import { Show } from "solid-js";
import { Button, Field } from "../kit/index";
import { MOST } from "./adding";
import { ADDRESS, lowest } from "./address";
import { addressFault, channelIn, universeOf } from "./channels";
import { useInside } from "./store";
import { refsOf } from "./things";

/** How many new fixtures Add and Place give. While he holds something until he presses a spot, he can type the address here in place of the press. */
export function Quantity() {
  const { failed, frame, get, hand, offQuantity, quantity, setQuantity, waits } = useInside();
  let box: HTMLDivElement | undefined;
  /** A channel alone is in the universe of the first fixture that he holds, as in its address cell. New fixtures: universe 1. */
  const universe = () => { const items = hand.waits(); const held = items && refsOf(items); return held ? universeOf(lowest(held, get)) : 1; };
  const type = async (text: string) => {
    if (await hand.type(ADDRESS, channelIn(text, universe())!)) return frame.back();
    box!.querySelector("input")?.select();
  };
  const by = (more: number) => setQuantity(String(Math.max(1, Math.min(MOST, (Number(quantity()) || 1) + more))));
  return (
    <div class="f-digits" data-digits="" ref={(element) => { box = element; }}>
      <Show when={waits()}>
        <span>Address</span>
        <Field kind="text" label="New address" saves="enter" value="" placeholder="1/100" refuse={(text) => addressFault(text, universe())} onText={(text) => { type(text).catch(failed); }} />
      </Show>
      {/* It stays on the page, so the frame can come back to it. */}
      <div hidden={waits() !== undefined}>
        <Button label="1 less" glyph="−" onPress={() => by(-1)} />
        <Field kind="text" label="Quantity" saves="each letter" clears value={quantity()} fault={quantity() === "" ? undefined : offQuantity()} onText={setQuantity} />
        <Button label="1 more" glyph="+" onPress={() => by(1)} />
      </div>
    </div>
  );
}
