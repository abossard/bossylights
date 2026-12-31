// The keyboard of the desk, and what a press with the mouse does to the frame: 1 listener for each, and 1 table.
import { createSignal, onCleanup, type Accessor } from "solid-js";
import { dropLetters, giveLetters, holdsKey } from "./ahead";
import { listen, type Guard } from "./drag";
import type { Edit } from "./edit";
import { OPEN_KEY, SETTINGS_KEY } from "./files";
import { createFrame, isField, isOption, isSearch, isSlider, OPTION, type Way } from "./frame";
import type { DeskHand } from "./hand";
import type { Layouts } from "./layouts";
import type { ActionRow, Goal, Subject, Tables } from "./tables";
import type { Act } from "./things";

/** The key of each act, as the desk shows it. It works in each layout, also when no widget for it is there. */
export const KEYS = { Blackout: "⌘B", Go: "Space", Release: "⌘⌫", "Stop all": "⌘.", Tap: "T", Undo: "⌘Z", Redo: "⇧⌘Z" } as const satisfies Partial<Record<Act, string>>;
const ACT_OF: ReadonlyMap<string, Act> = new Map(Object.entries(KEYS).map(([act, key]) => [key, act as Act]));
const ENTER = "⏎";

/** The box of the number field on the line of actions. */
const DIGITS = "[data-digits]";
/** It takes words too, for example "20 to 80" or "Gobo 5": a letter is then no command. */
const WORDS_TOO = '[data-digits="text"]';
const SIGNS: Record<string, string> = { Backspace: "⌫", Delete: "⌫", Escape: "Esc", Enter: ENTER, " ": "Space", Home: "Home", PageUp: "Page Up", PageDown: "Page Down" };
/** The name of a pressed key, for example "⌘B" or "M". Shift is in it only with Command and a letter. */
/** The key of an action now: the widget that leads the layout has its keys first. */
export const keyOf = (row: ActionRow, leading: readonly ActionRow[]) => (row.besideLead !== undefined && leading.some((each) => each.name !== row.name && each.key === row.key) ? row.besideLead : row.key);
const nameOf = ({ key, metaKey, shiftKey }: KeyboardEvent): string => `${metaKey && shiftKey && /^[a-z]$/i.test(key) ? "⇧" : ""}${metaKey ? "⌘" : ""}${SIGNS[key] ?? key.toUpperCase()}`;
const ARROW_SIGNS: Record<string, string> = { ARROWLEFT: "←", ARROWRIGHT: "→", ARROWUP: "↑", ARROWDOWN: "↓" };
const ARROWS: Record<string, Way> = { ARROWLEFT: { axis: "across", sign: -1 }, ARROWRIGHT: { axis: "across", sign: 1 }, ARROWUP: { axis: "down", sign: -1 }, ARROWDOWN: { axis: "down", sign: 1 } };

/** The keys that also work while he types a text. The number field takes no letters, so they are commands there, and Release works. */
const IN_TEXT = /^⌘[1-9BKO.,]$/;
const IN_DIGITS = /^(⌘[1-9BKO.,⌫]|[A-Z])$/;
/** In a field where he typed nothing, these are for the show. After Record the name field is open, and 1 press takes the cue back. */
const UNTYPED: readonly string[] = [KEYS.Undo, KEYS.Redo];

/**
 * | Key                | What it does                                                                                                   |
 * |--------------------|----------------------------------------------------------------------------------------------------------------|
 * | Tab, Shift and Tab | the frame goes to the next field of the part, else to the next part                                            |
 * | an arrow           | the frame goes to the nearest thing, and a thing of a list is then selected. In a text it moves the caret first |
 * |                    | In a pad or a colour wheel, after a press or Enter, it moves the point, and with Shift 10 times as far         |
 * |                    | On a slider, an arrow along it changes the value, with Shift by 10 steps. An arrow across it moves the frame   |
 * | a digit            | goes into the address of the selected fixtures, else into the number field on the line of actions. On a slider, it goes into a field over it |
 * | Enter              | in a search and on a type: goes to the number field. There it adds. On a thing of the show: goes to its name. Else the browser presses what has the frame |
 * |                    | In Columns and Rows of a new pixel panel: adds it |
 * |                    | An action of its own widgets with the key Enter runs on a thing of a list, and also with no frame               |
 * | Escape             | ends what waits: the menu File, Edit layout, a list, or what he holds. With none, nothing is selected. A field gives its old text back and loses the frame |
 * | Space              | Go, also while a button has the frame. In a text it types a space                                              |
 * | Command A          | selects each thing of the list where he works                                                                  |
 * | Command K          | goes to the search, and opens it when it is collapsed                                                          |
 * | Command O          | opens the menu File. An arrow then goes through it, and Escape gives the frame back                              |
 * | Command comma      | opens the dialog Settings                                                                                      |
 * | each other key     | an act (`KEYS`), an action of the line, or what Edit layout and the layouts use                                |
 *
 * While a dialog is open, the keys do nothing behind it: only Blackout, Command O, Command comma, Tab, the arrows and Escape work, and the browser gives Enter and a text to the dialog.
 * After a press that makes a thing and opens its name, the letters wait for the name field (`ahead.ts`).
 * The frame is the focus of the browser. `next` hears each press, and `guarded` hears a fault. Only Tab and the arrows repeat while he holds them down.
 */
