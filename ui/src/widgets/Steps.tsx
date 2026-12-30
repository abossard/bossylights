import { Button } from "../kit/index";

/** A small whole number, 1 or higher, between a button for 1 less and a button for 1 more. `less` and `more`: the names of the buttons. The engine refuses a number that does not fit. */
export function Steps(props: { label: string; value: number; less?: string; more?: string; onStep: (next: number) => void }) {
  const of = () => props.label.toLowerCase();
  return (
    <div class="s-steps" role="group" aria-label={props.label}>
      <span>{props.label}</span>
      <Button local label={props.less ?? `Fewer ${of()}`} off={props.value <= 1 ? "1 is the lowest number" : undefined} glyph="−" onPress={() => props.onStep(props.value - 1)} />
      <b>{props.value}</b>
      <Button local label={props.more ?? `More ${of()}`} glyph="+" onPress={() => props.onStep(props.value + 1)} />
    </div>
  );
}
