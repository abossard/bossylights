//! Stop condition 2 of Phase 1: the interpreter runs each example of `semantics.md` and
//! gives what the page states. The scenarios are read from the page itself.

use vm_reference::scenario::{run, scenarios};

#[test]
fn each_scenario_of_the_page_is_true() {
    let page = std::fs::read_to_string("../semantics.md").unwrap();
    let all = scenarios(&page);
    assert!(all.len() >= 5, "the page has {} scenarios", all.len());
    for (i, scenario) in all.iter().enumerate() {
        let first = run(scenario).unwrap_or_else(|reason| panic!("scenario {}: {reason}", i + 1));
        // Law L1: the same inputs give the same frames.
        assert_eq!(first, run(scenario).unwrap(), "scenario {}", i + 1);
    }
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
