//! Runner 1 of the simulation harness (`research/simulation-testing.md`): the in-browser engine,
//! native, on one thread, through its port. The time comes from the script. A tick each 1/44 s
//! gives the `Changed` of a subscription. The checks of `model/Slice.tla` read the trace.

use browser_engine::Browser;
use core::time::Duration;
use engine_core::Universes;
use serde_json::{Value, json};
use simulation::{Checker, Event, Mark, Observation, Play, Reply, Script, TICK_US, marker, plan};
use std::collections::BTreeMap;

/// The setup of `looks`: a strip of two RGB pixels at 1/1, and one step for each look.
fn setup(looks: &[(u16, [u8; 3])]) -> Vec<Value> {
    let strip = json!({"PatchStrip": {"name": "Bar", "pixels": 2, "color": "Rgb", "at": {"universe": 1, "address": 1}}});
    let steps = looks.iter().map(|&(look, [red, green, blue])| {
        let wide = |byte: u8| u16::from(byte) * 257;
        json!({"PutStep": {"look": look, "name": "L", "step": {"target": {"Fixture": {"fixture": 1}}, "values": {"colour": {"red": wide(red), "green": wide(green), "blue": wide(blue)}}}}})
    });
    [strip].into_iter().chain(steps).collect()
}

fn send(engine: &mut Browser, command: &Value, at_us: u64) -> Value {
    let request = json!({"Send": {"command": command}}).to_string();
    serde_json::from_str(&engine.request(&request, Duration::from_micros(at_us))).unwrap()
}

/// The trace reply of a wire reply.
fn reply(wire: &Value) -> Reply {
    match wire {
        Value::String(name) if name == "Accepted" => Reply::Accepted,
        Value::Object(body) if body.contains_key("Started") => Reply::Started {
            slot: serde_json::from_value(body["Started"]["play"]["slot"].clone()).unwrap(),
            generation: serde_json::from_value(body["Started"]["play"]["generation"].clone())
                .unwrap(),
        },
        Value::Object(body) if body.contains_key("Refused") => Reply::Refused {
            reason: serde_json::from_value(body["Refused"]["reason"].clone())
                .unwrap_or_else(|_| panic!("not a slice refusal: {wire}")),
        },
        other @ (Value::Null
        | Value::Bool(_)
        | Value::Number(_)
        | Value::String(_)
        | Value::Array(_)
        | Value::Object(_)) => panic!("not a slice reply: {other}"),
    }
}

/// The marker channels of `hands`: the held value of each.
type Held = BTreeMap<u8, u8>;

/// The observation of one picture or change: its state and frame, with the held marker of each
/// hand.
fn observe(message: &Value, held: &Held) -> Observation {
    let state = &message["state"];
    let frame = &message["frame"][0];
    let byte = |address: u16| frame[usize::from(address) - 1].as_u64().unwrap() as u8;
    Observation {
        master: state["master"].as_u64().unwrap() as u8,
        latched: state["blackout_hold"]["latched"].as_bool().unwrap(),
        holders: state["blackout_hold"]["holders"].as_u64().unwrap() as u32,
        dark: state["blackout"].as_bool().unwrap(),
        plays: state["plays"]
            .as_array()
            .unwrap()
            .iter()
            .map(|play| Play {
                slot: play["play"]["slot"].as_u64().unwrap() as u8,
                generation: play["play"]["generation"].as_u64().unwrap() as u32,
                look: play["look"].as_u64().unwrap() as u16,
            })
            .collect(),
        light: core::array::from_fn(|index| byte(index as u16 + 1)),
        marks: held
            .iter()
            .map(|(&hand, &held)| Mark {
                hand,
                held,
                byte: byte(marker(hand)),
            })
            .collect(),
    }
}

/// The frame at `at_us`: the `Changed` of the subscription. It also takes the new held values of
/// the marker channels.
fn tick(engine: &mut Browser, at_us: u64, held: &mut Held) -> Event {
    let text = engine.tick(Duration::from_micros(at_us)).unwrap();
    let changed = &serde_json::from_str::<Value>(&text).unwrap()["Changed"];
    for change in changed["channels"].as_array().unwrap() {
        let hand = held
            .keys()
            .copied()
            .find(|&hand| change["universe"] == 1 && change["address"] == marker(hand));
        if let Some(hand) = hand {
            held.insert(hand, change["value"].as_u64().unwrap() as u8);
        }
    }
    Event::Tick(observe(changed, held))
}

/// Plays `script` on a new engine and gives the trace. A tick at the time of a step comes after
/// the step. One last tick follows the last step.
fn run(script: &Script) -> Vec<Event> {
    let mut engine = Browser::new(Universes::new(1).unwrap());
    for command in setup(&script.looks) {
        let wire = send(&mut engine, &command, 0);
        assert!(
            ["Patched", "Accepted"]
                .iter()
                .any(|kind| wire.get(kind).is_some() || wire == *kind),
            "{}: setup {command}: {wire}",
            script.case
        );
    }
    let mut held: Held = script.steps.iter().map(|step| (step.hand, 0)).collect();
    let text = engine.request("\"Subscribe\"", Duration::ZERO);
    assert!(
        text.starts_with("{\"Picture\""),
        "{}: subscribe",
        script.case
    );
    let mut sent = BTreeMap::<u8, usize>::new();
    let mut trace = Vec::new();
    let mut ticks = 0;
    for step in &script.steps {
        while ticks * TICK_US < step.at_us {
            trace.push(tick(&mut engine, ticks * TICK_US, &mut held));
            ticks += 1;
        }
        let n = sent.entry(step.hand).or_default();
        *n += 1;
        trace.push(Event::Send {
            hand: step.hand,
            n: *n,
            command: step.command.clone(),
        });
        let wire = send(&mut engine, &step.command, step.at_us);
        trace.push(Event::TakeHead {
            hand: step.hand,
            n: *n,
            reply: reply(&wire),
        });
    }
    trace.push(tick(&mut engine, ticks * TICK_US, &mut held));
    trace
}

/// The first broken invariant of the run of `script`, with its case: for a planned script, the
/// seed.
fn check(script: &Script) -> Result<(), String> {
    let mut checker = Checker::new(&script.looks);
    run(script).iter().try_for_each(|event| {
        checker.see(event).map_err(|failure| {
            format!(
                "simulation: {}, runner 1, event {}, {:?}: expected {}, actual {}",
                script.case, failure.event, failure.invariant, failure.expected, failure.actual
            )
        })
    })
}

#[test]
fn the_shared_lists_and_256_seeds_keep_the_invariants_of_the_model() {
    let text = include_str!("../../../contract/slice-sequences.json");
    let lists: Vec<Value> = serde_json::from_str(text).unwrap();
    let shared = lists.iter().map(|list| {
        Script::from_list(
            list["case"].as_str().unwrap(),
            list["commands"].as_array().unwrap(),
        )
    });
    let scripts: Vec<Script> = shared.chain((0..256).map(|seed| plan(seed, 1))).collect();
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    let failures: Vec<String> = std::thread::scope(|scope| {
        let runs: Vec<_> = scripts
            .chunks(scripts.len().div_ceil(cores))
            .map(|chunk| {
                scope.spawn(|| {
                    chunk
                        .iter()
                        .filter_map(|script| check(script).err())
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        runs.into_iter()
            .flat_map(|run| run.join().unwrap())
            .collect()
    });
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}
