//! Part 2E: the decisions of round 3 in the machine (`../rounds/phase-1-round-3.md`, B08,
//! B16, B18, B21: each is option A). Each test is a scenario of the page language.

use vm_reference::scenario::run;

/// A desk with one level. `off` sets it to 0. `never` refuses its entry. In the program
/// `strict`, `off` can refuse.
fn desk(name: &str, off: &str) -> String {
    format!(
        "(program {name}
          (port level (int 0 255)) (port off (rec)) (port never (rec))
          (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
          (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
          (block desk
            (cell level (int 0 255) 0)
            (on level x (set level x))
            (on off x {off})
            (on never x (refuse no)))
          (result (rec
            (sources (arr (tag source sounds (rec (rank 2) (order 1)
              (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level)))))))))))
            (raw (arr (tag raw free))) (master 255) (blackout false)
            (identify (arr (tag offer gap))))))"
    )
}
fn scenario(text: &str) {
    let programs = desk("desk", "(set level 0)") + &desk("strict", "(refuse no)");
    if let Err(why) = run(&format!("{programs} (start desk) {text}")) {
        panic!("{why}");
    }
}

/// B08: the two cases of the report. A hold in a bundle states its release, and a release
/// in a bundle is the release that the engine owes.
#[test]
fn b08_a_bundle_has_a_hold_and_a_release() {
    scenario(
        "(wake 10 (queue 3 (bundle 5 now (level 200 (owes level 0)))))
         (frame (0 200 0)) (owed 1)
         (wake 20 (queue 3 (bundle 15 now (level 0))))
         (frame (0 0 0)) (owed 0) (count refused-bundle 0)",
    );
    // The press and its release in one bundle.
    scenario(
        "(wake 10 (queue 3 (bundle 5 now (level 200 (owes level 0)) (level 0))))
         (frame (0 0 0)) (owed 0)",
    );
    // A release of another queue is not this release.
    scenario(
        "(wake 10 (queue 3 (bundle 5 now (level 200 (owes level 0)))))
         (wake 20 (queue 4 (bundle 15 now (level 0))))
         (frame (0 0 0)) (owed 1)",
    );
}

/// A bundle is taken with each release, or not at all: a release that no port takes, and a
/// release whose port can refuse, refuse the bundle whole.
#[test]
fn b08_a_bundle_with_a_hold_is_taken_with_its_release_or_not_at_all() {
    scenario(
        "(wake 10 (queue 3 (bundle 5 now (level 100) (level 200 (owes nothing 0)))))
         (trace (3 1 refused-bundle release) (frame)) (frame (0 0 0)) (owed 0)
         (wake 20 (queue 3 (bundle 15 now (level 200 (owes never (rec))))))
         (trace (3 2 refused-bundle release) (frame)) (frame (0 0 0)) (owed 0)
         (wake 30 (queue 3 (bundle 25 now (level 200 (owes level 300)))))
         (trace (3 3 refused-bundle release) (frame)) (frame (0 0 0)) (owed 0)",
    );
}

/// The ordinary calls roll back. An immediate owed release then runs once (R9-06).
#[test]
fn r9_06_a_refused_immediate_bundle_settles_the_owed_release() {
    scenario(
        "(wake 10 (queue 3 (item 5 level 200 (owes level 0)))) (owed 1)
         (wake 20 (queue 3 (bundle 15 now (level 0) (never (rec)))))
         (trace (3 2 refused-bundle no) (3 2 level) (frame)) (frame (0 0 0)) (owed 0)
         (wake 30 (queue 3 (item 25 level 0)))
         (frame (0 0 0)) (owed 0)",
    );
}

/// The places. A bundle of 128 holds takes 128 places and keeps 128 for the releases: 256.
/// With 129 holds it is refused with `owed`. With 257 messages that are owed releases and
/// no other message it would need no place: a bundle has at most 256 messages.
#[test]
fn b08_each_hold_of_a_bundle_keeps_a_place_for_its_release() {
    let holds = |n: usize| "(level 200 (owes level 0))".repeat(n);
    scenario(&format!(
        "(wake 10 (queue 3 (bundle 5 now {})))
         (trace (3 1 refused-bundle owed) (frame)) (owed 0) (frame (0 0 0))
         (wake 20 (queue 3 (bundle 15 now {})))
         (owed 128) (frame (0 200 0))
         (wake 30 (queue 3 (bundle 25 now {})))
         (owed 0) (frame (0 0 0)) (count refused-bundle 1)",
        holds(129),
        holds(128),
        "(level 0)".repeat(128),
    ));
    // A hold in a held bundle keeps its place from the turn in which the bundle is
    // accepted: 255 places are free, and the item 256 of the next wake finds none.
    scenario(&format!(
        "(wake 10 (queue 3 (bundle 5 500 (level 200 (owes level 0)))))
         (wake 20 (queue 3 {}))
         (count refused-item 1) (owed 0)",
        "(item 15 level 7)".repeat(256),
    ));
}

