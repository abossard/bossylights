import { Show } from "solid-js";
import { Button } from "./Button.tsx";
import { offWith, type Off } from "./common.ts";

/** The button of one palette: a press gives the palette to the selected fixtures. A colour palette shows its colour before its name, and a position palette has none. */
export function PaletteButton(props: { name: string; colour?: string | undefined; off?: Off | undefined; onPress: () => void }) {
  return <Button size="small" label={props.name} before={<Show when={props.colour}>{(colour) => <i class="k-swatch" style={{ background: colour() }} aria-hidden="true" />}</Show>} {...offWith(props.off)} onPress={props.onPress} />;
}
