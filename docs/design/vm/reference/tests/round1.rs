//! Round 1 of Phase 1: the breaks that a scenario of the page cannot state, because the
//! runner stops with an error (`rounds/phase-1-round-1.md`: B06, B10, B13, B31).

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, prepare};
use vm_reference::program::load;
use vm_reference::scenario::run;
use vm_reference::sexp::parse;

fn fader(name: &str, most: u8) -> String {
    format!(
        "(program {name}
          (port level (int 0 255))
          (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
          (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
          (block desk (cell level (int 0 {most}) 0) (on level x (set level (min x {most}))))
          (result (rec
            (sources (arr (tag source sounds (rec (rank 2) (order 1)
              (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level)))))))))))
            (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))"
    )
}

fn level(byte: i128) -> (String, Value) {
    ("level".to_string(), Value::Int(byte))
}

/// B06: a scenario cannot give one name to two programs.
#[test]
fn a_second_program_of_one_name_is_refused() {
    let text = format!("{} {}", fader("log", 255), fader("log", 1));
    assert!(
        run(&text)
            .unwrap_err()
            .contains("two programs with the name log")
    );
}

/// B06: a swap is prepared against one text. A machine that runs another text with the
/// same name refuses it, and no cell changes.
#[test]
fn a_swap_against_another_text_of_the_same_name_is_refused() {
    let wide = || load(&parse(&fader("log", 255)).unwrap()[0]).unwrap();
    let narrow = || load(&parse(&fader("log", 1)).unwrap()[0]).unwrap();
    let mut m = Machine::start(wide(), 4);
    let item = Entry::Item {
        stamp: 5,
        port: "level".into(),
        value: Value::Int(9),
        owes: None,
    };
    assert_eq!(m.wake(10, vec![(3, vec![item])]).unwrap()[0].0, 9);
    let map = parse("(desk level keep)").unwrap();
    let swap = prepare(&narrow(), narrow(), &map, 7, 4).unwrap();
    let entry = Entry::Swap {
        stamp: 15,
        swap: Box::new(swap),
    };
    assert_eq!(m.wake(20, vec![(2, vec![entry])]).unwrap()[0].0, 9);
    assert_eq!(m.reports, vec![(1, 7, "refused")]);
    assert_eq!(m.counts["refused-swap"], 1);
}

/// B10: the value of an item is written whole. No name of a program can be in it.
#[test]
fn the_value_of_an_item_is_not_a_name() {
    let text = format!(
        "{} (start fader) (wake 20 (queue 3 (item 10 level k)))",
        fader("fader", 255)
    );
    assert_eq!(run(&text).unwrap_err(), "k is not a number");
}

/// B13: a bundle of 257 items is refused whole. 256 items in one bundle run.
#[test]
fn a_bundle_of_more_than_256_items_is_refused_whole() {
    let program = || load(&parse(&fader("fader", 255)).unwrap()[0]).unwrap();
    let bundle = |items: usize| Entry::Bundle {
        owes: Default::default(),
        stamp: 5,
        tag: None,
        items: (0..items).map(|_| level(1)).collect(),
    };
    let mut m = Machine::start(program(), 4);
    assert_eq!(m.wake(10, vec![(3, vec![bundle(257)])]).unwrap()[0].0, 0);
    assert_eq!(m.counts["refused-bundle"], 1);
    assert_eq!(m.log.len(), 1);
    assert_eq!(m.wake(20, vec![(3, vec![bundle(256)])]).unwrap()[0].0, 1);
    assert_eq!(m.log.len(), 257);
}

/// B13: one wake takes at most 256 places of commands, and a bundle has one place for each
/// item. More is not an input of a wake: the machine does not change.
#[test]
fn a_wake_takes_256_places_of_commands() {
    let program = || load(&parse(&fader("fader", 255)).unwrap()[0]).unwrap();
    let mut m = Machine::start(program(), 4);
    let bundle = |items: usize| Entry::Bundle {
        owes: Default::default(),
        stamp: 5,
        tag: None,
        items: (0..items).map(|_| level(1)).collect(),
    };
    let item = || Entry::Item {
        stamp: 6,
        port: "level".into(),
        value: Value::Int(2),
        owes: None,
    };
    let more = m.wake(
        10,
        vec![(3, vec![bundle(200)]), (4, vec![bundle(56), item()])],
    );
    assert!(more.unwrap_err().starts_with("INPUT"));
    assert_eq!((m.n, m.now), (0, 0));
    let most = m.wake(
        10,
        vec![(3, vec![bundle(200)]), (4, vec![bundle(55), item()])],
    );
    assert_eq!(most.unwrap()[0].0, 2);
}

/// B31: 256 is not a byte, so the statement is false.
#[test]
fn a_frame_statement_with_256_is_false() {
    let text = format!(
        "{} (start fader) (wake 10) (frame (0 256 0))",
        fader("fader", 255)
    );
    assert!(run(&text).unwrap_err().starts_with("FALSE"));
}
