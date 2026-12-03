//! Round 2 of Phase 1: the breaks that a scenario of the page does not state
//! (`rounds/phase-1-round-2.md`: B13, B23) and law L2 on generated wakes (B06, B07).

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, matches};
use vm_reference::program::load;
use vm_reference::sexp::parse;

/// B13: the size of the owner is 1,024 universes. Each channel is a field of its own, and
/// the offer for the last field gives the last byte.
#[test]
fn the_last_field_at_the_owner_size() {
    let n = 524_288;
    let mut text = format!("(program full (patch (space {n})");
    for i in 0..n {
        text.push_str(&format!(
            "(channel {i} 0 0)(field {i} byte {i} fades latest (follows 0))"
        ));
    }
    text.push_str(&format!(
        ") (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
        (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1)
          (offers (arr (tag offer word (rec (field {}) (value 51200)))))))))
          (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))",
        n - 1
    ));
    let mut m = Machine::start(load(&parse(&text).unwrap()[0]).unwrap(), 4);
    let frame = m.wake(10, Vec::new()).unwrap();
    assert_eq!(frame.len(), n);
    assert_eq!((frame[n - 1].0, frame[n - 2].0), (200, 0));
}

/// B23: the address patterns of OSC 1.0.
#[test]
fn an_address_pattern_matches_as_osc_says() {
    let yes = [
        ("/desk/*", "/desk/set"),
        ("/desk/?et", "/desk/set"),
        ("/desk/[a-c]lear", "/desk/clear"),
        ("/desk/[!s]*", "/desk/clear"),
        ("/{desk,rig}/set", "/rig/set"),
        ("/*/set", "/desk/set"),
        ("level", "level"),
    ];
    let no = [
        ("/*", "/desk/set"),
        ("/desk/?", "/desk/set"),
        ("/desk/[!s]*", "/desk/set"),
        ("/{desk,rig}/set", "/room/set"),
        ("/desk/set", "/desk/sets"),
        ("/desk/[a-c", "/desk/a"),
    ];
    for (pattern, name) in yes {
        assert!(
            matches(pattern.as_bytes(), name.as_bytes()),
            "{pattern} {name}"
        );
    }
    for (pattern, name) in no {
        assert!(
            !matches(pattern.as_bytes(), name.as_bytes()),
            "{pattern} {name}"
        );
    }
}

fn log() -> vm_reference::program::Program {
    let text = "(program log (port a (int 0 255)) (port b (int 0 255))
      (patch (space 2) (channel 0 0 0) (channel 1 0 0)
        (field 0 byte 0 fades latest (follows)) (field 1 byte 1 fades latest (follows)))
      (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 2 offer))))))
      (block k (cell last (int 0 255) 0) (cell sum (int 0 255) 0)
        (on a x (set last x) (set sum (mod (+ (* 3 (cell sum)) x) 251)))
        (on b x (set sum (mod (+ (* 5 (cell sum)) (+ x (mod sent 7))) 251))))
      (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr
          (tag offer word (rec (field 0) (value (* 256 (cell k last)))))
          (tag offer word (rec (field 1) (value (* 256 (cell k sum)))))))))))
        (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))";
    load(&parse(text).unwrap()[0]).unwrap()
}

/// L2 (b), (c) and the arrival of a queue: the same entries, published at the same times,
/// give the same last frame and the same cells with one cutoff and with many, when no
/// entry is late. 300 generated cases of three kinds.
/// Kind 0: one queue, items only, each published at or after its stamp. No entry can be
/// late there: the queue keeps its arrival from wake to wake (round 2, B06).
/// Kind 1: three queues with scheduled bundles, each published at its arrival: no entry is late.
/// Kind 2: as kind 1, published later. A run with a late entry is the exception of L2 and
/// is not compared.
#[test]
fn the_cutoffs_do_not_change_the_frame() {
    let mut seed = 0x519u64;
    let mut next = |most: u64| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) % most
    };
    let mut compared = 0;
    for case in 0..300 {
        let kind = case % 3;
        // (time, queue, port, value, tag): the stamps of one queue can go back.
        let mut entries = Vec::new();
        for i in 0..(2 + next(12)) {
            let stamp = 1 + next(90) as i128;
            let tag = (kind > 0 && next(3) == 0).then(|| stamp + next(40) as i128);
            let port = if next(2) == 0 { "a" } else { "b" };
            let queue = if kind == 0 { 3 } else { 3 + next(3) as u32 };
            let wait = if kind == 1 { 0 } else { next(30) as i128 };
            entries.push((stamp, queue, port, (i * 7 + next(9)) as i128, tag, wait));
        }
        let run = |cutoffs: &[i128]| {
            let mut m = Machine::start(log(), 64);
            // The arrival of an entry: its stamp, not before the entry before it in its queue.
            let mut floor = std::collections::BTreeMap::new();
            // It is published at its arrival or later, after the entry before it in its queue.
            let mut last = std::collections::BTreeMap::new();
            let published: Vec<i128> = entries
                .iter()
                .map(|e| {
                    let at = floor.entry(e.1).or_insert(e.0);
                    *at = (*at).max(e.0);
                    let out = last.entry(e.1).or_insert(0);
                    *out = (*out).max(*at + e.5);
                    *out
                })
                .collect();
            let mut late = false;
            let (mut done, mut frame) = (vec![false; entries.len()], Vec::new());
            for &time in cutoffs {
                let mut taken: Vec<(u32, Vec<Entry>)> = (3..6).map(|q| (q, Vec::new())).collect();
                for (i, e) in entries.iter().enumerate() {
                    // A cutoff takes an entry with the arrival before its time, in queue order.
                    if !done[i] && published[i] < time {
                        done[i] = true;
                        let items = vec![(e.2.to_string(), Value::Int(e.3))];
                        taken[(e.1 - 3) as usize].1.push(match e.4 {
                            Some(tag) => Entry::Bundle {
                                owes: Default::default(),
                                stamp: e.0,
                                tag: Some(tag),
                                items,
                            },
                            None => Entry::Item {
                                stamp: e.0,
                                port: e.2.into(),
                                value: Value::Int(e.3),
                                owes: None,
                            },
                        });
                    }
                }
                frame = m.wake(time, taken).unwrap();
                late |= m.counts.contains_key("late");
            }
            (late, (frame, m.cells.clone(), m.now))
        };
        let mut many: Vec<i128> = (0..next(8)).map(|_| 1 + next(140) as i128).collect();
        many.push(400);
        many.sort();
        many.dedup();
        let ((late_one, one), (late_many, split)) = (run(&[400]), run(&many));
        if kind < 2 {
            assert!(!late_one && !late_many, "case {case}: {entries:?} {many:?}");
        }
        if !late_one && !late_many {
            compared += 1;
            assert_eq!(one, split, "case {case}: {entries:?} {many:?}");
        }
    }
    assert!(compared >= 220, "only {compared} cases had no late entry");
}
