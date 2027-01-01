import { createEffect, createSignal, createUniqueId, For, onMount, Show, type JSX } from "solid-js";
import { lineUnder, neighbour, nextOpen, offSays, stopOf, type Pressable } from "./common.ts";
import { inDesk } from "./desk.ts";
import { keepInStrip } from "./strip.ts";

export interface PickOption {
  name: string;
  /** One line under the name: what it is, or what it reads right now. Cards show it. */
  sub?: string;
  /** Why this one cannot be picked. */
  off?: string;
  /** As `learn` of a control, for this option. */
  learn?: string;
  /** Something behind it has trouble: a red mark. */
  marked?: boolean;
  /** Tabs only: the programmer has a value for something behind it. A pink dot is at its right end. */
  programmed?: boolean;
  /** What it looks like, drawn above its name: a gobo, a slot of a colour wheel (`Disc`), an FX (`Preview`), a model. Pictures show it, cards and segments too where it is given. */
  picture?: () => JSX.Element;
}

/** A slot of a colour wheel as a picture: one colour, or two side by side for a split slot. */
export function Disc(props: { colours: readonly string[] }) {
  const fill = () => (props.colours.length > 1 ? `linear-gradient(90deg, ${props.colours[0] ?? "#000"} 50%, ${props.colours[1] ?? "#000"} 50%)` : (props.colours[0] ?? "#000"));
  return <i class="k-disc" style={{ background: fill() }} />;
}

/**
 * | kind     | is                                          | used where                               |
 * |----------|---------------------------------------------|------------------------------------------|
 * | tabs     | all visible, the picked one a paper slab    | the workspaces, pages of a surface       |
 * | segments | one outlined group, the picked one filled   | two to five short words                  |
 * | cards    | each a box with a name and a line           | options that need a line of explanation  |
 * | pictures | each a drawing with its name under it       | things known by their look: gobos, the slots of a colour wheel, FX      |
 * | list     | the picked one alone, the others open below | many options, or little room             |
 *
 * Tabs that do not fit in a line scroll sideways, the picked one stays in view. `after` puts one action behind them. Tabs that are the content of a view fill its width as a grid.
 */
export type PickerKind = "tabs" | "segments" | "cards" | "pictures" | "list";

export interface PickerProps extends Pressable {
  kind: PickerKind;
  /** What is chosen. It shows above the choices. Tabs do not show it: the view that they are in, or their place, names them. */
  label: string;
  options: readonly PickOption[];
  picked: string;
  /** Cards only: a line under the label. */
  sub?: string | undefined;
  /** The programmer holds the picked one: it has a pink mark in its corner. */
  held?: boolean;
  /** A choice that plays picks on the way down. Every other one on the way up. A list always picks on the way up. */
  fires?: "down" | "up";
  /** Tabs only: one action after the last tab, as "Add page". It is a button, never a tab. */
  after?: { label: string; onPress: () => void };
  onPick: (name: string) => void;
}

/** Plain names as options. */
export const named = (names: readonly string[]): PickOption[] => names.map((name) => ({ name }));

/** One of a few. Arrows move and pick. An option that is off says why, a picker that is off says why under it. */
export function Picker(given: PickerProps) {
  const props = inDesk(given);
  const open = () => (props.off === undefined ? props.options.filter((o) => o.off === undefined).map((o) => o.name) : []);
  return (
    <Show when={props.kind !== "list"} fallback={<List {...props} open={open()} />}>
      <Group {...props} open={open()} />
    </Show>
  );
}

type Inner = PickerProps & { open: readonly string[] };

