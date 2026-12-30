// The patch that comes in from a table: each correct row is a fixture, and the other rows stay with their reason until they are correct too, or until the operator closes the table.
import { createSignal, type Accessor } from "solid-js";
import { addressOf } from "./channels";
import { cellsOf, columnsOf, readRow, type Columns, type Field } from "./sheet";
import type { Answer, Edit, FixtureType } from "./things";

/** A row that is not in the show. `line` is its place in the table, counted from 1. `why` is there after the first try, and `type` is the name that the library does not have. */
export interface Row {
  line: number;
  cells: readonly string[];
  why?: string | undefined;
  type?: string | undefined;
}
interface Sheet {
  titles: readonly string[];
  columns: Columns;
  rows: readonly Row[];
  /** The type of the library for a name that it does not have. */
  uses: ReadonlyMap<string, FixtureType>;
}

export function createImporting(desk: { types: Accessor<readonly FixtureType[]>; change: (edits: readonly Edit[]) => Promise<Answer>; say: (text: string) => void; showDetails: () => void; failed: (error: unknown) => void }) {
  const [sheet, setSheet] = createSignal<Sheet>();
  const knows = ({ Type, Address }: Columns) => Type !== undefined && Address !== undefined;

  /** Brings each correct row in, in 1 step of Undo. The engine says which channels are not free. */
  const read = async ({ columns, rows, uses }: Sheet) => {
    const tried = rows.map(({ line, cells }) => ({ line, cells, found: readRow(cells, columns, desk.types(), uses) }));
    const edits = tried.flatMap(({ found }): Edit[] => ("why" in found ? [] : [{ Do: { Patch: { fixtures: found.fixtures, at: addressOf(found.at) } } }]));
    const answer = await desk.change(edits);
    const whys = [...(answer.whys ?? [])];
    /** The fixtures that are in the show, but not in their group. */
    const alone = tried.flatMap(({ found }) => ("why" in found ? [] : [found.fixtures.name])).flatMap((name, at) => { const why = answer.groupWhys?.[at]; return why === undefined ? [] : [{ name, why }]; });
    const left = tried.flatMap(({ line, cells, found }): Row[] => {
      if ("why" in found) return [{ line, cells, why: found.why, type: found.type }];
      const why = whys.shift();
      return why === undefined ? [] : [{ line, cells, why }];
    });
    setSheet((now) => (now && left.length > 0 ? { ...now, rows: left } : undefined));
    const [first] = alone;
    desk.say([
      `Imported ${rows.length - left.length} of ${rows.length} fixtures`,
      ...(left.length > 0 ? [`See Details for the other ${left.length}`] : []),
      ...(first ? [`${alone.length === 1 ? `${first.name} is not in its group` : `${alone.length} fixtures are not in their groups`}: ${first.why}`] : []),
    ].join(". "));
    if (left.length > 0) desk.showDetails();
  };
  /** Another thing that he knows about the table. */
  const tell = (part: Partial<Sheet>) => setSheet((now) => now && { ...now, ...part });
  const again = () => { const now = sheet(); if (now) read(now).catch(desk.failed); };

  return {
    sheet, again,
    /** Reads the text of a table. When the desk does not find the columns, he selects them. */
    open: (text: string) => {
      const [titles, ...rows] = cellsOf(text);
      if (!titles || rows.length === 0) return desk.say("There are no fixtures in this file");
      const columns = columnsOf(titles);
      setSheet({ titles, columns, uses: new Map(), rows: rows.map((cells, at) => ({ line: at + 2, cells })) });
      if (knows(columns)) again();
      else {
        desk.showDetails();
        desk.say("Select the columns of the table in Details");
      }
    },
    close: () => { setSheet(undefined); },
    /** Why the rows cannot come in now. */
    off: () => (knows(sheet()?.columns ?? {}) ? undefined : "Select the columns for Address and Type"),
    setColumn: (field: Field, at: number | undefined) => {
      const { [field]: _, ...others } = sheet()?.columns ?? {};
      tell({ columns: at === undefined ? others : { ...others, [field]: at } });
    },
    /** The name in the table means this type of the library. */
    use: (name: string, type: FixtureType) => {
      tell({ uses: new Map(sheet()?.uses).set(name, type) });
      again();
    },
  };
}
export type Importing = ReturnType<typeof createImporting>;
