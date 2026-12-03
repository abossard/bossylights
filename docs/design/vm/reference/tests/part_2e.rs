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

/// A bundle that a `refuse` statement refuses changes nothing: the release in it did not
/// run, so the engine still owes it. The adapter sends it at the end of the hold.
#[test]
fn b08_a_refused_bundle_keeps_the_owed_release() {
    scenario(
        "(wake 10 (queue 3 (item 5 level 200 (owes level 0)))) (owed 1)
         (wake 20 (queue 3 (bundle 15 now (level 0) (never (rec)))))
         (trace (3 2 refused-bundle no) (frame)) (frame (0 200 0)) (owed 1)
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
/// a bundle can be refused at its tag, and then the engine still owes the release.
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
    // The bundle is refused at its tag: the hold stays, with its release.
    scenario(
        "(wake 10 (queue 3 (item 5 level 200 (owes level 0))))
         (wake 20 (queue 3 (bundle 15 50 (level 0) (never (rec)))))
         (wake 60)
         (trace (3 2 refused-bundle no) (frame)) (frame (0 200 0)) (owed 1)",
    );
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
