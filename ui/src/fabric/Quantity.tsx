import { Show } from "solid-js";
import { Button, Field } from "../kit/index";
import { MOST } from "./adding";
import { ADDRESS } from "./address";
import { addressFault, channelIn } from "./channels";
import { useInside } from "./store";

/** How many new fixtures Add and Place give. While he holds something until he presses a spot, he can type the address here in place of the press. */
export function Quantity() {
  const { failed, frame, hand, quantity, say, setQuantity, waits } = useInside();
  let box: HTMLDivElement | undefined;
  const type = async (text: string) => {
    const channel = channelIn(text);
    if (channel === undefined) say(addressFault(text));
    else if (await hand.type(ADDRESS, channel)) return frame.back();
    box!.querySelector("input")?.select();
  };
  const by = (more: number) => setQuantity(String(Math.max(1, Math.min(MOST, (Number(quantity()) || 1) + more))));
  return (
    <div class="f-digits" data-digits="" ref={(element) => { box = element; }}>
      <Show when={waits()}>
        <span>Address</span>
        <Field kind="text" label="New address" saves="enter" value="" placeholder="1/100" onText={(text) => { type(text).catch(failed); }} />
      </Show>
      {/* It stays on the page, so the frame can come back to it. */}
      <div hidden={waits() !== undefined}>
        <Button label="1 less" glyph="−" onPress={() => by(-1)} />
        <Field kind="text" label="Quantity" saves="each letter" clears value={quantity()} onText={setQuantity} />
        <Button label="1 more" glyph="+" onPress={() => by(1)} />
      </div>
    </div>
  );
}
