// What a widget knows of the show and of the desk. Only data: `today.ts` makes it from the messages of the engine.
import type { ChannelNumbers, ChannelRun, Form, ModeSize } from "../engine-api";

/** The things of the show. Each one has an id, which stays while the thing is there. */
export interface Things {
  /** `runs` are its channels over all universes, counted from 0. `form` is its general shape, as soon as the engine told it. */
  Fixture: { id: number; name: string; at: ChannelNumbers; channels: number; runs: ChannelRun[]; form: Form | undefined };
  /** `works`: the engine sends to it now. */
  Output: { id: number; name: string; universes: number[]; works: boolean };
  Screen: { id: number; name: string; data: string };
}
export type Kind = keyof Things;
export type Ref<K extends Kind = Kind> = { kind: K; id: number };

/** The word for each kind of thing that the operator can select and hold. */
export const WORD_OF = { Fixture: "fixture" } as const satisfies Partial<Record<Kind, string>>;
export type Holdable = keyof typeof WORD_OF;

/** A fixture type of the library. `kind` is the name of its kind, for example "Moving Head". `mode` is the place in `modes` of the mode that the engine proposes for a new fixture. */
export interface FixtureType {
  maker: string;
  model: string;
  kind: string;
  modes: readonly ModeSize[];
  mode: number;
}
/** Fixtures that are not in the show yet: how many, of which type and in which mode. `channels` is the size of 1 of them. */
export interface NewFixtures {
  kind: "Fixture";
  maker: string;
  model: string;
  mode: string;
  channels: number;
  quantity: number;
}
/** What the operator can hold and put down: things of the show, or new ones. */
export type Items = { refs: readonly Ref<Holdable>[] } | { new: NewFixtures };

/** A change of the show. */
export type Edit = { Remove: Ref } | { Do: Deed };
/** What each deed says. */
export interface Deeds {
  Move: { fixtures: readonly Ref[]; at: ChannelNumbers };
  Patch: { fixtures: NewFixtures; at: ChannelNumbers };
}
/**
 * A change that only the engine can calculate, from what the hand did.
 * Move: the first fixture, by its address, goes to `at`, and the others keep their distance to it. Patch: the first new fixture goes to `at`, and each other one to the next free place.
 */
export type Deed = { Move: Deeds["Move"] } | { Patch: Deeds["Patch"] };
/** `why`: the engine refused it, in words. `made`: the new things. */
export type Answer = { why?: string | undefined; made?: readonly Ref[] | undefined };

/** What the operator does now. It is no change of the show, but for Undo. */
export type Act = "Blackout" | "Grand Master" | "Release" | "Undo";

/** What the desk does now. Each part is on its own: a widget that reads one draws only when this part changes. */
export interface Live {
  /** The name of the show file. */
  readonly show: string;
  readonly blackout: boolean;
  /** The Grand Master in percent. */
  readonly master: number;
  /** The programmer holds a value. */
  readonly holds: boolean;
  /** There is a change that Undo takes back. */
  readonly undo: boolean;
  /** How many universes the desk has. */
  readonly universes: number;
  /** The state of the rig: its lamp and its words. */
  readonly rig: { lamp: "ok" | "warn" | "danger"; says: string };
  /** Why an act does nothing now. */
  readonly off: (act: Act) => string | undefined;
}
