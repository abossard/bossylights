use vm_reference::kernel::{Type, Value};
use vm_reference::machine::{Entry, InputTrace, Machine, REPORTS, Swap, prepare};
use vm_reference::mix::{Rank, Tag};
use vm_reference::program::Program;
use vm_reference::today::{LessRoom, Sizes, Tree, plain_look, text};
use vm_reference::{program, sexp};

mod trees;
use trees::{int, rec, tagged};

const MS: i128 = 1_000_000;
const TREE: Tree = Tree::one(1);
const PATCH: &str = "(channel 0 0 0) (channel 1 0 0)
    (field 0 byte 0 fades latest (follows)) (field 1 byte 1 fades latest (follows))";

fn engine(name: &str, plays: usize, tree: Tree) -> Program {
    let sizes = Sizes {
        plays,
        grabs: 1,
        grab: 1,
        connections: 1,
        ids: 1,
        outputs: 1,
        tree,
    };
    let dir = std::env::var("ENGINE").unwrap_or_else(|_| "../engine".into());
    program::load(&sexp::parse(&text(name, sizes, 2, PATCH, &dir)).unwrap()[0]).unwrap()
}

fn swap(base: &Program, to: Program, token: u64) -> Swap {
    let from = base.cell_types();
    let entries = to
        .cell_types()
        .into_iter()
        .map(|((block, cell), want)| {
            let have = &from[&(block.clone(), cell.clone())];
            let how = if vm_reference::kernel::within(have, &want) {
                "keep"
            } else {
                assert!(matches!(want, Type::Arr(..)) && block == "sources" && cell == "slots");
                "(convert (build i plays (tag slot none)))"
            };
            format!("({block} {cell} {how})")
        })
        .collect::<Vec<_>>();
    prepare(
        base,
        to,
        &sexp::parse(&entries.join(" ")).unwrap(),
        token,
        8,
    )
    .unwrap()
}

fn start(slot: u16, generation: u32, number: u16, rank: Rank, look: Value) -> (String, Value) {
    (
        "start".into(),
        rec(&[
            ("slot", int(slot)),
            ("generation", int(generation)),
            ("number", int(number)),
            ("rank", int(rank as u8)),
            ("when", int(0)),
            ("look", look),
        ]),
    )
}

fn word(field: u16) -> Value {
    tagged("word", rec(&[("field", int(field)), ("value", int(65535))]))
}

fn look(field: u16) -> Value {
    plain_look(TREE, 0, 1, false, vec![word(field)])
}

fn item(ms: i128, (port, value): (String, Value)) -> Entry {
    Entry::Item {
        stamp: ms * MS,
        port,
        value,
        owes: None,
    }
}

fn release(slot: u16, generation: u32) -> (String, Value) {
    (
        "release".into(),
        rec(&[("slot", int(slot)), ("generation", int(generation))]),
    )
}

fn held(ms: i128, tag_ms: i128, items: Vec<(String, Value)>) -> Entry {
    Entry::Bundle {
        stamp: ms * MS,
        tag: Some(tag_ms * MS),
        items,
        owes: Default::default(),
    }
}

fn wake(m: &mut Machine, ms: i128, entries: Vec<Entry>) -> Vec<(u8, Tag)> {
    m.wake(ms * MS, vec![(3, entries)]).unwrap()
}

fn attached(m: &mut Machine) {
    let data = rec(&[("output", int(0)), ("stay", int(0)), ("run", int(1))]);
    m.wake(
        0,
        vec![(
            REPORTS,
            vec![item(0, ("output".into(), tagged("attached", data)))],
        )],
    )
    .unwrap();
}

fn intensities(frame: Vec<(u8, Tag)>) -> Vec<u8> {
    frame.into_iter().map(|(byte, _)| byte).collect()
}

fn publish(m: &mut Machine, entry: Entry, limit: usize) -> Vec<usize> {
    m.publish_presses(3, entry, limit, |_| panic!("no growth expected"))
        .unwrap()
}

#[test]
fn r8_03_manual_does_not_replace_a_show_linger_with_the_same_number() {
    let mut m = Machine::start(engine("desk", 2, TREE), 8);
    attached(&mut m);
    wake(
        &mut m,
        5,
        vec![item(5, start(0, 1, 7, Rank::Show, look(0)))],
    );
    wake(&mut m, 6, vec![item(6, release(0, 1))]);
    assert_eq!(
        publish(&mut m, item(7, start(0, 2, 7, Rank::Manual, look(1))), 2),
        [1]
    );
    let frame = wake(&mut m, 7, vec![]);
    assert_eq!(frame, [(255, Tag::Source(0)), (255, Tag::Source(1))]);

    let frame = wake(
        &mut m,
        8,
        vec![item(8, start(0, 3, 7, Rank::Manual, look(1)))],
    );
    assert_eq!(frame, [(255, Tag::Source(0)), (255, Tag::Source(1))]);
    assert_eq!(m.trace[0].why, "slot");

    assert_eq!(
        publish(&mut m, item(9, start(1, 4, 7, Rank::Show, look(1))), 2),
        [0]
    );
    let frame = wake(&mut m, 9, vec![]);
    assert_eq!(frame, [(0, Tag::Rest), (255, Tag::Source(1))]);
}

