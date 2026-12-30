import { onMount, Show } from "solid-js";
import { Field, rangeFault, readNumber } from "../kit/index";
import { useInside } from "./store";

/** The field over a slider while he types a number for it. Enter gives the number. */
export function SliderNumber() {
  const { frame, giveNumber, setSlider, slider } = useInside();
  return (
    <Show when={slider()}>
      {(of) => {
        const { left, top } = of().getBoundingClientRect();
        const { clientWidth, clientHeight } = document.body;
        const most = Number(of().ariaValueMax);
        let box: HTMLDivElement | undefined;
        onMount(() => frame.go(box!.querySelector("input") ?? undefined));
        return (
          <div class="f-over f-slider-number" style={{ "--left": left / clientWidth, "--top": top / clientHeight }} ref={(element) => { box = element; }} onFocusOut={() => setSlider(undefined)}>
            <b>{of().ariaLabel}</b>
            <Field kind="text" label="Type a number" saves="enter" value="" refuse={(text) => rangeFault(text, { least: 0, most, whole: true })} onText={(text) => giveNumber(readNumber(text)!)} />
          </div>
        );
      }}
    </Show>
  );
}