/// A scheduled bundle. Its hold runs at its tag, and the engine owes the release from
/// then. A release that comes before the tag is no owed release: it is an item as each
/// other. So the adapter sends the release of such a hold not before the tag: when the
/// hold ends before it, as a bundle with the same tag, which runs after the hold.
#[test]
fn b08_a_hold_in_a_scheduled_bundle_is_owed_from_its_tag() {
    scenario(
        "(wake 10 (queue 3 (bundle 5 50 (level 200 (owes level 0)))))
         (frame (0 0 0)) (owed 0)
         (wake 20 (queue 3 (item 15 level 0)))
         (owed 0) (count refused-item 0)
         (wake 60)
         (frame (0 200 0)) (owed 1)
         (wake 70 (queue 3 (item 65 level 0)))
         (frame (0 0 0)) (owed 0)",
    );
    scenario(
        "(wake 10 (queue 3 (bundle 5 50 (level 200 (owes level 0))) (bundle 6 50 (level 0))))
         (frame (0 0 0)) (owed 0)
         (wake 60)
         (order (50 level) (50 level) (60 frame)) (frame (0 0 0)) (owed 0)",
    );
}

/// A release in a scheduled bundle is the owed release when the bundle runs, not before:
/// neither admission nor the wait for the tag consumes the obligation.
#[test]
fn b08_a_release_in_a_scheduled_bundle_is_taken_when_the_bundle_runs() {
    scenario(
        "(wake 10 (queue 3 (item 5 level 200 (owes level 0))))
         (wake 20 (queue 3 (bundle 15 50 (level 0))))
         (frame (0 200 0)) (owed 1)
         (wake 60)
         (frame (0 0 0)) (owed 0)",
    );
    // The adapter sends the release before the tag: the bundle runs as items then.
    scenario(
        "(wake 10 (queue 3 (item 5 level 200 (owes level 0))))
         (wake 20 (queue 3 (bundle 15 50 (level 0))))
         (wake 30 (queue 3 (item 25 level 0)))
         (frame (0 0 0)) (owed 0)
         (wake 60)
         (frame (0 0 0)) (owed 0) (count refused-bundle 0)",
    );
}

/// D150: both sides of the refusing item contain an owed release. One hold starts
/// after admission. A duplicate message has no second obligation, and the release
/// of the other channel belongs to queue 4, not to the bundle.
#[test]
fn d150_a_refused_held_bundle_runs_only_its_owed_releases_at_the_tag() {
    let text = "(program pair
        (port left (int 0 255)) (port right (int 0 255)) (port never (rec))
        (patch (space 2) (channel 0 0 0) (channel 1 0 0))
        (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
        (block k (cell a (int 0 255) 0) (cell b (int 0 255) 0)
          (on left x (set a x)) (on right x (set b x)) (on never x (refuse no)))
        (result (rec (sources (arr (tag s silent)))
          (raw (arr (tag raw held (rec (channel 0) (byte (cell k a))))
                    (tag raw held (rec (channel 1) (byte (cell k b))))))
          (master 255) (blackout false) (identify (arr (tag offer gap))))))
      (start pair 6)
      (wake 10 (queue 3 (item 5 left 200 (owes left 9)))
               (queue 4 (item 5 right 180 (owes right 0))))
      (wake 20 (queue 3 (bundle 15 50 (right 7 (owes right 0)) (left 9) (never (rec))
                                      (left 0) (left 9) (right 0))))
      (trace (3 2 held) (frame)) (owed 2)
      (wake 40 (queue 3 (item 35 left 200 (owes left 0))))
      (frame (0 200 raw) (1 180 raw)) (owed 3)
      (wake 60)
      (frame (0 0 raw) (1 180 raw)) (owed 1)
      (trace (3 2 refused-bundle no) (3 2 left) (3 2 left) (frame))
      (order (50 left) (50 left) (60 frame))
      (wake 70 (queue 4 (item 65 right 0))) (frame (0 0 raw) (1 0 raw)) (owed 0)";
    run(text).unwrap();
}

