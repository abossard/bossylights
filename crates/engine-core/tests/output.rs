//! From the unit tests of `output`, through the public API.

#[path = "../../outputs/tests/common/stream_kind.rs"]
mod stream_kind;

use engine_core::*;

#[test]
fn an_output_takes_its_universes_of_the_frame() {
    // universe n of the frame is filled with n
    let frame: Vec<Levels> = (1..=4).map(|n| Levels([n; ADDRESSES])).collect();
    let four = Universes::new(4).unwrap();
    let full = Ends::default();
    // universe 1 leaves its last 2 channels free, and universe 4 its last 412
    let free = full.clone().with(0, 510).with(3, 100);
    // (universes, frame universes there, ends, the universe and the channels of each part)
    let cases = [
        (vec![1], 4, full.clone(), vec![(1, 512)]),
        (
            vec![4, 2, 3],
            4,
            full.clone(),
            vec![(2, 512), (3, 512), (4, 512)],
        ),
        (
            vec![1, 3, 4],
            4,
            full.clone(),
            vec![(1, 512), (3, 512), (4, 512)],
        ),
        (vec![1, 3], 4, free.clone(), vec![(1, 510), (3, 512)]),
        // the last universe goes out in full
        (vec![1, 4], 4, free.clone(), vec![(1, 510), (4, 512)]),
        (vec![4], 2, full.clone(), vec![(0, 512)]), // a shorter frame gives nothing
        (vec![], 4, full.clone(), vec![]),
    ];
    for (universes, there, ends, expected) in cases {
        let set = UniverseSet::of(universes.clone()).check(four).unwrap();
        let expected: Vec<u8> = (expected.iter())
            .flat_map(|&(value, channels)| vec![value; channels])
            .collect();
        let mut out = vec![0; expected.len()];
        gather(|at| frame[..there].get(at), &set, &ends, &mut out);
        assert_eq!(out, expected, "{universes:?}, a frame of {there}");
    }
    for strange in [0, 5, 300] {
        let refused = Err(Refusal::NoSuchUniverse { universes: 4 });
        assert_eq!(
            UniverseSet::of([1, strange]).check(four),
            refused,
            "{strange}"
        );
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
            universes: UniverseSet::run(2, count),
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
    let pending = next.clone().with_previous_output(second, &previous, first);
    assert_eq!(pending.output(second), next.output(second));
    let (restored, _) = pending
        .update(ProjectEvent::Restore { output: second })
        .unwrap();
    assert_eq!(restored.output(first), None);
    assert_eq!(restored.output(second), previous.output(first));
}