#[test]
fn r8_04_two_published_starts_own_separate_slots_before_a_frame() {
    let mut m = Machine::start(engine("desk", 2, TREE), 8);
    assert_eq!(
        publish(&mut m, item(20, start(0, 1, 7, Rank::Show, look(0))), 2),
        [0]
    );
    assert_eq!(
        publish(&mut m, item(20, start(0, 2, 8, Rank::Show, look(1))), 2),
        [1]
    );
    let frame = wake(&mut m, 20, vec![]);
    assert_eq!(frame, [(255, Tag::Source(0)), (255, Tag::Source(1))]);
    let frame = wake(
        &mut m,
        21,
        vec![item(21, start(0, 3, 9, Rank::Manual, look(1)))],
    );
    assert_eq!(frame, [(255, Tag::Source(0)), (255, Tag::Source(1))]);
    assert_eq!(m.trace[0].why, "slot");
}

#[test]
fn r8_05_a_future_start_owns_its_slot_before_its_tag() {
    let mut m = Machine::start(engine("desk", 2, TREE), 8);
    attached(&mut m);
    // A raw OSC bundle also claims its resolved start, before it reaches the tag.
    let mut b = start(0, 1, 8, Rank::Show, look(1));
    b.0 = "star?".into();
    assert_eq!(
        intensities(wake(&mut m, 5, vec![held(5, 100, vec![b])])),
        [0, 0]
    );
    assert_eq!(
        publish(&mut m, item(20, start(0, 2, 7, Rank::Show, look(0))), 2),
        [1]
    );
    wake(&mut m, 20, vec![]);
    wake(&mut m, 21, vec![item(21, release(1, 2))]);
    assert_eq!(intensities(wake(&mut m, 100, vec![])), [255, 255]);
    assert_eq!(m.counts.get("refused-bundle"), None);
}

#[test]
fn r8_05_future_admission_grows_once_and_counts_the_claim_at_the_show_limit() {
    let before = engine("desk", 1, TREE);
    let mut m = Machine::start(before.clone(), 8);
    wake(
        &mut m,
        4,
        vec![item(4, start(0, 1, 7, Rank::Show, look(0)))],
    );
    let future = held(5, 100, vec![start(0, 2, 8, Rank::Show, look(1))]);
    assert_eq!(
        m.publish_presses(3, future, 2, |need| {
            Ok(swap(&before, engine("two", need, TREE), 7).into())
        })
        .unwrap(),
        [1]
    );

    let next = item(6, start(0, 3, 9, Rank::Manual, look(0)));
    assert_eq!(
        m.publish_presses(3, next.clone(), 2, |_| panic!("at the limit"))
            .unwrap_err(),
        "show-play-limit"
    );
    assert_eq!(
        m.publish_presses(3, next, 3, |need| {
            Ok(swap(&before, engine("three", need, TREE), 7).into())
        })
        .unwrap(),
        [2]
    );
    assert_eq!(
        wake(&mut m, 6, vec![]),
        [(255, Tag::Source(2)), (0, Tag::Rest)]
    );
    assert_eq!(m.reports, [(1, 7, "runs")]);

    let smaller = engine("compacted", 1, TREE);
    let compact = swap(&m.program, smaller, 8);
    m.publish(10 * MS, compact).unwrap();
    wake(&mut m, 10, vec![item(9, release(2, 3))]);
    assert_eq!(
        m.trace
            .iter()
            .find(|record| record.what == "refused-swap")
            .unwrap()
            .why,
        "held"
    );
    assert_eq!(
        wake(&mut m, 100, vec![]),
        [(255, Tag::Source(0)), (255, Tag::Source(1))]
    );
}

