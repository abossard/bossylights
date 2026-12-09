//! From the unit tests of `output`, through the public API.

use engine_core::*;
use std::num::NonZeroU16;

#[test]
fn the_joined_route_fits_the_device_and_the_channel_space() {
    use RouteFault::*;
    use core::num::NonZeroU16;
    let span = |start, len| Span { start, len };
    let one = NonZeroU16::MIN;
    let rgbw = NonZeroU16::new(4).unwrap();
    let channels = engine_core::CHANNELS as u32;
    let caps = (SPANS_MOST, ROUTE_MOST, one);
    let larger = (usize::MAX, u32::MAX, one);
    let slots = (1, 512, one);
    let pixels = (SPANS_MOST, ROUTE_MOST, rgbw);
    let repeated = |n| vec![span(0, 1); n];
    let cases = [
        (vec![], caps, Err(NoSpans)),
        (vec![span(0, 1), span(1, 0)], caps, Err(EmptySpan)),
        (vec![span(channels - 1, 1)], caps, Ok(1)),
        (vec![span(channels - 1, 2)], caps, Err(PastChannels)),
        (vec![span(1, u32::MAX)], caps, Err(PastChannels)),
        (repeated(1_024), caps, Ok(1_024)),
        (repeated(1_025), caps, Err(TooManySpans { most: 1_024 })),
        (vec![span(0, 32_768); 2], caps, Ok(65_536)),
        (
            vec![span(0, 32_768), span(0, 32_768), span(0, 1)],
            caps,
            Err(TooLong { most: 65_536 }),
        ),
        (repeated(1_025), larger, Err(TooManySpans { most: 1_024 })),
        (
            vec![span(0, 32_768), span(0, 32_768), span(0, 1)],
            larger,
            Err(TooLong { most: 65_536 }),
        ),
        (vec![span(0, 319)], pixels, Err(NotWhole { whole: rgbw })),
        (vec![span(0, 320)], pixels, Ok(320)),
        (vec![span(0, 256); 2], slots, Err(TooManySpans { most: 1 })),
        (vec![span(0, 513)], slots, Err(TooLong { most: 512 })),
        (vec![span(0, 512)], slots, Ok(512)),
    ];
    for (spans, (most_spans, most_channels, whole), expected) in cases {
        assert_eq!(
            route_length(&spans, most_spans, most_channels, whole),
            expected
        );
    }
}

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
