//! Stop condition 2 of Phase 1: the interpreter runs each example of `semantics.md` and
//! gives what the page states. The scenarios are read from the page itself.

use vm_reference::scenario::{run, scenarios};

fn each_scenario_is_true(path: &str, least: usize) {
    let page = std::fs::read_to_string(path).unwrap();
    let all = scenarios(&page);
    assert!(all.len() >= least, "{path} has {} scenarios", all.len());
    for (i, scenario) in all.iter().enumerate() {
        let first =
            run(scenario).unwrap_or_else(|reason| panic!("{path}, scenario {}: {reason}", i + 1));
        // Law L1: the same inputs give the same frames.
        assert_eq!(first, run(scenario).unwrap(), "{path}, scenario {}", i + 1);
    }
}

#[test]
fn each_scenario_of_the_page_is_true() {
    each_scenario_is_true("../semantics.md", 6);
}

/// The answers to the breaks of round 1: one scenario for each break that the runner shows.
#[test]
fn each_scenario_of_round_1_is_true() {
    each_scenario_is_true("../rounds/phase-1-round-1.md", 25);
}

/// The answers to the breaks of round 2.
#[test]
fn each_scenario_of_round_2_is_true() {
    each_scenario_is_true("../rounds/phase-1-round-2.md", 25);
}

/// The answers of round 3, and the rule that round 2 left open (B10).
#[test]
fn each_scenario_of_round_3_is_true() {
    each_scenario_is_true("../rounds/phase-1-round-3.md", 19);
}

/// A scenario that states a wrong byte is found: the runner does not accept each text.
#[test]
fn a_false_statement_is_found() {
    let page = std::fs::read_to_string("../semantics.md").unwrap();
    let first = &scenarios(&page)[0];
    assert!(first.contains("(frame (0 200 0))"));
    let wrong = first.replace("(frame (0 200 0))", "(frame (0 201 0))");
    assert!(run(&wrong).unwrap_err().starts_with("FALSE"));
}
