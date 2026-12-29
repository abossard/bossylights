import { render } from "solid-js/web";
import { loadGobos } from "./beam.js";
import { Desk } from "./Desk.jsx";
import { loadRanges } from "./ranges.js";
import { set } from "./store.js";
// The controls of each fixture come from the ranges, so the desk starts with them. The pictures come after.
loadGobos().then(() => set("gobos", true)); await loadRanges();
render(() => <Desk />, document.getElementById("root"));