/** Tabs, segments and cards: every option is on screen. */
function Group(props: Inner) {
  const tabs = () => props.kind === "tabs";
  const reason = createUniqueId();
  // Tabs and segments have no room in an option: why one is off stands once under the group, with its name.
  // A picker that is off says only its own reason.
  const lineOf = (o: PickOption) => (props.off === undefined && (props.kind === "tabs" || props.kind === "segments") && o.off ? `${o.name}: ${o.off}` : undefined);
  const names = () => props.options.map((o) => o.name);
  const stop = () => stopOf(names(), props.open, props.picked);
  const isOpen = (o: PickOption) => props.open.includes(o.name);
  /** Why an option is off, by the id of its line: the picker's own reason, else the option's. */
  const describedBy = (o: PickOption, at: number) => {
    if (props.off !== undefined) return typeof props.off === "string" ? `${reason}-off` : props.off.by;
    if (o.off === undefined) return undefined;
    return lineOf(o) === undefined ? `${reason}-in-${at}` : `${reason}-${at}`;
  };
  const key = (e: KeyboardEvent & { currentTarget: HTMLElement }) => {
    // The arrows go on from the option with the focus: it may be off, or another than the picked one (#374).
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>(":scope > .k-pick-opt")];
    const focused = all.findIndex((el) => el === document.activeElement);
    const next = nextOpen(names(), props.open, names()[focused] ?? props.picked, e.key);
    if (next === undefined) return;
    e.preventDefault();
    props.onPick(next);
    // The picked option takes the focus: the next arrow goes on from there.
    all[names().indexOf(next)]?.focus();
  };
  return (
    <div class="k-pick-wrap">
      <Show when={!tabs()}>
        <span class="k-field-label" aria-hidden="true">
          {props.label}
        </span>
      </Show>
      <Show when={props.sub}>{(line) => <span class="k-sub">{line()}</span>}</Show>
      {/* the group and the action after it on one line, the reasons under them */}
      <div class="k-pick-row">
        <div class="k-pick" data-kind={props.kind} classList={{ "is-off": props.off !== undefined }} role={tabs() ? "tablist" : "radiogroup"} aria-label={props.label} onKeyDown={key}>
          {/* One button for each name: a new list with the same names keeps the button, and with it the frame of the keyboard. */}
          <For each={names()}>
            {(name, at) => {
              // By name, not by place: an effect of a removed button can run 1 more time with the shorter list (t301).
              const option = (): PickOption => props.options.find((o) => o.name === name) ?? { name };
              return (
                <button
                  type="button"
                  class="k-pick-opt"
                  role={tabs() ? "tab" : "radio"}
                  aria-selected={tabs() ? name === props.picked : undefined}
                  aria-checked={tabs() ? undefined : name === props.picked}
                  tabindex={name === stop() ? 0 : -1}
                  ref={(el) => createEffect(() => tabs() && name === props.picked && keepInStrip(el))}
                  aria-disabled={isOpen(option()) ? undefined : "true"}
                  aria-describedby={describedBy(option(), at())}
                  data-learn={option().learn}
                  onPointerDown={(e) => isOpen(option()) && props.fires === "down" && e.button === 0 && props.onPick(name)}
                  // A click with no pointer behind it (detail 0) is Enter or Space.
                  onClick={(e) => isOpen(option()) && (props.fires !== "down" || e.detail === 0) && props.onPick(name)}
                >
                  <Show when={props.held && name === props.picked}>
                    <i class="k-held" data-testid="held" aria-hidden="true" />
                  </Show>
                  <Show when={option().picture}>
                    {(draw) => (
                      <span class="k-pick-picture" aria-hidden="true">
                        {draw()()}
                      </span>
                    )}
                  </Show>
                  <span class="k-label">{name}</span>
                  <Show when={props.kind === "cards" ? (option().off ?? option().sub) : props.kind === "pictures" ? option().off : undefined}>
                    {(line) => (
                      <Show when={option().off !== undefined} fallback={<span class="k-sub">{line()}</span>}>
                        <span class="k-reason" id={`${reason}-in-${at()}`} aria-hidden="true">
                          {line()}
                        </span>
                      </Show>
                    )}
                  </Show>
                  <Show when={option().programmed}>
                    <i class="k-pick-held" data-testid="held" aria-hidden="true" />
                  </Show>
                  <Show when={option().marked}>
                    <i class="k-pick-mark" role="img" aria-label="has an error" />
                  </Show>
                </button>
              );
            }}
          </For>
          <Show when={props.mapped}>
            <i class="k-mapped" aria-hidden="true" />
          </Show>
        </div>
        <Show when={tabs() ? props.after : undefined}>
          {(after) => (
            <button type="button" class="k-pick-after" {...offSays(props.off, `${reason}-off`)} onClick={() => props.off === undefined && after().onPress()}>
              {after().label}
            </button>
          )}
        </Show>
      </div>
      <For each={props.options}>
        {(option, at) => (
          <Show when={lineOf(option)}>
            {(line) => (
              <span class="k-reason" id={`${reason}-${at()}`}>
                {line()}
              </span>
            )}
          </Show>
        )}
      </For>
      <Show when={lineUnder(props.off)}>
        {(why) => (
          <span class="k-reason" id={`${reason}-off`}>
            {why()}
          </span>
        )}
      </Show>
    </div>
  );
}

