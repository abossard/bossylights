// The decisions of Bossylights and their owners. check.mjs reads it. A shape is a pattern of ast-grep that shows the decision in a second place.
// A row comes in when an operator can see the fault of a second place, or when a later package changes the rule. A row with no shape has a type as its gate.
// `owner` and `allowed` are file#name: the check fails when the name is gone from the file. An `allowed` place has its reason in a comment.
import { readFileSync } from "node:fs";

/** `*` also takes in the folders. */
const VIEWS = ["ui/src/*.ts", "ui/src/*.tsx"];
const SERVER = ["crates/engine-server/src/**"];

/** The types of what a window sends. The acts of the programmer are inside `Program` of `Request`. */
const REQUESTS = ["Command", "Request"];

/** The names of the requests, from the types that the wire crate writes: the keys that are not inside another object. `Fixture` is also a target: a list of targets is a second place too. */
function requests() {
  const text = readFileSync(new URL("../ui/src/engine-api.ts", import.meta.url), "utf8").replace(/\/\*.*?\*\//gs, "");
  const types = [...text.matchAll(new RegExp(`export type (?:${REQUESTS.join("|")}) = (.*?);\n`, "gs"))].map(([, type]) => type);
  const [, acts] = /"Program": \{ act: (.*?), show_id/s.exec(text);
  return [...types, acts].flatMap((type) => {
    let depth = 0;
    const outer = [...type].map((char) => { if (char === "{") depth += 1; const at = depth; if (char === "}") depth -= 1; return at <= 1 ? char : ""; }).join("");
    // An act of Doctor is a value inside its request, and not a request: its act Light has the name of a target.
    const names = outer.replace(/("Doctor": )[^}]*/, "$1");
    return [...names.matchAll(/"(\w+)"/g)].map(([, name]) => name);
  });
}
const PAIR = { kind: "pair", has: { field: "key", regex: `^(${requests().join("|")})$` } };
const COMMAND = { any: [{ kind: "string", regex: `^"(${requests().join("|")})"$` }, { kind: "object", has: PAIR }, { kind: "array", has: { kind: "object", has: PAIR } }] };
const SENDS = { ...PAIR, stopBy: "end" };
/** An `if` with no `else` that sends, with a statement before or after it that sends too. */
const OTHER = { all: [{ has: SENDS }, { not: { kind: "if_statement" } }], stopBy: "end" };

export default {
  roots: ["crates", "shell", "ui/src"],
  product: ["crates/*/src/*.rs", "shell/src/*.rs", "ui/src/*.ts", "ui/src/*.tsx", "ui/src/*.css", ":!ui/src/engine-api.ts", ":!crates/output-orders"],
  ignore: ["**/tests/**", "**/examples/**", "crates/output-orders/**", "ui/src/engine-api.ts", "**/*.test.mjs", "ui/src/engine.ts"], // engine.ts carries a request and selects none
  decisions: [
    {
      id: "play-state",
      question: "Does a play run, wait, step or give light?",
      owner: "crates/engine-core/src/playback.rs#PlayState",
      instead: "Ask the play: runs, waits, plays, takes_stop, holds_sample, fade, sounds, samples_at. A new question is a method there, with a full match.",
      // Outside the owner a stage has no name, so ==, matches! and a match on it do not compile.
      shapes: [
        { language: "rust", files: ["crates/engine/src/**", "crates/engine-server/src/**"], any: [{ kind: "field_declaration", regex: "^(pub(\\(\\w+\\))? )?(\\w+_)?(waits|waiting|fading|paused|kept|stopping|running)(_\\w+)?: (bool|\\[bool|(std::collections::)?(HashSet|BTreeSet)<(u16|PlayId))" }, "$PLAY.fade().is_none()", "$PLAY.fade().is_some()"] },
        { language: "rust", files: ["crates/engine-core/src/playback.rs"], any: [{ kind: "macro_invocation", regex: "(?s)^matches!.*Stage::" }, { kind: "let_condition", regex: "^let Stage::" }] },
      ],
    },
    {
      id: "chosen-command",
      question: "Which command does a press give in this state?",
      owner: "crates/engine/src/front.rs#press_button",
      instead: "Send what the hand did. The engine selects. A switch is the exception: it sends on or off, as the hand selected.",
      // The hand selected the cue stack on or off in the cell. No rule of the engine answers these.
      allowed: ["ui/src/Phases.tsx#RemovePhaseStack"],
      shapes: [
        { language: "ts", files: VIEWS, any: [{ kind: "ternary_expression", all: [{ has: { field: "consequence", ...COMMAND } }, { has: { field: "alternative", ...COMMAND } }] }, { kind: "if_statement", all: [{ has: { field: "consequence", has: { ...PAIR, stopBy: "end" } } }, { has: { field: "alternative", has: { ...PAIR, stopBy: "end" } } }] }] },
        { language: "ts", files: VIEWS, any: [{ kind: "if_statement", all: [{ has: { field: "consequence", has: SENDS } }, { not: { has: { field: "alternative", kind: "else_clause" } } }], any: [{ precedes: OTHER }, { follows: OTHER }] }] },
      ],
    },
    {
      id: "command-for-each",
      question: "On which plays, lights or fixtures does an act work?",
      owner: { "the selection": "crates/engine-server/src/programmer.rs#act", "the play of a cue stack": "crates/engine/src/front.rs#runs", "the values of Update": "crates/engine-server/src/update.rs#stores" },
      instead: "Name the cue stack or the selection in one request. The engine finds the parts.",
      shapes: [{ language: "ts", files: VIEWS, any: [{ pattern: "$LIST.map($EACH)", has: { field: "arguments", has: { kind: "object", has: PAIR, stopBy: "end" }, stopBy: "end" } }, "{ Members: $LIST }"] }],
    },
    {
      id: "old-object",
      question: "What are the other settings after one setting changes?",
      owner: { "an FX": "crates/engine-core/src/api.rs#CueFx", "a mapping": "crates/engine-core/src/api.rs#Mapping", "a fixture": "crates/engine-core/src/patch.rs#FixtureOptions" },
      instead: "Send only the setting that the hand changed. Another window can have changed the others.",
      // A rename sends only the 2 names. A layout of the new window is 1 text, which the engine never reads: its functions give the whole layout.
      allowed: ["ui/src/Arrange.tsx#renamed", "ui/src/fabric/grid.ts#without", "ui/src/fabric/grid.ts#sized"],
      shapes: [
        { language: "ts", files: VIEWS, any: [{ kind: "spread_element", inside: SENDS }] },
        // the object is made first, and the request takes its name
        { language: "ts", files: VIEWS, any: [{ kind: "variable_declarator", all: [{ has: { field: "name", regex: "^[a-z]" } }, { has: { field: "value", kind: "object", all: [{ has: { kind: "spread_element" } }, { has: { nthChild: 2 } }] } }] }, "Object.assign({}, $$$)"] },
      ],
    },
    {
      id: "limit",
      question: "What is the least, the most or the time limit of a value?",
      owner: { "the FX of a cue": "crates/engine-core/src/api.rs#FX", "a long press": "crates/engine-core/src/api.rs#LONG_PRESS", "another value": "crates/engine-core/src/api.rs#MOST" },
      instead: "Read it from engine-api.ts. If it is not there, let crates/wire/tests/wire.rs write it from the constant of the engine, beside API_VERSION.",
      // The faults of a view before it goes to its start: no value of the show.
      allowed: ["ui/src/stay.ts#MOST_FAILURES"],
      shapes: [
        { language: "ts", files: VIEWS, any: [{ kind: "variable_declarator", all: [{ has: { field: "name", regex: "^((MOST|LEAST|MAX|MIN|LONG_PRESS)_|[A-Z_]*LIMITS?$)" } }, { has: { field: "value", regex: "[0-9]" } }] }] },
        { language: "tsx", files: VIEWS, any: [{ kind: "jsx_attribute", regex: "^(least|most)=\\{-?[0-9]+\\}$", not: { regex: "=\\{(0|100|255)\\}$" } }] },
      ],
    },
    {
      id: "name",
      question: "Is this name right, and is it free?",
      owner: { "a cue stack": "crates/cue-stacks/src/lib.rs#with_name", "a layout": "crates/cue-stacks/src/lib.rs#with_layout_renamed", "a group or a palette": "crates/rig/src/patch.rs#rename", "the length": "crates/engine-core/src/model/text.rs#MOST" },
      instead: "Send the name as the hand typed it and show the refusal of the engine.",
      shapes: [
        { language: "ts", files: VIEWS, any: [{ kind: "binary_expression", regex: "name(\\.trim\\(\\))?(\\.toLowerCase\\(\\))? [=!]== .*(trim|toLowerCase)\\(\\)$" }, { kind: "binary_expression", regex: "(encode\\(\\w+\\)|\\.trim\\(\\))\\.length [<>]=? [0-9]{2,}$" }] },
        { language: "tsx", files: VIEWS, any: [{ kind: "jsx_attribute", regex: "^(maxlength|maxLength)=" }] },
      ],
    },
    {
      id: "blackout",
      question: "Is a press on Blackout a tap or a hold, and does it latch?",
      owner: "crates/engine/src/blackout.rs#Blackout",
      instead: "Send that the press goes down and comes up.",
      shapes: [
        // the window calculates the press from the latch
        { language: "ts", files: VIEWS, any: [{ pattern: "!$PICTURE.blackout_hold.latched", inside: SENDS }] },
        { language: "rust", files: SERVER, any: [{ kind: "identifier", regex: "^LONG_PRESS$" }] },
      ],
    },
    {
      id: "lock",
      question: "Does Lock refuse a change?",
      owner: "crates/engine/src/front.rs#unlocked",
      instead: "Send the change and show the refusal of the engine.",
      shapes: [
        { language: "ts", files: VIEWS, any: [{ kind: "if_statement", has: { field: "condition", regex: "\\blocked\\b" } }] },
        { language: "rust", files: SERVER, any: ["Refusal::Locked"] },
        { language: "rust", files: ["crates/engine-server/src/controller.rs"], any: ["$STATE.locked"] },
      ],
    },
    {
      id: "cue-place",
      question: "Where does a cue of a song play, and in which phase?",
      owner: "crates/cue-stacks/src/song_show.rs#put",
      instead: "Show the time and the phase that the picture gives, and send EditSongCues: Place, Pin or Copy.",
      shapes: [{ language: "ts", files: VIEWS, any: ["$CUE.offset", "$CUE?.offset"] }],
    },
    {
      id: "song-grid",
      question: "On which beat grid do the bars of a song count?",
      owner: "crates/engine-core/src/model/song_show.rs#counts",
      instead: "Ask SelectedGrid::counts. A window shows the `grid` of the song in the picture.",
      shapes: [{ language: "rust", files: ["crates/*/src/**"], any: ["$GRIDS.virtualdj.or($$$)", "$GRIDS.virtualdj.or_else($$$)", "$GRIDS.analysis.or($$$)", "$GRIDS.analysis.or_else($$$)"] }],
    },
    {
      id: "head-light",
      question: "Which light does a head give, and what body has a fixture?",
      owner: "crates/rig/src/stage.rs#Lamps",
      instead: "Read the light and the bodies from ui/src/lights.ts: the engine decodes the channels.",
      shapes: [{ language: "ts", files: ["ui/src/**"], any: [{ kind: "pair", regex: "^(Red|Green|Blue|White|Amber|Uv|Indigo|Lime|Cyan|Magenta|Yellow): *\\[ *[0-9.]+ *, *[0-9.]+ *, *[0-9.]+ *\\]$" }] }],
    },
    {
      id: "layer-join",
      question: "How do the layers of a cue join?",
      owner: { "all layers of a light": "crates/cue-stacks/src/layers.rs#Layers", "one layer over the light below it": "crates/cue-stacks/src/layers.rs#Layer" },
      instead: "Ask Layers: offsets for the output, preview for the desk. A window shows the picture that the engine joined.",
      shapes: [
        { language: "rust", files: ["crates/*/src/**"], any: [{ kind: "match_pattern", regex: "\\bFxJoin::(Mask|Add|Subtract)\\b" }] },
        { language: "ts", files: VIEWS, any: [{ kind: "binary_expression", regex: '\\bjoin [!=]== "(Normal|Mask|Add|Subtract)"$' }] },
      ],
    },
    {
      id: "refusal-words",
      question: "Which words does the desk say for a refusal?",
      owner: { "a reason": "ui/src/refusals.ts#WORDS", "a reason in one place": "ui/src/refusals.ts#AT" },
      instead: "Add the words to the table there.",
      shapes: [{ language: "ts", files: VIEWS, any: [{ kind: "binary_expression", regex: '^"[A-Z][A-Za-z]+" in [\\w.]*(reason|refusal)$' }, { kind: "binary_expression", regex: '(reason|refusal) === "[A-Z]\\w+"$' }] }],
    },
    {
      id: "doctor-result",
      question: "Is the result of a check of Doctor right?",
      owner: "crates/projection/src/check.rs#judge",
      instead: "Show the verdict, the standing and the sentences of `doctor` in the picture.",
      shapes: [{ language: "ts", files: VIEWS, any: [{ kind: "binary_expression", regex: "(fact\\.value|measured)\\S* [<>]=? |[<>]=? \\S*[lL]imit(\\(\\))?\\.value$" }] }],
    },
    {
      id: "doctor-permission",
      question: "May a check of Doctor start?",
      owner: "crates/engine-server/src/doctor.rs#take",
      instead: "Send Start. The engine asks for the rehearsal or refuses.",
      shapes: [{ language: "ts", files: VIEWS, any: [{ kind: "member_expression", regex: "[cC]heck(\\(\\))?\\.takes$" }, "$DOCTOR.rehearsal"] }],
    },
    {
      id: "doctor-light",
      question: "Can Doctor light a light now?",
      owner: "crates/engine/src/front.rs#doctor_waits",
      instead: "Show `permit.off` of the step.",
      shapes: [{ language: "ts", files: ["ui/src/Doctor*.tsx"], any: ["$ENGINE.picture()?.state", "$ENGINE.picture()?.state.$WHAT"] }],
    },
    {
      id: "lost-at-quit",
      question: "What does a quit lose?",
      owner: "crates/engine-server/src/lib.rs#lost_at_quit",
      instead: "Show `lost_at_quit` of the picture.",
      shapes: [
        { language: "ts", files: VIEWS, any: ["$LIVE.tail.length > 0"] },
        { language: "rust", files: ["shell/src/**"], any: ['$LIVE["tail"]', '$PICTURE["show"]'] },
      ],
    },
    {
      id: "test-hooks",
      question: "Does this build of the app have the hooks of the tests?",
      owner: "shell/build.rs#test_hooks",
      instead: "Ask cfg(test_hooks).",
      shapes: [{ language: "rust", files: ["shell/src/**"], any: [{ kind: "identifier", regex: "^debug_assertions$" }] }],
    },
    {
      // Only this method makes a `Lit`, so a view cannot decide it a second time.
      id: "show-light",
      question: "Does the show of a song give light now, and at which level?",
      owner: "crates/engine-core/src/lib.rs#lit",
      instead: "Ask State::lit with the audio hash of the song. A view asks no side, no deck and no PERFORM.",
    },
    {
      id: "enum-values",
      question: "Which values has an enum of the engine?",
      owner: "ui/src/engine-api.ts#VALUES",
      instead: "Ask isOneOf with VALUES of engine-api.ts, which the wire test writes from the types.",
      // These are not all the values of an enum: the kinds of a message, and the texts of a union that also has an object.
      allowed: ["ui/src/picture.ts#Changed", "ui/src/picture.ts#Release", "ui/src/picture.ts#Reading", "ui/src/picture.ts#TapTempo", "ui/src/picture.ts#Kept"],
      shapes: [{ language: "ts", files: ["ui/src/picture.ts"], any: [{ pattern: "$X === $A || $X === $B", has: { field: "right", kind: "binary_expression", has: { field: "right", kind: "string" } } }] }, { language: "ts", files: ["ui/src/Execute.tsx"], any: [{ pattern: "const $LIST: $TYPE[] = [$$$VALUES]" }] }],
    },
    {
      id: "engine-gone",
      question: "Is a control off because the engine is gone?",
      owner: "ui/src/main.tsx#deskOf",
      instead: "Give no reason: each control of the kit asks the desk (inDesk). A control that needs no engine is `local`.",
      // The new window has a page of its own until it replaces main.tsx.
      allowed: ["ui/src/fabric/Desk.tsx#deskOf"],
      shapes: [{ language: "ts", files: VIEWS, any: ["$READY ? undefined : ENGINE_GONE", "$GONE ? ENGINE_GONE : $OTHER"] }],
    },
    {
      id: "shows-attribute",
      question: "Which selected fixture shows an attribute?",
      owner: "crates/engine-server/src/programmer.rs#first_with",
      instead: "Read `programmer.shows` of the picture, in a window with shownOf. A rig has fixtures of many types, so the first one is no measure of the others.",
      // Only the view Channels takes the first one (decisions/layout.md), and `unselected` asks if there is one.
      allowed: ["ui/src/selection.ts#unselected", "ui/src/selection.ts#ofChannels"],
      shapes: [
        { language: "ts", files: VIEWS, any: ["firstOf($ENGINE, $SELECTION)"] },
        { language: "rust", files: SERVER, any: ["$SELECTION.fixtures.first()"] },
      ],
    },
  ],
  // What facts.mjs reads for a study.
  facts: {
    out: "harness/out/facts",
    rust: ["crates", "shell"],
    onlyTests: /^crates\/output-orders\//, // "Tests only", as its Cargo.toml says
    since: "2026-12-20",
    decides: "crates/engine/src/",
    asks: ["crates/midi/", "crates/engine-server/"],
    // Crates that read files and drive devices: they hold no rule about a play or the show.
    devices: /^crates\/(fixture-library|outputs|audio|os2l|rt-thread|song-data|song-fingerprint|measure|beat-input|matrix-preview)\//,
    state: "Stage",
    window: {
      folder: "ui",
      source: "ui/src/",
      contract: { file: "ui/src/engine-api.ts", also: ["ui/src/picture.ts"], requests: REQUESTS, reply: "Reply", whole: "Picture", changed: "Changed" },
      port: { file: "ui/src/engine.ts", type: "Engine", whole: "picture", reads: ["picture", "connection", "ready", "sound", "newStep", "observeOutputs", "observeEngine", "close"], carries: ["command", "save"] },
      sends: new RegExp(`(${REQUESTS.join("|")})(?![a-z])|"Query"|Undo`), // not `MappingAction`
      noRule: /^"\w+" in (reply|request|body|event)|^Reply\.(Refused|SaveFailed|OpenFailed)/,
    },
    slices: {
      play: /play(?!head)|look|cue|stack|blackout|hold|latch|fade|fading|press|button|priority|solo|chase|speed|running|\bruns?\b|\bstop|\bstart|execute|release|\bback\b|\bgo\b|flash|toggle|record/gi,
      song: /song|phase|playhead|perform|deck|virtual_?dj|os2l|tempo|clock|beat|bpm|waveform|output|universe|adapter|ddp|usb|stem|audio|transport|handoff|cutover|lane|device|route|rate\b|follow|timeline|frame_?rate|dating|recovery|life|wake/gi,
      light: /program|patch|fixture|attribute|palette|light|colou?r|\bfx|fx\b|effect|pan\b|tilt|zoom|gobo|channel|group|member|dimmer|position|strobe|axis|pixel|rig\b|wheel|sense|grab|projection|script|matrix|encoder|ring|value/gi,
      names: /name|limit|refus|too_?many|unopened|taken|layout|undo|show_?file|copies|recent|save|new_?show|open_?show|open_?failed|recover_?copy|page|mapping|learn|lock|unread|incident|session_?log|\blog|search|found|library|protect|engine_?view|reply\.engine|history|question/gi,
    },
  },
};
