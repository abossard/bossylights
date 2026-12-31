import { type StoredLayout } from "./engine-api.ts";

type Region = StoredLayout["regions"][number];

/** How a region of the Visualizer draws. */
export type Draws = NonNullable<Region["draws"]>;
