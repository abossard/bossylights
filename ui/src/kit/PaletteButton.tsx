import { Show } from "solid-js";
import { Button } from "./Button.tsx";
import { offWith, type Off } from "./common.ts";

/** The button of one palette: a press gives the palette to the selected fixtures. A colour palette shows its colour before its name, and a position palette has none. */
export function PaletteButton(props: { name: string; colour?: string | undefined; off?: Off | undefined; onPress: () => void }) {
  // Made 1 time: the button reads its properties again with each change of `off`.
  const swatch = <Show when={props.colour}>{(colour) => <i class="k-swatch" style={{ background: colour() }} aria-hidden="true" />}</Show>;
  return <Button label={props.name} before={swatch} {...offWith(props.off)} onPress={props.onPress} />;
}
