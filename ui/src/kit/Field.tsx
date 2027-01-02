import { createRenderEffect, createSignal, createUniqueId, onCleanup, Show } from "solid-js";
import { Button } from "./Button.tsx";
import { CLEAN, fieldStep, judge, type FieldEvent, type FieldState } from "./editing.ts";
import { lineUnder, offSays, offWith, saidOnce, selectAll, type Pressable } from "./common.ts";
import { inDesk } from "./desk.ts";
import { rangeFault, readNumber } from "./number.ts";
import { Status } from "./Status.tsx";

interface Shared extends Pressable {
  label: string;
  /** The value as it reads: the text, or "1 beat", "A 17". */
  value: string;
}

export interface TextProps extends Shared {
  /**
   * | kind   | sends                                                    |
   * |--------|----------------------------------------------------------|
   * | text   | on Enter. Escape puts the old text back                  |
   * | number | as text, a number from `least` to `most`. A comma works   |
   * | search | with every letter                                        |
   */
  kind: "text" | "number" | "search";
  placeholder?: string;
  /** The range of a number: a text that is no number of it is refused. A number is whole. */
  least?: number;
  most?: number;
  /** A number can have a fraction. */
  decimals?: boolean;
  /** Why a text does not fit: a calculation, undefined when it fits. A refused text is never sent and the old value stays. */
  refuse?: (text: string) => string | undefined;
  /** Why the value of now does not fit, for a text that the owner of the field keeps also when it is wrong. */
  fault?: string | undefined;
  /**
   * `enter or leave`: leaving the field saves too, as Enter does. Leaving with a text that is refused puts the old one back, either way.
   * `enter`: leaving keeps a text that fits as it is, not saved, and says so under the field. An empty one puts the old one back.
   * `each letter`: each letter that gives a text that fits saves it, as Enter does. Leaving saves too.
   */
  saves?: "enter" | "enter or leave" | "each letter";
  /** A text as the value reads: a calculation, for a value that has more than one text. It gets only a text that `refuse` lets through. A text that gives the value of now changes nothing. */
  reads?: (text: string) => string;
  /** An empty text is a text that fits: it clears the value and is sent. Else an empty text puts the old value back. */
  clears?: boolean;
  /** Takes the text. When only the engine knows whether it fits, the answer is why it does not: then the field refuses it as with `refuse`. */
  onText: ((text: string) => void) | ((text: string) => Promise<string | undefined>);
  /** Hears why the text that he left does not fit. Left out: the reason stands under the field. */
  onRefused?: (why: string) => void;
  /** He is done with the field: the text is taken, or he left it or pressed Escape. `entered`: Enter took the text. */
  onDone?: (entered?: boolean) => void;
}

export interface StepsProps extends Shared {
  /** A value between two buttons: one step less, one step more. */
  kind: "steps";
  /** The words on the two buttons. */
  less: string;
  more: string;
  /** Why a side cannot go further. */
  lessOff?: string;
  moreOff?: string;
  onStep: (by: -1 | 1) => void;
}

export type FieldProps = TextProps | StepsProps;

/** A value given in words or in steps, with its label above. 44 px high. */
export function Field(given: FieldProps) {
  const props = inDesk(given);
  const reason = createUniqueId();
  return (
    <Show when={props.kind === "steps" ? props : undefined} fallback={<Text {...(props as TextProps)} />}>
      {(steps) => {
        const reasons = () => saidOnce([lineUnder(steps().off, steps().lessOff), lineUnder(steps().off, steps().moreOff)]);
        /** A line outside says why the whole row is off (#433). */
        const outside = () => { const off = steps().off; return typeof off === "object" ? off.by : undefined; };
        return (
          // The reason stands once, under the row: never in a button, where it would grow it.
          <div class="k-steps" role="group" aria-label={steps().label} aria-describedby={outside() ?? (reasons().length ? reason : undefined)}>
            <div class="k-steps-row">
              <Button local label={steps().less} {...offWith(steps().off ?? steps().lessOff)} onPress={() => steps().onStep(-1)} />
              <Status kind="value" name={steps().label} label={steps().value} />
              <Button local label={steps().more} {...offWith(steps().off ?? steps().moreOff)} onPress={() => steps().onStep(1)} />
            </div>
            <Show when={reasons().length}>
              <span class="k-reason" id={reason}>
                {reasons().join(". ")}
              </span>
            </Show>
          </div>
        );
      }}
    </Show>
  );
}

