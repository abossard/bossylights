//! The timing verdict of a window and the exact count under the target, through the public API.

use engine_core::Status;
use engine_core::health::{
    HealthSample, LATENESS_TARGET, LateReason, Verdict, lateness_is_under_target, window,
};
use measure::Times;
use std::time::Duration;

fn counted(count: u64) -> Times {
    let mut times = Times::ZERO;
    for _ in 0..count {
        times.count(Duration::from_micros(100));
    }
    times
}

#[test]
fn a_lateness_is_under_the_target_only_when_it_is_shorter() {
    // (lateness, under the target)
    let cases = [
        (LATENESS_TARGET - Duration::from_nanos(1), true),
        (LATENESS_TARGET, false),
        (LATENESS_TARGET + Duration::from_nanos(1), false),
    ];
    for (lateness, under) in cases {
        assert_eq!(lateness_is_under_target(lateness), under, "{lateness:?}");
    }
}

#[test]
fn a_window_is_bad_when_too_few_of_its_samples_are_under_their_target() {
    use Verdict::{Bad, Clean, Insufficient};
    // (lateness samples, under target, press samples, under target, press missing, verdict)
    let cases = [
        // 20 lateness samples are the least that a window judges.
        (19, 19, 0, 0, 0, Insufficient),
        (20, 20, 0, 0, 0, Clean),
        // 99 of 100 lateness samples under target are enough, 98 of 100 are not.
        (100, 99, 0, 0, 0, Clean),
        (100, 98, 0, 0, 0, Bad(LateReason::HandoffLateness)),
        // 19 of 20 press samples under target are enough, 18 of 20 are not.
        (20, 20, 20, 19, 0, Clean),
        (20, 20, 20, 18, 0, Bad(LateReason::PressToLight)),
        // 19 press samples are too few, and a missing press stops the judgement of the press.
        (20, 20, 19, 0, 0, Clean),
        (20, 20, 20, 0, 1, Clean),
        (20, 0, 20, 0, 0, Bad(LateReason::Both)),
    ];
    let earlier = HealthSample::new(Duration::ZERO, 1, Status::Running);
    for (lateness, late_under, presses, press_under, missing, verdict) in cases {
        let later = HealthSample {
            lateness: counted(lateness),
            lateness_under_target: late_under,
            press: counted(presses),
            press_under_target: press_under,
            press_missing: missing,
            ..HealthSample::new(Duration::from_secs(4), 1, Status::Running)
        };
        assert_eq!(
            window(&earlier, &later).verdict,
            verdict,
            "{lateness} lateness ({late_under} under), {presses} presses ({press_under} under, {missing} missing)"
        );
    }
}
