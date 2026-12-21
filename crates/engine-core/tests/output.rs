//! From the unit tests of `output`, through the public API.

#[path = "../../outputs/tests/common/stream_kind.rs"]
mod stream_kind;

use engine_core::*;
use std::num::NonZeroU16;

#[test]
fn a_run_takes_its_universes_of_the_frame() {
    // universe n of the frame is filled with n
    let frame: Vec<Levels> = (1..=4)
        .map(|n| Levels([n; engine_core::ADDRESSES]))
        .collect();
    let four = Universes::new(4).unwrap();
    let one = NonZeroU16::MIN;
    // (first, count, frame universes there, the first byte of each universe gathered)
    let cases = [
        (1, 1, 4, vec![1]),
        (2, 3, 4, vec![2, 3, 4]),
        (4, 1, 4, vec![4]),
        (4, 1, 2, vec![0]), // a shorter frame gives nothing
    ];
    for (first, count, there, expected) in cases {
        let run = RunNumbers { first, count }.check(four).unwrap();
        let mut out = vec![0; usize::from(count) * engine_core::ADDRESSES];
        gather(&frame[..there], &[run.span(one)], &mut out);
        let taken: Vec<u8> = out.chunks(engine_core::ADDRESSES).map(|u| u[0]).collect();
        assert_eq!(run.count(), count, "{first}, {count}");
        assert_eq!(taken, expected, "{first}, {count}, a frame of {there}");
    }
}

/// @SHOW-OPEN: The LED Matrix moves from Output 1 to Output 2. Until the longer
/// run is visible, the picture of Output 2 must describe the original run.
#[test]
fn a_moved_output_restores_the_receivers_run_from_the_previous_show() {
    let [first, second] = [1, 2].map(|n| OutputNumber::try_from(n).unwrap());
    let kind = stream_kind::with_color(TEST_STREAM_KIND, Color::Rgbw);
    let show = |output, count| {
        let command = Command::SetOutput {
            output,
            kind,
            universes: RunNumbers { first: 2, count },
            rate: None,
        };
        let project = Project::new(Universes::new(5).unwrap());
        let (opening, _) = project.update(ProjectEvent::Client(command)).unwrap();
        opening
            .update(ProjectEvent::Opened { output, kind })
            .unwrap()
            .0
    };
    let previous = show(first, 1);
    let next = show(second, 4);
    let pending = next.with_previous_output(second, &previous, first);
    assert_eq!(pending.output(second), next.output(second));
    let (restored, _) = pending
        .update(ProjectEvent::Restore { output: second })
        .unwrap();
    assert_eq!(restored.output(first), None);
    assert_eq!(restored.output(second), previous.output(first));
    assert!(restored.streams(2, 2));
    assert!(!restored.streams(2, 5));
    assert!(next.streams(2, 5));
}