/// A swap cannot refuse the release of a hold that waits in a held bundle: in the program
/// `strict` the port `off` can refuse, so the swap is refused with `release`.
#[test]
fn b08_a_swap_cannot_refuse_the_release_of_a_hold_in_a_held_bundle() {
    scenario(
        "(wake 10 (queue 3 (bundle 5 50 (level 200 (owes off (rec))))))
         (wake 20 (queue 2 (swap 15 7 desk strict (desk level keep))))
         (trace (2 1 refused-swap release) (frame)) (reports (7 refused))
         (wake 60)
         (frame (0 200 0)) (owed 1)
         (wake 70 (queue 3 (item 65 off (rec))))
         (frame (0 0 0)) (owed 0)",
    );
}

/// A release in a bundle has the kept place of the owed release: 192 releases are owed, so
/// 64 places are free, and a bundle of the 192 releases is taken.
#[test]
fn b08_a_release_in_a_bundle_has_its_kept_place() {
    let holds = |n: usize| "(item 5 level 200 (owes level 0))".repeat(n);
    scenario(&format!(
        "(wake 10 (queue 3 {})) (owed 128)
         (wake 20 (queue 3 {})) (owed 192)
         (wake 30 (queue 3 (bundle 25 now {})))
         (owed 0) (frame (0 0 0)) (count refused-bundle 0)",
        holds(128),
        holds(64),
        "(level 0)".repeat(192),
    ));
}

/// A release in a bundle runs as the patch in force has it, as an owed release that comes
/// as an item (S6): a swap removed field 1, and the release names it. It is not refused.
#[test]
fn b08_a_release_in_a_bundle_runs_after_a_swap_removed_its_field() {
    let program = |name: &str, patch: &str| {
        format!(
            "(program {name} (patch (space 2) (channel 0 0 0) (channel 1 0 0) {patch})
              (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
              (port grab offer)
              (block k (cell o offer (tag offer gap)) (on grab v (set o v)))
              (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o)))))))
                (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))"
        )
    };
    let two = "(field 0 byte 0 fades latest (follows)) (field 1 byte 1 fades latest (follows))";
    let one = "(field 0 byte 0 fades latest (follows)) (next 2)";
    let word = |value: u16| format!("(tag word (rec (field 1) (value {value})))");
    let text = format!(
        "{} {} (start two)
         (wake 10 (queue 3 (item 5 grab {} (owes grab {}))))
         (frame (1 255 0)) (owed 1)
         (wake 20 (queue 2 (swap 15 7 two one (k o keep))))
         (reports (7 runs)) (owed 1)
         (wake 30 (queue 3 (bundle 25 now (grab {}))))
         (owed 0) (count refused-bundle 0)",
        program("two", two),
        program("one", one),
        word(65_535),
        word(0),
        word(0),
    );
    if let Err(why) = run(&text) {
        panic!("{why}");
    }
}

/// B16: the scenario of the report. The written tags 43 and 44, in units of 2^-32 s, are
/// both the time 11 ns for the machine. The trace has each tag as it was written, and the
/// time `t1` at which the adapter got each packet. The machine reads neither: the frame
/// and the order are the same with them and without them.
#[test]
fn b16_the_trace_has_t1_and_the_tag_as_it_was_written() {
    let wake = |with: bool| {
        let from = |t1: u32, entry: &str| match with {
            true => format!("(from {t1} {entry})"),
            false => entry.to_string(),
        };
        format!(
            "(wake 20 (queue 3 {} {} {} (item 9 level 20)))
             (trace (3 1 held) (3 2 held) (3 3 level) (3 4 level) (3 1 level) (3 2 level) (frame))
             (order (8 level) (9 level) (11 level) (11 level) (20 frame))
             (frame (0 18 0))",
            from(3, "(bundle 5 (osc 43) (level 17))"),
            from(4, "(bundle 6 (osc 44) (level 18))"),
            from(7, "(item 8 level 19)"),
        )
    };
    scenario(&format!(
        "{} (origin (3 1 3 43) (3 2 4 44) (3 3 7 none) (3 4 none none) (3 1 3 43) (3 2 4 44))",
        wake(true)
    ));
    scenario(&format!(
        "{} (origin (3 1 none 43) (3 2 none 44) (3 3 none none) (3 4 none none) (3 1 none 43) (3 2 none 44))",
        wake(false)
    ));
    // Each bundle of a packet has the `t1` of the packet and its own tag. A packet that
    // the adapter refused whole has both too. A tag that is a number of ns in the
    // scenario was not written as an OSC tag: `none`.
    scenario(
        "(wake 20 (queue 3
           (from 3 (bundle 5 (osc 43) (level 1) (bundle (osc 90) (level 2))))
           (from 4 (bundle 6 (osc 100) (bundle (osc 50) (level 3))))
           (from 5 (bundle 7 30 (level 4)))))
         (trace (3 1 held) (3 2 held) (3 3 refused-bundle packet) (3 4 held) (3 1 level) (frame))
         (origin (3 1 3 43) (3 2 3 90) (3 3 4 100) (3 4 5 none) (3 1 3 43))
         (wake 40)
         (origin (3 2 3 90) (3 4 5 none))",
    );
}

