// The 5 versions of the contents of a cue. Each one has `view`: a component that gets `view` from Contents.jsx.
import { Columns } from "./Columns.jsx";
import { Layers } from "./Layers.jsx";
import { Picture } from "./Picture.jsx";
import { Sentences } from "./Sentences.jsx";
import { Table } from "./Table.jsx";

export const VERSIONS = [
  { name: "Sentences", view: Sentences },
  { name: "Table", view: Table },
  { name: "Layers", view: Layers },
  { name: "Picture", view: Picture },
  { name: "Columns", view: Columns },
];