/**
 * A list that opens in place, drawn by the kit and not by the system. The button keeps the focus:
 * Enter, Space or an arrow opens it, arrows move, Enter picks, Escape closes and changes nothing.
 * The part that scrolls around it shows the options when the list opens.
 */
function List(props: Inner) {
  const id = createUniqueId();
  // Open or not, and where the arrows are: the screen's own state, gone when the list closes.
  const [at, setAt] = createSignal<string>();
  const isOpen = () => at() !== undefined;
  const close = () => setAt(undefined);
  const off = () => props.off !== undefined;
  createEffect(() => off() && close());
  const pick = (name: string) => {
    close();
    if (name !== props.picked) props.onPick(name);
  };
  const key = (e: KeyboardEvent) => {
    if (off()) return;
    const now = at();
    if (now === undefined) {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      setAt(props.open.includes(props.picked) ? props.picked : props.open[0]);
      return;
    }
    if (e.key === "Escape" || e.key === "Tab") return close();
    e.preventDefault();
    if (e.key === "Enter" || e.key === " ") return pick(now);
    if (e.key === "Home") return setAt(props.open[0]);
    if (e.key === "End") return setAt(props.open.at(-1));
    const next = neighbour(props.open, now, e.key);
    if (next !== undefined) setAt(next);
  };
  return (
    <div class="k-field k-list" data-open={isOpen() ? "" : undefined} onFocusOut={(e) => e.currentTarget.contains(e.relatedTarget as Node | null) || close()}>
      <span class="k-field-label" id={`${id}-label`}>
        {props.label}
      </span>
      <div class="k-list-box">
        <button
          type="button"
          class="k-list-button"
          role="combobox"
          aria-haspopup="listbox"
          aria-autocomplete="none"
          aria-expanded={isOpen()}
          aria-controls={isOpen() ? `${id}-list` : undefined}
          aria-labelledby={`${id}-label ${id}-value`}
          aria-activedescendant={isOpen() ? `${id}-${props.options.findIndex((o) => o.name === at())}` : undefined}
          {...offSays(props.off, `${id}-off`)}
          onClick={(e) => {
            if (off()) return;
            // WebKit gives a button no keyboard on a click. Without it, the list does not close when another one opens.
            e.currentTarget.focus();
            if (isOpen()) close();
            else setAt(props.open.includes(props.picked) ? props.picked : (props.open[0] ?? props.picked));
          }}
          onKeyDown={key}
        >
          <span class="k-label" id={`${id}-value`}>
            {props.picked}
          </span>
          <i class="k-chevron" aria-hidden="true" />
          <Show when={props.mapped}>
            <i class="k-mapped" aria-hidden="true" />
          </Show>
        </button>
        <Show when={isOpen()}>
          <div ref={(options) => onMount(() => options.scrollIntoView({ block: "nearest" }))} class="k-list-options" id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`}>
            {/* One row for each name: a new list with the same names keeps the row under the finger, else the browser sends no click. */}
            <For each={props.options.map((o) => o.name)}>
              {(name, i) => {
                const option = () => props.options.find((o) => o.name === name);
                const isOff = () => option()?.off !== undefined;
                return (
                  <div
                    class="k-list-opt"
                    classList={{ "is-at": name === at(), "is-off": isOff() }}
                    id={`${id}-${i()}`}
                    role="option"
                    aria-selected={name === props.picked}
                    aria-disabled={isOff()}
                    // The press must not take the focus from the button: the list would close before the pick.
                    onPointerDown={(e) => e.preventDefault()}
                    onPointerMove={() => isOff() || setAt(name)}
                    onClick={() => isOff() || pick(name)}
                  >
                    <span class="k-label">{name}</span>
                    <Show when={option()?.off ?? option()?.sub}>{(line) => <span class={isOff() ? "k-reason" : "k-sub"}>{line()}</span>}</Show>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>
      </div>
      <Show when={lineUnder(props.off)}>
        {(reason) => (
          <span class="k-reason" id={`${id}-off`}>
            {reason()}
          </span>
        )}
      </Show>
    </div>
  );
}
