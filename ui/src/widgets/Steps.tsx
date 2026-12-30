import { Button } from "../kit/index";

/** A small whole number between a button for 1 less and a button for 1 more. The engine refuses a number that does not fit. */
export function Steps(props: { label: string; value: number; onStep: (next: number) => void }) {
  const of = () => props.label.toLowerCase();
  return (
    <div class="s-steps" role="group" aria-label={props.label}>
      <span>{props.label}</span>
      <Button local label={`Fewer ${of()}`} glyph="−" onPress={() => props.onStep(props.value - 1)} />
      <b>{props.value}</b>
      <Button local label={`More ${of()}`} glyph="+" onPress={() => props.onStep(props.value + 1)} />
    </div>
  );
}