/// B18: the scenario of the report. An empty wake, and a wake of 256 items that no port
/// takes. The frame instant has the same count. The second wake writes 256 records of a
/// refusal, and the count of the wake has them. Both are within the bound of a wake.
///
/// The numbers, worked by hand. The check of a message: `level` 1 + 1, `off` 1, `never` 1:
/// 4. The instants: 4 + 3 + 2, two times because `never` can refuse: 18. After rollback,
/// `level` and `off` can run as releases: (1 + 2 x 4) + (1 + 2 x 3) = 16. One queue
/// place: 2 + 4 + 4 + 18 + 16 = 44. One store place: 2 + 18 + 16 = 36. With 4 store
/// places the wake bound is 44 x 330 + 36 x 4 + 3 x 256 + 1 + 65 = 15,498.
/// P4 adds 73,984 admission units and 147,968 trace units. The nonempty wakes use 4,864, 56
/// and 72 units respectively, including tentative copies before rollback.
/// The empty wake: the frame instant 53 and its record: 54.
/// 256 refusals: each has the count 2 (1, and the 1 integer that the check read) and its
/// record: 768 + 54 = 822.
/// The wake of 30: two refusals, 3 each. `level 9`: the check 2, the instant 4 with its
/// record, and 2 for the old value that the instant kept: 9. 6 + 9 + 54 = 69.
/// The wake of 40: the check of the 3 messages, 2 + 2 + 1 = 5. The bundle is refused by
/// `never`: its record has 6 + 6 + 2 = 14, the instants that ran with the old values that
/// they kept. 5 + 1 + 14 + 54 = 74. The level stays 9.
#[test]
fn b18_the_count_of_a_wake_has_each_refusal_and_each_record() {
    scenario(&format!(
        "(bound level 4) (bound off 3) (bound never 2) (bound frame 65)
         (wake-bound 237450)
         (wake 10) (counted frame 53) (spent 54)
         (wake 20 (queue 3 {}))
         (counted frame 53) (count refused-item 256) (spent 5686)
         (wake 30 (queue 3 (item 25 nothing 7) (item 26 level 300) (item 27 level 9)))
         (refusals (3 257 2) (3 258 2)) (spent 125)
         (wake 40 (queue 3 (bundle 35 now (level 1) (level 2) (never (rec)))))
         (refusals (3 260 14)) (spent 146) (frame (0 9 0))",
        "(item 15 nothing 7)".repeat(256)
    ));
}

/// B21: the scenario of the report. Three swaps before one cutoff: a to b, b to c, c to a.
/// The program queue has 2 places: the third publish call is refused at the call, with no
/// receipt, and its sender knows it at once. So the newest program that was published
/// before the cutoff is c, and the frame is whole from c (K5). The wake takes the queue,
/// and the same call is accepted after it.
#[test]
fn b21_the_program_queue_has_2_places() {
    let names = ["a", "b", "c"].map(|name| desk(name, "(set level 0)"));
    let text = format!(
        "{} (start a)
         (wake 1 (queue 3 (item 1 level 9)))
         (publish 2 7 a b (desk level keep))
         (publish 3 8 b c (desk level keep))
         (publish-refused 4 9 c a (desk level keep))
         (count refused-publish 1)
         (wake 5)
         (receipts (1 7 replaced) (2 8 runs))
         (trace (2 1 swap) (2 2 swap) (frame)) (frame (0 9 0))
         (publish 6 9 c a (desk level keep))
         (wake 10)
         (receipts (3 9 runs)) (count refused-publish 1)",
        names.concat()
    );
    let lines = match run(&text) {
        Ok(lines) => lines,
        Err(why) => panic!("{why}"),
    };
    let said = |word: &str| lines.iter().filter(|line| line.contains(word)).count();
    // The receipt of each call is the receipt of the reports of its swap.
    let receipts = ["1", "2", "3"].map(|n| said(&format!("published: receipt {n}")));
    assert_eq!((receipts, said("refused: no place")), ([1, 1, 1], 1));
    assert!(
        lines.contains(&"frame 2 at 5 of c: 9".to_string()),
        "{lines:?}"
    );
    assert!(
        lines.contains(&"frame 3 at 10 of a: 9".to_string()),
        "{lines:?}"
    );
}
