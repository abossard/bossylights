//! A show of a given size, made with the requests of a client, and what the engine measures while it
//! plays. The API test uses a small show. The load test makes it larger in each step.
//!
//! | Part | What it is |
//! |---|---|
//! | Head | 8 channels: dimmer, red, green, blue, pan and tilt with 16 bits. 64 heads fill a universe |
//! | Group | There are always 64. Head 1 is in group 1, head 65 too. More heads make each group larger |
//! | FX | In turn a script, a colour and a movement. FX 1 is on group 1, FX 65 is the next layer there |
//! | Cue stack | The cue stacks 1 to 4 have the FX, and the intensity 50 % for their groups. Each later one gives 1 group an intensity from 51 to 99 % |
//!
//! Each cue stack plays all the time, and the highest intensity counts.

use crate::desk::{Failure, Socket, ask};
use engine_core::Outcome;
use engine_core::record::{PartKind, Record, What};
use measure::Times;
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::ops::Range;
use std::time::Duration;

pub const GROUPS: usize = 64;
pub const HEADS_OF_A_UNIVERSE: usize = 64;
/// The cue stacks that have the FX.
pub const FX_STACKS: usize = 4;
/// An engine frame that starts later than this is late.
pub const LATE: Duration = Duration::from_millis(1);

const CHANNELS: [&str; 8] = [
    "Dimmer", "Red", "Green", "Blue", "Pan", "PanFine", "Tilt", "TiltFine",
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Size {
    pub fixtures: usize,
    pub stacks: usize,
    pub fx: usize,
}

impl Size {
    pub fn universes(self) -> usize {
        self.fixtures.div_ceil(HEADS_OF_A_UNIVERSE)
    }
}

// ---- The requests: calculations ----

pub fn command(command: &Value) -> Value {
    json!({"Send": {"command": command}})
}

pub fn change(edits: &Value) -> Value {
    json!({"Change": {"edits": edits}})
}

/// The requests that make the empty show ready: the tempo, and the type of the heads.
pub fn first_requests() -> Vec<Value> {
    let channels = CHANNELS.map(|does| json!({"does": does}));
    vec![
        command(&json!({"SetInternalTempo": {"bpm": 120}})),
        command(&json!({"MakeType": {"name": "Head", "channels": channels}})),
    ]
}

/// The request that gives `output` each universe of the show, as DDP to `address`.
pub fn output(output: usize, address: &str, rate: &str, size: Size) -> Value {
    command(&json!({"SetOutput": {
        "output": output,
        "kind": {"Ddp": {"address": address, "color": "Rgbw"}},
        "universes": (1..=size.universes()).collect::<Vec<_>>(),
        "rate": rate,
    }}))
}

/// The requests that make a show of the size `to` from the one of the size `from`. The scripts of
/// the FX are `scripts` in turn. The outputs come first: [`output`].
pub fn requests(from: Size, to: Size, scripts: &[&str]) -> Vec<Value> {
    let mut all = Vec::new();
    if to.fixtures > from.fixtures {
        all.push(patch(from.fixtures..to.fixtures));
        all.extend((0..GROUPS).map(|at| group(at, to.fixtures)));
    }
    let new = from.stacks..to.stacks;
    let changed = (0..to.stacks).filter(|stack| {
        let is_new = new.contains(stack);
        is_new || (*stack < FX_STACKS && to.fx > from.fx)
    });
    all.extend(changed.map(|stack| {
        let values = if stack < FX_STACKS {
            fx_values(stack, to.fx, scripts)
        } else {
            level_values(stack)
        };
        cue_stack(stack, &values, new.contains(&stack))
    }));
    all.extend(new.map(|stack| command(&json!({"Go": {"stack": stack + 1}}))));
    all
}

fn patch(heads: Range<usize>) -> Value {
    let (universe, place) = (
        heads.start / HEADS_OF_A_UNIVERSE,
        heads.start % HEADS_OF_A_UNIVERSE,
    );
    command(&json!({"PatchMany": {
        "name": "Head", "maker": "User fixtures", "model": "Head", "mode": "Channels",
        "at": {"universe": universe + 1, "address": place * CHANNELS.len() + 1},
        "quantity": heads.len(), "naming": "Keep",
    }}))
}

fn group(at: usize, fixtures: usize) -> Value {
    let members: Vec<_> = (at..fixtures)
        .step_by(GROUPS)
        .map(|head| json!({"Fixture": {"fixture": head + 1}}))
        .collect();
    command(&json!({"SetGroup": {"name": format!("Group {}", at + 1), "members": members}}))
}

/// The cue stack `stack` with 1 cue. A new one, or new values for its cue.
fn cue_stack(stack: usize, values: &Value, is_new: bool) -> Value {
    let name = format!("Cue stack {}", stack + 1);
    change(&if is_new {
        json!([
            {"Put": {"new": 1, "is": {"Stack": {"name": name}}}},
            {"Put": {"new": 2, "is": {"Cue": {"stack": {"New": 1}, "values": values}}}},
        ])
    } else {
        json!([{"Set": {"of": {"kind": "Cue", "id": stack + 1}, "to": {"values": values}}}])
    })
}

fn intensity(groups: &[Value], percent: usize) -> Value {
    json!({"on": groups, "what": {"Amount": {"of": "Intensity", "at": percent}}})
}

fn group_ref(at: usize) -> Value {
    json!({"kind": "Group", "id": at + 1})
}

fn level_values(stack: usize) -> Value {
    let on = [group_ref(stack % GROUPS)];
    json!({"rows": [intensity(&on, 51 + stack % 49)]})
}

/// The values of a cue stack with FX: 1 row of FX for each of its groups, with a layer for each FX.
fn fx_values(stack: usize, fx: usize, scripts: &[&str]) -> Value {
    let groups = || (stack..GROUPS).step_by(FX_STACKS);
    let on: Vec<_> = groups().map(group_ref).collect();
    let rows: Vec<_> = groups()
        .filter(|group| *group < fx)
        .map(|group| {
            let own = || (group..fx).step_by(GROUPS);
            let layers: Vec<_> = own().map(|at| layer(at, scripts)).collect();
            let drives: &[_] = if own().all(moves) { &[] } else { &["Colour"] };
            let fx = json!({"layers": layers, "drives": drives, "white": "Rgb"});
            json!({"key": group + 1, "on": [group_ref(group)], "fx": {"Own": fx}})
        })
        .collect();
    json!({"rows": [intensity(&on, 50)], "fx": rows})
}

/// Whether the FX `at` is a movement.
fn moves(at: usize) -> bool {
    at % 3 == 2
}

fn layer(at: usize, scripts: &[&str]) -> Value {
    let draws = match at % 3 {
        0 => json!({"Script": scripts[at / 3 % scripts.len()]}),
        1 => json!("Colour"),
        _ => {
            let width = 90;
            json!({"Move": {
                "shape": "Circle", "width": width, "height": width, "turn": 0, "spread": 100,
            }})
        }
    };
    let [red, green, blue] = colour(at);
    json!({
        "key": at + 1, "draws": draws,
        "colours": [{"red": red, "green": green, "blue": blue}],
    })
}

/// The colour of the FX `at`, counted from 0, in percent.
pub fn colour(at: usize) -> [usize; 3] {
    [100 - at % 64, at % 64, at * 7 % 64]
}

// ---- What the engine measures: calculations ----

/// What the records of a time say.
#[derive(Default)]
pub struct Records {
    pub count: usize,
    /// How long the engine worked for each frame.
    pub work: Times,
    /// How late each engine frame started.
    pub start: Times,
    pub late: u64,
    /// How late the device of an output got each frame.
    pub sent: Times,
    /// The frames that no device took.
    pub missed: u64,
    /// The time of all FX, and of all cue stacks.
    pub took: [Duration; 2],
    /// The FX that worked.
    pub fx: BTreeSet<u16>,
}

impl Records {
    pub fn add(&mut self, record: &Record) {
        let time = |ns: u32| Duration::from_nanos(u64::from(ns));
        self.count += 1;
        if let What::Frame { late, work, .. } = record.what {
            self.work.count(time(work));
            self.start.count(time(late));
            self.late += u64::from(time(late) > LATE);
        }
        if let What::Sent { outcome, late, .. } = record.what {
            self.sent.count(time(late));
            self.missed += u64::from(outcome != Outcome::Accepted);
        }
        if let What::AllFx { ns } = record.what {
            self.took[0] += time(ns);
        }
        if let What::Took { part, ns } = record.what {
            if part.kind == PartKind::Fx {
                self.fx.insert(part.number);
            }
            if part.kind == PartKind::CueStack {
                self.took[1] += time(ns);
            }
        }
    }
}

/// The channels in the DDP `packets` of 1 output, the newest packet of each place last.
pub fn channels(packets: &[Vec<u8>]) -> Vec<u8> {
    const HEADER: usize = 10;
    let mut all = Vec::new();
    for packet in packets {
        let Some((head, bytes)) = packet.split_first_chunk::<HEADER>() else {
            continue;
        };
        let [.., o0, o1, o2, o3, _, _] = *head;
        let from = u32::from_be_bytes([o0, o1, o2, o3]) as usize;
        let to = from + bytes.len();
        if all.len() < to {
            all.resize(to, 0);
        }
        all[from..to].copy_from_slice(bytes);
    }
    all
}

// ---- The actions ----

/// Sends each request, and waits for its answer. The engine must refuse none.
pub async fn build(socket: &mut Socket, requests: &[Value]) -> Result<(), Failure> {
    for request in requests {
        let reply = ask(socket, request).await?;
        if reply.get("Refused").is_some() {
            let start: String = request.to_string().chars().take(200).collect();
            return Err(format!("{start}: {reply}").into());
        }
    }
    Ok(())
}
