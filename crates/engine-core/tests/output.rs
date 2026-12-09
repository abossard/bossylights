//! From the unit tests of `output`, through the public API.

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
