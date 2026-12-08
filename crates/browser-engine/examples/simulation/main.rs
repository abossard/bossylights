//! Runner 1 on the command line: `cargo run -p browser-engine --example simulation -- <seeds>`.
//! For each seed from 0, one JSON line: the script, its setup commands and the trace of runner 1.
//! `contract/simulation.test.mjs` plays the same scripts on the WebAssembly build (runner 2).

mod runner;

use serde_json::json;
use simulation::plan;

fn main() {
    let seeds: u64 = std::env::args()
        .nth(1)
        .and_then(|seeds| seeds.parse().ok())
        .expect("usage: simulation <number of seeds>");
    for seed in 0..seeds {
        let script = plan(seed, 1);
        let line = json!({"script": script, "setup": runner::setup(&script.looks), "trace": runner::run(&script)});
        println!("{line}");
    }
}