#[test]
fn r8_05_bundle_claims_are_all_or_none_and_d150_still_releases_at_the_tag() {
    let mut m = Machine::start(engine("desk", 1, TREE), 8);
    let two_starts = held(
        5,
        100,
        vec![
            start(0, 1, 7, Rank::Show, look(0)),
            start(0, 2, 8, Rank::Show, look(1)),
        ],
    );
    assert_eq!(
        m.publish_presses(3, two_starts, 1, |_| panic!("at the limit"))
            .unwrap_err(),
        "show-play-limit"
    );

    let mut hold = item(
        5,
        (
            "set-channel".into(),
            rec(&[("channel", int(0)), ("byte", int(200))]),
        ),
    );
    if let Entry::Item { owes, .. } = &mut hold {
        *owes = Some(("release-channel".into(), int(0)));
    }
    assert_eq!(intensities(wake(&mut m, 5, vec![hold])), [200, 0]);
    let identify = rec(&[
        ("on", Value::Arr(vec![word(1)])),
        ("off", Value::Arr(vec![])),
        ("half", int(1)),
        ("lasts", tagged("stays", rec(&[]))),
    ]);
    let messages = vec![
        start(0, 3, 8, Rank::Show, look(1)),
        ("identify".into(), identify),
        ("release-channel".into(), int(0)),
    ];
    let later = held(10, 100, messages.clone());
    assert_eq!(publish(&mut m, later, 1), [0]);
    wake(&mut m, 10, vec![]);
    assert_eq!(m.owed.len(), 1);
    let latch = |stamp, on| item(stamp, ("blackout-latch".into(), Value::Bool(on)));
    wake(&mut m, 90, vec![latch(90, true)]);
    wake(&mut m, 100, vec![]);
    assert_eq!(m.owed.len(), 0);
    let events: Vec<_> = m.trace.iter().map(|r| (r.what.as_str(), r.why)).collect();
    assert_eq!(
        events,
        [
            ("refused-bundle", "blackout"),
            ("release-channel", ""),
            ("frame", "")
        ]
    );
    assert_eq!(m.trace[0].input, Some(InputTrace::Bundle(messages)));
    assert_eq!(
        m.trace[1].input,
        Some(InputTrace::Message {
            address: "release-channel".into(),
            index: Some(2),
        })
    );
    assert_eq!(m.trace[1].value, Some(int(0)));
    assert_eq!(
        intensities(wake(&mut m, 101, vec![latch(101, false)])),
        [0, 0]
    );
    assert_eq!(
        publish(&mut m, item(102, start(0, 4, 8, Rank::Show, look(1))), 1),
        [0]
    );
    assert_eq!(intensities(wake(&mut m, 102, vec![])), [0, 255]);
}

#[test]
fn r8_06_growth_runs_at_the_press_cutoff_with_either_shrink_result() {
    let wide = Tree { words: 2, ..TREE };
    for refuses in [false, true] {
        let before = engine("before", 1, wide);
        let smaller = engine("smaller", 1, TREE);
        let mut m = Machine::start(before.clone(), 8);
        let mut first = plain_look(wide, 0, 1, false, vec![word(0)]);
        if refuses {
            let Value::Rec(look) = &mut first else {
                unreachable!()
            };
            let Value::Rec(tree) = &mut look[0].1 else {
                unreachable!()
            };
            let Value::Arr(words) = &mut tree[3].1 else {
                unreachable!()
            };
            words[1] = words[0].clone();
            tree[4].1 = int(2);
        }
        assert_eq!(
            intensities(wake(
                &mut m,
                5,
                vec![item(5, start(0, 1, 7, Rank::Show, first)),]
            )),
            [255, 0]
        );

        let pending =
            LessRoom::publish(&mut m, 10 * MS, &before, swap(&before, smaller.clone(), 7)).unwrap();
        let pressed = item(10, start(1, 2, 8, Rank::Show, look(1)));
        assert_eq!(
            m.publish_presses(3, pressed, 2, |need| {
                let unchanged = vm_reference::today::prepare_growth(
                    &before,
                    engine("grown-unchanged", need, wide),
                    8,
                    8,
                )?;
                let compacted = vm_reference::today::prepare_growth(
                    &smaller,
                    engine("grown-smaller", need, TREE),
                    8,
                    8,
                )?;
                let work = unchanged.work + compacted.work;
                let request = pending.growth(unchanged, compacted)?;
                assert_eq!(request.work(), work);
                Ok(request)
            })
            .unwrap(),
            [1]
        );
        assert_eq!(
            intensities(wake(&mut m, 10, vec![])),
            [255, 255],
            "shrink refused: {refuses}"
        );
        assert_eq!(
            m.reports,
            [
                (1, 7, if refuses { "refused" } else { "replaced" }),
                (2, 8, "runs")
            ]
        );
        assert_eq!(
            m.program.name,
            if refuses {
                "grown-unchanged"
            } else {
                "grown-smaller"
            }
        );
        assert!(pending.edit_base(&m.reports).is_none());
    }
}

