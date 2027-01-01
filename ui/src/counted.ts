/** A count with its word: "1 beat", "2 beats", "0.5 beats". `many` is for a word that does not take an "s". `shown` is the number as the screen writes it. */
export const counted = (count: number, one: string, many = `${one}s`, shown = String(count)): string => `${shown} ${count === 1 ? one : many}`;
