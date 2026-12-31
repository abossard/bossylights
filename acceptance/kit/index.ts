// What a test can do with the desk: only what an operator does, and only what an operator or a lamp sees.
import * as made from "../../e2e/acceptance/kit";

/** A show at the start of a test: no fixtures and no cue stacks, or the example show of the menu File. */
export type Show = "empty" | "Garage";
/** The roles of the things on the screen, as `look` prints them. */
export type Role = "alert" | "button" | "cell" | "checkbox" | "combobox" | "dialog" | "grid" | "group" | "heading" | "img" | "link" | "list" | "listbox" | "listitem" | "menu" | "menuitem" | "option" | "radio" | "radiogroup" | "region" | "row" | "searchbox" | "slider" | "spinbutton" | "status" | "switch" | "tab" | "table" | "textbox" | "toolbar" | "tree" | "treeitem";
export type State = "pressed" | "checked" | "selected" | "expanded" | "disabled" | "focused";
/** A place in a thing: 0 is its left or its top edge, and 1 is its right or its bottom edge. The default is the middle. */
export type Spot = { x: number; y: number };
/** A key, for example "Enter", "r", "ArrowDown" or "Meta+z". Meta is the Command key. */
export type Key = string;

export interface Press {
  button?: "left" | "right";
  /** 2 is a double click. */
  times?: number;
  /** The keys that he holds during the press. */
  keys?: Array<"Shift" | "Meta" | "Alt" | "Control">;
  /** He holds the mouse button for so many seconds. */
  seconds?: number;
  at?: Spot;
}

/** A thing on the screen. Each action and each check looks for it again. An action fails when it finds none or more than one. */
export interface Part {
  /** The things in this part with this role and this name. A text is the complete name. Use a regular expression for a part of the name. */
  find(role: Role, name?: string | RegExp): Part;
  /** One of them. 1 is the first. */
  nth(n: number): Part;

  press(how?: Press): Promise<void>;
  /** Presses the text box, replaces its text and does not press Enter. */
  type(text: string): Promise<void>;
  /** Drags with the mouse from `from` in this part to `to` in the part `target`. `target` can be the same part, for example for a fader. */
  dragTo(target: Part, spots?: { from?: Spot; to?: Spot }): Promise<void>;

  /** Checks that the part shows this text. The text can be a part of the complete text. */
  shows(text: string | RegExp): Promise<void>;
  showsNot(text: string | RegExp): Promise<void>;
  is(state: State): Promise<void>;
  isNot(state: State): Promise<void>;
  /** Checks how many of these things are on the screen. 0: there is none. */
  count(n: number): Promise<void>;

  /** The text of the part now without a wait, or the value of a text box or a slider. */
  text(): Promise<string>;
  /** The names of all things with this role in the part now, in their order. */
  names(role: Role): Promise<string[]>;
}

/** The desk in a window of 1440 x 860. */
export interface Desk {
  /** Shows a layout, for example "Programmer". */
  layout(name: string): Promise<void>;
  /** A widget by its name, for example "Library". It is a region. */
  widget(name: string): Part;
  /** The things in the complete window. A dialog or an open list is not in a widget. */
  find(role: Role, name?: string | RegExp): Part;
  /** Presses keys, one after the other. */
  key(...keys: Key[]): Promise<void>;
  /** Holds a key for so many seconds. */
  holdKey(key: Key, seconds: number): Promise<void>;
  /** Types text with the keyboard, where the desk takes it now. */
  type(text: string): Promise<void>;
  /** The time of the desk goes on by so many seconds. It takes much less real time. */
  wait(seconds: number): Promise<void>;
  /** The operator quits the desk and opens it again. */
  reopen(): Promise<void>;
  /** What the operator selects each time that the file selector of macOS opens from now on: the name of a show file, or null for Cancel. Call it before the press that opens the selector. */
  selectsFile(name: string | null): Promise<void>;
  /** Plugs a MIDI controller in. With `added` it is already in the show. Without it, the operator adds it on the screen. */
  plug(model: "APC mini mk2" | "Launchpad Mini MK3", added?: boolean): Promise<Controller>;
  /** Puts a picture, the roles and names on the screen and the DMX values into the result of the test. A failed test does it at its end. */
  look(): Promise<void>;
}

/** Values of channels by "universe/channel", for example { "1/6": 255 }. */
export type Levels = Record<string, number>;

/** What the desk sends to the lamps: the values that a device on the network receives. */
export interface Dmx {
  /** Waits until all these channels have these values, at most `within` seconds of the desk (1 by default). `tolerance` is the largest difference of a value (0 by default). */
  reaches(levels: Levels, limits?: { within?: number; tolerance?: number }): Promise<void>;
  /** Checks that these channels have these values in each frame for so many seconds. */
  keeps(levels: Levels, seconds: number, tolerance?: number): Promise<void>;
  /** All channels that are not 0 now. */
  levels(): Promise<Levels>;
  /** The values of these channels over so many seconds, in steps of 0.025 s. The time starts at 0. */
  record(seconds: number, channels: string[]): Promise<Array<{ time: number; levels: Levels }>>;
}

/** A button of the controller with a light. */
export interface Pad {
  down(): Promise<void>;
  up(): Promise<void>;
  tap(): Promise<void>;
  /** Waits until its light is on or off. */
  isLit(on: boolean): Promise<void>;
}
export interface Controller {
  /** Both count from 1, from the top left. */
  pad(column: number, row: number): Pad;
  /** A round or small button at the edge: from 1, from the left or from the top. The APC mini has them below and at the right, and the Launchpad above and at the right. */
  button(edge: "below" | "above" | "right", n: number): Pad;
  /** Moves a fader over these positions, each from 0 to 127. Only the APC mini has faders, 1 to 9. */
  fader(n: number, ...positions: number[]): Promise<void>;
  unplug(): Promise<void>;
}

export interface Start {
  /** "empty" by default. */
  show?: Show;
  /** "connected" (default): the desk already sends universes 1 to 8 to the device that `dmx` reads. "found": the device is on the network, the desk does not use it, and the operator adds it in I/O. */
  output?: "connected" | "found";
}

/** One test with its own desk. The name says what the operator needs. */
export const test: (name: string, start: Start, body: (tools: { desk: Desk; dmx: Dmx }) => Promise<void>) => void = made.test;

/** The checks of values that the kit gave to the test. `why` is in the message of a failure. */
export interface Expected<T> {
  toEqual(value: T): void;
  toContain(value: T extends Array<infer Item> ? Item : T): void;
  toBeGreaterThan(value: number): void;
  toBeLessThan(value: number): void;
}
export const expect: <T>(value: T, why: string) => Expected<T> = made.expect;
