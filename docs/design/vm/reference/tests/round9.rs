//! Directed checks from phase 1, round 9.

use vm_reference::machine::{Entry, Machine, PROGRAMS, prepare};
use vm_reference::{program, scenario, sexp};

fn program_text(name: &str, body: &str) -> String {
    format!("(program {name} {body}
        (patch (space 1))
        (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
        (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free)))
            (master 255) (blackout false) (identify (arr (tag offer gap))))))")
}

#[test]
fn r9_07_a_busy_wake_can_shrink_before_its_frame() {
    let big = program_text(
        "big",
        "(port x (arr 64 (int 0 255))) (block desk (cell a (arr 64 (int 0 255)) (build i 64 0)) (on x v (set a v) (count called 1)))",
    );
    let small = program_text("small", "");
    let mid = program_text("mid", "");
    let items = format!("(item 2 x (arr {}))", "7 ".repeat(64)).repeat(100);
    for (first, swaps, last) in [
        ("big", "(publish 3 1 big small)", "(receipts (1 1 runs))"),
        (
            "mid",
            "(publish 1 1 mid big (desk a start)) (publish 3 2 big small)",
            "(receipts (1 1 replaced) (2 2 runs))",
        ),
    ] {
        scenario::run(&format!(
            "{big} {small} {mid} (start {first} 1) {swaps}
            (wake 5 (queue 3 {items})) (count called 100) {last}"
        ))
        .unwrap();
    }
    // The held call runs between the two swaps. The first swap refuses on its base.
    scenario::run(&format!(
        "{big} {small} {mid} (start big 1)
        (wake 1 (queue 3 (bundle 1 3 (x (arr 7)))))
        (publish 2 1 mid small) (publish 4 2 big small)
        (wake 5 (queue 3 {items})) (count called 101) (receipts (1 1 refused) (2 2 runs))"
    ))
    .unwrap();
}

#[test]
fn r9_07_the_cutoff_uses_separate_maxima_for_queue_store_and_frame() {
    let load = |text: String| program::load(&sexp::parse(&text).unwrap()[0]).unwrap();
    let io = load(program_text(
        "io",
        "(port x (arr 64 (int 0 255))) (block desk (on x v (count called 1)))",
    ));
    let render = load(
        program_text("render", "")
            .replace("(master 255)", "(master (for i 512 (m (int 0 255) 255) m))"),
    );
    assert!(
        io.place_bound > render.place_bound
            && io.due_bound > render.due_bound
            && io.frame_bound < render.frame_bound
    );
    let swap = prepare(&io, render.clone(), &[], 9, 1).unwrap();
    let mut m = Machine::start(io.clone(), 1);
    let expected = m.wake_bound() - io.frame_bound + render.frame_bound + swap.bound + 2;
    let incoming = [(
        PROGRAMS,
        vec![Entry::Told {
            t1: None,
            written: None,
            output_times: None,
            entry: Box::new(Entry::Swap {
                stamp: 3,
                swap: Box::new(swap.clone()),
            }),
        }],
    )];
    assert_eq!(m.cutoff_bound(&incoming).unwrap(), expected);
    m.publish(3, swap).unwrap();
    assert_eq!(m.cutoff_bound(&[]).unwrap(), expected);
    m.wake(3, vec![]).unwrap();
    assert!(m.spent <= expected);
}

#[test]
fn r9_13_program_words_do_not_hide_machine_refusals_or_counts() {
    let load = |part: String| {
        program::load(
            &sexp::parse(&program_text(
                "words",
                &format!("(port input bool) (block desk (on input x {part}))"),
            ))
            .unwrap()[0],
        )
    };
    let page = include_str!("../../semantics.md");
    let reasons = page
        .split_once("**The reason.**")
        .unwrap()
        .1
        .split_once("**The trace**")
        .unwrap()
        .0;
    let counts = page
        .split_once("**The counts** of the machine itself")
        .unwrap()
        .1
        .split_once("A `count` statement")
        .unwrap()
        .0;
    for word in ["room", "claimed", "slot"] {
        assert!(program::REASONS.contains(&word));
    }
    for word in ["trace-lost", "refused-publish"] {
        assert!(program::COUNTS.contains(&word));
    }
    for word in program::REASONS {
        assert!(reasons.contains(&format!("`{word}`")), "{word}");
        assert!(load(format!("(refuse {word})")).is_err());
    }
    for word in program::COUNTS {
        assert!(counts.contains(&format!("`{word}`")), "{word}");
        assert!(load(format!("(count {word} 1)")).is_err());
    }
    assert!(load("(count my-count 1) (refuse my-reason)".into()).is_ok());
}
