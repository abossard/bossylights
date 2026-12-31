import { render } from "solid-js/web";
import { loadGobos } from "./beam.js";
import { Desk } from "./Desk.jsx";
import { loadRanges } from "./ranges.js";
import { loadScripts } from "./scripts.js";
import { forgetSteps, goTo, open, set } from "./store.js";
// The controls of each fixture come from the ranges, so the desk starts with them. The pictures come after.
// Without this data the desk starts too: it has sliders, and names in place of pictures.
loadGobos().then(() => set("gobos", true), console.warn); loadScripts().then(() => set("scripts", true), console.warn); await loadRanges().catch(console.warn);
// The page auto-dj.html starts with a finished show, in the layout Auto-DJ, with a song that runs.
if (document.documentElement.dataset.start === "autodj") (await import("./autodj/boot.js")).boot();
// The page of the owner starts with the Garage example in the layout Programmer.
if (document.documentElement.dataset.start === "cue") { open("garage"); goTo("Programmer"); forgetSteps(); }
render(() => <Desk />, document.getElementById("root"));
