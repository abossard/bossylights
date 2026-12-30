import { mergeProps } from "solid-js";
import { Button, type ButtonProps, type Colour } from "../kit/index";

/** The id of the line that shows what the window says. */
export const SAID = "said";

/** A button of the desk. With `on` it is a switch. While it is off, a press on it also comes to `onPress`, so that the window says why. */
export function Press(props: { label: string; sub: string; colour?: Colour; filled?: boolean; off?: string | undefined; on?: boolean | undefined; onPress: () => void }) {
  const button = mergeProps(props, {
    // The name of the button is its label alone, without its key.
    get says() { return props.label; },
    get off() { return props.off === undefined ? undefined : { by: SAID }; },
    get kind() { return props.on === undefined ? "action" : "toggle"; },
    get state() { return props.on ? "on" : "off"; },
  }) as ButtonProps;
  return (
    <span class="f-press" onClick={() => props.off !== undefined && props.onPress()}>
      <Button {...button} />
    </span>
  );
}
