// Which rows of a long list are on the page. Calculations: Rows.tsx measures and draws.

/** A list with more rows than this has only those near the view on the page. */
const SHORT = 200;
/** The rows come and go in blocks of so many. */
const BLOCK = 25;

/** The heights in px: `usual` for 1 row, and `of` for each block that was on the page. */
export interface Heights { usual: number; of: ReadonlyMap<number, number> }
/** The blocks from `first` to `last` are near the view, and `held` is the row with the keyboard. */
export interface Drawn<Key> { first: number; last: number; held: Key | undefined; heights: Heights }
/** The rows of a block: from `from` to before `to`. */
export interface Block { block: number; from: number; to: number }

/** The blocks of a list with `count` rows. A short list has none. */
export const blocksIn = (count: number): readonly Block[] =>
  count <= SHORT ? [] : Array.from({ length: Math.ceil(count / BLOCK) }, (_, block) => ({ block, from: block * BLOCK, to: Math.min(count, (block + 1) * BLOCK) }));

export const heightOf = ({ usual, of }: Heights, { block, from, to }: Block): number => of.get(block) ?? usual * (to - from);

/** The same number is the same space, so its element stays. */
const SPACES: { space: number }[] = [];
const spaceAt = (space: number) => (SPACES[space] ??= { space });

/** The rows on the page and the spaces between them, from the top, and the height of each space. The first block, the row with the keyboard, the row `keep` and the rows next to them are always there, so an arrow goes 1 row. */
export function drawnRows<Key>(all: readonly Key[], { first, last, held, heights }: Drawn<Key>, keep: Key | undefined): { rows: readonly (Key | { space: number })[]; spaces: readonly number[] } {
  const blocks = blocksIn(all.length);
  if (blocks.length === 0) return { rows: all, spaces: [] };
  const always = new Set([held, keep].flatMap((key) => { const at = key === undefined ? -1 : all.indexOf(key); return at < 0 ? [] : [at - 1, at, at + 1].map((row) => Math.floor(row / BLOCK)); }));
  const rows: (Key | { space: number })[] = [];
  const spaces: number[] = [];
  let isSpace = false;
  for (const block of blocks) {
    if (block.block === 0 || (block.block >= first && block.block <= last) || always.has(block.block)) {
      rows.push(...all.slice(block.from, block.to));
      isSpace = false;
    } else {
      if (!isSpace) { rows.push(spaceAt(spaces.length)); spaces.push(0); }
      spaces[spaces.length - 1]! += heightOf(heights, block);
      isSpace = true;
    }
  }
  return { rows, spaces };
}
