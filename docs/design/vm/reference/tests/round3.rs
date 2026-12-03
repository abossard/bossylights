//! Round 3 of Phase 1. The rule that round 2 left open (`rounds/phase-1-round-3.md`, "B10 of
//! round 2"): an item with a field number that arrives after a patch swap reaches its own
//! field, or it is refused. It never reaches another field.

use std::collections::{BTreeMap, BTreeSet};
use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, prepare};
use vm_reference::program::{Program, load};
use vm_reference::sexp::parse;

/// SplitMix64: a small generator with a seed, so each case can be made again.
struct Gen(u64);
impl Gen {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

const SPACE: u32 = 8;

/// A patch as the generator knows it: for each field number, the fixture that has it and
/// the channel of that fixture. A fixture is the truth that no program text has.
#[derive(Clone, Default)]
struct Rig {
    fields: BTreeMap<u64, (u32, u32)>,
    next: u64,
}

fn program(name: &str, rig: &Rig) -> Program {
    let mut patch = format!("(space {SPACE}) (next {})", rig.next);
    for at in 0..SPACE {
        patch.push_str(&format!(" (channel {at} 0 0)"));
    }
    for (number, (_, at)) in &rig.fields {
        patch.push_str(&format!(
            " (field {number} byte {at} fades latest (follows))"
        ));
    }
    let text = format!(
        "(program {name} (patch {patch})
          (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
          (port grab offer)
          (block k (cell o offer (tag offer gap)) (on grab v (set o v)))
          (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o)))))))
            (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))"
    );
    load(&parse(&text).unwrap()[0]).unwrap()
}

fn word(number: u64, byte: u8) -> Value {
    Value::Variant(
        "word".into(),
        Box::new(Value::Rec(vec![
            ("field".into(), Value::Int(i128::from(number))),
            ("value".into(), Value::Int(i128::from(byte) * 256)),
        ])),
    )
}

fn grab(stamp: i128, value: Value) -> Vec<(u32, Vec<Entry>)> {
    let item = Entry::Item {
        stamp,
        port: "grab".into(),
        value,
        owes: None,
    };
    vec![(3, vec![item])]
}

/// Generated chains of patch swaps. Each new patch keeps some fields, moves some to other
/// channels, removes some and brings new ones. Some patches are wrong: they use a removed
/// number again, or their `next` goes down. After each swap, an item comes for each number
/// that a patch of this machine had, and for two numbers that no patch had yet.
#[test]
fn an_item_reaches_its_own_field_or_nothing() {
    let (mut refused_swaps, mut moved, mut gone) = (0, 0, 0);
    for seed in 0..300u64 {
        let mut g = Gen(seed);
        let mut rig = Rig::default();
        let mut fixture = 0u32;
        // Each number that a patch in force had, with its fixture: one fixture for one number.
        let mut ever: BTreeMap<u64, u32> = BTreeMap::new();
        let mut m = Machine::start(program("p0", &rig), 4);
        let mut time = 0i128;
        for step in 1..=10u64 {
            // The new patch.
            let mut new = Rig {
                fields: BTreeMap::new(),
                next: rig.next,
            };
            let mut free: Vec<u32> = (0..SPACE).collect();
            for (number, (who, at)) in &rig.fields {
                if g.below(10) < 7 {
                    let at = if g.below(4) == 0 {
                        free[g.below(free.len() as u64) as usize]
                    } else {
                        *at
                    };
                    free.retain(|c| *c != at);
                    new.fields.insert(*number, (*who, at));
                }
            }
            let mut honest = true;
            for _ in 0..g.below(3) {
                if free.is_empty() {
                    break;
                }
                let at = free.remove(g.below(free.len() as u64) as usize);
                let removed: Vec<u64> = (0..rig.next)
                    .filter(|k| !rig.fields.contains_key(k) && !new.fields.contains_key(k))
                    .collect();
                fixture += 1;
                let number = if !removed.is_empty() && g.below(4) == 0 {
                    // Wrong: a number that the patch in force does not have, below its `next`.
                    honest = false;
                    removed[g.below(removed.len() as u64) as usize]
                } else {
                    new.next += 1 + g.below(3);
                    new.next - 1
                };
                new.fields.insert(number, (fixture, at));
            }
            let least = new.fields.keys().next_back().map_or(0, |k| k + 1);
            if least < rig.next && g.below(8) == 0 {
                // Wrong: `next` goes down.
                new.next = least;
                honest = false;
            }
            let to = program(&format!("p{step}"), &new);
            let map = parse("(k o keep)").unwrap();
            let swap = prepare(&m.program, to, &map, step, m.places);
            assert_eq!(swap.is_ok(), honest, "seed {seed}, step {step}");
            let Ok(swap) = swap else {
                refused_swaps += 1;
                continue;
            };
            time += 10;
            let entry = Entry::Swap {
                stamp: time,
                swap: Box::new(swap),
            };
            m.wake(time, vec![(2, vec![entry])]).unwrap();
            assert_eq!(m.reports, vec![(m.reports[0].0, step, "runs")]);
            for (number, (who, at)) in &new.fields {
                if rig.fields.get(number).is_some_and(|(_, old)| old != at) {
                    moved += 1;
                }
                // A number names one fixture for the life of the machine.
                assert_eq!(*ever.entry(*number).or_insert(*who), *who, "seed {seed}");
            }
            rig = new;
            // An item for each number that was ever there, and for two that were not.
            let numbers: BTreeSet<u64> = ever
                .keys()
                .copied()
                .chain([rig.next, rig.next + 7])
                .collect();
            for number in numbers {
                time += 10;
                m.wake(
                    time,
                    grab(
                        time,
                        Value::Variant("gap".into(), Box::new(Value::Rec(Vec::new()))),
                    ),
                )
                .unwrap();
                time += 10;
                let byte = 1 + g.below(255) as u8;
                let frame = m.wake(time, grab(time, word(number, byte))).unwrap();
                let record = &m.trace[0];
                // The channel of the fixture that has this number, in the patch in force.
                let own = rig.fields.get(&number).map(|(_, at)| *at);
                for at in 0..SPACE {
                    let want = if own == Some(at) { byte } else { 0 };
                    assert_eq!(frame[at as usize].0, want, "seed {seed}, number {number}");
                }
                match own {
                    Some(_) => assert_eq!((record.what.as_str(), record.why), ("grab", "")),
                    None => {
                        gone += 1;
                        assert_eq!(
                            (record.what.as_str(), record.why),
                            ("refused-item", "field"),
                            "seed {seed}, number {number}"
                        );
                    }
                }
            }
        }
    }
    // The cases have each kind: a wrong patch, a field on a new channel, a number that is gone.
    assert!(refused_swaps > 100 && moved > 100 && gone > 1000);
}