export function createKeys(desk: {
  tables: Tables; layouts: Layouts; edit: Edit; hand: DeskHand;
  /** The actions on the line, and those of the widget that leads the layout. */
  actions: Accessor<readonly ActionRow[]>; leading: Accessor<readonly ActionRow[]>; subject: Accessor<Subject>; offOf: (row: ActionRow) => string | undefined; run: (row: ActionRow) => void; act: (act: Act) => void;
  selectNone: () => void; selectAll: () => void;
  /** The widget whose actions are on the line. */
  main: Accessor<string | undefined>;
  files: { isOpen: Accessor<boolean>; setOpen: (open: boolean) => void };
  settings: { isOpen: Accessor<boolean>; setOpen: (open: boolean) => void };
  /** Closes the start view. It answers whether it was open. */
  closeStart: () => boolean;
  /** What waits for its second press on the line of actions. */
  asked: Accessor<unknown>;
  next: () => void; guarded: Guard;
}) {
  const { edit, hand, run } = desk;
  const frame = createFrame(desk.main);
  const numberField = () => document.querySelector<HTMLInputElement>(`${DIGITS} input`) ?? undefined;

  /** The slider that gets the number that he types. */
  const [slider, setSlider] = createSignal<HTMLElement>();
  /** Ends the field over the slider. With `number`, the slider gets it. */
  const giveNumber = (number?: number) => {
    const to = slider();
    setSlider(undefined);
    if (number !== undefined) to?.dispatchEvent(new CustomEvent("number", { detail: number }));
    frame.go(to);
  };

  /** The widget of the layout with a field. */
  const widgetWith = (goal: Goal) => desk.layouts.now().layout.widgets.find(({ widget }) => desk.tables.widgets[widget]?.goals?.includes(goal));
  const goesTo = (goal: Goal) => desk.actions().find(({ does }) => typeof does === "object" && "goal" in does && does.goal === goal);

  const ownWith = (name: string) => desk.actions().find(({ key, on }) => key === name && on === "own");
  /** An arrow in a widget that uses the arrows itself, for example the Timeline: it has the attribute `data-own`. */
  const ownArrow = (key: string, shift: boolean) => {
    const at = frame.at();
    const isThere = at ? at.closest("[data-own]") !== null : [...document.querySelectorAll("[data-own]")].some(frame.isUsed);
    return isThere ? ownWith(`${shift ? "⇧" : ""}${ARROW_SIGNS[key] ?? key}`) : undefined;
  };
  // Each function below says whether it used the key.
  const enter = (at: HTMLElement | undefined): boolean => {
    const own = ownWith(ENTER);
    // On a thing that has its own Enter, for example a button of the page, the action is off.
    const isThing = at !== undefined && isOption(at) && !at.matches("[data-enter]");
    if (own && (!at || (isThing && desk.offOf(own) === undefined))) { run(own); return true; }
    const naming = goesTo("name");
    if (isThing && naming?.on === desk.subject() && !hand.waits()) { run(naming); return true; }
    const add = desk.actions().find(({ key, on }) => key === ENTER && on !== "own");
    if (!add) return false;
    const number = numberField();
    if (!at) {
      // A press with the mouse leaves no frame. The key then works on the selected things, as each other key does.
      const isUsed = !number || desk.subject() === add.on;
      if (isUsed) run(add);
      return isUsed;
    }
    if (at === number) {
      // The field gives a typed address to the hand.
      if (hand.waits()) return false;
      run(add);
      frame.go(at);
      return true;
    }
    // A field of the new fixture, for example Rows of a pixel panel.
    if (at.closest("[data-adds]") !== null) { run(add); return true; }
    if (!isOption(at) && !isSearch(at)) return false;
    const option = isOption(at) ? at : frame.optionBeside(at);
    frame.go(option);
    if (!option || desk.subject() !== add.on) return true;
    if (number) frame.go(number);
    else run(add);
    return true;
  };
  const escape = (field: HTMLInputElement | undefined): boolean => {
    // A drag in a room: the room takes the key and puts the thing back.
    if (document.querySelector("[data-holds]")) return false;
    // The button Confirm takes the key back, and the menu stays open.
    if (document.querySelector("[data-asks][data-armed]")) return false;
    if (slider()) { giveNumber(); return true; }
    if (desk.files.isOpen()) {
      const had = frame.at();
      desk.files.setOpen(false);
      if (had) { if (before?.isConnected) frame.go(before); else frame.back(); }
      return true;
    }
    if (!field) {
      if (desk.settings.isOpen()) { desk.settings.setOpen(false); return true; }
      if (edit.press("Esc") || desk.closeStart()) return true;
      const own = desk.actions().find((row) => row.key === "Esc" && row.on === "own" && desk.offOf(row) === undefined);
      if (own && hand.isEmpty()) run(own);
      else if (hand.isEmpty()) desk.selectNone();
      else hand.end();
      return true;
    }
    if (hand.waits() && field === numberField()) {
      hand.end();
      frame.back();
      return true;
    }
    // The field hears the key before that and puts its old text back.
    window.addEventListener("keydown", () => field.blur(), { once: true });
    return false;
  };
  const digit = (): boolean => {
    const at = frame.at();
    const naming = goesTo("name");
    if (at && isSlider(at)) setSlider(at);
    else if (hand.waits() || !naming || desk.offOf(naming) !== undefined || !toGoal("address")) frame.go(numberField());
    // The browser puts the digit into the field that has the frame now.
    return false;
  };
  /** Goes to a field, and opens its widget when it is collapsed. */
  const toGoal = (goal: Goal): boolean => {
    const found = widgetWith(goal);
    if (!found) return false;
    if (found.closed) edit.expand(found.key);
    frame.go(document.querySelector<HTMLElement>(`[data-widget="${found.widget}"] [data-goal="${goal}"] input`) ?? undefined);
    return true;
  };
  /** The control that had the frame before the menu File. */
  let before: HTMLElement | undefined;
  const openFile = () => {
    if (!desk.files.isOpen()) before = frame.at();
    desk.settings.setOpen(false);
    desk.files.setOpen(true);
    frame.go(document.querySelector<HTMLElement>(`[data-key="${OPEN_KEY}"] button`) ?? undefined);
    return true;
  };
  const command = (key: string, shift: boolean): boolean => {
    if (edit.press(key)) return true;
    // The widgets do nothing in Edit layout. Only Blackout works there.
    if (edit.editing() && key !== KEYS.Blackout) return false;
    if (key === OPEN_KEY) return openFile();
    if (key === SETTINGS_KEY) { desk.files.setOpen(false); desk.settings.setOpen(true); return true; }
    if (key === "⌘K") return toGoal("search");
    if (key === "⌘A") { desk.selectAll(); return true; }
    const inLead = desk.leading().find((each) => each.key === key);
    // With Shift, the action with Shift in its key comes first.
    const [act, inLine] = [ACT_OF.get(key), (shift ? ownWith(`⇧${key}`) : undefined) ?? desk.actions().find((each) => keyOf(each, desk.leading()) === key)];
    const row = key === KEYS.Go ? inLead ?? inLine : inLine ?? (act ? undefined : inLead);
    // An action Go on the line knows the selected cue stack, so it comes first.
    if (row) run(row);
    else if (act) desk.act(act);
    return act !== undefined || row !== undefined;
  };

  const isDialogOpen = () => document.querySelector('[role="dialog"]') !== null;
  const press = (key: string, shift: boolean, field: HTMLInputElement | undefined): boolean => {
    const way = ARROWS[key];
    if (way && desk.files.isOpen() && !frame.at()) return openFile();
    const own = way && !field ? ownArrow(key, shift) : undefined;
    if (own) { run(own); return true; }
    if (way && frame.at()?.matches(`[role="slider"][aria-orientation="${way.axis === "across" ? "horizontal" : "vertical"}"]`)) return false;
    if (way) return !(field && shift) && frame.arrow(way, shift);
    if (key === "TAB") { frame.tab(shift ? -1 : 1); return true; }
    if (key === "Esc") return escape(field);
    if (isDialogOpen() && key !== KEYS.Blackout && key !== OPEN_KEY && key !== SETTINGS_KEY) return false;
    if (key === ENTER) return enter(frame.at());
    const forShow = field !== typedIn && UNTYPED.includes(key);
    if (field && !forShow && !(field === numberField() && !field.closest(WORDS_TOO) ? IN_DIGITS : IN_TEXT).test(key)) return false;
    // A slider takes them itself.
    if (key.startsWith("Page ") && frame.at()?.matches('[role="slider"]')) return false;
    return /^\d$/.test(key) ? digit() : command(key, shift);
  };
  /** The field where he typed since it has the keyboard. There, Command Z is for the text. */
  let typedIn: EventTarget | null = null;
  /** The slider that he used with the mouse. It hears the wheel until the next key. */
  let wheeled: HTMLElement | undefined;
  const down = desk.guarded((event: KeyboardEvent) => {
    if (holdsKey(event)) { event.preventDefault(); event.stopPropagation(); return; }
    const key = nameOf(event);
    if (event.altKey && ARROWS[key] && !isDialogOpen() && !(event.target instanceof Element && isField(event.target))) {
      const own = ownWith(`⌥${ARROW_SIGNS[key]}`);
      if (own) { desk.next(); run(own); event.preventDefault(); event.stopPropagation(); }
      return;
    }
    if (event.ctrlKey || (event.altKey && key !== "TAB") || (event.repeat && key !== "TAB" && !ARROWS[key])) return;
    // Escape takes back the button Confirm of the line of actions, and does nothing else.
    const takesBack = key === "Esc" && desk.asked() !== undefined;
    desk.next();
    if (takesBack) { event.preventDefault(); event.stopPropagation(); return; }
    wheeled?.blur();
    wheeled = undefined;
    // A list that is open uses the keys itself.
    if (!key.startsWith("⌘") && event.target instanceof Element && event.target.matches('[role="combobox"][aria-expanded="true"]')) return;
    // A pad that takes the arrows uses them itself, and Enter and Escape, which end that.
    if ((ARROWS[key] || key === ENTER || key === "Esc") && event.target instanceof Element && event.target.matches("[data-takes-arrows]")) return;
    // Enter in a field is for that field only. The field can give the frame to a button, and the browser would then also press the button.
    if (key === ENTER && event.target instanceof HTMLInputElement && !event.target.form) event.preventDefault();
    if (!press(key, event.shiftKey, event.target instanceof Element && isField(event.target) ? event.target : undefined)) return;
    event.preventDefault();
    event.stopPropagation();
  });
  /** A press with the mouse leaves no frame, so the next Enter does not press the same button again. A field keeps the keyboard. */
  const mouse = desk.guarded((event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    frame.press(event.target);
    const thing = event.target.closest<HTMLElement>(`button, [role="slider"], ${OPTION}`);
    // A list of choices closes when it loses the keyboard, so a press gives it the keyboard as a field.
    if (!thing || isField(event.target) || thing.matches('[role="combobox"]')) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (isSlider(thing)) wheeled = thing;
    else event.preventDefault();
  });
  // The field that he leaves saves its text before the press selects another thing.
  listen("pointerdown", desk.guarded(({ target }) => {
    // A press with the mouse says that he does another thing now.
    dropLetters();
    const { activeElement } = document;
    if (activeElement && isField(activeElement) && target !== activeElement) activeElement.blur();
  }));
  const typed = ({ target }: Event) => { typedIn = target; };
  const focus = desk.guarded(({ target }: FocusEvent) => { typedIn = null; giveLetters(target); });
  window.addEventListener("keydown", down, true);
  window.addEventListener("mousedown", mouse, true);
  window.addEventListener("focusin", focus, true);
  window.addEventListener("input", typed, true);
  onCleanup(() => {
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("mousedown", mouse, true);
    window.removeEventListener("focusin", focus, true);
    window.removeEventListener("input", typed, true);
  });
  return { frame, slider, setSlider, giveNumber, toGoal, widgetWith };
}
