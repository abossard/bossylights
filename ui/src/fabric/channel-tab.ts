import type { Control } from "./things";

/** The tab with all channels. */
export const EVERY = "All";

/** Where a control shows. A wheel with colours is in Colour, also when the engine knows it only as a channel. */
export const groupOf = ({ group, ranges }: Control) => (group === "Other" && ranges.some(({ colours }) => colours) ? "Colour" : group);
