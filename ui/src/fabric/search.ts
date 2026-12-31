// What Enter takes in a search, on each search of the desk. A calculation only.
/** The hit of a search: the one with exactly the typed name, else the first one. With no text there is none. The list marks it with `data-hit`. */
export function hitOf<T>(text: string, hits: readonly T[], nameOf: (hit: T) => string): T | undefined {
  const typed = text.trim().toLowerCase();
  return typed === "" ? undefined : hits.find((hit) => nameOf(hit).toLowerCase() === typed) ?? hits[0];
}
