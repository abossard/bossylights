//! The show of the hour (SHOW-HOUR): the garage rig with 3 cue stacks, and what the operator
//! presses in each second. The test runs it in virtual time and the tool in real time, so both
//! have the same show.

use serde_json::{Value, json};

/// The garage rig, as the browser tests open it.
const GARAGE: &str = include_str!("../../../../e2e/garage.bossylights");

/// The place of the intensity of the Mover in the frame of the DMX USB Pro: 1/6.
pub const MOVER: usize = 5;

/// What the outputs show at the end of a second.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Light {
    /// The output with no cue stack.
    Rest,
    /// Cue stacks play, and the Mover has this intensity.
    Shows { mover: u8 },
    /// Blackout is on.
    Dark,
}

/// 1 row of the show: from this second of a cycle, what the operator presses, and the light after it.
type Row = (u64, &'static [Press], Light);

enum Press {
    /// A tap on the button of a cue stack: it starts, or it stops when it plays.
    Button(u16),
    Go(u16),
    Master(u8),
    Blackout(bool),
    ReleaseAll,
}

/// How many seconds the presses need until they start again.
const CYCLE: u64 = 30;

const FULL: Light = Light::Shows { mover: 255 };
/// Cue 2 of Cue stack 1 has the Mover at 40%.
const CUE_2: Light = Light::Shows { mover: 102 };
/// Cue 2 with Master at a half.
const HALF: Light = Light::Shows { mover: 51 };

const ROWS: [Row; 12] = [
    (0, &[], Light::Rest),
    (1, &[Press::Button(1)], FULL),
    (3, &[Press::Button(2)], FULL),
    (5, &[Press::Button(3)], FULL),
    (8, &[Press::Go(1)], CUE_2),
    (11, &[Press::Master(128)], HALF),
    (14, &[Press::Blackout(true)], Light::Dark),
    (16, &[Press::Blackout(false)], HALF),
    (18, &[Press::Master(255)], CUE_2),
    (20, &[Press::Button(2)], CUE_2),
    (22, &[Press::Go(1)], FULL),
    (26, &[Press::ReleaseAll], Light::Rest),
];

/// The commands of the operator at the start of `second` of the show.
pub fn presses(second: u64) -> Vec<Value> {
    let row = ROWS.iter().find(|(at, ..)| *at == second % CYCLE);
    row.map_or(&[][..], |(_, presses, _)| presses)
        .iter()
        .flat_map(commands)
        .collect()
}

/// What the outputs show at the end of `second` of the show.
pub fn light(second: u64) -> Light {
    let row = ROWS.iter().rfind(|(at, ..)| *at <= second % CYCLE);
    row.map_or(Light::Rest, |(.., light)| *light)
}

fn commands(press: &Press) -> Vec<Value> {
    match press {
        Press::Button(stack) => vec![
            json!({"PressButton": {"stack": stack}}),
            json!({"ReleaseButton": {"stack": stack}}),
        ],
        Press::Go(stack) => vec![json!({"Go": {"stack": stack}})],
        Press::Master(level) => vec![json!({"SetMaster": {"level": level}})],
        Press::Blackout(on) => vec![json!({"Blackout": {"on": on}})],
        Press::ReleaseAll => vec![json!("ReleaseAll")],
    }
}

/// The show file: Cue stack 1 has values in 2 cues that wait for Go, Cue stack 2 moves the
/// heads, and Cue stack 3 draws a script with the beat on the 4 lines.
pub fn show() -> Value {
    let mut show: Value = serde_json::from_str(GARAGE).expect("the garage rig is JSON");
    let level = |intensity| {
        let lights = json!([{"kind": "Fixture", "id": 1}, {"kind": "Fixture", "id": 3}]);
        json!({"rows": [{"on": lights, "what": {"Amount": {"of": "Intensity", "at": intensity}}}]})
    };
    let fx = |group, drives, layer| {
        let own = json!({"layers": [layer], "drives": drives, "white": "Rgb"});
        json!({"fx": [{"key": 1, "on": [{"kind": "Group", "id": group}], "fx": {"Own": own}}]})
    };
    let circle = json!({"key": 1, "draws": {
        "Move": {"shape": "Circle", "width": 90, "height": 50, "turn": 0, "spread": 25},
    }});
    let colours = [[100, 0, 0], [0, 100, 0], [0, 0, 100], [100, 50, 50]]
        .map(|[red, green, blue]| json!({"red": red, "green": green, "blue": blue}));
    let beats = json!({"key": 1, "draws": {"Script": "audiobeatcolors.js"}, "colours": colours});
    let group = |name, fixtures: &[u16]| {
        let members = fixtures.iter().map(|n| json!({"Fixture": {"fixture": n}}));
        json!({"name": name, "members": members.collect::<Vec<_>>()})
    };
    let stack = |stack| {
        let name = format!("Cue stack {stack}");
        json!({"id": stack, "is": {"Stack": {"name": name}}})
    };
    let cue = |id, stack, fade_in, next, values| {
        json!({"id": id, "is": {"Cue": {
            "stack": stack, "fade_in": fade_in, "next": next, "values": values,
        }}})
    };
    let button = |stack| {
        json!({"id": stack, "is": {"Cell": {
            "page": 1, "cell": [stack, 1], "stack": stack, "press": "Toggle",
        }}})
    };
    show["groups"] = json!([group("Heads", &[1, 4]), group("Lines", &[6, 7, 8, 9])]);
    show["things"] = json!([
        stack(1),
        stack(2),
        stack(3),
        cue(1, 1, 0.5, "Go", level(100)),
        cue(2, 1, 0.5, "Go", level(40)),
        cue(3, 2, 0.0, "Hold", fx(1, json!([]), circle)),
        cue(4, 3, 0.0, "Hold", fx(2, json!(["Colour"]), beats)),
        {"id": 1, "is": {"Page": {}}},
        button(1),
        button(2),
        button(3),
    ]);
    show["order"] = json!({"Cue": [1, 2, 3, 4]});
    show
}

/// The command that gives `output` the `kind`, for `count` universes from `first`.
pub fn output(output: u8, kind: &Value, [first, count]: [u16; 2], rate: &str) -> Value {
    json!({"SetOutput": {
        "output": output, "kind": kind, "universes": (first..first + count).collect::<Vec<_>>(), "rate": rate,
    }})
}

/// The spans of a line of the session log: a trace has one for all of it, one until the engine took
/// it, one for its engine frame, and one for each output. A beat has 3 more: until its block of the
/// sound came, until the analysis found it, and until its step.
pub fn spans_of(line: &Value) -> u64 {
    let trace = [("press", 2), ("report", 2), ("beat", 5)]
        .iter()
        .find_map(|(trace, spans)| Some((line[trace].as_object()?, spans)));
    trace.map_or(0, |(way, spans)| {
        let outputs = way["outputs"].as_array().map_or(0, Vec::len);
        let frame = way["frame"].as_object().map_or(0, |_| 1 + outputs);
        spans + u64::try_from(frame).unwrap_or(u64::MAX)
    })
}
