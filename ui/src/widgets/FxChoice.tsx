import { named, Picker } from "../kit/index";

/** The most letters of the names that 2 lines of buttons have room for. */
const LINE = 48;

/** A choice of 1 of the values of `of`, by their names: buttons while there is room for all of them, else a list. */
export function FxChoice<T extends string | number | null>(props: { label: string; of: Record<string, T>; now: T; onPick: (value: T) => void }) {
  const names = () => Object.keys(props.of);
  return (
    <div class="x-row">
      <Picker kind={names().join("").length + names().length * 3 <= LINE ? "cards" : "list"} label={props.label} options={named(names())} picked={names().find((name) => props.of[name] === props.now) ?? ""}
        onPick={(name) => { const value = props.of[name]; if (value !== undefined) props.onPick(value); }} />
    </div>
  );
}