/** What a field that saves only on Enter says when it is left with a text that is not saved. */
const NOT_SAVED = "Not saved · Enter: save";

/**
 * A text field. Enter saves, Escape puts the old value back. An empty field keeps the old value, unless the field `clears`.
 * A text that does not fit is refused: nothing is sent, the reason stands under the field, the old value stays.
 * Text on screen is the value or says it is not saved: it never differs from the value unsaid.
 */
function Text(props: TextProps) {
  const reason = createUniqueId();
  const off = () => props.off !== undefined;
  // What the field says under itself: the field's own state, gone with the next letter.
  const [state, setState] = createSignal<FieldState>(CLEAN);
  const refused = () => {
    const now = state();
    return now.is === "refused" ? now.reason : undefined;
  };
  const reasonOf = () => refused() ?? props.fault;
  const on = (input: HTMLInputElement, event: FieldEvent) => {
    const [next, effect] = fieldStep(state(), event);
    const left = event.is === "leave" && next.is === "refused" && props.onRefused !== undefined;
    setState(left ? CLEAN : next);
    if (effect.is === "putBack") input.value = props.value;
    if (left) props.onRefused?.(next.reason);
    const waits = effect.is === "send" && send(input, effect.text);
    if (event.is === "leave" || event.is === "escape") props.onDone?.();
    if (event.is === "enter" && next.is === "clean" && !waits) taken(input);
  };
  /** Enter took the text. Then the field lets go of the keyboard, as in the mockup, so ⌘Z takes the change back. */
  let letsGo = false;
  const taken = (input: HTMLInputElement) => {
    if (props.onDone) return props.onDone(true);
    letsGo = true;
    input.blur();
    letsGo = false;
  };
  /** A reason that comes below the edge of a panel scrolls into view. */
  const shownWhenRefused = (line: HTMLElement) => { if (refused() !== undefined) queueMicrotask(() => line.scrollIntoView({ block: "nearest" })); };
  /** The text that waits for an answer. */
  let asked: string | undefined;
  /** Gives the text out. True: the answer comes later. */
  const send = (input: HTMLInputElement, text: string) => {
    if (text === asked) return true;
    const answer = props.onText(text);
    if (!(answer instanceof Promise)) return false;
    asked = text;
    void answer.then((why) => {
      asked = undefined;
      const isIn = document.activeElement === input;
      // He typed on, so the answer is about an old text. The field can also show the new value already, which is another text: a name gets its number.
      if (isIn && input.value.trim() !== text && input.value !== props.value) return;
      if (why === undefined) return isIn && taken(input);
      if (isIn) return setState({ is: "refused", reason: why });
      input.value = props.value;
      if (props.onRefused) props.onRefused(why);
      else setState({ is: "refused", reason: why });
    });
    return true;
  };
  /** The text as the value reads: a number has a point. */
  const fitted = (text: string) => {
    if (props.reads) return props.refuse?.(text.trim()) === undefined ? props.reads(text) : text;
    const number = props.kind === "number" ? readNumber(text) : undefined;
    return number === undefined ? text : String(number);
  };
  const refusal = (text: string) => props.refuse?.(text) ?? (props.kind === "number" ? rangeFault(text, { least: props.least, most: props.most, whole: !props.decimals }) : undefined);
  const judged = (input: HTMLInputElement) => judge(fitted(input.value), props.value, refusal, props.clears);
  const key = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    // Off, Enter must not submit a form around it either: aria-disabled does not stop that, as disabled did.
    if (off() && e.key === "Enter") e.preventDefault();
    if (off()) return;
    // The browser empties the search too, but it says so only while the field has the keyboard.
    if (props.kind === "search") {
      if (e.key === "Escape") void props.onText("");
      return;
    }
    if (e.key === "Enter") on(e.currentTarget, { is: "enter", text: judged(e.currentTarget) });
    if (e.key === "Escape") on(e.currentTarget, { is: "escape" });
  };
  /** The first press into the field selects its text, so he can type the new one, also when the desk opened the field. After a press or a key, a press puts the cursor. */
  let isUsed = false;
  const pressed = (e: MouseEvent & { currentTarget: HTMLInputElement }) => {
    if (!isUsed && props.kind !== "search") {
      if (e.currentTarget.selectionStart === e.currentTarget.selectionEnd) selectAll(e.currentTarget);
      // The browser would remove a selection that the press is in.
      e.preventDefault();
    }
    isUsed = true;
  };
  // A field that goes from the page loses the focus in some browsers. That is not leaving: it saves nothing.
  let gone = false;
  onCleanup(() => { gone = true; });
  // Leaving saves where it says so. Elsewhere a text that does not fit is refused on leaving too: it is never kept unsaid.
  const leave = (e: FocusEvent & { currentTarget: HTMLInputElement }) => {
    isUsed = false;
    // Enter sent the text already. The value of now can still be the old one, so it must not go a second time.
    if (gone || letsGo || off() || props.kind === "search") return;
    const why = refused();
    on(e.currentTarget, { is: "leave", text: why === undefined ? judged(e.currentTarget) : { is: "refused", reason: why }, saves: props.saves === "enter or leave" || props.saves === "each letter" });
  };
  /**
   * The input shows each new value. The same value in a new picture of the engine is not a new one, so a text that is not saved stays.
   * A text that gives the new value stays as the operator typed it, with a space at its end too: the next word can come after it. Spaces with no word go.
   * A text that is selected stays selected when the value changes: the desk gives a new cue its name after the field opens, and the operator types over it.
   */
  const shows = (input: HTMLInputElement) =>
    createRenderEffect<string | undefined>((shown) => {
      const { value } = props;
      if (value !== shown && (value === "" || input.value.trim() !== value)) {
        const isSelected = document.activeElement === input && input.selectionStart === 0 && input.selectionEnd === input.value.length;
        input.value = value;
        if (isSelected) selectAll(input);
      }
      return value;
    });
  return (
    <label class="k-field" classList={{ "is-refused": reasonOf() !== undefined }}>
      <span class="k-field-label">{props.label}</span>
      <input
        class="k-input"
        ref={shows}
        type={props.kind === "search" ? "search" : "text"}
        inputMode={props.kind === "number" ? "decimal" : undefined}
        placeholder={props.placeholder ?? ""}
        readOnly={off()}
        // The line under the field is in the same label: it describes the field, and the name of the field stays.
        aria-label={props.label}
        {...(off() || reasonOf() === undefined ? offSays(props.off, reason) : { "aria-describedby": reason })}
        aria-invalid={reasonOf() !== undefined}
        onInput={(e) => {
          // Off, nothing changes it: the clear cross of a search may still fire.
          if (off()) {
            e.currentTarget.value = props.value;
            return;
          }
          if (props.kind === "search") void props.onText(e.currentTarget.value);
          on(e.currentTarget, props.saves === "each letter" ? { is: "letter", text: judged(e.currentTarget) } : { is: "typed" });
        }}
        onKeyDown={(e) => { isUsed = true; key(e); }}
        onMouseUp={pressed}
        onBlur={leave}
      />
      <Show when={lineUnder(props.off, reasonOf())} fallback={<Show when={state().is === "unsaved"}><span class="k-sub k-unsaved">{NOT_SAVED}</span></Show>}>
        {(line) => (
          <span class="k-reason" id={reason} aria-hidden={off() ? "true" : undefined} ref={shownWhenRefused}>
            {line()}
          </span>
        )}
      </Show>
    </label>
  );
}
