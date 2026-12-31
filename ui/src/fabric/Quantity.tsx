import { Show } from "solid-js";
import { Button, Field } from "../kit/index";
import { MOST } from "./adding";
import { addressFault } from "./channels";
import { useInside } from "./store";

/** How many new fixtures Add and Place give. While he holds something until he presses a spot, he can type the address here in place of the press. */
export function Quantity() {
  const { address, failed, frame, offQuantity, quantity, setQuantity, waits } = useInside();
  let box: HTMLDivElement | undefined;
  const put = async () => {
    if (await address.put()) return frame.back();
    box!.querySelector("input")?.select();
  };
  /** Each letter of the address shows on the button where the press puts them. The other field is hidden while they wait. */
  const typed = (event: Event) => { if (waits()) address.type((event.target as HTMLInputElement).value); };
  /** Why there is no place at the typed address or after it. */
  const why = () => { const now = address.room(); return now && "why" in now ? now.why : undefined; };
  const by = (more: number) => setQuantity(String(Math.max(1, Math.min(MOST, (Number(quantity()) || 1) + more))));
  return (
    <div class="f-digits" data-digits="" ref={(element) => { box = element; }} onInput={typed} onKeyDown={(event) => { if (event.key === "Escape") address.type(""); }}>
      <Show when={waits()}>
        <span>Address</span>
        <Field kind="text" label="New address" saves="enter" value="" placeholder="1/100" fault={why()} refuse={(text) => addressFault(text, address.universe())} onText={() => { put().catch(failed); }} />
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
