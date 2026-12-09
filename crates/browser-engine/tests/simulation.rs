//! Runner 1 of the simulation harness on the shared lists and 256 seeds. The checks of
//! `model/Slice.tla` read each trace.

#[path = "../examples/simulation/runner.rs"]
mod runner;

use runner::run;
use serde_json::Value;
use simulation::{Action, Checker, Script, Situation, Sometimes, plan};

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

/// Which commands of a planned script a set keeps.
type Keeps = dyn Fn(&Value) -> bool + Sync;

/// The rows of the sometimes table that a set of 256 seeds never reaches. A set that never
/// reaches a row proves nothing about it.
fn never(keeps: &Keeps) -> Vec<&'static str> {
    let seeds: Vec<u64> = (0..256).collect();
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    let missing: Vec<Vec<Situation>> = std::thread::scope(|scope| {
        let runs: Vec<_> = seeds
            .chunks(seeds.len().div_ceil(cores))
            .map(|chunk| {
                scope.spawn(move || {
                    let mut sometimes = Sometimes::default();
                    for seed in chunk {
                        let mut script = plan(*seed, 1);
                        script.steps.retain(
                            |step| matches!(&step.action, Action::Command(command) if keeps(command)),
                        );
                        run(&script).iter().for_each(|event| sometimes.see(event));
                    }
                    sometimes.missing()
                })
            })
            .collect();
        runs.into_iter().map(|run| run.join().unwrap()).collect()
    });
    Situation::ALL
        .into_iter()
        .filter(|situation| missing.iter().all(|chunk| chunk.contains(situation)))
        .map(Situation::says)
        .collect()
}

#[test]
#[ignore = "a meta test of the seed set, no FR: npm run test:tools runs it"]
fn the_seeds_reach_each_situation_and_a_generator_without_blackout_does_not() {
    fn blackout(command: &Value) -> bool {
        command.get("Blackout").is_some() || command.get("SetBlackoutLatch").is_some()
    }
    // (case, the commands kept, the rows never reached)
    let cases: [(&str, &Keeps, Vec<&str>); 2] = [
        ("every command", &|_| true, vec![]),
        (
            "no Blackout and no latch",
            &|command| !blackout(command),
            vec![
                "Master set while the output is dark",
                "the Blackout hold and the latch on together, then the hold let go",
            ],
        ),
    ];
    for (case, keeps, rows) in cases {
        assert_eq!(never(keeps), rows, "{case}");
    }
}
