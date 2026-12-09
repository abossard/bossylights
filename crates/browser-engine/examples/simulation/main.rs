//! Runner 1 on the command line: `cargo run -p browser-engine --example simulation -- <seeds>`.
//! For each seed from 0, one JSON line: the script, its setup commands and the trace of runner 1.
//! `contract/simulation.test.mjs` plays the same scripts on the WebAssembly build (runner 2).
//! With `lists` in place of a number, one line for each shared list: `npm run model -- --trace`
//! reads these traces.

mod runner;

use serde_json::{Value, json};
use simulation::{Script, plan};

fn main() {
    let scripts: Vec<Script> = match std::env::args().nth(1).as_deref() {
        Some("lists") => {
            let text = include_str!("../../../../contract/slice-sequences.json");
            let lists: Vec<Value> = serde_json::from_str(text).unwrap();
            lists
                .iter()
                .map(|list| {
                    Script::from_list(
                        list["case"].as_str().unwrap(),
                        list["commands"].as_array().unwrap(),
                    )
                })
                .collect()
        }
        seeds => {
            let seeds: u64 = seeds
                .and_then(|seeds| seeds.parse().ok())
                .expect("usage: simulation <number of seeds> | lists");
            (0..seeds).map(|seed| plan(seed, 1)).collect()
        }
    };
    for script in scripts {
        let line = json!({"script": script, "setup": runner::setup(&script.looks), "trace": runner::run(&script)});
        println!("{line}");
    }
}
