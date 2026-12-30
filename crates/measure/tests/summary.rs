//! `Times` at its public interface: some counts give a `Summary` with their count and their worst.

use measure::{SharedSum, ShortSummary, Times};
use std::time::Duration;

#[test]
fn counts_give_a_summary_with_their_count_and_their_worst() {
    let mut times = Times::ZERO;
    let sum = SharedSum::default();
    assert!(
        times.summary().is_none() && sum.summary().is_none(),
        "no summary before the first count"
    );

    for micros in [2_000, 3_000, 1_000] {
        times.count(Duration::from_micros(micros));
        sum.count(Duration::from_micros(micros));
    }

    let Some(summary) = times.summary() else {
        panic!("a summary after 3 counts");
    };
    assert_eq!(summary.count, 3);
    assert_eq!(summary.worst, Duration::from_micros(3_000));
    let short = ShortSummary {
        count: 3,
        mean: Duration::from_micros(2_000),
        worst: summary.worst,
    };
    assert_eq!(sum.summary(), Some(short));
    assert_eq!(size_of::<SharedSum>(), 24);
    sum.clear();
    assert_eq!(sum.summary(), None, "another part counts");
}
