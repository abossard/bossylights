//! Runner 1 of the simulation harness on the shared lists and 256 seeds. The checks of
//! `model/Slice.tla` read each trace.

#[path = "../examples/simulation/runner.rs"]
mod runner;

use runner::run;
use serde_json::Value;
use simulation::{Checker, Script, plan};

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