#[test]
fn r8_06_an_unrelated_shrink_cannot_authorize_growth() {
    let before = engine("before", 1, TREE);
    let smaller = engine("smaller", 1, TREE);
    for (unrelated_receipt, token) in [(false, 9), (true, 7)] {
        let mut m = Machine::start(before.clone(), 8);
        wake(
            &mut m,
            5,
            vec![item(5, start(0, 1, 7, Rank::Show, look(0)))],
        );
        LessRoom::publish(&mut m, 10 * MS, &before, swap(&before, smaller.clone(), 7)).unwrap();
        let mut unrelated = Machine::start(before.clone(), 8);
        if unrelated_receipt {
            unrelated
                .publish(1, swap(&before, before.clone(), 4))
                .unwrap();
            unrelated.wake(1, vec![]).unwrap();
        }
        let pending = LessRoom::publish(
            &mut unrelated,
            10 * MS,
            &before,
            swap(&before, smaller.clone(), token),
        )
        .unwrap();
        let pressed = item(10, start(1, 2, 8, Rank::Show, look(1)));
        assert_eq!(
            m.publish_presses(3, pressed, 2, |need| {
                pending.growth(
                    swap(&before, engine("grown-before", need, TREE), 8),
                    swap(&smaller, engine("grown-smaller", need, TREE), 8),
                )
            })
            .unwrap_err(),
            "growth"
        );
        assert_eq!(intensities(wake(&mut m, 10, vec![])), [255, 0]);
        assert_eq!(m.reports, [(1, 7, "runs")]);
    }
}

#[test]
fn r8_06_a_program_edit_cannot_publish_as_press_growth() {
    for (original, changed) in [
        (
            "(on master x (set master x))",
            "(on master x (set master 0))",
        ),
        ("(field 0 byte 0", "(field 0 byte 1"),
        ("(master (cell desk master))", "(master 0)"),
    ] {
        let before = engine("before", 1, TREE);
        let mut m = Machine::start(before.clone(), 8);
        wake(
            &mut m,
            5,
            vec![item(5, start(0, 1, 7, Rank::Show, look(0)))],
        );
        let pressed = item(10, start(1, 2, 8, Rank::Show, look(1)));
        assert_eq!(
            m.publish_presses(3, pressed, 2, |need| {
                let bigger = engine("bigger", need, TREE);
                let edited = bigger.id.replace(original, changed);
                let edited = if original.starts_with("(field") {
                    edited.replace("(field 1 byte 1", "(field 1 byte 0")
                } else {
                    edited
                };
                assert_ne!(edited, bigger.id);
                let edited = program::load(&sexp::parse(&edited).unwrap()[0]).unwrap();
                Ok(swap(&before, edited, 8).into())
            })
            .unwrap_err(),
            "growth"
        );
        assert_eq!(intensities(wake(&mut m, 10, vec![])), [255, 0]);
    }
}

#[test]
fn r9_11_press_growth_cannot_copy_an_active_play_or_enlarge_other_cells() {
    for edit in ["convert", "connections", "spare"] {
        let before = engine("before", 1, TREE);
        let mut m = Machine::start(before.clone(), 8);
        wake(
            &mut m,
            5,
            vec![item(5, start(0, 1, 7, Rank::Show, look(0)))],
        );
        let pressed = item(10, start(1, 2, 8, Rank::Show, look(1)));
        let result = m.publish_presses(3, pressed, 4, |need| {
            let bigger = engine("growth", need + usize::from(edit == "spare"), TREE);
            let plain = swap(&before, bigger.clone(), 8);
            let to = if edit == "connections" {
                let source = bigger
                    .id
                    .replace("(const connections 1)", "(const connections 2)");
                program::load(&sexp::parse(&source)?[0])?
            } else {
                bigger
            };
            let map: Vec<_> = plain
                .map
                .iter()
                .map(|((block, cell), how)| {
                    let init = match (edit, cell.as_str(), how) {
                        ("connections", "holders", _) => {
                            "(convert (build i connections (tag holder on (call duty-none))))"
                                .into()
                        }
                        ("convert", "slots", _) => {
                            "(convert (build i plays (at (old sources slots) 0)))".into()
                        }
                        (_, _, vm_reference::machine::How::Keep) => "keep".into(),
                        (_, _, vm_reference::machine::How::Convert(e)) => format!("(convert {e})"),
                        _ => unreachable!(),
                    };
                    format!("({block} {cell} {init})")
                })
                .collect();
            let proposal = prepare(&before, to, &sexp::parse(&map.join(" "))?, 8, 8)?;
            Ok(proposal.into())
        });
        assert_eq!(result.unwrap_err(), "growth", "{edit}");
        assert_eq!(intensities(wake(&mut m, 10, vec![])), [255, 0]);
        assert!(m.reports.is_empty());
    }
}
